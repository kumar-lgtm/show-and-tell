/**
 * A numbered button beside each open note's element.
 *
 * Where one goes is ui.js's to say, with the agent's markers in the same count,
 * so the two never cover each other or a line of text. It finds these by
 * `data-kit-note`. A note pinned to the window (a header, a floating button, a
 * full-screen frame) it leaves to us.
 */
import { h } from './dom.js';
import { noteHints, pickTarget } from '../../server/target.js';
import { groupMatches } from '../reference.js';
import { MARKER, TOUCH, noteElement, lost, onScreen, recordVisible, scheduleMarkers, shownInPage } from '../ui.js';
import { hasThree, threeFrame } from '../three.js';
import { partOf, surfaceFrame, partPlace } from '../surface.js';
import { onPage, pageRect, recordPath } from '../selector.js';

const placed = (n) => Number.isFinite(Number(n.x)) && Number.isFinite(Number(n.y)) && (Number(n.x) !== 0 || Number(n.y) !== 0);
/** Has it anywhere to sit? General voice notes and All text edits do not: they live in the inbox. */
export const hasPlace = (n) => placed(n) || !!(n.elementPath || n.selector);
/** Which note is waiting on somebody, in one word, or ''. */
export const stateOf = (n) => (n.refused ? 'refused' : n.unsent ? 'unsent' : n.replies?.at?.(-1)?.from === 'agent' ? 'question' : '');
const SAY = { refused: 'Not saved. Open it to try again.', unsent: 'Not saved yet.', question: 'The agent has a question.' };

/**
 * The free place nearest to `at` for a pinned marker, in window pixels: inside
 * `view`, and `room` clear of every one in `taken`. Unlike ui.js's markerSpot,
 * which only steps right, it turns back at an edge, as a window cannot scroll
 * to what is past it.
 */
export function pinnedSpot(at, taken, view, room) {
  const edge = room / 2, within = (v, size) => Math.max(edge, Math.min(Math.round(v), size - edge));
  const x = within(at.x, view.width), y = within(at.y, view.height);
  const free = (p) => p.x === within(p.x, view.width) && p.y === within(p.y, view.height) && taken.every((t) => Math.abs(p.x - t.x) >= room || Math.abs(p.y - t.y) >= room);
  for (let ring = 0, most = Math.ceil(Math.max(view.width, view.height) / room); ring <= most; ring++) {
    const spots = [];
    for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) if (Math.max(Math.abs(i), Math.abs(j)) === ring) spots.push({ x: x + i * room, y: y + j * room, far: Math.hypot(i, j), i, j });
    // Nearest first; of those as near, along the row before down it, and right before left.
    const spot = spots.sort((a, b) => a.far - b.far || Math.abs(a.j) - Math.abs(b.j) || b.i - a.i || b.j - a.j).find(free);
    if (spot) return { x: spot.x, y: spot.y };
  }
  return { x, y };
}
/** Where a pinned note points: its place in a still picture, else its element's corner. A film keeps the corner, clear of the frame. */
function pinnedAt(note, target) {
  if (!target || !onScreen(target)) return { x: (Number(note.x) || 0) / 100 * innerWidth, y: Number(note.y) || 0 };
  const r = pageRect(target), { of, display } = note.point || {};
  return display && of !== 'video' && of === target.localName
    ? { x: r.left + r.width * display.x / 100, y: r.top + r.height * display.y / 100 }
    : { x: r.left - 6, y: r.top - 6 };
}

