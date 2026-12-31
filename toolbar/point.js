// The place inside a picture that a note was left on (server/spot.js).
// It is read at the press, because the note is added later, from a popup, and
// the page can scroll or move before then.
import { pageRect } from './selector.js';
import { gameName } from './game.js';
import { OURS, PICTURE, drewOn, pictureUnder, pointIn, takeDrawn } from './picture.js';
export { pointIn };

let last = null;

const mark = (t) => Math.floor(t / 60) + ':' + (t % 60).toFixed(2).padStart(5, '0');
/** What to call a picture in the note box: the frame it is on, not "video". */
function nameOf(el) {
  const thing = gameName(el); if (thing) return thing;
  if (el?.localName !== 'video') return '';
  const tl = window.__SHOW_AND_TELL__?.timeline, t = tl?.time?.(), fps = typeof tl?.fps === 'function' ? tl.fps() : tl?.fps;
  return typeof t !== 'number' ? '' : mark(t) + (fps ? ', frame ' + Math.floor(t * fps + 0.01) : '');
}

// The toolbar tints and outlines what it is over. On a picture that is all of
// it, and the colours are what is being judged: leave it alone (chrome.css.js).
let pointer = null;
function overPicture() {
  const { x, y } = pointer; pointer = null;
  const over = pictureUnder(document.elementsFromPoint(x, y).find((n) => !n.closest(OURS)), x, y), r = over?.matches(PICTURE) && over.getBoundingClientRect();
  document.documentElement.toggleAttribute('data-sk-picture', !!r && r.width * r.height > innerWidth * innerHeight * 0.25);
}

export function installPoint() {
  window.__SAT_NAME__ = (el) => { try { return nameOf(el); } catch { return ''; } };
  // A mouse reports many moves a frame, and each look under it can cost a layout: once a frame, at the newest place.
  addEventListener('pointermove', (e) => {
    const waiting = pointer; pointer = { x: e.clientX, y: e.clientY };
    if (!waiting) requestAnimationFrame(overPicture);
  }, { capture: true, passive: true });
}

/**
 * A press on `el`: every picture at that place, with the place in each, so the
 * note can still move to another layer. `x` and `y` are in `el`'s own window.
 */
export function spotAt(el, x, y) {
  const points = new Map();
  drewOn(null);
  for (const n of [el, ...(el?.getRootNode().elementsFromPoint?.(x, y) || [])]) {
    const picture = n?.closest(PICTURE);
    if (picture && !points.has(picture)) points.set(picture, pointIn(picture, x, y));
  }
  return { el, points };
}

/** A picture with pointer-events:none is missing from the press stack. Capture
 * its point when chosen, converting the window position to its frame's pixels. */
export function addPicturePoint(spot, el, at) {
  const picture = el.closest(PICTURE);
  if (!spot || !picture || spot.points.has(picture)) return;
  const r = pageRect(picture), local = picture.getBoundingClientRect();
  if (!r.width || !r.height) return;
  spot.points.set(picture, pointIn(picture,
    local.left + (at.x - r.left) * local.width / r.width,
    local.top + (at.y - r.top) * local.height / r.height));
}

/** The picture the last note is about, if it was pressed. */
export const pressedOn = () => last;

const tenth = (v) => Math.round(v * 10) / 10;
const tenths = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, tenth(v)]));
/**
 * The fields a new note gets. `el` is what it ended up on, which may not be
 * what was pressed; a box round several things has none. `spot` is its own
 * press (spotAt), or nothing when it did not start with one.
 */
export function takePoint({ el, spot } = {}) {
  const media = window.__SHOW_AND_TELL__?.media, on = (el || spot?.el)?.closest(PICTURE) || null, at = spot?.points.get(on), part = takeDrawn(on);
  last = at ? on : null;
  const inside = at && at.x >= 0 && at.x <= 100 && at.y >= 0 && at.y <= 100;
  const point = inside && { x: tenth(at.x), y: tenth(at.y), of: at.of, display: tenths(at.display), ...(at.source ? { source: at.source } : {}), ...(part ? { region: tenths(part) } : {}) };
  return { ...(point ? { point } : {}), ...(media?.file ? { media: { ...media } } : {}) };
}
