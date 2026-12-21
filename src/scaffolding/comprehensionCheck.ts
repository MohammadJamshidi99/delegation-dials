import { chatJSON, LLMProvider } from '../agent/provider';
import { comprehensionQuestionPrompt, gradePrompt } from '../agent/prompts';

export interface CheckResult {
  asked: boolean;
  skipped?: boolean;
  /** Final verdict used for fading and familiarity (after any dispute). */
  correct?: boolean;
  /** What the model's grader said. */
  graderVerdict?: boolean;
  /** The developer contested the grader's verdict. */
  disputed?: boolean;
  question?: string;
  feedback?: string;
}

/**
 * Comprehension checkpoint: one short question about code the agent just
 * produced or proposed. The answer is graded by the model against its own
 * reference answer, and the feedback is always shown, so even a wrong answer
 * turns into a small explanation.
 *
 * Grading is contestable. A model can be wrong about its own code, and in that
 * case it may also grade a correct answer as wrong. `showFeedback` resolves to
 * `true` if the developer disputes the verdict; the developer's view then counts,
 * and the dispute is reported so it can be logged and analysed.
 *
 * `ask` returns undefined when the developer skips; skipping is allowed and logged.
 */
export async function runComprehensionCheck(
  provider: LLMProvider,
  context: string,
  ask: (question: string) => Promise<string | undefined>,
  showFeedback: (correct: boolean, feedback: string, canDispute: boolean) => Promise<boolean>,
): Promise<CheckResult> {
  const q = await chatJSON<{ question: string; reference_answer: string }>(provider, [
    { role: 'user', content: comprehensionQuestionPrompt(context) },
  ]);
  const answer = await ask(q.question);
  if (answer === undefined || answer.trim() === '') {
    await showFeedback(false, `Skipped. A good answer would be: ${q.reference_answer}`, false);
    return { asked: true, skipped: true, question: q.question };
  }
  const grade = await chatJSON<{ correct: boolean; feedback: string }>(provider, [
    { role: 'user', content: gradePrompt(q.question, q.reference_answer, answer, context) },
  ]);
  const graderVerdict = Boolean(grade.correct);
  const disputed = await showFeedback(graderVerdict, grade.feedback, true);
  return {
    asked: true,
    correct: disputed ? !graderVerdict : graderVerdict,
    graderVerdict,
    disputed,
    question: q.question,
    feedback: grade.feedback,
  };
}
