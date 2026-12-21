import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { AgentUI, announcesNextStep, extractTextToolCall, runAgent, withholdLongCode } from '../src/agent/loop';
import { ChatMessage, ChatResult, LLMProvider, ToolDef } from '../src/agent/provider';
import { ProposedEdit, WorkspaceAccess } from '../src/agent/tools';
import { FadingTracker } from '../src/policy/fading';
import { loadPolicy } from '../src/policy/loadPolicy';
import { decide } from '../src/policy/policy';
import { Level } from '../src/policy/types';
import { estimateFiles, hasTestsNear, mentionedPaths } from '../src/signals/risk';
import { DwellTracker } from '../src/signals/familiarity';
import { EventLogger } from '../src/telemetry/logger';

const policy = loadPolicy(path.join(__dirname, '..', '..', 'policy', 'default-policy.yaml'));

/** Replays a fixed script of model replies and records what tools were offered. */
class ScriptedProvider implements LLMProvider {
  offered: string[][] = [];
  constructor(private script: ChatResult[]) {}
  async chat(_m: ChatMessage[], tools?: ToolDef[]): Promise<ChatResult> {
    this.offered.push((tools ?? []).map((t) => t.name));
    const next = this.script.shift();
    if (!next) throw new Error('script exhausted');
    return next;
  }
}

const call = (name: string, args: object, id = name) => ({ id, type: 'function' as const, function: { name, arguments: JSON.stringify(args) } });

class MemoryWorkspace implements WorkspaceAccess {
  constructor(public files: Record<string, string>) {}
  async listFiles() { return Object.keys(this.files); }
  async readFile(p: string) { return this.files[p] ?? null; }
  async searchText() { return []; }
}

class FakeUI implements AgentUI {
  answers: string[] = [];
  applied: ProposedEdit[] = [];
  constructor(private opts: { acceptEdits?: boolean; plan?: 'accept' | 'cancel' } = {}) {}
  progress() {}
  async showAnswer(md: string) { this.answers.push(md); }
  async reviewPlan() { return { action: this.opts.plan ?? 'accept' } as any; }
  async reviewEdit() { return { accepted: this.opts.acceptEdits ?? true }; }
  async applyEdit(e: ProposedEdit) { this.applied.push(e); }
  async askQuestion(_q: string): Promise<string | undefined> { return undefined; }
  disputeNext = false;
  async showFeedback() { return this.disputeNext; }
}

function setup(level: Level, riskText = 'tidy up the helper') {
  const decision = decide(
    { authorshipShare: 0.5, recentCommits: 3, dwellMinutes: 5, comprehensionAccuracy: null },
    { paths: ['src/util.ts'], taskText: riskText, estimatedFiles: 1, hasTests: true },
    policy,
    level,
  );
  const logFile = path.join(os.tmpdir(), `dd-log-${process.pid}-${Math.random()}.jsonl`);
  const logger = new EventLogger(logFile, 'P00', true, 'salt');
  return { decision, logger, logFile, fading: new FadingTracker(policy) };
}

test('level 2: edit is reviewed, accepted, applied and logged without leaking the path', async () => {
  const { decision, logger, logFile, fading } = setup(2);
  const ws = new MemoryWorkspace({ 'src/util.ts': 'export const x = 1;\n' });
  const provider = new ScriptedProvider([
    { content: null, toolCalls: [call('read_file', { path: 'src/util.ts' })] },
    { content: null, toolCalls: [call('propose_edit', { path: 'src/util.ts', old_text: 'x = 1', new_text: 'x = 2', rationale: 'bump' })] },
    { content: 'Changed x to 2.', toolCalls: [] },
  ]);
  const ui = new FakeUI({ acceptEdits: true });
  // Base check probability at level 2 is 0.25; force "no check" by giving perfect fading streak.
  for (let i = 0; i < 20; i++) fading.record('src/util.ts', true);

  const res = await runAgent('bump x', decision, 'src/util.ts', { provider, workspace: ws, ui, logger, fading });

  assert.equal(res.editsApplied, 1);
  assert.equal(ui.applied[0].after, 'export const x = 2;\n');
  assert.ok(provider.offered[0].includes('propose_edit'));
  const log = fs.readFileSync(logFile, 'utf8');
  assert.ok(log.includes('"type":"edit_reviewed"'));
  assert.ok(!log.includes('src/util.ts'), 'paths must be hashed in the log');
  fs.unlinkSync(logFile);
});

