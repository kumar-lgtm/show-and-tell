/**
 * Layout moves: show where something should go, without touching the page.
 *
 * A reviewer picks an element and drags its outline somewhere else, or draws a
 * placeholder for something that isn't there yet, compares before and after,
 * says why if they want to, and adds it as a note. The page is never changed:
 * everything drawn here is an outline in our own shadow root, so what the agent
 * gets is a proposal and what the reviewer sees is still the real page.
 *
 * Stands alone. It asks nothing of the bar that opens it:
 *
 *   const arrange = createArrange({ endpoint, getSession, submit, onClose });
 *   arrange.open(); arrange.close(); arrange.active();
 *   arrange.pending(); arrange.ingest(payload); arrange.destroy();
 *
 *   - `submit(note)` stores the note and resolves with the server's record (it
 *     needs `id`), or rejects. A retry sends the same `note.id`, which the
 *     server treats as the same note (server/sessions.js).
 *   - `onClose({ by })` runs once for every open that ends, however it ends:
 *     `by` is "reviewer" (Esc, the X) or "host" (close, destroy).
 *
 * ⚠️ THE REASON NEEDS A SECOND WRITE. A layout note's words live in the `note`
 * column, and creating a note does not fill it: only PATCH does. Without it the
 * CLI says "not explained" to a reviewer who explained. So once `submit` comes
 * back without the words, they are PATCHed here. A `submit` that has already
 * done it returns a record whose `note` matches, and nothing more is sent.
 *
 * No request is made before Add. After it, the only other write is Undo on
 * something added here (POST …/withdraw). What is not added yet is kept in this
 * browser (arrange-drafts.js), so a reload does not lose it; it comes back as a
 * draft, never as a note, and asks first when the page is not what it was.
 *
 * Blank canvas (arrange-blank.js) sketches a page that isn't there yet, in this
 * same layer: its events, its saving and its panel all go through here.
 */
import { selectorOf, nthOf, pageRect, onPage } from "./selector.js";
import { viewport } from "./viewport.js";
import { baseCSS, markChrome, mirrorTheme, sheetSide, failMessage, statusOf, Z, CLOSE_ICON } from "./ui.js";
import { pageKey, keyOf } from "./page-key.js";
import { INK, CHALK, ACCENT, ON_ACCENT, FOCUS } from "./brand.js";
import { reviewerName, isGuest } from "./reviewer.js";
import { pickTarget } from "../server/target.js";
import { createDrafts, packMove, readMove, doubts } from "./arrange-drafts.js";
import { createBlank, isBlank, BLANK_CSS } from "./arrange-blank.js";

export const LAYOUT_KINDS = new Set(["placement", "rearrange"]);
const CLOSED = new Set(["resolved", "dismissed"]);
const MIN = 8;          // the smallest a box gets, px
const SLOP = 4;         // a press that moves less than this is a click
const COALESCE = 600;   // key presses closer than this undo together, ms
const EDGE = 36;        // dragging this close to the window's edge scrolls

/** What can be placed: [type, name, width, height]. A width of 0 is the page's own. */
export const PIECES = [
  ["section", "Section", 0, 280],
  ["card", "Card", 320, 220],
  ["text", "Text", 420, 96],
  ["image", "Image", 400, 260],
  ["button", "Button", 144, 44],
  ["form", "Form", 360, 300],
];
const INTENTS = [["change", "Change"], ["fix", "Broken"], ["question", "Exploring"]];

// ---- geometry: plain rectangles, no DOM --------------------------------------

const round = (r) => ({ x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) });
const zero = () => ({ x: 0, y: 0, width: 0, height: 0 });
const plus = (a, b) => ({ x: a.x + b.x, y: a.y + b.y, width: a.width + b.width, height: a.height + b.height });
const minus = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, width: a.width - b.width, height: a.height - b.height });
export const sameRect = (a, b) => ["x", "y", "width", "height"].every((k) => Math.round(a[k]) === Math.round(b[k]));

/** Keep a box big enough to hold and partly on the page, so it can't be lost. */
export function keepOnPage(r, page) {
  const width = Math.max(MIN, r.width), height = Math.max(MIN, r.height);
  return {
    x: Math.min(Math.max(r.x, MIN - width), page.width - MIN),
    y: Math.min(Math.max(r.y, 0), Math.max(0, page.height - MIN)),
    width, height,
  };
}

/**
 * Pull one side or corner. `dir` is any of n, e, s, w together. The opposite
 * side never moves, including when the box reaches its smallest size.
 */
export function resizeRect(r, dir, dx, dy, keepRatio = false) {
  let width = r.width + (dir.includes("e") ? dx : dir.includes("w") ? -dx : 0);
  let height = r.height + (dir.includes("s") ? dy : dir.includes("n") ? -dy : 0);
  if (keepRatio && dir.length === 2 && r.width && r.height) {
    const scale = Math.max(width / r.width, height / r.height, MIN / r.width, MIN / r.height);
    width = r.width * scale; height = r.height * scale;
  }
  width = Math.max(MIN, width); height = Math.max(MIN, height);
  return {
    x: dir.includes("w") ? r.x + r.width - width : r.x,
    y: dir.includes("n") ? r.y + r.height - height : r.y,
    width, height,
  };
}

export const rectBetween = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });

/**
 * Where a box sits next to the nearest of `others`: pixels only mean something
 * in this window, but "below the pricing table" holds in any.
 * @returns {{index: number, position: "above"|"below"|"left of"|"right of"|"over"} | null}
 */
export function relationTo(rect, others) {
  let best = null, far = Infinity;
  const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
  others.forEach((o, index) => {
    const gapX = Math.max(o.x - (rect.x + rect.width), rect.x - (o.x + o.width), 0);
    const gapY = Math.max(o.y - (rect.y + rect.height), rect.y - (o.y + o.height), 0);
    // The centres break a tie, so a box over two rows belongs to the closer one.
    const d = Math.hypot(gapX, gapY) + Math.hypot(cx - (o.x + o.width / 2), cy - (o.y + o.height / 2)) / 1000;
    if (d >= far) return;
    far = d;
    const inX = Math.min(rect.x + rect.width, o.x + o.width) - Math.max(rect.x, o.x);
    const inY = Math.min(rect.y + rect.height, o.y + o.height) - Math.max(rect.y, o.y);
    const shareX = inX / Math.min(rect.width, o.width), shareY = inY / Math.min(rect.height, o.height);
    const position = shareX > 0.5 && shareY > 0.5 ? "over"
      : shareY > shareX ? (cx < o.x + o.width / 2 ? "left of" : "right of")
        : cy < o.y + o.height / 2 ? "above" : "below";
    best = { index, position };
  });
  return best;
}

const px = (n) => `${Math.round(Math.abs(n))}px`;
const sizeOf = (r) => `${Math.round(r.width)}×${Math.round(r.height)}`;

/** "40px right and 12px down, 400×200 → 480×200": what changed, in words. */
export function describeChange(before, after) {
  const d = minus(round(after), round(before)), parts = [];
  if (d.x) parts.push(`${px(d.x)} ${d.x > 0 ? "right" : "left"}`);
  if (d.y) parts.push(`${px(d.y)} ${d.y > 0 ? "down" : "up"}`);
  return [parts.join(" and "), d.width || d.height ? `${sizeOf(before)} → ${sizeOf(after)}` : ""].filter(Boolean).join(", ") || "no change";
}

// ---- the note ----------------------------------------------------------------

/**
 * The note, in the shapes server/format.js reads.
 *
 * `before` and `after` are document pixels (window pixels for something fixed).
 * The fields each reader wants differ, so they are converted here, once:
 *   - `rearrange.originalRect/currentRect` and a placement's `x`, `y` are window
 *     pixels at `scroll`: the CLI prints "dropped at … in the viewport".
 *   - a rearrange's `x`, `y` follow every other note: % of the width, document px.
 *   - `boundingBox` is document pixels. For a move it is where the element IS:
 *     that is what finds it again among look-alikes (server/target.js).
 *   - `layout` holds both boxes with their units named, for `--json`.
 */
