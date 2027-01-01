/**
 * A short, readable path for an element: what a note calls it, and what an
 * agent searches the source for. Good enough for a person to find it; not
 * guaranteed unique (a note's own id, or its words and box, address the exact
 * one: server/target.js).
 *
 * Its own module so anything can use it without loading a whole mode
 * (edit-mode.js touches the page as it loads).
 */
import { isPrivate, publicText } from './private.js';

// Classes we add ourselves. They exist only while editing, so emitting them
// would send an agent hunting for a selector that appears nowhere in the source.
const TRANSIENT_CLASSES = new Set(["sk-editing"]);

// A transparent scene can stay above the current one in a preview. Keep
// native hit testing (including shadow DOM) unless the hit is invisible.
export function visibleTarget(hit, x, y) {
  const visible = node => node?.checkVisibility?.({ checkOpacity: true, opacityProperty: true }) !== false;
  if (!hit || visible(hit)) return hit;
  // Look where the hit was: the page cannot see into a component or a frame.
  const root = hit.getRootNode?.();
  return (root?.elementsFromPoint ? root : document).elementsFromPoint(x, y).find(visible) || null;
}

/**
 * Between a host and what is inside it: `#cart >>> button`. The host is a
 * component with an open shadow root, or a frame of this origin. A selector
 * stops at both, so the path says which one to go into first. Not CSS on
 * purpose: querySelector refuses it instead of finding a look-alike outside.
 * pickTarget (server/target.js) follows it.
 */
export const SCOPE = " >>> ";
// Attributes people put there to find an element again.
export const RECORD_KEYS = ['data-anchor','data-item-id','data-record-id','data-row-key','data-row-id','data-key','data-id','data-item','data-fig-d','data-fig-m','data-pencil-id'];
export const recordPath = (path) => typeof path === 'string' && RECORD_KEYS.some(k => path.includes('[' + k + '='));
const STABLE = ["data-testid", "data-test-id", "data-test", "data-cy", "data-qa", ...RECORD_KEYS];
// React's useId, and what is built from it: a different one on the next load.
const GENERATED = /:r[0-9a-z]*:|«r[0-9a-z]*»|_r_[0-9a-z]+_/i;
const esc = (s) => (typeof CSS === "undefined" ? String(s) : CSS.escape(s));
const tagOf = (el) => esc(el.localName || el.tagName.toLowerCase());
const isPage = (el) => el.tagName === "BODY" || el.tagName === "HTML";
const matches = (root, path) => { try { return root.querySelectorAll(path).length; } catch { return 0; } };

/** "a.cta", "button.md\:text-lg", "#hero": one element, as CSS. */
export function cssName(el) {
  if (!el || el.nodeType !== 1) return "";
  if (el.id && !GENERATED.test(el.id)) return `#${esc(el.id)}`;
  const cls = (el.getAttribute("class") || "").trim().split(/\s+/)
    .find((c) => c && !TRANSIENT_CLASSES.has(c) && !c.startsWith("sk-"));
  return tagOf(el) + (cls ? `.${esc(cls)}` : "");
}

/** What finds this element alone in its root whatever moves around it, or "". */
function anchorOf(el, root) {
  const alone = (path) => !root?.querySelectorAll || matches(root, path) === 1;
  if (el.id && !GENERATED.test(el.id) && alone(`#${esc(el.id)}`)) return `#${esc(el.id)}`;
  for (const name of /^I?FRAME$/.test(el.tagName) ? [...STABLE, "name"] : STABLE) {
    const value = el.getAttribute?.(name);
    if (!value || value.length > 80 || GENERATED.test(value)) continue;
    const path = `${tagOf(el)}[${name}=${esc(value)}]`;
    if (alone(path)) return path;
  }
  return "";
}

