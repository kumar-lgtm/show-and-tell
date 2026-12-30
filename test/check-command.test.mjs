// `feedback check` for an agent working through notes itself: goals fixed
// before the edit, a verdict after it, and what resolve does with that.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { STORE, cleanup, seedNote, uniqueName, cli } from './_seed.mjs';
import { openProject } from '../server/agent.js';
import { createChecker, renderVerdict } from '../server/check.js';
import { webBackend } from '../server/backends.js';
import { readGoal, goalProblem } from '../server/intent.js';
import { handle } from '../server/store.js';

after(() => cleanup());
const jpeg = (n) => Buffer.from([255, 216, 255, 224, 0, 16, 74, 70, 73, 70, n]);
const page = (fontSize, paint = 'ink') => ({ frames: [{ viewport: { width: 390, height: 844 }, found: true, errors: [], overflow: 0, twins: ['a'], self: 'h1|T', own: 'h1|T', spot: 'a', peers: [],
  label: 'T', content: 'T', box: [0, 0, fontSize, 9], buf: jpeg(fontSize), target: jpeg(fontSize), boxes: [], metrics: { fontSize },
  others: [{ key: 'p|Private words|0', tag: 'p', paint, shape: 's' }] }] });

async function setup(comment = 'Make this bigger') {
  const name = uniqueName('check'), note = await seedNote(name, { comment });
  const project = openProject(name), now = { page: page(40) };
  const checker = createChecker(project, { backend: () => ({ ...webBackend(project), ready() {}, capture: async () => { now.looks = (now.looks || 0) + 1; return now.page; } }) });
  return { name, note, project, now, checker, dir: join(STORE, name + '.checks') };
}

test('record, edit, check, resolve: the reviewer gets the measurements and both pictures', async () => {
  const { note, project, now, checker, dir } = await setup();
  await assert.rejects(checker.after(note.id), /no record from before the edit/);
  const r = await checker.before(note.id, { goals: ['fontSize larger'] });
  assert.match(r.goals, /Font size larger/);
  assert.equal(statSync(join(dir, readdirSync(dir)[0])).mode & 0o077, 0, 'page words are readable by this user only');

  now.page = page(36);
  const miss = await checker.after(note.id);
  assert.equal(miss.status, 'failed');
  assert.match(renderVerdict({ ...miss }), /FAILED.*\n\s+✗ Font size: 40 → 36 px/);
  await assert.rejects(checker.finish(note.id, 'Bigger'), /the check failed/);
  assert.equal(project.get(note.id).status, 'pending');

  now.page = page(56);
  const hit = await checker.after(note.id);
  assert.equal(hit.status, 'passed');
  assert.equal(hit.attempt, 3, 'the refused resolve looked too');
  const { view, line } = await checker.finish(note.id, 'Bigger headline');
  assert.equal(view.status, 'resolved');
  assert.match(line, /check attached/);
  const saved = project.get(note.id);
  assert.equal(saved.proof.status, 'passed');
  assert.equal(saved.proof.message, 'Bigger headline');
  assert.ok(saved.shots.before && saved.shots.after);
  assert.doesNotMatch(JSON.stringify(saved.proof), /Private words/);
  assert.deepEqual(readdirSync(dir), [], 'the record goes when the note closes');
});

test('a verdict that needs an eye goes to the reviewer open, and side effects are named', async () => {
  const { note, project, now, checker } = await setup();
  await checker.before(note.id, { goals: ['fontSize larger'] });
  now.page = page(56, 'red');
  assert.match((await checker.after(note.id)).summary, /1 paragraph restyled/);
  const { view } = await checker.finish(note.id, 'Bigger');
  assert.equal(view.status, 'acknowledged');
  assert.equal(project.get(note.id).proof.status, 'unavailable');
});

test('without goals it says only whether anything else changed, and never passes', async () => {
  const { note, now, checker } = await setup('Make this feel right');
  const r = await checker.before(note.id);
  assert.equal(r.human, true);
  now.page = page(56);
  assert.equal((await checker.after(note.id)).status, 'unavailable');
});

