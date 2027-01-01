/**
 * Keep our own controls in the page and usable, whatever the page does around them.
 *
 *  - `inert`: a page that expands a frame or opens a dialog often marks every other
 *    child of <body> inert. Ours are children of <body> too. Only `inert` on our own
 *    hosts is undone; the page's elements and what we make inert ourselves are left.
 *  - a native modal (`<dialog>.showModal()`): the browser makes everything outside it
 *    inert, with no attribute to undo. So our hosts move into the dialog while it is
 *    open, inside one popover. That puts them above it, and keeps the dialog's own
 *    transform and overflow from moving or cutting them.
 *  - a new <body>: Astro's client router and Turbo swap it on navigation, and ours
 *    went with the old one while picking still took every click. They move across.
 *
 * Nothing polls while none of this is going on, and nothing watches the page's tree.
 *
 * Out of reach: `inert` on <html> or <body>, native fullscreen of an element, and a
 * page that covers the bar.
 */
import { keyTakers } from './listen.js';

const HOST = '#sat-root,[data-feedback-toolbar]';
const STYLES = 'style:is([data-feedback-toolbar],[data-sat-chrome],[data-sat-popup],[data-sk-fonts],[data-sat-ours])';
// A page with its own observer could put `inert` straight back, and two observers
// answering each other never yield. Past this many in a second, the page wins.
const TRIES = 10, WINDOW = 1000;
const STAGE = { position: 'fixed', inset: 'auto', width: '0', height: '0', margin: '0', padding: '0', border: '0', overflow: 'visible', background: 'none', display: 'block', 'max-width': 'none', 'max-height': 'none', transform: 'none', opacity: '1' };

