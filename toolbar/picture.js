/**
 * Where a place on the page is inside a picture.
 *
 * A video, an image or a canvas rarely fills its element edge to edge:
 * `object-fit: cover` trims it, `contain` leaves bars, `object-position` slides
 * it, and padding, a border or a turned parent move it again. A share of the
 * element says where to draw on the page (`display`). A share of the picture's
 * own pixels says where to look in the file (`x`, `y`). They are kept apart.
 */
import { lyingOver } from './over.js';

export const PICTURE = 'video, canvas, img, svg';
export const OURS = '[data-feedback-toolbar],[data-sat-root],[data-sat-toolbar],[data-annotation-marker],[data-annotation-popup],#sat-root';

const px = (v) => parseFloat(v) || 0;
const above = (n) => n.parentElement || n.getRootNode?.().host || null; // not `instanceof ShadowRoot`: a frame has its own
export const upFrom = above;

/** What the transforms on it and around it do to a length: a 2×2 matrix, or null for a 3D one. */
function turned(el) {
  let m = new DOMMatrix();
  for (let n = el; n; n = above(n)) {
    const s = getComputedStyle(n), parts = [];
    if (s.rotate && s.rotate !== 'none') { if (!/^-?[\d.e-]+deg$/.test(s.rotate)) return null; parts.push(`rotate(${s.rotate})`); }
    if (s.scale && s.scale !== 'none') { const k = s.scale.split(' '); if (k.length > 2) return null; parts.push(`scale(${k.join(',')})`); }
    if (s.transform && s.transform !== 'none') parts.push(s.transform);
    if (parts.length) m = new DOMMatrix(parts.join(' ')).multiply(m);
  }
  return m.is2D ? { a: m.a, b: m.b, c: m.c, d: m.d } : null;
}

/** One half of a computed object-position ("50%", "10px", "calc(100% - 10px)") as an offset in the room left over. */
const offsetIn = (value, room) => [...value.matchAll(/([+-]?)\s*([\d.]+)(%|px)/g)].reduce((sum, [, sign, n, unit]) => sum + (sign === '-' ? -1 : 1) * (unit === '%' ? n / 100 * room : Number(n)), 0);
const halves = (value) => value.match(/calc\([^)]*\)|\S+/g) || ['50%', '50%'];

/**
 * A function from a place on the page to a place in `el`'s picture, both in
 * percent; `source` is the picture's own size. Null when it can't be told
 * (turned in 3D), so nothing is claimed.
 */
function mapper(el) {
  const r = el.getBoundingClientRect(), s = getComputedStyle(el);
  if (!r.width || !r.height) return null;
  const edge = (side) => px(s['border' + side + 'Width']) + px(s['padding' + side]);
  const [left, top, right, bottom] = ['Left', 'Top', 'Right', 'Bottom'].map(edge), inner = s.boxSizing !== 'border-box';
  let w = px(s.width) + (inner ? left + right : 0), h = px(s.height) + (inner ? top + bottom : 0), m = turned(el);
  if (!m) return null;
  if (!w || !h) { w = r.width; h = r.height; m = { a: 1, b: 0, c: 0, d: 1 }; }
  // The box these add up to is the box on the page. When it is not (zoom), a straight one can still be scaled.
  const near = (a, b) => Math.abs(a - b) <= Math.max(1, b * 0.02);
  if (!near(Math.abs(m.a) * w + Math.abs(m.c) * h, r.width) || !near(Math.abs(m.b) * w + Math.abs(m.d) * h, r.height)) {
    if (Math.abs(m.b) > 1e-6 || Math.abs(m.c) > 1e-6) return null;
    m = { a: Math.sign(m.a) * r.width / w, b: 0, c: 0, d: Math.sign(m.d) * r.height / h };
  }
  const det = m.a * m.d - m.b * m.c;
  if (!det) return null;
  const cw = w - left - right, ch = h - top - bottom;
  if (cw <= 0 || ch <= 0) return null;
  const canvas = el.localName === 'canvas';
  const nw = el.videoWidth || el.naturalWidth || (canvas ? el.width : 0), nh = el.videoHeight || el.naturalHeight || (canvas ? el.height : 0);
  let pw = cw, ph = ch;
  if (nw && nh && s.objectFit !== 'fill') {
    const least = Math.min(cw / nw, ch / nh), k = { contain: least, cover: Math.max(cw / nw, ch / nh), none: 1, 'scale-down': Math.min(1, least) }[s.objectFit];
    if (k) { pw = nw * k; ph = nh * k; }
  }
  const [ox, oy] = halves(s.objectPosition || ''), x0 = left + offsetIn(ox, cw - pw), y0 = top + offsetIn(oy, ch - ph);
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  return {
    // Inverse of at(): project a point in a moving canvas to its element box.
    display(u, v) {
      const x = x0 + u * pw - w / 2, y = y0 + v * ph - h / 2;
      return [0.5 + (m.a * x + m.c * y) / r.width, 0.5 + (m.b * x + m.d * y) / r.height];
    },
    at(x, y) {
      // Back through the transforms, from the middle: it stays the middle through all of them.
      const dx = x - cx, dy = y - cy, lx = (m.d * dx - m.c * dy) / det + w / 2, ly = (m.a * dy - m.b * dx) / det + h / 2;
      return { x: ((lx - x0) / pw) * 100, y: ((ly - y0) / ph) * 100 };
    },
    ...(nw && nh ? { source: { width: nw, height: nh } } : {}),
  };
}

