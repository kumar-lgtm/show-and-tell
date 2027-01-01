/**
 * What a note is about: an element, some words, or a box on the page.
 *
 * The selector, its look-alike count and the box's share of a picture come from
 * the modules the rest of Show and tell already uses (selector.js, box.js), so
 * Check, `--shot` and the agent read a native note as they read any other.
 */
import { selectorOf, nthOf, pageRect } from '../selector.js';
import { boxFor, mediaUnder } from '../box.js';
import { CHROME, isElement } from './hooks.js';
import { PRIVATE, isPrivate } from '../private.js';

const squash = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);
const tagOf = (el) => String(el.localName || el.tagName || '').toLowerCase();
const shown = (el) => el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false ||
  el.ownerDocument?.defaultView?.getComputedStyle(el).display === 'contents';
const SILENT = /^(script|style|noscript|template)$/;

/**
 * Its words, first `limit` characters. Never what somebody typed, or a region marked private.
 * As textContent has them, because that is what pickTarget compares with; `gap`
 * puts a space between neighbours for a person ("Team For everyone else").
 */
export function wordsOf(el, limit = 60, gap = '', visibleOnly = false) {
  if (/^(input|textarea|select)$/.test(tagOf(el))) return cut(squash(el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name')), limit);
  if (isPrivate(el)) return '';
  let text = '', budget = 300;
  const read = (n) => {
    for (const c of n.childNodes || []) {
      if (text.length > limit * 3 || (visibleOnly && --budget < 0)) return;
      // Layer names and context describe the current slide. Keep the raw words
      // for matching selectors against the source (describe).
      if (visibleOnly && c.nodeType === 1 && (c.matches?.(CHROME) || !shown(c))) continue;
      if (c.nodeType === 3) text += c.data;
      else if (c.nodeType === 1 && !SILENT.test(tagOf(c)) && !/^(input|textarea|select)$/.test(tagOf(c)) && !c.matches?.(PRIVATE)) { text += gap; read(c); text += gap; }
    }
  };
  read(el);
  return cut(squash(text) || squash(el.getAttribute?.('aria-label') || el.getAttribute?.('alt') || el.getAttribute?.('title')), limit);
}

/** `button "Start free trial"`: the form server/target.js noteHints reads the words back out of. */
export function describe(el) {
  const words = wordsOf(el);
  return tagOf(el) + (words ? ` "${words}"` : '');
}

const KIND = { a: 'Link', button: 'Button', img: 'Image', picture: 'Image', svg: 'Graphic', video: 'Video', canvas: 'Canvas', p: 'Text', span: 'Text', input: 'Field', textarea: 'Field', select: 'Field', form: 'Form', nav: 'Navigation', header: 'Header', footer: 'Footer', main: 'Main content', section: 'Section', article: 'Article', aside: 'Aside', ul: 'List', ol: 'List', li: 'List item', table: 'Table', tr: 'Row', td: 'Cell', th: 'Cell', label: 'Label', dialog: 'Dialog', body: 'Whole page', div: 'Block', iframe: 'Embedded page' };
/** The same element for a person: “Button “Start free trial””. */
export function pageName(el) {
  if(!el?.matches?.('#leftPage,#rightPage,.page.left,.page.right'))return '';
  const n=el.style?.backgroundImage?.match(/(?:^|\/)pg-(\d{1,6})\./i)?.[1];
  if(!n||el.closest('[data-private],[data-show-and-tell-private]'))return '';
  return 'Page '+Number(n)+' · '+(el.matches('#leftPage,.left')?'Left':'Right')+' page';
}
export function labelOf(el) {
  const page=pageName(el);
  if(page)return page;
  const tag = tagOf(el), kind = /^h[1-6]$/.test(tag) ? 'Heading' : KIND[tag] || tag;
  const words = tag === 'body' ? '' : wordsOf(el, 36, ' ', true);
  if (!words && tag === 'div' && el.ownerDocument?.defaultView?.getComputedStyle(el).backgroundImage?.startsWith('url('))
    return 'Image · ' + hintOf(el);
  if (!words && tag === 'canvas' && el.id && el.ownerDocument?.defaultView?.getComputedStyle(el).pointerEvents === 'none' &&
      el.parentElement?.querySelectorAll(':scope > canvas').length > 1)
    return 'Canvas · ' + hintOf(el);
  return kind + (words ? ` “${words}”` : '');
}

/**
 * What tells it from another of its kind in a list: `#words`, `.caption`, or its
 * size. Not a name a build tool made up, which says nothing to a person.
 */
export function hintOf(el, r = pageRect(el)) {
  const readable = (s) => /^[a-z]+([-_][a-z0-9]+)*$/i.test(s) && s.length <= 28, id = el.id || '';
  if (readable(id)) return '#' + id;
  const name = squash(el.getAttribute('class')).split(' ').find((c) => readable(c) && c.length > 2 && !c.startsWith('sk-'));
  return name ? '.' + name : `${Math.round(r.width)} × ${Math.round(r.height)}`;
}

/** One step out: the parent, or the component or frame it is inside. */
export function outside(el) {
  if (el.parentElement) return el.parentElement;
  const root = el.getRootNode?.();
  if (root?.host) return root.host;
  if (typeof document !== 'undefined' && root === document) return null; // even when this page is itself in a frame
  try { return root?.defaultView?.frameElement || null; } catch { return null; }
}

const plainWrapper = (el) => /^(div|span)$/.test(tagOf(el)) && !el.id && !el.getAttribute('role') && !el.getAttribute('data-testid');
const sameBox = (a, b) => ['left', 'top', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 1);
/**
 * Everything a press could have meant, from the smallest element out to the
 * page. A bare wrapper drawn exactly over the step before it is left out:
 * choosing it would look like nothing had happened.
 */
export function ladder(el, rectOf = pageRect) {
  const steps = [];
  for (let n = el, last = null; isElement(n); n = outside(n)) {
    const tag = tagOf(n);
    // A frame's own <html> and <body> are the frame; the page's <body> is the last step.
    if (tag === 'html' || (tag === 'body' && outside(n) && tagOf(outside(n)) === 'html' && outside(outside(n)))) continue;
    const r = rectOf(n);
    if (n !== el && last && plainWrapper(n) && sameBox(r, last)) continue;
    steps.push(n); last = r;
  }
  return steps;
}
/** Where on the ladder a press starts. Inside a small icon the icon is meant, not one of its strokes. */
export function startOn(steps, rectOf = pageRect) {
  const i = steps.findIndex((n) => tagOf(n) === 'svg');
  // Small decorative wrappers inside a control usually mean the control.
  // Preserve the original rung so its text or icon can still be picked.
  if (i < 1) {
    const [inner, parent] = steps;
    if (['span','i','strong','b','em'].includes(tagOf(inner)) &&
        parent?.matches?.('button,a[href],[role=button],[role=tab],[role=option]') &&
        parent.childElementCount === 1 && !inner.matches('[data-anchor],[id],[role],[contenteditable]') &&
        parent.textContent.trim() === inner.textContent.trim()) return 1;
    return 0;
  }
  const r = rectOf(steps[i]);
  return Math.max(r.width, r.height) <= 96 ? i : 0;
}

/** Held to the window as the page scrolls? */
export function isPinned(el) {
  for (let n = el; isElement(n); n = outside(n)) if ((n.ownerDocument.defaultView || window).getComputedStyle(n).position === 'fixed') return true;
  return false;
}

function around(el) {
  const own = wordsOf(el, 200, ' ', true), before = el.previousElementSibling, after = el.nextElementSibling;
  const side = (name, n) => { const w = n && !n.matches(CHROME) && shown(n) ? wordsOf(n, 60, ' ', true) : ''; return w ? `[${name}: "${w}"]` : ''; };
  return [side('before', before), own, side('after', after)].filter(Boolean).join(' ');
}
/** The name our film and game layers give a picture ("0:03.20, frame 96"), if they have one. */
const givenName = (el) => window.__SAT_NAME__?.(el) || '';
export const nameOf = (el) => givenName(el) || labelOf(el);

/**
 * A pending note on one element. `at` is the place in the window it was left.
 * `boundingBox` is window-relative across and page-relative down, as
 * pickTarget (server/target.js) compares it.
 */
export function elementTarget(el, at) {
  const r = pageRect(el), path = selectorOf(el) || tagOf(el), pinned = isPinned(el), classes = squash(el.getAttribute('class'));
  return {
    targetElement: el, label: nameOf(el),
    element: givenName(el) || describe(el), elementPath: path,
    x: Math.round((at.x / innerWidth) * 10000) / 100, y: Math.round(pinned ? at.y : at.y + scrollY),
    boundingBox: { x: Math.round(r.left), y: Math.round(r.top + scrollY), width: Math.round(r.width), height: Math.round(r.height) },
    nearbyText: around(el), ...(classes ? { cssClasses: classes.slice(0, 500) } : {}), ...(pinned ? { isFixed: true } : {}), ...nthOf(el, path),
  };
}

const MAX_WORDS = 2000;
/** A pending note on selected words. `rects` is where they are, for drawing. */
export function textTarget(range, words, toWindow = (r) => r) {
  let el = range.commonAncestorContainer;
  if (el.nodeType !== 1) el = el.parentElement || el.getRootNode().host;
  const rects = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 1).slice(0, 80).map(toWindow)
    .map((r) => ({ left: r.left, top: r.top, width: r.width, height: r.height, right: r.left + r.width, bottom: r.top + r.height }));
  if (!el || !rects.length || !squash(words)) return null;
  const end = rects.at(-1), selectedText = squash(words).slice(0, MAX_WORDS);
  return { ...elementTarget(el, { x: end.right, y: end.top }), label: `“${cut(selectedText, 40)}”`, selectedText, rects };
}

const area = (r) => Math.max(0, r.right - r.left) * Math.max(0, r.bottom - r.top);
const overlap = (a, b) => area({ left: Math.max(a.left, b.left), right: Math.min(a.right, b.right), top: Math.max(a.top, b.top), bottom: Math.min(a.bottom, b.bottom) });
/** The outermost elements a box was drawn round: three quarters of each inside it. */
export function elementsIn(drawn, all = document.body.querySelectorAll('*'), limit = 6000) {
  const found = [];
  let seen = 0;
  for (const el of all) {
    if (++seen > limit) break;
    if (SILENT.test(tagOf(el)) || found.some((f) => f.contains(el))) continue;
    const r = el.getBoundingClientRect(), size = area(r);
    if (size < 16 || overlap(r, drawn) < size * 0.75) continue;
    if (el.closest(CHROME) || el.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) === false) continue;
    found.push(el);
  }
  return found;
}
/** The smallest element a box was drawn inside: a corner of a card is about that card. */
function holding(drawn) {
  const held = (r) => r.left <= drawn.left + 2 && r.right >= drawn.right - 2 && r.top <= drawn.top + 2 && r.bottom >= drawn.bottom - 2;
  return document.elementsFromPoint((drawn.left + drawn.right) / 2, (drawn.top + drawn.bottom) / 2)
    .find((n) => !n.closest(CHROME) && !/^(html|body)$/.test(tagOf(n)) && held(n.getBoundingClientRect())) || null;
}
/** The nearest element that has all of these inside it. */
export function common(elements) {
  let n = elements[0];
  while (n && !elements.every((e) => n.contains(e))) n = n.parentElement;
  return n;
}

