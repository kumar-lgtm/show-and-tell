/**
 * Which element a text draft belongs to, when the page has built its elements
 * again (a re-render, a reorder, a reload, a virtual list).
 *
 * The words alone can't say: every card has a "Learn more". Neither can the
 * order: a reviewer's "Explore Beta" landed on the Alpha card as soon as the
 * list was sorted. So a draft keeps what set its element apart when the edit
 * started, and goes back only to an element that agrees with all of it and is
 * the only one that does. Anything else is an answer of "don't know", and the
 * reviewer is asked (edit-mode.js, `placement`).
 *
 * Everything here reads the page and writes nothing. `source(node)` gives an
 * element's own words, without the draft shown over them.
 */
import { selectorOf, nthOf } from "./selector.js";

const HEADINGS = "h1,h2,h3,h4,h5,h6,legend,caption";
const ITEM = "article,li,tr,[role=listitem],[role=row],[role=article],[role=option]";
// Attributes that name the thing an element shows, not how it looks or its state.
const KEY = /^data-(?:.+-)?(?:id|key|item|slug|uid|uuid|sku|testid|test|cy)$/;
// useId, Radix, Headless UI, MUI and hashed ids change on every mount.
const GENERATED = /[:«»]|^_r_|^(?:radix|headlessui|react-aria|mui|ember)\b|[0-9a-f]{8,}|\d{6,}/i;
const WEAK = ["href", "aria-label", "title", "name"];
// Comparison only. Do not put a link, control value or label in shared storage.
function fingerprint(value) {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}
const LEVELS = 3;

export const words = (s) => String(s || "").replace(/\s+/g, " ").trim();
const firstClass = (el) => (el.getAttribute("class") || "").trim().split(/\s+/)[0];
const alike = (a, b) => !!a && !!b && a.tagName === b.tagName && firstClass(a) === firstClass(b);
const repeated = (el) => alike(el, el.previousElementSibling) || alike(el, el.nextElementSibling);
const up = (el, n) => { while (el && n-- > 0) el = el.parentElement; return el; };
const apart = (a, b) => !a.contains(b) && !b.contains(a);
const top = (el) => !el || el === document.body || el === document.documentElement || el.tagName === "MAIN";

/** What one item of a list is called: its label, its heading, else its first words. */
function nameOf(item, inner, source) {
  const label = words(item.getAttribute("aria-label"));
  if (label) return label;
  // The first card's heading is not the name of the section that holds the cards.
  const list = inner.parentElement;
  const ours = (n) => apart(n, inner) && (list === item || !list.contains(n) || n.parentElement === list || !repeated(inner));
  for (const h of item.querySelectorAll(HEADINGS)) if (ours(h) && source(h)) return source(h).slice(0, 120);
  // Prefer words to numbers: a price or a clock changes while its row does not.
  let first = "";
  const walker = document.createTreeWalker(item, 4);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const el = t.parentElement;
    if (!words(t.nodeValue) || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName) || !ours(el)) continue;
    const said = source(el.closest("[data-sk-edit]") || el).slice(0, 120);
    if (said && !/\d/.test(said)) return said;
    first ||= said;
  }
  return first;
}

/** The heading an element sits under. Look-alike siblings are other items: theirs don't count. */
function headingOver(el, source) {
  for (let a = el; a && a !== document.body; a = a.parentElement) {
    for (let s = a.previousElementSibling; s; s = s.previousElementSibling) {
      if (s.matches(HEADINGS)) return source(s).slice(0, 120);
      if (alike(s, a)) continue;
      const inside = s.querySelectorAll(HEADINGS);
      if (inside.length) return source(inside[inside.length - 1]).slice(0, 120);
    }
  }
  return "";
}

/** A list index in an attribute says where an element is, not which one it is. */
function positional(el, value) {
  if (!/^\d+$/.test(value) || !el.parentElement) return false;
  const kids = el.parentElement.children, n = Number(value);
  return kids[n] === el || kids[n - 1] === el;
}

/**
 * What sets `el` apart. `like` is evidence read earlier: the same levels are
 * read again, so the two can be compared.
 */
