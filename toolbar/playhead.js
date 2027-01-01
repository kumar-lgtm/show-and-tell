import { pickTarget } from '../server/target.js';
/**
 * The page's own timeline, in the toolbar (server/playhead.js has the contract
 * and the reasons). Three jobs:
 *
 *   1. Stamp a note with where the playhead was when the reviewer pointed.
 *   2. Hold the film still while they say what is wrong: an open note, Edit
 *      text and Tweak pause it and give it back when they finish; Talk pauses
 *      it and leaves the transport to the reviewer.
 *   3. Take the reviewer back to a note's moment (Check the fix).
 *
 * On a page with no timeline, a note on an embedded clip or on something animated
 * holds that alone (page-hold.js) and carries the clip's own time. Everything
 * else here does nothing.
 */
import { resolveTimeline, readPlayhead } from '../server/playhead.js';
import { judgeArrival } from '../server/arrival.js';
import { embeddedMedia, mediaTimeline } from '../server/media-moment.js';
import { dropPress, heldPlayhead, holdPage, letGo, pressPage, pressWaiting, releasePage } from './page-hold.js';

export const timeline = () => { try { return resolveTimeline(window); } catch { return null; } };

/** The playhead now, or at `at` seconds, for a note about `target`. */
export function playhead(target, at) {
  try { return readPlayhead(window, target || null, at); } catch { return undefined; }
}

/** `promise`, or 'late' after `ms`: a host's seek or settle must never hang the toolbar. Never rejects. */
export function soon(promise, ms) {
  let timer;
  return Promise.race([
    Promise.resolve(promise).then(() => 'done', () => 'failed'),
    new Promise((r) => { timer = setTimeout(() => r('late'), ms); }),
  ]).finally(() => clearTimeout(timer));
}

// ---- holding the film still ------------------------------------------------
// Several things can hold at once (a note opened inside Edit text). Playback
// resumes when the last one lets go, and only when a hold is what stopped it
// and the reviewer has not touched the transport since: if they played, paused
// or scrubbed, where it is now is their choice.
const holds = new Set();
let resume = false;      // a hold stopped a playing film
let heldAt;              // where the hold left it
let giveBack = 0;        // the timer about to start it again
const GIVE_BACK_MS = 60; // Edit text → Tweak lets go and takes hold in one breath: no flash of playback between
// A player snaps a seek to its own frames (14.493 s lands on 14.467 s at 30 fps, measured on the
// novice-again preview): "the same moment" has to allow a frame, down to about 7 fps.
// One that says its frame rate is held to it.
const SAME_MOMENT = 0.15;
const oneFrame = (tl) => { const fps = tl?.fps?.(); return fps > 0 ? 1 / fps + 0.001 : SAME_MOMENT; };

export function hold(key) {
  const tl = timeline();
  if (!tl) return;
  if (giveBack) { clearTimeout(giveBack); giveBack = 0; resume = true; }
  if (tl.playing()) { tl.pause(); resume = true; heldAt = tl.time(); }
  holds.add(key);
}

/** The hold moved the film itself (back to the moment of the press): that is where it was left. */
function heldNowAt(time) { if (resume) heldAt = time; }

export function release(key) {
  if (!holds.delete(key) || holds.size) return;
  if (!resume) return;
  resume = false;
  giveBack = setTimeout(() => {
    giveBack = 0;
    const tl = timeline();
    if (!tl || tl.playing()) return;
    const now = tl.time();
    if (heldAt !== undefined && now !== undefined && Math.abs(now - heldAt) > oneFrame(tl)) return;
    tl.play();
  }, GIVE_BACK_MS);
}

/** Stop, and stay stopped: the reviewer starts it again when they want it. */
export function pause() {
  resume = false;
  if (giveBack) { clearTimeout(giveBack); giveBack = 0; }
  const tl = timeline();
  if (tl?.playing()) tl.pause();
}

// ---- the moment a note was pointed at --------------------------------------
// The note popup opens a frame or two after the click, and the film has moved
// on by then. The click is the moment they meant: remember it, and when the
// popup appears put the film back there.
let lastPoint = null;   // { time, playing, at, target } at the last press on the page; one popup uses it
let pointed = null;     // { snap, target } when the open note popup appeared; one note uses it
const POINT_FRESH_MS = 1500;
const TOOL = '[data-feedback-toolbar],[data-sat-root],[data-sat-chrome],#sat-root';