export function keepChromeAvailable() {
  const hosts = new Map(); // host → { since, tries }
  const styles = new Set();
  const modals = [];       // native modal dialogs, the last one opened on top
  let body = document.body, stage = null, watch = 0, held = null;
  // What of ours has focus. Taken out of the page with its <body>, it loses it without a word.
  const deepest = (e) => { const n = e.composedPath()[0]; return n instanceof Element && e.composedPath().some((x) => hosts.has(x)) ? n : null; };
  addEventListener('focusin', (e) => { held = deepest(e); }, true);
  addEventListener('focusout', (e) => { if (!e.relatedTarget && document.body === body && body.isConnected) { const was = held; setTimeout(() => { if (held === was && document.body === body) held = null; }, 0); } }, true);
  const home = () => stage || document.body;

  const observer = new MutationObserver((records) => {
    for (const r of records) for (const n of r.addedNodes) { if (r.target === document.head) keepStyle(n); else add(n); }
    sweep();
  });
  const keepStyle = (n) => { if (n.nodeType === 1 && n.matches(STYLES)) styles.add(n); };
  function add(n) {
    if (n.nodeType !== 1 || n.parentNode !== document.body || !n.matches(HOST) || hosts.has(n)) return;
    hosts.set(n, { since: 0, tries: 0 });
    observer.observe(n, { attributes: true, attributeFilter: ['inert'] });
    if (stage) stage.append(n); // made while a dialog is open: it belongs up there too
  }
  function sweep() {
    // The viewport simulator makes our other hosts inert on purpose (viewport.js).
    const simulating = document.documentElement.classList.contains('sk-simulating');
    for (const [host, seen] of hosts) {
      if (!host.parentNode) { hosts.delete(host); continue; } // taken away by its own layer. In an old <body> it is still ours to move
      if (simulating || !host.hasAttribute('inert')) continue;
      const now = performance.now();
      if (now - seen.since > WINDOW) { seen.since = now; seen.tries = 0; }
      if (seen.tries++ < TRIES) host.removeAttribute('inert');
    }
  }
  const watchBody = () => { observer.observe(document.body, { childList: true }); observer.observe(document.head, { childList: true }); for (const n of document.body.children) add(n); };

  /** Move every host, and keep the keyboard where it was. */
  function moveTo(place) {
    let focus = document.activeElement; while (focus?.shadowRoot?.activeElement) focus = focus.shadowRoot.activeElement;
    const ours = focus && [...hosts.keys()].some((h) => h.contains(focus) || h.contains(focus.getRootNode().host));
    for (const h of hosts.keys()) if (h.parentNode !== place) place.append(h);
    if (ours && focus.isConnected) focus.focus({ preventScroll: true });
    document.dispatchEvent(new CustomEvent('show-and-tell:home'));
  }

  // ---- a native modal ----
  const isModal = (d) => { try { return d.isConnected && d.open && d.matches('dialog:modal') && d.getClientRects().length > 0; } catch { return false; } };
  // Markers are placed in page coordinates, so the stage starts where the page does.
  const align = () => { if (stage) { stage.style.setProperty('left', -scrollX + 'px', 'important'); stage.style.setProperty('top', -scrollY + 'px', 'important'); } };
  // What is pressed or typed in our hosts is not the dialog's: many close on a click outside
  // their own box, or submit on Enter.
  const keepIn = (e) => e.stopPropagation();
  function settle() {
    for (let i = modals.length - 1; i >= 0; i--) if (!isModal(modals[i])) modals.splice(i, 1);
    const top = modals.at(-1) || null;
    if (top ? stage?.parentNode === top : !stage) return;
    const old = stage; stage = null;
    if (top) {
      stage = document.createElement('div');
      for (const [k, v] of Object.entries(STAGE)) stage.style.setProperty(k, v, 'important');
      stage.setAttribute('data-sat-stage', ''); stage.setAttribute('data-feedback-toolbar', ''); stage.setAttribute('data-sk-no-edit', '');
      for (const t of ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchend', 'focusin', 'focusout', 'keyup', 'keypress', 'beforeinput', 'input', 'change', 'paste']) stage.addEventListener(t, keepIn);
      stage.addEventListener('keydown', (e) => { if (e.key === 'Escape') return; e.stopPropagation(); for (const take of keyTakers) take(e); }); // ours for Esc listen on the document
      top.append(stage);
      if (stage.showPopover) { stage.popover = 'manual'; try { stage.showPopover(); } catch { /* shown in the dialog itself */ } }
      align();
    }
    moveTo(home()); old?.remove();
    clearInterval(watch); watch = top ? setInterval(settle, 400) : 0; // a dialog taken out of the page says nothing when it goes
  }
  new MutationObserver((records) => {
    // Closed and opened again at once: it is the same one, above our popover now.
    for (const { target: d } of records) if (stage && d === stage.parentNode && isModal(d) && stage.hidePopover) { try { stage.hidePopover(); stage.showPopover(); } catch { /* shown in the dialog itself */ } }
    for (const { target: d } of records) if (d.localName === 'dialog' && isModal(d) && !modals.includes(d)) { modals.push(d); d.addEventListener('close', settle, { once: true }); }
    settle();
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['open'] });
  addEventListener('scroll', align, { passive: true, capture: true });
  // While the review has the keyboard, Esc closes what is open of ours, one thing at a time. The
  // browser would close the dialog with the same press, unless it is told not to before any of our
  // own listeners look. They ask each other whether a press was used, so that has to stay true.
  addEventListener('keydown', (e) => {
    if (!stage || e.key !== 'Escape' || e.defaultPrevented || !(window.__SHOW_AND_TELL__?.keys?.owner === 'review' || window.__SAT_NATIVE__?.usingPage)) return; // in Use the page, Esc puts the bar away
    e.preventDefault();
    let used = false;
    Object.defineProperties(e, { defaultPrevented: { configurable: true, get: () => used }, preventDefault: { configurable: true, value: () => { used = true; } } });
  }, true);

  // ---- a new <body> ----
  new MutationObserver(() => {
    if (!document.body || document.body === body) return;
    body = document.body;
    observer.disconnect(); stage = null; modals.length = 0;
    for (const s of styles) if (!s.isConnected) document.head.append(s);
    const had = held; moveTo(body);
    if (had?.isConnected && (!document.activeElement || document.activeElement === body)) had.focus({ preventScroll: true });
    for (const h of hosts.keys()) observer.observe(h, { attributes: true, attributeFilter: ['inert'] });
    watchBody(); sweep();
    document.dispatchEvent(new CustomEvent('show-and-tell:body'));
  }).observe(document.documentElement, { childList: true });

  for (const n of document.head.querySelectorAll(STYLES)) keepStyle(n);
  watchBody(); sweep();
  for (const d of document.querySelectorAll('dialog[open]')) if (isModal(d)) modals.push(d);
  settle();
}
