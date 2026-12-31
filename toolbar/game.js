/**
 * Reviewing a game. Opening the toolbar stops the game where it is; closing it
 * lets it go on (server/game-hold.js). While it is stopped, the thing under
 * the pointer is outlined and named, and a note keeps:
 *
 *   - the picture at that moment, with the place marked, and a strip of the last
 *     three seconds, because "the jump feels heavy" is about movement;
 *   - the object, when the game is made with three.js, by the names in its scene;
 *   - the game's own state, when it offers one:
 *
 *       window.__SHOW_AND_TELL__ = { ...window.__SHOW_AND_TELL__, game: {
 *         state: () => ({ level: 2, x: hero.x, speed: hero.speed }),  // plain values
 *         restore: (state) => {},     // go back there: lets a fix be checked by itself
 *         pick: (x, y) => ({ name }), // optional: what is at this pixel, for a 2D canvas
 *         pause() {}, resume() {},    // optional: only if stopping frames is not enough
 *       } }
 *
 * A page counts as a game only when it was opened as one (`--game`, or `open
 * game.html`) or says so with that hook. A map or a chart can fill the window
 * too, and stopping somebody's dashboard is worse than asking for a flag.
 */
import { holdGame } from '../server/game-hold.js';
import { threeTools } from '../server/three-pick.js';
import { markChrome } from './ui.js';
import { ACCENT, INK, FONT } from './brand.js';
import { lyingOver } from './over.js';
import { pressedOn } from './point.js';
import { keySettings, launcherName } from './keyboard.js';

const EVERY_MS = 160, KEEP = 20, STRIP = 8, WIDE = 360;
const OURS = '[data-feedback-toolbar],[data-sat-root],[data-sat-toolbar],[data-annotation-marker],[data-annotation-popup],#sat-root';
import { recordingInteraction,gameFrame } from './interaction.js';
const hook = () => window.__SHOW_AND_TELL__?.game;
let hold = null, tools = null, told = false, ring = [], lastAt = 0, stopped = null, outline = null, hover = null;
const waiting = new Map(); // a note's own id → the pictures that go with it

const canvases = () => [...document.querySelectorAll('canvas')].filter((c) => { const r = c.getBoundingClientRect(); return c.width > 1 && r.width > 40 && r.height > 40 && !c.closest(OURS) && getComputedStyle(c).visibility !== 'hidden'; });
const biggest = () => canvases().map((c) => ({ c, r: c.getBoundingClientRect() })).sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)[0];
const isOpen = () => !recordingInteraction() && !!document.querySelector('[data-sat-toolbar] .sat-shell.expanded, [data-annotation-popup]') || window.__SAT_CHECK__?.showing?.();

/** Every canvas as it stands, laid out as on the page. In the same task as the draw: a WebGL picture is gone after it is shown. */
function draw(width) {
  const list = canvases(), top = biggest(); if (!top) return null;
  const { r: room } = top, k = Math.min(1, width / room.width), out = document.createElement('canvas');
  out.width = Math.max(1, Math.round(room.width * k)); out.height = Math.max(1, Math.round(room.height * k));
  const x = out.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, out.width, out.height);
  for (const c of list) { const r = c.getBoundingClientRect(); try { x.drawImage(c, (r.left - room.left) * k, (r.top - room.top) * k, r.width * k, r.height * k); } catch { /* not drawn yet */ } }
  return out;
}

/** All one colour: nothing had been drawn yet. */
function blank(canvas) {
  if (!canvas) return true;
  const c = document.createElement('canvas'); c.width = 16; c.height = 9; const x = c.getContext('2d', { willReadFrequently: true });
  try { x.drawImage(canvas, 0, 0, 16, 9); const d = x.getImageData(0, 0, 16, 9).data; for (let i = 0; i < d.length; i++) if (i % 4 !== 3 && d[i] > 3) return false; } catch { return false; }
  return true;
}

function record() {
  if(recordingInteraction()) gameFrame(document.querySelectorAll('canvas'));
  const t = hold.native.now(); if (t - lastAt < EVERY_MS) return;
  lastAt = t; const picture = draw(WIDE); if (picture) { ring.push({ at: hold.played(), picture }); if (ring.length > KEEP) ring.shift(); }
}

const jpeg = (canvas, q = 0.86) => new Promise((done) => { try { canvas.toBlob(done, 'image/jpeg', q); } catch { done(null); } }); // a picture from another site can't be read back
function stripOf(frames, now) {
  if (frames.length < 3) return null;
  const n = Math.min(STRIP, frames.length), pick = Array.from({ length: n }, (_, i) => frames[Math.round((i / (n - 1)) * (frames.length - 1))]);
  const { width: w, height: h } = pick[0].picture, gap = 4, bar = 18, out = document.createElement('canvas');
  out.width = 4 * w + 3 * gap; out.height = Math.ceil(pick.length / 4) * (h + bar + gap) - gap;
  const x = out.getContext('2d'); x.fillStyle = INK; x.fillRect(0, 0, out.width, out.height); x.font = '12px sans-serif'; x.textBaseline = 'middle';
  pick.forEach((f, i) => { const left = (i % 4) * (w + gap), top = Math.floor(i / 4) * (h + bar + gap); x.drawImage(f.picture, left, top); x.fillStyle = '#FFF4E0'; x.fillText((f.at - now).toFixed(1) + ' s', left + 6, top + h + bar / 2); });
  return out;
}

