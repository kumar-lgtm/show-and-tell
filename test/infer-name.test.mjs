// `feedback` in a project's own folder needs no name: it is the one `start`
// and `install` give the project (package.json's, else the folder's).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { seedNote, tree, cleanup, CLI, STORE } from './_seed.mjs';

const dirs = [];
after(() => cleanup(...dirs));
const run = (args, cwd) => {
  try { return { code: 0, out: execFileSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8', env: { ...process.env, SHOW_AND_TELL_STORE: STORE }, stdio: ['ignore', 'pipe', 'pipe'] }) }; }
  catch (e) { return { code: e.status, out: String(e.stdout || ''), err: String(e.stderr || '') }; }
};

test('in the project folder the name can be left out; elsewhere the error names the projects', async () => {
  const name = `infer-${process.pid}`;
  const dir = tree({ 'package.json': JSON.stringify({ name }), 'index.html': '<h1>Hi</h1>' });
  dirs.push(dir);
  const note = await seedNote(name, { comment: 'Make the heading bigger' });

  for (const args of [['feedback'], ['feedback', 'list'], ['feedback', name, 'list']]) {
    const r = run(args, dir);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, /Make the heading bigger/, args.join(' '));
  }
  // A command with its arguments, still no name.
  const closed = run(['feedback', 'resolve', note.id, 'Heading is 48px now'], dir);
  assert.equal(closed.code, 0, closed.err);
  assert.match(closed.out, new RegExp(note.id));

  // Somewhere that is not a project with notes: say what is missing and what exists.
  const lost = run(['feedback', 'list'], tmpdir());
  assert.equal(lost.code, 2);
  assert.match(lost.err, new RegExp(`feedback needs a project name \\(.*${name}.*\\), or run it in a project folder that has notes`));
});

test('the inferred name is said, and a project really called "list" keeps its name', async () => {
  const name = `infer2-${process.pid}`;
  const dir = tree({ 'package.json': JSON.stringify({ name }), 'index.html': '<h1>Hi</h1>' });
  dirs.push(dir);
  await seedNote(name, { comment: 'From the folder project' });
  await seedNote('list', { comment: 'From the project named list' });
  const inferred = run(['feedback', 'json'], dir);
  assert.match(inferred.out, /From the folder project/);
  // In that same folder, `feedback list` now names the project called "list".
  const named = run(['feedback', 'list'], dir);
  assert.equal(named.code, 0, named.err);
  assert.match(named.out, /From the project named list/);
  assert.doesNotMatch(named.out, /From the folder project/);
});

test('which project was inferred goes to stderr, so piped output stays clean', async () => {
  const name = `infer3-${process.pid}`;
  const dir = tree({ 'package.json': JSON.stringify({ name }) });
  dirs.push(dir);
  await seedNote(name, { comment: 'Anything' });
  const { execFileSync, spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, [CLI, 'feedback', 'json'], { cwd: dir, encoding: 'utf8', env: { ...process.env, SHOW_AND_TELL_STORE: STORE } });
  assert.match(r.stderr, new RegExp(`\\(project "${name}", from this folder\\)`));
  assert.doesNotThrow(() => JSON.parse(r.stdout));
  void execFileSync;
});
