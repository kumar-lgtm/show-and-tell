// `feedback <name> apply`: write the reviewer's text edits (FROM → TO) into the
// source, but only where that is unambiguous.
//
// The toolbar sends `edit.from` / `edit.to` as the element's rendered text with
// whitespace collapsed (toolbar/edit-mode.js `textOf`). So the source can differ
// from it in whitespace (line wraps, indentation, CRLF) and still be the same
// copy; anything else (markup inside the text, HTML entities, a JSX expression)
// is reported, never guessed at.
//
// Rules, in order of how much they matter:
//   - Exactly one occurrence across every searched file, or nothing is written.
//   - Only text source files under `root`: no dependencies, build output,
//     lockfiles, binaries or minified files (IGNORE_GLOBS from agent.js).
//   - Literal matching: every character of the reviewer's text is escaped.
//   - A file is written whole, through a temp file and a rename, or not at all.
//   - The default is a dry run. `yes` writes, then resolves each applied note.
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, renameSync, statSync, lstatSync, readdirSync, realpathSync, chmodSync, rmSync, openSync, fstatSync, closeSync, constants as fsConstants } from 'node:fs';
import { join, relative, resolve, sep, basename, dirname, extname } from 'node:path';
import { inRound } from './round.js';
import { fenceValue, visible } from './format.js';
import { IGNORE_GLOBS, isOpen } from './agent.js';
import { narrowCandidates } from './narrow-edit.js';
import { planUnitEdit, applySplices, relocate, freshPlan, currentUnit } from './copy-edit.js';
import { scanFile } from './copy-map.js';
import { certainlyCopy, syntaxProblem } from './syntax.js';

const MAX_BYTES = 1024 * 1024;
const LOCKFILES = new Set(['pnpm-lock.yaml', 'package-lock.json', 'npm-shrinkwrap.json', 'yarn.lock', 'bun.lock', 'bun.lockb',
  'Cargo.lock', 'Gemfile.lock', 'poetry.lock', 'composer.lock', 'go.sum', 'Pipfile.lock', 'uv.lock']);
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.avif', '.ico', '.bmp', '.tiff', '.pdf', '.zip', '.gz', '.tgz',
  '.br', '.woff', '.woff2', '.ttf', '.otf', '.eot', '.mp3', '.mp4', '.mov', '.webm', '.wav', '.ogg', '.sqlite', '.db', '.wasm',
  '.exe', '.dll', '.so', '.dylib', '.bin', '.psd', '.sketch', '.fig', '.pen', '.lockb']);
// Script files, where copy sits in string literals or in JSX (which plain .js/.ts
// files carry too, in React projects).
const SCRIPT_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte', '.astro']);
// Files where `<`, `>`, `{` or `}` in new text would be read as markup or JSX.
const MARKUP_EXT = new Set([...SCRIPT_EXT, '.html', '.htm', '.hbs', '.handlebars', '.mdx', '.xml',
  '.svg', '.ejs', '.njk', '.liquid', '.erb', '.php']);
const QUOTES = ['\'', '"', '`'];
// Files an edit note may change: page copy lives in markup, scripts, content and
// translation files. Everything else (package.json, shell scripts, CI, build and
// tool config, dotfiles) is off limits even when the old text matches there,
// because a note's FROM/TO comes from whoever can reach the review page, which
// over `share` is a remote reviewer. Those files are edited by hand.
const CONTENT_EXT = new Set([...MARKUP_EXT, '.md', '.markdown', '.txt', '.rst', '.adoc',
  '.json', '.yaml', '.yml', '.toml', '.po', '.pot', '.strings', '.properties', '.csv']);
const CONFIG_FILE = new RegExp([
  '\\.(config|conf)\\.[a-z]+$',                                   // vite.config.ts, postcss.config.cjs
  '(^|/)(package|composer|deno|vercel|turbo|nx|lerna|renovate|angular|firebase|now|tsconfig[^/]*|jsconfig[^/]*|wrangler)\\.jsonc?$',
  '(^|/)(docker-compose[^/]*|compose|pnpm-workspace|netlify|fly|wrangler|codecov|mkdocs)\\.(ya?ml|toml)$',
  '(^|/)(Cargo|pyproject|Pipfile)\\.toml$',
].join('|'), 'i');
const TOOL_DIRS = /^(scripts|bin|ci|tools|infra|deploy|k8s|terraform)\//i;   // at the project root (src/scripts is page code in Astro)
// Code that runs on the server: an edit there changes what the server does, not
// what the page says (API routes, middleware, env, SvelteKit/Remix server modules).
const SERVER_CODE = /(^|\/)(api|server|servers|backend|functions|lambda|workers?|db|database|prisma)\/|(^|\/)(middleware|instrumentation|env|route)\.[cm]?[jt]sx?$|\.server\.[cm]?[jt]sx?$|(^|\/)\+server\.[jt]s$/i;
// Data files hold copy only in translation and content folders, or as a locale file (en.json, fr-CA.yml).
const DATA_EXT = new Set(['.json', '.yaml', '.yml', '.toml']);
const CONTENT_DIRS = /(^|\/)(locales?|i18n|l10n|lang|langs|languages|translations?|messages|content|copy|strings|_data|data)\//i;
const LOCALE_FILE = /(^|\/)[a-z]{2}([-_][A-Za-z]{2,4})?\.(json|ya?ml|toml)$/;

/** May an edit note change this file (relative to --src)? */
export function editTarget(rel) {
  const f = rel.split(sep).join('/');
  if (f.split('/').some((part) => part.startsWith('.'))) return false;
  const ext = extname(f).toLowerCase();
  if (!CONTENT_EXT.has(ext)) return false;
  if (CONFIG_FILE.test(f) || TOOL_DIRS.test(f) || SERVER_CODE.test(f)) return false;
  return !DATA_EXT.has(ext) || CONTENT_DIRS.test(f) || LOCALE_FILE.test(f);
}