/** A pending note on a box drawn on the page. */
export function boxTarget(drawn) {
  const at = { x: Math.min(drawn.right, innerWidth - 12), y: drawn.top }, inside = elementsIn(drawn);
  const one = inside.length === 1 ? inside[0] : inside.length ? null : mediaUnder(drawn) || holding(drawn);
  const place = { x: Math.round((at.x / innerWidth) * 10000) / 100, y: Math.round(at.y + scrollY) };
  const whole = { x: Math.round(drawn.left), y: Math.round(drawn.top + scrollY), width: Math.round(drawn.right - drawn.left), height: Math.round(drawn.bottom - drawn.top) };
  if (one) {
    const part = inside.length ? '' : 'Part of ';
    const t = elementTarget(one, at);
    return { ...t, ...boxFor(drawn, [one]), label: part ? part + t.label.replace(/^./, (c) => c.toLowerCase()) : t.label, drawn: whole };
  }
  if (inside.length > 1) {
    const parent = common(inside), names = inside.slice(0, 6).map(describe).join(', ');
    // Its box as a share of what holds them all, so Check and --shot outline this part and not the whole of it.
    return {
      elementPath: selectorOf(parent) || tagOf(parent), ...boxFor(drawn, [parent]), ...place,
      element: `${inside.length} elements: ${names}${inside.length > 6 ? ', …' : ''}`.slice(0, 256), label: `${inside.length} elements`,
      isMultiSelect: true, boundingBox: whole, drawn: whole,
    };
  }
  return { ...boxFor(drawn, []), ...place, element: 'Area of the page', label: 'Area of the page', elementPath: `region ${whole.width}×${whole.height}`, boundingBox: whole, drawn: whole };
}

/** Is this press on a letter, so that a drag from it selects words? */
export function onLetter(e) {
  const doc = e.view?.document || document, x = e.clientX, y = e.clientY;
  const hit = e.composedPath().find(isElement);
  // A link or a control is dragged, not read.
  if (!hit || hit.closest('a,button,input,textarea,select,img,video,canvas,svg,[draggable=true]')) return false;
  const pos = doc.caretPositionFromPoint?.(x, y), old = pos ? null : doc.caretRangeFromPoint?.(x, y);
  const node = pos?.offsetNode || old?.startContainer, offset = pos?.offset ?? old?.startOffset ?? 0;
  if (node?.nodeType !== 3 || !node.data.trim() || (doc.defaultView || window).getComputedStyle(node.parentElement).userSelect === 'none') return false;
  const range = doc.createRange();
  range.setStart(node, Math.max(0, offset - 1)); range.setEnd(node, Math.min(node.length, offset + 1));
  return [...range.getClientRects()].some((r) => x >= r.left - 2 && x <= r.right + 2 && y >= r.top - 2 && y <= r.bottom + 2);
}

/** What is stored: the target without the parts that only mean something in this tab. */
export function storable({ targetElement, label, rects, drawn, ...fields }) { return fields; }
