// A sent note that is already an exact edit does not need an agent. This writes
// it straight into the source, or returns null and the note goes to the agent as
// usual. Null is the answer to every doubt: it always means nothing was written.
//
//   edit, copy   the text of one element, or one alt/title/aria-label/placeholder,
//                in an .html file, under every rule of `apply` (apply.js)
//   tweak        one plain value in one top-level rule of one .css file
//
// It never touches the note: the caller checks the page and closes it.
import { realpathSync } from 'node:fs';
import { join } from 'node:path';
import { applyEdits, editTarget, loadText, replaceFile, sourceFiles } from './apply.js';
import { isOpen } from './agent.js';
import { currentUnit, displayText, relocate } from './copy-edit.js';
import { scanFile } from './copy-map.js';
import { applyParameters } from './parameter-edit.js';
import { matchesSource } from './parameter-source.js';
import { variationComment, matchesVariation } from './variation.js';
import { revision } from './round.js';

const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const clip = (s) => { const t = collapse(s); return t.length > 80 ? t.slice(0, 79) + '…' : t; };
const posix = (rel) => rel.replaceAll('\\', '/');

/**
 * @param {object} project  openProject(name, { src })
 * @param {object} note     as project.get(id) returns it
 * @param {object} [o]
 * @param {() => boolean} [o.valid]  synchronous; asked right before a write, and only `true` allows it
 * @returns {Promise<{message: string, verification: string} | null>}  throws when a write fails
 */
export async function localEdit(project, note, { valid = () => true, before } = {}) {
  if (!isExact(note)) return null;
  const root = realpathSync(project.root);
  if (note.variation) {
    if (!matchesVariation(note.variation,before,'from')) return null;
    return applyParameters(root,note.variation.changes,
      (rel,text) => matchesSource(before.frames,rel,text) && valid());
  }
  let files;
  // Without ripgrep there is no telling which files are ignored.
  try { files = sourceFiles(root, { strict: true }); } catch { return null; }
  return note.kind === 'tweak' ? styleEdit(root, files, note.tweak, valid) : textEdit(root, files, project.name, note, valid);
}

/** The whole request is the structured change: first version, no thread, no words added, nothing filmed or drawn. */
function isExact(note) {
  if (note?.viaShare) return false; // no diff is shown here, so never somebody else's words
  if (!note?.id || note.author !== 'reviewer' || !isOpen(note) || revision(note)) return false;
  if (note.nth || note.replies?.length || note.note || note.proof || note.verdict || note.reopenedFrom) return false;
  if (note.media || note.game || note.playhead || note.point || note.box) return false;
  if (note.variation) return note.kind==='feedback' && note.elementPath==='html' &&
    !note.edit && !note.copy && !note.tweak && !note.voice && !note.reviewContext?.replay &&
    !!note.comment && note.comment===variationComment(note.variation);
  const says = (text) => collapse(note.comment) === collapse(text);
  const change = note.kind === 'edit' ? note.edit : note.kind === 'copy' ? note.copy : null;
  if (change) return typeof change.to === 'string' && !!collapse(change.to) && says(`Change to: "${change.to}"`);
  const t = note.kind === 'tweak' && note.tweak;
  // A named token is the project's to write; one of several alike may be meant alone.
  if (!t || t.token || note.nth || !t.ruleSource || t.ruleSource.inherited) return false;
  const scale = t.onScale ? 'a value the page already uses' : 'off scale';
  return says(`Tweak: ${t.selector} ${t.property} ${t.from} → ${t.to} (${scale}), rule in ${t.ruleSource.href} ${t.ruleSource.selector}`);
}

/** Reached without passing through a link. */
const isOwnFile = (root, rel) => { try { return realpathSync(join(root, rel)) === join(root, rel); } catch { return false; } };

// ---- text ------------------------------------------------------------------

const ATTRS = new Set(['alt', 'title', 'aria-label', 'placeholder']);
const isPageText = (u) => !u.inScript && u.copy !== 'no' && (u.kind === 'html-text' || (u.kind === 'html-attr' && ATTRS.has(u.attr)));