function stateNow() { try { const s = hook()?.state?.(); return s && typeof s === 'object' ? JSON.parse(JSON.stringify(s)) : undefined; } catch { return undefined; } }

/** Stop at the end of the next frame, so the picture kept is the picture shown. */
function stop() {
  if (stopped) return;
  const run = stopped = { id: Math.random().toString(36).slice(2, 10), full: null, frames: [], played: hold.played() };
  let tries = 0;
  const finish = (last) => {
    if (stopped !== run || hold.frozen) return;
    run.full = draw(1600);
    // Drawn by a loop that ran after this look at it: the next frame will do.
    if (!last && ++tries < 5 && blank(run.full)) return;
    run.frames = ring.slice(); run.played = hold.played(); run.state = stateNow();
    try { hook()?.pause?.(); } catch {}
    hold.freeze();
    document.dispatchEvent(new CustomEvent('show-and-tell:moment', { detail: { game: run.id } }));
    if (!told) { told = true; window.__SAT_REVIEW__?.say?.(launcherName() && matchMedia('(pointer: fine)').matches ? `Game stopped here. Press ${launcherName()} or close the toolbar to play on.` : 'Game stopped here. Close the toolbar to play on.'); }
  };
  hold.onframe = () => { record(); finish(); if (hold.frozen) hold.onframe = record; };
  // Paused by itself, or waiting on a menu, a game may draw no next frame. One it has asked for is worth waiting
  // for, however busy the machine: between two frames the camera can have moved on and the things not.
  const until = hold.native.now() + 3000;
  (function wait(ms) { hold.native.timeout(() => { if (stopped !== run || hold.frozen) return; if (hold.due() && !document.hidden && hold.native.now() < until) wait(60); else finish(true); }, ms); })(250);
}
function go() {
  if (!stopped) return;
  stopped = null; hover = null; show(null); hold.onframe = record; ring = [];
  hold.thaw(); try { hook()?.resume?.(); } catch {}
  document.dispatchEvent(new CustomEvent('show-and-tell:moment', { detail: {} }));
}

// ---- what is under the pointer ----------------------------------------------
function objectAt(x, y) {
  const top = biggest(); if (!top) return null;
  const { r } = top, px = (x - r.left) / r.width, py = (y - r.top) / r.height;
  if (px < 0 || px > 1 || py < 0 || py > 1) return null;
  try { const mine = hook()?.pick?.(Math.round(px * top.c.width), Math.round(py * top.c.height)); if (mine?.name) return { names: [String(mine.name)], kind: 'object', ...(mine.source ? { source: String(mine.source) } : {}) }; } catch {}
  try { const hit = tools.pick(px * 2 - 1, 1 - py * 2); return hit ? tools.describe(hit) : null; } catch { return null; }
}
export const objectName = (o) => (o ? (o.names?.length ? o.names.slice(-2).join(' › ') : 'unnamed ' + (o.kind || 'object')) : '');
function show(o) {
  if (!outline) { outline = markChrome(document.createElement('div')); outline.style.cssText = `position:fixed;display:none;pointer-events:none;z-index:99990;border:2px solid ${ACCENT};border-radius:6px;font:500 12px/1.3 ${FONT};box-sizing:border-box`; document.body.append(outline); }
  const top = o?.screen && biggest();
  if (!top) { outline.style.display = 'none'; return; }
  const [x0, y0, x1, y1] = o.screen, { r } = top, all = x1 - x0 > 88 || y1 - y0 > 88; // the ground or the sky: an outline of everything says nothing
  Object.assign(outline.style, { display: all ? 'none' : 'block', left: r.left + (x0 / 100) * r.width - 3 + 'px', top: r.top + (y0 / 100) * r.height - 3 + 'px', width: ((x1 - x0) / 100) * r.width + 6 + 'px', height: ((y1 - y0) / 100) * r.height + 6 + 'px' });
}
let queued = null;
function onMove(e) {
  if (!hold?.frozen || document.querySelector('[data-annotation-popup]')) return;
  if (e.composedPath().some((n) => n instanceof Element && n.matches(OURS))) { hover = null; return show(null); }
  const first = !queued; queued = { x: e.clientX, y: e.clientY };
  if (first) requestAnimationFrame(() => { const at = queued; queued = null; if (!hold.frozen) return; hover = { ...at, object: lyingOver(at.x, at.y) ? null : objectAt(at.x, at.y) }; show(hover.object); });
}