const SKIP_DIRS = new Set(['node_modules', 'dist', 'build', 'out', '.next', '.svelte-kit', '.astro', '.show-and-tell', '.git']);

const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const tokens = (s) => collapse(s).split(' ').filter(Boolean);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
const WORD = /^[\p{L}\p{N}_]/u;
const WORD_END = /[\p{L}\p{N}_]$/u;
const W = '[\\p{L}\\p{N}_]';

/** A word at either end of the text must not continue into the source ("Save" ≠ "onSave"). */
const guards = (text) => [WORD.test(text) ? `(?<!${W})` : '', WORD_END.test(text) ? `(?!${W})` : ''];

/** The text, literally, with any run of whitespace (spaces, newlines, CRLF, tabs) between words. One group per word. */
export function exactPattern(text) {
  const t = collapse(text);
  const [pre, post] = guards(t);
  return new RegExp(pre + tokens(t).map((w) => `(${esc(w)})`).join('\\s+') + post, 'gud');
}

// Diagnosis only: these say why a FROM was not found; they never drive a write.
const GAP = '(?:<[^<>]*>|\\{[^{}]*\\})*';
function markupPattern(text) {
  const chars = Array.from(collapse(text));
  const [pre, post] = guards(collapse(text));
  return new RegExp(pre + chars.map((c, i) => (c === ' ' ? `(?:\\s|<[^<>]*>|\\{[^{}]*\\})+` : esc(c) + (i < chars.length - 1 ? GAP : ''))).join('') + post, 'gu');
}
const ENTITY = {
  '&': '(?:&amp;|&#0*38;|&#x0*26;|&)', '<': '(?:&lt;|&#0*60;|<)', '>': '(?:&gt;|&#0*62;|>)',
  '"': '(?:&quot;|&#0*34;|&ldquo;|&rdquo;|")', "'": "(?:&#0*39;|&apos;|&#x0*27;|&rsquo;|&lsquo;|')",
  '’': "(?:&rsquo;|&#0*8217;|’|')", '‘': "(?:&lsquo;|&#0*8216;|‘|')",
  '“': '(?:&ldquo;|&#0*8220;|“|")', '”': '(?:&rdquo;|&#0*8221;|”|")',
  '—': '(?:&mdash;|&#0*8212;|—)', '–': '(?:&ndash;|&#0*8211;|–)', '…': '(?:&hellip;|&#0*8230;|…|\\.\\.\\.)',
  '©': '(?:&copy;|&#0*169;|©)', '®': '(?:&reg;|&#0*174;|®)', '™': '(?:&trade;|&#0*8482;|™)',
};
function entityPattern(text) {
  const [pre, post] = guards(collapse(text));
  return new RegExp(pre + Array.from(collapse(text)).map((c) => (c === ' ' ? '(?:\\s|&nbsp;|&#0*160;)+' : ENTITY[c] || esc(c))).join('') + post, 'gu');
}

/**
 * Text source files under root, gitignore-aware when ripgrep is there. Paths relative to root.
 * `strict` throws when ripgrep can't answer, instead of a walk that knows no ignore files.
 */
export function sourceFiles(root, { strict = false } = {}) {
  let list;
  try {
    list = execFileSync('rg', ['--files', ...(strict ? ['--no-config', '--no-require-git'] : []), ...IGNORE_GLOBS.flatMap((g) => ['-g', `!${g}`]), root],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 256 * 1024 * 1024 })
      .split('\n').filter(Boolean).map((f) => relative(root, resolve(root, f)));
  } catch (e) {
    if (e.status === 1) return []; // rg ran: no files at all
    if (strict) throw e;
    list = walk(root, root);
  }
  return list.filter((rel) => {
    const name = basename(rel);
    if (LOCKFILES.has(name) || BINARY_EXT.has(extname(name).toLowerCase())) return false;
    if (/\.min\.[a-z]+$/i.test(name) || name.endsWith('.map')) return false;
    return !rel.split(sep).some((part) => SKIP_DIRS.has(part));
  }).sort();
}

function walk(root, dir, out = []) {
  for (const d of readdirSync(dir, { withFileTypes: true })) {
    if (d.isSymbolicLink()) continue; // never follow a link out of the tree
    if (d.isDirectory()) { if (!SKIP_DIRS.has(d.name) && !d.name.startsWith('.')) walk(root, join(dir, d.name), out); }
    else if (d.isFile()) out.push(relative(root, join(dir, d.name)));
  }
  return out;
}

/** Opens without following a link (O_NOFOLLOW), then checks and reads that same file, so nothing can be swapped in between. */
function readPlainFile(abs) {
  let fd;
  try { fd = openSync(abs, fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0)); } catch { return null; }
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > MAX_BYTES) return null;
    return readFileSync(fd);
  } finally { closeSync(fd); }
}
/** Reads a candidate once; null for anything that isn't plain text we should touch. */
export function loadText(abs) {
  const buf = readPlainFile(abs);
  if (buf == null) return null;
  if (buf.includes(0)) return null; // binary
  const text = buf.toString('utf8');
  if (text.includes('\uFFFD') && !buf.includes(Buffer.from('\uFFFD'))) return null; // not UTF-8; a rewrite would corrupt it
  // Minified: long and almost no line breaks.
  const lines = text.split('\n').length;
  if (text.length > 4000 && text.length / lines > 400) return null;
  return text;
}

const lineOf = (text, index) => text.slice(0, index).split('\n').length;

function* matchesIn(re, text) {
  re.lastIndex = 0;
  for (let m; (m = re.exec(text));) {
    yield m;
    if (m[0].length === 0) re.lastIndex++;
  }
}

/**
 * The smallest change: words that FROM and TO share at either end stay as they
 * are in the source (with its own line breaks); only the middle is rewritten.
 * Returns {start, end, text}, a splice on the matched content.
 */
