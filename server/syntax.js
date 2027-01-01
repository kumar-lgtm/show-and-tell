// Would this copy edit be read as syntax by the file it goes into?
//
// `feedback apply` splices a reviewer's words into source. In a data file, front
// matter, an attribute or Markdown, ordinary words can be syntax: `title: Pricing:
// what teams pay` is not YAML, `1,200` is not a JSON number, and a quote ends an
// attribute so that the rest becomes attributes of its own. What counts is the
// value that results, not only the words that were added ("Follow @acme" cut to
// "@acme"). Nothing is escaped for the reviewer: what this holds is edited by hand.
import { extname } from 'node:path';

const MARKUP = new Set(['.html', '.htm', '.hbs', '.handlebars', '.mdx', '.xml', '.svg', '.ejs', '.njk', '.liquid', '.erb', '.php']);
const SCRIPT = new Set(['.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.mts', '.cts', '.vue', '.svelte', '.astro']);
const ENDS = 'could end the value it sits in';
// Direction marks too: they make a diff read as something it is not.
export const CONTROL = /[\0-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

/** The YAML or TOML block a page starts with, as [end offset, kind]; null when there is none. */
function frontMatter(content) {
  const m = /^\uFEFF?(---|\+\+\+)[ \t]*\r?\n(?:[\s\S]*?\r?\n)?\1[ \t]*(?:\r?\n|$)/.exec(content);
  return m ? [m[0].length, m[1] === '---' ? 'yaml' : 'toml'] : null;
}

/** The quote that is open at the end of `s`, '' when none is, '#' inside a comment. */
function openQuote(s, { comments = true, escapes = true } = {}) {
  let q = '';
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === '\\' && q === '"' && escapes) i++; else if (c === q) q = ''; } else if (c === '"' || c === "'") q = c;
    else if (c === '#' && comments) return '#';
  }
  return q;
}
/** Text inside `q…q`: the quote ends it, and a backslash starts an escape in a double one. */
const inQuotes = (q, text) => (text.includes(q) ? `new text has ${q}, which ${ENDS}` : q === '"' && text.includes('\\') ? `new text has \\, which starts an escape here` : '');

// ---- JSON: parsed before and after, one piece of text may differ ----

function onlyTextChanged(a, b) {
  let changed = 0;
  const same = (x, y) => {
    if (typeof x === 'string' && typeof y === 'string') { if (x !== y) changed++; return true; }
    if (!x || !y || typeof x !== 'object' || typeof y !== 'object') return Object.is(x, y);
    const kx = Object.keys(x), ky = Object.keys(y);
    return Array.isArray(x) === Array.isArray(y) && kx.length === ky.length && kx.every((k, i) => k === ky[i] && same(x[k], y[k]));
  };
  return same(a, b) && changed <= 1;
}
function jsonProblem(content, next, text) {
  if (text.includes('\\')) return 'new text has \\, which starts an escape here';
  let was;
  try { was = JSON.parse(content.replace(/^\uFEFF/, '')); } catch { return 'this file is not plain JSON, so the result can\'t be checked'; }
  try { if (onlyTextChanged(was, JSON.parse(next.replace(/^\uFEFF/, '')))) return ''; } catch { /* said below */ }
  return 'the file would not be the same JSON with only this text changed';
}

// ---- YAML: no parser here, so one line at a time and strictly ----

/** What kind of value a plain scalar is read as, in YAML 1.1 or 1.2; 'text' for words. */
function yamlType(v) {
  if (v === '' || /^(?:~|null)$/i.test(v)) return 'null';
  if (/^(?:true|false|yes|no|on|off|y|n)$/i.test(v)) return 'boolean';
  if (/^[-+]?(?:\.\d[\d_]*|\d[\d_]*(?:\.[\d_]*)?)(?:e[-+]?\d+)?$/i.test(v) || /^[-+]?0(?:x[\da-f_]+|o[0-7_]+|b[01_]+)$/i.test(v) || /^(?:[-+]?\.inf|\.nan)$/i.test(v)) return 'number';
  if (/^[-+]?\d[\d_]*(?::[0-5]?\d)+(?:\.\d*)?$/.test(v)) return 'time'; // a number in YAML 1.1, text in 1.2
  return /^\d{4}-\d\d?-\d\d?(?:(?:[Tt]|[ \t]+)\d\d?:\d\d:\d\d(?:\.\d*)?[ \t]*(?:Z|[-+]\d\d?(?::?\d\d)?)?)?$/.test(v) ? 'date' : 'text';
}
/**
 * What the lines above make of the line that starts at `from`: 'block' is text under
 * `key: |`, 'goes on' continues a value (a quote or a list may be open), '' is a new one.
 */
