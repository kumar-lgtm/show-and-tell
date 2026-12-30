// Post-build checks: the shipped bundle is exactly what this source builds, every
// review layer is in it, and the package carries nothing it should not.
import { readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { bundle, outFile, refusal } from './build.mjs';

// Everything that may be installed, and what may ask for it. These are tools for
// building and testing; none of them is shipped. A new package, or a new reason to
// install one, fails until it is reviewed and added here. Versions are not listed:
// package.json pins them, and the lockfile has to agree.
const PLATFORMS = ['aix-ppc64', 'android-arm', 'android-arm64', 'android-x64', 'darwin-arm64', 'darwin-x64', 'freebsd-arm64', 'freebsd-x64',
  'linux-arm', 'linux-arm64', 'linux-ia32', 'linux-loong64', 'linux-mips64el', 'linux-ppc64', 'linux-riscv64', 'linux-s390x', 'linux-x64',
  'netbsd-arm64', 'netbsd-x64', 'openbsd-arm64', 'openbsd-x64', 'openharmony-arm64', 'sunos-x64', 'win32-arm64', 'win32-ia32', 'win32-x64'];
const DIRECT = ['esbuild', 'react', 'three'];
const MAY_NEED = { esbuild: PLATFORMS.map((name) => `@esbuild/${name}`), react: ['loose-envify'], 'loose-envify': ['js-tokens'] };
const ALLOWED = new Set([...DIRECT, ...Object.values(MAY_NEED).flat()]);

// A version and nothing else: no range, alias (npm:), URL, git, file: or link:.
const EXACT = /^\d+\.\d+\.\d+$/;
const RANGE = /^[\d.\s<>=^~|*x-]+$/;
// A registry package pnpm checks by hash. A tarball, git or folder source has other keys.
const REGISTRY = /^\{integrity: sha512-[A-Za-z0-9+/]{86}==\}$/;
const LOCK_KEYS = ['lockfileVersion', 'settings', 'importers', 'packages', 'snapshots'];
const PACKAGE_KEYS = ['resolution', 'engines', 'cpu', 'os', 'libc', 'hasBin'];
const SNAPSHOT_KEYS = ['dependencies', 'optionalDependencies', 'optional'];

/** The plain subset of YAML pnpm writes, as nested objects. Throws on anything else. */
function readLock(text) {
  const root = Object.create(null), open = [root];
  text.split('\n').forEach((line, i) => {
    if (!line.trim()) return;
    const [, indent, quoted, bare, value] = /^((?:  )*)(?:'([^']+)'|([^\s':#-][^\s':]*)):(?: (\S.*))?$/.exec(line) || [];
    const depth = indent === undefined ? -1 : indent.length / 2, parent = open[depth], key = quoted ?? bare;
    if (!parent || typeof parent !== 'object') throw new Error(`pnpm-lock.yaml line ${i + 1} is not understood: ${line.trim()}`);
    if (key in parent) throw new Error(`pnpm-lock.yaml line ${i + 1} repeats ${key}`);
    parent[key] = value === undefined || value === '{}' ? Object.create(null) : value;
    open.length = depth + 1;
    open.push(parent[key]);
  });
  return root;
}

function lockProblems(pkg, text) {
  let lock;
  try { lock = readLock(text); } catch (e) { return [e.message]; }
  const problems = [], say = (what) => problems.push(`pnpm-lock.yaml ${what}`);
  const map = (value) => (value && typeof value === 'object' ? value : {});
  const only = (value, keys, where) => { for (const key of Object.keys(map(value))) if (!keys.includes(key)) say(`${where} has unexpected ${key}`); };
  only(lock, LOCK_KEYS, 'root');
  only(lock.importers, ['.'], 'importers');
  const importer = map(map(lock.importers)['.']), wanted = pkg.devDependencies || {}, locked = map(importer.devDependencies);
  only(importer, ['devDependencies'], 'importer');
  for (const name of new Set([...Object.keys(wanted), ...Object.keys(locked)])) {
    const { specifier, version } = map(locked[name]);
    if (!Object.hasOwn(wanted, name) || specifier !== wanted[name] || version !== wanted[name]) say(`does not match package.json for ${name}`);
  }

  const packages = map(lock.packages), snapshots = map(lock.snapshots), versions = new Map();
  for (const id of new Set([...Object.keys(packages), ...Object.keys(snapshots)])) {
    const at = id.lastIndexOf('@'), name = id.slice(0, at), version = id.slice(at + 1);
    if (!ALLOWED.has(name) || !EXACT.test(version)) { say(`has a package that is not allowed: ${id}`); continue; }
    if (versions.has(name)) say(`has two versions of ${name}`);
    versions.set(name, version);
    if (!packages[id] || !snapshots[id]) say(`has only half an entry for ${id}`);
    only(packages[id], PACKAGE_KEYS, id);
    only(snapshots[id], SNAPSHOT_KEYS, id);
    if (!REGISTRY.test(map(packages[id]).resolution)) say(`${id} is not a registry package with a sha512 hash`);
  }

  // From package.json down: each package may ask only for what is listed, at the
  // version locked here, and nothing may be locked that nobody asked for.
  const used = new Set(), queue = Object.keys(locked).map((name) => ['package.json', name, map(locked[name]).version]);
  for (const [from, name, version] of queue) {
    const id = `${name}@${version}`;
    if (!(from === 'package.json' ? DIRECT : MAY_NEED[from] || []).includes(name)) { say(`lets ${from} install ${name}, which is not allowed`); continue; }
    if (!snapshots[id]) { say(`has no ${id}, which ${from} needs`); continue; }
    if (used.has(id)) continue;
    used.add(id);
    for (const field of ['dependencies', 'optionalDependencies'])
      for (const [need, at] of Object.entries(map(snapshots[id][field]))) queue.push([name, need, at]);
  }
  for (const [name, version] of versions) if (!used.has(`${name}@${version}`)) say(`has ${name}@${version}, which nothing needs`);
  return problems;
}