export function createMarkers({ root, flow, outline, belongs, isMine, nameOf, onOpen }) {
  const page = h('div', { class: 'sat-markers', role: 'group', 'aria-label': 'Notes on this page' });
  const pinned = h('div', { class: 'sat-markers', 'data-pinned': '', role: 'group', 'aria-label': 'Notes on fixed parts of this page' });
  const peek = h('div', { class: 'sat-peek', 'aria-hidden': 'true', hidden: true });
  root.append(page, pinned, peek);
  const drawn = new Map(); // id → {el, note}
  let list = [], key = '';

  function look(m) {
    const { note, el } = m, target = note.isFixed ? pickTarget([note.elementPath, note.selector], noteHints(note)) : noteElement(note);
    if (partOf(note) && m.canvas) outline.object('marker', m.canvas, partOf(note));
    else if (target && !note.isMultiSelect && groupMatches(note,target)) outline.element('marker', 'target', target);
    peek.replaceChildren(h('b', {}, [nameOf(note), SAY[stateOf(note)]].filter(Boolean).join(' · ')), h('span', {}, note.comment || ''));
    peek.hidden = false;
    const r = el.getBoundingClientRect(), w = peek.offsetWidth, height = peek.offsetHeight;
    peek.style.left = Math.max(12, Math.min(r.right + 6, innerWidth - w - 12)) + 'px';
    peek.style.top = Math.max(12, Math.min(r.top, innerHeight - height - 12)) + 'px';
  }
  function unlook() { peek.hidden = true; outline.clear('marker'); }

  function make(id) {
    const m = { note: null, el: null };
    const show = () => { if (!flow.state.composing) look(m); };
    m.el = h('button', { type: 'button', class: 'sat-marker', 'data-annotation-marker': '', 'data-kit-note': id, onclick: () => { unlook(); onOpen(m.note, m.el); }, onmouseenter: show, onmouseleave: unlook, onfocus: () => { if (m.el.matches(':focus-visible')) show(); }, onblur: unlook });
    // Tracking may already be scheduled for the next animation frame.
    // Do not expose a 3D pin at the origin before its first projection.
    m.el.hidden = true;
    return m;
  }

  function render(notes = list) {
    list = notes;
    const show = flow.state.open && flow.state.markers;
    if (window.__SAT_MARKERS_SHOWN__ !== show) {
      window.__SAT_MARKERS_SHOWN__ = show;
      document.dispatchEvent(new CustomEvent('show-and-tell:markers'));
    }
    page.hidden = pinned.hidden = !show;
    if (!show) unlook();
    const seen = new Set();
    notes.filter((n) => hasPlace(n) && belongs(n)).forEach((n, i) => {
      const id = String(n.id); seen.add(id);
      let m = drawn.get(id);
      if (!m) drawn.set(id, m = make(id));
      m.note = n;
      const el = m.el, state = stateOf(n), mine = isMine(n), number = String(i + 1);
      if (el.textContent !== number) el.textContent = number;
      el.dataset.by = mine ? 'me' : 'other';
      el.toggleAttribute('data-kind', false); if (n.isMultiSelect || n.box) el.dataset.kind = 'box';
      if (state) el.dataset.state = state; else delete el.dataset.state;
      el.setAttribute('aria-label', [`Note ${number} by ${nameOf(n)}: ${String(n.comment || '').slice(0, 160)}`, SAY[state]].filter(Boolean).join('. '));
      const layer = n.isFixed || partOf(n) ? pinned : page;
      if (partOf(n)) m.canvas = pickTarget([n.elementPath, n.selector], noteHints(n));
      else el.hidden = false;
      if (el.parentNode !== layer) layer.append(el);
      if (!n.isFixed && !partOf(n)) {
        const at = window.__SAT_MARKER_AT__?.(n);
        if (!at && !el.style.left) { el.style.left = (Number(n.x) || 0) + '%'; el.style.top = (Number(n.y) || 0) + 'px'; }
      }
    });
    for (const [id, m] of drawn) if (!seen.has(id)) { if (m.el.matches(':hover,:focus')) unlook(); m.el.remove(); drawn.delete(id); }
    key = keyNow();
    settle();
    track();
  }
  const keyNow = () => list.filter(belongs).map((n) => n.id).join();

  // Track only when a surface marker is on. Never raycast again while the camera
  // moves. The ordinary half-second layout pass rebinds a replaced canvas.
  let animation = 0;
  function track() {
    if (animation || page.hidden) return;
    const frames = new Map(), taken = [], view = { width: innerWidth, height: innerHeight };
    const room = matchMedia('(pointer: coarse)').matches ? TOUCH : MARKER + 4;
    let any = false;
    for (const { note, el, canvas } of drawn.values()) {
      if (!partOf(note)) continue;
      any = true;
      let at = null;
      if (canvas && onPage(canvas) && (!recordPath(note.elementPath) ||
          (recordVisible(canvas) && pickTarget([note.elementPath], noteHints(note)) === canvas))) {
        if (note.surface) {
          let state = frames.get(canvas);
          if (!state) frames.set(canvas, state = new Map());
          if (!state.has('surface')) {
            try { state.set('surface', surfaceFrame(canvas) || null); } catch { state.set('surface', null); }
          }
          at = partPlace(canvas, note.surface, false, state.get('surface'));
        } else if (hasThree(canvas)) {
          let views = frames.get(canvas);
          if (!views) frames.set(canvas, views = new Map());
          const key = note.three.view?.join(',') || '';
          if (!views.has(key)) {
            try { views.set(key, threeFrame(canvas, note.three.view)); } catch { views.set(key, null); }
          }
          at = partPlace(canvas, note.three, false, views.get(key));
        } else if (note.point?.display && onScreen(canvas)) at = pinnedAt(note, canvas);
      }
      el.hidden = !at || at.x < 0 || at.x > view.width || at.y < 0 || at.y > view.height;
      if (el.hidden) continue;
      const spot = pinnedSpot(at, taken, view, room);
      taken.push(spot);
      if (el.style.left !== spot.x + 'px') el.style.left = spot.x + 'px';
      if (el.style.top !== spot.y + 'px') el.style.top = spot.y + 'px';
    }
    if (any) animation = requestAnimationFrame(() => { animation = 0; track(); });
  }

  /** Keep the layer's corner on the page's own, whatever the body's margin or position, and pinned markers on their elements. */
  function settle() {
    if (page.hidden) return;
    const r = page.getBoundingClientRect(), dx = Math.round(r.left + scrollX), dy = Math.round(r.top + scrollY);
    if (dx || dy) { page.style.left = (parseFloat(page.style.left) || 0) - dx + 'px'; page.style.top = (parseFloat(page.style.top) || 0) - dy + 'px'; }
    page.style.width = document.documentElement.clientWidth + 'px';
    const taken = [], view = { width: document.documentElement.clientWidth, height: innerHeight };
    const room = matchMedia('(pointer: coarse)').matches ? TOUCH : MARKER + 4;
    for (const m of drawn.values()) {
      const { note, el } = m;
      if (partOf(note)) {
        if (!m.canvas || !onPage(m.canvas) || recordPath(note.elementPath)) m.canvas = pickTarget([note.elementPath, note.selector], noteHints(note));
        continue;
      }
      if (!note.isFixed) continue;
      const target = note.isMultiSelect ? null : pickTarget([note.elementPath, note.selector], noteHints(note));
      if (note.reviewContext?.group || recordPath(note.elementPath)) {
        el.hidden = !recordVisible(target) || !groupMatches(note,target);
        if (el.hidden) continue;
      } else {
        // A dialog that has closed, a notice that went: its marker goes with it, and comes back with it.
        el.hidden = target ? !shownInPage(target) : false;
        if (lost(note, target)) el.hidden = true;
        if (el.hidden) continue;
      }
      const spot = pinnedSpot(pinnedAt(note, target), taken, view, room);
      taken.push(spot);
      el.style.left = spot.x + 'px'; el.style.top = spot.y + 'px';
    }
  }

  // A film moves on, a game stops, a window crosses a width: which notes belong changes with no note changing.
  const timer = setInterval(() => { if (page.hidden) return; if (keyNow() !== key) render(); else settle(); scheduleMarkers(); }, 500); // what moved with no scroll or resize: a banner in a scroller, a frame
  for (const e of ['show-and-tell:moment', 'show-and-tell:insets']) document.addEventListener(e, () => { if (keyNow() !== key) render(); });
  addEventListener('resize', () => render());
  flow.on((s, was) => { if (s.open !== was.open || s.markers !== was.markers) render(); if (s.composing && !was.composing) unlook(); });
  return { render, canvas: (id) => drawn.get(String(id))?.canvas, destroy: () => { clearInterval(timer); cancelAnimationFrame(animation); } };
}
