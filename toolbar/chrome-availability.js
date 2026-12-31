/**
 * Keep our own controls usable when the page makes everything around a layer inert.
 *
 * A page that expands a frame or opens a dialog often marks every other child of
 * <body> `inert`. Our hosts are children of <body> too, so the bar would stay
 * visible while each press on it fell through to what is underneath.
 *
 * Only `inert` on our own hosts is undone. The page's elements, and what we make
 * inert inside a host (hidden controls, a closed Settings), are never touched.
 * Nothing polls and nothing watches the page's tree: one observer hears direct
 * children of <body> come and go, and `inert` on our hosts alone.
 *
 * Out of reach: `inert` on <html>, <body> or a wrapper, a native modal dialog or
 * native fullscreen (both block the rest without the attribute), and a page that
 * covers the bar or pulls focus back to itself.
 */
const HOST = '#sat-root,[data-feedback-toolbar]';
// A page with its own observer could put `inert` straight back, and two observers
// answering each other never yield. Past this many in a second, the page wins.
const TRIES = 10, WINDOW = 1000;

export function keepChromeAvailable() {
  const hosts = new Map(); // host → { since, tries }
  const observer = new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) add(n);
    sweep();
  });
  function add(n) {
    if (n.nodeType !== 1 || n.parentNode !== document.body || !n.matches(HOST) || hosts.has(n)) return;
    hosts.set(n, { since: 0, tries: 0 });
    observer.observe(n, { attributes: true, attributeFilter: ['inert'] });
  }
  function sweep() {
    // The viewport simulator makes our other hosts inert on purpose (viewport.js).
    const simulating = document.documentElement.classList.contains('sk-simulating');
    for (const [host, seen] of hosts) {
      if (host.parentNode !== document.body) { hosts.delete(host); continue; }
      if (simulating || !host.hasAttribute('inert')) continue;
      const now = performance.now();
      if (now - seen.since > WINDOW) { seen.since = now; seen.tries = 0; }
      if (seen.tries++ < TRIES) host.removeAttribute('inert');
    }
  }
  observer.observe(document.body, { childList: true });
  for (const n of document.body.children) add(n);
  sweep();
}
