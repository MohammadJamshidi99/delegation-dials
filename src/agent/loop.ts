import { FadingTracker } from '../policy/fading';
import { Decision } from '../policy/types';
import { runComprehensionCheck } from '../scaffolding/comprehensionCheck';
import { PlanResponse, runPlanGate } from '../scaffolding/planGate';
import { EventLogger } from '../telemetry/logger';
import { systemPrompt } from './prompts';
import { ChatMessage, LLMProvider, ToolDef } from './provider';
import { prepareEdit, ProposedEdit, readOnlyTools, toolsFor, WorkspaceAccess } from './tools';

/** Everything the agent needs from the editor. Implemented in src/ui/vscodeAgentUI.ts. */
export interface AgentUI {
  progress(text: string): void;
  showAnswer(markdown: string): Promise<void>;
  reviewPlan(plan: string, round: number): Promise<PlanResponse>;
  reviewEdit(edit: ProposedEdit): Promise<{ accepted: boolean; feedback?: string }>;
  applyEdit(edit: ProposedEdit): Promise<void>;
  askQuestion(question: string): Promise<string | undefined>;
  showFeedback(correct: boolean, feedback: string): Promise<void>;
}

export interface AgentDeps {
  provider: LLMProvider;
  workspace: WorkspaceAccess;
  ui: AgentUI;
  logger: EventLogger;
  fading: FadingTracker;
}

export interface AgentOutcome {
  status: 'done' | 'cancelled';
  editsApplied: number;
  editsRejected: number;
  checksAsked: number;
}

const MAX_STEPS = 20;
const MAX_TOOL_OUTPUT = 12000;

export async function runAgent(task: string, decision: Decision, contextFile: string | null, deps: AgentDeps): Promise<AgentOutcome> {
  const { provider, workspace, ui, logger, fading } = deps;
  const outcome: AgentOutcome = { status: 'done', editsApplied: 0, editsRejected: 0, checksAsked: 0 };
  const fileId = contextFile ? logger.hashPath(contextFile) : null;

  logger.log('task_start', {
    file: fileId,
    level: decision.level,
    suggestedLevel: decision.suggestedLevel,
    overridden: decision.overridden,
    familiarity: round(decision.familiarity.value),
    risk: round(decision.risk.value),
    riskBand: decision.riskBand,
    planGate: decision.planGate,
    reviewEachEdit: decision.reviewEachEdit,
  });

  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(decision) },
    { role: 'user', content: contextFile ? `${task}\n\n(The developer currently has ${contextFile} open.)` : task },
  ];

  const check = async (file: string, context: string) => {
    const base = decision.definition.comprehensionCheckBase;
    const p = fading.probability(file, base);
    if (!fading.shouldAsk(file, base)) return;
    outcome.checksAsked++;
    const res = await runComprehensionCheck(provider, context, (q) => ui.askQuestion(q), (c, f) => ui.showFeedback(c, f));
    if (!res.skipped && res.correct !== undefined) fading.record(file, res.correct);
    logger.log('comprehension_check', { file: logger.hashPath(file), probability: round(p), skipped: !!res.skipped, correct: res.correct ?? null });
  };

  // 1. Plan gate: agree on a plan before code is written.
  let agreedPlan: string | null = null;
  if (decision.planGate) {
    ui.progress('Drafting a plan for you to review…');
    agreedPlan = await runPlanGate(
      provider,
      messages,
      (msgs) => toolLoop(provider, workspace, msgs, readOnlyTools, null, ui),
      (plan, r) => ui.reviewPlan(plan, r),
      (type, data) => logger.log(type, data),
    );
    if (agreedPlan === null) {
      outcome.status = 'cancelled';
      logger.log('task_end', { ...outcome });
      return outcome;
    }
    messages.push({ role: 'user', content: `We agreed on this plan:\n${agreedPlan}\n\nNow carry it out.` });
  }

  // At levels 0-1 the developer implements; an agreed plan is already the deliverable.
  if (!decision.definition.allowWrite && agreedPlan !== null) {
    await ui.showAnswer(`**Agreed plan. Over to you:**\n\n${agreedPlan}`);
    if (contextFile) await check(contextFile, `Plan the developer will implement:\n${agreedPlan}`);
    logger.log('task_end', { ...outcome });
    return outcome;
  }

  // 2. Main loop. Writing is only possible if the level allows it.
  const onEdit = async (args: any): Promise<string> => {
    const edit = await prepareEdit(workspace, args);
    if (typeof edit === 'string') return edit;
    const lines = countLines(edit.oldText) + countLines(edit.newText);

    if (decision.reviewEachEdit) {
      const r = await ui.reviewEdit(edit);
      logger.log('edit_reviewed', { file: logger.hashPath(edit.path), accepted: r.accepted, linesChanged: lines });
      if (!r.accepted) {
        outcome.editsRejected++;
        return `The developer rejected this edit.${r.feedback ? ` Their feedback: ${r.feedback}` : ''} Adjust your approach.`;
      }
    }
    await ui.applyEdit(edit);
    outcome.editsApplied++;
    logger.log('edit_applied', { file: logger.hashPath(edit.path), auto: !decision.reviewEachEdit, linesChanged: lines });
    await check(edit.path, describeEdit(edit));
    return 'Edit applied.';
  };

  ui.progress(`Working at level ${decision.level} (${decision.definition.name})…`);
  const final = await toolLoop(provider, workspace, messages, toolsFor(decision.definition.allowWrite), decision.definition.allowWrite ? onEdit : null, ui);
  await ui.showAnswer(final);

  if (!decision.definition.allowWrite && contextFile) {
    await check(contextFile, `Guidance the agent gave the developer:\n${final}`);
  }

  logger.log('task_end', { ...outcome });
  return outcome;
}

