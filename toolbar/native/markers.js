/**
 * A numbered button beside each open note's element.
 *
 * Where one goes is ui.js's to say, with the agent's markers in the same count,
 * so the two never cover each other or a line of text. It finds these by
 * `data-kit-note`. A note pinned to the window (a header, a floating button) it
 * leaves to us.
 */
import { h } from './dom.js';
import { noteHints, pickTarget } from '../../server/target.js';
import { noteElement, onScreen } from '../ui.js';
import { pageRect } from '../selector.js';

const placed = (n) => Number.isFinite(Number(n.x)) && Number.isFinite(Number(n.y)) && (Number(n.x) !== 0 || Number(n.y) !== 0);
/** Has it anywhere to sit? General voice notes and All text edits do not: they live in the inbox. */
export const hasPlace = (n) => placed(n) || !!(n.elementPath || n.selector);
/** Which note is waiting on somebody, in one word, or ''. */
export const stateOf = (n) => (n.refused ? 'refused' : n.unsent ? 'unsent' : n.replies?.at?.(-1)?.from === 'agent' ? 'question' : '');
const SAY = { refused: 'Not saved. Open it to try again.', unsent: 'Not saved yet.', question: 'The agent has a question.' };

export function createMarkers({ root, flow, outline, belongs, isMine, nameOf, onOpen }) {
  const page = h('div', { class: 'sat-markers', role: 'group', 'aria-label': 'Notes on this page' });
  const pinned = h('div', { class: 'sat-markers', 'data-pinned': '', role: 'group', 'aria-label': 'Notes on fixed parts of this page' });
  const peek = h('div', { class: 'sat-peek', 'aria-hidden': 'true', hidden: true });
  root.append(page, pinned, peek);
  const drawn = new Map(); // id → {el, note}
  let list = [], key = '';

  function look(m) {
    const { note, el } = m, target = note.isFixed ? pickTarget([note.elementPath, note.selector], noteHints(note)) : noteElement(note);
    if (target && !note.isMultiSelect) outline.element('marker', 'target', target);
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
      const layer = n.isFixed ? pinned : page;
      if (el.parentNode !== layer) layer.append(el);
      if (!n.isFixed) {
        const at = window.__SAT_MARKER_AT__?.(n);
        if (!at && !el.style.left) { el.style.left = (Number(n.x) || 0) + '%'; el.style.top = (Number(n.y) || 0) + 'px'; }
      }
    });
    for (const [id, m] of drawn) if (!seen.has(id)) { if (m.el.matches(':hover,:focus')) unlook(); m.el.remove(); drawn.delete(id); }
    key = keyNow();
    settle();
  }
  const keyNow = () => list.filter(belongs).map((n) => n.id).join();

  /** Keep the layer's corner on the page's own, whatever the body's margin or position, and pinned markers on their elements. */
  function settle() {
    if (page.hidden) return;
    const r = page.getBoundingClientRect(), dx = Math.round(r.left + scrollX), dy = Math.round(r.top + scrollY);
    if (dx || dy) { page.style.left = (parseFloat(page.style.left) || 0) - dx + 'px'; page.style.top = (parseFloat(page.style.top) || 0) - dy + 'px'; }
    page.style.width = document.documentElement.clientWidth + 'px';
    for (const { note, el } of drawn.values()) {
      if (!note.isFixed) continue;
      const target = note.isMultiSelect ? null : pickTarget([note.elementPath, note.selector], noteHints(note));
      if (target && onScreen(target)) { const t = pageRect(target); el.style.left = Math.max(12, t.left - 6) + 'px'; el.style.top = Math.max(12, t.top - 6) + 'px'; }
      else { el.style.left = (Number(note.x) || 0) + '%'; el.style.top = (Number(note.y) || 0) + 'px'; }
    }
  }

  // A film moves on, a game stops, a window crosses a width: which notes belong changes with no note changing.
  const timer = setInterval(() => { if (page.hidden) return; if (keyNow() !== key) render(); else settle(); }, 500);
  for (const e of ['show-and-tell:moment', 'show-and-tell:insets']) document.addEventListener(e, () => { if (keyNow() !== key) render(); });
  addEventListener('resize', () => render());
  flow.on((s, was) => { if (s.open !== was.open || s.markers !== was.markers) render(); if (s.composing && !was.composing) unlook(); });
  return { render, destroy: () => clearInterval(timer) };
}
