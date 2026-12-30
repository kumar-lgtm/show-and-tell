/**
 * A box drawn in Comment mode keeps its box (server/target.js has the why).
 *
 * The component calls this through a build seam (toolbar/build.mjs) when a
 * drag ends, over elements or over none it matched. Over exactly one (a poster, a
 * screenshot), the note also says which part of it the box covers and gets
 * that element's selector in place of "multi-select", so Check and --shot can
 * find it and outline the part. That is a share of the element, for drawing on
 * the page. Its share of the picture itself, which a crop makes another place,
 * goes with the note's point (picture.js).
 */
import { selectorOf, nthOf, visibleTarget } from "./selector.js";
import { lyingOver } from "./over.js";
import { drewOn, regionIn } from "./picture.js";

/** The path of an image as an agent would look for it in the source: no origin, no query. */
function assetPath(el) {
  const raw = el.currentSrc || el.src || "";
  if (!raw || raw.startsWith("data:") || raw.startsWith("blob:")) return "";
  try { return new URL(raw, location.href).pathname.slice(0, 512); } catch { return ""; }
}

const MEDIA = "img, video, canvas, svg";
const OURS = "[data-feedback-toolbar], [data-annotation-marker], [data-sat-root], [data-sat-toolbar]";
/**
 * The picture a box was drawn inside, when the drag matched no element: the
 * component leaves out anything that fills most of the window, which is every
 * full-width poster and most images on a phone.
 */
export function mediaUnder(drawn, doc = typeof document === "undefined" ? null : document) {
  if (!doc?.elementsFromPoint) return null;
  for (const el of doc.elementsFromPoint((drawn.left + drawn.right) / 2, (drawn.top + drawn.bottom) / 2)) {
    if (el.closest?.(OURS)) continue;
    const m = el.closest?.(MEDIA);
    if (!m) continue;
    const r = m.getBoundingClientRect(), slack = 4;
    if (drawn.left >= r.left - slack && drawn.right <= r.right + slack && drawn.top >= r.top - slack && drawn.bottom <= r.bottom + slack) return m;
  }
  return null;
}

/**
 * @param {{left, top, right, bottom}} drawn  the drag, in viewport pixels
 * @param {Element[]} elements                 what it landed on
 * @returns {{box: object, elementPath?: string}} fields for the pending note
 */
export function boxFor(drawn, elements, scrollY = window.scrollY) {
  const box = { x: Math.round(drawn.left), y: Math.round(drawn.top + scrollY), width: Math.round(drawn.right - drawn.left), height: Math.round(drawn.bottom - drawn.top) };
  if (!elements?.length) { const m = mediaUnder(drawn); elements = m ? [m] : []; }
  drewOn(null);
  if (elements.length !== 1) return { box };
  const el = elements[0], r = el.getBoundingClientRect();
  const selector = selectorOf(el);
  if (!selector || !r.width || !r.height) return { box };
  const pct = (v, from, size) => Math.max(0, Math.min(100, Math.round(((v - from) / size) * 100)));
  const src = el.tagName === "IMG" ? assetPath(el) : "";
  box.of = {
    selector, tag: el.tagName.toLowerCase(), ...(src ? { src } : {}),
    x0: pct(drawn.left, r.left, r.width), x1: pct(drawn.right, r.left, r.width),
    y0: pct(drawn.top, r.top, r.height), y1: pct(drawn.bottom, r.top, r.height),
  };
  drewOn(el, regionIn(el, drawn));
  return { box, elementPath: selector };
}

export function installBox() {
  // On a stopped game, also what lets clicks through (point.js).
  window.__SAT_VISIBLE_TARGET__ = (el, x, y) => lyingOver(x, y) || visibleTarget(el, x, y);
  // A click note on one of several look-alikes says which one (selector.js nthOf).
  window.__SAT_NTH__ = (el, path) => { try { return el && path ? nthOf(el, path) : {}; } catch { return {}; } };
  window.__SAT_BOX__ = (drawn, elements) => { try { return boxFor(drawn, elements); } catch { return {}; } };
}
