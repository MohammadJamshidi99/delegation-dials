import { Policy } from './types';

/**
 * Scaffolding fading for comprehension checkpoints.
 *
 * Each correct answer about a file makes the next check in that file less
 * likely; a wrong answer resets support. This follows the idea that guidance
 * should shrink as competence is demonstrated (cognitive apprenticeship) rather
 * than staying constant, which can slow experienced developers down
 * (expertise reversal effect).
 *
 * Accuracy is tracked per file: understanding one file is evidence of
 * familiarity with that file, not with the whole codebase.
 */
export class FadingTracker {
  private streaks = new Map<string, number>();
  private perFile = new Map<string, boolean[]>();
  private all: boolean[] = [];

  constructor(private policy: Policy, private window = 10) {}

  /** Probability of asking a comprehension question after a change to `file` at a given base rate. */
  probability(file: string, base: number): number {
    const streak = this.streaks.get(file) ?? 0;
    return base * Math.pow(this.policy.fading.decay, streak);
  }

  /** Decide whether to ask, given a random draw in [0,1) (injectable for tests). */
  shouldAsk(file: string, base: number, draw: number = Math.random()): boolean {
    return draw < this.probability(file, base);
  }

  record(file: string, correct: boolean): void {
    const s = this.streaks.get(file) ?? 0;
    if (correct) this.streaks.set(file, s + 1);
    else if (this.policy.fading.resetOnWrongAnswer) this.streaks.set(file, 0);

    const h = this.perFile.get(file) ?? [];
    h.push(correct);
    if (h.length > this.window) h.shift();
    this.perFile.set(file, h);

    this.all.push(correct);
    if (this.all.length > this.window) this.all.shift();
  }

  /**
   * Rolling accuracy used as a familiarity signal, or null before the first answer.
   * With a file: accuracy on that file only. Without: across all files (for reporting).
   */
  accuracy(file?: string): number | null {
    const h = file === undefined ? this.all : this.perFile.get(file) ?? [];
    if (h.length === 0) return null;
    return h.filter(Boolean).length / h.length;
  }
}
