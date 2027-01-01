import { listenOn } from './listen.js';
import { viewport } from "./viewport.js";
import { playhead } from "./playhead.js";
import { pageKey } from "./page-key.js";
/**
 * Direct text editing for any review link.
 *
 * Annotating says "this line is wrong". Editing says "it should say this
 * instead" — which is both faster for the reviewer and unambiguous for whoever
 * acts on it. This ships in the same bundle as the toolbar so every link with
 * review enabled gets it, rather than each page hand-rolling its own.
 *
 * TWO LAYERS, and the distinction is the whole design:
 *
 *   overlay   Typing saves immediately to the link's shared KV, so the change
 *             is live for everyone and survives a reload. It is NOT in the
 *             source — it is a patch applied on top of it.
 *
 *   commit    Turns the pending diffs into `kind:"edit"` annotations. Now they
 *             are in the same queue as every other piece of feedback: an agent
 *             reads them with the feedback CLI, writes them into
 *             the source, and resolves them. The overlay then drops away
 *             because the source finally says it.
 *
 * Without the commit step an overlay is permanently load-bearing, and the first
 * republish that rewrites that sentence silently retires the edit. Commit is
 * what makes an edit durable rather than sticky.
 */

import { markChrome } from "./ui.js";
import { selectorOf, nthOf, onPage, watchFrames, SCOPE } from "./selector.js";
import { describePlace, findPlace, placeChanged, sameBlock } from "./edit-identity.js";
import { editKey, pressable } from "./edit-keys.js";
import { reviewerName, ownsNote } from "./reviewer.js";

const NS = "show-and-tell-edit_";
const PENDING = "show-and-tell-editpending_";
// A draft set aside when the page redrew its element with a different line
// (begin()): its key is the element's id, "~", and the draft's client id.
// ⚠️ scan() names the second element with the same words `<base>~2`, so a "~"
// alone does not mean set aside: the id after it has to be a draft's (a UUID).
// Read as one, a live draft on a second "Learn more" was listed twice and its
// note lost its selector (code review, 2026-12-12).
const PARKED = "~";
const PARKED_ID = /^(.+)~[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The element id a set-aside draft's id belongs to, or null when the id is an element's own. */
export const parkedOwner = (id) => PARKED_ID.exec(String(id || ""))?.[1] || null;

// Elements whose text is chrome, not content.
const SKIP_TAGS = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "INPUT", "TEXTAREA", "SELECT", "OPTION",
  "LABEL", "SVG", "PATH", "VIDEO", "AUDIO", "SOURCE", "IMG", "PICTURE", "CANVAS",
  "IFRAME", "TRACK", "OBJECT", "EMBED",
]);
// Inline formatting is part of a text leaf, not a child block.
const INLINE_OK = new Set([
  "B", "I", "EM", "STRONG", "SPAN", "A", "BR", "U", "SUB", "SUP", "MARK", "SMALL",
  "CODE", "ABBR", "TIME", "S", "DEL", "INS", "KBD", "WBR", "Q", "VAR", "SAMP", "BDI", "BDO",
]);
// Our own UI, and anything a page has explicitly fenced off.
const SKIP_ZONE = "#sat-root, [data-sat-root], .sk-edit-ui, [data-sk-no-edit]";

const collapse = (s) => (s || "").replace(/\s+/g, " ").trim();

/**
 * Parse untrusted HTML WITHOUT running it.
 *
 * `div.innerHTML = html` on a detached node still fetches `src`/`href`
 * subresources, so `<img src=x onerror=…>` fires even though nothing was ever
 * appended to the document. A `DOMParser` document is inert: no fetches, no
 * script, no event handlers. Every read of stored overlay HTML goes through it.
 */
function parseInert(html) {
  return new DOMParser().parseFromString(String(html ?? ""), "text/html");
}

/**
 * Put `html` into `node` without replacing text nodes a framework still holds.
 *
 * ⚠️ `innerHTML =` swaps every child for a new node. React (and Vue, Svelte)
 * keep references to the text nodes they rendered and update them in place, so
 * after a swap their next update writes to a detached node — invisible — and an
 * unmount calls `removeChild` on a node that is no longer a child, which throws
 * and can blank the app. A plain-text edit over a single text node is the
 * overwhelmingly common case, and for it we can change the text in place and
 * keep the node React owns. Only a genuinely structural change falls back.
 * `html` must already be sanitized (or be the page's own original markup).
 */
export function setText(node, text) {
  const only = node.childNodes.length === 1 ? node.firstChild : null;
  if (only && only.nodeType === 3) only.nodeValue = text; else node.textContent = text;
}

export function setContent(node, html) {
  if (node.innerHTML === html) return;
  const parsed = parseInert(html).body;
  const only = node.childNodes.length === 1 ? node.firstChild : null;
  if (only && only.nodeType === 3 && parsed.childNodes.length === 1 && parsed.firstChild.nodeType === 3) {
    only.nodeValue = parsed.firstChild.nodeValue;
    return;
  }
  node.innerHTML = html;
}