test('level 0: the write tool is not even offered, and a forced call is refused', async () => {
  const { decision, logger, logFile, fading } = setup(0);
  const ws = new MemoryWorkspace({ 'src/util.ts': 'export const x = 1;\n' });
  const provider = new ScriptedProvider([
    { content: null, toolCalls: [call('propose_edit', { path: 'src/util.ts', old_text: 'x = 1', new_text: 'x = 2', rationale: '' })] },
    { content: 'You could change the constant on line 1.', toolCalls: [] },
  ]);
  const ui = new FakeUI();
  for (let i = 0; i < 20; i++) fading.record('src/util.ts', true);

  const res = await runAgent('bump x', decision, 'src/util.ts', { provider, workspace: ws, ui, logger, fading });

  assert.equal(res.editsApplied, 0);
  assert.equal(ui.applied.length, 0);
  assert.ok(!provider.offered[0].includes('propose_edit'));
  assert.match(ui.answers[0], /line 1/);
  fs.unlinkSync(logFile);
});

test('rejected plan cancels the task before any code is written', async () => {
  const { decision, logger, logFile, fading } = setup(2, 'migrate the password table and delete old tokens');
  assert.equal(decision.planGate, true);
  const provider = new ScriptedProvider([{ content: '1. Write migration\n2. Delete tokens', toolCalls: [] }]);
  const ui = new FakeUI({ plan: 'cancel' });

  const res = await runAgent('migrate', decision, 'src/util.ts', { provider, workspace: new MemoryWorkspace({}), ui, logger, fading });

  assert.equal(res.status, 'cancelled');
  assert.equal(ui.applied.length, 0);
  fs.unlinkSync(logFile);
});

test('invalid edits are returned to the model as errors, not applied', async () => {
  const { decision, logger, logFile, fading } = setup(3);
  const ws = new MemoryWorkspace({ 'a.ts': 'foo\nfoo\n' });
  const provider = new ScriptedProvider([
    { content: null, toolCalls: [call('propose_edit', { path: 'a.ts', old_text: 'foo', new_text: 'bar', rationale: '' })] },
    { content: 'Could not apply.', toolCalls: [] },
  ]);
  const ui = new FakeUI();
  const res = await runAgent('rename foo', decision, null, { provider, workspace: ws, ui, logger, fading });
  assert.equal(res.editsApplied, 0);
  fs.unlinkSync(logFile);
});

test('risk heuristics: tests nearby, file estimate, mentioned paths', async () => {
  const existing = new Set(['src/user.test.ts', 'tests/test_models.py']);
  const exists = async (p: string) => existing.has(p);
  assert.equal(await hasTestsNear('src/user.ts', exists), true);
  assert.equal(await hasTestsNear('app/models.py', exists), true);
  assert.equal(await hasTestsNear('src/order.ts', exists), false);
  assert.equal(estimateFiles('fix the typo'), 1);
  assert.equal(estimateFiles('rename the util across the project'), 4);
  assert.deepEqual(mentionedPaths('update src/a.ts and lib/b.py'), ['src/a.ts', 'lib/b.py']);
});

test('dwell tracker accumulates focused time per file', () => {
  const d = new DwellTracker();
  d.focus('a.ts', 0);
  d.focus('b.ts', 120_000);
  d.focus('a.ts', 180_000);
  assert.equal(d.minutes('a.ts', 240_000), 3);
  assert.equal(d.minutes('b.ts', 240_000), 1);
});