/** The place in `el`'s picture, and on its element, under a place on the page. */
export function pointIn(el, x, y) {
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height) return undefined;
  const display = { x: ((x - r.left) / r.width) * 100, y: ((y - r.top) / r.height) * 100 };
  let map = null; try { map = mapper(el); } catch { /* the element's own box, then */ }
  return { ...(map ? map.at(x, y) : display), of: el.localName, display, ...(map?.source ? { source: map.source } : {}) };
}

/** The part of `el`'s picture a box on the page covers, or undefined when it covers none, or it can't be told. */
export function regionIn(el, box) {
  let map = null; try { map = el.matches(PICTURE) ? mapper(el) : null; } catch { /* no layout to read */ }
  if (!map) return undefined;
  const corners = [[box.left, box.top], [box.right, box.top], [box.left, box.bottom], [box.right, box.bottom]].map(([x, y]) => map.at(x, y));
  const span = (k) => [Math.min, Math.max].map((f) => Math.max(0, Math.min(100, f(...corners.map((c) => c[k])))));
  const [x0, x1] = span('x'), [y0, y1] = span('y');
  return x1 > x0 && y1 > y0 ? { x0, x1, y0, y1 } : undefined;
}

let drawn = null;
/** Keep the part of a picture a box was drawn over (box.js), for the note about to be added (point.js). */
export function drewOn(el, part) { drawn = part ? { el, part } : null; }
/** That part, once, when it is a part of `el`. */
export function takeDrawn(el) { const d = drawn; drawn = null; return d && d.el === el ? d.part : null; }

/** Nothing to see here: a layer that only holds other things, such as the box around a game's score. */
const CONTROL = 'button,a,input,textarea,select,label,summary,iframe,audio,object,embed,progress,meter,hr,[role=button],[role=link],[role=slider],[role=checkbox],[role=switch],[role=tab],[role=menuitem],[contenteditable]:not([contenteditable=false])';
const none = (c) => c === 'transparent' || /^rgba\(.*, 0\)$|\/ 0\)$/.test(c);
const painted = (s) => !none(s.backgroundColor) || s.backgroundImage !== 'none' || s.boxShadow !== 'none' || (s.backdropFilter || 'none') !== 'none'
  || ['Top', 'Right', 'Bottom', 'Left'].some((side) => parseFloat(s['border' + side + 'Width']) > 0 && (!none(s['border' + side + 'Color']) || s.borderImageSource !== 'none'));
function clear(el) {
  if (el.closest(CONTROL + ',' + PICTURE) || [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim()) || painted(getComputedStyle(el))) return false;
  // An empty ::before that draws nothing is only there for layout.
  return !['::before', '::after'].some((part) => { const s = getComputedStyle(el, part); return !/^(none|normal)$/.test(s.content) && s.display !== 'none' && (s.content !== '""' || painted(s)); });
}
/**
 * What a press on `hit` is about. A clear layer over a canvas, an image or a
 * video takes the press, and the reviewer sees only the picture: that one, then.
 * Words, controls and anything drawn in between stay what was hit. `x` and `y`
 * are in the window `hit` is in, so this works in a frame too.
 */
export function pictureUnder(hit, x, y) {
  if (!hit || !clear(hit)) return hit;
  // Slideshows often receive clicks on a wrapper while their canvases
  // deliberately let the pointer through. Inspect direct siblings only.
  // If another layer covers the point, leave it for the layer chooser.
  if (hit.childElementCount <= 24 && hit.querySelector(':scope > canvas')) {
    let front, order = -Infinity;
    for (const child of hit.children) {
      const r = child.getBoundingClientRect();
      if (x < r.left || x >= r.right || y < r.top || y >= r.bottom || child.closest(OURS) ||
          child.checkVisibility?.({opacityProperty:true, visibilityProperty:true}) === false) continue;
      const style = child.ownerDocument.defaultView.getComputedStyle(child);
      if (child.localName !== 'canvas' || style.pointerEvents !== 'none') { front = null; break; }
      const z = Number(style.zIndex) || 0;
      if (z >= order) { front = child; order = z; }
    }
    if (front) return front;
  }
  const root = hit.getRootNode();
  for (const n of root.elementsFromPoint?.(x, y) || []) {
    if (n === hit || n.closest(OURS) || n.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) continue;
    if (n.matches('canvas,img,video')) return n;
    // Exporters often place an empty part of a large illustration wrapper
    // over a small text label. Keep interactive or painted overlays intact.
    if (!n.contains(hit) && !n.closest('[data-private],[data-show-and-tell-private]') &&
        n.matches(CONTROL+', [data-fig-text], [data-pencil-id]') &&
        !hit.matches('[tabindex],[aria-label],[onclick],[role]') &&
        !hit.querySelector(CONTROL) && !hit.textContent.trim() &&
        ['absolute','fixed'].includes(getComputedStyle(hit).position)) return n;
    // What a component draws inside itself can't be seen from here.
    if (!clear(n) || (n.shadowRoot && n.shadowRoot !== root)) return hit;
  }
  return hit;
}
/** The picture that was pressed. Not one with a heading, a button or a score lying over it: that is what they meant. */
export function pictureAt(x, y, path) {
  const over = lyingOver(x, y); if (over) return over.closest(PICTURE);
  const inside = path.find((n) => n instanceof Element && n.matches(PICTURE)); if (inside) return inside;
  const top = document.elementsFromPoint(x, y).find((n) => !n.closest(OURS) && !clear(n));
  return top?.closest(PICTURE) || null;
}

/** Normalized canvas coordinates to a share of its CSS box. */
export function canvasDisplay(el) {
  try { return mapper(el)?.display; } catch { return null; }
}
