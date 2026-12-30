// What is seen over a stopped game, whether or not it takes clicks.
const OURS = '[data-feedback-toolbar],[data-sat-root],[data-sat-toolbar],[data-annotation-marker],[data-annotation-popup],#sat-root';

/**
 * A score or a button drawn over a stopped game that lets clicks through, as most
 * do. The browser doesn't report those under the pointer, a reviewer sees them.
 */
export function lyingOver(x, y) {
  if (!window.__SAT_GAME__?.frozen) return null;
  const hit = (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom; let found = null;
  for (const n of document.body.querySelectorAll('*')) {
    if (n.localName === 'canvas' || !hit(n.getBoundingClientRect()) || n.closest(OURS) || getComputedStyle(n).pointerEvents !== 'none' || !n.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (n.matches('img,svg,video')) { found = n; continue; }
    const text = [...n.childNodes].filter((c) => c.nodeType === 3 && c.data.trim()); if (!text.length) continue;
    const range = document.createRange(); if (text.some((c) => { range.selectNodeContents(c); return [...range.getClientRects()].some(hit); })) found = n;
  }
  return found;
}