function yamlPlace(content, from, line) {
  let indent = /^ */.exec(line)[0].length, place = '', first = true;
  for (let end = from - 1; end > 0 && indent > 0;) {
    const begin = content.lastIndexOf('\n', end - 1) + 1, above = content.slice(begin, end).replace(/\r$/, '');
    const [dashes] = /^ *(?:- +)*/.exec(above), depth = /^ */.exec(above)[0].length;
    if (above.trim() && depth < indent) {
      if (/(?:^|[\s:-])[|>](?:[+-]?\d?|\d[+-])[ \t]*(?:#.*)?$/.test(above)) return 'block';
      // Its own key starts in the same column: a neighbour in the same `- ` item.
      if (first && dashes.length !== indent && !/^\s*#/.test(above) && !/(?::|^ *(?:- +)*-)(?:\s+[&!]\S+)*\s*(?:#.*)?$/.test(above)) place = 'goes on';
      first = false; indent = depth;
    }
    end = begin - 1;
  }
  return place;
}
function yamlProblem(content, start, end, text) {
  const from = content.lastIndexOf('\n', start - 1) + 1, stop = content.indexOf('\n', end);
  const lead = content.slice(from, start), tail = content.slice(end, stop < 0 ? undefined : stop).replace(/\r$/, '');
  if (/\n/.test(content.slice(start, end))) return 'the old text runs over several lines';
  const place = yamlPlace(content, from, lead + content.slice(start, end));
  if (place === 'block') return '';
  // `- key: `, then the value up to the old text. A `: ` after it means the old text is in a key.
  const [, item, key, value] = /^\s*((?:- +)*)((?:"[^"]*"|'[^']*'|[^\s"'#[{][^:#]*?)\s*:(?:\s+|$))?(.*)$/s.exec(lead);
  // Neither: it goes on from a line above, where a quote or a list may be open.
  if ((place || (!item && !key)) && /["'\\,[\]{}:#]/.test(text)) return 'the value starts on a line above, and the new text has characters YAML can read as syntax';
  const begins = /^(?:[-?:](?:\s|$)|[,[\]{}#&*!|>'"%@`])|^(?:---|\.\.\.)/;
  if (place) {
    // One entry of a list, or a line of a longer value.
    const [entry, old] = [text, content.slice(start, end)].map((t) => (value + t + tail.replace(/[,\]}].*$/, '')).trim());
    return begins.test(entry) || yamlType(entry) !== yamlType(old) ? 'the value starts on a line above, and YAML could read the new text as something else' : '';
  }
  const quote = /^["']/.exec(value)?.[0];
  if (quote) return openQuote(value, { comments: false }) === quote ? inQuotes(quote, text) : 'it is outside the quotes of this value';
  if (/^[[{]/.test(value)) {
    // One entry of a list or map on one line. A quote opens only where an entry starts.
    const entry = /(?:^|[,[{])\s*((?:"(?:[^"\\]|\\.)*"|'[^']*'|[^"'\s,[\]{}][^,[\]{}]*?)\s*:\s+)?((?:"(?:[^"\\]|\\.)*|'[^']*|[^"',[\]{}][^,[\]{}]*)?)$/.exec(value)?.[2];
    if (entry === undefined) return 'the old text is in a part of a YAML list that can\'t be followed';
    if (/^["']/.test(entry)) return inQuotes(entry[0], text);
    if (/["'\\,[\]{}:#&*!|>%@`]/.test(text)) return 'the new text has characters that mean something in a YAML list';
    const [now, old] = [text, content.slice(start, end)].map((t) => (entry + t + tail.replace(/[,\]}].*$/, '')).trim());
    return begins.test(now) || yamlType(now) !== yamlType(old) ? 'YAML could read that list entry as something other than text' : '';
  }
  if (/^[&*!|>%@`]/.test(value)) return 'this value has a YAML tag, anchor or marker';
  const rest = tail.replace(/(^|\s)#.*$/, ''), plain = (value + text + rest).trim(), was = (value + content.slice(start, end) + rest).trim();
  if (/:(?:\s|$)|(?:^|\s)#/.test(plain)) return 'the value would have a : or # that YAML reads as syntax';
  if (begins.test(plain)) return 'the value would start with something YAML reads as syntax';
  if (yamlType(plain) !== yamlType(was)) return `YAML would read the value as ${plain ? `a ${yamlType(plain)}` : 'empty'}, not as ${yamlType(was) === 'text' ? 'text' : `a ${yamlType(was)}`}`;
  return '';
}

// ---- the other data formats ----

function dataProblem(kind, content, start, end, text) {
  const from = content.lastIndexOf('\n', start - 1) + 1, lead = content.slice(from, start);
  if (kind === 'properties') return /\\/.test(text) ? 'new text has \\, which starts an escape here' : '';
  if (kind === 'csv') {
    if (openQuote(content.slice(0, start).replace(/'/g, ' '), { comments: false, escapes: false })) return text.includes('"') ? inQuotes('"', text) : '';
    return /[",;\t]/.test(text) ? 'new text has a quote or separator, which would start another field' : '';
  }
  if (/"""|'''/.test(content)) return /["'\\]/.test(text) ? `new text has a quote or \\, which ${ENDS}` : '';
  const quote = openQuote(kind === 'toml' ? lead : lead.replace(/'/g, ' '), { comments: kind === 'toml' });
  if (!quote || quote === '#' || content.slice(start, end).includes('\n')) return 'the old text is not inside a quoted value';
  return inQuotes(quote, text);
}

// ---- HTML and templates ----

/** Inside a tag (`<img alt="…`)? Then the quote that is open there ('' for none) and its attribute; null outside one. */
function inTag(content, start) {
  for (let at = start, tries = 0; tries < 8; tries++) {
    at = at > 0 ? content.lastIndexOf('<', at - 1) : -1;
    if (at < 0) return null;
    if (!/[a-z/]/i.test(content[at + 1] || '')) continue;
    let q = '', from = 0, closed = false;
    for (let i = at + 1; i < start && !closed; i++) { const c = content[i]; if (q) { if (c === q) q = ''; } else if (c === '"' || c === "'") { q = c; from = i; } else if (c === '>') closed = true; }
    if (!closed) return { quote: q, name: q ? (/([\w:@.-]+)\s*=\s*$/.exec(content.slice(at, from))?.[1] || '').toLowerCase() : '' };
  }
  return null;
}
/** Inside `<script>` or `<style>`, where a quote or a backslash is never just text? */
const inCode = (content, start) => /<(script|style)\b(?:(?!<\/\1)[\s\S])*$/i.test(content.slice(0, start));

/** Inside `<?php … ?>`, `<% … %>`, `{{ … }}` or `{% … %}`, which the server or a build runs? */
const inTemplateTag = (content, start, end) => /<\?|\?>|<%|%>|\{\{|\}\}|\{%|%\}/.test(content.slice(start, end))
  || [['<?', '?>'], ['<%', '%>'], ['{{', '}}'], ['{%', '%}']].some(([open, close]) => start > 0 && content.lastIndexOf(open, start - 1) > content.lastIndexOf(close, start - 1));

/**
 * Is the old text certainly copy? Only then may a note change it unasked; the rest is
 * held as code. Never the other way round: text that merely did not look like code
 * once let `function init()` between two blocks of a script be written over.
 * Scripts and HTML: a piece the scanner lists as copy. Templates, which it does not
 * read: words between two tags, outside scripts, tags and template code.
 */
export function certainlyCopy(rel, content, start, end, unit) {
  const ext = extname(rel).toLowerCase();
  // A price on the page has no words in it and is copy all the same. What `${…}`
  // holds is code, and so is a tag inside a string.
  const listed = !!unit && (unit.copy !== 'no' || (/^(?:html|jsx)-text$/.test(unit.kind) && unit.why === 'no words'))
    && !(unit.parts || []).some((p) => p.expr != null && p.start < end && p.end > start)
    && !(/^(?:string|template)$/.test(unit.kind) && inTag(content.slice(unit.start, start), start - unit.start));
  if (SCRIPT.has(ext)) return listed;
  if (!MARKUP.has(ext)) return true; // data, Markdown and text files: syntaxProblem
  if (inTemplateTag(content, start, end)) return false;
  if (ext === '.html' || ext === '.htm') return listed;
  if (/[<>{}]/.test(content.slice(start, end)) || inCode(content, start) || inTag(content, start)) return false;
  const before = content.slice(Math.max(0, start - 2000), start), after = content.slice(end, end + 2000);
  // MDX is a script between its tags as well: only the words of one element.
  if (ext === '.mdx') return /<[A-Za-z][\w.:-]*(?:\s[^<>{}]*)?>[^<>{}]*$/.test(before) && /^[^<>{}]*<\//.test(after);
  return /[>}][^<>{}]*$/.test(before) && /^[^<>{}]*[<{]/.test(after);
}

const WORDS_OF = new Set(['alt', 'title', 'aria-label', 'aria-description', 'placeholder', 'summary', 'label']);
/** Markdown passes raw HTML, scripts, links and template tags on to the page. */
function markdownProblem(source, start, end, text) {
  // A `<script>` in a code span or block is words, and nothing after it is inside it.
  const content = source.replace(/(`{3,}|~{3,})[^\n]*\n[\s\S]*?\n[ \t]*\1|(`+)(?!`)[^\n]*?[^`\n]\2(?!`)/g, (m, _a, _b, at) => (at < end && at + m.length > start ? m : ' '.repeat(m.length)));
  const old = content.slice(start, end), line = content.slice(content.lastIndexOf('\n', start - 1) + 1, start);
  if (/<|\]\(|\]:|\{\{|\{%/.test(text) || (!line.trim() && /^\s*>/.test(text))) return 'new text has markup, a link or a template tag, which Markdown passes to the page';
  if (/^\uFEFF?---[^\s-]/.test(content) && content.indexOf('\n---', 3) > start) return 'the old text is in front matter that is a script';
  if (inCode(content, start) || inTemplateTag(content, start, end)) return 'the old text is in a script, a style or template code';
  const tag = inTag(content, start);
  if (tag && (!tag.quote || !WORDS_OF.has(tag.name) || /["'<>]/.test(old))) return 'the old text is part of an HTML tag';
  if (/<|\]\(|\]:/.test(old) || /\](?:\(\s*[^)\s]*|:\s*\S*)?$/.test(line)) return 'the old text is part of a link or a tag';
  return tagProblem(content, start, text);
}

function tagProblem(content, start, text) {
  const tag = inTag(content, start);
  if (!tag) return '';
  if (tag.quote) return text.includes(tag.quote) ? inQuotes(tag.quote, text) : '';
  return /[\s"'=`/]/.test(text) ? 'the attribute has no quotes around it, and the new text would end it' : '';
}
function markupProblem(content, start, end, text, unit) {
  if (unit?.kind === 'html-text') return '';
  const code = /["'`\\]|\$\{/.exec(text)?.[0], ends = code && `new text has ${code}, which could end the attribute or string it sits in`;
  if (inCode(content, start) || (unit && unit.kind !== 'html-attr')) return ends || '';
  if (unit) return unit.quote ? (text.includes(unit.quote) ? inQuotes(unit.quote, text) : '') : tagProblem(content, start, text);
  // Not listed by the scanner: a template, or a tag it could not follow. `{{…}}` in
  // the same attribute can hold quotes of its own, so there no quote is safe.
  if (inTag(content, start)) return tagProblem(content, start, text) || ends || '';
  const around = /[>}][^<>{}]*$/.test(content.slice(Math.max(0, start - 2000), start)) && /^[^<>{}]*[<{]/.test(content.slice(end, end + 2000));
  return around ? '' : ends || '';
}

/**
 * Why `text`, in place of `content.slice(start, end)`, can't be written without a
 * person; '' when it stays words there. `unit` is the scanned piece of copy around
 * it (copy-map.js), where there is one. Script files have their own rules (apply.js).
 */
export function syntaxProblem(rel, content, start, end, text, unit) {
  const ext = extname(rel).toLowerCase();
  if (CONTROL.test(text)) return 'new text has a control character';
  if (/\b(?:javascript|vbscript)\s*:|\bdata:[\w.+-]+\/[\w.+-]+\s*[;,]/i.test(text)) return 'new text has an address that runs code';
  if (SCRIPT.has(ext)) return !/-text$/.test(unit?.kind || '') && text.includes('\\') ? 'new text has \\, which starts an escape here' : '';
  const front = frontMatter(content);
  const kind = front && start < front[0] ? front[1]
    : { '.json': 'json', '.yaml': 'yaml', '.yml': 'yaml', '.toml': 'toml', '.csv': 'csv', '.po': 'po', '.pot': 'po', '.strings': 'strings', '.properties': 'properties' }[ext];
  if (kind) {
    if (text.includes('<')) return 'new text has <, which a page can read as markup';
    if (/[<>]/.test(content.slice(start, end)) || inTag(content, start)) return 'the old text is part of an HTML tag in this value';
    if (kind === 'json') return jsonProblem(content, content.slice(0, start) + text + content.slice(end), text);
    return kind === 'yaml' ? yamlProblem(content, start, end, text) : dataProblem(kind, content, start, end, text);
  }
  if (ext === '.md' || ext === '.markdown') return markdownProblem(content, start, end, text);
  if (ext === '.mdx' && /\]\(|\]:/.test(text)) return 'new text has a link, which the page follows';
  return MARKUP.has(ext) ? markupProblem(content, start, end, text, unit) : '';
}