// Web, mail and phone links, and any address inside the site. A colon ahead of the
// first / ? or # makes a scheme, and no other scheme may be there.
const safeUrl = (v) => /^(?:https?:|mailto:|tel:)/i.test(v) || !/^[^/?#]*:/.test(v);

/** Change an element's words and keep the links and emphasis in it, when one piece of text holds the whole change. */
function reword(node, text) {
  const pieces = [], walker = document.createTreeWalker(node, 4);
  for (let t = walker.nextNode(); t; t = walker.nextNode()) pieces.push(t);
  const raw = pieces.map((t) => t.data).join(""), now = collapse(text);
  // As it reads, and where each character of that is in the source: hand-written HTML wraps its lines.
  let was = ""; const from = [], to = [];
  for (const m of raw.trimEnd().matchAll(/\s+|\S/g)) { if (!was && /\s/.test(m[0])) continue; was += /\s/.test(m[0]) ? " " : m[0]; from.push(m.index); to.push(m.index + m[0].length); }
  if (pieces.length < 2 || !was) return setText(node, text);
  let a = 0, b = 0; const most = Math.min(was.length, now.length);
  while (a < most && was[a] === now[a]) a++;
  while (b < most - a && was[was.length - 1 - b] === now[now.length - 1 - b]) b++;
  const start = a < was.length - b ? from[a] : a ? to[a - 1] : from[0], end = a < was.length - b ? to[was.length - b - 1] : start;
  let at = 0;
  for (const t of pieces) {
    const stop = at + t.data.length;
    if (start >= at && end <= stop) { t.data = t.data.slice(0, start - at) + now.slice(a, now.length - b) + t.data.slice(end - at); return; }
    at = stop;
  }
  setText(node, text);
}
/** A stored draft carries words and a few safe attributes. What else the page gave its own links (a target, an id, data-*) goes back on. */
function restoreAttributes(node, original) {
  const own = [...parseInert(original).body.querySelectorAll("*")], used = new Set();
  for (const el of node.querySelectorAll("*")) {
    const same = own.filter((o) => !used.has(o) && o.tagName === el.tagName);
    const from = same.find((o) => o.getAttribute("href") === el.getAttribute("href") && o.textContent === el.textContent) || same.find((o) => o.getAttribute("href") === el.getAttribute("href"));
    if (!from) continue;
    used.add(from);
    for (const { name, value } of from.attributes) if (!el.hasAttribute(name)) el.setAttribute(name, value);
  }
}

// What the sanitizer may keep. Deliberately a SUPERSET of `INLINE_OK`, and
// deliberately tuned against what is actually in the store rather than guessed:
// a survey of the 34 live overlays found `b`/`span`/`br` plus one `<font>`, and
// the attributes `class` ×6, `color` ×1, `style` ×1. Dropping those would have
// silently restyled three overlays on a widely viewed client page.
//
// `font` is here because contenteditable EMITS it: changing a colour in a
// browser's rich-text editor produces `<font color=…>`, not a styled span. It
// carries no script surface.
const SAFE_TAGS = new Set([...INLINE_OK, "FONT"]);
// Inert everywhere: none of these load a resource or run code.
const SAFE_ATTRS = new Set(["class", "title", "lang", "dir"]);
const SAFE_TAG_ATTRS = { A: ["href"], FONT: ["color", "face", "size"] };
// `style` is kept but property-filtered. Arbitrary CSS cannot execute script in
// any current browser, but it can absolutely position an element over the page,
// so only text-presentation properties survive.
const SAFE_CSS_PROPS = new Set([
  "color", "background-color", "font-weight", "font-style", "font-size",
  "font-family", "text-decoration", "text-transform", "letter-spacing",
]);

function safeStyle(value) {
  return String(value || "")
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .filter((d) => {
      const prop = d.slice(0, d.indexOf(":")).trim().toLowerCase();
      if (!SAFE_CSS_PROPS.has(prop)) return false;
      // `url(…)` fetches, and `expression(…)` is legacy IE script. Neither has
      // any business in a text edit.
      return !/url\s*\(|expression\s*\(/i.test(d);
    })
    .join("; ");
}

/**
 * Reduce untrusted HTML to the inline formatting an edit is allowed to carry.
 *
 * An overlay arrives from the link's SHARED store, so it is written by whoever
 * holds the link — not necessarily by the person about to see it. `wear`
 * assigns it to `innerHTML`, which makes any viewer's stored string executable in
 * every other viewer's browser (`<img src=x onerror=…>`; `<script>` is inert via
 * innerHTML but nothing else is). The share-link origin is shared by every link,
 * and the owner's `sk_admin` session cookie is `Path=/` and same-site, so a
 * payload that ran here could call the admin API as the owner.
 *
 * So: keep text, keep `INLINE_OK` tags, drop every attribute except a
 * scheme-checked `href` on `<a>`. That is exactly the surface `isTextLeaf`
 * already says an editable leaf may contain, so nothing legitimate is lost.
 */
function sanitizeInline(html) {
  const doc = parseInert(html);
  const walk = (src, dest) => {
    for (const node of [...src.childNodes]) {
      if (node.nodeType === 3) {
        dest.appendChild(document.createTextNode(node.nodeValue));
        continue;
      }
      if (node.nodeType !== 1) continue;           // comments, PIs — drop
      if (!SAFE_TAGS.has(node.tagName)) {
        // Unwrap rather than delete: the words inside were the edit.
        walk(node, dest);
        continue;
      }
      const el = document.createElement(node.tagName.toLowerCase());
      const allowed = SAFE_TAG_ATTRS[node.tagName] || [];
      for (const attr of [...node.attributes]) {
        const name = attr.name.toLowerCase();
        // Every `on*` handler is excluded by construction: the allowlists below
        // never contain one, so this is a default-deny, not a blocklist.
        if (name === "style") {
          const style = safeStyle(attr.value);
          if (style) el.setAttribute("style", style);
        } else if (name === "href") {
          if (allowed.includes("href") && safeUrl(attr.value.trim())) {
            el.setAttribute("href", attr.value.trim());
          }
        } else if (SAFE_ATTRS.has(name) || allowed.includes(name)) {
          el.setAttribute(name, attr.value);
        }
      }
      walk(node, el);
      dest.appendChild(el);
    }
  };
  const out = document.createElement("div");
  walk(doc.body, out);
  return out.innerHTML;
}

/** An element's words as they read: a line break parts two words. */
function said(node) {
  if (!node.querySelector("br")) return collapse(node.textContent);
  let out = "";
  const walker = document.createTreeWalker(node, 5);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) out += n.nodeType === 3 ? n.data : n.tagName === "BR" ? " " : "";
  return collapse(out);
}
const textOf = (html) => said(parseInert(html).body);
/** Line breaks between words. One at the very end is the editor's own. */
/** Markup as it reads, whatever order its attributes are in. */
function canonical(html) {
  const body = parseInert(sanitizeInline(html)).body;
  for (const el of body.querySelectorAll("*")) { const own = [...el.attributes].sort((a, b) => (a.name < b.name ? -1 : 1)); for (const a of own) el.removeAttribute(a.name); for (const a of own) el.setAttribute(a.name, a.value); }
  // A browser leaves a break, or a hard space, at the end of a line you have deleted back to. Neither shows.
  return body.innerHTML.replace(/(?:\s|&nbsp;|<br[^>]*>)+$/, "").trim();
}
/** Has a line break gone in, come out or moved? Each is known by the words before it or after it. 0 for no. */
function breakChange(was, html) {
  const places = (h) => { const parts = withBreaks(h).split("\u23ce").map((p) => collapse(p).split(" ").filter(Boolean).length), all = parts.reduce((n, p) => n + p, 0); let at = 0; return parts.slice(0, -1).map((p) => [at += p, all - at]); };
  const a = places(was), b = places(html), diff = breaksIn(html) - breaksIn(was);
  return diff || (b.some(([before, after]) => !a.some(([x, y]) => x === before || y === after)) ? b.length : 0);
}
const breaksIn = (html) => { const body = parseInert(html).body; return [...body.querySelectorAll("br")].filter((br) => { const r = br.ownerDocument.createRange(); r.setStartAfter(br); r.setEndAfter(body.lastChild); return collapse(r.toString()); }).length; };
/** The words with their line breaks shown, for the note. */
function withBreaks(html) { const body = parseInert(html).body; for (const br of body.querySelectorAll("br")) br.replaceWith(" \u23ce "); return collapse(body.textContent).replace(/( \u23ce)+$/, ""); }

/**
 * Content-derived id.
 *
 * A positional id ("the 427th text node") breaks the moment anything above it
 * changes — every later id shifts by one and each stored edit silently
 * reattaches to a different sentence. Hashing WHERE the text lives plus the
 * text ITSELF means an edit stays bound to its own line no matter what else
 * moves. Rewriting that line at source legitimately changes the id, which
 * retires the stale edit instead of misplacing it.
 */
function hashText(s) {
  let h = 0x811c9dc5; // FNV-1a, 32-bit
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
  }
  return ("0000000" + h.toString(16)).slice(-8);
}

/** Nearest stable landmark, so identical boilerplate in two sections cannot collide. */
function scopeOf(node) {
  const anchored = node.closest("[data-anchor]");
  if (anchored) return anchored.getAttribute("data-anchor");
  const identified = node.closest("[id]");
  if (identified) return identified.id;
  const section = node.closest("section, article, main, header, footer, nav, aside");
  return section ? section.tagName.toLowerCase() : "page";
}

/**
 * Run `fn` once the page's framework has hydrated.
 *
 * ⚠️ The scan writes `data-sk-edit` onto the page's elements and an overlay
 * rewrites their text. Done before React hydrates server-rendered markup (a
 * Next.js app in dev hydrates well after our bundle starts), every load threw
 * a hydration mismatch. Nothing exposes "hydrated", so wait for `load`, two
 * frames and an idle slot: hydration is scheduled work that finishes before
 * the browser next goes idle.
 */
function afterHydration(fn) {
  const idle = () => (typeof requestIdleCallback === "function" ? requestIdleCallback(() => fn(), { timeout: 2000 }) : setTimeout(fn, 200));
  const frames = () => requestAnimationFrame(() => requestAnimationFrame(idle));
  if (document.readyState === "complete") frames(); else addEventListener("load", frames, { once: true });
}

function isTextLeaf(node) {
  if (!collapse(node.textContent)) return false;
  for (const child of node.children) if (!INLINE_OK.has(child.tagName)) return false;
  return true;
}

/**
 * A flex or grid row of inline items (a nav: wordmark, statement, CTA) is
 * separate pieces of copy, not one run of text: each child is the leaf, or one
 * edit captures all three glued together and can't be found in the source.
 */
function isRowOfPieces(node) {
  if (node.children.length < 2 || ownText(node)) return false;
  let display = "";
  try { display = getComputedStyle(node).display || ""; } catch { /* detached */ }
  if (!/flex|grid/.test(display)) return false;
  return Array.from(node.children).filter((c) => collapse(c.textContent)).length > 1;
}

/** Does the element carry any text directly (not only inside its children)? */
function ownText(node) {
  for (const c of node.childNodes) if (c.nodeType === 3 && collapse(c.nodeValue)) return true;
  return false;
}

export function createEditMode({ endpoint, sessionId, context, onCommitted, integrated = false }) {
  let page = pageKey();
  let scope = `${page}:${viewport().name}:`;
  const originals = new Map(); // id -> original innerHTML
  const sources = new Map();   // id -> the original's words
  const bySource = new Map();  // words -> the elements whose original says them
  const starts = new Map();    // id -> what was true when the reviewer started this edit (begin)
  const nodes = new Map();     // id -> element
  const counters = new Map();  // base id -> the last ~n given out
  const seen = new Set();      // drafts that have been on their element since this page loaded
  const homes = new Map();     // draft id -> WeakRef of the element it was last on
  let active = false;
  let lent = false; // still on, but the page has its clicks and text while Space is held (keyboard.js)
  let ui = null;
  const attached = new WeakSet();
  let controlsAttached = false;

  // ---- storage (rides the KV bridge: any `show-and-tell-*` key mirrors server-side)
  const standing = new Map(); // unplaced draft id -> placementOf, until the page or a draft changes
  const put = (k, v) => { standing.clear(); try { localStorage.setItem(k, v); } catch { /* quota/private mode */ } };
  const get = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const drop = (k) => { standing.clear(); try { localStorage.removeItem(k); } catch { /* ignore */ } };

  // Until the page has hydrated, edit mode touches nothing on it (see
  // afterHydration). After that it scans only when there is a reason to:
  // text edit is on, or this page and viewport have saved overlays to restore.
  let hydrated = false;
  function overlaysHere() {
    const prefix = `${NS}${hashText(scope)}-`;
    try {
      for (let i = 0; i < localStorage.length; i++) if (localStorage.key(i)?.startsWith(prefix)) return true;
    } catch { /* private mode */ }
    return false;
  }
  const shouldScan = () => hydrated && (active || overlaysHere());

  const record = (id) => { try { return JSON.parse(get(NS + id) || "null"); } catch { return null; } };
  const isParked = (id) => parkedOwner(id) !== null;
  /** Ids of the drafts stored for this page and breakpoint, whoever wrote them. */
  function stored() {
    const prefix = `${NS}${hashText(scope)}-`, ids = [];
    try {
      for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k?.startsWith(prefix)) ids.push(k.slice(NS.length)); }
    } catch { /* private mode */ }
    return ids;
  }

  // ---- which element is which ---------------------------------------------
  const tagged = (node) => { const id = node.getAttribute("data-sk-edit"); return id && nodes.get(id) === node ? id : null; };
  /** An element's own words, without the draft shown over them. */
  const source = (node) => { const id = tagged(node); return id ? sources.get(id) : said(node); };
  const saying = (text) => [...(bySource.get(text) || [])];
  function unlist(id, node) {
    const said = bySource.get(sources.get(id));
    if (said?.delete(node) && !said.size) bySource.delete(sources.get(id));
  }
  function setOriginal(id, node, html = node.innerHTML, text = said(node)) {
    unlist(id, node);
    originals.set(id, html); sources.set(id, text);
    if (!bySource.has(text)) bySource.set(text, new Set());
    bySource.get(text).add(node);
  }
  function untag(node) { node.removeAttribute("data-sk-edit"); node.removeAttribute("contenteditable"); }
  /** Let go of an element. Its draft stays stored, and finds its place again or is listed without one. */
  function forget(id, { restore = false } = {}) {
    const node = nodes.get(id), rec = record(id);
    unlist(id, node);
    // Frameworks reuse elements (a kept-alive tab, a pooled row): it must not come back wearing the draft.
    if (rec && restore) setContent(node, originals.get(id));
    nodes.delete(id); originals.delete(id); sources.delete(id); starts.delete(id);
    counters.delete(id.replace(/~\d+$/, ""));
    untag(node);
  }
  function forgetGone(root) {
    let gone = 0;
    for (const node of [root, ...root.querySelectorAll("[data-sk-edit]")]) {
      const id = tagged(node);
      if (id && !node.isConnected) { forget(id, { restore: true }); gone++; }
    }
    return gone;
  }

  /** Can this element's text be edited, and is it not already? `fresh`: those found in this pass. */
  function qualifies(node, fresh) {
    if (tagged(node)) return false;
    const stale = node.getAttribute("data-sk-edit");
    if (stale) {
      // A copy of one of ours (cloneNode, or innerHTML the app had kept): it
      // carries our marks, and perhaps a draft's words as if the page said them.
      const rec = record(stale);
      untag(node);
      if (typeof rec?.from === "string" && said(node) === textOf(rec.html)) setText(node, rec.from);
    }
    if (node.isContentEditable || node.closest("[contenteditable=true]")) return false;
    if (SKIP_TAGS.has(node.tagName)) return false;
    if (node.closest(SKIP_ZONE)) return false;
    if (!isTextLeaf(node)) return false;
    // Outer elements are looked at first; never nest an editable inside an editable.
    if (node.parentElement?.closest("[data-sk-edit]")) return false;
    for (let p = node; INLINE_OK.has(p.tagName) && (p = p.parentElement);) if (fresh.has(p)) return false;
    // A row of pieces splits into its children, unless an overlay or draft was
    // saved on the whole row before rows split: keep that one editable as it was.
    return !(isRowOfPieces(node) && get(NS + baseOf(node)) == null);
  }
  // A frame shares the review, but an identical headline in its parent must
  // never inherit a draft. Keep existing top-level draft IDs unchanged.
  const framePath = (node) => node.ownerDocument === document ? "" : selectorOf(node).split(SCOPE).slice(0, -1).join(SCOPE);
  const baseOf = (node) => `${hashText(scope)}-${scopeOf(node)}-${hashText(collapse(node.textContent))}`;

  function tag(id, node) {
    node.setAttribute("data-sk-edit", id);
    nodes.set(id, node); setOriginal(id, node);
    if (active && !lent) { node.setAttribute("contenteditable", "true"); node.spellcheck = false; }
    listen(node);
  }

  /**
   * Put stored drafts back on their elements, then name the elements left over.
   *
   * ⚠️ An element nothing matched never takes an id that has a draft stored
   * under it. Ids used to be handed out in document order, so after a list was
   * sorted the first "Learn more" got the second one's draft.
   *
   * ⚠️ A record can be anyone's: every one is sanitized on the way in, since
   * this runs for every viewer over a store any link-holder can write.
   */
  let waiting = new Set(); // the words of the drafts without an element
  function settle(fresh = new Set()) {
    standing.clear();
    let changed = 0;
    for (const node of fresh) { const text = said(node); if (!bySource.has(text)) bySource.set(text, new Set()); bySource.get(text).add(node); }
    const ids = stored();
    for (const id of ids) {
      if (nodes.has(id) || isParked(id)) continue;
      const rec = record(id);
      if (typeof rec?.html !== "string") continue;
      const { node } = locateDraft(id, rec);
      if (!node) continue;
      const other = tagged(node);
      if (other && record(other)) continue; // another draft has it
      if (other) forget(other);
      fresh.delete(node);
      wear(id, node, rec);
      changed++;
    }
    waiting = new Set();
    for (const id of ids) if (!nodes.has(id) && !isParked(id)) waiting.add(record(id)?.from);
    const taken = new Set(ids);
    for (const node of fresh) {
      const base = baseOf(node);
      let n = counters.get(base) || 0, id;
      do { n++; id = n === 1 ? base : `${base}~${n}`; } while (nodes.has(id) || taken.has(id));
      counters.set(base, n);
      tag(id, node);
    }
    return changed > 0 || (waiting.size > 0 && fresh.size > 0);
  }
  function wear(id, node, rec) {
    tag(id, node);
    seen.add(id); homes.set(id, new WeakRef(node));
    setContent(node, sanitizeInline(rec.html)); restoreAttributes(node, originals.get(id));
  }
  /** Where a stored draft goes: `node` when that is certain, and the elements it could be. */
  function locateDraft(id, rec) {
    if (rec.place && typeof rec.from === "string") {
      const frame = (rec.place.at?.path || "").split(SCOPE).slice(0, -1).join(SCOPE);
      return findPlace(rec.place, saying(rec.from).filter(n => framePath(n) === frame), source, { last: homes.get(id)?.deref(), untouched: !seen.has(id) });
    }
    // Saved before drafts kept their place: only its words and landmark, so only a sole match will do.
    const base = id.replace(/~\d+$/, "");
    const options = [];
    for (const list of typeof rec.from === "string" ? [bySource.get(rec.from) || []] : bySource.values()) {
      for (const n of list) if (n.ownerDocument === document && `${hashText(scope)}-${scopeOf(n)}-${hashText(source(n))}` === base) options.push(n);
    }
    return { node: options.length === 1 && base === id ? options[0] : null, options };
  }

  // ---- keeping up with the page ---------------------------------------------
  // Only what changed is looked at. A clock that ticks used to cost a walk of the whole body each frame.
  let complete = false;   // every editable element on the page is known
  let busy = false;
  const queue = { roots: new Set(), touched: new Set(), gone: 0 };
  const clearQueue = () => { queue.roots.clear(); queue.touched.clear(); queue.gone = 0; };

  /** Walk the whole page. When a mode opens or the page is new; never for a change on it. */
  function scan() {
    pruneFrames();
    clearQueue();
    for (const [id, node] of [...nodes]) if (onPage(node)) relabelled(node); else forget(id, { restore: true });
    clearQueue(); // the walk below covers what that let go of
    const fresh = new Set();
    for (const doc of documents) {
      for (const node of doc.body.querySelectorAll("*")) if (qualifies(node, fresh)) fresh.add(node);
    }
    complete = true;
    return settle(fresh);
  }

  /** The page changed the words of an element we know. Returns true when a draft may have to move. */
  function relabelled(node) {
    const id = tagged(node), here = node.ownerDocument.activeElement;
    if (here === node || node.contains(here)) return false; // the reviewer is typing
    // Filled with blocks since ("Loading…", then the app): its pieces are the lines now.
    if ([...node.children].some((c) => !INLINE_OK.has(c.tagName))) { forget(id); queue.roots.add(node); return true; }
    const live = said(node), rec = record(id);
    if (!rec) { if (live !== sources.get(id)) setOriginal(id, node); return waiting.has(live); }
    if (live === sources.get(id) || live === rec.from || live === textOf(sanitizeInline(rec.html))) return false;
    // A film's caption: one element, many lines, and the draft stays with it (begin()).
    if (rec.playhead || playhead(node)) return false;
    // A pooled row now shows another row: the draft waits for its own to come back.
    forget(id); queue.roots.add(node);
    return true;
  }

  /** A card reused for another item keeps the draft's words when both say "Learn more". */
  function leftItsItem(changed) {
    let left = 0;
    for (const id of stored()) {
      const node = nodes.get(id), rec = node && record(id);
      if (!rec?.place || rec.playhead) continue;
      let around = node.parentElement;
      for (let d = 1; around && d < (rec.place.items.at(-1)?.depth || 1); d++) around = around.parentElement;
      if (!around || !changed.some((n) => around.contains(n) || n.contains(node))) continue;
      if (sameBlock(rec.place, node, source)) continue;
      forget(id, { restore: true }); queue.roots.add(node); left++;
    }
    return left;
  }

  /** `later`: asked for in the middle of something else (a panel drawing its rows), so say what changed after it. */
  function catchUp(later = true) {
    if (busy) return;
    const tell = () => { if (later) queueMicrotask(refresh); else refresh(); };
    busy = true;
    try {
      note(observer.takeRecords());
      if (!shouldScan()) { clearQueue(); return; }
      if (!complete) { if (scan()) tell(); return; }
      if (!queue.roots.size && !queue.touched.size && !queue.gone) return;
      standing.clear();
      const fresh = new Set(), add = (node) => { if (qualifies(node, fresh)) fresh.add(node); };
      const changed = [...queue.touched, ...queue.roots].filter((n) => n.isConnected);
      const gone = queue.gone, drafted = stored().filter((id) => nodes.has(id));
      let again = gone > 0;
      for (const target of queue.touched) {
        if (!onPage(target)) continue;
        const known = target.closest("[data-sk-edit]");
        if (known && tagged(known)) { if (relabelled(known)) again = true; continue; }
        // Text arriving in <p><span></span></p> makes the paragraph the line.
        const chain = [target];
        while (INLINE_OK.has(chain[0].tagName) && chain[0].parentElement) chain.unshift(chain[0].parentElement);
        chain.forEach(add);
      }
      if (leftItsItem(changed)) again = true;
      for (const root of queue.roots) {
        if (!onPage(root)) continue;
        let inside = false;
        for (let p = root.parentElement; p && !inside; p = p.parentElement) inside = queue.roots.has(p);
        if (inside) continue; // its ancestor's walk covers it
        add(root);
        for (const node of root.querySelectorAll("*")) add(node);
      }
      clearQueue();
      if (!fresh.size && !again) return;
      const moved = settle(fresh);
      if (moved || (gone && waiting.size) || drafted.some((id) => !nodes.has(id))) tell();
    } finally { busy = false; }
  }
  function note(records) {
    for (const r of records) {
      const target = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (!target || target.closest(SKIP_ZONE)) continue;
      if (documents.size > 1 && r.removedNodes.length && [...documents].some(doc => doc !== document && !onPage(doc.body))) complete = false;
      queue.touched.add(target);
      for (const n of r.addedNodes) if (n.nodeType === 1) queue.roots.add(n);
      for (const n of r.removedNodes) if (n.nodeType === 1 && !n.isConnected) queue.gone += forgetGone(n);
    }
  }

  // ---- drafts ---------------------------------------------------------------
  /**
   * Where a draft stands:
   *   placed     on its element
   *   away       its element isn't on the page now (a virtual row, another cue),
   *              but the reviewer edited it here, so the note can still be sent
   *   ambiguous  several elements could be it
   *   stale      its place is here, and says something else now
   *   missing    from an earlier visit, and nothing here is it
   * The last three are `unplaced`: listed, never shown on an element, never sent.
   * Null: a draft from before places were kept, whose line is gone; retired, as ever.
   */
  function placementOf(id, rec) {
    const { options } = locateDraft(id, rec);
    if (options.length) return { placement: "ambiguous", options };
    if (rec.playhead) return { placement: "away", options };
    if (rec.place && placeChanged(rec.place, rec.from, saying, source)) return { placement: "stale", options };
    if (seen.has(id)) return { placement: "away", options };
    return rec.place ? { placement: "missing", options } : null;
  }

  function pendingEdits() {
    catchUp();
    if (!complete) return []; // the page has not been read yet
    const placed = [], rest = [];
    // Only what is stored is an edit. ⚠️ Text the app changes itself (a counter,
    // a clock, data arriving) has no record, so it never reads as a draft.
    for (const id of stored()) {
      const rec = record(id);
      // Overlays ride the shared KV, so another reviewer's draft is applied on
      // this page too. It is theirs to commit, not a draft of mine: listing it
      // here put it in my count and committed it under my name on Send.
      if (typeof rec?.html !== "string" || !mineRec(rec)) continue;
      const node = nodes.get(id) || null, to = textOf(sanitizeInline(rec.html));
      const from = typeof rec.from === "string" ? rec.from : sources.get(id) || "";
      const parked = isParked(id);
      if (from === to && !rec.breaks) { if (parked) drop(NS + id); continue; }
      // Set aside by begin(): a line of a film, sent with its own moment.
      const where = parked ? { placement: "away", options: [] } : node ? { placement: "placed", options: [] } : standing.has(id) ? standing.get(id) : placementOf(id, rec);
      if (!node) standing.set(id, where);
      if (!where) continue;
      const items = rec.place?.items || [];
      (node ? placed : rest).push({
        id, from, to, node, ...(rec.breaks ? { breaks: rec.breaks, shown: withBreaks(sanitizeInline(rec.html)) } : {}), ...(node ? {} : { rec }),
        annotationId: get(PENDING + id), dirty: rec.submittedTo !== to || (rec.submittedBreaks || 0) !== (rec.breaks || 0) || (!!rec.breaks && !!rec.submittedHtml && withBreaks(rec.submittedHtml) !== withBreaks(rec.html)),
        placement: where.placement, unplaced: /^(ambiguous|stale|missing)$/.test(where.placement), options: where.options.length,
        near: items[0]?.name || rec.place?.heading || rec.place?.at?.nth?.near || "",
      });
    }
    placed.sort((a, b) => (a.node.compareDocumentPosition(b.node) & 4 ? -1 : 1));
    return [...placed, ...rest.sort((a, b) => (a.rec.ts || 0) - (b.rec.ts || 0))];
  }

  /**
   * The reviewer is about to change this element's text. On a film one element
   * shows many strings over time (a caption), so "before" is what it shows NOW
   * and the moment is NOW, not when the element was first seen or first edited.
   * A draft of mine whose words the page has since redrawn away is a different
   * edit: start a new one rather than carry its old FROM and time (QA,
   * 2026-11-13: an edit at 12.09 s went out as cap-2 at 1.99 s, and `apply`
   * would have rewritten the wrong caption).
   */
  function begin(node) {
    catchUp();
    const id = tagged(node);
    if (!id) return;
    const rec = record(id);
    // Carrying on with a draft that is still on screen.
    if (rec && rec.html === sanitizeInline(node.innerHTML)) return;
    const mine = rec && mineRec(rec);
    // The page put the same line back (a loop, a re-render): still that edit.
    if (mine && typeof rec.from === "string" && rec.from === textOf(node.innerHTML)) return;
    if (mine) {
      // A different line now. An unsent draft is set aside under its own key,
      // still sent on Save with its own FROM and moment; a sent one is already
      // a note on the server. Either way this element starts a new edit.
      if (!get(PENDING + id)) {
        // The id after the "~" has to read as a draft's (PARKED_ID), whatever the record says.
        const draftId = PARKED_ID.test(`x${PARKED}${rec.clientId}`) ? rec.clientId : crypto.randomUUID();
        put(NS + id + PARKED + draftId, JSON.stringify({
          ...rec, from: typeof rec.from === "string" ? rec.from : textOf(originals.get(id) || ""),
          element: node.tagName.toLowerCase(), elementPath: selectorOf(node),
        }));
      }
      drop(NS + id); drop(PENDING + id);
    }
    // Another reviewer's record is left alone (save() makes this a new edit of mine),
    // but this edit's before and moment are still now.
    setOriginal(id, node);
    starts.set(id, startOf(node));
  }
  /**
   * What the reviewer is looking at as an edit starts: the film's moment, what
   * sets this element apart, and the state of the page. Read once, now: by the
   * time it is sent the menu is closed and the list is in another order.
   */
  function startOf(node) {
    const at = playhead(node), text = source(node);
    let seenAs;
    try { seenAs = context?.({ edit: { from: text }, elementPath: selectorOf(node) }, node); } catch { /* never in the way of typing */ }
    return { ...(at ? { playhead: at } : {}), place: describePlace(node, saying(text).filter(n => n.ownerDocument === node.ownerDocument), source), ...(seenAs ? { context: seenAs } : {}) };
  }

  // Signed drafts belong to this reviewer. Older unsigned drafts use their
  // remembered client ID. Legacy records predating that ID stay editable.
  function mineRec(rec) {
    if (!rec || (!rec.reviewer && !rec.own)) return true;
    return ownsNote({ reviewer: rec.reviewer, clientId: rec.clientId });
  }

  // Lines a share visitor had written in. Undo can bring their words back after the draft is gone.
  const theirs = new Set();
  // Lines typed back to how they were after their edit was saved: that note now asks for nothing.
  const back = new Set();
  /** Withdraw those notes, as All text does. One the server can't take now is tried again later. */
  async function takeBack() {
    for (const id of [...back]) {
      const note = get(PENDING + id);
      if (!note || record(id)) { back.delete(id); continue; }
      const name = reviewerName();
      let r; try { r = await fetch(`${endpoint}/annotations/${encodeURIComponent(note)}${name ? `?reviewer=${encodeURIComponent(name)}` : ""}`, { method: "DELETE" }); } catch { r = { ok: false, status: 0 }; }
      if (r.status === 403) { back.delete(id); continue; } // not mine after all
      if (!r.ok && r.status !== 404 && r.status !== 409) { window.__SAT_REVIEW__?.say?.("This line is back to how it was, but its saved edit could not be withdrawn yet."); return; }
      if (record(id)) continue; // changed again meanwhile: it is a new edit
      back.delete(id); drop(PENDING + id); refresh();
      if (r.ok) window.__SAT_REVIEW__?.say?.("Saved edit withdrawn. This line is back to how it was.");
      document.dispatchEvent(new CustomEvent("show-and-tell:annotations-refresh"));
    }
  }
  function save(node) {
    const id = tagged(node);
    if (!id) return;
    try { if (JSON.parse(get(NS + id) || "null")?.html === sanitizeInline(node.innerHTML)) return; } catch {}
    // Typing a line back to its original is a revert, not an edit — clear the
    // record rather than storing one that says "no change", which is
    // indistinguishable from a real edit in the store.
    // The same words with their breaks where they were is how it was, whatever spaces deleting left: the
    // list of edits goes by the words too, and one that isn't listed must not stay with the agent.
    const was = record(id)?.from ?? sources.get(id);
    if (node.innerHTML === originals.get(id) || canonical(node.innerHTML) === canonical(originals.get(id)) || (said(node) === was && !breakChange(originals.get(id), node.innerHTML))) {
      if (record(id)?.viaShare) theirs.add(id);
      if (get(PENDING + id) && mineRec(record(id))) back.add(id); // somebody else's saved edit is theirs to withdraw
      drop(NS + id);
    } else {
      // Sanitized on write as well as on read: a contenteditable accepts a rich
      // paste, so this is also where a payload lands without anyone crafting one.
      // Belt and braces — the read side is the security boundary, since a record
      // can be POSTed straight to `__kv` without passing through here at all.
      let prior = JSON.parse(get(NS + id) || "{}");
      // Rewriting a line another reviewer changed makes it a new edit of mine:
      // their committed note keeps their wording, and mine gets its own id
      // rather than PATCHing theirs.
      if (!mineRec(prior)) { drop(PENDING + id); prior = prior.viaShare ? { viaShare: true } : {}; } // added to, their words are still theirs
      if (theirs.has(id)) prior.viaShare = true;
      const reviewer = reviewerName();
      const clientId = prior.clientId || crypto.randomUUID();
      const start = starts.get(id) || (prior.place ? {} : startOf(node));
      const at = prior.playhead || start.playhead, seenAs = prior.context || start.context;
      // FROM travels with the draft: after a reload the element can show another line (a caption cue).
      const from = typeof prior.from === "string" ? prior.from : sources.get(id);
      seen.add(id); homes.set(id, new WeakRef(node));
      put(NS + id, JSON.stringify({ ...prior, id, clientId, reviewer, ...(at ? { playhead: at } : {}), place: prior.place || start.place, ...(seenAs ? { context: seenAs } : {}), from, html: sanitizeInline(node.innerHTML), breaks: breakChange(originals.get(id), node.innerHTML), ts: Date.now() }));
      back.delete(id);
    }
    refresh();
  }

  // ---- commit ------------------------------------------------------------
  let committing = false;
  async function commit(onlyId) {
    if (committing) return { count: 0 };
    committing = true;
    try { await takeBack(); return await send(onlyId); } finally { committing = false; }
  }
  async function send(onlyId) {
    let edits = pendingEdits().filter(e => !onlyId || e.id === onlyId);
    // A draft whose element is in doubt would send the agent to the wrong line. It waits for the reviewer.
    const held = edits.filter((e) => e.unplaced && (!e.annotationId || e.dirty)).length;
    // One already sent, and not on the page to describe again, has nothing new to say.
    edits = edits.filter((e) => !e.unplaced && (e.node || e.dirty || !e.annotationId));
    if (!edits.length || !endpoint || !sessionId) return { count: 0, ...(held ? { held } : {}) };
    const reviewer = reviewerName();
    if (reviewer) {
      // Recheck ownership before upgrading a legacy unsigned draft.
      edits = edits.filter((edit) => mineRec(record(edit.id)));
      // Drafts typed before there was a name are signed now, so they stay this
      // reviewer's on every browser the shared store carries them to.
      for (const edit of edits) {
        const rec = record(edit.id);
        if (rec && !rec.reviewer) { const { own, ...rest } = rec; put(NS + edit.id, JSON.stringify({ ...rest, reviewer })); }
      }
      if (!edits.length) { refresh(); return { count: 0, ...(held ? { held } : {}) }; }
    }

    // Described before the first request: the page can redraw while one is on its way.
    const batchSession = sessionId;
    const notes = edits.map((edit) => {
      const rec = record(edit.id) || {}, at = rec.place?.at;
      return { edit, body: {
        id: rec.clientId || crypto.randomUUID(),
        kind: "edit",
        viewport: viewport(),
        // The page as it was when the edit started (startOf).
        reviewContext: context ? rec.context || context({ edit }, edit.node) : undefined,
        // Where the film was when this text was first edited (playhead.js).
        playhead: rec.playhead || (edit.node ? playhead(edit.node) : undefined),
        url: location.href,
        comment: `Change to: "${edit.shown || edit.to}"`,
        element: edit.node ? edit.node.tagName.toLowerCase() : rec.element || at?.element || "",
        elementPath: edit.node ? selectorOf(edit.node) : rec.elementPath || at?.path || "",
        intent: "edit",
        // The diff is the payload an agent acts on. `from` matters as much
        // as `to`: it is how the right line gets found in source when the
        // selector is ambiguous.
        edit: { id: edit.id, from: edit.from, to: edit.to, breaks: edit.breaks || 0 },
        // One of several with the same path (a button on every card): which one.
        ...(edit.node ? nthOf(edit.node) : at?.nth ? { nth: at.nth } : {}),
        ...(reviewer ? { reviewer } : {}),
        ...(rec.viaShare ? { viaShare: true } : {}), // typed by someone on a share link (server/app.js)
      } };
    });
    const saved = [];
    let sent = 0, failed = 0;
    for (const { edit, body } of notes) {
      // Already committed and awaiting an agent? Don't queue it twice.
      const previous = get(PENDING + edit.id);
      try {
        const res = await fetch(previous ? `${endpoint}/annotations/${previous}` : `${endpoint}/sessions/${batchSession}/annotations`, {
          method: previous ? "PATCH" : "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        });
        if (res.ok) {
          const ann = await res.json();
          saved.push(ann);
          put(PENDING + edit.id, ann.id);
          const rec = record(edit.id) || {};
          put(NS + edit.id, JSON.stringify({ ...rec, submittedTo: edit.to, submittedHtml: rec.html, submittedBreaks: edit.breaks || 0 }));
          sent++;
        } else failed++;
      } catch { failed++; /* offline — the overlay is still saved, commit can be retried */ }
    }
    refresh();
    if (sent) document.dispatchEvent(new CustomEvent("show-and-tell:annotations-refresh"));
    onCommitted?.(sent);
    // `edits` includes lines already committed, which are re-saved here. So a
    // count can match the number of drafts while a draft failed: say so outright.
    return { count: sent, failed, saved, ...(held ? { held } : {}) };
  }

  /**
   * An agent resolved a committed edit, meaning the source now says it.
   * Drop the overlay so the page stops patching text that already matches —
   * otherwise every committed edit stays a permanent patch forever.
   */
  function clearCommitted(annotationId, status = "resolved") {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(PENDING)) continue;
      if (get(key) !== annotationId) continue;
      const id = key.slice(PENDING.length);
      const was = record(id);
      drop(key);
      drop(NS + id);
      const node = nodes.get(id);
      // Leave the visible text as-is: the source agrees with it now, and
      // reverting on screen would look like the change was rejected.
      if (node && status === "dismissed") setContent(node, originals.get(id));
      else if (node) setOriginal(id, node);
      if (status === "resolved" && was) renamed(was.from, textOf(sanitizeInline(was.html)));
      refresh();
      return true;
    }
    return false;
  }

  /** The source now says `to`. A draft placed by its card's heading must know the card by its new one. */
  function renamed(from, to) {
    if (!from || !to || from === to) return;
    let any = false;
    for (const id of stored()) {
      const rec = record(id), place = rec?.place;
      if (!place || !mineRec(rec) || !(place.heading === from || place.items.some((i) => i.name === from))) continue;
      const items = place.items.map((i) => (i.name === from ? { ...i, name: to } : i));
      put(NS + id, JSON.stringify({ ...rec, place: { ...place, items, heading: place.heading === from ? to : place.heading } }));
      any = true;
    }
    if (any && complete) settle();
  }

  // ---- UI ----------------------------------------------------------------
  /**
   * Bottom-LEFT, and always present.
   *
   * Two things were wrong before. There was no visible way to start editing at
   * all — only `window.__SAT_EDIT__.toggle()` — so the feature shipped
   * invisible unless you knew the JS API. And the bar was bottom-centre, which
   * on a phone lands on top of the feedback toolbar's own button.
   *
   * The launcher and the bar are the same element in two states, so there is
   * never more than one control in the corner: collapsed it says "Edit text",
   * expanded it carries the count, Commit and Done. The feedback toolbar owns
   * bottom-right, the countdown owns top-left, this owns bottom-left.
   */
  function buildUi() {
    const host = document.createElement("div");
    host.className = "sk-edit-ui";
    host.setAttribute("data-sk-no-edit", "");
    // Chrome, not content — without this the toolbar's crosshair lands on our own
    // pill and a click annotates the Commit button. This host does not go through
    // `createHost`, so it has to say so itself.
    markChrome(host);
    // `open` so a test or a host page can drive it; style isolation is the same.
    const root = host.attachShadow({ mode: "open" });
    root.innerHTML = `
      <style>
        :host { all: initial; }
        .bar { position: fixed; left: 16px; bottom: 16px; z-index: 2147483645;
          display: flex; align-items: center; gap: 9px;
          font: 500 13px/1.3 "ST Sans", "DM Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
          padding: 9px 14px; border-radius: 999px; background: rgba(29,26,47,.96);
          color: #FFF4E0; border: 1px solid rgba(255,244,224,.16);
          box-shadow: 0 6px 22px rgba(0,0,0,.32); backdrop-filter: blur(8px);
          max-width: calc(100vw - 32px); }
        .bar.idle { cursor: pointer; }
        .bar.idle:hover { background: rgba(42,38,64,.98); }
        button { font: inherit; font-weight: 600; cursor: pointer; border-radius: 999px;
          border: 1px solid rgba(255,255,255,.2); background: transparent; color: inherit;
          padding: 6px 13px; white-space: nowrap; }
        button:hover { background: rgba(255,255,255,.12); }
        button:focus-visible { outline: 2px solid #FFC72C; outline-offset: 2px; }
        .go { background: #FF5436; color: #1D1A2F; border-color: #FF5436; }
        .go:hover { background: #FF6A4F; }
        .go[disabled] { opacity: .4; cursor: default; background: transparent;
          color: #FFF4E0; border-color: rgba(255,244,224,.2); }
        .n { opacity: .7; font-variant-numeric: tabular-nums; white-space: nowrap; }
        .ok { color: #86efac; }
        .pen { opacity: .9; }
        /* Editing needs the room; idle does not. */
        .live { display: none; gap: 9px; align-items: center; }
        .bar.on .live { display: flex; }
        .bar.on .idle-label { display: none; }
        @media (max-width: 460px) {
          .bar { left: 12px; bottom: 12px; padding: 8px 12px; font-size: 12.5px; }
          button { padding: 6px 11px; }
        }
      </style>
      <div class="bar idle" id="bar">
        <span class="idle-label"><span class="pen">✎</span> Edit text</span>
        <span class="live">
          <span class="n" id="count">Edit mode</span>
          <button class="go" id="commit" disabled>Save</button>
          <button id="done">Done</button>
        </span>
      </div>`;
    document.body.appendChild(host);

    const bar = root.getElementById("bar");
    const countEl = root.getElementById("count");
    const commitEl = root.getElementById("commit");

    // Collapsed, the whole pill is the button.
    bar.addEventListener("click", (e) => {
      if (active) return;                       // expanded: inner controls own it
      e.stopPropagation();
      toggle(true);
    });
    root.getElementById("done").addEventListener("click", (e) => { e.stopPropagation(); toggle(false); });
    commitEl.addEventListener("click", async (e) => {
      e.stopPropagation();
      commitEl.disabled = true;
      commitEl.textContent = "Saving…";
      const { count } = await commit();
      commitEl.textContent = "Save";
      countEl.innerHTML = count
        ? `<span class="ok">✓ ${count} saved</span>`
        : "Edit mode";
      setTimeout(refresh, 2600);
    });

    return { host, root, bar, countEl, commitEl };
  }

  function refresh() {
    document.dispatchEvent(new CustomEvent("show-and-tell:edit-change"));
    if (!ui) return;
    const edits = pendingEdits();
    const lost = edits.filter((e) => e.unplaced).length;
    const uncommitted = edits.filter((e) => !e.unplaced && !get(PENDING + e.id));
    ui.commitEl.disabled = uncommitted.length === 0;
    if (!ui.countEl.querySelector(".ok")) {
      const waiting = edits.length - uncommitted.length - lost;
      ui.countEl.textContent = edits.length === 0
        ? "Edit mode"
        : `${uncommitted.length} to save${waiting ? ` · ${waiting} awaiting agent` : ""}${lost ? ` · ${lost} not placed` : ""}`;
    }
  }

  function paintEditable() {
    const on = active && !lent;
    for (const doc of documents) doc.body.classList.toggle("sk-editing", on);
    for (const node of nodes.values()) {
      if (on) node.setAttribute("contenteditable", "true"); else node.removeAttribute("contenteditable");
      node.spellcheck = false;
    }
  }
  /** Give the page back for a moment, drafts and panel untouched, or take it again. */
  function lend(on) {
    if (lent === (on = !!on && active)) return;
    lent = on;
    paintEditable();
  }

  function toggle(on) {
    lent = false;
    if (!on) stopPicking?.(null);
    active = on === undefined ? !active : on;
    if (!active) takeBack();
    // The reviewer switched it on, so the page is interactive: hydrated.
    if (active) hydrated = true;
    // The name is asked for when the first edit is saved (commit), as it is
    // after a first comment. Asking here put the cursor in the name field the
    // moment the mode opened, so the next N, V or D was typed into it.
    if (active) { scan(); attach(); }
    paintEditable();
    if (!ui && !integrated) ui = buildUi();
    if (!ui) { refresh(); return; }
    // The launcher never hides — it is the only way back in.
    ui.bar.classList.toggle("on", active);
    ui.bar.classList.toggle("idle", !active);
    refresh();
  }

  function attach() {
    if (controlsAttached) return;
    controlsAttached = true;
    for (const doc of documents) attachTo(doc);
  }
  function attachTo(doc) {
    // The one accent, #FF5436, at the alphas the indigo had (UX review 4, N8).
    // A ring only. A tint replaces the element's own background, and white text
    // on a dark button went white on white while it was being edited.
    // Keep the highlight instantaneous. A transition on the edited node
    // becomes part of getAnimations() and cannot replay on a clean page.
    const style = doc.createElement("style");
    style.textContent = `
      body.sk-editing [data-sk-edit] { border-radius: 5px; cursor: text; user-select: text; -webkit-user-select: text;
        box-shadow: 0 0 0 1px rgba(255,84,54,.28); }
      body.sk-editing [data-sk-edit]:hover { box-shadow: 0 0 0 2px rgba(255,84,54,.5); }
      body.sk-editing [data-sk-edit]:focus { outline: none; box-shadow: 0 0 0 2px rgba(255,84,54,.9); }`;
    doc.head.appendChild(style);

    // A deck can advance on pointerdown, before the caret or click exists.
    // Leave native selection, focus, scrolling and touch editing intact, but
    // don't deliver the editing gesture to the stage behind the text.
    const block = (e) => {
      if (!active || lent || !e.isTrusted || e.button > 0) return;
      const t = e.composedPath()[0];
      if (!t?.closest || e.composedPath().some(n => n?.matches?.(SKIP_ZONE + ",[data-feedback-toolbar],[data-review-interactive]"))) return;
      const line = t.closest("[data-sk-edit]");
      if (!line && (!integrated || t.closest("input,select,textarea,[contenteditable=true]"))) return;
      e.stopPropagation();
      if (e.type === "click" && (!line || t.closest("a,button,summary,label"))) e.preventDefault();
      // Safari gives a button no focus when it is pressed: the typing went to the toolbar's shortcuts.
      if (e.type === "click" && line && line.getRootNode().activeElement !== line && !line.contains(line.getRootNode().activeElement)) {
        // (Nor from focus(), until it has a tabindex. It keeps that only while it is being edited.)
        if (!line.hasAttribute("tabindex")) { line.setAttribute("tabindex", "0"); line.addEventListener("blur", () => line.removeAttribute("tabindex"), { once: true }); }
        line.focus({ preventScroll: true });
        const at = line.ownerDocument.caretRangeFromPoint?.(e.clientX, e.clientY), sel = line.ownerDocument.defaultView.getSelection();
        if (at && line.contains(at.startContainer)) { sel.removeAllRanges(); sel.addRange(at); } else sel.selectAllChildren(line), sel.collapseToEnd();
      }
    };
    for (const type of ["pointerdown", "pointerup", "touchstart", "touchend", "mousedown", "mouseup", "click", "dblclick"]) {
      listenOn(doc.defaultView, type, block, { capture: true, passive: type.startsWith("touch") });
    }
  }

  // When the review guard is present it dispatches here before the event
  // reaches project handlers. Standalone use still has the node listeners.
  function handleKey(e, node) {
    if (!active || e.isComposing || e.keyCode === 229) return;
    if (e.type === "keyup") {
      if ((e.key === " " || e.code === "Space") && pressable(node)) e.preventDefault();
      return;
    }
    if (e.type !== "keydown") return;
    const act = editKey(e, node);
    if (!act) return;
    e.preventDefault();
    if (act === "commit") { node.blur(); return; }
    begin(node);
    try { node.ownerDocument.execCommand("insertText", false, " "); } catch { /* older engines */ }
  }
  function listen(node) {
    if (attached.has(node)) return;
    attached.add(node);
    // ⚠️ Only what the reviewer TYPED is saved. `blur` used to save
    // unconditionally, with editing on or off, so on an app that relabels
    // its own controls ("Re-render 0" → "1") focusing a button and clicking
    // away stored the app's change as the reviewer's edit.
    let typed = false;
    // A host may have its own inline editor. Bubbling focusout can make it
    // commit a review draft into the live deck and re-render unrelated rows.
    for (const type of ["beforeinput", "input", "focusout", "paste"]) {
      node.addEventListener(type, e => { if (active && !lent && tagged(node)) e.stopPropagation(); });
    }
    node.addEventListener("beforeinput", () => { if (active) begin(node); });
    node.addEventListener("input", () => { if (!active) return; typed = true; save(node); });
    // Every keystroke is saved already. While it had focus the page may have
    // written over it: that is the page's text, so look again rather than save it.
    node.addEventListener("blur", () => { if (typed) { typed = false; queue.touched.add(node); follow(); takeBack(); } });
    // Enter is done, and Space types a space even in a button (edit-keys.js).
    node.addEventListener("keydown", (e) => handleKey(e, node));
    node.addEventListener("keyup", (e) => handleKey(e, node));
    // Paste as plain text: pasting rich HTML into a line destroys the markup
    // the id was derived from, and the edit stops matching anything.
    node.addEventListener("paste", (e) => {
      e.preventDefault();
      const t = (e.clipboardData || window.clipboardData).getData("text/plain");
      if (active) begin(node); // execCommand fires no beforeinput
      try { node.ownerDocument.execCommand("insertText", false, t); } catch { /* older engines */ }
    });
  }

  afterHydration(() => {
    hydrated = true;
    if (!shouldScan()) return;
    scan(); attach();
    refresh();
  });
  // Runs whether or not editing is on. ⚠️ It used to return early when inactive,
  // so on an app that renders (a SPA route, a hot reload, a lazy section) a
  // committed-but-unresolved edit simply never came back until the reviewer
  // toggled editing — the overlay looked lost. Idle, it is throttled: a page
  // with a ticking clock mutates every frame.
  let rescanQueued = false;
  const observer = new MutationObserver(records => {
    // Nothing to keep up with. What is missed now is found by the walk when a mode opens.
    if (!shouldScan()) { complete = false; clearQueue(); return; }
    note(records);
    if (!complete || queue.roots.size || queue.touched.size || queue.gone) follow();
  });
  function follow() {
    if (rescanQueued) return;
    rescanQueued = true;
    const run = () => { rescanQueued = false; catchUp(false); };
    if (active) requestAnimationFrame(run); else setTimeout(run, 250);
  }
  const documents = new Set([document]);
  const observe = (doc) => observer.observe(doc.body, { childList: true, subtree: true, characterData: true,
    attributeFilter: ['id', 'data-anchor', 'data-id', 'data-key', 'data-item', 'data-item-id',
      'data-row-id', 'data-record-id', 'data-slug', 'data-sku', 'data-testid', 'data-test', 'data-cy'] });
  observe(document);
  document.addEventListener('show-and-tell:body', () => { observer.disconnect(); for (const doc of documents) observe(doc); complete = false; if (active) for (const doc of documents) doc.body.classList.add('sk-editing'); follow(); });
  function pruneFrames() {
    let removed = false;
    for (const doc of documents) if (doc !== document && !onPage(doc.body)) {
      documents.delete(doc); removed = true;
    }
    if (removed) {
      observer.disconnect();
      for (const doc of documents) observe(doc);
    }
  }
  // Only pages sharing this setup's loader join its inline editor. Independent
  // embeds and the viewport simulator can have their own editing sessions.
  if (window.__SAT_SETUP__) watchFrames(doc => {
    if (!doc.body || !doc.defaultView?.__SAT_SETUP__ || doc.defaultView.__SAT_EDIT__ || documents.has(doc)) return;
    documents.add(doc); observe(doc);
    if (controlsAttached) attachTo(doc);
    if (active) doc.body.classList.add("sk-editing");
    complete = false;
    if (shouldScan()) follow();
  });
  // Show the launcher immediately. Building it lazily on first toggle is what
  // made the feature invisible: there was nothing to click to cause the toggle.
  ui = integrated ? null : buildUi();
  refresh();

  // A new page (client-side route) or a new breakpoint is a new edit scope:
  // put the old scope's text back, then pick up whatever this one has saved.
  window.addEventListener('resize', rescope);
  document.addEventListener('show-and-tell:route', rescope);
  function rescope() {
    const nextScope = `${pageKey()}:${viewport().name}:`;
    if (nextScope === scope) return;
    if (pageKey() !== page) { page = pageKey(); seen.clear(); homes.clear(); } // another page: its drafts start over, as on a load
    for (const [id,node] of nodes) {
      // Put back only what an overlay changed. ⚠️ Restoring every tagged node wrote a
      // stale innerHTML copy over markup the app had re-rendered since the scan (a
      // React switch whose aria-pressed had flipped): the copy looked right and was
      // dead, so on a Storybook host the Make | Library switch stopped responding
      // after the first route change.
      const rec = record(id);
      if (rec && said(node) === textOf(sanitizeInline(rec.html))) setContent(node, originals.get(id));
      untag(node);
    }
    nodes.clear(); originals.clear(); sources.clear(); bySource.clear(); starts.clear(); counters.clear();
    scope = nextScope; complete = false; observer.takeRecords(); clearQueue();
    if (shouldScan()) { scan(); attach(); }
    refresh();
  }
  function discardDraft(id) {
    const before=get(NS+id), rec=record(id), node=nodes.get(id), here=scope;
    if(!before||!rec||!mineRec(rec)||!reject(id))return;
    const after=get(NS+id), html=node?.innerHTML;
    window.__SAT_REVIEW__?.offerUndo('Draft removed',()=>{
      if(here!==scope||get(NS+id)!==after||!mineRec(rec)||node!==nodes.get(id)||
         node && (!node.isConnected||node.innerHTML!==html))throw Error();
      put(NS+id,before);
      if(node){setContent(node,sanitizeInline(rec.html));restoreAttributes(node,originals.get(id));}
      refresh();
    });
  }
  function reject(id) {
    if (get(PENDING + id)) {
      const rec = JSON.parse(get(NS + id) || "{}");
      if (typeof rec.submittedTo !== "string") return false;
      const node = nodes.get(id);
      if (node) { if (rec.submittedHtml) { setContent(node, sanitizeInline(rec.submittedHtml)); restoreAttributes(node, originals.get(id)); } else reword(node, rec.submittedTo); save(node); return true; }
      // Not on screen (another breakpoint's scope): put the stored draft back
      // to the sent wording, so the sent note stays and the revision goes.
      // It crashed on the missing node, and the revision stayed queued.
      rewrite(id, rec, rec.submittedTo);
      refresh(); return true;
    }
    const node = nodes.get(id);
    if (node) setContent(node, originals.get(id));
    drop(NS + id); refresh(); return true;
  }
  /** Change a draft that is on no element. */
  function rewrite(id, rec, text) {
    const holder = document.createElement("div"); holder.textContent = text;
    put(NS + id, JSON.stringify({ ...rec, html: sanitizeInline(holder.innerHTML), ts: Date.now() }));
  }
  function revise(id, text, submitted = false) {
    const node = nodes.get(id);
    if (!node) {
      const rec = record(id);
      if (!rec || !mineRec(rec)) return;
      rewrite(id, rec, text); if (submitted) sentAs(id, text); refresh();
      return;
    }
    if (!record(id)) begin(node);
    // Use textContent for reviewer strings; never inject untrusted markup.
    reword(node, text); save(node);
    if (submitted) sentAs(id, text);
  }
  /** The note has these words now: discarding a later draft comes back to them, markup and breaks included. */
  function sentAs(id, text) {
    const rec = record(id);
    if (rec) put(NS + id, JSON.stringify({ ...rec, submittedTo: text, submittedHtml: rec.html, submittedBreaks: rec.breaks || 0 }));
  }
  /**
   * A draft made from outside: the agent's suggested text, accepted from the
   * critique panel (show-and-tell.pen 9.2). The same record typing would save,
   * so it sits in Edit text drafts, can still be changed, and goes out on Send.
   * `el` is the element the suggestion targets: a text leaf itself, or one
   * holding exactly one. Returns the draft's id (reject(id) takes it back), or
   * null when the element has no single line of text to put it in.
   */
  function draftText(el, text) {
    if (!el?.isConnected || typeof text !== "string" || el.closest(SKIP_ZONE)) return null;
    hydrated = true;
    scan(); attach();
    const node = lineOf(el);
    if (!node) return null;
    begin(node);
    reword(node, text); save(node);
    return tagged(node);
  }
  /** The one line of text an element is or holds, or null. */
  function lineOf(el) {
    if (tagged(el)) return el;
    const inner = [...el.querySelectorAll("[data-sk-edit]")].filter(tagged);
    return inner.length === 1 ? inner[0] : null;
  }

  // ---- a draft without a place: the reviewer says where it goes ----------------
  /** The elements an unplaced draft could be, to point at. */
  function candidates(id) {
    catchUp();
    const rec = record(id);
    return rec && !nodes.has(id) && !isParked(id) ? locateDraft(id, rec).options : [];
  }
  /**
   * Put a draft of mine on the element the reviewer chose. When that element
   * says something else than the draft was written over, what it says is the new
   * FROM: the choice is theirs. False when it has no single line, or has a draft.
   */
  function place(id, el) {
    if (!el?.isConnected || el.closest(SKIP_ZONE)) return false;
    hydrated = true;
    if (complete) catchUp(); else scan();
    const rec = record(id), node = lineOf(el) || (el.closest("[data-sk-edit]") && lineOf(el.closest("[data-sk-edit]")));
    if (!rec || isParked(id) || !mineRec(rec) || !node) return false;
    const other = tagged(node);
    if (nodes.has(id)) return other === id; // it has its place
    if (record(other) || source(node) === textOf(sanitizeInline(rec.html))) return false;
    const { playhead: before, place: was, context: then, element, elementPath, ...rest } = rec;
    const next = { ...rest, from: source(node), ...startOf(node), ts: Date.now() };
    put(NS + id, JSON.stringify(next));
    forget(other);
    wear(id, node, next);
    attach(); refresh();
    return true;
  }
  /** The next press on the page places the draft; Escape gives up. Resolves to whether it was placed. */
  let stopPicking = null;
  function reselect(id) {
    stopPicking?.(false);
    return new Promise((resolve) => {
      const swallow = (e) => { if (e.target?.closest?.(`${SKIP_ZONE}, [data-feedback-toolbar]`)) return false; e.preventDefault(); e.stopImmediatePropagation(); return true; };
      const views = [...documents].map(doc => doc.defaultView).filter(Boolean);
      const done = (ok) => {
        for (const view of views) for (const [type, fn] of events) view.removeEventListener(type, fn, true);
        stopPicking = null; resolve(ok);
      };
      const click = (e) => { if (swallow(e)) done(place(id, e.target)); };
      const key = (e) => { if (e.key !== "Escape") return; e.preventDefault(); e.stopImmediatePropagation(); done(null); };
      const events = [["mousedown", swallow], ["click", click], ["keydown", key]];
      for (const view of views) for (const [type, fn] of events) listenOn(view, type, fn, true);
      stopPicking = done;
    });
  }
  /**
   * Take back a draft by id, at any breakpoint, but only one that is this
   * reviewer's and still says `text` (critique.js Undo). Drafts ride the
   * shared KV, so the record for an id can be another reviewer's who typed
   * the same words; and the edit view lists only the breakpoint on screen,
   * so this reads the stored record, not pendingEdits(). Returns true when
   * the draft was taken back.
   */
  function withdrawDraft(id, text) {
    let rec = null;
    try { rec = JSON.parse(get(NS + id) || "null"); } catch { return false; }
    if (!rec || !mineRec(rec)) return false;
    const norm = (t) => String(t ?? "").replace(/\s+/g, " ").trim();
    if (norm(textOf(rec.html || "")) !== norm(text)) return false;
    return reject(id);
  }
  // A client-side route moves the reviewer onto another page's session; commits
  // must follow them there rather than land on the page they started on.
  function setSession(id) { if (id && id !== sessionId) { stopPicking?.(null); sessionId = id; } }
  /**
   * Drop overlays whose committed note is closed or gone on the server.
   *
   * Clear all now tombstones a note (status "dismissed") rather than deleting
   * the row, and a note removed or closed while this tab was away sent it no
   * stream frame, so an overlay could keep patching the page forever. Called
   * with the COMPLETE map of id -> status the link holds; never a partial one.
   * Missing or dismissed puts the original text back; resolved keeps the new
   * text, since the source now says it.
   */
  function reconcile(statuses) {
    let dropped = 0;
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(PENDING)) continue;
      const annotationId = get(key);
      if (!annotationId) continue;
      const status = statuses.has(annotationId) ? statuses.get(annotationId) : "dismissed";
      if ((status === "dismissed" || status === "resolved") && clearCommitted(annotationId, status)) dropped++;
    }
    return dropped;
  }
  return { toggle, lend, commit, pendingEdits, clearCommitted, reject, discardDraft, withdrawDraft, revise, draftText, setSession, reconcile, candidates, place, reselect, handleKey,
    get cancelPlacement() { return stopPicking; }, get active() { return active; }, rescan: () => { scan(); attach(); } };
}