/** Problems in package.json and pnpm-lock.yaml, as sentences. Empty when clean. */
export function packageProblems(pkg, lock) {
  const problems = [], say = (what) => problems.push(`package.json ${what}`);
  if (pkg.private !== true) say('must stay private');
  for (const field of ['dependencies', 'optionalDependencies'])
    for (const name of Object.keys(pkg[field] || {})) say(`${field} must stay empty: ${name}`);
  for (const [name, spec] of Object.entries(pkg.devDependencies || {})) {
    if (!DIRECT.includes(name)) say(`devDependencies has a package that is not allowed: ${name}`);
    if (!EXACT.test(spec)) say(`devDependencies must pin an exact version: ${name} is ${spec}`);
  }
  for (const [name, spec] of Object.entries(pkg.peerDependencies || {}))
    if (name !== 'react' || !RANGE.test(spec)) say(`peerDependencies may only be a react version range: ${name} is ${spec}`);
  // Each of these can swap one package or file for another without a new dependency.
  for (const field of ['bundledDependencies', 'bundleDependencies', 'overrides', 'resolutions', 'pnpm', 'imports', 'browser'])
    if (pkg[field] !== undefined) say(`must not have ${field}`);
  for (const file of pkg.files || [])
    if (/(^|\/)(node_modules|\.\.)(\/|$)|^\/|[*!]/.test(file) || /^(\.\/)*(toolbar(\/|$)|\.?$)/.test(file)) say(`files must not ship ${file}`);
  return [...problems, ...lockProblems(pkg, lock)];
}

// esbuild drops anything unreachable, so a layer accidentally unwired in
// entry.jsx vanishes silently and the bundle still "works": it just stops doing
// one of the things it exists to do.
const LAYERS = ['a11y', 'agent-work', 'arrange', 'arrange-blank', 'arrange-drafts', 'native/index',
  'native/panel-styles', 'native/output', 'native/settings-output', 'native/hook-delivery', 'native/picker', 'native/composer',
  'native/markers', 'native/settings', 'native/notes', 'native/legacy-notes', 'box', 'brand', 'check', 'connection', 'copy-open', 'critique', 'edit-mode', 'fresh', 'game',
  'keyboard', 'layout-intent', 'playhead', 'point', 'popup-style', 'replay', 'replies', 'review-context', 'review-tools', 'reviewer',
  'tweak', 'ui', 'viewport', 'voice'].map((name) => `toolbar/${name}.js`);
// What the loader, the server and the page rely on by name.
const NAMES = ['__SAT_CONFIG__', '/sessions', '/decision', '/voice/transcribe', '?reviewer=', 'show-and-tell-measure',
  '__SAT_HEALTH__', '__SAT_VOICE__', '__SAT_TWEAK__', 'show-and-tell:tweak-change',
  'show-and-tell:critique-count', 'show-and-tell:markers', 'data-kit-note', 'data-feedback-toolbar', '__SAT_KEYS__', '__SAT_GAME__'];

/** Problems in a built bundle, given what bundle() returned. */
export function bundleProblems({ code, inputs }) {
  const problems = Object.keys(inputs).map(refusal).filter(Boolean);
  for (const layer of LAYERS) if (!inputs[layer]) problems.push(`${layer} is not in the bundle: is it still wired in entry.jsx?`);
  if (!Object.entries(inputs).some(([path, bytes]) => bytes && path.startsWith('toolbar/native/'))) problems.push('no annotation engine in the bundle (toolbar/native/)');
  for (const name of NAMES) if (!code.includes(name)) problems.push('missing ' + name);
  // A page may forbid running text (server/key-guard.js).
  if (code.includes('new Function')) problems.push('the bundle makes a function from text');
  // esbuild leaves these when it cannot tell what they load, so nothing checked it.
  if (/\b(import|require)\s*\(/.test(code)) problems.push('the bundle loads more code while it runs');
  // Our source has no such comment; copied-in libraries usually do.
  if (/\/\*!|@license|@preserve/.test(code)) problems.push('the bundle has a licence comment from other code');
  return problems;
}

if (process.argv[1] && process.argv[1] !== '-' && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
  const problems = packageProblems(JSON.parse(read('../package.json')), read('../pnpm-lock.yaml'));
  const file = outFile();
  try {
    const built = await bundle();
    problems.push(...bundleProblems(built));
    // Byte for byte, so an old bundle (or one built elsewhere) cannot ship.
    let shipped = null;
    try { shipped = readFileSync(file, 'utf8'); } catch { /* reported below */ }
    if (shipped !== built.code) problems.push(`${file} is ${shipped === null ? 'missing' : 'not what this source builds'}: run pnpm build`);
    console.log(`→ ${file}  ${Buffer.byteLength(built.code)} bytes, ${Object.keys(built.inputs).length} first-party files`);
  } catch (e) { problems.push(e.errors ? 'the toolbar does not build (above)' : e.message); }
  for (const problem of problems) console.error('✗ ' + problem);
  if (problems.length) process.exit(1);
  console.log('→ matches its source, with every review layer; package and lockfile are clean');
}
