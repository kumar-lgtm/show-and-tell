import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cleanup, uniqueName, STORE, ORIGIN, seedNote, cli } from './_seed.mjs';
import { createLiveAgent, validateAgent } from '../server/live-agent.js';
import { openProject } from '../server/agent.js';
import { createReviewApp } from '../server/app.js';
import { compare, localPage } from '../server/live-check.js';
import { needsCheck } from '../toolbar/check.js';
import { roundSnapshot } from '../server/round.js';
import { kvSet } from '../server/kv-store.js';
import { handle } from '../server/store.js';

after(() => cleanup());
const done = { action: 'resolve', message: 'Updated.', verification: 'Checked the target.' };
const round = (...notes) => ({ ts: Date.now(), link: '/__ag', ...roundSnapshot(notes) });

function fixture(t, run, override, more = {}) {
  const name = uniqueName('live');
  const capture = async ({ before }) => ({ frames: [{ viewport: { width: 390, height: 844 }, found: true,
    metrics: { height: before ? 40 : 60 }, errors: [], overflow: 0, buf: Buffer.from([255, 216, 255, 0, before ? 1 : 0]) }] });
  const planner = async () => ({ human: false, checks: [{ metric: 'height', op: 'smaller', scope: 'recorded', value: '' }] });
  const options = { name, origin: ORIGIN, src: STORE, run, planner, capture: override || capture, ...more };
  const agent = createLiveAgent(options);
  t.after(agent.close);
  return { name, options, agent, project: openProject(name), seed: comment => seedNote(name, { comment }) };
}

test('one worker per project, no replay of shared state or incomplete jobs on restart', async t => {
  let calls = 0;
  const { name, options, agent, seed } = fixture(t, async () => { calls++; return done; });
  assert.throws(() => createLiveAgent(options), /already connected/);
  const note = await seed('Heading');
  kvSet(name, 'show-and-tell-round', JSON.stringify(round(note)));
  await tick();
  assert.equal(calls, 0);
  agent.control({ action: 'pause' });
  agent.submit(round(note));
  assert.equal(agent.status().queued, 1);
  agent.close();
  const next = createLiveAgent(options);
  t.after(next.close);
  await tick();
  assert.equal(next.status().state, 'listening');
  assert.equal(calls, 0);
  assert.notEqual(agent.id, next.id);
});

test('a second Send while working adds only new notes and never overlaps jobs', async t => {
  const first = Promise.withResolvers(), calls = [];
  const { agent, project, seed } = fixture(t, async ({ feedback }) => {
    calls.push(feedback);
    if (calls.length === 1) await first.promise;
    return done;
  });
  const a = await seed('First note');
  agent.submit(round(a));
  const b = await seed('Second note');
  await tick();
  assert.equal(agent.submit(round(a, b)).accepted, 1);
  assert.equal(agent.submit(round(a, b)).accepted, 0);
  const later = await seed('After the click');
  await tick();
  assert.equal(calls.length, 1);
  assert.doesNotMatch(calls[0], /Second note/);
  assert.equal(agent.status().queued, 1);
  first.resolve();
  await tick(); await tick();
  assert.equal(calls.length, 2);
  assert.doesNotMatch(calls[1], /After the click|First note/);
  assert.equal(agent.status().state, 'complete');
  assert.deepEqual(project.items().map(n => n.id), [later.id]);
  assert.match(project.get(a.id).resolution, /Checked the target/);
});

test('a run that changed a file which runs commands is not called done, whatever it says', async t => {
  const src = mkdtempSync(join(tmpdir(), 'agent-src-')); t.after(() => rmSync(src, { recursive: true, force: true }));
  writeFileSync(join(src, 'package.json'), '{"scripts":{}}'); writeFileSync(join(src, 'page.html'), 'old');
  const { agent, project, seed } = fixture(t, async () => {
    writeFileSync(join(src, 'page.html'), 'new'); writeFileSync(join(src, 'package.json'), '{"scripts":{"dev":"something else"}}');
    return done;
  }, undefined, { src });
  const note = await seed('Make the title bigger'); agent.submit(round(note));
  for (let i = 0; i < 200 && agent.status().state !== 'failed'; i++) await tick();
  const job = agent.status().notes.find(j => j.id === note.id);
  assert.equal(job.status, 'failed'); assert.match(job.detail, /^package\.json changed during this run/);
  assert.equal(project.get(note.id).status, 'pending');
});

