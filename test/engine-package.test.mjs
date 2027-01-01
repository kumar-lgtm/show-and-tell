// The toolbar is built only from this repo's own files, and only the reviewed
// build tools may be installed (toolbar/build.mjs, toolbar/verify.mjs).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { bundle, refusal } from '../toolbar/build.mjs';
import { bundleProblems, packageProblems } from '../toolbar/verify.mjs';

const repo = new URL('..', import.meta.url), read = (path) => readFileSync(new URL(path, repo), 'utf8');
const made = [];
after(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

/** A checkout with just these files, plus the real key guard. */
function checkout(files) {
  const root = mkdtempSync(join(tmpdir(), 'sat-engine-'));
  made.push(root);
  const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); };
  put('package.json', '{"type":"module"}');
  put('server/key-guard.js', read('server/key-guard.js'));
  for (const [path, text] of Object.entries(files)) put(path, text);
  return root;
}
const build = (files) => bundle({ root: checkout(files), logLevel: 'silent' });

test('the build is the same bytes from any folder, and lists what went in', async () => {
  const files = { 'toolbar/entry.jsx': "import { mark } from './native/mark.js'; mark(Date.now());", 'toolbar/native/mark.js': 'export const mark = (at) => { window.marked = at; };' };
  const one = await build(files), two = await build(files);
  assert.equal(one.code, two.code);
  assert.deepEqual(Object.keys(one.inputs), ['toolbar/entry.jsx', 'toolbar/native/mark.js']);
  assert.ok(one.inputs['toolbar/native/mark.js'] > 0);
});