export function minimalSplice(m, F, T) {
  const tok = (i) => m.indices[i + 1];
  let k = 0;
  while (k < F.length && k < T.length && F[k] === T[k]) k++;
  let s = 0;
  while (s < F.length - k && s < T.length - k && F[F.length - 1 - s] === T[T.length - 1 - s]) s++;
  const fa = k, fb = F.length - s; // FROM words [fa, fb) change
  const mid = T.slice(k, T.length - s).join(' ');
  if (fa < fb) {
    let start = tok(fa)[0], end = tok(fb - 1)[1];
    if (!mid) { // a pure deletion takes the whitespace on one side with it
      if (fa > 0) start = tok(fa - 1)[1];
      else if (fb < F.length) end = tok(fb)[0];
    }
    return { start, end, text: mid };
  }
  if (fa > 0) { const at = tok(fa - 1)[1]; return { start: at, end: at, text: ' ' + mid }; }
  const at = tok(0)[0];
  return { start: at, end: at, text: mid + ' ' };
}

/**
 * How many lines above and below hold the rest of the passage an edit is in: as
 * far as the tag of the block around it. A visitor's edit is shown with all of
 * it. Two edits, to the start and the end of one long sentence, would otherwise
 * each look right beside lines that don't show the other (remember, below).
 */