function onPress(e) {
  const path = e.composedPath?.() || [];
  if (path.some((n) => n instanceof Element && n.matches(TOOL))) { dropPress(); return; }
  const tl = timeline();
  if (!tl) { pressPage(e, path); return; }
  dropPress();
  const time = tl.time();
  const target = path.find((n) => n instanceof Element) || null;
  if (time !== undefined) lastPoint = { time, playing: tl.playing(), at: performance.now(), target };
  // Edit text and Tweak hold the film when they open, but the reviewer can press
  // play inside them. The press that starts an edit or picks an element is the
  // moment they meant: stop there, before the caption moves on under the caret
  // (QA, 2026-11-13: the film played on and the first keystroke was lost).
  // Leaving the mode gives it back, as for the hold on entry.
  if (tl.playing() && (holds.has('tweak') || (holds.has('edit') && target?.closest?.('[data-sk-edit]')))) {
    tl.pause();
    resume = true;
    heldAt = tl.time();
  }
}

const popupOpen = () => [...document.querySelectorAll('[data-annotation-popup]')].some((n) => n.isConnected && !n.hidden && !/is-exiting/.test(String(n.className)));

function watchPopup() {
  let open = false;
  const check = () => {
    // No timeline, and no press on anything that moves: nothing to hold, nothing to look for.
    if (!open && !pressWaiting() && !timeline()) return;
    const now = popupOpen();
    if (now === open) return;
    open = now;
    if (!now) { pointed = null; release('note'); releasePage(); return; }
    const tl = timeline();
    if (!tl) { pointed = null; holdPage(); return; }
    const point = lastPoint && performance.now() - lastPoint.at < POINT_FRESH_MS ? lastPoint : null;
    lastPoint = null;
    // Read before the hold stops it: a long press has no fresh point, and the note still says it was playing.
    const wasPlaying = point ? point.playing : tl.playing();
    hold('note');
    let at = point?.time;
    if (point?.playing && Math.abs((tl.time() ?? point.time) - point.time) > 0.001) {
      try { Promise.resolve(tl.seek(point.time)).catch(() => {}); } catch { /* the pause still holds */ }
      // The frame the player settled on is the one they are looking at: the note takes its time.
      const landed = tl.time();
      if (landed !== undefined && landed <= point.time && point.time - landed <= oneFrame(tl)) at = landed;
      heldNowAt(at);
    }
    const snap = playhead(null, at);
    pointed = snap ? { snap: wasPlaying ? { ...snap, playing: true } : snap, target: point?.target || null } : null;
  };
  // The popup is added to the page, then marked as leaving by class before it is removed.
  new MutationObserver(check).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
}

/**
 * The element a note's selector means at `time`. A short tag-and-class path
 * can match one element per scene (`div.scene > h1`), and the first match is
 * then the first scene's. Prefer the one the reviewer pressed, then one whose
 * timed parts are all playing at that time.
 */
export function targetAt(selector, time, pressed) {
  if (/ >>> |⟨shadow⟩/.test(selector)) return pickTarget([selector]);
  let list = [];
  try { list = selector ? [...document.querySelectorAll(selector)].slice(0, 200) : []; } catch { /* not a selector this page can parse */ }
  if (!list.length) return null;
  if (pressed?.isConnected) { const hit = list.find((n) => n === pressed || n.contains(pressed) || pressed.contains(n)); if (hit) return hit; }
  if (list.length === 1 || time == null) return list[0];
  const tl = timeline();
  const playingThen = (n) => { const chain = tl?.within(n) || []; return chain.length > 0 && chain.every((c) => c.start <= time && time <= c.end); };
  return list.find(playingThen) || list[0];
}

/** The playhead for a note the reviewer just added through the note popup. */
export function pointedPlayhead(annotation) {
  if (!timeline()) return heldPlayhead();
  // Once: a second note without a newly opened popup reads the playhead as it is now.
  const recent = pointed;
  pointed = null;
  const time = recent?.snap.time;
  const snap = playhead(targetAt(annotation?.elementPath, time ?? timeline()?.time(), recent?.target), time);
  if (!snap) return undefined;
  return recent?.snap.playing ? { ...snap, playing: true } : snap;
}

// ---- markers belong to a moment ---------------------------------------------
// A note left at 4 s is about the picture at 4 s. Its marker over another scene
// reads as a note on that one, and a click there opened it and rewrote it.
const NEAR = 0.6;
/** The note's moment in the version on screen. A page that knows about versions (the player) says: null when it can't tell, undefined while it is working it out. */
export function placeOf(a) { const say = window.__SHOW_AND_TELL__?.placed; return say ? say(a) : a.playhead; }
/** The same, once it is known. */
export async function placeSoon(a) { for (let i = 0; placeOf(a) === undefined && i < 50; i++) await sleep(100); return placeOf(a) || null; }
export function belongsToMoment(a) {
  // A clip's own time says nothing about the page's.
  const now = a?.playhead && a.playhead.source !== 'media' && timeline()?.time();
  if (typeof now !== 'number') return true;
  const at = placeOf(a); if (!at) return false;
  return at.range ? now >= at.range.start - NEAR && now <= at.range.end + NEAR : Math.abs(now - at.time) <= NEAR;
}
let toldAt;
/** The component draws markers when it renders: ask it to when the film has moved. */
function followMoment() {
  const now = timeline()?.time();
  if (now === undefined || now === toldAt || popupOpen()) return;
  toldAt = now;
  document.dispatchEvent(new CustomEvent('show-and-tell:moment', { detail: { time: now } }));
}