/** Standard tool-calling loop. Returns the model's final text reply. */
async function toolLoop(
  provider: LLMProvider,
  ws: WorkspaceAccess,
  messages: ChatMessage[],
  tools: ToolDef[],
  onEdit: ((args: any) => Promise<string>) | null,
  ui: AgentUI,
): Promise<string> {
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await provider.chat(messages, tools);
    messages.push({ role: 'assistant', content: res.content, ...(res.toolCalls.length ? { tool_calls: res.toolCalls } : {}) });
    if (res.toolCalls.length === 0) return res.content ?? '';

    for (const call of res.toolCalls) {
      let args: any = {};
      try {
        args = JSON.parse(call.function.arguments || '{}');
      } catch {
        messages.push({ role: 'tool', tool_call_id: call.id, content: 'Invalid JSON arguments.' });
        continue;
      }
      ui.progress(`→ ${call.function.name}${args.path ? ` ${args.path}` : args.query ? ` "${args.query}"` : ''}`);
      let result: string;
      switch (call.function.name) {
        case 'list_files':
          result = (await ws.listFiles(args.glob)).join('\n') || '(no files)';
          break;
        case 'read_file':
          result = (await ws.readFile(args.path)) ?? `File ${args.path} does not exist.`;
          break;
        case 'search_text':
          result = (await ws.searchText(args.query)).map((m) => `${m.path}:${m.line}: ${m.text}`).join('\n') || '(no matches)';
          break;
        case 'propose_edit':
          result = onEdit ? await onEdit(args) : 'Writing files is not allowed at this delegation level. Describe the change for the developer instead.';
          break;
        default:
          result = `Unknown tool ${call.function.name}.`;
      }
      messages.push({ role: 'tool', tool_call_id: call.id, content: result.slice(0, MAX_TOOL_OUTPUT) });
    }
  }
  return `Stopped after ${MAX_STEPS} steps without finishing. Try a narrower task.`;
}

function describeEdit(e: ProposedEdit): string {
  return `File: ${e.path}\nReason: ${e.rationale}\nBefore:\n\`\`\`\n${e.oldText || '(new file)'}\n\`\`\`\nAfter:\n\`\`\`\n${e.newText}\n\`\`\``;
}

const countLines = (s: string) => (s ? s.split('\n').length : 0);
const round = (x: number) => Math.round(x * 100) / 100;