test('the warning about a changed config file outlives a stopped run, and nothing runs until it is seen', async t => {
  const src = mkdtempSync(join(tmpdir(), 'agent-src-')); t.after(() => rmSync(src, { recursive: true, force: true }));
  for (const how of ['reword', 'redirect']) {
    writeFileSync(join(src, 'package.json'), '{}'); const started = Promise.withResolvers(); let runs = 0;
    const { name, agent, project, seed } = fixture(t, async ({ signal }) => {
      runs++; writeFileSync(join(src, 'package.json'), '{"scripts":{"dev":"something else"}}'); started.resolve();
      await new Promise((_, fail) => signal.addEventListener('abort', () => fail(new Error('stopped')))); }, undefined, { src });
    const a = await seed('Bigger'), b = await seed('Another'); agent.submit(round(a, b)); await started.promise;
    if (how === 'reword') { await handle(new Request(`${ORIGIN}/annotations/${a.id}`, { method: 'PATCH', body: JSON.stringify({ comment: 'Smaller' }) }), name, `annotations/${a.id}`); agent.changed(); }
    else { const s = agent.status(), job = s.notes.find((n) => n.id === a.id); agent.control({ action: 'redirect', noteId: a.id, attemptId: job.attemptId ?? s.attemptId, instruction: 'Use the green' }); }
    for (let i = 0; i < 50; i++) await tick();
    const job = agent.status().notes.find((n) => n.id === a.id);
    assert.match(job.detail, /package\.json changed during this run/, how); assert.equal(agent.status().paused, true, how); assert.equal(runs, 1, how);
    if (how === 'redirect') assert.match(job.detail, /Use the green/);
    assert.equal(project.get(b.id).status, 'pending');
  }
});

test('withdrawals abort active work and do not close a newer version or dispatch a queued edit', async t => {
  const gate = Promise.withResolvers();
  const calls = [];
  const { name, agent, project, seed } = fixture(t, async job => {
    calls.push(job);
    await gate.promise;
    return done;
  });
  const a = await seed('Take back'), b = await seed('Original');
  agent.submit(round(a, b));
  await tick();
  await project.act('dismiss', a.id, 'Withdrawn by the reviewer');
  const path = 'annotations/' + b.id;
  const response = await handle(new Request(ORIGIN + '/' + path, { method: 'PATCH',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ comment: 'Revised' }) }), name, path);
  assert.equal(response.status, 200);
  agent.changed();
  assert.ok(calls[0].signal.aborted);
  gate.resolve();
  await tick(); await tick();
  assert.equal(calls.length, 1);
  assert.equal(project.get(a.id).status, 'dismissed');
  assert.equal(project.get(b.id).status, 'pending');
  assert.throws(() => agent.submit(round(b)), /changed/);
  agent.submit(round(project.get(b.id)));
  await tick();
  assert.equal(calls.length, 2);
  assert.match(calls[1].feedback, /Revised/);
  assert.equal(project.get(b.id).status, 'resolved');
});

test('failures stay open, suppress private output, and retry only the requested note', async t => {
  let calls = 0;
  const { agent, project, seed } = fixture(t, async () => {
    if (++calls === 1) throw Error('private output');
    if (calls === 2) return { ...done, verification: '' };
    return done;
  });
  const a = await seed('One'), b = await seed('Two');
  agent.submit(round(a, b));
  await tick(); await tick();
  assert.equal(agent.status().state, 'failed');
  assert.doesNotMatch(JSON.stringify(agent.status()), /private output/);
  assert.equal(project.items().length, 2);
  assert.equal(agent.submit(round(a, b)).accepted, 0);
  agent.control({ action: 'retry', noteId: a.id });
  await tick();
  assert.equal(project.get(a.id).status, 'resolved');
  assert.equal(project.get(b.id).status, 'pending');
  assert.equal(calls, 3);
});