test('packages, aliases, URLs, builtins and outside files stop the build', async () => {
  const entry = (text, more) => build({ 'toolbar/entry.jsx': text, ...more });
  const installed = { 'node_modules/widget/package.json': '{"main":"index.js"}', 'node_modules/widget/index.js': 'window.x = 1;' };
  for (const text of ["import 'widget';", "import('widget/index.js');", "require('widget');", "export * from 'widget';"])
    await assert.rejects(entry(text, installed), /only this repo's own files may be bundled, by relative path: widget/, text);
  await assert.rejects(entry("import '../node_modules/widget/index.js';", installed), /third-party code must not be in the bundle/);
  await assert.rejects(entry("import './node_modules/widget/index.js';", { 'toolbar/node_modules/widget/index.js': 'window.x = 1;' }), /third-party code must not be in the bundle/);
  // A short name for one of our own files is refused too: the same name could point anywhere.
  const mark = { 'toolbar/mark.js': 'window.x = 1;' };
  await assert.rejects(entry("import '#mark';", { ...mark, 'package.json': '{"type":"module","imports":{"#mark":"./toolbar/mark.js"}}' }), /by relative path: #mark/);
  await assert.rejects(entry("import 'mark';", { ...mark, 'tsconfig.json': '{"compilerOptions":{"paths":{"mark":["./toolbar/mark.js"]}}}' }), /by relative path: mark/);
  await assert.rejects(entry("import './mark.js';", { ...mark, ...installed, 'package.json': '{"browser":{"./toolbar/mark.js":"widget"}}' }), /third-party code must not be in the bundle/);
  for (const name of ['react', 'react-dom/client', 'https://example.com/x.js', 'node:fs', '//example.com/x.js'])
    await assert.rejects(entry(`import ${JSON.stringify(name)};`), /only this repo's own files may be bundled/, name);
  await assert.rejects(entry("import '../other/x.js';", { 'other/x.js': 'window.x = 1;' }), /only toolbar\/ and server\/ \.js files/);
  await assert.rejects(entry('window.x = <div />;'), /JSX/);
});

test('only plain paths under toolbar/ and server/ count as our own', () => {
  for (const path of ['toolbar/entry.jsx', 'toolbar/native/x.js', 'toolbar/chrome.css.js', 'server/key-guard.js']) assert.equal(refusal(path), null, path);
  for (const path of ['toolbar/../other/x.js', '../toolbar/x.js', '/toolbar/x.js', 'toolbar/.cache/x.js', 'toolbar/other.jsx', 'toolbar/x.json', 'test/x.js', 'server/node_modules/a/x.js'])
    assert.ok(refusal(path), path);
});

test('a link inside toolbar/ does not let an outside file in', async () => {
  const root = checkout({ 'toolbar/entry.jsx': "import './native/x.js';", 'toolbar/native/y.js': '', 'node_modules/pkg/x.js': 'window.x = 1;' });
  symlinkSync(join(root, 'node_modules/pkg/x.js'), join(root, 'toolbar/native/x.js'));
  await assert.rejects(bundle({ root, logLevel: 'silent' }), /third-party code must not be in the bundle/);
});

test("the bundle keeps the page's own clock and hears keys past the guard", async () => {
  const { code } = await build({ 'toolbar/entry.jsx': `
    import { installKeyGuard } from '../server/key-guard.js';
    window.install = installKeyGuard;
    setTimeout(() => {}, 5); window.now = Date.now();
    window.addEventListener('keydown', () => {}); document.addEventListener('keyup', () => {});
    document.body.addEventListener('keydown', () => {}); document.documentElement.addEventListener('keydown', () => {});
    window.addEventListener('click', () => {}); window.addEventListener('pointerup', () => {});` });
  assert.ok(!code.includes('new Function'));
  const heard = [], plain = [];
  const target = (name) => ({ name, addEventListener: (type) => plain.push(`${name} ${type}`) });
  const window = target('window'), document = Object.assign(target('document'), { body: target('body'), documentElement: target('html') });
  const timers = [];
  window.__SAT_GAME__ = { native: { date: () => 42, Date, timeout: (_, ms) => timers.push(ms) } };
  window.__SAT_KEYS__ = { listen(type) { heard.push(`${this.name} ${type}`); } };
  runInNewContext(code, { window, document });
  assert.deepEqual(heard, ['window keydown', 'document keyup', 'body keydown', 'html keydown', 'window click']);
  assert.deepEqual(plain, ['window pointerup']);
  assert.equal(window.now, 42);
  assert.deepEqual(timers, [5]);
  assert.equal(typeof window.install, 'function');
});

test('SHOW_AND_TELL_BUILD_OUT moves the output, and a failed build leaves it alone', () => {
  const root = checkout({ 'toolbar/entry.jsx': 'window.ok = 1;' }), out = join(root, 'out/x.js');
  cpSync(new URL('toolbar/build.mjs', repo), join(root, 'toolbar/build.mjs'));
  symlinkSync(new URL('node_modules', repo), join(root, 'node_modules'));
  const run = () => execFileSync(process.execPath, [join(root, 'toolbar/build.mjs')], { env: { ...process.env, SHOW_AND_TELL_BUILD_OUT: out }, stdio: 'pipe' });
  run();
  const before = readFileSync(out, 'utf8');
  assert.match(before, /window\.ok=1/);
  writeFileSync(join(root, 'toolbar/entry.jsx'), "import 'widget';");
  assert.throws(run, (e) => e.status === 1 && /only this repo's own files may be bundled/.test(e.stderr));
  assert.equal(readFileSync(out, 'utf8'), before);
});

const pkg = JSON.parse(read('package.json')), lock = read('pnpm-lock.yaml');
const HASH = `sha512-${'A'.repeat(86)}==`;
/** The lockfile with one piece of text changed, which has to be there. */
const swap = (from, to) => { assert.ok(lock.includes(from), from); return lock.replace(from, () => to); };
const refused = (problems, why, label) => assert.ok(problems.some((p) => why.test(p)), `${label ?? why}: ${problems.join('; ') || 'nothing was refused'}`);

test('the manifest and lockfile are private and hold only the reviewed build tools', () => {
  assert.deepEqual(packageProblems(pkg, lock), []);
  assert.equal(pkg.peerDependenciesMeta.react.optional, true);
  assert.ok(pkg.peerDependencies.react && pkg.exports['./react']);
});

test('package.json cannot add, alias, swap or ship other code', () => {
  const dev = (more) => ({ devDependencies: { ...pkg.devDependencies, ...more } });
  for (const [change, why] of [
    [{ private: false }, /must stay private/],
    [{ dependencies: { react: '18.3.1' } }, /dependencies must stay empty: react/],
    [{ optionalDependencies: { widget: '1.0.0' } }, /optionalDependencies must stay empty: widget/],
    [dev({ widget: '1.0.0' }), /not allowed: widget/],
    [dev({ 'loose-envify': '1.4.0' }), /not allowed: loose-envify/],
    ...['npm:widget@1.0.0', '^18.3.1', 'latest', 'file:../widget', 'link:../widget', 'workspace:*', 'github:someone/widget', 'https://example.com/widget.tgz']
      .map((spec) => [dev({ react: spec }), /must pin an exact version: react/]),
    [{ peerDependencies: { react: '>=18', widget: '>=1' } }, /peerDependencies .* widget/],
    [{ peerDependencies: { react: 'npm:widget@1.0.0' } }, /peerDependencies .* react is npm:/],
    ...['bundledDependencies', 'bundleDependencies', 'overrides', 'resolutions', 'pnpm', 'imports', 'browser'].map((field) => [{ [field]: {} }, new RegExp(`must not have ${field}`)]),
    ...['toolbar', './toolbar/entry.jsx', 'node_modules/react', 'dist/node_modules', '../other', '/etc', '*', '.'].map((file) => [{ files: [...pkg.files, file] }, /files must not ship/]),
  ]) refused(packageProblems({ ...pkg, ...change }, lock), why, JSON.stringify(change));
});

test('the lockfile cannot add a package, a source or a reason to install one', () => {
  const three = `three@${pkg.devDependencies.three}`, esbuild = pkg.devDependencies.esbuild;
  const extra = (id) => swap('\nsnapshots:\n', `\n  ${id}:\n    resolution: {integrity: ${HASH}}\n\nsnapshots:\n\n  ${id}: {}\n`);
  const resolution = (value) => lock.replace(/(\n {2}three@[^\n]*\n {4}resolution: )[^\n]*/, (_, before) => before + value);
  for (const [text, why] of [
    [extra('widget@1.0.0'), /not allowed: widget@1\.0\.0/],
    [extra("'@esbuild/plan9-x64@1.0.0'"), /not allowed: @esbuild\/plan9-x64/],
    [extra("'@other/linux-x64@1.0.0'"), /not allowed: @other\/linux-x64/],
    [extra('react@0.0.1'), /two versions of react/],
    [extra("'react@https://example.com/x.tgz'"), /not allowed: react@https/],
    [swap(`  ${three}: {}`, `  ${three}:\n    dependencies:\n      widget: 1.0.0`), /lets three install widget/],
    [swap(`  ${three}: {}`, `  ${three}:\n    dependencies:\n      js-tokens: 4.0.0`), /lets three install js-tokens/],
    [swap('      js-tokens: 4.0.0', '      js-tokens: widget@1.0.0'), /has no js-tokens@widget@1\.0\.0/],
    [swap(`      '@esbuild/linux-x64': ${esbuild}\n`, ''), /@esbuild\/linux-x64@.* which nothing needs/],
    [swap(`        version: ${pkg.devDependencies.three}`, '        version: widget@1.0.0'), /does not match package\.json for three/],
    [swap('    devDependencies:', '    dependencies:'), /importer has unexpected dependencies/],
    [swap('\npackages:\n', '\n  other:\n    devDependencies: {}\n\npackages:\n'), /importers has unexpected other/],
    [swap('\nimporters:\n', '\noverrides:\n  react: npm:widget@1.0.0\n\nimporters:\n'), /unexpected overrides/],
    [resolution('{tarball: https://example.com/x.tgz}'), /not a registry package/],
    [resolution(`{integrity: ${HASH}, tarball: https://example.com/x.tgz}`), /not a registry package/],
    [resolution('{directory: ../widget, type: directory}'), /not a registry package/],
    [swap('\npackages:\n', '\npackages:\n\n  ? widget@1.0.0\n'), /is not understood/],
    [`${lock}---\npackages: {}\n`, /is not understood/],
    [`${lock}\npackages: {}\n`, /repeats packages/],
    ['', /does not match package\.json/],
  ]) refused(packageProblems(pkg, text), why);
  refused(packageProblems({ ...pkg, devDependencies: { ...pkg.devDependencies, three: '0.0.1' } }, lock), /does not match package\.json for three/);
});

test('verify passes a fresh bundle, and refuses a stale or missing one', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sat-verify-')), out = join(dir, 'x.js');
  made.push(dir);
  const run = (file) => execFileSync(process.execPath, [fileURLToPath(new URL(file, repo))], { env: { ...process.env, SHOW_AND_TELL_BUILD_OUT: out }, stdio: 'pipe', encoding: 'utf8' });
  assert.throws(() => run('toolbar/verify.mjs'), (e) => e.status === 1 && /is missing: run pnpm build/.test(e.stderr));
  run('toolbar/build.mjs');
  assert.match(run('toolbar/verify.mjs'), /matches its source/);
  writeFileSync(out, `${readFileSync(out, 'utf8')}\n`);
  assert.throws(() => run('toolbar/verify.mjs'), (e) => e.status === 1 && /not what this source builds/.test(e.stderr));
});

test('a bundle with a layer unwired, or no engine, is refused', () => {
  const problems = bundleProblems({ code: 'new Function("")', inputs: { 'toolbar/voice.js': 0, 'toolbar/check.js': 10 } });
  assert.ok(problems.some((p) => p.startsWith('toolbar/voice.js is not in the bundle')));
  assert.ok(!problems.some((p) => p.startsWith('toolbar/check.js')));
  assert.ok(problems.some((p) => p.includes('no annotation engine')) && problems.some((p) => p.includes('function from text')));
});

test('a bundle with other code in it, or that fetches some, is refused', async () => {
  const problems = (code, inputs = {}) => bundleProblems({ code, inputs });
  refused(problems('', { 'node_modules/widget/index.js': 10 }), /third-party code must not be in the bundle/);
  refused(problems('', { 'other/x.js': 0 }), /only toolbar\/ and server\//);
  refused(problems('/*! widget v1 | MIT */'), /licence comment/);
  refused(problems('/** @license widget */'), /licence comment/);
  // esbuild cannot resolve a computed name. It marks a require() as external, which
  // stops the build; an import() it leaves as it is, for the check afterwards.
  await assert.rejects(build({ 'toolbar/entry.jsx': 'window.x = (name) => require(name);' }), /leaves an import outside the bundle/);
  refused(bundleProblems(await build({ 'toolbar/entry.jsx': 'import(window.name);' })), /loads more code while it runs/);
});
