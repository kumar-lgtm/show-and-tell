/** Shared focus, touch and review controls. Component styles live in native/. */
import { ACCENT, ACCENT_TINT, ACCENT_SOFT, FOCUS, INK, CHALK } from "./brand.js";
export { ACCENT, ACCENT_TINT };

export function chromeCSS() {
  return `
    /* Reduced motion reaches the comment popup and the markers too (the bar
       already honoured it). A near-zero duration, not none: the popup is
       invisible until its entrance animation has filled. */
    @media (prefers-reduced-motion: reduce) {
      [data-sat-root] [data-annotation-popup], [data-sat-root] [data-annotation-marker], [data-sat-root] [data-kit-note] {
        animation-duration: .01ms !important; animation-delay: 0s !important; transition-duration: .01ms !important;
      }
    }
    /* A field under 16px makes iOS Safari zoom the whole page when it takes focus. */
    @media (pointer: coarse) {
      [data-sat-root] [data-annotation-popup] textarea { font-size: 16px !important; }
    }
    html [data-sat-toolbar] .sk-review-controls button[aria-pressed=true] {
      background: ${ACCENT_SOFT} !important; color: ${CHALK} !important;
    }
    /* Light theme: a pale tomato fill with ink text. */
    html [data-sat-root][data-sat-theme="light"] [data-sat-toolbar] .sk-review-controls button[aria-pressed=true],
    html [data-sat-root][data-sat-theme="light"] .sk-review-controls button[aria-pressed=true] { background: #FFDDD1 !important; color: ${INK} !important; }
    html [data-sat-root] textarea:focus-visible,
    html [data-sat-toolbar] button:focus-visible,
    html [data-sat-root] button:focus-visible { outline: 2px solid ${FOCUS} !important; outline-offset: 1px; }
    /* Yellow is 1.5:1 on paper: the light theme's ring is ink. */
    html [data-sat-root][data-sat-theme="light"] textarea:focus-visible,
    html [data-sat-root][data-sat-theme="light"] [data-sat-toolbar] button:focus-visible,
    html [data-sat-root][data-sat-theme="light"] button:focus-visible { outline-color: ${INK} !important; }
    /* The agent's markers: a 44px target on touch, drawn at 22px. */
    /* markerStyle sets display inline. Respect the shared visibility switch. */
    .sk-crit-dot[hidden] { display: none !important; }
    .sk-crit-dot::before { content: ""; position: absolute; inset: -11px; }
    @media (pointer: fine) { .sk-crit-dot::before { display: none; } }
    /* The marker sits just left of what it points at, so its target grows
       away from that text: 44px square, flush with the marker's right edge.
       Grown 11px on every side, it covered the paragraph's first word, and a
       tap there opened From the agent (UX review 4, N15). Its bottom edge is
       the marker's too: centred, it still reached 11px down into the first
       line (UX review 5, N15). */
    /* Placed, the marker says how far its target grows each way (ui.js
       layoutMarkers, --sk-hit): only into space with no line of text, its
       target's or a neighbour's. Under a heading, up and left took taps on
       the heading's last word (UX review 6, N2). */
    @media (pointer: coarse) { .sk-crit-dot::before { inset: var(--sk-hit, calc(100% - 44px) 0 0 calc(100% - 44px)); } }
    /* The reviewer's markers, the same way (N13). */
    @media (pointer: coarse) {
      [data-sat-root] [data-annotation-marker]::before { content: ""; position: absolute; inset: var(--sk-hit, -11px); border-radius: 50%; }
    }
    /* A page that sets its buttons or labels in capitals (games do) must not set ours. */
    [data-annotation-popup], [data-annotation-popup] *, [data-sat-toolbar], [data-sat-toolbar] * { text-transform: none !important; letter-spacing: normal !important; }
    .sk-crit-dot:focus-visible { outline: 2px solid ${INK}; outline-offset: 2px; box-shadow: 0 0 0 4px ${FOCUS}; }
  `;
}

let installed;
/** Add the stylesheet once. Safe to call from any layer. */
export function installChromeCSS() {
  if (typeof document === "undefined" || !document.head) return;
  if (installed?.isConnected) return;
  installed = document.createElement("style");
  installed.dataset.satChrome = "";
  installed.textContent = chromeCSS();
  document.head.append(installed);
}