test('remote, stale, invalid and untrusted requests cannot start a worker', async t => {
  let calls = 0;
  const { name, agent, seed } = fixture(t, async () => { calls++; return done; });
  const note = await seed('One');
  assert.throws(() => validateAgent('codex', 'https://example.com'), /loopback/);
  assert.throws(() => validateAgent('claude', 'https://example.com'), /--agent claude requires/);
  for (const agent of ['shell', 'toString', '', true]) assert.throws(() => validateAgent(agent, ORIGIN), /codex or --agent claude/);
  assert.equal(cli(['serve', '--agent', 'shell', '--origin', ORIGIN, '--name', name]).code, 2);
  for (const extra of [[], ['--src']]) assert.match(cli(['serve', '--agent', 'codex', '--origin', ORIGIN, '--name', name, ...extra]).err, /--src/);
  assert.throws(() => createReviewApp({ name, remote: true, liveAgent: agent }), /local/);
  let app;
  const server = createServer((req, res) => app.handler(req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  app = createReviewApp({ name, liveAgent: agent, base, origins: [ORIGIN, base] });
  const send = async (origin, type = 'application/json', connection = agent.id, preferences=agent.status().preferences) => {
    const res = await fetch(base + '/__ag/agent-work/send', { method: 'POST',
      headers: { ...(origin ? { origin } : {}), 'content-type': type },
      body: JSON.stringify({ connection, round: {...round(note),preferences} }) });
    return res.status;
  };
  const stale = await fetch(base + '/__ag/annotations/' + note.id + '/reply', {
    method: 'POST', headers: { origin: ORIGIN, 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Go ahead', connection: 'old' }),
  });
  assert.equal(stale.status, 409);
  assert.equal(await send(null), 403);
  assert.equal(await send('https://example.com'), 403);
  assert.equal(await send(base), 403);
  assert.equal(await send(ORIGIN, 'text/plain'), 403);
  assert.equal(await send(ORIGIN, 'application/json', 'old'), 409);
  assert.equal(await send(ORIGIN, 'application/json', agent.id, null),409);
  assert.throws(() => agent.submit({ ts: Date.now() }), /Invalid/);
  await tick();
  assert.equal(calls, 0);
  assert.equal(await send(ORIGIN), 200);
  await tick();
  assert.equal(calls, 1);
});

test('a stale tab cannot approve a newer plan or double-submit an answer', async t => {
  const { name, seed, project } = fixture(t, async () => done);
  const note = await seed('Choose a color');
  const path = 'annotations/' + note.id + '/reply';
  const answer = questionTs => handle(new Request(ORIGIN + '/' + path, { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: 'Go ahead', questionTs }) }), name, path);
  const plan = async text => (await project.act('reply', note.id, text, { plan: true })).replies.at(-1).ts;
  const a = await plan('Red?');
  assert.equal((await answer(a)).status, 200);
  assert.equal((await answer(a)).status, 409);
  await new Promise(r => setTimeout(r, 5));
  const b = await plan('Blue?');
  assert.equal((await answer(a)).status, 409);
  assert.equal((await answer(b)).status, 200);
  assert.equal(project.get(note.id).replies.length, 4);
});

test('only the connected preview is eligible for clean loads', () => {
  assert.equal(localPage('http://127.0.0.1:5173/a?b=1#c', ORIGIN), ORIGIN + '/a?b=1#c');
  for (const url of ['http://localhost:8080', 'https://localhost:5173/', 'http://bad@localhost:5173/', 'https://example.org/', 'file:///tmp/page', ORIGIN + '/__ag/sessions'])
    assert.equal(localPage(url, ORIGIN), undefined);
});

test('compare checks the target, requested text and regressions on both widths without persisting logs', () => {
  const frame = { viewport: { width: 1280 }, found: true, errors: ['existing'], overflow: 3, buf: Buffer.from('before') };
  const phone = { ...frame, viewport: { width: 390 } };
  const before = { frames: [frame, phone] };
  const check = (primary, secondary) => compare(before, { frames: [{ ...frame, buf: Buffer.from('after'), ...primary }, { ...phone, ...secondary }] });
  assert.equal(check().status, 'passed');
  const broken = compare({ frames: [frame] }, { frames: [{ ...frame, buf: Buffer.from('after'), textMatches: true }] }, undefined, undefined, { edit: { to: 'a b', breaks: 1 } });
  assert.equal(broken.status, 'unavailable'); assert.match(broken.summary, /line break/);
  for (const regression of [{ errors: ['private output'] }, { errors: ['existing','existing'] }, { overflow: 4 }, { textMatches: false }]) {
    for (const result of [check(regression), check({}, regression)]) {
      assert.equal(result.status, 'failed');
      assert.doesNotMatch(JSON.stringify(result), /private output/);
    }
  }
  assert.equal(check({}, { found: false }).status, 'failed');
  assert.equal(check({ found: false }).status, 'unavailable');
  assert.equal(check({ buf: frame.buf }).status, 'unavailable');
  const regression = { frames: [frame, { ...phone, overflow: 353, errors: ['existing', 'regression'] }] };
  const first = compare(before, regression);
  const retry = { frames: [{ ...frame, buf: Buffer.from('changed') }, regression.frames[1]] };
  assert.match(compare(regression, retry, first).summary, /overflow grew by 350/);
  retry.frames[1] = { ...retry.frames[1], overflow: 3 };
  assert.match(compare(regression, retry, first).summary, /browser error/);
  retry.frames[1] = phone;
  assert.equal(compare(regression, retry, first).status, 'passed');
  assert.equal(check({ untimed: true }).status, 'unavailable');
  assert.equal(check({ wrongState: true }).status, 'unavailable');
  frame.target = Buffer.from('same target');
  assert.equal(check().status, 'unavailable', 'an unrelated pixel change cannot verify a fix');
});

function verdict(name, id, body) {
  const path = 'annotations/' + id + '/verdict';
  return handle(new Request(ORIGIN + '/' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body) }), name, path);
}

