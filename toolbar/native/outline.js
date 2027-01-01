/** What is being pointed at, drawn over the page: never clickable, never in its layout. */
import { partPlace } from '../surface.js';
import { h } from './dom.js';
import { onPage, pageRect } from '../selector.js';

const edges = (r) => ({ left: r.left, top: r.top, width: r.width ?? r.right - r.left, height: r.height ?? r.bottom - r.top });

// Convex outline of the projected box. For a flat tilted card this follows
// its four edges rather than the much larger axis-aligned rectangle.
export function hull(points) {
  const sorted = points.sort((a, b) => a.x - b.x || a.y - b.y);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2) {
        const a = out.at(-2), b = out.at(-1);
        if ((b.x - a.x) * (p.y - a.y) > (b.y - a.y) * (p.x - a.x)) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return [...half(sorted), ...half(sorted.reverse())].map((p) => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(' ');
}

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
  function named(text, r, hint) {
    const n = h('div', { class: 'sat-name', 'data-hint': hint || null }, text);
    layer.append(n);
    const e = edges(r), w = n.offsetWidth, height = n.offsetHeight;
    n.style.left = Math.max(8, Math.min(e.left, innerWidth - w - 8)) + 'px';
    n.style.top = Math.max(8, Math.min(e.top - height - 4 < 8 ? e.top + 6 : e.top - height - 4, innerHeight - height - 8)) + 'px';
    return n;
  }
  /** `rects()` is asked again whenever the page moves under the outline. */
  function show(name, kind, rects, label = '', hint = '') {
    drop(name);
    const list = rects().filter((r) => edges(r).width > 0 || edges(r).height > 0);
    if (!list.length) { if (name !== 'hover') groups.set(name, { nodes: [], again: () => show(name, kind, rects, label, hint) }); return; }
    const nodes = list.map((r) => box(kind, r));
    layer.append(...nodes);
    if (label) nodes.push(named(label, list[0], hint));
    groups.set(name, { nodes, again: () => show(name, kind, rects, label, hint) });
  }
  const element = (name, kind, el, label, hint) => show(name, kind, () => (onPage(el) ? [pageRect(el)] : []), label, hint);
  function object(name, canvas, t, label = '', hint = '') {
    drop(name);
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const polygon = document.createElementNS(svg.namespaceURI, 'polygon');
    svg.setAttribute('class', 'sat-object-outline');
    svg.dataset.kind = name;
    svg.append(polygon);
    layer.append(svg);
    const group = { nodes: [svg], again: () => {} };
    groups.set(name, group);
    let tag, last = '';
    function update() {
      if (groups.get(name) !== group) return;
      const r = partPlace(canvas, t, true);
      const points = r?.ordered ? r.points.map(p => p.x.toFixed(1)+','+p.y.toFixed(1)).join(' ') : r ? hull(r.points) : '';
      if (points !== last) {
        last = points;
        polygon.setAttribute('points', points);
        if (label) {
          tag?.remove();
          tag = points && named(label, r, hint);
          group.nodes = tag ? [svg, tag] : [svg];
        }
      }
      requestAnimationFrame(update);
    }
    update();
  }
  function redraw() {
    if (frame || !groups.size) return;
    frame = requestAnimationFrame(() => { frame = 0; for (const g of [...groups.values()]) g.again(); });
  }
  // Clear on movement, before the next frame can pick a new layer. A toolbar
  // measurement only needs to reposition the outlines, including the choice.
  function moved() { drop('hover'); redraw(); }
  addEventListener('scroll', moved, { capture: true, passive: true });
  addEventListener('resize', moved);
  document.addEventListener('show-and-tell:insets', redraw);
  return { show, element, object, clear: drop, moved };
}
