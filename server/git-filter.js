// Keep the loader block out of commits without taking it out of the file:
// a local git clean filter strips it whenever the file is staged.
//   <common git dir>/info/attributes          "/<path>" filter=show-and-tell   (never committed)
//   <common git dir>/show-and-tell-strip.mjs  a self-contained copy of the stripper
//   .git/config  filter.show-and-tell.clean = node <that copy>, required = true
// The copy lives in the git dir, so moving or deleting the kit checkout can't
// silently turn the filter off; `required` makes a broken filter fail `git add`
// loudly instead of staging the loader. Every worktree of the repo shares the
// common dir, so --remove keeps the rule while any worktree still has a loader.
import { execFileSync } from 'node:child_process';
import { closeSync, fchmodSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasLoader } from './loader-strip.js';
import { openPlainFile } from './plain-file.js';

const FILTER = 'show-and-tell';
const STRIP_SRC = resolve(fileURLToPath(new URL('./loader-strip.js', import.meta.url)));
const git = (cwd, ...a) => execFileSync('git', ['-C', cwd, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
const shq = (s) => `"${String(s).replace(/(["\\$`])/g, '\\$1')}"`;

/**
 * A gitattributes pattern for exactly one path. Glob characters are escaped;
 * a path with spaces (or quotes) is C-quoted, which git reads as one pattern.
 */