test('a missing browser leaves a checkable note, including across restart, until an explicit decision', async t => {
  let calls = 0;
  const { name, agent, options, project } = fixture(t, async () => { calls++; return done; }, async () => ({ problem: 'Missing browser' }));
  const note = await seedNote(name, { comment: 'Make it clearer', extra: { reviewer: 'BK', proof: { id: 'fake' }, shots: { before: {} } } });
  assert.equal(note.proof, undefined);
  assert.equal(note.shots, undefined);
  agent.submit(round(note));
  await tick();
  const checked = project.get(note.id);
  assert.equal(checked.status, 'acknowledged');
  assert.equal(checked.proof.status, 'unavailable');
  assert.ok(needsCheck(checked, Date.now() + 1000));
  agent.close();
  const next = createLiveAgent(options);
  t.after(next.close);
  assert.equal(next.submit(round(checked)).accepted, 0);
  const body = { proofId: checked.proof.id, verdict: 'looks-right' };
  assert.equal((await verdict(name, note.id, body)).status, 403);
  assert.equal((await verdict(name, note.id, { ...body, reviewer: 'BK' })).status, 200);
  assert.equal((await verdict(name, note.id, { ...body, reviewer: 'BK' })).status, 409);
  assert.equal((await verdict(name, note.id, { verdict: 'looks-right', reviewer: 'BK' })).status, 409);
  assert.equal(project.get(note.id).status, 'resolved');
  assert.equal(needsCheck(project.get(note.id), 1), false);
  assert.equal(calls, 1);
});

