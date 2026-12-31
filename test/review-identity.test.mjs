// Copies of a project share a package name, never notes (server/review-identity.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { tree, cli, CLI, cleanup, seedNote, uniqueName, STORE } from './_seed.mjs';
import { reviewIdentity, reviewName, knownIdentity } from '../server/review-identity.js';
import { freePort } from '../server/start.js';
import { showAndTell as vite } from '../integrations/vite.js';
import { showAndTell as astro } from '../integrations/astro.js';

const dirs = [];
after(() => cleanup(...dirs));
const HTML = '<html>\n<head>\n  <title>x</title>\n</head>\n<body>hi</body>\n</html>\n';
const project = (name, files = {}) => {
  const dir = tree({ 'package.json': JSON.stringify({ name }), 'index.html': HTML, ...files });
  dirs.push(dir);
  return dir;
};
const files = (dir) => (existsSync(dir) ? readdirSync(dir, { recursive: true }).map(String).sort() : []);
const git = (dir, ...a) => execFileSync('git', ['-C', dir, '-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { stdio: 'pipe' });
const MODULE = new URL('../server/review-identity.js', import.meta.url).href;
/** reviewIdentity in its own process, against the same store. */
const elsewhere = (root) => new Promise((yes, no) => {
  const child = spawn(process.execPath, ['--input-type=module', '-e', `import { reviewIdentity } from ${JSON.stringify(MODULE)}; process.stdout.write(reviewIdentity(process.argv[1]))`, root], { env: { ...process.env, SHOW_AND_TELL_STORE: STORE } });
  let out = '', err = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { err += d; });
  child.on('exit', (code) => (code ? no(new Error(err)) : yes(out)));
});

test('copies with one package name get their own names, and keep them', async () => {
  const name = uniqueName('copy');
  const a = project(name), b = project(name);
  assert.equal(reviewIdentity(a), name);
  assert.equal(reviewIdentity(b), `${name}-2`);
  assert.equal(await elsewhere(a), name);
  assert.equal(await elsewhere(b), `${name}-2`);
  // Another way to the same folder, a new package name and `git init` change nothing.
  const link = join(mkdtempSync(join(tmpdir(), 'sat-link-')), 'here'); dirs.push(join(link, '..'));
  symlinkSync(b, link);
  writeFileSync(join(b, 'package.json'), JSON.stringify({ name: 'renamed' }));
  git(b, 'init', '-q');
  assert.equal(reviewIdentity(link), `${name}-2`);
});

test('check says the name it would give and writes nothing', () => {
  const name = uniqueName('check');
  const a = project(name), b = project(name);
  const before = files(STORE);
  assert.equal(reviewIdentity(a, { check: true }), name);
  assert.equal(reviewIdentity(b, { check: true }), name, 'nothing was claimed by the first look');
  assert.deepEqual(files(STORE), before);
  reviewIdentity(a);
  const claimed = files(STORE);
  assert.equal(reviewIdentity(b, { check: true }), `${name}-2`);
  assert.deepEqual(files(STORE), claimed);
  assert.equal(knownIdentity(b), null);
  // A store that does not exist yet is not created.
  const store = join(a, 'no-store');
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', `import { reviewIdentity } from ${JSON.stringify(MODULE)}; process.stdout.write(reviewIdentity(process.argv[1], { check: true }))`, a], { encoding: 'utf8', env: { ...process.env, SHOW_AND_TELL_STORE: store } });
  assert.equal(out, name);
  assert.equal(existsSync(store), false);
});

test('processes that ask at the same moment: one name per folder', async () => {
  const name = uniqueName('race');
  const roots = Array.from({ length: 5 }, () => project(name));
  const got = await Promise.all([...roots, ...roots].map(elsewhere));
  assert.deepEqual(got.slice(0, 5), got.slice(5), 'both askers for a folder agree');
  assert.equal(new Set(got).size, 5);
  assert.ok(got.includes(name));
  assert.deepEqual(files(join(STORE, 'identities')).filter((f) => f.endsWith('.tmp')), []);
});

test('git worktrees share a name; a copied repo, a copied worktree and a sibling package do not', () => {
  const name = uniqueName('tree');
  const repo = project(name, { 'packages/a/package.json': JSON.stringify({ name }) });
  git(repo, 'init', '-q'); git(repo, 'add', '.'); git(repo, 'commit', '-qm', 'init');
  const out = mkdtempSync(join(tmpdir(), 'sat-trees-')); dirs.push(out);
  git(repo, 'worktree', 'add', '-q', join(out, 'branch'));
  // From the worktree first: the main checkout joins it.
  assert.equal(reviewIdentity(join(out, 'branch')), name);
  assert.equal(reviewIdentity(repo), name);
  assert.equal(reviewIdentity(join(repo, 'packages/a')), `${name}-2`);
  assert.equal(reviewIdentity(join(out, 'branch/packages/a')), `${name}-2`);
  cpSync(repo, join(out, 'repo-copy'), { recursive: true });
  cpSync(join(out, 'branch'), join(out, 'branch-copy'), { recursive: true });
  assert.equal(reviewIdentity(join(out, 'repo-copy')), `${name}-3`);
  assert.equal(reviewIdentity(join(out, 'branch-copy')), `${name}-4`);
  // Moved without telling git: still that repo's worktree.
  renameSync(join(out, 'branch'), join(out, 'moved'));
  assert.equal(reviewIdentity(join(out, 'moved')), name);
});

test('notes from before are nobody\'s: not handed out, still readable, and --name picks them up', async () => {
  const name = uniqueName('legacy');
  await seedNote(name, { comment: 'From an earlier version' });
  const a = project(name), b = project(name);
  // Never set up since: feedback reads the old notes as it always did.
  assert.match(cli(['feedback', 'list'], { cwd: a }).out, /From an earlier version/);
  const r = cli(['install', a]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(`Project name "${name}-2"`));
  assert.match(r.out, new RegExp(`Pass --name ${name} if those notes are yours`));
  assert.match(readFileSync(join(a, 'index.html'), 'utf8'), new RegExp(`name=${name}-2`));
  // Set up under its own name with no notes yet: the old ones are not passed off as its.
  assert.equal(cli(['feedback', 'list'], { cwd: a }).code, 2);
  await seedNote(`${name}-2`, { comment: 'From this copy' });
  const mine = cli(['feedback', 'list'], { cwd: a });
  assert.match(mine.out, /From this copy/);
  assert.doesNotMatch(mine.out, /earlier version/);
  // An explicit name wins and claims nothing.
  assert.match(cli(['install', b, '--name', name]).out, new RegExp(`"name": "${name}"`));
  assert.equal(knownIdentity(b), null);
});

test('feedback in a copy never infers the name another folder was given', async () => {
  const name = uniqueName('infer');
  const a = project(name), b = project(name);
  reviewIdentity(a);
  await seedNote(name, { comment: 'Only for the first' });
  assert.match(cli(['feedback', 'list'], { cwd: a }).out, /Only for the first/);
  const r = cli(['feedback', 'list'], { cwd: b });
  assert.equal(r.code, 2);
  assert.doesNotMatch(r.out, /Only for the first/);
});

test('install --check and --remove claim nothing', () => {
  const name = uniqueName('look');
  const a = project(name);
  assert.equal(cli(['install', a, '--check']).code, 0);
  assert.equal(cli(['install', a, '--remove']).code, 0);
  assert.equal(knownIdentity(a), null);
});

test('Vite and Astro plugins: own default names, explicit name first, no path in the page or the store', () => {
  const name = uniqueName('plugin');
  const a = project(name), b = project(name);
  const before = [files(a), files(b)];
  const page = (root, opts) => { const p = vite({ start: false, ...opts }); p.configResolved({ root, plugins: [] }); return p.transformIndexHtml()[0].children; };
  const layout = (root, opts) => { let s; astro({ start: false, ...opts }).hooks['astro:config:setup']({ command: 'dev', config: { root: new URL(`file://${root}/`) }, injectScript: (_w, code) => { s = code; } }); return s; };
  assert.match(page(a), new RegExp(`name=${name}"`));
  assert.match(page(b), new RegExp(`name=${name}-2"`));
  assert.match(layout(b), new RegExp(`name=${name}-2"`));
  assert.match(page(b, { name: 'My Site' }), /name=my-site"/);
  assert.equal(reviewName('My Site', b), 'my-site');
  assert.deepEqual([files(a), files(b)], before, 'the project is not written to');
  for (const root of [a, b]) {
    assert.ok(!page(root).includes(basename(realpathSync(root))));
    for (const f of files(join(STORE, 'identities')).filter((x) => x.endsWith('.json'))) assert.ok(!readFileSync(join(STORE, 'identities', f), 'utf8').includes(basename(root)));
  }
});

test('start: a second copy goes live under its own name; --name still wins', { timeout: 40000 }, async () => {
  const name = uniqueName('begin');
  const a = project(name), b = project(name);
  reviewIdentity(a);
  // Keep this identity check independent of projects starting on the default ports.
  const port = String(await freePort(56640));
  const start = (args) => new Promise((done) => {
    const child = spawn(process.execPath, [CLI, 'start', b, '--origin', 'http://localhost:1', '--port', port, ...args], { env: { ...process.env, SHOW_AND_TELL_STORE: STORE }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const guard = setTimeout(() => child.kill('SIGKILL'), 15000);
    const on = (d) => { out += d; if (/Stop {8}Ctrl/.test(out) && !child.killed) child.kill('SIGINT'); };
    child.stdout.on('data', on); child.stderr.on('data', on);
    child.on('exit', () => { clearTimeout(guard); done(out); });
  });
  const own = await start([]);
  assert.match(own, new RegExp(`is live for "${name}-2"`), own);
  assert.match(own, new RegExp(`Pass --name ${name} if those notes are yours`));
  const named = await start(['--name', name]);
  assert.match(named, new RegExp(`is live for "${name}"`), named);
  assert.doesNotMatch(named, /if those notes are yours/);
  assert.equal(readFileSync(join(b, 'index.html'), 'utf8'), HTML);
});
