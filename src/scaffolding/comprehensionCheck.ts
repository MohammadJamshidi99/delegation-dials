import { chatJSON, LLMProvider } from '../agent/provider';
import { comprehensionQuestionPrompt, gradePrompt } from '../agent/prompts';

export interface CheckResult {
  asked: boolean;
  skipped?: boolean;
  correct?: boolean;
  question?: string;
  feedback?: string;
}

/**
 * Comprehension checkpoint: one short question about code the agent just
 * produced or proposed. The answer is graded by the model against its own
 * reference answer, and the feedback is always shown, so even a wrong answer
 * turns into a small explanation.
 *
 * `ask` returns undefined when the developer skips; skipping is allowed and logged.
 */
export async function runComprehensionCheck(
  provider: LLMProvider,
  context: string,
  ask: (question: string) => Promise<string | undefined>,
  showFeedback: (correct: boolean, feedback: string) => Promise<void>,
): Promise<CheckResult> {
  const q = await chatJSON<{ question: string; reference_answer: string }>(provider, [
    { role: 'user', content: comprehensionQuestionPrompt(context) },
  ]);
  const answer = await ask(q.question);
  if (answer === undefined || answer.trim() === '') {
    await showFeedback(false, `Skipped. A good answer would be: ${q.reference_answer}`);
    return { asked: true, skipped: true, question: q.question };
  }
  const grade = await chatJSON<{ correct: boolean; feedback: string }>(provider, [
    { role: 'user', content: gradePrompt(q.question, q.reference_answer, answer) },
  ]);
  await showFeedback(grade.correct, grade.feedback);
  return { asked: true, correct: grade.correct, question: q.question, feedback: grade.feedback };
}