// A virtual row may keep its DOM id while switching records. Prefer the
// record over ids on the pool slot and its controls, even deep in a card.
function recordSelector(node, root) {
  if (!root?.querySelectorAll) return '';
  const trail = [];
  for (let el = node; el?.nodeType === 1 && !isPage(el) && trail.length <= 20; el = el.parentElement) {
    for (const key of RECORD_KEYS) {
      const value = el.getAttribute?.(key);
      if (!value || value.length > 80 || GENERATED.test(value)) continue;
      const prefix = tagOf(el) + '[' + key + '=' + esc(value) + ']';
      if (matches(root, prefix) !== 1) continue;
      const parts = [prefix];
      for (const child of trail.reverse()) {
        const tag = child.id ? tagOf(child) : cssName(child);
        const peers = [...child.parentElement.children].filter(n => n.localName === child.localName);
        parts.push(tag + (peers.length > 1 ? ':nth-of-type(' + (peers.indexOf(child)+1) + ')' : ''));
      }
      return parts.join(' > ');
    }
    trail.push(el);
  }
  return '';
}

/** The readable path inside one root. */
function localPath(node, root) {
  const record = recordSelector(node, root);
  if (record) return record;
  const parts = [];
  let el = node;
  for (let depth = 0; el && el.nodeType === 1 && depth < 4; depth++, el = el.parentElement) {
    // Stop at BODY rather than describing it — "body > " prefixes every
    // selector and distinguishes nothing.
    if (isPage(el)) break;
    const anchor = anchorOf(el, root);
    parts.unshift(anchor || cssName(el));
    if (anchor) break;
  }
  return parts.join(" > ");
}

/**
 * A path only this element has: the readable one when that is enough, else its
 * place among its siblings. A host's place is counted from both ends, so once
 * a component is added or removed it matches nothing, not the one next to it.
 */
function exactPath(node, root, host) {
  if (isPage(node)) return tagOf(node);
  const short = localPath(node, root);
  if (matches(root, short) === 1) return short;
  const parts = [];
  let el = node;
  for (; el && !isPage(el); el = el.parentElement) {
    const anchor = anchorOf(el, root);
    if (anchor) { parts.unshift(anchor); return parts.join(" > "); }
    const all = [...(el.parentElement || root).children].filter((n) => n.localName === el.localName), at = all.indexOf(el);
    parts.unshift(tagOf(el) + (all.length < 2 ? "" : `:nth-of-type(${at + 1})${host ? `:nth-last-of-type(${all.length - at})` : ""}`));
  }
  if (el) parts.unshift(tagOf(el));
  return parts.join(" > ");
}

/** The component or frame a root belongs to; null for the page itself. */
function hostOf(root) {
  if (!root || root === document) return null;
  if (root.host) return root.host;
  try { return root.defaultView?.frameElement || null; } catch { return null; }
}
const rootOf = (node) => (typeof document === "undefined" ? null : node?.getRootNode?.() || document);

/** `host >>> host >>> `, from the page down to the root this node is in. */
function scopeOf(root) {
  let scope = "";
  for (let host = hostOf(root); host; host = hostOf(root)) {
    root = rootOf(host);
    scope = exactPath(host, root, true) + SCOPE + scope;
  }
  return scope;
}

export function selectorOf(node) {
  const root = rootOf(node), scope = scopeOf(root), path = localPath(node, root);
  return scope ? scope + (path || tagOf(node)) : path;
}

/** The same, for a note that has only its path to go by (Talk): this element alone. */
export function exactSelectorOf(node) {
  const root = rootOf(node);
  return scopeOf(root) + exactPath(node, root);
}

// ---- in a frame ------------------------------------------------------------

/** Is it still on this page? An element in a frame that was removed says it is connected. */
export function onPage(el) {
  for (let n = el; n?.isConnected; n = hostOf(n.ownerDocument)) if (n.ownerDocument === document) return true;
  return false;
}

