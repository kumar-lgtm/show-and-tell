// A person picked a preview of a few numeric custom properties. This writes the
// picked values into the source when there is provably one place to write them:
// the plain `:root {}` that opens one .css file, or the one <style> in the head
// of one static .html file.
//
// Null is the answer to every doubt, and always means nothing was written. The
// caller has already checked the opt-in, the limits and the computed values,
// and checks the page afterwards.
import { realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { editTarget, loadText, replaceFile, sourceFiles } from './apply.js';

import { readChanges } from './variation.js';

/**
 * @param {string} root  the project's source directory, as a real path
 * @param {{property: string, from: string, to: string}[]} changes  1 to 12
 * @param {(rel: string, source: string) => boolean} valid  check both captures against this candidate immediately before writing
 * @returns {{message: string, verification: string} | null}
 */
export function applyParameters(root, changes, valid) {
  try {
    const picks = readChanges(changes);
    if (!picks || typeof valid !== 'function' || realpathSync(root) !== root || !statSync(root).isDirectory()) return null;
    const rel = onlyFile(root, picks);
    if (!rel) return null;
    const abs = join(root, rel), before = loadText(abs), block = rootBlock(rel, before);
    if (!block || !picks.every((p) => block.get(p.property)?.value === p.from)) return null;
    const edits = picks.map((p) => ({ ...p, start: block.get(p.property).start })).sort((a, b) => b.start - a.start);
    let text = before;
    for (const e of edits) text = text.slice(0, e.start) + e.to + text.slice(e.start + e.from.length);
    if (valid(rel, before) !== true || realpathSync(abs) !== abs) return null; // asked last; and never through a link
    replaceFile(root, abs, before, text); // reads the file again and refuses if it moved on
    const line = before.slice(0, edits.at(-1).start).split('\n').length;
    return {
      message: `Changed ${picks.map((p) => `${p.property} from ${p.from} to ${p.to}`).join(', ')} in ${rel.replaceAll('\\', '/')}:${line}.`,
      verification: 'Exact values replaced in the one :root block that sets them.',
    };
  } catch { return null; } // a rename is the last step of a write, so a throw means nothing was written
}

// ---- which file ------------------------------------------------------------

/** CSS escapes and HTML character references can spell a name another way. */
const char = (n) => (n <= 0x10ffff ? String.fromCodePoint(n) : '?');
const unescaped = (text) => text
  .replace(/&(?:lowbar|UnderBar);/g, '_')
  .replace(/&#(?:x([\da-f]+)|(\d+));?/gi, (_, hex, dec) => char(hex ? parseInt(hex, 16) : Number(dec)))
  .replace(/\\(?:([\da-f]{1,6})\s?|([^\n]))/gi, (_, hex, c) => (hex ? char(parseInt(hex, 16)) : c));

/**
 * The one file that sets every property. Each place a name appears, in any
 * source file, has to be a var() that reads it, the toolbar's opt-in list, or
 * the single declaration. So a second one anywhere (another scope, a comment,
 * a script, an inline style) is a doubt.
 */
function onlyFile(root, picks) {
  const homes = [];
  for (const rel of sourceFiles(root, { strict: true })) {
    const text = loadText(join(root, rel));
    if (text == null) return null; // it can't be ruled out
    const plain = unescaped(text);
    for (const { property } of picks) {
      const name = new RegExp(`(?<![\\w-])${property}(?![\\w-])`, 'g');
      const found = [...text.matchAll(name)];
      if (found.length !== [...plain.matchAll(name)].length) return null;
      for (const { index } of found) {
        const left = text.slice(Math.max(0, index - 40), index), right = text.slice(index + property.length, index + property.length + 40);
        const isRead = /\bvar\(\s*$/.test(left) && /^\s*[,)]/.test(right);
        const isOptIn = right.length>0 && text.includes('__SHOW_AND_TELL__') && /\bproperty["']?\s*:\s*(["'])$/.exec(left)?.[1] === right[0];
        if (!isRead && !isOptIn) homes.push(rel);
      }
    }
  }
  return homes.length === picks.length && new Set(homes).size === 1 ? homes[0] : null;
}

// ---- where in it -----------------------------------------------------------

/** From `at`, step over whole pieces (a sticky pattern) and say where they stop. */
function skip(text, at, piece) {
  for (;;) {
    piece.lastIndex = at;
    if (!piece.test(text)) return at;
    at = piece.lastIndex;
  }
}

// Everything that may come before the <style>: nothing that could hold it as text, or leave the head.
const ATTRS = String.raw`(?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'<>=\x60]+))?)*\s*\/?>`;
const HEAD = new RegExp([
  String.raw`\s`, '<!doctype html>', String.raw`<!--(?!-?>)[\s\S]*?--!?>`, `<(?:html|head|meta|link)${ATTRS}`,
  String.raw`<title>[^<]*<\/title\s*>`, String.raw`<script${ATTRS}[^<]*(?:<(?!\/script|!--)[^<]*)*<\/script\s*>`,
].join('|'), 'iy');

/** The stylesheet in a file as {css, offset}: a whole .css, or the only <style> of a static page. */
function sheet(rel, text) {
  // `apply` has the folders no note may change (tooling, server code, dotfiles); a page beside it stands in.
  if (!editTarget(rel.replace(/\.css$/, '.html'))) return null;
  if (rel.endsWith('.css')) return { css: text, offset: 0 };
  if (!rel.endsWith('.html') || /\{\{|\{%|<%|<\?/.test(text) || text.match(/<style/gi)?.length !== 1) return null;
  const at = skip(text, 0, HEAD), offset = at + '<style>'.length;
  if (text.slice(at, offset) !== '<style>') return null; // attributes could limit where it applies
  const length = text.slice(offset).search(/<\/style\s*>/i);
  return length < 0 ? null : { css: text.slice(offset, offset + length), offset };
}

/** name → {value, start} for the plain `:root {}` a stylesheet opens with. Null unless all of it reads as declarations. */
function rootBlock(rel, text) {
  const found = text == null ? null : sheet(rel, text);
  if (!found) return null;
  // Same length, so offsets hold: comments become spaces, strings and brackets filler.
  const filler = (m) => '?'.repeat(m.length);
  const css = found.css.replace(/\/\*[\s\S]*?\*\/|"[^"\\\r\n\f]*"|'[^'\\\r\n\f]*'/g, (m) => (m[0] === '/' ? ' '.repeat(m.length) : filler(m)));
  const rule = /^[ \t\r\n\f]*:root[ \t\r\n\f]*\{([^{}]*)\}/.exec(css);
  if (!rule || /["'\\]|\/\*|\*\/|url\((?!\?)/i.test(rule[0])) return null;
  // The compact form we support never needs deeply nested CSS functions.
  let body = rule[1];
  if (body.length > 65536) return null;
  for (let depth=0; depth<16 && /[()\[\]]/.test(body); depth++) {
    const last=body;
    body = body.replace(/\([^()[\]]*\)|\[[^()[\]]*\]/g, filler);
    if (body===last) break;
  }
  if (/[()[\]]/.test(body)) return null;
  const block = new Map();
  let at = found.offset + rule[0].length - 1 - body.length;
  for (const part of body.split(';')) {
    const m = /^([ \t\r\n\f]*([\w-]+)[ \t\r\n\f]*:[ \t\r\n\f]*)([^ \t\r\n\f][\s\S]*?)[ \t\r\n\f]*$/.exec(part);
    if (m) block.set(m[2], { value: m[3], start: at + m[1].length });
    else if (/[^ \t\r\n\f]/.test(part)) return null;
    at += part.length + 1;
  }
  return block;
}