export function attrPattern(rel) {
  const globbed = '/' + rel.replace(/([*?[\]!\\])/g, '\\$1');
  if (!/[\s"]/.test(globbed)) return globbed;
  return '"' + globbed.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
}

function where(file) {
  // Real paths on both sides: git reports the toplevel resolved (/private/var/…
  // on macOS), so a symlinked path (/var/…) would make a "../../…" pattern that
  // matches nothing, and the filter would silently not apply.
  const real = realpathSync(resolve(file));
  const dir = dirname(real);
  const top = realpathSync(git(dir, 'rev-parse', '--show-toplevel'));
  const common = resolve(dir, git(dir, 'rev-parse', '--git-common-dir'));
  const rel = relative(top, real).split('\\').join('/');
  if (rel.startsWith('..')) throw new Error(`${file} is outside the repo at ${top}`);
  return { dir, common, rel, attrs: join(common, 'info', 'attributes'), line: `${attrPattern(rel)} filter=${FILTER}` };
}

// The attributes file holds other people's rules too, so an edit never loses
// one: a lock (the `.lock` name git uses for its own files) keeps two installs
// from writing over each other, the new text replaces the file in one rename,
// and it is handled as bytes (latin1), so a rule in any encoding stays as it was.
const bytes = (s) => Buffer.from(s, 'utf8').toString('latin1');
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function locked(attrs, run) {
  const lock = `${attrs}.lock`, until = Date.now() + 5000;
  let fd;
  while (fd === undefined) {
    try { fd = openSync(lock, 'wx'); } catch (e) { if (e.code !== 'EEXIST' || Date.now() > until) throw e; pause(20); }
  }
  try { return run(); } finally { closeSync(fd); rmSync(lock, { force: true }); }
}

/** `{ text, mode }`, or null when there is no attributes file. Throws for a link or a folder: that one isn't ours to replace. */
function readAttributes(attrs) {
  let opened;
  try { opened = openPlainFile(attrs); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  try { return { text: readFileSync(opened.fd, 'latin1'), mode: opened.stat.mode & 0o777 }; } finally { closeSync(opened.fd); }
}

/** Only while locked. */
function replaceAttributes(attrs, text, mode) {
  const next = `${attrs}.${process.pid}.tmp`, fd = openSync(next, 'wx');
  try {
    try { if (mode !== undefined) fchmodSync(fd, mode); writeFileSync(fd, text, 'latin1'); } finally { closeSync(fd); }
    renameSync(next, attrs);
  } catch (e) { rmSync(next, { force: true }); throw e; }
}

/** The stripper as one file with no imports, written into the git dir. */
function writeHelper(common) {
  const lib = readFileSync(STRIP_SRC, 'utf8').replace(/^export /gm, '');
  const main = `
const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const buf = Buffer.concat(chunks);
let out = buf;
if (hasLoader(buf.toString('latin1'))) { try { out = Buffer.from(stripLoader(buf.toString('latin1')), 'latin1'); } catch { out = buf; } }
process.stdout.write(out);
`;
  const path = join(common, 'show-and-tell-strip.mjs');
  writeFileSync(path, `// Written by Show and tell (show-and-tell install): the git clean filter that keeps the\n// review loader out of commits. Safe to delete with \`show-and-tell install <file> --remove\`.\n${lib}\n${main}`);
  return path;
}

/** Register the filter for `file`. Returns true when commits will now leave the block out. */
export function addCommitFilter(file) {
  try {
    const { dir, common, attrs, line } = where(file);
    mkdirSync(dirname(attrs), { recursive: true });
    locked(attrs, () => {
      const now = readAttributes(attrs), rule = bytes(line);
      const helper = writeHelper(common);
      git(dir, 'config', `filter.${FILTER}.clean`, `${shq(process.execPath)} --no-warnings ${shq(helper)}`);
      git(dir, 'config', `filter.${FILTER}.required`, 'true');
      let next = now?.text ?? '';
      if (!next.split('\n').includes(rule)) next += (next && !next.endsWith('\n') ? '\n' : '') + rule + '\n';
      if (next !== now?.text) replaceAttributes(attrs, next, now?.mode);
    });
    // The file's stat changed, so status would call it modified until git
    // re-reads it; refresh the index stat cache (through the filter). Never stages.
    try { git(dir, 'update-index', '-q', '--refresh'); } catch {}
    return git(dir, 'check-attr', 'filter', '--', resolve(file)).endsWith(`filter: ${FILTER}`);
  } catch { return false; }
}

/** Worktrees of this repo (paths), from `git worktree list`. */
function worktrees(dir) {
  try { return git(dir, 'worktree', 'list', '--porcelain').split('\n').filter((l) => l.startsWith('worktree ')).map((l) => l.slice(9)); } catch { return []; }
}

/**
 * The last rule is gone: take the filter's config, its helper and an emptied
 * attributes file with it, so --remove leaves the repo as install found it.
 * Kept while any rule (for any file) still uses the filter. Runs
 * locked, so an install can't add a rule between the look and the removal.
 */
function tidy(dir, common, attrs, text) {
  // Any mention counts (CRLF, other attributes on the line, a rule someone put
  // in the repo's own .gitattributes): taking the config from under a live
  // rule would stage the loader, silently when `required` goes with it.
  let committed = '';
  try { committed = readFileSync(join(realpathSync(git(dir, 'rev-parse', '--show-toplevel')), '.gitattributes'), 'utf8'); } catch {}
  if (new RegExp(`(^|\\s)filter=${FILTER}(\\s|$)`, 'm').test(text + '\n' + committed)) return;
  try { git(dir, 'config', '--remove-section', `filter.${FILTER}`); } catch {}
  try { rmSync(join(common, 'show-and-tell-strip.mjs'), { force: true }); } catch {}
  if (!text.trim()) { try { rmSync(attrs, { force: true }); } catch {} }
}

/**
 * Unregister it for `file`, unless another worktree of the same repo still has
 * a loader in the same path (they share the rule).
 */
export function removeCommitFilter(file) {
  try {
    const { dir, common, attrs, line, rel } = where(file);
    const self = realpathSync(resolve(file));
    locked(attrs, () => {
      const stillUsed = worktrees(dir).some((wt) => {
        const p = join(wt, rel);
        try { return realpathSync(p) !== self && hasLoader(readFileSync(p, 'latin1')); } catch { return false; }
      });
      if (stillUsed) return;
      const now = readAttributes(attrs);
      if (!now) return;
      const next = now.text.split('\n').filter((l) => l !== bytes(line)).join('\n');
      if (next !== now.text) replaceAttributes(attrs, next, now.mode);
      tidy(dir, common, attrs, next);
    });
  } catch {}
}
