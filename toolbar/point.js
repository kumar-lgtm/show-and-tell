// The place inside a picture that a note was left on (server/spot.js).
// The press is remembered because the note is added later, from a popup.
import { gameName } from './game.js';
import { OURS, PICTURE, drewOn, pictureAt, pointIn, takeDrawn } from './picture.js';
export { pointIn };

let press = null, last = null;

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
  const over = document.elementsFromPoint(x, y).find((n) => !n.closest(OURS)), r = over?.matches(PICTURE) && over.getBoundingClientRect();
  document.documentElement.toggleAttribute('data-sk-picture', !!r && r.width * r.height > innerWidth * innerHeight * 0.25);
}

export function installPoint() {
  window.__SAT_NAME__ = (el) => { try { return nameOf(el); } catch { return ''; } };
  // A mouse reports many moves a frame, and each look under it can cost a layout: once a frame, at the newest place.
  addEventListener('pointermove', (e) => {
    const waiting = pointer; pointer = { x: e.clientX, y: e.clientY };
    if (!waiting) requestAnimationFrame(overPicture);
  }, { capture: true, passive: true });
  addEventListener('pointerdown', (e) => {
    const path = e.composedPath?.() || [];
    if (path.some((n) => n instanceof Element && n.matches(OURS))) return;
    const el = pictureAt(e.clientX, e.clientY, path);
    drewOn(null);
    press = el ? { ...pointIn(el, e.clientX, e.clientY), el } : null;
  }, true);
}

/** What the last note's press landed on. */
export const pressedOn = () => last;

const tenth = (v) => Math.round(v * 10) / 10;
const tenths = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, tenth(v)]));
/** The fields a new note gets. Once per press, so a second note never inherits the first one's place. */
export function takePoint() {
  const media = window.__SHOW_AND_TELL__?.media, at = press, part = takeDrawn(at?.el);
  press = null; last = at?.el || null;
  const inside = at && at.x >= 0 && at.x <= 100 && at.y >= 0 && at.y <= 100;
  const point = inside && { x: tenth(at.x), y: tenth(at.y), of: at.of, display: tenths(at.display), ...(at.source ? { source: at.source } : {}), ...(part ? { region: tenths(part) } : {}) };
  return { ...(point ? { point } : {}), ...(media?.file ? { media: { ...media } } : {}) };
}