export function evidenceOf(el, source, like) {
  const items = [];
  let inner = el;
  if (like) for (const { depth } of like.items) {
    const item = up(el, depth);
    items.push({ depth, name: item && item !== document.documentElement ? nameOf(item, inner, source) : "" });
    inner = item || inner;
  } else {
    for (let a = el.parentElement, depth = 1; !top(a) && items.length < 4; a = a.parentElement, depth++) {
      if (!a.matches(ITEM) && !repeated(a)) continue;
      const name = nameOf(a, inner, source);
      if (name) { items.push({ depth, name }); inner = a; }
    }
  }
  const levels = like ? like.levels : Math.max(LEVELS, items.length ? items[items.length - 1].depth : 0);
  const keys = [], loose = like ? like.loose : [];
  for (let a = el, d = 0; !top(a) && d <= levels; a = a.parentElement, d++) {
    for (const { name, value } of a.attributes) {
      if (!KEY.test(name) || !value) continue;
      const key = `${d}:${name}`;
      // Decided when the edit started, and kept: a sorted list moves the numbers about.
      if (!like && positional(a, value)) loose.push(key);
      if (!loose.includes(key)) keys.push(`${key}=${value.slice(0, 120)}`);
    }
  }
  let named = el.closest("[id]");
  while (named && GENERATED.test(named.id)) named = named.parentElement?.closest("[id]");
  const weak = {};
  for (const name of WEAK) { const value = el.getAttribute(name); if (value) weak[name] = fingerprint(value); }
  return {
    tag: el.tagName, anchor: el.closest("[data-anchor]")?.getAttribute("data-anchor") || "", id: named?.id || "",
    keys: keys.sort(), loose, items, levels, weak,
    // Read only when all else agrees: it can mean looking past every row above.
    get heading() { return headingOver(items.length ? up(el, items[items.length - 1].depth) || el : el, source); },
  };
}

const block = (e) => JSON.stringify([e.tag, e.anchor, e.id, e.keys, e.items]);
const NO = 0, AGREES = 1, SAME = 2;
/** Does `el` agree with the evidence `e`, and is it the same in the smaller things (its link, its label) too? */
function agreement(el, e, source) {
  const o = evidenceOf(el, source, e);
  if (block(o) !== block(e) || o.heading !== e.heading) return NO;
  return JSON.stringify(o.weak) === JSON.stringify(e.weak) ? SAME : AGREES;
}
const inOrder = (list) => list.sort((a, b) => (a.compareDocumentPosition(b) & 4 ? -1 : 1));

/**
 * The evidence saved with a draft. `twins`: every element with the same words,
 * this one included. `alike` counts those nothing tells apart from it.
 */
export function describePlace(el, twins, source) {
  const read = evidenceOf(el, source), e = { ...read, heading: read.heading };
  const others = twins.filter((n) => n !== el).map((node) => ({ node, agrees: node.tagName === e.tag ? agreement(node, e, source) : NO }));
  const same = inOrder([el, ...others.filter((o) => o.agrees === SAME).map((o) => o.node)]);
  const item = e.items.length ? up(el, e.items[0].depth) : null, rel = [];
  if (item) for (let a = el; a !== item; a = a.parentElement) rel.unshift([...a.parentElement.children].indexOf(a));
  return {
    ...e, twins: others.length + 1, alike: others.filter((o) => o.agrees).length + 1,
    same: same.length, nth: same.indexOf(el) + 1, rel, ownId: el.id && el.id === e.id ? el.id : "",
    // For the note, if the element isn't on the page when it is sent.
    at: { element: el.tagName.toLowerCase(), path: selectorOf(el), ...nthOf(el) },
  };
}

/** Is `el` still in the item it was in? The heading above may change with the page (a tab), an item's own may not. */
export const sameBlock = (place, el, source) => block(evidenceOf(el, source, place)) === block(place);

/**
 * Find a draft's element among those with its words.
 *
 * `untouched`: the draft has not been on this page since it loaded. Only then
 * may order decide between elements nothing tells apart: the same page came
 * back. Once a list has been rebuilt under the reviewer, order proves nothing.
 *
 * @returns {{node: Element|null, options: Element[]}} options: those it could be
 */
export function findPlace(place, candidates, source, { last = null, untouched = false } = {}) {
  const agree = candidates.filter((n) => n.tagName === place.tag).map((node) => ({ node, agrees: agreement(node, place, source) })).filter((c) => c.agrees);
  const options = agree.map(({ node }) => node);
  // The very element the edit was made on, back or never gone.
  if (last && options.includes(last)) return { node: last, options };
  if (place.alike === 1 && agree.length === 1) return { node: options[0], options };
  const exact = agree.filter((c) => c.agrees === SAME).map(({ node }) => node);
  if (place.same === 1 && exact.length === 1) return { node: exact[0], options };
  if (untouched && place.same > 1 && exact.length === place.same) return { node: inOrder(exact)[place.nth - 1], options };
  return { node: null, options };
}

/**
 * Is the draft's place on the page, saying something else? Then its line was
 * changed at the source, which is not the same as a row scrolled out of a
 * virtual list. `named(text)`: the elements whose own words are `text`.
 */
export function placeChanged(place, from, named, source) {
  const other = (el) => !!el && el.tagName === place.tag && source(el) !== from;
  if (place.ownId) return other(document.getElementById(place.ownId));
  const item = place.items[0];
  if (!item) return false;
  for (const n of named(item.name)) {
    for (let a = n.parentElement; !top(a); a = a.parentElement) {
      if (!a.matches(ITEM) && !repeated(a)) continue;
      let el = a;
      for (const i of place.rel) el = el?.children[i];
      if (other(el) && sameBlock(place, el, source)) return true;
    }
  }
  return false;
}