test('a goal has to be measurable and come from the note', async () => {
  const note = { comment: 'Say "Start for free" and hide it on phones, 18px' };
  const problem = (text) => goalProblem(readGoal(text), note);
  for (const good of ['fontSize larger', 'mobile: visible equals no', 'copy equals "Start for free"', 'fontSize equals 18px', 'BOTH: columns smaller', 'layout same']) assert.equal(problem(good), undefined, good);
  assert.match(problem('niceness larger'), /Measurements: .*fontSize/);
  assert.match(problem('fontSize'), /isn't a goal/);
  assert.match(problem('fontSize equals 22'), /doesn't ask for "22"/);
  assert.match(problem('copy equals Try now'), /doesn't ask for "Try now"/);
  assert.match(problem('fontSize equals'), /needs a value from the note/);
  const { note: seeded, checker } = await setup();
  await assert.rejects(checker.before(seeded.id, { goals: ['fontSize equals 99'] }), /reviewer's words/);
});

test('a changed note, a closed note and a note from another machine are refused', async () => {
  const { note, project, checker } = await setup();
  await checker.before(note.id, { goals: ['fontSize larger'] });
  await project.act('dismiss', note.id, 'no');
  await assert.rejects(checker.after(note.id), /already dismissed/);
  await assert.rejects(checker.before('../../etc/passwd'), /No annotation/);
  assert.ok(!existsSync(join(STORE, '..', 'etc')));
});

test('the CLI explains itself', async () => {
  const { name, note } = await setup();
  const run = (...a) => cli(['feedback', name, 'check', ...a]);
  for (const none of [[], [',']]) { const r = run(...none); assert.match(r.err, /needs a note id/); assert.equal(r.code, 2); }
  assert.match(run(note.id, '--goal', 'fontSize larger').err, /set with --before/);
  assert.match(run(note.id + ',ann_other', '--before').err, /one note at a time/);
  assert.match(run(note.id, '--before', '--goal', 'size bigger').err, /Measurements/);
});

const patch = async (name, id, method, rest, body) => { const path = `annotations/${id}${rest}`; const r = await handle(new Request('http://localhost:5173/' + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }), name, path); assert.ok(r.ok, await r.clone().text()); };

test('resolve looks again: a pass from before a later edit is not handed over', async () => {
  const { note, project, now, checker } = await setup();
  await checker.before(note.id, { goals: ['fontSize larger'] });
  now.page = page(56); assert.equal((await checker.after(note.id)).status, 'passed');
  now.page = page(20, 'red');
  await assert.rejects(checker.finish(note.id, 'Bigger'), /the check failed/);
  assert.equal(project.get(note.id).status, 'pending');
  // And one that was recorded but never checked is checked on the way out.
  now.page = page(60);
  assert.equal((await checker.finish(note.id, 'Bigger')).view.status, 'resolved');
});

test('recording again over an edit never hides what it broke', async () => {
  const { note, now, checker } = await setup();
  await checker.before(note.id, { goals: ['fontSize larger'] });
  now.page = page(30, 'red'); assert.equal((await checker.after(note.id)).status, 'failed');
  assert.match((await checker.before(note.id, { goals: ['fontSize larger'] })).restarted, /Font size/);
  now.page = page(58, 'red');
  const again = await checker.after(note.id);
  assert.equal(again.status, 'unavailable');
  assert.ok(again.checks.some((c) => c.label === 'Starting point'));
  // Without a check in between, the page itself gives it away.
  const other = await setup();
  await other.checker.before(other.note.id, { goals: ['fontSize larger'] });
  other.now.page = page(44, 'red');
  assert.match((await other.checker.before(other.note.id, { goals: ['fontSize larger'] })).restarted, /already changed/);
  // Fixing the goals on an untouched page is fine.
  const third = await setup();
  await third.checker.before(third.note.id);
  assert.equal((await third.checker.before(third.note.id, { goals: ['fontSize larger'] })).restarted, undefined);
});

test('an answer or a rewording from the reviewer voids the record', async () => {
  const { name, note, project, now, checker } = await setup();
  await project.act('reply', note.id, 'How much bigger?');
  await checker.before(note.id, { goals: ['fontSize larger'] });
  now.page = page(56); await checker.after(note.id);
  await patch(name, note.id, 'POST', '/reply', { message: 'Make it 64px' });
  await assert.rejects(checker.finish(note.id, 'Bigger'), /changed or answered/);
  assert.notEqual(project.get(note.id).status, 'resolved');
  await checker.before(note.id, { goals: ['fontSize equals 64'] });
  await patch(name, note.id, 'PATCH', '', { comment: 'Make this smaller' });
  await assert.rejects(checker.finish(note.id, 'Bigger'), /changed or answered/);
});

test('part that can’t be measured keeps the reviewer in charge', async () => {
  const { note, now, checker } = await setup('Make this bigger and move it below the button');
  assert.equal((await checker.before(note.id, { goals: ['fontSize larger'], human: true })).human, true);
  now.page = page(56);
  assert.equal((await checker.finish(note.id, 'Bigger')).view.status, 'acknowledged');
  await assert.rejects(checker.finish(note.id, 'Again'), /already with the reviewer/, 'a second resolve must not close it or drop the pictures');
});

test('closing anyway needs a reason and says what the check found', async () => {
  const { note, now, checker } = await setup();
  await checker.before(note.id, { goals: ['fontSize larger'] });
  now.page = page(30);
  await assert.rejects(checker.finish(note.id, '', { anyway: true }), /Say why/);
  assert.match((await checker.finish(note.id, 'The size is set by the theme.', { anyway: true })).anyway, /^The size is set by the theme\. \(The check said: Font size.*\)$/);
});

test('records of notes closed some other way are swept up', async () => {
  const { note, project, checker, dir } = await setup();
  await checker.before(note.id, { goals: ['fontSize larger'] });
  await project.act('resolve', note.id, 'by apply');
  const other = await seedNote(project.name, { comment: 'Make this bigger' });
  await checker.before(other.id, { goals: ['fontSize larger'] });
  assert.equal(readdirSync(dir).length, 1);
});