// ---- going back to a note's moment -----------------------------------------
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const READY_MS = 4000, SEEK_MS = 4000;

/**
 * Stop the film at `time` and wait for the frame to paint, then say where it
 * really is. `playhead` is the note's own: with it a clip in an ordinary page can
 * be moved, and arriving also means the scene the note was left on is showing.
 * The page is given `wait` ms to start its timeline: after a reload the player
 * arrives late.
 * @returns {Promise<{ok: boolean, requested: number, landed?: number, why?: string, unsettled?: boolean}>}
 */
export async function seekMoment(time, { wait = READY_MS, seekMs = SEEK_MS, playhead: recorded } = {}) {
  const requested = Number(time);
  if (time == null || !Number.isFinite(requested)) return { ok: false, requested, why: 'has no time to go to' };
  const media = recorded?.source === 'media' ? recorded.media : null;
  const find = media ? () => { try { return mediaTimeline(window, media, embeddedMedia); } catch { return null; } } : timeline;
  let tl = find();
  // A player that is there but has not measured itself yet cannot seek.
  const ready = () => tl && tl.time() !== undefined && (media || window.__playerReady !== false);
  for (const until = performance.now() + wait; !ready() && performance.now() < until; tl = find()) await sleep(80);
  if (!ready()) return { ok: false, requested, why: media ? `no longer has the ${media.kind} this note is on` : 'has no timeline to move' };
  if (media) tl.pause(); else pause();
  let unsettled = false;
  if (recorded?.presented != null || Math.abs(tl.time() - requested) > (media ? 0.001 : Math.min(0.005, 0.45 / (tl.fps?.() || 1)))) {
    let seeking;
    try { seeking = tl.seek(requested); } catch { return { ok: false, requested, why: 'could not seek' }; }
    const how = await soon(seeking, seekMs);
    if (how !== 'done') return { ok: false, requested, landed: tl.time(), why: how === 'late' ? 'did not finish seeking' : 'could not seek' };
    unsettled = await soon(Promise.resolve().then(() => tl.settled()), seekMs) !== 'done';
    // WebKit can report seeked, then show the old decoded frame for a
    // few paints. Wait for independent confirmation while the clip stays
    // paused at this instant. Never seek again over a user action.
    if (media && recorded.presented != null && !unsettled) {
      const until = performance.now() + Math.min(seekMs, 1400);
      while (tl.el?.paused && !tl.el.seeking && Math.abs(tl.time() - requested) < 0.002 &&
             tl.presented?.() !== recorded.presented && performance.now() < until) await sleep(45);
    }
  }
  const now = media ? tl : timeline(), landed = now?.time();
  const verdict = judgeArrival({ asked: requested, landed, presented: now?.presented?.(), fps: now?.fps() ?? recorded?.fps, slack: now?.slack, clips: now?.clips, recorded });
  return { ...verdict, requested, ...(landed !== undefined ? { landed } : {}), ...(unsettled ? { unsettled } : {}) };
}
/** The same, as a yes or no: true only when it is there. */
export const showMoment = async (time, options) => (await seekMoment(time, options)).ok;

let installed = false;
export function installPlayhead() {
  if (installed) return;
  installed = true;
  // Capture phase, before the note picker stops the event.
  addEventListener('pointerdown', onPress, true);
  addEventListener('pointerup', letGo, true);
  addEventListener('pointercancel', dropPress, true);
  watchPopup();
  setInterval(followMoment, 200);
  // Talk: pointing at a moving picture means nothing, so it starts still.
  document.addEventListener('show-and-tell:voice-capture', (e) => { if (e.detail?.active && e.detail?.kind === 'session') pause(); });
  const mode = (key, on) => (on ? hold(key) : release(key));
  document.addEventListener('show-and-tell:edit-change', () => mode('edit', !!window.__SAT_EDIT__?.active));
  document.addEventListener('show-and-tell:tweak-change', (e) => mode('tweak', !!(e.detail?.active ?? window.__SAT_TWEAK__?.active)));
  // For the page, a test or the console: the playhead as a note would record it.
  window.__SHOW_AND_TELL__ = { ...(window.__SHOW_AND_TELL__ || {}), playhead: () => playhead() };
}