/** The keys that open the toolbar (keyboard.js acts on them), so the game hears neither (game-hold.js). */
function setKeys() { const { launcher, alias } = keySettings(); hold.key = !!launcher; hold.code = launcher; hold.chord = alias; }

/** A tap has no hover before it: look right away, so the note box has the name. */
function onDown(e) { if (hold?.frozen && !e.composedPath().some((n) => n instanceof Element && n.matches(OURS)) && !document.querySelector('[data-annotation-popup]')) { hover = { x: e.clientX, y: e.clientY, object: lyingOver(e.clientX, e.clientY) ? null : objectAt(e.clientX, e.clientY) }; show(hover.object); } }

/** The name for the note box, in place of "canvas" (point.js asks). */
export function gameName(el) {
  if (!hold?.frozen || el?.localName !== 'canvas') return '';
  return objectName(hover?.object) || 'The game';
}

// ---- the note ----------------------------------------------------------------
/** The fields a new note on a stopped game gets, and its pictures kept for when the server has it. */
export function gameNote(annotation) {
  if (!stopped || !hold?.frozen) return;
  const run = stopped, point = annotation.point, top = biggest();
  // A press on the score or a menu is about that, whatever is behind it.
  const object = point && top && pressedOn() === top.c ? objectAt(top.r.left + (point.x / 100) * top.r.width, top.r.top + (point.y / 100) * top.r.height) : null;
  annotation.game = { moment: run.id, played: Math.round(run.played * 100) / 100, ...(object ? { object } : {}), ...(run.state ? { state: run.state } : {}), restores: typeof hook()?.restore === 'function' };
  waiting.set(annotation.id, { run, point: pressedOn() === top?.c ? point : null, box: annotation.box });
}
async function send(endpoint, id, kind, canvas) {
  const body = canvas && await jpeg(canvas); if (!body) return;
  await fetch(`${endpoint}/pictures/${encodeURIComponent(id)}/${kind}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body }).catch(() => {});
}
async function deliver(endpoint, { local, server }) {
  const kept = waiting.get(local); if (!kept || !server) return;
  waiting.delete(local);
  const { run, point, box } = kept;
  if (run.full) {
    const marked = document.createElement('canvas'); marked.width = run.full.width; marked.height = run.full.height;
    const x = marked.getContext('2d'); x.drawImage(run.full, 0, 0); x.strokeStyle = ACCENT; x.lineWidth = Math.max(3, marked.width / 320);
    const of = box?.of, s = marked.width * 0.07;
    if (of) x.strokeRect((of.x0 / 100) * marked.width, (of.y0 / 100) * marked.height, ((of.x1 - of.x0) / 100) * marked.width, ((of.y1 - of.y0) / 100) * marked.height);
    else if (point) x.strokeRect((point.x / 100) * marked.width - s / 2, (point.y / 100) * marked.height - s / 2, s, s);
    await send(endpoint, server, 'moment', marked);
  }
  await send(endpoint, server, 'strip', stripOf(run.frames, run.played));
}

/** Markers belong to the stop they were left in: the game has moved on after that. */
export const belongsToStop = (a) => !a?.game || (!!stopped && a.game.moment === stopped.id);

export function installGame({ endpoint, forced }) {
  if (hold) return;
  const start = () => {
    hold = holdGame(window); tools = threeTools(hold); hold.onframe = record;
    setKeys(); document.addEventListener('show-and-tell:keys-change', setKeys);
    addEventListener('pointermove', onMove, { capture: true, passive: true });
    addEventListener('pointerdown', onDown, { capture: true, passive: true });
    document.addEventListener('show-and-tell:note-saved', (e) => deliver(endpoint, e.detail));
    setInterval(() => (isOpen() ? hold.frames > 2 || hook() ? stop() : null : go()), 90);
    window.__SHOW_AND_TELL__ = { ...(window.__SHOW_AND_TELL__ || {}), stopped: () => !!hold.frozen };
  };
  if (forced || window.__SAT_GAME__) return start();
  // The hook can arrive with the game's own script.
  let looks = 0;
  const timer = setInterval(() => { if (hook()) { clearInterval(timer); start(); } else if (++looks > 20) clearInterval(timer); }, 500);
}

// A game owns its simulation. Never fast-forward inputs to approximate a stop.
export async function restoreStop(game) {
  const api = hook(), run = stopped;
  if (!run || !hold?.frozen || !game?.restores || !game.state || typeof api?.restore !== 'function') return false;
  try {
    await Promise.race([Promise.resolve(api.restore(structuredClone(game.state))), new Promise(resolve => setTimeout(resolve, 2000))]);
    if (stopped !== run || JSON.stringify(stateNow()) !== JSON.stringify(game.state)) return false;
    // The old pixels belong to the previous stop. Never sign them as this one.
    stopped = { id: game.moment, state: game.state, played: game.played, full: null, frames: [] };
    document.dispatchEvent(new CustomEvent('show-and-tell:moment', { detail: { game: game.moment } }));
    return true;
  } catch { return false; }
}