/** Is the place `apply` found the whole text of one element or attribute, and not a part of something longer? */
function isWholeText(note, r, text) {
  const units = scanFile(r.file, text).filter(isPageText);
  const saying = (words, kind) => units.filter((u) => u.kind === kind && u.text === collapse(words));
  if (note.kind === 'edit') {
    // `apply` writes an edit as typed, so an & could become an entity.
    if (/[&<>{}]/.test(note.edit.to)) return false;
    const found = saying(r.status === 'already' ? note.edit.to : note.edit.from, 'html-text');
    if (found.length !== 1) return false;
    if (r.status === 'already') return found[0].line === r.line;
    return found[0].start === r.span?.[0] && found[0].end === r.span?.[1];
  }
  const { unit, from, to } = note.copy;
  if (r.status === 'already') {
    const found = saying(to, unit.kind);
    return found.length === 1 && found[0].line === r.line;
  }
  const { at } = relocate(text, unit.raw, unit.start);
  const now = at == null ? null : currentUnit(r.file, text, at, unit.raw);
  return !!now && isPageText(now) && collapse(displayText(now)) === collapse(from);
}

async function textEdit(root, files, name, note, valid) {
  // `apply` closes what it writes. This project has one note, and closing it does nothing.
  const alone = { name, root, get: () => note, act: async () => {} };
  // A literal hit can be the wrong page when the intended page uses entities.
  // So can the one place All text chose, when another page says the same.
  {
    const from = collapse((note.edit || note.copy).from);
    let hits = 0;
    for (const rel of files.filter(path => /\.html?$/i.test(path))) {
      const html = loadText(join(root,rel));
      if (html == null) return null;
      for (const u of scanFile(rel,html)) {
        if (u.kind === 'html-text' && collapse(u.text) === from && ++hits > 1) return null;
      }
    }
  }
  let agreed = false;
  const beforeWrite = ({ results: [r], textOf }) => {
    if (!['apply', 'already'].includes(r.status) || r.narrowed || !/\.html?$/i.test(r.file) || !isOwnFile(root, r.file)) return false;
    agreed = isWholeText(note, r, textOf(r.file).original) && valid() === true;
    return agreed;
  };
  const { results: [r] } = await applyEdits(alone, { ids: [note.id], yes: true, files, beforeWrite });
  if (!agreed || r.code === 'CHANGED') return null;
  if (r.status === 'failed') throw new Error(`${r.file} ${r.reason}`);
  const at = `${posix(r.file)}:${r.line}`, to = clip((note.edit || note.copy).to);
  if (r.status === 'already') return already(`"${to}"`, at);
  return { message: `Changed the text to "${to}" in ${at}.`, verification: 'Exact text replaced in the one place it appears.' };
}

const already = (what, at) => ({ message: `The source already says ${what} in ${at}.`, verification: 'Found in the source; nothing was written.' });

// ---- style -----------------------------------------------------------------

/** Lengths in px, sides written out: "8px 12px" and "8px 12px 8px 12px" are one value. */
const lengths = (most, min, max) => (v) => {
  const list = v.split(/\s+/).map((x) => (x === '0' ? 0 : /^\d{1,4}(\.\d{1,2})?px$/.test(x) ? parseFloat(x) : NaN));
  if (list.length > most || !list.every((n) => n >= min && n <= max)) return null;
  const [a, b = a, c = a, d = b] = list;
  return [a, b, c, d].join(' ');
};
const weight = (v) => (/^[1-9]00$/.test(v) ? v : null);
/** #rgb, #rrggbb, #rrggbbaa and rgb(r, g, b), as eight hex digits. */
function colour(v) {
  const rgb = /^rgb\((\d{1,3}), ?(\d{1,3}), ?(\d{1,3})\)$/i.exec(v);
  if (rgb) return rgb.slice(1).every((n) => n <= 255) ? rgb.slice(1).map((n) => Number(n).toString(16).padStart(2, '0')).join('') + 'ff' : null;
  const hex = /^#([\da-f]{3}|[\da-f]{6}|[\da-f]{8})$/i.exec(v)?.[1].toLowerCase();
  if (!hex) return null;
  return (hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex).padEnd(8, 'f');
}
// `read` gives a value in one form, or null when it isn't one we write.
// `also`: other declarations that set the same thing, so the rule has two answers.
const STYLES = {
  'font-size': { read: lengths(1, 1, 400), also: /^font$/ },
  'font-weight': { read: weight, also: /^font$/ },
  padding: { read: lengths(4, 0, 1000), also: /^padding-/ },
  gap: { read: lengths(2, 0, 1000), also: /^(row|column|grid|grid-row|grid-column)-gap$/ },
  'border-radius': { read: lengths(4, 0, 1000), also: /^border-.+-radius$/ },
  'background-color': { read: colour, also: /^background$/ },
  color: { read: colour, also: /^$/ },
};

