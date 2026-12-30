/**
 * Holding still what a note points at, on a page with no timeline of its own.
 *
 * A clip plays on and an animated title drifts away while the reviewer types,
 * and the note then describes something they can no longer see. While a note is
 * open this holds two things and nothing else: the clip they pressed, and the CSS
 * and Web animations that move the pressed element or anything around it. Other
 * clips, other animations and the page's timers run on. Movement drawn by a
 * script, frame by frame, is not held: that would mean stopping the page's timers.
 *
 * A film, a HyperFrames preview and the player have a timeline and are held by
 * playhead.js; a game by game.js. Nothing here touches those.
 */
import { embeddedMedia } from '../server/media-moment.js';
import { cleanPlayhead } from '../server/playhead.js';
import { OURS, pictureAt, upFrom } from './picture.js';

const FRESH_MS = 1500; // from letting go to the note box opening
const SAME = 0.02;     // seconds: a clip is where the hold left it
let press = null;      // the last press on the page, until a note box uses it
let held = null;       // what the open note box holds

/** What moves `el`: running animations on it, its ::before and ::after, and everything around it, with where each one is. */
function motionOf(el) {
  const found = new Set();
  for (const a of el?.getAnimations?.({ subtree: true }) || []) if (a.effect?.target === el) found.add(a);
  for (let n = el && upFrom(el); n; n = upFrom(n)) for (const a of n.getAnimations()) found.add(a);
  // One tied to scrolling has a length for a time, and only moves when they scroll.
  return [...found].filter((a) => a.playState === 'running' && a.playbackRate !== 0 && typeof a.currentTime === 'number').map((a) => ({ a, time: a.currentTime }));
}

/** Remember what is under a press. Nothing is stopped until a note box opens for it. */
export function pressPage(e, path) {
  press = null;
  if (window.__SAT_GAME__ || path.some((n) => n instanceof Element && n.matches(OURS))) return;
  const hit = path.find((n) => n instanceof Element); if (!hit) return;
  const picture = pictureAt(e.clientX, e.clientY, path);
  const el = path.find((n) => n instanceof Element && n.localName === 'audio') || (picture?.localName === 'video' ? picture : null);
  const target = el || window.__SAT_VISIBLE_TARGET__?.(hit, e.clientX, e.clientY) || hit;
  press = { down: performance.now(), up: 0, motion: motionOf(target), clip: el && { el, time: el.currentTime, playing: !el.paused && !el.ended } };
}
export const letGo = () => { if (press) press.up = performance.now(); };
export const dropPress = () => { press = null; };

/** Is there a press a note box could be opening for? */
export const pressWaiting = () => !!press && (!!press.clip || press.motion.length > 0) && (!press.up || performance.now() - press.up < FRESH_MS);

function holdClip({ el, time, playing }, exact) {
  // Paused at the press, playing now: the click reached the clip's own controls. It goes back to how they had it.
  const resume = playing && !el.paused;
  if (!el.paused) el.pause();
  let at = exact ? time : el.currentTime;
  if (Math.abs(el.currentTime - at) > 0.001) {
    const reach = [...Array(el.seekable.length).keys()].some((i) => at >= el.seekable.start(i) && at <= el.seekable.end(i));
    if (reach) el.currentTime = at; else at = el.currentTime;
  }
  const clip = { el, at, resume, touched: false };
  // Played, moved or swapped while the note is open: where it is now is their choice, or the page's.
  clip.watch = (e) => { if (e.type === 'emptied' || (e.type === 'play' && !el.paused) || (e.type === 'seeking' && Math.abs(el.currentTime - at) > SAME)) clip.touched = true; };
  for (const e of ['play', 'seeking', 'emptied']) el.addEventListener(e, clip.watch);
  clip.playhead = cleanPlayhead({ time: at, duration: Number.isFinite(el.duration) ? el.duration : undefined, playing, source: 'media', media: embeddedMedia(document).describe(el) });
  // The clock can be anywhere inside a long frame. When the browser tells us
  // which frame it displayed, keep that time separately, in seconds.
  if (el.requestVideoFrameCallback) {
    const presented = (_, { mediaTime }) => {
      if (clip.touched || !clip.playhead || !el.paused) return;
      if (el.seeking) { clip.callback = el.requestVideoFrameCallback(presented); return; }
      if (Number.isFinite(mediaTime) && mediaTime >= 0 && mediaTime <= at + 0.002)
        clip.playhead.presented = Math.round(mediaTime * 1000) / 1000;
    };
    clip.callback = el.requestVideoFrameCallback(presented);
  }
  return clip;
}

/** A note box has opened: hold what its press was on. */
export function holdPage() {
  if (held) return;
  const from = pressWaiting() ? press : null; press = null;
  if (!from) return;
  // After a long press or a drag, the moment they mean is the one they let go at.
  const exact = performance.now() - from.down < FRESH_MS;
  held = { motion: [], clip: null };
  for (const { a, time } of from.motion) {
    // Speed 0, not pause(): pausing a CSS animation makes the page's own animation-play-state stop working for good.
    try { const rate = a.playbackRate; if (!rate || a.playState !== 'running') continue; a.playbackRate = 0; if (exact) a.currentTime = time; held.motion.push({ a, rate }); } catch { /* cancelled since */ }
  }
  if (from.clip?.el.isConnected) { try { held.clip = holdClip(from.clip, exact); } catch { /* the note still goes in */ } }
}

/** The note box has closed: give back what was held, unless somebody has changed it since. */
export function releasePage() {
  const was = held; held = null;
  if (!was) return;
  for (const { a, rate } of was.motion) { try { if (a.playbackRate === 0) a.playbackRate = rate; } catch { /* gone */ } }
  const clip = was.clip;
  if (!clip) return;
  if (clip.callback != null) clip.el.cancelVideoFrameCallback?.(clip.callback);
  for (const e of ['play', 'seeking', 'emptied']) clip.el.removeEventListener(e, clip.watch);
  if (clip.resume && !clip.touched && clip.el.isConnected && clip.el.paused && Math.abs(clip.el.currentTime - clip.at) <= SAME) Promise.resolve(clip.el.play()).catch(() => {});
}

/** The moment in the clip, for the note being added. Once: a second note never inherits it. */
export function heldPlayhead() {
  const clip = held?.clip, at = clip?.playhead;
  if (at) {
    if (!clip.touched && Math.abs(clip.el.currentTime - clip.at) <= 0.002) {
      const decoded = embeddedMedia(document).frameTime(clip.el);
      if (decoded !== undefined) at.presented = decoded;
    }
    clip.playhead = undefined;
  }
  return at;
}
