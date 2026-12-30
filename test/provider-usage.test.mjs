// Usage reporting and read-only consultation, against stand-in CLIs only. The
// numbers are made up; no real account, model or network is involved.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { STORE, ORIGIN, cleanup } from './_seed.mjs';
import { runCodex, planWithCodex } from '../server/codex.js';
import { runClaude, planWithClaude } from '../server/claude.js';
import { claudeUsage, codexUsage, reportUsage } from '../server/provider-usage.js';

after(() => cleanup());
const src = join(STORE, 'app'), seen = join(STORE, 'seen.json');
mkdirSync(src, { recursive: true });
process.env.SHOW_AND_TELL_CODEX = join(STORE, 'fake-codex');
process.env.SHOW_AND_TELL_CLAUDE = join(STORE, 'fake-claude');

const done = { action: 'resolve', message: 'Bigger headline.', verification: 'Read it back.' };
const plan = { action: 'plan', message: 'The size comes from .hero h1.', verification: 'Read app.css. Nothing changed.' };
const unknown = [null, '', 'edit', 'Explain', 'toString', '__proto__', true, ['explain'], {}];
const lines = (...events) => events.map(e => JSON.stringify(e) + '\n').join('');
const turn = (input_tokens, cached_input_tokens, output_tokens) =>
  ({ type: 'turn.completed', usage: { input_tokens, cached_input_tokens, output_tokens } });

const stub = (file, body) => writeFileSync(file, `#!/usr/bin/env node
const fs = require('node:fs'), args = process.argv.slice(2), input = fs.readFileSync(0, 'utf8');
fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ args, input }));
${body}`, { mode: 0o755 });
const print = text => `fs.writeSync(1, ${JSON.stringify(text)});\n`;
const codex = (stdout, result = done, more = '') => stub(process.env.SHOW_AND_TELL_CODEX,
  `fs.writeFileSync(args[args.indexOf('--output-last-message') + 1], ${JSON.stringify(JSON.stringify(result))});\n` + print(stdout) + more);
const claude = (result, more = '') => stub(process.env.SHOW_AND_TELL_CLAUDE, print(JSON.stringify(result)) + more);
const last = () => JSON.parse(readFileSync(seen, 'utf8'));
const value = flag => { const { args } = last(); return args[args.indexOf(flag) + 1]; };

/** Run with a usage listener: the answer, and every report it made. */
async function using(run, extra = {}) {
  const reports = [];
  const result = await run({ src, origin: ORIGIN, feedback: 'NOTE-TEXT', signal: new AbortController().signal,
    timeout: 10000, onUsage: u => reports.push(u), ...extra });
  return { result, reports };
}

const feed = (text, step = text.length) => {
  const usage = codexUsage(), bytes = Buffer.from(text);
  for (let i = 0; i < bytes.length; i += step) usage.data(bytes.subarray(i, i + step));
  return usage.total();
};

test('Codex turns are added up from any chunking, and cached stays a part of input', () => {
  const text = lines({ type: 'thread.started' }, turn(100, 80, 10), { type: 'item.completed', item: { text: 'é' } }, turn(50, 0, 5));
  for (const step of [1, 7, text.length]) assert.deepEqual(feed(text, step), { input: 150, output: 15, cached: 80 });
  assert.deepEqual(feed(text.trimEnd()), { input: 150, output: 15, cached: 80 });
});

test('Codex lines that are long, broken or only quote an event are not counted', () => {
  const quoted = { type: 'item.completed', item: { text: JSON.stringify(turn(999, 0, 999)) } };
  const huge = { ...turn(999, 0, 999), pad: 'x'.repeat(20000) };
  for (const step of [1000, 1 << 20]) {
    assert.deepEqual(feed(lines(quoted, huge) + '{"turn.completed\n' + lines(turn(3, 1, 2)), step), { input: 3, output: 2, cached: 1 });
  }
  for (const text of ['', 'not json\n', 'null\n', lines(quoted), lines({ type: 'turn.completed' }), lines({ type: 'turn.completed', usage: null })]) {
    assert.equal(feed(text), undefined, text);
  }
});