export function buildNote({ id, kind, piece, label, tag, words, selector, nth, before, after, fixed = false, scroll = { x: 0, y: 0 }, view, url, relation, intent = "change", why = "", missing = false, now = Date.now() }) {
  const to = round(after), from = before ? round(before) : null;
  const seen = (r) => (fixed ? r : { ...r, x: Math.round(r.x - scroll.x), y: Math.round(r.y - scroll.y) });
  const where = relation?.position ? `${relation.position} ${relation.name || relation.selector || "the nearest element"}` : "";
  const common = {
    id, kind, timestamp: now, url, viewport: view, intent, severity: "important",
    ...(why ? { note: why } : {}), ...(nth ? { nth } : {}), ...(fixed ? { isFixed: true } : {}),
    layout: {
      version: 1, units: "css-px", origin: fixed ? "viewport" : "document",
      before: from, after: to, ...(from ? { delta: minus(to, from) } : {}),
      scroll: { x: Math.round(scroll.x), y: Math.round(scroll.y) },
      ...(relation ? { relation } : {}), ...(missing ? { targetMissing: true } : {}),
    },
  };
  if (kind === "placement") {
    const at = seen(to);
    return {
      ...common, element: piece, elementPath: selector || "", x: at.x, y: at.y, boundingBox: to,
      comment: `Place ${piece} here${label ? ` (${label})` : ""}: ${sizeOf(to)}${where ? `, ${where}` : ""}`,
      placement: { componentType: piece, width: to.width, height: to.height, scrollY: Math.round(scroll.y), ...(label ? { text: label } : {}) },
    };
  }
  return {
    ...common, element: words ? `${tag} "${words}"` : tag, elementPath: selector,
    x: view?.width ? Math.round(((from.x - (fixed ? 0 : scroll.x)) / view.width) * 1000) / 10 : 0, y: from.y, boundingBox: from,
    comment: `Move ${label || tag}: ${describeChange(from, to)}${where ? `, ${where}` : ""}`,
    rearrange: { selector, label: label || tag, tagName: tag, originalRect: seen(from), currentRect: seen(to) },
  };
}

/**
 * Is this stream frame a note made here? Its words say so (a frame carries no
 * `layout`): buildNote always writes "Place card here" or "Move …: 40px right",
 * and a blank canvas "New page …, desktop 1280×800, 3 blocks".
 * The reason was asked for before Add, so nobody is asked to explain it again.
 */
export const isProposal = (a) => LAYOUT_KINDS.has(a?.kind)
  && /^(?:Place (?:section|card|text|image|button|form) here\b|New page [^]*, \d+ blocks?: |Move [^]*: (?:\d+px (?:right|left|down|up)|\d+×\d+ → \d+×\d+))/.test(a.comment || "");

/** The reason was not stored, but the move was: `record` is the stored note. */
export class ReasonNotSaved extends Error {
  constructor(record, status) { super(`reason not saved: ${status}`); this.record = record; this.status = status; }
}

/**
 * Store the note, then its reason. `stored` is what an earlier try already got
 * back for exactly this note, so a retry does not submit it again.
 */
export async function saveNote({ note, submit, endpoint, stored = null, request = (...a) => fetch(...a) }) {
  const record = stored || await submit(note);
  if (!record?.id) throw new Error("the note was not confirmed as saved");
  if (!note.note || record.note === note.note) return record;
  let status = 0;
  try {
    const res = await request(`${endpoint}/annotations/${encodeURIComponent(record.id)}`, {
      method: "PATCH", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note: note.note, intent: note.intent, ...(note.reviewer ? { reviewer: note.reviewer } : {}) }),
    });
    status = res.status;
    if (res.ok) return { ...record, note: note.note, intent: note.intent };
  } catch { status = 0; }
  throw new ReasonNotSaved(record, status);
}

// ---- reading the page --------------------------------------------------------

const CHROME = "[data-feedback-toolbar],[data-sk-no-edit],[data-sat-root],[data-annotation-popup],.sk-edit-ui,.sk-crit-dot";
const isEl = (n) => n?.nodeType === 1;
const visible = (n) => {
  if (n.checkVisibility?.({ checkOpacity: true, opacityProperty: true, visibilityProperty: true }) === false) return false;
  const r = n.getBoundingClientRect(); return r.width > 0 && r.height > 0;
};
const inside = (n) => { try { return /^I?FRAME$/.test(n.tagName) ? n.contentDocument?.body : n.shadowRoot; } catch { return null; } };
const isRoot = (n) => n.ownerDocument === document && (n === document.body || n === document.documentElement);

/** Up through open shadow roots and same-origin frames; null at the page itself. */
function parentOf(n) {
  let p = n.parentElement || n.getRootNode().host || null;
  if (!p || (p === n.ownerDocument.body && n.ownerDocument !== document)) p = n.ownerDocument.defaultView?.frameElement || p;
  return !p || isRoot(p) ? null : p;
}
const usable = (n) => isEl(n) && !n.matches(CHROME) && !/^(SCRIPT|STYLE|LINK|META|TEMPLATE|NOSCRIPT|BR)$/.test(n.tagName) && visible(n);
const childrenOf = (n) => [...(inside(n) || n).children].filter(usable);

/** What is at a place in the window under our own layer, through shadow roots and frames. */
function elementAt(x, y, skip = null) {
  let found = null, root = document, dx = 0, dy = 0;
  while (root) {
    const hit = root.elementsFromPoint(x - dx, y - dy).find((n) => n.getRootNode() === root && !n.closest(CHROME) && !skip?.contains(n) && visible(n));
    if (!hit || hit === found || /^(HTML|BODY)$/.test(hit.tagName)) break;
    found = hit;
    if (hit.shadowRoot) { root = hit.shadowRoot; continue; }
    let doc = null;
    if (/^I?FRAME$/.test(hit.tagName)) { try { doc = hit.contentDocument; } catch { /* another origin: the frame itself */ } }
    if (!doc) break;
    const f = pageRect(hit); dx = f.left + hit.clientLeft; dy = f.top + hit.clientTop; root = doc;
  }
  return found;
}

/** A word in a sentence is not what gets moved: the block around it is. */
function blockOf(n) {
  n = n?.closest?.("svg") || n;
  for (let p = n; p; p = parentOf(p)) {
    if (/^(IMG|VIDEO|CANVAS|BUTTON|INPUT|SELECT|TEXTAREA|IFRAME|svg)$/.test(p.tagName)) return p;
    if (!/^(inline|contents)$/.test(getComputedStyle(p).display)) return p;
  }
  return n;
}

const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };
function wordsOf(el) {
  const said = el.getAttribute("aria-label") || el.getAttribute("alt") || el.querySelector?.("h1,h2,h3,h4,h5,h6,legend,figcaption")?.textContent || el.textContent;
  return clip(said, 48).replace(/"/g, "'");
}
const nameOf = (el) => { const w = wordsOf(el), tag = el.localName; return w ? `${tag} “${w}”` : tag; };
const isFixed = (el) => { for (let n = el; n; n = parentOf(n)) if (getComputedStyle(n).position === "fixed") return true; return false; };

/** The nearest thing to `rect` (window pixels) and which side of it the box is on. */
function neighbour(rect, target = null) {
  const hit = elementAt(rect.x + rect.width / 2, rect.y + rect.height / 2, target);
  const holds = (n) => { const r = pageRect(n); return r.left <= rect.x + SLOP && r.right >= rect.x + rect.width - SLOP && r.top <= rect.y + SLOP && r.bottom >= rect.y + rect.height - SLOP; };
  let box = hit || (target && parentOf(target));
  while (box && !holds(box)) box = parentOf(box);
  const kids = childrenOf(box || document.body).filter((n) => n !== target && !target?.contains(n) && !n.contains(target));
  const rel = relationTo(rect, kids.map((n) => { const r = pageRect(n); return { x: r.left, y: r.top, width: r.width, height: r.height }; }));
  const el = rel ? kids[rel.index] : box;
  if (!el) return null;
  return { el, relation: { position: rel ? rel.position : "inside", selector: selectorOf(el), name: nameOf(el), ...(box ? { inside: selectorOf(box) } : {}) } };
}

// ---- the mode ----------------------------------------------------------------

const POINTER = ["pointerdown", "pointermove", "pointerup", "pointercancel", "pointerover", "pointerout", "mousedown", "mousemove", "mouseup", "mouseover", "mouseout",
  "click", "dblclick", "auxclick", "contextmenu", "touchstart", "touchmove", "touchend", "touchcancel", "dragstart", "selectstart"];
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
const HANDLES = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];

