/** What is being pointed at, drawn over the page: never clickable, never in its layout. */
import { h } from './dom.js';
import { onPage, pageRect } from '../selector.js';

const edges = (r) => ({ left: r.left, top: r.top, width: r.width ?? r.right - r.left, height: r.height ?? r.bottom - r.top });

export function createOutline(root) {
  const layer = h('div', { class: 'sat-outlines', 'aria-hidden': 'true' });
  root.append(layer);
  const groups = new Map(); // name → { nodes, place }
  let frame = 0;

  function drop(name) { for (const n of groups.get(name)?.nodes || []) n.remove(); groups.delete(name); }
  function box(kind, r) {
    const n = h('div', { class: 'sat-outline', 'data-kind': kind }), e = edges(r);
    for (const k of Object.keys(e)) n.style[k] = e[k] + 'px';
    return n;
  }
  function named(text, r) {
    const n = h('div', { class: 'sat-name' }, text);
    layer.append(n);
    const e = edges(r), w = n.offsetWidth, height = n.offsetHeight;
    n.style.left = Math.max(8, Math.min(e.left, innerWidth - w - 8)) + 'px';
    n.style.top = Math.max(8, Math.min(e.top - height - 4 < 8 ? e.top + 6 : e.top - height - 4, innerHeight - height - 8)) + 'px';
    return n;
  }
  /** `rects()` is asked again whenever the page moves under the outline. */
  function show(name, kind, rects, label = '') {
    drop(name);
    const list = rects().filter((r) => edges(r).width > 0 || edges(r).height > 0);
    if (!list.length) { if (name !== 'hover') groups.set(name, { nodes: [], again: () => show(name, kind, rects, label) }); return; }
    const nodes = list.map((r) => box(kind, r));
    layer.append(...nodes);
    if (label) nodes.push(named(label, list[0]));
    groups.set(name, { nodes, again: () => show(name, kind, rects, label) });
  }
  const element = (name, kind, el, label) => show(name, kind, () => (onPage(el) ? [pageRect(el)] : []), label);
  function moved() {
    if (frame || !groups.size) return;
    frame = requestAnimationFrame(() => { frame = 0; groups.delete('hover') && layer.querySelectorAll('[data-kind=hover],.sat-name').forEach((n) => n.remove()); for (const g of [...groups.values()]) g.again(); });
  }
  addEventListener('scroll', moved, { capture: true, passive: true });
  addEventListener('resize', moved);
  document.addEventListener('show-and-tell:insets', moved);
  return { show, element, clear: drop, moved };
}
