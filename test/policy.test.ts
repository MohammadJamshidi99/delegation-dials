import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'path';
import { loadPolicy } from '../src/policy/loadPolicy';
import { decide } from '../src/policy/policy';
import { estimateFamiliarity } from '../src/policy/estimator';
import { FadingTracker } from '../src/policy/fading';
import { FamiliaritySignals, RiskSignals } from '../src/policy/types';

// Compiled to out/test/, so the policy lives two levels up.
const policy = loadPolicy(path.join(__dirname, '..', '..', 'policy', 'default-policy.yaml'));

const stranger: FamiliaritySignals = { authorshipShare: 0, recentCommits: 0, dwellMinutes: 1, comprehensionAccuracy: null };
const owner: FamiliaritySignals = { authorshipShare: 0.9, recentCommits: 10, dwellMinutes: 25, comprehensionAccuracy: 0.9 };
const lowRisk: RiskSignals = { paths: ['src/utils/format.ts'], taskText: 'rename the helper and add a docstring', estimatedFiles: 1, hasTests: true };
const highRisk: RiskSignals = { paths: ['src/auth/session.ts'], taskText: 'refresh the token on expiry', estimatedFiles: 2, hasTests: false };

test('unfamiliar code, low risk -> suggest only, no plan gate', () => {
  const d = decide(stranger, lowRisk, policy);
  assert.equal(d.level, 0);
  assert.equal(d.definition.allowWrite, false);
  assert.equal(d.planGate, false);
  assert.equal(d.riskBand, 'low');
});

test('own, active code, low risk -> autonomous without per-edit review', () => {
  const d = decide(owner, lowRisk, policy);
  assert.equal(d.level, 3);
  assert.equal(d.reviewEachEdit, false);
  assert.equal(d.planGate, false);
});

test('high risk caps an expert at level 2 and adds plan gate + review', () => {
  const d = decide(owner, highRisk, policy);
  assert.equal(d.riskBand, 'high');
  assert.equal(d.suggestedLevel, 2);
  assert.equal(d.planGate, true);
  assert.equal(d.reviewEachEdit, true);
  assert.ok(d.reasons.some((r) => r.includes('capped')));
});

test('medium risk adds a plan gate without capping', () => {
  const mid: FamiliaritySignals = { authorshipShare: 0.6, recentCommits: 5, dwellMinutes: 10, comprehensionAccuracy: null };
  const medium: RiskSignals = { paths: ['src/users/admin.ts'], taskText: 'delete users without a password', estimatedFiles: 3, hasTests: false };
  const d = decide(mid, medium, policy);
  assert.equal(d.riskBand, 'medium');
  assert.equal(d.level, 2);
  assert.equal(d.planGate, true);
});

test('developer override wins and the disagreement is recorded', () => {
  const d = decide(stranger, lowRisk, policy, 3);
  assert.equal(d.level, 3);
  assert.equal(d.suggestedLevel, 0);
  assert.equal(d.overridden, true);
  assert.ok(d.reasons.some((r) => r.includes('You set level 3')));
});

test('missing git authorship is ignored, not counted as zero', () => {
  const withGit = estimateFamiliarity({ authorshipShare: 1, recentCommits: 10, dwellMinutes: 20, comprehensionAccuracy: 1 }, policy);
  const noGit = estimateFamiliarity({ authorshipShare: null, recentCommits: 10, dwellMinutes: 20, comprehensionAccuracy: 1 }, policy);
  assert.equal(withGit.value, 1);
  assert.equal(noGit.value, 1);
  assert.equal(noGit.contributions.find((c) => c.factor === 'authorship'), undefined);
});

test('fading halves check probability per correct answer and resets on a wrong one', () => {
  const t = new FadingTracker(policy);
  assert.equal(t.probability('a.ts', 0.8), 0.8);
  t.record('a.ts', true);
  assert.equal(t.probability('a.ts', 0.8), 0.4);
  t.record('a.ts', true);
  assert.equal(t.probability('a.ts', 0.8), 0.2);
  assert.equal(t.probability('b.ts', 0.8), 0.8, 'fading is per file');
  t.record('a.ts', false);
  assert.equal(t.probability('a.ts', 0.8), 0.8);
  assert.equal(t.accuracy(), 2 / 3);
  assert.equal(t.shouldAsk('a.ts', 0.8, 0.79), true);
  assert.equal(t.shouldAsk('a.ts', 0.8, 0.81), false);
});

test('workspace override file is merged over defaults', () => {
  const fs = require('fs') as typeof import('fs');
  const os = require('os') as typeof import('os');
  const tmp = path.join(os.tmpdir(), `dd-policy-${process.pid}.yaml`);
  fs.writeFileSync(tmp, 'levels:\n  maxLevelAtHighRisk: 1\n');
  const p = loadPolicy(path.join(__dirname, '..', '..', 'policy', 'default-policy.yaml'), tmp);
  assert.equal(p.levels.maxLevelAtHighRisk, 1);
  assert.deepEqual(p.levels.bands, [0.25, 0.5, 0.75]);
  assert.equal(decide(owner, highRisk, p).level, 1);
  fs.unlinkSync(tmp);
});

test('comprehension accuracy is per file: understanding one file says nothing about another', () => {
  const t = new FadingTracker(policy);
  t.record('src/auth/session.js', true);
  assert.equal(t.accuracy('src/auth/session.js'), 1);
  assert.equal(t.accuracy('src/orders/cart.js'), null, 'no evidence for an untouched file');
  const d = decide({ authorshipShare: 0, recentCommits: 0, dwellMinutes: 0, comprehensionAccuracy: t.accuracy('src/orders/cart.js') }, lowRisk, policy);
  assert.equal(d.level, 0, 'untouched colleague file stays at level 0');
});

test('comprehension accuracy is tracked per file: understanding one file says nothing about another', () => {
  const t = new FadingTracker(policy);
  t.record('src/auth/session.js', true);
  t.record('src/auth/session.js', true);
  assert.equal(t.accuracy('src/auth/session.js'), 1);
  assert.equal(t.accuracy('src/orders/cart.js'), null, 'unseen file has no evidence');
  const cart = decide({ authorshipShare: 0, recentCommits: 0, dwellMinutes: 0, comprehensionAccuracy: t.accuracy('src/orders/cart.js') },
    { paths: ['src/orders/cart.js'], taskText: 'add validation', estimatedFiles: 1, hasTests: true }, policy);
  assert.equal(cart.level, 0, 'no leak from session.js into cart.js');
});