test('a tool call written as text (as small local models do) is recovered and executed', async () => {
  const { decision, logger, logFile, fading } = setup(0);
  const ws = new MemoryWorkspace({ 'src/util.ts': 'export const x = 1;\n' });
  const textCall =
    'Let us look first.\n\n```json\n{"name": "read_file", "arguments": {"path": "src/util.ts"}}\n```\n\nLet\'s assume we find...';
  const provider = new ScriptedProvider([
    { content: textCall, toolCalls: [] },
    { content: 'Line 1 defines x = 1.', toolCalls: [] },
  ]);
  const ui = new FakeUI();
  for (let i = 0; i < 20; i++) fading.record('src/util.ts', true);
  await runAgent('explain x', decision, 'src/util.ts', { provider, workspace: ws, ui, logger, fading });
  assert.equal(ui.answers[0], 'Line 1 defines x = 1.', 'the invented continuation is discarded');
  fs.unlinkSync(logFile);
});

test('extractTextToolCall: only known tools, handles braces inside strings', () => {
  assert.equal(extractTextToolCall('{"name": "delete_everything", "arguments": {}}', ['read_file']), null);
  assert.equal(extractTextToolCall('no tool here', ['read_file']), null);
  const c = extractTextToolCall('x {"name":"search_text","arguments":{"query":"a { b } c"}} y', ['search_text'])!;
  assert.equal(c.function.name, 'search_text');
  assert.deepEqual(JSON.parse(c.function.arguments), { query: 'a { b } c' });
});

test('the open file is included in the first request so the agent does not have to guess', async () => {
  const { decision, logger, logFile, fading } = setup(0);
  const ws = new MemoryWorkspace({ 'src/auth/session.js': 'const SESSION_TTL_MS = 30 * 60 * 1000;\n' });
  let firstUser = '';
  const provider: LLMProvider = {
    async chat(m) {
      firstUser = firstUser || (m.find((x) => x.role === 'user')?.content ?? '');
      return { content: 'ok', toolCalls: [] };
    },
  };
  for (let i = 0; i < 20; i++) fading.record('src/auth/session.js', true);
  await runAgent('make it expire', decision, 'src/auth/session.js', { provider, workspace: ws, ui: new FakeUI(), logger, fading });
  assert.match(firstUser, /SESSION_TTL_MS = 30 \* 60 \* 1000/);
  fs.unlinkSync(logFile);
});

