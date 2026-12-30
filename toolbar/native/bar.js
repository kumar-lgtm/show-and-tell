/**
 * The bar: a round button that opens into a row of controls.
 *
 * Closed, the shell itself is the button, as keyboard.js and a11y.js expect.
 * Open, it is only a container. review-tools.js puts the four modes, the inbox
 * and More in the row; the tools made here are what More lists and presses, and
 * they stand on their own when the review server is away and that layer never
 * starts.
 */
import { h, ICON } from './dom.js';
import { BAR, HOOK } from './hooks.js';
import { MARK } from '../brand-art.js';

const PLACE = 'feedback-toolbar-position';
/** The saved corner, if it is a place on this screen. */
export function savedPlace(raw, view) {
  try {
    const p = JSON.parse(raw);
    if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) return null;
    return p.y < 0 || p.y > view.height - 24 || p.x > view.width - 24 || p.x < -320 ? null : { x: p.x, y: p.y };
  } catch { return null; }
}

export function createBar({ root, flow, tools }) {
  const controls = h('div', { class: '' });
  const mark = h('span', { class: `sat-mark`, 'aria-hidden': 'true', svg: MARK });
  const shell = h('div', { class: '' }, mark, controls);
  const bar = h('div', { ...BAR, class: 'sat-bar' }, shell);
  const buttons = new Map();
  for (const t of tools) {
    const b = h('button', { type: 'button', class: 'sat-btn', 'aria-label': t.label, svg: ICON[t.icon] });
    b.addEventListener('click', (e) => { e.stopPropagation(); t.press(b); });
    // The text comes first and alone: review-tools.js reads "Exit" from it.
    controls.append(h('div', { class: `sat-tool` }, b, h('span', { class: `sat-tip`, 'aria-hidden': 'true' }, t.label, t.key && h('span', {}, t.key))));
    buttons.set(t.id, b);
  }
  root.append(bar);

  function paint(s = flow.state) {
    shell.className = `sat-shell ${s.open ? HOOK.open : HOOK.closed}`;
    controls.className = `sat-controls ${s.open ? HOOK.shown : HOOK.hidden}`;
    controls.inert = !s.open;
    if (s.open) { shell.removeAttribute('role'); shell.removeAttribute('tabindex'); }
    else { shell.setAttribute('role', 'button'); shell.tabIndex = 0; }
    for (const t of tools) {
      const b = buttons.get(t.id), on = t.on?.(s);
      if (on !== undefined) { b.dataset.active = String(on); if (!t.names) b.setAttribute('aria-pressed', String(on)); }
      if (t.names) { const name = t.names(s); b.setAttribute('aria-label', name); b.nextSibling.firstChild.data = name; }
    }
  }

  let dragged = false, drag = null;
  shell.addEventListener('click', () => {
    if (dragged) { dragged = false; return; }
    if (!flow.state.open) flow.set({ open: true });
  });
  // The closed button can be dragged by itself; open, the grip does it (review-tools.js).
  shell.addEventListener('pointerdown', (e) => {
    dragged = false;
    if (flow.state.open || e.button !== 0) return;
    const r = bar.getBoundingClientRect();
    drag = { x: e.clientX, y: e.clientY, left: r.left, top: r.top };
    shell.setPointerCapture(e.pointerId);
  });
  shell.addEventListener('pointermove', (e) => {
    if (!drag || (!dragged && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) <= 6)) return;
    dragged = true;
    const r = bar.getBoundingClientRect(), v = shell.getBoundingClientRect(), off = v.left - r.left;
    const at = { x: Math.max(12 - off, Math.min(drag.left + e.clientX - drag.x, innerWidth - 12 - off - v.width)), y: Math.max(12, Math.min(drag.top + e.clientY - drag.y, innerHeight - r.height - 12)) };
    document.dispatchEvent(new CustomEvent('show-and-tell:toolbar-position', { detail: at }));
    try { localStorage.setItem(PLACE, JSON.stringify(at)); } catch { /* private mode */ }
  });
  for (const t of ['pointerup', 'pointercancel']) shell.addEventListener(t, () => { drag = null; });

  function moveTo({ x, y }) {
    Object.assign(bar.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
    bar.toggleAttribute('data-low', y < innerHeight / 2); // near the top edge: what it opens goes below it
  }
  document.addEventListener('show-and-tell:toolbar-position', (e) => { if (Number.isFinite(e.detail?.x) && Number.isFinite(e.detail?.y)) moveTo(e.detail); });
  let saved = null; try { saved = localStorage.getItem(PLACE); } catch { /* private mode */ }
  const was = savedPlace(saved, { width: innerWidth, height: innerHeight });
  if (was) moveTo(was);

  paint(); flow.on(paint);
  return { bar, shell, button: (id) => buttons.get(id) };
}
