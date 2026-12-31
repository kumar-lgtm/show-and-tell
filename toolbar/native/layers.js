/**
 * Everything a press could have been about: what lies under it, front to back,
 * and what holds it.
 *
 * A press lands on the front layer, and that is often an empty one stretched
 * over the picture the reviewer means. Read once, when the reviewer asks to change
 * targets, in the note or while pointing (Tab, Alt and the wheel). Hovering and ordinary comments need only the element and its parents.
 */
import { pageRect } from '../selector.js';
import { CHROME } from './hooks.js';
import { ladder, outside, startOn } from './target.js';
import { hasParts, partsAt } from '../surface.js';
import { addPicturePoint } from '../point.js';

const MOST = 12, SWEEP = 6000;
const DRAWN = 'canvas,video,img,svg,iframe,object,embed,audio,input,textarea,select,button,hr,progress,meter';
const tagOf = (el) => String(el.localName || '').toLowerCase();
const seen = (el) => el.checkVisibility?.({ checkOpacity: true, opacityProperty: true, checkVisibilityCSS: true, visibilityProperty: true }) !== false;
const over = (r, x, y) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
const holds = (a, el) => { for (let n = outside(el); n; n = outside(n)) if (n === a) return true; return false; };

/** A place in this window, in the pixels of a frame's own document (the way back from pagePoint). */
function pointInside(doc, x, y) {
  const html = doc.documentElement, own = html.getBoundingClientRect(), r = pageRect(html);
  return { x: own.left + (x - r.left) / (r.width / own.width || 1), y: own.top + (y - r.top) / (r.height / own.height || 1) };
}
/** Nothing of its own to see: an empty layer, or a box that only makes room. */
function blank(el) {
  if (el.shadowRoot || el.matches(DRAWN) || el.querySelector(DRAWN) || el.textContent.trim()) return false;
  const view = el.ownerDocument.defaultView, s = view.getComputedStyle(el), none = (c) => c === 'transparent' || /^rgba\(.*, 0\)$/.test(c);
  return none(s.backgroundColor) && s.backgroundImage === 'none' && s.boxShadow === 'none'
    && !['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(s['border' + side + 'Width']) > 0 && !none(s['border' + side + 'Color']))
    && ['::before', '::after'].every((p) => /^(none|normal)$/.test(view.getComputedStyle(el, p).content));
}
/** Cut off at this place by something around it that clips? */
function clipped(el, x, y) {
  const view = el.ownerDocument.defaultView;
  for (let n = el.parentElement; n && !/^(html|body)$/.test(tagOf(n)); n = n.parentElement) {
    if (view.getComputedStyle(n).overflow !== 'visible' && !over(n.getBoundingClientRect(), x, y)) return true;
  }
  return false;
}
/** What lets clicks through is not reported under a place, and a reviewer sees it all the same. */
function through(root, x, y) {
  const found = [], walk = root.ownerDocument || root;
  const nodes = walk.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
  for (let i = 0; i < SWEEP; i++) {
    const el = nodes.nextNode();
    if (!el) break;
    if (!over(el.getBoundingClientRect(), x, y) || el.ownerDocument.defaultView.getComputedStyle(el).pointerEvents !== 'none') continue;
    if (!el.closest(CHROME) && !el.ownerSVGElement && seen(el) && !clipped(el, x, y)) found.push(el);
  }
  return found;
}

/** Front to back in one root, into its components and the frames of this origin. */
function stack(root, x, y, top) {
  const out = [];
  for (const el of root.elementsFromPoint(x, y)) {
    // A component's root also answers with what is around it: that is its host's to list.
    if (el.getRootNode() !== root || el.closest(CHROME) || !seen(el)) continue;
    let doc = null; try { doc = /^i?frame$/.test(tagOf(el)) && el.contentDocument; } catch { /* another origin */ }
    if (doc?.documentElement) { const p = pointInside(doc, top.x, top.y); out.push(...stack(doc, p.x, p.y, top)); }
    else if (el.shadowRoot) out.push(...stack(el.shadowRoot, x, y, top));
    out.push(el);
  }
  for (const el of through(root, x, y)) if (!out.includes(el)) insert(out, el);
  return out;
}
/** Behind the last thing it holds, or in front when it holds none of them. */
function insert(list, el) { list.splice(list.findLastIndex((n) => holds(el, n)) + 1, 0, el); }

/**
 * @param {Element[]} steps  the ladder of the element pressed, from where the note starts
 * @param {{x, y}} place     where in this window it was pressed
 */
export function layersAt(steps, place) {
  const ladders = new Map([[steps[0], steps]]);
  // A part of an icon is the icon, and the page's own <html> is no choice at all.
  const list = stack(document, place.x, place.y, place).filter((el) => {
    if (steps.includes(el)) return true;
    if (blank(el)) return false;
    const own = ladder(el);
    ladders.set(el, own);
    return own[0] === el && startOn(own) === 0;
  });
  for (const el of steps) if (!list.includes(el)) insert(list, el);
  // A bare wrapper drawn exactly over what it holds is not a step out, so not a choice either.
  for (const [el, own] of ladders) for (let i = list.length; i--;) if (holds(list[i], el) && !own.includes(list[i])) list.splice(i, 1);
  // Too many to choose from: the wide ones at the back go first, never the pressed one or the page.
  while (list.length > MOST) list.splice(list.findLastIndex((n, i) => i < list.length - 1 && n !== steps[0]), 1);
  return list;
}

/** The layers with the parts of each picture in front of it. `partsIn(el)` reads a picture other than the pressed one. */
export function withParts(layers, objects, partsIn) {
  return layers.flatMap((el) => (el === objects[0]?.canvas ? [...objects, el] : [...partsIn(el), el]));
}
/**
 * The same list for a place that is only pointed at. The note opened from it
 * gets these very entries, so what was outlined is what it is about.
 * @returns {{list, at, objects, behind}}  `at` is what a plain click would choose
 */
export function hoverLayers(el, spot, place) {
  const steps = ladder(el), start = startOn(steps), behind = new Map();
  if (!steps.length) return null;
  const objects = partsAt(el, spot.points.get(el));
  const list = withParts(layersAt(steps.slice(start), place), objects, (n) => {
    if (!hasParts(n)) return [];
    addPicturePoint(spot, n, place);
    const inside = partsAt(n, spot.points.get(n));
    if (inside.length) behind.set(n, inside);
    return inside;
  });
  return { list, at: Math.max(0, list.indexOf(objects[0] || steps[start])), objects, behind };
}