test('a developer can dispute a wrong grading; their verdict counts and the dispute is logged', async () => {
  const { decision, logger, logFile, fading } = setup(0);
  const ws = new MemoryWorkspace({ 'src/s.js': 's.last = now(); if (now() - s.last > TTL) expire();\n' });
  const provider = new ScriptedProvider([
    { content: 'Move the update after the check.', toolCalls: [] },
    { content: '{"question": "Does it expire?", "reference_answer": "Yes, after 30 minutes."}', toolCalls: [] },
    { content: '{"correct": false, "feedback": "It never expires because last is set first."}', toolCalls: [] },
  ]);
  const ui = new FakeUI();
  ui.askQuestion = async () => 'It never expires, the update happens before the check.';
  ui.disputeNext = true;
  // Force the check to happen: base rate 0.8, draw is random, so retry until asked.
  const realRandom = Math.random;
  Math.random = () => 0;
  try {
    const res = await runAgent('fix expiry', decision, 'src/s.js', { provider, workspace: ws, ui, logger, fading });
    assert.equal(res.checksAsked, 1);
  } finally {
    Math.random = realRandom;
  }
  assert.equal(fading.accuracy(), 1, 'disputed "incorrect" counts as correct');
  const event = fs.readFileSync(logFile, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((e) => e.type === 'comprehension_check');
  assert.equal(event.graderVerdict, false);
  assert.equal(event.disputed, true);
  assert.equal(event.correct, true);
  fs.unlinkSync(logFile);
});

test('levels 0-1: long code blocks are withheld by the extension, short snippets stay', async () => {
  const long = '```javascript\n' + Array.from({ length: 20 }, (_, i) => `line${i};`).join('\n') + '\n```';
  const short = '```js\nif (!s) return null;\n```';
  let count = 0;
  const out = withholdLongCode(`Steps...\n${short}\n${long}\nDone.`, 1, (n) => (count = n));
  assert.ok(out.includes('if (!s) return null;'), 'short snippet kept');
  assert.ok(!out.includes('line19;'), 'long block removed');
  assert.match(out, /20-line javascript solution was withheld at level 1/);
  assert.equal(count, 1);

  // End to end: at level 0 the developer never sees the long block.
  const { decision, logger, logFile, fading } = setup(0);
  const provider = new ScriptedProvider([{ content: `Do this:\n${long}`, toolCalls: [] }]);
  const ui = new FakeUI();
  for (let i = 0; i < 20; i++) fading.record('src/util.ts', true);
  await runAgent('t', decision, 'src/util.ts', { provider, workspace: new MemoryWorkspace({ 'src/util.ts': 'x' }), ui, logger, fading });
  assert.ok(!ui.answers[0].includes('line19;'));
  assert.ok(fs.readFileSync(logFile, 'utf8').includes('"type":"code_withheld"'));
  fs.unlinkSync(logFile);
});

test('level 2+: code is shown in full', async () => {
  const long = '```js\n' + Array.from({ length: 20 }, (_, i) => `l${i};`).join('\n') + '\n```';
  const { decision, logger, logFile, fading } = setup(2);
  const provider = new ScriptedProvider([{ content: long, toolCalls: [] }]);
  const ui = new FakeUI();
  await runAgent('t', decision, null, { provider, workspace: new MemoryWorkspace({}), ui, logger, fading });
  assert.ok(ui.answers[0].includes('l19;'));
  fs.unlinkSync(logFile);
});

test('edits match despite Windows line endings and indentation drift, and keep CRLF', async () => {
  const { prepareEdit } = await import('../src/agent/tools');
  const ws = new MemoryWorkspace({ 'f.js': 'function slugify(t) {\r\n  return t;\r\n}\r\n' });
  const e = await prepareEdit(ws, { path: 'f.js', old_text: 'function slugify(t) {\n    return t;\n}', new_text: 'function toSlug(t) {\n  return t;\n}', rationale: 'r' });
  assert.notEqual(typeof e, 'string', String(e));
  assert.equal((e as any).after, 'function toSlug(t) {\r\n  return t;\r\n}\r\n');
  const miss = await prepareEdit(ws, { path: 'f.js', old_text: 'nope', new_text: 'x' });
  assert.equal(typeof miss, 'string');
});

test('an agent that announces its next step and stops is nudged to carry it out', async () => {
  const { decision, logger, logFile, fading } = setup(2);
  const ws = new MemoryWorkspace({ 'src/f.js': 'function slugify() {}\n', 'src/f.test.js': 'slugify();\n' });
  const provider = new ScriptedProvider([
    { content: null, toolCalls: [call('propose_edit', { path: 'src/f.js', old_text: 'slugify', new_text: 'toSlug', rationale: 'rename' }, 'a')] },
    { content: "Next, we need to update the test. Let's find the test file.", toolCalls: [] },
    { content: null, toolCalls: [call('propose_edit', { path: 'src/f.test.js', old_text: 'slugify', new_text: 'toSlug', rationale: 'test' }, 'b')] },
    { content: 'Renamed slugify to toSlug in the code and its test.', toolCalls: [] },
  ]);
  const ui = new FakeUI({ acceptEdits: true });
  for (const f of ['src/f.js', 'src/f.test.js']) for (let i = 0; i < 20; i++) fading.record(f, true);
  const res = await runAgent('rename', decision, 'src/f.js', { provider, workspace: ws, ui, logger, fading });
  assert.equal(res.editsApplied, 2);
  assert.match(ui.answers[0], /Renamed/);
  fs.unlinkSync(logFile);
});

test('announcesNextStep: detects announcements, ignores summaries', () => {
  assert.equal(announcesNextStep("Let's find the test file for format.js."), true);
  assert.equal(announcesNextStep('Next, we need to update the test.'), true);
  assert.equal(announcesNextStep('Renamed slugify to toSlug and updated the test.'), false);
});

test('an edit that changes nothing is rejected before review', async () => {
  const { prepareEdit } = await import('../src/agent/tools');
  const ws = new MemoryWorkspace({ 'f.js': 'function slugify(t) {}\n' });
  const e = await prepareEdit(ws, { path: 'f.js', old_text: 'function slugify(t) {}', new_text: 'function slugify(t) {}', rationale: 'rename' });
  assert.equal(typeof e, 'string');
  assert.match(e as string, /changes nothing/);
});