/** An element's box in this window's pixels; one in a frame measures from the frame's own corner. */
export function pageRect(el) {
  const r = el.getBoundingClientRect();
  if (el.ownerDocument === document) return r;
  if (!onPage(el)) return new DOMRect();
  let { left, top, width, height } = r;
  for (let doc = el.ownerDocument, frame; doc !== document; doc = frame.ownerDocument) {
    frame = hostOf(doc);
    const f = frame.getBoundingClientRect(), sx = f.width / frame.offsetWidth || 1, sy = f.height / frame.offsetHeight || 1;
    left = f.left + (frame.clientLeft + left) * sx; top = f.top + (frame.clientTop + top) * sy; width *= sx; height *= sy;
  }
  return new DOMRect(left, top, width, height);
}

/** Where a pointer event is in this window, wherever it was heard. */
export function pagePoint(e) {
  const doc = e.view?.document;
  if (!doc || doc === document || !hostOf(doc)) return { x: e.clientX, y: e.clientY };
  const html = doc.documentElement, own = html.getBoundingClientRect(), r = pageRect(html);
  const sx = r.width / own.width || 1, sy = r.height / own.height || 1;
  return { x: r.left + (e.clientX - own.left) * sx, y: r.top + (e.clientY - own.top) * sy };
}

/**
 * Pointer events in a frame never reach this window. Calls `on(document)` for
 * every frame of this origin, now and as they load; `on` returns its undo.
 * A frame of another origin cannot be heard or read.
 * @returns {() => void} undoes all of it
 */
export function watchFrames(on) {
  const seen = new Map();
  const enter = (frame) => {
    let doc; try { doc = frame.contentDocument; } catch { return; }
    if (!doc || seen.has(doc) || frame.closest("[data-feedback-toolbar],[data-sat-root],[data-sk-no-edit]")) return;
    const undo = on(doc);
    doc.addEventListener("load", loaded, true);
    seen.set(doc, () => { undo?.(); doc.removeEventListener("load", loaded, true); });
    look(doc);
  };
  const look = (root) => { for (const n of root.querySelectorAll("*")) { if (/^I?FRAME$/.test(n.tagName)) enter(n); else if (n.shadowRoot) look(n.shadowRoot); } };
  function loaded(e) { if (/^I?FRAME$/.test(e.target?.tagName)) enter(e.target); }
  document.addEventListener("load", loaded, true);
  look(document);
  return () => { document.removeEventListener("load", loaded, true); for (const undo of seen.values()) { try { undo(); } catch { /* the frame is gone */ } } seen.clear(); };
}

/**
 * Which of the elements its path matches this one is. Every card built from one
 * component shares a path, so a note on the second card's button read exactly
 * like a note on the first's: the agent could not tell which was meant.
 *
 * `near` is the words that set this one apart: the heading (or first words) of
 * the largest block around it that holds no other match.
 *
 * @returns {{nth: {index: number, of: number, near?: string}} | {}}  empty when the path is this element's alone
 */
export function nthOf(el, path = selectorOf(el), doc = document) {
  let list;
  // `host >>> path`: counted inside that component or frame, where it is one of several.
  const cut = path.lastIndexOf(SCOPE), root = cut < 0 ? doc : el.getRootNode();
  if (cut >= 0) path = path.slice(cut + SCOPE.length);
  try { list = Array.from(root.querySelectorAll(path)); } catch { return {}; }
  list = list.filter((n) => !n.closest?.("[data-feedback-toolbar],[data-sat-root]"));
  const index = list.indexOf(el);
  if (list.length < 2 || index < 0) return {};
  let scope = el;
  while (scope.parentElement && scope.parentElement !== doc.body && scope.parentElement.tagName !== "BODY" && list.filter((n) => scope.parentElement.contains(n)).length === 1) scope = scope.parentElement;
  const words = (s) => String(s || "").replace(/\s+/g, " ").trim().slice(0, 60);
  let near = "";
  if (scope !== el) {
    const head = scope.querySelector?.("h1,h2,h3,h4,h5,h6,legend,caption,figcaption");
    near = words(publicText(head)) || (isPrivate(scope) ? '' : words(scope.getAttribute?.("aria-label"))) || words(publicText(scope));
  }
  return { nth: { index: index + 1, of: list.length, ...(near ? { near } : {}) } };
}