export function createArrange({ endpoint = "", getSession, submit, onClose, newId = () => crypto.randomUUID(), reviewer = reviewerName } = {}) {
  if (typeof getSession !== "function" || typeof submit !== "function") throw new TypeError("createArrange needs getSession and submit");
  const base = String(endpoint).replace(/\/$/, "");
  const added = new Map(); // server id -> what was added, still open
  let on = false, dead = false, ui = null, stop = null, opener = null;
  let draft = null;        // the one change being worked on; survives close, not destroy
  let armed = null;        // the piece waiting to be placed
  let drag = null, hover = null, saving = false, sure = false, view = "both", frame = 0;
  let parked = null;       // a kept draft that cannot simply be put back: asked about first
  let unkept = false;      // this browser would not store a draft
  const drafts = createDrafts({ project: base });

  // ---- coordinates ----
  const scroll = () => ({ x: window.scrollX, y: window.scrollY });
  const page = () => ({ width: Math.max(document.documentElement.scrollWidth, innerWidth), height: Math.max(document.documentElement.scrollHeight, innerHeight) });
  const toWindow = (r, fixed) => (fixed ? r : { ...r, x: r.x - scrollX, y: r.y - scrollY });
  const measure = (el, fixed) => { const r = pageRect(el); return { x: r.left + (fixed ? 0 : scrollX), y: r.top + (fixed ? 0 : scrollY), width: r.width, height: r.height }; };
  const rectOf = (d) => plus(d.base, d.offset);
  const changed = (d) => !!d && (d.kind === "placement" || !sameRect(d.offset, zero()));
  const unadded = (d) => !!d && (changed(d) || !!d.why.trim());
  const dirty = () => unadded(draft);

  // ---- the draft ----
  function start(fields) {
    draft = { id: newId(), page: pageKey(), who: reviewer(), sent: false, offset: zero(), past: [], future: [], why: "", intent: "change", label: "", fixed: false, stored: null, storedAs: "", trail: [], ...fields };
    armed = null; hover = null; sure = false; view = "both";
  }
  // ---- kept through a reload ----
  function keepDraft(slot, d, data) {
    const failed = !drafts.write(slot, d.page, d.who, data);
    if (failed !== unkept) { unkept = failed; if (ui) ui.fine.textContent = fine(); }
  }
  const forget = (slot, d) => drafts.drop(slot, d.page, d.who);
  const save = (d = draft) => { if (d) { if (unadded(d)) keepDraft("move", d, packMove(d, innerWidth)); else forget("move", d); } };
  const fine = () => (unkept ? "This browser is not keeping drafts, so a reload loses what you have not added." : blank.active() ? "A sketch only: your project does not change." : "A plan only: the page itself does not change.");
  /** What a kept move is about, if it can be found: never a look-alike without saying so. */
  function locate(saved) {
    if (saved.kind !== "rearrange") return null;
    let el = null;
    try { el = pickTarget([saved.selector], { texts: [saved.words.replace(/…$/, "")], box: plus(saved.base, zero()) }); } catch { /* not a selector any more */ }
    if (!el || isRoot(el) || el.closest(CHROME) || !visible(el)) return null;
    return { el, tag: el.localName, words: wordsOf(el), fixed: isFixed(el), nth: nthOf(el, saved.selector).nth };
  }
  /** Look for a draft left on this page. It is put back only when it still means the same thing. */
  function recover() {
    parked = null;
    if (draft && draft.who !== reviewer()) {
      // A guest who gave a name is the same person. Anyone else gets their own draft, not this one.
      if (isGuest(draft.who)) { const d = draft; blank.rename(d.who, reviewer()); forget("move", d); d.who = reviewer(); save(d); }
      else if (!unkept && !saving) draft = null;
    }
    if (draft) return "";
    const saved = readMove(drafts.read("move", pageKey(), reviewer()), PIECES.map(([type]) => type), INTENTS.map(([v]) => v));
    if (!saved) return "";
    const why = doubts(saved, locate(saved), innerWidth);
    if (why) { parked = { saved, page: pageKey(), who: reviewer() }; return why; }
    putBack(saved);
    return back(saved);
  }
  const back = (d) => (d.stored ? "This is already in your notes, but not your reason. Try again, or keep it without one."
    : d.sent ? "This may already be in your notes. Adding it again updates that note, it never makes a second one." : "Your draft is back, not added yet.");
  function putBack(saved) {
    const { width: _w, ...fields } = saved, found = locate(saved);
    start({ ...fields, trail: [], el: found?.el || null, missing: saved.kind === "rearrange" && !found, ...(found ? { base: measure(found.el, found.fixed), fixed: found.fixed } : {}) });
  }
  function restore() {
    const { saved } = parked; parked = null;
    putBack(saved); save();
    say(draft.missing ? "Restored. What it moves is not on the page, and the note will say so." : "Restored, not added yet. Check it before you add it."); render();
    ui.box.focus({ preventScroll: true });
  }
  function discard() {
    const { saved, page: on, who } = parked; parked = null;
    drafts.drop("move", on, who);
    if (saved.stored) keep(saved.stored);
    say(saved.stored ? "Kept without a reason." : saved.sent ? "Discarded here. It may already be in your notes: check the inbox." : "Discarded. Nothing was added."); render(); home();
  }
  /** Another tab added or dropped the draft that is open here. */
  function onStorage(e) {
    if (e.newValue !== null || !e.key) return;
    const d = blank.active() ? blank.draft() : draft;
    if (d && !saving && e.key === drafts.keyFor(blank.active() ? "blank" : "move", d.page, d.who)) say("This draft was added or discarded in another tab. Adding it here updates that note if there is one.", true);
  }

  function select(el, { focus = true, trail = [] } = {}) {
    if (!el) return;
    if (parked) { say("Restore or discard your earlier change first."); return; }
    if (dirty()) { say(draft.el === el ? "" : "Add or cancel this change first."); return; }
    const fixed = isFixed(el);
    start({ kind: "rearrange", el, fixed, base: measure(el, fixed), selector: selectorOf(el), tag: el.localName, label: nameOf(el), words: wordsOf(el), trail });
    draft.nth = nthOf(el, draft.selector).nth;
    say(`Selected ${draft.label}. Drag it, or use the arrow keys.`);
    render(); if (focus) ui.box.focus({ preventScroll: true });
  }
  function place(piece, rect) {
    const [, , w, h] = PIECES.find(([type]) => type === piece);
    const width = Math.min(w || document.documentElement.clientWidth, page().width);
    // A click gives its centre and the usual size; drawing gives the whole box.
    const box = rect.width ? rect : { x: w ? rect.x - width / 2 : 0, y: rect.y - h / 2, width, height: h };
    start({ kind: "placement", piece, base: keepOnPage(box, page()) });
    say(`Placeholder ready, not added yet. Drag it, or use the arrow keys.`);
    render(); ui.box.focus({ preventScroll: true });
  }
  /** Every change of the box goes through here, so every one can be undone. */
  function setRect(rect, tag = "") {
    if (!draft || saving) return;
    const next = minus(keepOnPage(rect, draft.fixed ? { width: innerWidth, height: innerHeight } : page()), draft.base);
    if (sameRect(next, draft.offset)) return;
    const now = Date.now();
    if (!tag || draft.tag2 !== tag || now - draft.at > COALESCE) draft.past.push(draft.offset);
    draft.tag2 = tag; draft.at = now; draft.future = []; draft.offset = next; sure = false;
    save(); render();
  }
  function step(from, to) {
    if (!draft || saving || !draft[from].length) return;
    draft[to].push(draft.offset); draft.offset = draft[from].pop(); draft.tag2 = ""; save();
    say(from === "past" ? "Undone." : "Redone."); render();
  }
  function cancel() {
    if (saving) return;
    const kept = draft?.stored, sent = draft?.sent;
    if (kept) keep(kept);
    if (draft) forget("move", draft);
    draft = null; armed = null; sure = false;
    say(kept ? "Kept without a reason." : sent ? "Cancelled here. It may already be in your notes: check the inbox." : "Cancelled. Nothing was added."); render(); home();
  }
  /** The page moved under the draft: measure again, keep the change. */
  function remeasure() {
    if (!on) return;
    if (draft?.el && !drag) {
      draft.missing = !onPage(draft.el);
      if (!draft.missing) draft.base = measure(draft.el, draft.fixed);
    }
    paint();
  }

  // ---- adding it ----
  function noteOf(d) {
    const after = rectOf(d), near = neighbour(toWindow(after, d.fixed), d.el);
    const anchor = d.kind === "placement" ? near?.el : null;
    const selector = anchor ? selectorOf(anchor) : d.selector || "";
    return buildNote({
      id: d.id, kind: d.kind, piece: d.piece, label: d.label.trim(), tag: d.tag, words: d.words, selector,
      nth: anchor ? nthOf(anchor, selector).nth : d.nth, before: d.kind === "rearrange" ? d.base : null, after, fixed: d.fixed,
      scroll: scroll(), view: viewport(), url: location.href, relation: near?.relation, intent: d.intent, why: d.why.trim(), missing: d.missing,
    });
  }
  const keep = (record) => added.set(record.id, record);
  /** Can it go to the server now? Says why not. */
  function ready(d) {
    if (d.page !== pageKey()) say("This change was made on another page. Go back there to add it, or cancel it.", true);
    else if (!getSession()) say("Not connected to the review server yet. Your change is kept; try again in a moment.", true);
    else return true;
    return false;
  }
  /**
   * Send one draft. It is marked as sent before it goes, under the id it will
   * always have: when a reload cuts the answer off, adding it again is the same
   * note to the server, not a second one.
   * @returns {Promise<boolean>} added, and this mode is still here to say so
   */
  async function deliver(slot, d, note, shape) {
    if (d.storedAs !== shape) d.stored = null;
    const whole = (record) => ({ ...note, ...record, layout: note.layout, page: d.page, mine: true });
    const put = () => keepDraft(slot, d, slot === "move" ? packMove(d, innerWidth) : d);
    saving = true; d.sent = true; put(); say("Adding…"); render();
    try {
      const record = await saveNote({ note, submit, endpoint: base, stored: d.stored });
      saving = false; forget(slot, d);
      if (dead) return false;
      keep(whole(record));
      return true;
    } catch (err) {
      const status = Number(err?.status) || statusOf(err), half = err instanceof ReasonNotSaved;
      saving = false;
      if (half) { d.stored = whole(err.record); d.storedAs = shape; } else if (status) d.sent = false;
      put();
      if (dead) return false;
      say(half ? "The change is added, but not your reason. Try again, or keep it without one." : failMessage(status, "add"), true);
      render(); if (on) (blank.active() ? ui.sheet.add : ui.commit).focus({ preventScroll: true });
      return false;
    }
  }
  async function commit() {
    const d = draft;
    if (!d || saving || !changed(d) || !ready(d)) return;
    const note = noteOf(d);
    if (!await deliver("move", d, note, JSON.stringify([note.layout.before, note.layout.after, d.label]))) return;
    if (draft === d) draft = null;
    say(d.kind === "placement" ? "Placeholder added to your notes." : "Move added to your notes.");
    render(); if (on) home();
  }
  async function withdraw(id) {
    const item = added.get(id);
    if (!item?.mine || item.leaving) return;
    item.leaving = true; say("Taking it back…"); render();
    let ok = false;
    try { ok = (await fetch(`${base}/annotations/${encodeURIComponent(id)}/withdraw`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reviewer: reviewerName() || undefined }) })).ok; } catch { /* said below */ }
    if (dead) return;
    item.leaving = false;
    if (ok) added.delete(id);
    const again = ok && isBlank(item) && blank.revive(item);
    say(again ? "Taken back. The sketch is a draft again, under Blank canvas." : ok ? "Taken back." : "Could not take it back. Try again.", !ok); render(); if (on) home();
  }

  // ---- the layer ----
  const h = (tag, props = {}, ...kids) => {
    const n = document.createElement(tag);
    for (const [k, v] of Object.entries(props)) { if (k === "class") n.className = v; else n.setAttribute(k, v); }
    n.append(...kids); return n;
  };
  const button = (act, text, cls = "quiet", more = {}) => h("button", { type: "button", class: cls, "data-act": act, ...more }, text);

  const blank = createBlank({
    h, button, say: (...a) => say(...a), render: () => render(), saving: () => saving, page: pageKey, who: () => reviewer(), newId, drafts,
    keep: (slot, d, data) => keepDraft(slot, d, data), forget, ready, deliver, view: viewport, keepNote: (note) => keep(note),
    exit(text) { blank.leave(); say(text); render(); if (on) (blank.dirty() || !added.size ? ui.door : ui.root.querySelector("ul:not([hidden]) button") || ui.door).focus({ preventScroll: true }); },
  });

  function build() {
    const host = markChrome(h("div", { "data-sk-no-edit": "", class: "sk-edit-ui", "data-sk-arrange": "" }));
    const root = host.attachShadow({ mode: "open" });
    const style = document.createElement("style"); style.textContent = baseCSS() + CSS_TEXT + BLANK_CSS;
    const shield = h("div", { class: "shield" });
    const outline = h("div", { class: "hover", hidden: "" });
    const ghosts = h("div", { "aria-hidden": "true" });
    const before = h("div", { class: "before", hidden: "", "aria-hidden": "true" }, h("span", { class: "tag" }, "Before"));
    const boxTag = h("span", { class: "tag", "aria-hidden": "true" });
    const box = h("div", { class: "after", hidden: "", tabindex: "0", role: "application", "aria-describedby": "keys" }, boxTag,
      ...HANDLES.map((d) => (d === "se" ? h("button", { type: "button", class: "grip se", "data-grip": d, "aria-label": "Resize. Arrow keys change the size" }) : h("i", { class: `grip ${d}`, "data-grip": d }))));
    const close = button("close", "", "sk-x", { "aria-label": "Close layout moves", title: "Close (Esc)" }); close.innerHTML = CLOSE_ICON;
    const status = h("p", { class: "say", role: "status", "aria-live": "polite" });
    const pieces = h("div", { class: "pieces", role: "group", "aria-label": "Add a placeholder" },
      ...PIECES.map(([type, name]) => button(`piece:${type}`, "", "piece", { "aria-pressed": "false" })).map((b, i) => { b.append(h("i", { class: `wire ${PIECES[i][0]}`, "aria-hidden": "true" }), PIECES[i][1]); return b; }));
    const idle = h("div", { class: "part" },
      h("p", { class: "lead" }, "Click something on the page to move or resize it."),
      button("browse", "Pick with the keyboard"), h("h3", {}, "Or add a placeholder"), pieces);
    const door = button("blank", "", "door"), doorSays = h("span");
    door.append(h("i", { "aria-hidden": "true" }), h("b", {}, "Blank canvas", doorSays));
    const askWhy = h("p", { class: "lead" }), askWhat = h("p", { class: "fine" });
    const ask = h("div", { class: "part", role: "group", "aria-label": "A change you had not added", hidden: "" }, h("h3", {}, "A change you had not added"), askWhat, askWhy,
      h("div", { class: "row" }, button("restore", "Restore it anyway"), button("discard", "Discard it")));
    const field = (key, name) => h("label", {}, name, h("input", { type: "number", "data-rect": key, step: "1" }));
    const name = h("input", { type: "text", maxlength: "120", id: "name", placeholder: "e.g. Customer quotes" });
    const why = h("textarea", { id: "why", rows: "2", maxlength: "4000", placeholder: "e.g. Pricing should be seen before the FAQ" });
    const tree = h("div", { class: "row tree", role: "group", "aria-label": "Change what is selected" },
      button("tree:parent", "Parent"), button("tree:child", "Child"), button("tree:prev", "Previous"), button("tree:next", "Next"));
    const title = h("h3", { class: "what" });
    const was = h("dd"), will = h("dd"), diff = h("dd"), wasRow = h("div", {}, h("dt", {}, "Before"), was);
    const views = h("div", { class: "row seg", role: "group", "aria-label": "Show on the page" },
      ...[["before", "Before"], ["both", "Both"], ["after", "After"]].map(([v, t]) => button(`view:${v}`, t, "chip")));
    const nameRow = h("label", { class: "stack", for: "name" }, "What goes here (optional)", name);
    const intents = h("div", { class: "row", role: "group", "aria-label": "Kind of change" }, ...INTENTS.map(([v, t]) => button(`intent:${v}`, t, "chip")));
    const undo = button("undo", "Undo"), redo = button("redo", "Redo"), drop = button("cancel", "Cancel"), commitBtn = button("commit", "Add move", "primary");
    const work = h("div", { class: "part", hidden: "" }, title, tree,
      h("dl", {}, wasRow, h("div", {}, h("dt", {}, "After"), will), h("div", {}, h("dt", {}, "Change"), diff)), views,
      h("div", { class: "nums", role: "group", "aria-label": "Exact position and size, in pixels" }, field("x", "X"), field("y", "Y"), field("width", "W"), field("height", "H")),
      h("div", { class: "row" }, undo, redo),
      nameRow, h("label", { class: "stack", for: "why" }, "Why (optional)", why), intents);
    const foot = h("div", { class: "foot", hidden: "" }, drop, commitBtn);
    const list = h("ul", { "aria-label": "Added on this page" });
    const sheet = blank.build(null, null), heading = h("span", { class: "sk-title" }, "Layout moves"), small = h("p", { class: "fine" });
    const panel = h("div", { class: "panel", role: "dialog", tabindex: "-1", "aria-label": "Layout moves" },
      h("div", { class: "hd" }, heading, close),
      h("div", { class: "scroll" }, status, ask, door, idle, work, sheet.part, list,
        small,
        h("p", { class: "sr", id: "keys" }, "Arrow keys move by 1 pixel, with Shift by 10. Tab to the corner to resize. Enter goes to the reason. Escape cancels."),
        h("p", { class: "sr", id: "b-keys" }, "Arrow keys move by 1 pixel, with Shift by 10. Tab to the corner to resize. Enter goes to the label. Delete removes the block.")), foot, sheet.foot);
    root.append(style, shield, ghosts, outline, before, box, sheet.desk, panel);
    Object.assign(sheet, { root, scroll: panel.querySelector(".scroll") });
    return { sheet, door, doorSays, ask, askWhy, askWhat, heading, fine: small, host, root, shield, outline, ghosts, before, box, boxTag, panel, status, idle, work, foot, title, tree, was, will, diff, wasRow, views, name, nameRow, why, intents, undo, redo, drop, commit: commitBtn, list, close };
  }

  function say(text, alert = false) { if (ui) { ui.status.textContent = text; ui.status.classList.toggle("alert", alert); } }
  const setBox = (n, r) => { n.hidden = !r; if (r) Object.assign(n.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.width}px`, height: `${r.height}px` }); };
  const at = (r) => `${sizeOf(r)} at ${Math.round(r.x)}, ${Math.round(r.y)}`;

  /** Only the outlines: cheap enough for every pointer move and scroll. */
  function paint() {
    if (!on) return;
    if (blank.active()) { for (const n of [ui.before, ui.box, ui.outline]) setBox(n, null); blank.paint(); return; }
    const r = draft && rectOf(draft), here = draft && draft.page === pageKey();
    setBox(ui.before, here && draft.kind === "rearrange" && view !== "after" && changed(draft) ? toWindow(draft.base, draft.fixed) : null);
    setBox(ui.box, here && (view !== "before" || draft.kind === "placement") ? toWindow(r, draft.fixed) : null);
    setBox(ui.outline, hover?.isConnected && !draft ? toWindow(measure(hover), false) : null);
    if (draft) {
      ui.boxTag.textContent = `${changed(draft) && draft.kind === "rearrange" ? "After" : draft.piece || draft.tag} · ${sizeOf(r)}`;
      ui.will.textContent = at(r); ui.was.textContent = at(draft.base);
      ui.diff.textContent = draft.kind === "placement" ? `New ${draft.piece}` : describeChange(draft.base, r);
      for (const n of ui.root.querySelectorAll("[data-rect]")) if (ui.root.activeElement !== n) n.value = String(Math.round(r[n.dataset.rect]));
      ui.box.setAttribute("aria-label", `${draft.label || draft.piece}, ${at(r)}`);
    }
    [...ui.ghosts.children].forEach((n) => { const a = added.get(n.dataset.id); setBox(n, a ? toWindow(a.layout.after, a.layout.origin === "viewport") : null); });
  }
  const press = (group, value) => { for (const b of group.querySelectorAll("[data-act]")) b.setAttribute("aria-pressed", String(b.dataset.act.split(":")[1] === value)); };

  function render() {
    if (!on) return;
    const rows = [...added.values()].filter((a) => a.page === pageKey());
    const sheet = blank.active();
    ui.ask.hidden = sheet || !parked || !!draft; ui.idle.hidden = sheet || !!draft || !!parked; ui.door.hidden = sheet || !!draft;
    ui.work.hidden = ui.foot.hidden = sheet || !draft; ui.list.hidden = sheet || !!draft || !rows.length;
    ui.doorSays.textContent = blank.summary() || "Sketch a new page from blocks";
    ui.heading.textContent = sheet ? "Blank canvas" : "Layout moves"; ui.panel.setAttribute("aria-label", ui.heading.textContent);
    ui.fine.textContent = fine(); ui.panel.classList.toggle("sheet", sheet);
    blank.render();
    if (parked) {
      const { saved } = parked, to = plus(saved.base, saved.offset);
      ui.askWhat.textContent = `${saved.kind === "placement" ? `New ${saved.piece}${saved.label ? ` (${saved.label})` : ""}, ${sizeOf(to)}` : `${saved.label || saved.tag}: ${describeChange(saved.base, to)}`}${saved.why ? `. “${clip(saved.why, 80)}”` : ""}`;
      ui.askWhy.textContent = doubts(saved, locate(saved), innerWidth) || "It can be put back now.";
    }
    press(ui.idle.querySelector(".pieces"), armed); ui.shield.classList.toggle("armed", !!armed);
    if (draft) {
      const placing = draft.kind === "placement";
      ui.title.textContent = placing ? `New ${draft.piece}` : draft.label;
      ui.tree.hidden = placing || changed(draft) || !draft.el; ui.wasRow.hidden = placing; ui.views.hidden = placing || !changed(draft); ui.nameRow.hidden = !placing;
      press(ui.views, view); press(ui.intents, draft.intent);
      if (ui.why.value !== draft.why) ui.why.value = draft.why;
      if (placing && ui.name.value !== draft.label) ui.name.value = draft.label;
      ui.undo.disabled = saving || !draft.past.length; ui.redo.disabled = saving || !draft.future.length;
      ui.why.readOnly = ui.name.readOnly = saving; ui.drop.disabled = saving; ui.drop.textContent = draft.stored ? "Keep without reason" : "Cancel";
      ui.commit.disabled = saving || !changed(draft);
      ui.commit.textContent = saving ? "Adding…" : draft.stored ? "Try again" : placing ? "Add placeholder" : "Add move";
    }
    ui.list.replaceChildren(...rows.map((a) => h("li", {}, h("span", {}, clip(a.comment, 90)), ...(a.mine ? [button(`withdraw:${a.id}`, "Undo", "quiet", { "aria-label": `Undo: ${clip(a.comment, 60)}`, ...(a.leaving ? { disabled: "" } : {}) })] : []))));
    ui.ghosts.replaceChildren(...rows.filter((a) => !isBlank(a)).map((a) => h("div", { class: "ghost", "data-id": a.id })));
    if (!drag) dock();
    paint();
  }
  /** Beside the change, never over it, where there is a side free. */
  function dock() {
    if (blank.active()) { ui.panel.dataset.side = "right"; return; }
    const r = draft && toWindow(rectOf(draft), draft.fixed);
    ui.panel.dataset.side = sheetSide(300, r && { left: r.x, right: r.x + r.width, width: r.width });
  }
  /** Focus somewhere useful once what had it is gone. */
  const home = () => (ui.idle.hidden ? ui.close : ui.idle.querySelector(".pieces button")).focus({ preventScroll: true });

  // ---- actions ----
  function browse() {
    const seen = (n) => { const r = pageRect(n); return r.bottom > 0 && r.top < innerHeight; };
    let level = childrenOf(document.querySelector("main") || document.body);
    while (level.length === 1 && childrenOf(level[0]).length) level = childrenOf(level[0]);
    const first = level.find(seen) || level[0];
    if (first) { select(first, { focus: false }); ui.tree.querySelector("button").focus(); } else say("There is nothing on this page to pick.");
  }
  function walk(where) {
    const el = draft?.el; if (!el) return;
    let next = null, trail = [];
    if (where === "parent") { next = parentOf(el); trail = [el, ...draft.trail]; }
    else if (where === "child") { const back = draft.trail.find(onPage); next = back || childrenOf(el)[0]; trail = back ? draft.trail.slice(1) : []; }
    else { const p = parentOf(el), all = childrenOf(p || document.body); next = all[all.indexOf(el) + (where === "next" ? 1 : -1)]; }
    if (!next) { say({ parent: "This is the outermost element.", child: "There is nothing inside this.", next: "This is the last one here.", prev: "This is the first one here." }[where]); return; }
    select(next, { focus: false, trail });
    const r = pageRect(next); if (r.bottom < 0 || r.top > innerHeight) { window.scrollBy({ top: r.top - innerHeight / 3, behavior: "instant" }); remeasure(); }
  }
  function act(name, e) {
    const [what, value] = name.split(":");
    if (what === "close") finish("reviewer");
    else if (what === "blank") { armed = null; hover = null; blank.enter(); }
    else if (what.startsWith("b-")) blank.act(what, name.slice(what.length + 1));
    else if (what === "restore") restore();
    else if (what === "discard") discard();
    else if (what === "browse") browse();
    else if (what === "tree") walk(value);
    else if (what === "piece") {
      // Enter, Space and a screen reader's press have no place to point at: the middle of the window.
      if (e.detail === 0) { place(value, { x: scrollX + innerWidth / 2, y: scrollY + innerHeight / 2 }); return; }
      armed = armed === value ? null : value; hover = null;
      say(armed ? `Click the page to place a ${armed}, or drag to draw one.` : ""); render();
    }
    else if (what === "view") { view = value; render(); }
    else if (what === "intent") { if (draft && !saving) { draft.intent = value; save(); render(); } }
    else if (what === "undo") step("past", "future");
    else if (what === "redo") step("future", "past");
    else if (what === "cancel") cancel();
    else if (what === "commit") commit();
    else if (what === "withdraw") withdraw(value);
  }
  function escape() {
    if (drag) { endDrag(true); say("Drag cancelled."); }
    else if (armed) { armed = null; say(""); render(); }
    else if (saving) say("Still adding this one.");
    else if (dirty() && !sure) { sure = true; say("This change is not added yet. Press Esc again to discard it.", true); }
    else if (draft) cancel();
    else finish("reviewer");
  }

  // ---- pointer ----
  const point = (e) => ({ x: e.clientX + (drag?.fixed ? 0 : scrollX), y: e.clientY + (drag?.fixed ? 0 : scrollY) });
  function beginDrag(e, fields) {
    drag = { id: e.pointerId, fixed: !!draft?.fixed, cx: e.clientX, cy: e.clientY, moved: false, from: draft && rectOf(draft), offset: draft?.offset };
    Object.assign(drag, { at: point(e) }, fields);
    try { ui.shield.setPointerCapture(e.pointerId); } catch { /* a synthetic pointer */ }
  }
  function moveDrag(e) {
    if (!drag.moved) {
      if (Math.hypot(e.clientX - drag.cx, e.clientY - drag.cy) < SLOP) return;
      if (drag.mode === "press") {
        // Pressed and pulled in one go: pick it up. A finger scrolls instead.
        if (!drag.el || e.pointerType === "touch") return;
        // From where it was pressed, in the units of what turned out to be there.
        const { cx, cy, el } = drag; drag = null; select(el); if (draft?.el !== el) return;
        beginDrag(e, { mode: "move", at: { x: cx + (draft.fixed ? 0 : scrollX), y: cy + (draft.fixed ? 0 : scrollY) } });
      }
      drag.moved = true;
    }
    drag.last = { clientX: e.clientX, clientY: e.clientY, shiftKey: e.shiftKey };
    follow();
    if (!frame) frame = requestAnimationFrame(edge);
  }
  function follow() {
    const { last, from, mode } = drag, p = point(last), free = drag.fixed ? { width: innerWidth, height: innerHeight } : page();
    if (mode === "draw") { setBox(ui.box, null); drag.rect = rectBetween(drag.at, p); setBox(ui.outline, toWindow(drag.rect)); return; }
    let dx = p.x - drag.at.x, dy = p.y - drag.at.y;
    if (mode === "move" && last.shiftKey) { if (Math.abs(dx) > Math.abs(dy)) dy = 0; else dx = 0; }
    const next = mode === "move" ? { ...from, x: from.x + dx, y: from.y + dy } : resizeRect(from, mode, dx, dy, last.shiftKey);
    draft.offset = minus(keepOnPage(next, free), draft.base);
    paint();
  }
  /** Near the top or bottom of the window, keep scrolling while the drag is held there. */
  function edge() {
    frame = 0;
    if (!drag?.moved || drag.fixed || !drag.last) return;
    const y = drag.last.clientY, by = y < EDGE ? -12 : y > innerHeight - EDGE ? 12 : 0, was = scrollY;
    if (by) window.scrollBy({ top: by, behavior: "instant" });
    if (scrollY !== was) { follow(); frame = requestAnimationFrame(edge); }
  }
  function endDrag(undo = false) {
    const d = drag; drag = null;
    cancelAnimationFrame(frame); frame = 0;
    try { ui.shield.releasePointerCapture(d.id); } catch { /* already gone */ }
    if (d.mode === "draw") {
      setBox(ui.outline, null);
      if (!undo) place(armed, d.moved && d.rect.width >= MIN && d.rect.height >= MIN ? d.rect : { x: d.at.x, y: d.at.y });
      return;
    }
    if (d.mode === "press") { if (!undo && !d.moved && d.el) select(d.el); return; }
    const to = draft.offset; draft.offset = d.offset;
    if (!undo && d.moved) setRect(plus(draft.base, to)); else render();
  }
  function onPointer(e) {
    const path = e.composedPath();
    if (!path.includes(ui.host)) {
      // Another part of the toolbar gets its events. The page does not.
      if (path.some((n) => isEl(n) && n.matches(CHROME))) return;
      e.stopImmediatePropagation(); if (e.cancelable && !/^touch|move$/.test(e.type)) e.preventDefault();
      return;
    }
    e.stopImmediatePropagation();
    const inPanel = path.includes(ui.panel);
    if (e.type === "click") { const b = path.find((n) => isEl(n) && n.dataset?.act); if (b) { if (!b.disabled) act(b.dataset.act, e); return; } if (!blank.active()) return; }
    if (blank.active()) { if (e.type === "contextmenu" || e.type === "dragstart" || (e.type === "mousedown" && !inPanel)) e.preventDefault(); blank.pointer(e, path.filter(isEl)); return; }
    if (inPanel) { if (e.type === "pointermove" && hover) { hover = null; paint(); } if (!drag) return; }
    if (e.type === "contextmenu" || e.type === "dragstart" || e.type === "selectstart" || (e.type === "mousedown" && !inPanel)) e.preventDefault();
    if (e.type === "pointerdown") {
      if (drag || e.button !== 0 || !e.isPrimary || saving) return;
      const grip = path.find((n) => isEl(n) && n.dataset?.grip), onBox = path.includes(ui.box);
      if (grip || onBox) { (grip?.localName === "button" ? grip : ui.box).focus({ preventScroll: true }); beginDrag(e, { mode: grip ? grip.dataset.grip : "move" }); }
      else if (armed) beginDrag(e, { mode: "draw", from: null });
      else beginDrag(e, { mode: "press", el: blockOf(elementAt(e.clientX, e.clientY)) });
    } else if (e.type === "pointermove") {
      if (drag) { if (e.pointerId === drag.id) moveDrag(e); return; }
      if (draft || armed || e.pointerType === "touch") return;
      const next = blockOf(elementAt(e.clientX, e.clientY));
      if (next !== hover) { hover = next; paint(); }
    } else if (e.type === "pointerup" && drag?.id === e.pointerId) endDrag();
    else if (e.type === "pointercancel" && drag?.id === e.pointerId) endDrag(true);
  }

  /** The layer covers the page, so a scroller under it would never hear the wheel. */
  function onWheel(e) {
    if (blank.active()) { const path = e.composedPath(); if (path.includes(ui.host) && !path.includes(ui.panel) && !path.includes(ui.sheet.stage)) e.preventDefault(); return; }
    if (e.composedPath()[0] !== ui.shield || e.ctrlKey) return;
    for (let n = elementAt(e.clientX, e.clientY); n; n = parentOf(n)) {
      const s = getComputedStyle(n), can = (o, size, all, pos, d) => d && /auto|scroll/.test(o) && all > size && (d > 0 ? pos + size < all - 1 : pos > 0);
      if (!can(s.overflowY, n.clientHeight, n.scrollHeight, n.scrollTop, e.deltaY) && !can(s.overflowX, n.clientWidth, n.scrollWidth, n.scrollLeft, e.deltaX)) continue;
      const line = e.deltaMode === 1 ? 16 : 1;
      n.scrollBy({ left: e.deltaX * line, top: e.deltaY * line, behavior: "instant" }); e.preventDefault(); return;
    }
  }

  // ---- keys ----
  function onKey(e) {
    const path = e.composedPath(), ours = path.includes(ui.host), t = path[0];
    if (!ours && path.some((n) => isEl(n) && n.matches(CHROME))) return;
    const mod = e.metaKey || e.ctrlKey, typing = ours && /^(textarea|input)$/.test(t.localName);
    // Leaving, reloading and moving focus stay the browser's.
    if (!ours && (e.key === "Tab" || /^(F\d+|Shift|Control|Alt|Meta|Page(Up|Down)|Home|End)$/.test(e.key) || (mod && e.key.toLowerCase() !== "z"))) return;
    e.stopImmediatePropagation();
    if (e.type !== "keydown" || e.isComposing) { if (!ours) e.preventDefault(); return; }
    if (blank.active()) { if (!ours) e.preventDefault(); blank.key(e, { t, mod, typing, arrow: ARROWS[e.key] }); return; }
    if (e.key === "Escape") {
      e.preventDefault();
      if (typing && draft && !drag) { ui.box.focus({ preventScroll: true }); return; }
      if (!e.repeat) escape();
      return;
    }
    if (mod && e.key === "Enter") { e.preventDefault(); if (!e.repeat) commit(); return; }
    if (typing) return;
    if (mod && e.key.toLowerCase() === "z") { e.preventDefault(); if (e.shiftKey) step("future", "past"); else step("past", "future"); return; }
    const arrow = ARROWS[e.key], onGrip = t.dataset?.grip === "se";
    if (arrow && draft && !drag && !mod && !e.altKey && (t === ui.box || onGrip || !ours)) {
      e.preventDefault();
      const by = e.shiftKey ? 10 : 1, r = rectOf(draft), [dx, dy] = [arrow[0] * by, arrow[1] * by];
      setRect(onGrip ? resizeRect(r, "se", dx, dy) : { ...r, x: r.x + dx, y: r.y + dy }, onGrip ? "size" : "move");
      return;
    }
    if (t === ui.box && e.key === "Enter") { e.preventDefault(); ui.why.focus(); return; }
    if (!ours && !(arrow && !draft && isRoot(t))) e.preventDefault(); // a key meant for the page: not while its layout is being planned
  }
  function onInput(e) {
    const path = e.composedPath();
    if (!path.includes(ui.host)) {
      // The sketch covers the page: Tab must not wander off into what cannot be seen.
      if (e.type === "focusin" && blank.active() && !path.some((n) => isEl(n) && n.matches(CHROME))) ui.panel.focus({ preventScroll: true });
      return;
    }
    e.stopImmediatePropagation();
    const t = path[0];
    if (blank.active()) { if (e.type === "input") blank.input(t); return; }
    if (!draft || e.type !== "input") return;
    if (t === ui.why) { draft.why = t.value; sure = false; }
    else if (t === ui.name) { draft.label = t.value; sure = false; }
    save();
  }
  function onNumber(e) {
    if (blank.active()) { blank.number(e.target); return; }
    const key = e.target.dataset?.rect, value = Number(e.target.value);
    if (!key || !draft) return;
    if (e.target.value !== "" && Number.isFinite(value)) setRect({ ...rectOf(draft), [key]: value });
    e.target.value = String(Math.round(rectOf(draft)[key]));
  }

  // ---- in and out ----
  function listen() {
    const ctl = new AbortController(), { signal } = ctl;
    // The keyboard guard has later key listeners skip a key the toolbar has
    // claimed (server/key-guard.js); its own `listen` is the way past that.
    const add = window.__SAT_KEYS__?.listen || EventTarget.prototype.addEventListener;
    for (const type of ["keydown", "keypress", "keyup"]) add.call(window, type, onKey, { capture: true, signal });
    for (const type of POINTER) window.addEventListener(type, onPointer, { capture: true, passive: /^touch/.test(type), signal });
    for (const type of ["input", "beforeinput", "focusin", "focusout"]) window.addEventListener(type, onInput, { capture: true, signal });
    window.addEventListener("wheel", onWheel, { capture: true, passive: false, signal });
    window.addEventListener("scroll", remeasure, { capture: true, passive: true, signal });
    window.addEventListener("resize", () => { remeasure(); render(); }, { signal });
    // A page that changes its route in place, with nobody to close this for it.
    window.addEventListener("popstate", () => {
      if (drag) endDrag(true);
      if (blank.active() && !saving && blank.draft()?.page !== pageKey()) { blank.leave(); say("The page changed. Your sketch is kept with the page you made it on."); }
      if (!saving) { const says = recover(); if (parked || says) say(parked ? "" : says); blank.load(); }
      render();
    }, { signal });
    window.addEventListener("storage", onStorage, { signal });
    ui.root.addEventListener("change", onNumber, { signal });
    const theme = mirrorTheme(ui.host);
    const seen = typeof ResizeObserver === "function" ? new ResizeObserver(remeasure) : null;
    seen?.observe(document.body);
    return () => { ctl.abort(); theme(); seen?.disconnect(); };
  }
  function open() {
    if (on) return true;
    if (dead || typeof document === "undefined" || !document.body) return false;
    opener = document.activeElement;
    ui = build(); document.body.append(ui.host);
    on = true; stop = listen();
    const had = !!draft, says = saving ? "" : recover();
    if (!saving) blank.load();
    remeasure(); render();
    if (saving) say("Adding…"); else if (had && draft) say("Your last change is still here, not added yet."); else if (draft) say(says);
    (draft && !ui.box.hidden ? ui.box : ui.panel).focus({ preventScroll: true });
    return true;
  }
  function finish(by) {
    if (!on) return;
    if (drag) endDrag(true);
    const had = ui.host.contains(document.activeElement) || document.activeElement === document.body;
    blank.leave();
    on = false; armed = null; hover = null; sure = false;
    cancelAnimationFrame(frame); frame = 0;
    stop(); stop = null; ui.host.remove(); ui = null;
    if (draft && !dirty() && !saving) draft = null;
    if (had && opener?.isConnected && opener !== document.body) opener.focus?.({ preventScroll: true });
    opener = null;
    onClose?.({ by });
  }

  return {
    open,
    close: () => finish("host"),
    active: () => on,
    /** Is there a change not added yet? It is kept while closed, for the page it was made on. */
    pending: () => dirty() || !!parked || blank.dirty(),
    /**
     * An SSE frame's payload, or a whole note. A closed note takes its outline
     * away. A frame has no geometry, so only a whole note can add one.
     */
    ingest(payload) {
      const a = payload?.payload || payload;
      if (dead || !a?.id || !LAYOUT_KINDS.has(a.kind)) return;
      if (CLOSED.has(a.status)) { if (added.delete(a.id) && on) { if (!draft) say(a.status === "resolved" ? "One of your changes is done." : "One of your changes was closed."); render(); } return; }
      if (added.has(a.id) || !a.layout?.after || !["x", "y", "width", "height"].every((k) => Number.isFinite(a.layout.after[k]))) return;
      added.set(a.id, { ...a, page: keyOf(a.url || location.href), mine: false }); render();
    },
    destroy() { if (dead) return; finish("host"); dead = true; draft = null; parked = null; blank.clear(); added.clear(); },
  };
}

// ⚠️ No backticks inside: this is a template literal.
const CSS_TEXT = `
  [hidden] { display: none !important; }
  .shield { position: fixed; inset: 0; z-index: ${Z.marker}; cursor: default; touch-action: pan-x pan-y; }
  .shield.armed { cursor: crosshair; touch-action: none; }
  .hover, .before, .after, .ghost { position: fixed; z-index: ${Z.marker + 1}; pointer-events: none; font: 500 12px/1 var(--sk-font); }
  .hover { outline: 2px solid ${ACCENT}; background: color-mix(in srgb, ${ACCENT} 10%, transparent); }
  .before { outline: 2px dashed ${INK}; box-shadow: 0 0 0 4px color-mix(in srgb, ${CHALK} 80%, transparent); }
  .ghost { outline: 1.5px dashed ${ACCENT}; opacity: .7; }
  .after { z-index: ${Z.marker + 2}; pointer-events: auto; cursor: move; touch-action: none; outline: 2px solid ${ACCENT}; background: color-mix(in srgb, ${ACCENT} 14%, transparent); }
  .after:focus-visible { outline: 3px solid ${FOCUS}; box-shadow: 0 0 0 5px ${INK}; }
  .tag { position: absolute; left: 0; bottom: 100%; margin-bottom: 4px; padding: 4px 7px; border-radius: 6px; white-space: nowrap; background: ${ACCENT}; color: ${ON_ACCENT}; font-variant-numeric: tabular-nums; }
  .before .tag { bottom: auto; top: 100%; margin: 6px 0 0; background: ${INK}; color: ${CHALK}; }
  .grip { position: absolute; width: 12px; height: 12px; margin: -6px; padding: 0; border: 2px solid ${INK}; border-radius: 3px; background: ${CHALK}; touch-action: none; }
  .grip::after { content: ""; position: absolute; inset: -8px; }
  .nw { left: 0; top: 0; cursor: nwse-resize; } .n { left: 50%; top: 0; cursor: ns-resize; } .ne { left: 100%; top: 0; cursor: nesw-resize; } .e { left: 100%; top: 50%; cursor: ew-resize; }
  .se { left: 100%; top: 100%; cursor: nwse-resize; } .s { left: 50%; top: 100%; cursor: ns-resize; } .sw { left: 0; top: 100%; cursor: nesw-resize; } .w { left: 0; top: 50%; cursor: ew-resize; }
  .panel { top: 16px; right: 16px; width: 300px; max-width: calc(100vw - 24px); max-height: calc(100vh - 100px); display: flex; flex-direction: column; }
  .panel[data-side=left] { right: auto; left: 16px; }
  .scroll { overflow: auto; overscroll-behavior: contain; padding: 12px 14px; display: flex; flex-direction: column; gap: 10px; }
  .part { display: flex; flex-direction: column; gap: 10px; align-items: stretch; }
  p, h3, dl, dd, ul { margin: 0; padding: 0; }
  h3 { font: 600 13px/1.35 var(--sk-font); overflow-wrap: anywhere; }
  .say { font-size: 12px; color: var(--sk-text-2); } .say:empty { display: none; }
  .say.alert { color: var(--sk-accent-text); font-weight: 600; }
  .fine { font-size: 12px; color: var(--sk-text-3); }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  .pieces { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
  .piece, .quiet { font: 500 12px/1.2 var(--sk-font); color: var(--sk-text); background: var(--sk-raised); border: 0; border-radius: 8px; min-height: 30px; padding: 6px 9px; cursor: pointer; }
  .piece { display: flex; flex-direction: column; align-items: center; gap: 7px; padding: 10px 4px 8px; }
  .piece:hover, .quiet:hover { background: var(--sk-hover); }
  .piece[aria-pressed=true] { background: color-mix(in srgb, var(--sk-accent) 26%, var(--sk-surface)); box-shadow: inset 0 0 0 1.5px var(--sk-accent); }
  .quiet[disabled] { opacity: .45; cursor: default; }
  .wire { display: block; width: 30px; height: 20px; border: 1.5px solid currentColor; border-radius: 3px; opacity: .8; }
  .wire.section { width: 40px; } .wire.card { background: linear-gradient(currentColor, currentColor) 0 0 / 100% 45% no-repeat; }
  .wire.text { border-width: 1.5px 0; height: 12px; margin: 4px 0; } .wire.image { background: linear-gradient(to top right, transparent 46%, currentColor 47% 53%, transparent 54%); }
  .wire.button { height: 11px; margin: 4.5px 0; border-radius: 6px; } .wire.form { background: repeating-linear-gradient(transparent 0 5px, currentColor 5px 6.5px); }
  .row { display: flex; flex-wrap: wrap; gap: 5px; }
  dl { display: grid; gap: 3px; font-size: 12px; font-variant-numeric: tabular-nums; } dl div { display: flex; gap: 8px; } dt { width: 50px; flex: none; color: var(--sk-text-3); }
  .nums { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; } .nums label, .stack { display: grid; gap: 4px; font-size: 12px; color: var(--sk-text-2); }
  input { width: 100%; min-width: 0; font: 400 13px/1.3 var(--sk-font); color: var(--sk-text); background: var(--sk-raised); border: 1px solid var(--sk-hairline); border-radius: 8px; padding: 6px 7px; }
  ul { list-style: none; display: grid; gap: 6px; font-size: 12px; } li { display: flex; gap: 8px; align-items: center; justify-content: space-between; } li span { overflow-wrap: anywhere; }
  .foot { display: flex; align-items: center; justify-content: flex-end; gap: 8px; padding: 10px 14px; border-top: 1px solid var(--sk-hairline); }
  .foot button { white-space: nowrap; }
  @media (pointer: coarse) { .piece, .quiet, .chip, input, .foot .primary { min-height: 44px; } .grip::after { inset: -16px; } }
  @media (max-width: 640px) { .panel, .panel[data-side=left] { left: 12px; right: 12px; top: auto; bottom: 76px; width: auto; max-height: 42vh; } }
  @media (forced-colors: active) { .after, .before, .hover, .ghost { outline-color: Highlight; } }
`;
