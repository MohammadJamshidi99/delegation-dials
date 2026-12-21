import { ChatMessage, LLMProvider } from '../agent/provider';
import { planInstruction } from '../agent/prompts';

export type PlanResponse = { action: 'accept' } | { action: 'revise'; feedback: string } | { action: 'cancel' };

/**
 * Plan gate: for non-trivial or risky work, the agent and developer agree on a
 * plan before any code is written. The developer can accept, ask for changes
 * (up to `maxRounds`), or cancel. Returns the agreed plan, or null if cancelled.
 *
 * `gatherContext` lets the agent read files first, so the plan is grounded in the code.
 */
export async function runPlanGate(
  provider: LLMProvider,
  messages: ChatMessage[],
  gatherContext: (msgs: ChatMessage[]) => Promise<string>,
  review: (plan: string, round: number) => Promise<PlanResponse>,
  onEvent: (type: string, data: Record<string, unknown>) => void,
  maxRounds = 3,
): Promise<string | null> {
  const msgs: ChatMessage[] = [...messages, { role: 'user', content: planInstruction }];
  for (let round = 1; round <= maxRounds; round++) {
    const plan = await gatherContext(msgs);
    msgs.push({ role: 'assistant', content: plan });
    const res = await review(plan, round);
    onEvent('plan_gate', { round, action: res.action });
    if (res.action === 'accept') return plan;
    if (res.action === 'cancel') return null;
    msgs.push({ role: 'user', content: `Please revise the plan: ${res.feedback}\nReply with the revised plan only.` });
  }
  return null;
}