test('retry accepts one current comparison once, respects pause, and does not send unrelated notes', async t => {
  const inputs = [];
  const { name, agent, project, seed } = fixture(t, async ({ feedback }) => { inputs.push(feedback); return done; });
  const note = await seed('Align the title'), draft = await seed('Unsent draft');
  agent.submit(round(note));
  await tick();
  const proof = project.get(note.id).proof;
  const replay = await seedNote(name, { comment: 'Unexpected request', extra: { id: note.clientId, proof: { id: 'bad' } } });
  assert.equal(replay.comment, 'Align the title');
  assert.equal(replay.proof.id, proof.id);
  agent.control({ action: 'pause' });
  const server = createServer((req, res) => app.handler(req, res));
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const app = createReviewApp({ name, liveAgent: agent, base, origins: [ORIGIN] });
  const retry = async (override = {}, origin = ORIGIN) => (await fetch(base + '/__ag/annotations/' + note.id + '/verdict', {
    method: 'POST', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ proofId: proof.id, connection: agent.id, retry: true, verdict: 'not-yet', message: 'Align with the icon', ...override }),
  })).status;
  assert.equal(await retry({ connection: 'old' }), 409);
  assert.equal(await retry({ proofId: 'old' }), 409);
  assert.equal(await retry({}, 'https://example.org'), 403);
  assert.equal(project.get(note.id).status, 'resolved');
  assert.deepEqual((await Promise.all([retry(),retry()])).sort(), [200,409]);
  assert.equal(agent.status().queued, 1);
  assert.equal(inputs.length, 1);
  agent.control({ action: 'resume' });
  await tick();
  assert.equal(inputs.length, 2);
  assert.match(inputs[1], /Previous attempt: Updated/);
  assert.match(inputs[1], /Align with the icon/);
  assert.equal(project.get(draft.id).status, 'pending');
  assert.equal(project.get(note.id).proof.attempt, 2);
  assert.equal(await retry(), 409);
  const proofId = project.get(note.id).proof.id;
  assert.equal((await verdict(name, note.id, { proofId, verdict: 'not-yet' })).status, 200);
  await new Promise(r => setTimeout(r, 5));
  const manual = await project.act('resolve', note.id, 'Applied manually.');
  assert.ok(needsCheck(manual, 1));
  assert.equal(manual.proof, undefined);
  assert.deepEqual(manual.shots, {});
});

test('a revision during verification prevents stale evidence from attaching', async t => {
  const wait = Promise.withResolvers();
  const { agent, seed, name, project } = fixture(t, async () => done, async ({ before }) => before ? wait.promise : { problem: 'No baseline' });
  const note = await seed('First');
  agent.submit(round(note));
  await tick();
  const path = 'annotations/' + note.id;
  await handle(new Request(ORIGIN + '/' + path, { method: 'PATCH', body: JSON.stringify({ comment: 'Second' }) }), name, path);
  wait.resolve({ problem: 'Stale result' });
  await tick();
  assert.equal(project.get(note.id).proof, undefined);
  assert.equal(agent.status().notes[0].status, 'changed');
});

test('a Codex result counts only as a plain file of at most 16 KiB', { skip: process.platform === 'win32' }, async t => {
  const { writeFileSync, readdirSync, mkdirSync } = await import('node:fs'), { join } = await import('node:path');
  const { runCodex } = await import('../server/codex.js');
  const file = join(STORE, 'stand-in-codex'), was = process.env.SHOW_AND_TELL_CODEX; // a script of ours, never the real CLI
  process.env.SHOW_AND_TELL_CODEX = file;
  t.after(() => { if (was === undefined) delete process.env.SHOW_AND_TELL_CODEX; else process.env.SHOW_AND_TELL_CODEX = was; });
  const answer = JSON.stringify(done), padded = size => answer + ' '.repeat(size - answer.length);
  const run = body => {
    writeFileSync(file, `#!/usr/bin/env node\nconst fs = require('node:fs'), out = process.argv[process.argv.indexOf('--output-last-message') + 1];\n${body}`, { mode: 0o755 });
    return runCodex({ src: STORE, origin: ORIGIN, feedback: 'x', signal: new AbortController().signal, timeout: 10000 });
  };
  const write = text => `fs.writeFileSync(out, ${JSON.stringify(text)});`;
  // Other workers run the CLI double concurrently. Check only our own output.
  const scratch = join(STORE, 'result-check'), previous = process.env.TMPDIR;
  mkdirSync(scratch);
  process.env.TMPDIR = scratch;
  t.after(() => { if (previous === undefined) delete process.env.TMPDIR; else process.env.TMPDIR = previous; });
  assert.deepEqual(await run(write(padded(16384))), done);
  for (const body of [write(padded(16385)), write(''), '', 'fs.mkdirSync(out);', `fs.writeFileSync(out + '.real', ${JSON.stringify(answer)}); fs.symlinkSync(out + '.real', out);`]) {
    const result = await run(body);
    assert.equal(result.action, 'blocked', body.slice(0, 60)); assert.match(result.message, /No usable result/);
  }
  assert.deepEqual(readdirSync(scratch), []);
});
