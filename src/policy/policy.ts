import { estimateFamiliarity, estimateRisk, riskBand } from './estimator';
import { Decision, FamiliaritySignals, Level, Policy, RiskSignals } from './types';

/**
 * Core decision: (familiarity, risk, optional override) -> how the agent behaves.
 *
 * 1. Familiarity picks a base level (more familiar -> more delegation).
 * 2. Risk caps it: high-risk work never runs fully autonomous.
 * 3. Risk adds gates: medium/high risk requires an agreed plan first.
 * 4. A developer override always wins, but the suggestion is kept for the log
 *    and shown in the UI, so disagreement between policy and person is visible.
 */
export function decide(
  fam: FamiliaritySignals,
  risk: RiskSignals,
  policy: Policy,
  override: Level | null = null,
): Decision {
  const f = estimateFamiliarity(fam, policy);
  const r = estimateRisk(risk, policy);
  const band = riskBand(r.value, policy);
  const reasons: string[] = [];

  const [b0, b1, b2] = policy.levels.bands;
  let suggested: Level = f.value < b0 ? 0 : f.value < b1 ? 1 : f.value < b2 ? 2 : 3;
  reasons.push(
    `Familiarity with this code is ${pct(f.value)}, which suggests level ${suggested} (${policy.levelDefinitions[suggested].name}).`,
  );

  if (band === 'high' && suggested > policy.levels.maxLevelAtHighRisk) {
    suggested = policy.levels.maxLevelAtHighRisk;
    reasons.push(`Risk is high (${pct(r.value)}), so delegation is capped at level ${suggested}.`);
  } else {
    reasons.push(`Risk is ${band} (${pct(r.value)}).`);
  }

  const level: Level = override ?? suggested;
  const overridden = override !== null && override !== suggested;
  if (overridden) {
    reasons.push(`You set level ${override} yourself; the policy would have chosen ${suggested}.`);
  }

  const definition = policy.levelDefinitions[level];
  // A plan gate only makes sense when the agent will write or propose a multi-step change.
  const planGate = level >= 1 && band !== 'low';
  if (planGate) reasons.push('Because the task is not low-risk, the agent proposes a plan before writing code.');

  const reviewEachEdit = definition.allowWrite && (level <= 2 || band === 'high');

  return { level, suggestedLevel: suggested, overridden, definition, familiarity: f, risk: r, riskBand: band, planGate, reviewEachEdit, reasons };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
