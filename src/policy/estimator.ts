import { FamiliaritySignals, Policy, RiskBand, RiskSignals, Score } from './types';

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));

/**
 * Familiarity: how well the developer knows *this* code right now.
 * Missing signals (no git, no answers yet) are dropped and the remaining
 * weights are renormalised, instead of being counted as zero.
 */
export function estimateFamiliarity(s: FamiliaritySignals, p: Policy): Score {
  const w = p.familiarity.weights;
  const sat = p.familiarity.saturation;
  const parts: Score['contributions'] = [];

  if (s.authorshipShare !== null) {
    parts.push({
      factor: 'authorship',
      value: clamp01(s.authorshipShare),
      weight: w.authorship,
      note: `you last wrote ${Math.round(clamp01(s.authorshipShare) * 100)}% of these lines`,
    });
  }
  parts.push({
    factor: 'recentActivity',
    value: clamp01(s.recentCommits / sat.recentCommits),
    weight: w.recentActivity,
    note: `${s.recentCommits} of your commits touched this file recently`,
  });
  parts.push({
    factor: 'dwell',
    value: clamp01(s.dwellMinutes / sat.dwellMinutes),
    weight: w.dwell,
    note: `${Math.round(s.dwellMinutes)} min with this file open in this session`,
  });
  if (s.comprehensionAccuracy !== null) {
    parts.push({
      factor: 'comprehension',
      value: clamp01(s.comprehensionAccuracy),
      weight: w.comprehension,
      note: `${Math.round(clamp01(s.comprehensionAccuracy) * 100)}% correct on recent comprehension checks`,
    });
  }
  return combine(parts);
}

/** Risk: how costly a misunderstood or wrong change would be. */
export function estimateRisk(s: RiskSignals, p: Policy): Score {
  const w = p.risk.weights;
  const pathRes = p.risk.sensitivePaths.map((r) => new RegExp(r, 'i'));
  const sensitive = s.paths.filter((path) => pathRes.some((re) => re.test(path.replace(/\\/g, '/'))));
  const words = p.risk.sensitiveTaskWords.filter((word) =>
    new RegExp(`\\b${escapeRe(word)}`, 'i').test(s.taskText),
  );

  const parts: Score['contributions'] = [
    {
      factor: 'sensitivePath',
      value: sensitive.length > 0 ? 1 : 0,
      weight: w.sensitivePath,
      note: sensitive.length > 0 ? `touches a sensitive area (${sensitive[0]})` : 'no sensitive paths',
    },
    {
      factor: 'taskWords',
      value: clamp01(words.length / 2),
      weight: w.taskWords,
      note: words.length > 0 ? `task mentions: ${words.join(', ')}` : 'no risky terms in the task',
    },
    {
      factor: 'scope',
      value: clamp01((s.estimatedFiles - 1) / Math.max(1, p.risk.scopeSaturationFiles - 1)),
      weight: w.scope,
      note: `likely touches ~${s.estimatedFiles} file(s)`,
    },
    {
      factor: 'noTests',
      value: s.hasTests ? 0 : 1,
      weight: w.noTests,
      note: s.hasTests ? 'tests exist' : 'no tests found nearby',
    },
  ];
  return combine(parts);
}

export function riskBand(risk: number, p: Policy): RiskBand {
  if (risk >= p.risk.thresholds.high) return 'high';
  if (risk >= p.risk.thresholds.medium) return 'medium';
  return 'low';
}

function combine(parts: Score['contributions']): Score {
  const total = parts.reduce((a, c) => a + c.weight, 0);
  const value = total === 0 ? 0 : parts.reduce((a, c) => a + c.value * c.weight, 0) / total;
  return { value: clamp01(value), contributions: parts };
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