test('an unknown number is left out, and makes a total over several turns unknown', () => {
  assert.deepEqual(feed(lines(turn(5, undefined, 2))), { input: 5, output: 2 });
  assert.deepEqual(feed(lines(turn(5, 1, 2), turn(5, 1, undefined))), { input: 10, cached: 2 });
  assert.deepEqual(feed(lines(turn(-1, '3', 2))), { output: 2 });
  assert.deepEqual(feed(lines(turn(5, 6, 2))), { input: 5, output: 2 });
  assert.deepEqual(feed(lines(turn(1e308, 0, 2), turn(1e308, 0, 2))), { output: 4, cached: 0 });
  assert.deepEqual(feed(lines(turn(0, 0, 0))), { input: 0, output: 0, cached: 0 });
});

test('Claude input takes in cache reads and writes once, and cost is only what it reported', () => {
  const usage = { input_tokens: 10, cache_read_input_tokens: 70, cache_creation_input_tokens: 20, output_tokens: 5 };
  assert.deepEqual(claudeUsage({ usage, total_cost_usd: 0.25 }), { input: 100, output: 5, cached: 70, usd: 0.25 });
  assert.deepEqual(claudeUsage({ usage }), { input: 100, output: 5, cached: 70 });
  assert.deepEqual(claudeUsage({ total_cost_usd: 0 }), { usd: 0 });
  assert.deepEqual(claudeUsage({ usage: { input_tokens: 10, cache_read_input_tokens: null } }), { input: 10 });
  assert.deepEqual(claudeUsage({ usage: { ...usage, cache_creation_input_tokens: -1 } }), { output: 5, cached: 70 });
  assert.deepEqual(claudeUsage({ usage: { cache_read_input_tokens: 70, output_tokens: 5 } }), { output: 5, cached: 70 });
  for (const bad of [undefined, null, 'x', {}, { usage: null }, { usage: { input_tokens: '10' }, total_cost_usd: '1' }]) {
    assert.equal(claudeUsage(bad), undefined, JSON.stringify(bad));
  }
});

test('Codex reports once, keeps the last-message answer, and streams only when asked', async () => {
  codex(lines(turn(100, 80, 10), { type: 'item.completed', item: { text: 'x'.repeat(100000) } }, turn(50, 0, 5)));
  const { result, reports } = await using(runCodex);
  assert.deepEqual(result, done);
  assert.deepEqual(reports, [{ input: 150, output: 15, cached: 80 }]);
  assert.ok(last().args.includes('--json'));
  assert.equal(value('--sandbox'), 'workspace-write');

  assert.deepEqual((await using(runCodex, { onUsage: undefined })).result, done);
  assert.ok(!last().args.includes('--json'));
});

test('Claude reports once, and only when it said something', async () => {
  const usage = { input_tokens: 10, cache_read_input_tokens: 70, cache_creation_input_tokens: 20, output_tokens: 5 };
  claude({ is_error: false, structured_output: done, usage, total_cost_usd: 0.25 });
  assert.deepEqual(await using(runClaude), { result: done, reports: [{ input: 100, output: 5, cached: 70, usd: 0.25 }] });
  assert.equal(value('--tools'), 'Read,Edit,Write,Glob,Grep');
  assert.equal(value('--permission-mode'), 'acceptEdits');
  claude({ is_error: false, structured_output: done });
  assert.deepEqual(await using(runClaude), { result: done, reports: [] });
});