const BLOCK_TAG = /<\/?(?:address|article|aside|blockquote|body|button|caption|dd|div|dl|dt|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|html|legend|li|main|nav|ol|option|p|pre|section|summary|table|tbody|td|template|tfoot|th|thead|tr|ul)\b/gi;
const PASSAGE_SIDE = 100;
const KEY = /^([^\S\n]*)(?:-\s+)*(?:(?:"(?:\\.|[^"\\])*"|'[^']*'|[^\s#'"-][^#]*?):(?=\s|$)|-(?=\s|$))\s*(.*)$/;
/** A YAML entry with all of its value: a folded or quoted one runs over lines, and some of those can look like keys. [start, end], or null outside any. */
function yamlEntry(text, at) {
  const lines = text.split('\n'), starts = []; let n = 0; for (const l of lines) { starts.push(n); n += l.length + 1; }
  const indent = (l) => l.search(/\S|$/), blank = (l) => !l.trim(), keyIn = (l) => KEY.exec(l.replace(/\r$/, ''));
  for (let i = 0; i < lines.length; i++) {
    const key = keyIn(lines[i]); if (!key) continue;
    const own = key[1].length; let value = key[2].replace(/^(?:[&!]\S*(?:\s+|$))+/, ''), last = i;
    if (!value || value[0] === '#') { // the value can start on the line below
      let next = i + 1; while (next < lines.length && blank(lines[next])) next++;
      if (next < lines.length && indent(lines[next]) > own && /^\s*["']/.test(lines[next]) && !keyIn(lines[next])) { value = lines[next].trim(); last = next; }
    }
    if (/^[|>][-+\d]*\s*(?:#.*)?$/.test(value)) { while (last + 1 < lines.length && (blank(lines[last + 1]) || indent(lines[last + 1]) > own)) last++; }
    else if (/^["']/.test(value)) {
      const q = value[0], shut = (l) => (q === '"' ? l.replace(/\\./g, '') : l.replace(/''/g, '')).includes(q);
      if (!shut(value.slice(1))) while (last + 1 < lines.length && !shut(lines[++last]));
    } else while (last + 1 < lines.length && !blank(lines[last + 1]) && indent(lines[last + 1]) > own && !keyIn(lines[last + 1])) last++;
    const end = starts[last] + lines[last].length;
    if (at <= end) return at >= starts[i] ? [starts[i], end] : null;
    i = last;
  }
  return null;
}
/** The text between two `mark`s that `at` is in: a triple-quoted value in TOML. */
function between(text, at, mark) {
  let open = -1, n = 0; for (let i = text.indexOf(mark); i >= 0 && i < at; i = text.indexOf(mark, i + mark.length)) { open = i; n++; }
  const shut = n % 2 ? text.indexOf(mark, at) : -1;
  return shut < 0 ? null : [open, shut + mark.length];
}

/** The quoted CSV cell `at` is in. A quote opens one only at the start of a field, and a doubled one is a quote in the words. */
function csvCell(text, at) {
  for (let i = text.indexOf('"'); i >= 0 && i < at; i = text.indexOf('"', i)) {
    if (i && !/[,;\t\n]/.test(text[i - 1])) { i++; continue; }
    let end = i + 1; for (;;) { end = text.indexOf('"', end); if (end < 0) return null; if (text[end + 1] !== '"') break; end += 2; }
    if (at <= end) return [i, end + 1];
    i = end + 1;
  }
  return null;
}
/** A line with the ones a trailing backslash joins to it. */
function joined(text, start, end) {
  const more = (s) => /(?:^|[^\\])(?:\\\\)*\\\r?$/.test(s);
  let from = text.lastIndexOf('\n', start - 1) + 1, to = text.indexOf('\n', end); if (to < 0) to = text.length;
  while (from > 0) { const up = text.lastIndexOf('\n', from - 2) + 1; if (!more(text.slice(up, from - 1))) break; from = up; }
  while (to < text.length && more(text.slice(text.lastIndexOf('\n', to - 1) + 1, to))) { const next = text.indexOf('\n', to + 1); to = next < 0 ? text.length : next; }
  return [from, to];
}
/** The value an edit in a data file is in, or null for a file that only blank lines divide. */
function dataEntry(ext, text, start, end) {
  const line = [start, end];
  if (ext === '.json') return line; // a value is on one line
  if (ext === '.yaml' || ext === '.yml') return yamlEntry(text, start);
  if (ext === '.csv') return csvCell(text, start) || line;
  if (ext === '.toml') return between(text, start, '"""') || between(text, start, `'''`) || line;
  if (ext === '.strings') return between(text.replace(/\\[^\n]/g, '__'), start, '"') || line;
  if (ext === '.properties') return joined(text, start, end);
  return null;
}

/**
 * The lines above and below to show, as [up, down]. `whole` is how many there are:
 * more than a person would read in a diff are cut off, and then an edit of somebody
 * else's in the part that isn't shown has to wait (`apart`).
 * `unit`: the string or text the edit is in, with where that starts and ends.
 */
function passage(rel, text, start, end, unit) {
  const lines = (s) => s.split('\n').length - 1, before = text.slice(0, start), ext = extname(rel).toLowerCase();
  const exact = /^(?:string|template)$/.test(unit?.kind || '') ? [unit.start, unit.end] // all of it: a page closes up the blank lines in one
    : dataEntry(ext, text, start, end);
  let [from, to] = exact || [];
  if (!exact) {
    // Markdown, templates and translation files have fewer tags to go by: to the blank line, or the tag if that is nearer.
    const edge = /^(?:jsx|html)-text$/.test(unit?.kind || '') ? BLOCK_TAG : new RegExp(`\\n[^\\S\\n]*\\r?\\n|${BLOCK_TAG.source}`, 'gi');
    from = [...before.matchAll(edge)].at(-1)?.index ?? 0;
    edge.lastIndex = end; to = edge.exec(text)?.index ?? text.length; edge.lastIndex = 0;
  }
  const whole = [lines(text.slice(Math.min(from, start), start)), lines(text.slice(end, Math.max(to, end)))];
  return Object.assign(whole.map((n) => Math.min(n, PASSAGE_SIDE)), { whole });
}

/** A unified diff of one splice, with `ctx` lines of context. Line endings shown without \r. */
export function unifiedDiff(rel, before, after, start, oldEnd, newEnd, ctx = 2, [up, down] = [0, 0]) {
  const lineStart = before.lastIndexOf('\n', start - 1) + 1;
  const endOf = (text, at) => { const i = text.indexOf('\n', at); return i === -1 ? text.length : i; };
  const strip = (l) => l.replace(/\r$/, '');
  const oldLines = before.slice(lineStart, endOf(before, oldEnd)).split('\n').map(strip);
  const newLines = after.slice(lineStart, endOf(after, newEnd)).split('\n').map(strip);
  const all = before.split('\n').map(strip);
  const first = lineOf(before, lineStart) - 1; // 0-based
  const pre = all.slice(Math.max(0, first - Math.max(ctx, up)), first);
  const post = all.slice(first + oldLines.length, first + oldLines.length + Math.max(ctx, down));
  const from = first - pre.length + 1;
  return [
    `--- a/${rel}`, `+++ b/${rel}`,
    `@@ -${from},${pre.length + oldLines.length + post.length} +${from},${pre.length + newLines.length + post.length} @@`,
    ...pre.map((l) => ` ${l}`), ...oldLines.map((l) => `-${l}`), ...newLines.map((l) => `+${l}`), ...post.map((l) => ` ${l}`),
  ].join('\n');
}

/** Write a file whole, through a temp file and a rename, if it is inside root and still says `before`. */
export function replaceFile(rootReal, abs, before, after) {
  const real = realpathSync(abs);
  if (real !== rootReal && !real.startsWith(rootReal + sep)) throw new Error('outside --src');
  if (loadText(real) !== before) throw Object.assign(new Error('changed on disk while applying; re-run'), { code: 'CHANGED' });
  const tmp = join(dirname(real), `.${basename(real)}.show-and-tell-${randomUUID()}.tmp`);
  const fd = openSync(tmp, 'wx', 0o600);
  try {
    try { writeFileSync(fd, after); } finally { closeSync(fd); }
    chmodSync(tmp, statSync(real).mode);
    renameSync(tmp, real);
  } catch (e) { rmSync(tmp, { force: true }); throw e; }
}

/**
 * Plan (and with `yes`, perform) every open text edit.
 * @param {object} p  openProject(...)
 * @param {object} o
 * @param {string[]} [o.ids]  only these notes (default: every open text edit)
 * @param {boolean} [o.sent]  only versions included in the latest Send
 * @param {boolean} [o.yes]   write the files and resolve the notes
 * @param {string[]} [o.includeShared]  `<note id>@<code>` for a diff from a share link that a person has read and okayed
 * @param {string[]} [o.includeCode]  note ids whose held change (code-like text, a URL or an email) a person has okayed
 * @param {string[]} [o.files]  the source files to search, when the caller has listed them
 * @param {Function} [o.beforeWrite]  called with `yes`, right before any write, with {results, textOf};
 *   unless it returns true nothing is written or resolved
 * @returns {Promise<{root, results: Array<{id, status: 'apply'|'applied'|'already'|'skipped'|'failed', reason?, file?, line?, diff?, from?, to?}>}>}
 *   status `apply` is a dry-run plan; `applied` was written and resolved.
 */
export async function applyEdits(p, { ids = [], sent = false, yes = false, includeCode = [], includeShared = [], files: listed, beforeWrite } = {}) {
  const okayed = new Map(includeShared.map((s) => { const at = s.lastIndexOf('@'); return at < 0 ? [s, ''] : [s.slice(0, at), s.slice(at + 1)]; }));
  // Why a shared note can't be written: '' when the diff is the one that was okayed.
  const shareHold = (a, r) => {
    r.seal = `${a.id}@${diffCode(r.diff)}`;
    if (`${a.id}@${okayed.get(a.id)}` === r.seal) return '';
    return okayed.get(a.id) === undefined ? SHARE_HELD : SHARE_CHANGED;
  };
  const allowCode = new Set(includeCode); // note ids a person has okayed
  const root = p.root;
  let rootReal;
  try { rootReal = realpathSync(root); } catch { throw new Error(`--src ${root} does not exist`); }
  if (!statSync(rootReal).isDirectory()) throw new Error(`--src ${root} is not a directory`);

  const candidates = ids.length
    ? ids.map((id) => p.get(id) || { id, missing: true })
    : p.items().filter((a) => (a.kind === 'edit' && a.edit) || isCopy(a));

  const notes = sent ? candidates.filter(inRound(p.round())) : candidates;
  const all = listed || sourceFiles(root);
  const files = all.filter(editTarget);
  const offLimits = all.filter((rel) => !editTarget(rel));
  const cache = new Map(); // rel → {abs, original, content} (content changes as notes apply)
  const textOf = (rel) => {
    if (!cache.has(rel)) {
      const abs = join(root, rel);
      const t = loadText(abs);
      cache.set(rel, t == null ? null : { abs, original: t, content: t });
    }
    return cache.get(rel);
  };
  // Longest literal word first: a cheap includes() rules out most files before any regex runs.
  const findAll = (re, needle) => {
    const out = [];
    for (const rel of files) {
      const f = textOf(rel);
      if (!f || (needle && !f.content.includes(needle))) continue;
      for (const m of matchesIn(re, f.content)) out.push({ rel, m, line: lineOf(f.content, m.index) });
    }
    return out;
  };
  const offLimitsHits = (re, needle) => {
    const out = [];
    for (const rel of offLimits) {
      const t = loadText(join(root, rel));
      if (t == null || (needle && !t.includes(needle))) continue;
      for (const m of matchesIn(re, t)) out.push({ rel, m, line: lineOf(t, m.index) });
    }
    return out;
  };
  const longest = (text) => tokens(text).reduce((a, b) => (b.length > a.length ? b : a), '');
  const longestRun = (text) => (collapse(text).match(/[\p{L}\p{N}]+/gu) || []).reduce((a, b) => (b.length > a.length ? b : a), '');
  const where = (hits) => hits.slice(0, 3).map((h) => `${h.rel}:${h.line}`).join(', ') + (hits.length > 3 ? ', …' : '');

  // Copy edits (copy edit mode) carry the exact span they change: planned first,
  // all against the file as it was read, so two edits in one file can't shift
  // each other. Find-and-replace edits then run on the result.
  const scanned = new Map(); // rel → copy-map units, for the code-or-copy check
  const copyResults = planCopyEdits(notes.filter((a) => !a.missing && isCopy(a) && isOpen(a)), { files, textOf, allowCode, shareHold, yes });

  const results = [];
  for (const a of notes) {
    if (copyResults.has(a.id)) { results.push(copyResults.get(a.id)); continue; }
    const r = { id: a.id };
    results.push(r);
    if (a.missing) { Object.assign(r, { status: 'skipped', reason: `no note ${a.id} on "${p.name}"` }); continue; }
    if (isCopy(a) && !isOpen(a)) { Object.assign(r, { status: 'skipped', reason: `already ${a.status}` }); continue; }
    if (a.kind !== 'edit' || !a.edit) { Object.assign(r, { status: 'skipped', reason: `not a text edit (${a.kind || 'feedback'})` }); continue; }
    if (!isOpen(a)) { Object.assign(r, { status: 'skipped', reason: `already ${a.status}` }); continue; }
    let from = collapse(a.edit.from), to = collapse(a.edit.to);
    if (a.edit.breaks) { Object.assign(r, { from, status: 'skipped', reason: `the new text ${a.edit.breaks > 0 ? 'adds' : 'takes out'} a line break, which is markup. Edit by hand` }); continue; }
    Object.assign(r, { from, to });
    if (!from) { Object.assign(r, { status: 'skipped', reason: 'FROM is empty: nothing to find' }); continue; }
    if (from === to) { Object.assign(r, { status: 'skipped', reason: 'FROM and TO are the same text' }); continue; }

    const locate = (f, t) => {
      const hits = findAll(exactPattern(f), longest(f));
      // Already applied: TO is there and FROM isn't, or FROM only shows up inside TO.
      const toHits = t ? findAll(exactPattern(t), longest(t)) : [];
      const inside = (h) => toHits.some((x) => x.rel === h.rel && x.m.index <= h.m.index && h.m.index + h.m[0].length <= x.m.index + x.m[0].length);
      return { hits, toHits, live: hits.filter((h) => !inside(h)) };
    };
    let { hits, toHits, live } = locate(from, to);
    // Not there whole: an edit captured on a container glues its children's
    // texts together. Try just the changed words, with as much context as is
    // still found exactly once (narrow-edit.js).
    if (!hits.length && !toHits.length) {
      // Only when FROM is provably glued source copy: the whole FROM must match
      // exactly one region with only tags between its pieces, and the changed
      // words must be found inside that region. "Hello Ana world" over
      // `Hello {name} world` + an unrelated "Ana" elsewhere fails this.
      const regions = findAll(markupPattern(from), ''); // no literal pre-filter: glued words are never literal
      const region = regions.length === 1 ? regions[0] : null;
      const within = (h) => region && h.rel === region.rel && h.m.index >= region.m.index && h.m.index + h.m[0].length <= region.m.index + region.m[0].length;
      for (const c of region ? narrowCandidates(from, to) : []) {
        const got = locate(c.from, c.to);
        if (got.live.length === 1 && within(got.live[0])) {
          ({ hits, toHits, live } = got);
          from = c.from; to = c.to;
          Object.assign(r, { from, to, narrowed: true });
          break;
        }
      }
    }
    // A short TO ("Go") matches unrelated text, so only a distinctive one counts as proof.
    if (!live.length && toHits.length === 1 && (hits.length || to.length >= 16)) {
      Object.assign(r, { status: 'already', file: toHits[0].rel, line: toHits[0].line }); continue;
    }
    if (!live.length && toHits.length === 1) {
      Object.assign(r, { status: 'skipped', reason: `old text not found; the new text appears once (${where(toHits)}) but is too short to be sure it's this one. Check, then resolve` }); continue;
    }
    if (!live.length && toHits.length > 1) {
      Object.assign(r, { status: 'skipped', reason: `old text not found; new text already appears ${toHits.length} times (${where(toHits)}). Check by hand, then resolve` }); continue;
    }
    if (live.length > 1) {
      Object.assign(r, { status: 'skipped', reason: `found ${live.length} times (${where(live)}). Ambiguous: edit by hand` }); continue;
    }
    if (!live.length) {
      const there = offLimitsHits(exactPattern(from), longest(from));
      if (there.length) { Object.assign(r, { status: 'skipped', reason: `only found in ${where(there)}, which apply never edits (config, scripts or tooling). If the change is wanted, make it by hand` }); continue; }
      Object.assign(r, { status: 'skipped', reason: diagnose(from, findAll, longestRun(from), where) }); continue;
    }

    const [{ rel, m, line }] = live;
    const f = cache.get(rel);
    if (beforeWrite) r.span = [m.index, m.index + m[0].length];
    const sp = minimalSplice(m, tokens(from), tokens(to));
    if (MARKUP_EXT.has(extname(rel).toLowerCase()) && /[<>{}]/.test(sp.text)) {
      Object.assign(r, { status: 'skipped', file: rel, line, reason: `new text has <, >, { or }, which ${extname(rel)} reads as markup. Edit by hand` }); continue;
    }
    // Inside a quoted string: the new text must not contain that quote.
    const before = f.content[m.index - 1], after = f.content[m.index + m[0].length];
    if (before && before === after && `"'\``.includes(before) && sp.text.includes(before)) {
      Object.assign(r, { status: 'skipped', file: rel, line, reason: `the text sits in a ${before}…${before} string and the new text contains ${before}. Edit by hand` }); continue;
    }
    const unitHere = () => {
      if (!scanned.has(rel)) scanned.set(rel, scanFile(rel, f.content));
      return scanned.get(rel).find((u) => u.start <= m.index && m.index + m[0].length <= u.end);
    };
    // In script files the text may sit in a string literal that starts before the
    // match ('Fresh coffee, roasted daily…'). Unless it is clearly JSX/template
    // text, a quote the old text didn't have could end that string early.
    if (SCRIPT_EXT.has(extname(rel).toLowerCase())) {
      // Its own quote is never safe, even when the old text had one (escaped).
      const added = QUOTES.filter((q) => sp.text.includes(q) && (!from.includes(q) || q === unitHere()?.quote));
      if (added.length && !/^(?:jsx|html)-text$/.test(unitHere()?.kind || '')) {
        Object.assign(r, { status: 'skipped', file: rel, line, reason: `the new text adds ${added.join(' ')}, which could end the string this text sits in (${extname(rel)}). Edit by hand` }); continue;
      }
    }
    // Data, front matter, attributes, Markdown: words that would be syntax there wait for a person.
    const syntax = syntaxProblem(rel, f.content, sp.start, sp.end, sp.text, unitHere());
    if (syntax) { Object.assign(r, { status: 'skipped', file: rel, line, reason: `${syntax} (${extname(rel)}). Edit by hand` }); continue; }
    // In a script or markup file, outside plain text between tags, the old text
    // must sit in a string or attribute the scanner reads as copy: an href, a URL
    // in an inline <script>, a key or selector is code, whatever the note says.
    // Heuristics, so they hold a note back for a person rather than refusing it.
    const held = (why) => {
      if (allowCode.has(a.id)) { r.warning = why; return false; }
      Object.assign(r, { status: 'skipped', file: rel, line, reason: CODE_HELD });
      return true;
    };
    if (LINKISH.test(from) || LINKISH.test(to)) { if (held('changes a URL or email address')) continue; }
    else if (!certainlyCopy(rel, f.content, m.index, m.index + m[0].length, unitHere()) && held('changes a string that looks like code')) continue;
    const next = f.content.slice(0, sp.start) + sp.text + f.content.slice(sp.end);
    const around = a.viaShare ? passage(rel, f.content, sp.start, sp.end, unitHere()) : undefined;
    r.diff = unifiedDiff(rel, f.content, next, sp.start, sp.end, sp.start + sp.text.length, 2, around);
    const hold = a.viaShare && shareHold(a, r);
    if (hold) {
      // Shown against the file as it is: no later diff may rest on one nobody has okayed.
      Object.assign(r, yes ? { status: 'skipped', reason: hold } : { status: 'apply' }, { file: rel, line });
      continue;
    }
    const changed = lineOf(f.content, sp.start), grown = breaks(next) - breaks(f.content), undone = undoesRead(f, next, changed, grown) || apart(f, changed, breaks(f.content.slice(sp.start, sp.end)), around);
    if (undone) { Object.assign(r, { status: 'skipped', file: rel, line, reason: TOGETHER(undone) }); continue; }
    delete r.seal;
    f.content = next;
    shift(f, changed, grown);
    if (a.viaShare) remember(f, a.id, r.diff, changed);
    scanned.delete(rel); // the spans moved: the next note in this file reads it afresh
    Object.assign(r, { status: 'apply', file: rel, line });
  }

  if (!yes) return { root, results };
  if (beforeWrite && beforeWrite({ results, textOf }) !== true) return { root, results };

  // Write every changed file whole, then resolve. A file that fails (or changed
  // on disk since it was read) fails its notes and leaves the others alone.
  const failed = new Map();
  for (const [rel, f] of cache) {
    if (!f || f.content === f.original) continue;
    try { replaceFile(rootReal, f.abs, f.original, f.content); } catch (e) { failed.set(rel, e); }
  }
  for (const r of results) {
    if (r.status === 'apply' && failed.has(r.file)) { Object.assign(r, { status: 'failed', reason: `not written: ${failed.get(r.file).message}`, code: failed.get(r.file).code }); continue; }
    if (r.status !== 'apply' && r.status !== 'already') continue;
    const resolution = `${r.status === 'apply' ? 'Applied' : 'Already in source'}: ${r.file}:${r.line}`;
    try {
      await p.act('resolve', r.id, resolution, { current: true });
      if (r.status === 'apply') r.status = 'applied';
      r.resolution = resolution;
    } catch (e) { r.resolveError = e.message; if (r.status === 'apply') r.status = 'applied'; }
  }
  return { root, results };
}

// Notes come from whoever can reach the review page (over `share`, someone else),
// so a change to what looks like code (a URL, key, selector) waits for a person.
// No check on the words can promise that an edit is harmless in every file, so
// somebody else's words are written only after a person has read the diff.
const SHARE_HELD = 'held: it came over a share link. Read its diff (the same command without --yes), check it with the person you work for, then re-run with the --include-shared code it shows';
const SHARE_CHANGED = 'held: this is not the diff that was okayed. The note or the file has changed since, or the code is missing. Read it again without --yes';
const TOGETHER = (id) => `changes lines beside another edit in this round (${id}), and one of the two came over a share link. Together they would say something neither diff showed. Apply that one first, then read this one again`;
/** The lines a diff says will be in the file: what is added, and what is around it. */
const shownBy = (diff) => diff.split('\n').slice(3).filter((l) => l[0] !== '-').map((l) => l.slice(1)).join('\n');
const breaks = (s) => s.split('\n').length - 1;
/** Are these lines at this place (1-based) in the file? */
const linesAt = (content, line, lines) => content.split('\n').slice(line - 1, line + breaks(lines)).map((l) => l.replace(/\r$/, '')).join('\n') === lines;
const placeOf = (diff) => Number(/^@@ -\d+,\d+ \+(\d+)/m.exec(diff)[1]);
// The promise of an okay: the lines that were read are the lines that end up in the
// file, in that place: the same lines somewhere else are not them. So a later edit that
// would change any of them waits, whoever wrote it. `from` is the line an edit starts on
// and `grown` the lines it adds, which move what was read below it.
const remember = (f, id, diff, at, moved = 0) => { (f.read ||= []).push({ id, at, lines: shownBy(diff), line: placeOf(diff) + moved }); };
const undoesRead = (f, next, from, grown) => (f.read || []).find((r) => !linesAt(next, r.line + (r.line > from ? grown : 0), r.lines))?.id || '';
const shift = (f, from, grown) => { for (const r of f.read || []) { if (r.line > from) r.line += grown; if (r.at > from) r.at += grown; } };
/** A visitor's edit in the same long passage as this one (at line `from`, over `span` more), where this one's diff doesn't reach. */
// `moved`: how far edits above have pushed it down since the passage was measured.
const apart = (f, from, span, around, moved = 0) => (around && around.whole.some((n, i) => n > around[i]) && (f.read || []).find(({ at }) =>
  (at < from - around[0] && at >= from - around.whole[0] - Math.max(0, moved)) || (at > from + span + around[1] && at <= from + span + around.whole[1]))?.id) || '';
/** A diff as a short code, place and context included: an okay covers what was read, where it was read. */
export const diffCode = (diff) => createHash('sha256').update(diff).digest('hex').slice(0, 12);
const CODE_HELD = 'held: it changes a URL, an email address or text that looks like code (a key, selector or logic). Check it with the person you work for; if they want it, re-run with --include-code <this id>';
// A URL, a bare domain with a path, or an email address: where a note could point people or data elsewhere.
const LINKISH = /(https?:\/\/|www\.)|[\w.+-]+@[\w-]+\.[a-z]{2,}|\b[a-z0-9-]+\.[a-z]{2,}\//i;

const isCopy = (a) => a.kind === 'copy' && a.copy && typeof a.copy.unit === 'object' && a.copy.unit && typeof a.copy.to === 'string';

/**
 * Plan every copy edit: each one's span is checked against the file as read
 * (or found again, exactly once, if the file moved), and its splices are
 * computed by server/copy-edit.js. Splices that overlap another note's are
 * refused. Sets each file's new content.
 * @returns {Map<id, result>}
 */
function planCopyEdits(notes, { files, textOf, allowCode = new Set(), shareHold, yes = false }) {
  const out = new Map();
  const known = new Set(files);
  const byFile = new Map(); // rel → [{start, end, text, id}]
  const scans = new Map();
  for (const a of notes) {
    let u = a.copy.unit;
    const to = a.copy.to;
    const rel = String(u.file || '');
    const r = { id: a.id, from: a.copy.from ?? u.display ?? u.text ?? '', to, copy: true };
    out.set(a.id, r);
    const skip = (reason, extra = {}) => Object.assign(r, { status: 'skipped', reason, ...extra });
    if (!known.has(rel)) { skip(`${rel || '(no file)'} is not a source file under --src`); continue; }
    const f = textOf(rel);
    if (!f) { skip(`${rel} can't be read as text`); continue; }
    if (typeof u.raw !== 'string' || !Number.isInteger(u.start)) { skip('the note has no source span'); continue; }
    // An Astro component prop is read as written (copy-map.js `verbatim`). A note
    // saved without the flag would be planned as decoded text: "Q&amp;A" changed
    // to "Q&A" read as no change. The source says which it is.
    if (!u.verbatim && currentUnit(rel, f.original, u.start, u.raw, scans)?.verbatim) u = { ...u, verbatim: true };
    const plan = planUnitEdit(u, to);
    if (plan.error) { skip(`${plan.error}. Edit by hand`, { file: rel, line: lineOf(f.original, Math.min(u.start, f.original.length)) }); continue; }
    if (!plan.splices.length) { skip('the new text is the same as the old', { file: rel }); continue; }
    const loc = relocate(f.original, u.raw, u.start);
    if (loc.error) {
      const done = relocate(f.original, applySplices(u.raw, 0, plan.splices), u.start);
      if (done.at != null) Object.assign(r, { status: 'already', file: rel, line: lineOf(f.original, done.at) });
      else skip(`${loc.error}. Re-open the copy view, or edit by hand`, { file: rel });
      continue;
    }
    // Encode for the string as it is now (its quote, parts, script context), not as the snapshot saw it.
    const now = freshPlan(rel, f.original, u, to, loc.at, scans);
    if (now.error) { skip(`${now.error}. Re-open the copy view, or edit by hand`, { file: rel, line: lineOf(f.original, loc.at) }); continue; }
    // A string the scanner judges to be code (a URL, key, selector, event name) is
    // never rewritten from a note: it changes behaviour, not copy. Edit by hand.
    const codeLike = currentUnit(rel, f.original, loc.at, u.raw, scans)?.copy === 'no';
    const linkLike = LINKISH.test(u.raw) || LINKISH.test(to);
    if (codeLike || linkLike) {
      if (!allowCode.has(a.id)) { skip(CODE_HELD, { file: rel, line: lineOf(f.original, loc.at) }); continue; }
      r.warning = linkLike ? 'changes a URL or email address' : 'changes a string that looks like code';
    }
    if (/^(?:string|template)$/.test(u.kind) && /<[a-z/!]/i.test(to)) { skip('the new text has markup, which a string can put on the page as HTML. Edit by hand', { file: rel, line: lineOf(f.original, loc.at) }); continue; }
    const abs = now.splices.map((sp) => ({ start: loc.at + sp.start, end: loc.at + sp.end, text: sp.text, id: a.id }));
    const taken = byFile.get(rel) || [];
    // Overlapping ranges, or two edits at one point where either inserts: the order would decide the result.
    const clash = taken.find((t) => abs.some((x) => (x.start < t.end && t.start < x.end) || (x.start === t.start && (x.start === x.end || t.start === t.end))));
    if (clash) { skip(`overlaps another copy edit in this round (${clash.id}). Apply that one first`, { file: rel }); continue; }
    const start = Math.min(...abs.map((x) => x.start)), end = Math.max(...abs.map((x) => x.end));
    const after = applySplices(f.original, 0, abs);
    const delta = after.length - f.original.length;
    const around = a.viaShare ? passage(rel, f.original, start, end, { kind: u.kind, start: loc.at, end: loc.at + u.raw.length }) : undefined;
    Object.assign(r, { status: 'apply', file: rel, line: lineOf(f.original, loc.at), diff: unifiedDiff(rel, f.original, after, start, end, end + delta, 2, around) });
    const hold = a.viaShare && shareHold(a, r);
    if (hold) { if (yes) Object.assign(r, { status: 'skipped', reason: hold }); continue; }
    // Every diff here is shown against the file as it was. With the others written too, does it still say that?
    const all = [...taken, ...abs], next = applySplices(f.original, 0, all);
    const moved = taken.filter((t) => t.end <= start).reduce((n, t) => n + breaks(t.text) - breaks(f.original.slice(t.start, t.end)), 0);
    const from = lineOf(f.original, start) + moved, grown = breaks(after) - breaks(f.original);
    const undone = undoesRead(f, next, from, grown) || apart(f, from, breaks(f.original.slice(start, end)), around, moved) || (a.viaShare && !linesAt(next, placeOf(r.diff) + moved, shownBy(r.diff)) && taken.at(-1)?.id);
    if (undone) { delete r.diff; delete r.seal; skip(TOGETHER(undone)); continue; }
    delete r.seal;
    byFile.set(rel, all);
    shift(f, from, grown);
    if (a.viaShare) remember(f, a.id, r.diff, from, moved);
  }
  for (const [rel, splices] of byFile) { const f = textOf(rel); f.content = applySplices(f.original, 0, splices); }
  return out;
}

function diagnose(from, findAll, needle, where) {
  const ent = findAll(entityPattern(from), needle);
  if (ent.length) return `HTML entities differ from the rendered text (${where(ent)}). Edit by hand`;
  const split = findAll(markupPattern(from), needle);
  if (split.length) return `looks split across JSX/markup (${where(split)}). Edit by hand`;
  const ci = findAll(new RegExp(exactPattern(from).source, 'gui'), '');
  if (ci.length) return `found only with different capitalisation (${where(ci)}); CSS may be changing the case. Edit by hand`;
  return 'not found in the source (it may be built from data, a CMS or several pieces)';
}

/** Plain-text report for the CLI. */
export function renderApply({ root, results: found }, { yes = false } = {}) {
  // A name or a reason can hold a note's own words: one line each, whatever they are.
  const results = found.map((r) => ({ ...r, ...Object.fromEntries(['file', 'reason', 'from', 'warning', 'resolveError'].filter((k) => r[k]).map((k) => [k, fenceValue(r[k])])) }));
  const out = [];
  const by = (s) => results.filter((r) => r.status === s);
  const writes = by(yes ? 'applied' : 'apply'), already = by('already'), skipped = by('skipped'), failed = by('failed');
  if (!results.length) return `No open text edits. Nothing to apply under ${root}.`;
  out.push(yes ? `Applied under ${root}.` : `Dry run under ${root}: nothing written. Re-run with --yes to write these and resolve the notes.`);
  for (const r of writes) {
    out.push('', `[${r.id}] ${r.file}:${r.line}${r.warning ? ` · WARNING: ${r.warning}` : ''}${r.seal ? ` · from a share link: written only with --include-shared ${r.seal}` : ''}${r.resolution ? ` · resolved` : ''}${r.resolveError ? ` · NOT resolved: ${r.resolveError}` : ''}`, r.diff);
  }
  if (already.length) {
    out.push('', `Already in source${yes ? ' (resolved, nothing written)' : ' (--yes resolves these without writing)'}:`);
    for (const r of already) out.push(`  [${r.id}] ${r.file}:${r.line}${r.resolveError ? ` · NOT resolved: ${r.resolveError}` : ''}`);
  }
  if (failed.length) {
    out.push('', 'Failed:');
    for (const r of failed) out.push(`  [${r.id}] ${r.file}: ${r.reason}`);
  }
  if (skipped.length) {
    out.push('', 'Skipped:');
    const short = (s) => (s.length > 60 ? `${s.slice(0, 57)}…` : s);
    for (const r of skipped) out.push(`  [${r.id}]${r.from ? ` "${short(r.from)}"` : ''}: ${r.reason}`);
  }
  out.push('', `${writes.length} ${yes ? 'applied' : 'to apply'}, ${already.length} already in source, ${failed.length ? `${failed.length} failed, ` : ''}${skipped.length} skipped.`);
  return visible(out.join('\n'));
}
