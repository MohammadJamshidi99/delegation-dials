import { FadingTracker } from '../policy/fading';
import { Decision } from '../policy/types';
import { runComprehensionCheck } from '../scaffolding/comprehensionCheck';
import { PlanResponse, runPlanGate } from '../scaffolding/planGate';
import { EventLogger } from '../telemetry/logger';
import { systemPrompt } from './prompts';
import { ChatMessage, LLMProvider, ToolCall, ToolDef } from './provider';
import { prepareEdit, ProposedEdit, readOnlyTools, toolsFor, WorkspaceAccess } from './tools';

/** Everything the agent needs from the editor. Implemented in src/ui/vscodeAgentUI.ts. */
export interface AgentUI {
  progress(text: string): void;
  showAnswer(markdown: string): Promise<void>;
  reviewPlan(plan: string, round: number): Promise<PlanResponse>;
  reviewEdit(edit: ProposedEdit): Promise<{ accepted: boolean; feedback?: string }>;
  applyEdit(edit: ProposedEdit): Promise<void>;
  askQuestion(question: string): Promise<string | undefined>;
  /** Show grading feedback. Resolves to true if the developer disputes the verdict. */
  showFeedback(correct: boolean, feedback: string, canDispute: boolean): Promise<boolean>;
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
const MAX_CONTEXT_FILE = 6000;
const MAX_NUDGES = 2;

/** True if a reply ends by announcing further work instead of summarising finished work. */
export function announcesNextStep(text: string): boolean {
  const tail = text.trim().split('\n').filter(Boolean).slice(-2).join(' ');
  return /\b(let's|let us|next,? (we|i)|now (we|i) (need|will|can)|i will now|we need to (find|update|open|read|check|edit)|i'll (now )?(find|update|open|read|check|edit))\b/i.test(tail);
}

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

  // Ground the agent in the code the developer is looking at, so it does not have to
  // guess (small local models often skip reading files and invent their contents).
  let userMessage = task;
  if (contextFile) {
    const content = await workspace.readFile(contextFile);
    userMessage +=
      content !== null
        ? `\n\nThe developer has ${contextFile} open. Its current content:\n\`\`\`\n${content.slice(0, MAX_CONTEXT_FILE)}${
            content.length > MAX_CONTEXT_FILE ? '\n… (truncated; use read_file for the rest)' : ''
          }\n\`\`\``
        : `\n\n(The developer currently has ${contextFile} open.)`;
  }
  const messages: ChatMessage[] = [
    { role: 'system', content: systemPrompt(decision) },
    { role: 'user', content: userMessage },
  ];

  const check = async (file: string, context: string) => {
    const base = decision.definition.comprehensionCheckBase;
    const p = fading.probability(file, base);
    if (!fading.shouldAsk(file, base)) return;
    outcome.checksAsked++;
    const res = await runComprehensionCheck(provider, context, (q) => ui.askQuestion(q), (c, f, d) => ui.showFeedback(c, f, d));
    if (!res.skipped && res.correct !== undefined) fading.record(file, res.correct);
    logger.log('comprehension_check', {
      file: logger.hashPath(file),
      probability: round(p),
      skipped: !!res.skipped,
      correct: res.correct ?? null,
      graderVerdict: res.graderVerdict ?? null,
      disputed: res.disputed ?? false,
    });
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
    const shown = withholdLongCode(agreedPlan, decision.level, (n) => logger.log('code_withheld', { blocks: n, level: decision.level }));
    await ui.showAnswer(`**Agreed plan. Over to you:**\n\n${shown}`);
    if (contextFile) await check(contextFile, `Plan the developer will implement:\n${shown}`);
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
  // At levels 0-1 the developer writes the code. Long solutions are withheld by the
  // extension itself, because small models do not reliably follow that instruction.
  const shown = decision.definition.allowWrite
    ? final
    : withholdLongCode(final, decision.level, (n) => logger.log('code_withheld', { blocks: n, level: decision.level }));
  await ui.showAnswer(shown);

  if (!decision.definition.allowWrite && contextFile) {
    await check(contextFile, `Guidance the agent gave the developer:\n${shown}`);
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
  let nudges = 0;
  for (let step = 0; step < MAX_STEPS; step++) {
    const res = await provider.chat(messages, tools);
    // Some local models write a tool call as JSON in their text instead of using
    // the tool-calling channel. Recover it rather than letting the model continue
    // on invented assumptions.
    if (res.toolCalls.length === 0 && res.content) {
      const recovered = extractTextToolCall(res.content, tools.map((t) => t.name), step);
      if (recovered) {
        res.toolCalls = [recovered];
        res.content = null;
      }
    }
    messages.push({ role: 'assistant', content: res.content, ...(res.toolCalls.length ? { tool_calls: res.toolCalls } : {}) });
    if (res.toolCalls.length === 0) {
      // Small models often announce the next step ("Let's find the test file")
      // and stop without doing it. Nudge them to act, at most twice.
      if (onEdit && nudges < MAX_NUDGES && announcesNextStep(res.content ?? '')) {
        nudges++;
        ui.progress('↻ The agent announced a next step; asking it to carry it out…');
        messages.push({
          role: 'user',
          content: 'Continue: carry out that step now by calling the tools. If the task is already complete, reply with a short summary of what changed.',
        });
        continue;
      }
      return res.content ?? '';
    }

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

/**
 * Find the first `{"name": "<known tool>", "arguments": {...}}` object in model text.
 * Returns it as a regular tool call, or null if there is none.
 */
export function extractTextToolCall(text: string, toolNames: string[], step = 0): ToolCall | null {
  const re = /\{\s*"name"\s*:\s*"([a-z_]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) {
    if (!toolNames.includes(m[1])) continue;
    // Walk forward to the matching closing brace, respecting strings.
    let depth = 0;
    let inString = false;
    for (let i = m.index; i < text.length; i++) {
      const ch = text[i];
      if (inString) {
        if (ch === '\\') i++;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try {
          const obj = JSON.parse(text.slice(m.index, i + 1));
          const args = typeof obj.arguments === 'string' ? obj.arguments : JSON.stringify(obj.arguments ?? obj.parameters ?? {});
          return { id: `text-call-${step}`, type: 'function', function: { name: obj.name, arguments: args } };
        } catch {
          break;
        }
      }
    }
  }
  return null;
}

/**
 * Replace fenced code blocks longer than `maxLines` with a short note, so that at
 * levels 0-1 the developer gets guidance rather than a finished solution.
 * Calls `onWithheld` with the number of blocks withheld (only if any were).
 */
export function withholdLongCode(text: string, level: number, onWithheld?: (n: number) => void, maxLines = 8): string {
  let withheld = 0;
  const out = text.replace(/```([\w-]*)\n([\s\S]*?)```/g, (block, lang: string, body: string) => {
    const lines = body.replace(/\n$/, '').split('\n').length;
    if (lines <= maxLines) return block;
    withheld++;
    return `> 🔒 *A ${lines}-line ${lang || 'code'} solution was withheld at level ${level}: you implement this part. Use the steps above, ask for a hint, or raise the level from the status bar if you want the agent to write it.*`;
  });
  if (withheld > 0) onWithheld?.(withheld);
  return out;
}

function describeEdit(e: ProposedEdit): string {
  return `File: ${e.path}\nReason: ${e.rationale}\nBefore:\n\`\`\`\n${e.oldText || '(new file)'}\n\`\`\`\nAfter:\n\`\`\`\n${e.newText}\n\`\`\``;
}

const countLines = (s: string) => (s ? s.split('\n').length : 0);
const round = (x: number) => Math.round(x * 100) / 100;