test('a failed or timed out run still reports what it used', async () => {
  codex(lines(turn(4, 1, 2)), done, 'process.exitCode = 1;');
  const stopped = await using(runCodex);
  assert.equal(stopped.result.action, 'blocked');
  assert.deepEqual(stopped.reports, [{ input: 4, output: 2, cached: 1 }]);

  codex(lines(turn(4, 1, 2)), done, 'setInterval(() => {}, 1000);');
  const slow = await using(runCodex, { timeout: 1500 });
  assert.match(slow.result.message, /Timed out/);
  assert.deepEqual(slow.reports, [{ input: 4, output: 2, cached: 1 }]);

  claude({ is_error: true, usage: { input_tokens: 4, output_tokens: 2 } }, 'process.exitCode = 1;');
  const refused = await using(runClaude);
  assert.equal(refused.result.action, 'blocked');
  assert.deepEqual(refused.reports, [{ input: 4, output: 2 }]);
});

test('planning reports usage too', async () => {
  const answer = { checks: [], human: true }, ask = { request: 'Make it nicer', schema: { type: 'object' } };
  codex(lines(turn(4, 1, 2)), answer);
  assert.deepEqual(await using(planWithCodex, ask), { result: answer, reports: [{ input: 4, output: 2, cached: 1 }] });
  assert.equal(value('--sandbox'), 'read-only');
  claude({ is_error: false, structured_output: answer, total_cost_usd: 0.5 });
  assert.deepEqual(await using(planWithClaude, ask), { result: answer, reports: [{ usd: 0.5 }] });
  assert.equal(value('--tools'), '');
});

test('a listener that throws or rejects cannot fail the run', async () => {
  codex(lines(turn(4, 1, 2)));
  for (const onUsage of [() => { throw new Error('no'); }, async () => { throw new Error('no'); }]) {
    assert.deepEqual((await using(runCodex, { onUsage })).result, done);
  }
  assert.doesNotThrow(() => reportUsage(undefined, { input: 1 }));
});

for (const consult of ['explain', 'critique', 'propose']) {
  test(`${consult} is read-only with both agents and returns a plan`, async () => {
    codex('', plan);
    assert.deepEqual((await using(runCodex, { consult })).result, plan);
    assert.equal(value('--sandbox'), 'read-only');
    assert.ok(!last().args.some(a => /workspace-write|danger|bypass|full-auto/.test(a)));
    assert.match(last().input, /read-only consultation[\s\S]*Never edit[\s\S]*NOTE-TEXT/);

    claude({ is_error: false, structured_output: plan });
    assert.deepEqual((await using(runClaude, { consult, pictures: [join(STORE, 'shots', 'a.png')] })).result, plan);
    assert.equal(value('--tools'), 'Read,Glob,Grep');
    assert.equal(value('--permission-mode'), 'default');
    assert.ok(last().args.includes('--restricted'));
    assert.equal(value('--add-dir'), join(STORE, 'shots'));
    const { deny } = JSON.parse(value('--settings')).permissions;
    for (const rule of ['Edit', 'Write', 'NotebookEdit', 'Bash', 'Read(**/.env)']) assert.ok(deny.includes(rule), rule);
    assert.doesNotMatch(last().input, /Otherwise edit the source/);
  });
}

test('a consultation cannot resolve a note', async () => {
  for (const answer of [done, { ...plan, action: 'ask' }, { ...plan, message: '' }]) {
    codex('', answer);
    claude({ is_error: false, structured_output: answer });
    for (const run of [runCodex, runClaude]) {
      const { result } = await using(run, { consult: 'propose' });
      assert.equal(result.action, 'blocked');
      assert.match(result.message, /No usable result/);
    }
  }
});

test('an unknown consultation starts nothing, so it can never become an edit', async () => {
  codex('');
  claude({ is_error: false, structured_output: done });
  rmSync(seen, { force: true });
  for (const consult of unknown) {
    for (const run of [runCodex, runClaude]) {
      const { result, reports } = await using(run, { consult });
      assert.equal(result.action, 'blocked', String(consult));
      assert.match(result.message, /Unknown consultation/);
      assert.deepEqual(reports, []);
    }
  }
  assert.ok(!existsSync(seen));
});