/** The one stylesheet the browser named. Its path is only compared with files we listed, never opened. */
function sheetFor(files, href) {
  if (typeof href !== 'string' || !/^[\w@-][\w@.-]*(\/[\w@-][\w@.-]*)*\.css$/.test(href)) return null;
  const found = files.filter((f) => posix(f) === href || posix(f).endsWith('/' + href));
  // `apply` has the folders no note may change (tooling, server code, dotfiles); a page beside it stands in.
  return found.length === 1 && editTarget(found[0].replace(/css$/, 'html')) ? found[0] : null;
}

const HIDE = /\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|url\([^"'()\\]*\)/gi;
const tidy = (selector) => collapse(selector.replace(/>/g, ' > '));

/** Every block with a prelude: {selector, open, close, depth}. Null when the braces don't add up. */
function blocks(css) {
  const out = [], stack = [];
  let start = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === '{') { stack.push({ selector: css.slice(start, i), start, open: i, depth: stack.length }); start = i + 1; }
    else if (css[i] === '}') { if (!stack.length) return null; out.push({ ...stack.pop(), close: i }); start = i + 1; }
    else if (css[i] === ';') start = i + 1;
  }
  return stack.length ? null : out;
}

/** Where the property's value sits: {start, end}, only if one rule has this selector and sets it once. */
function findValue(text, selector, property) {
  // Same length, so offsets hold: comments become spaces, strings and urls filler.
  const css = text.replace(HIDE, (m) => (m.startsWith('/*') ? ' ' : 'x').repeat(m.length));
  if (/["'\\]|\/\*|\*\//.test(css)) return null;
  const same = blocks(css)?.filter((b) => b.selector.split(',').some((s) => tidy(s) === selector));
  if (same?.length !== 1) return null;
  const [rule] = same;
  // In a list the change would reach other elements; in @media, only some screens.
  if (rule.depth || tidy(rule.selector) !== selector) return null;
  if (!tidy(text.slice(rule.start, rule.open)).endsWith(selector)) return null; // a comment inside the selector
  const body = css.slice(rule.open + 1, rule.close);
  if (body.includes('{')) return null; // nested rules
  let at = rule.open + 1, value = null;
  for (const part of body.split(';')) {
    const m = /^(\s*([-\w]+)\s*:\s*)(\S[\s\S]*?)\s*$/.exec(part);
    if (part.trim() && !m) return null;
    const name = m?.[2].toLowerCase();
    if (name === 'all' || (m && STYLES[property].also.test(name))) return null;
    if (name === property) {
      if (value) return null;
      value = { start: at + m[1].length, end: at + m[1].length + m[3].length };
    }
    at += part.length + 1;
  }
  return value;
}

function styleEdit(root, files, tweak, valid) {
  const { property, from, to, ruleSource } = tweak;
  if (!Object.hasOwn(STYLES, property) || typeof from !== 'string' || typeof to !== 'string') return null;
  const { read } = STYLES[property], was = read(from), wanted = read(to);
  if (was == null || wanted == null || was === wanted) return null;
  // Plain compounds joined by a space or >, with a class or id: no states, lists, attributes or bare tags.
  const selector = tidy(String(ruleSource.selector ?? ''));
  if (!/^[a-z.#][\w.#-]*( (> )?[a-z.#][\w.#-]*)*$/i.test(selector) || !/[.#]/.test(selector)) return null;
  const rel = sheetFor(files, ruleSource.href);
  if (!rel || !isOwnFile(root, rel)) return null;
  const abs = join(root, rel), text = loadText(abs);
  const place = text == null ? null : findValue(text, selector, property);
  if (!place) return null;
  const now = read(text.slice(place.start, place.end));
  if (now !== was && now !== wanted) return null;
  if (valid() !== true) return null;
  const at = `${posix(rel)}:${text.slice(0, place.start).split('\n').length}`;
  if (now === wanted) return already(`${property}: ${to}`, `${at} (${selector})`);
  try { replaceFile(root, abs, text, text.slice(0, place.start) + to + text.slice(place.end)); } catch (e) {
    if (e.code === 'CHANGED') return null;
    throw e;
  }
  return { message: `Changed ${property} from ${from} to ${to} in ${at} (${selector}).`, verification: 'Exact value replaced in the one rule that sets it.' };
}
