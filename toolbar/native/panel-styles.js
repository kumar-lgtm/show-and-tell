/**
 * Panel, thread and agent-marker styling, drawn from the brand tokens.
 *
 *   baseCSS()      tokens, reset, panel frame and controls for a shadow root
 *   threadCSS()    messages in a conversation; append after baseCSS()
 *   markerStyle()  inline styles for an agent's marker in the page itself
 *
 * Secondary text is a solid shade, not a faded one, so its contrast is the
 * same on every surface. test/panel-styles.test.mjs measures all of them.
 */
import {
  INK, RAISED, CHALK, PAPER, ACCENT, ON_ACCENT, ACCENT_TINT, ACCENT_INK, ACCENT_SOFT,
  FOCUS, FONT, DISPLAY, MONO, RADIUS, INK_RGB,
} from "../brand.js";

export function baseCSS() {
  return `
:host {
  all: initial;
  display: contents;
  font: 400 13px/1.45 var(--sk-font);
  color: var(--sk-text);
  color-scheme: dark;
  --sk-ring: 0 2px 6px rgba(${INK_RGB},.16), 0 16px 40px rgba(${INK_RGB},.28);
  --sk-surface: ${INK};
  --sk-raised: ${RAISED};
  --sk-hover: #373252;
  --sk-hairline: #454060;
  --sk-control-edge: #918BAA;
  --sk-text: ${CHALK};
  --sk-text-2: #DAD0CC;
  --sk-text-3: #BCB3BC;
  --sk-accent: ${ACCENT};
  --sk-on-accent: ${ON_ACCENT};
  --sk-accent-text: ${ACCENT_TINT};
  --sk-accent-hover: #FF7459;
  --sk-selected: ${ACCENT_SOFT};
  --sk-focus: ${FOCUS};
  --sk-font: ${FONT};
  --sk-display: ${DISPLAY};
  --sk-mono: ${MONO};
  --sk-r-control: ${RADIUS.control};
  --sk-r-panel: ${RADIUS.panel};
}
:host([data-sk-theme=light]) {
  color-scheme: light;
  --sk-surface: ${PAPER};
  --sk-raised: #F7EFE1;
  --sk-hover: #EFE5D3;
  --sk-hairline: #DCD0BC;
  --sk-control-edge: #7D7688;
  --sk-text: ${INK};
  --sk-text-2: #464059;
  --sk-text-3: #5C566C;
  --sk-accent-text: ${ACCENT_INK};
  --sk-selected: #FFE1D8;
  --sk-focus: ${INK};
}
*, *::before, *::after { box-sizing: border-box; }
:host([hidden]), [hidden] { display: none !important; }

.panel {
  position: fixed;
  z-index: 2147483644;
  display: flex;
  flex-direction: column;
  max-width: 100vw;
  max-height: 100vh;
  max-height: 100dvh;
  overflow: hidden;
  border: 1px solid var(--sk-hairline);
  border-radius: var(--sk-r-panel);
  background: var(--sk-surface);
  color: var(--sk-text);
  font: 400 13px/1.45 var(--sk-font);
  text-align: start;
  box-shadow: var(--sk-ring);
  -webkit-font-smoothing: antialiased;
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
}
.hd {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 6px 7px 6px 14px;
  border-bottom: 1px solid var(--sk-hairline);
}
.sk-title {
  min-width: 0;
  margin: 0;
  overflow: hidden;
  color: var(--sk-text);
  font: 700 15px/1.3 var(--sk-display);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--sk-accent); }
.grow { flex: 1 1 0; min-width: 0; }
.body {
  flex: 1 1 auto;
  min-height: 0;
  padding: 12px 14px 14px;
  overflow: hidden auto;
  overflow-wrap: anywhere;
  overscroll-behavior: contain;
  scrollbar-color: var(--sk-control-edge) transparent;
  scrollbar-width: thin;
}

button, textarea { margin: 0; font: inherit; color: inherit; letter-spacing: inherit; }
button {
  -webkit-appearance: none;
  appearance: none;
  touch-action: manipulation;
  -webkit-tap-highlight-color: transparent;
  cursor: pointer;
  transition: background-color .12s ease-out, border-color .12s ease-out, color .12s ease-out;
}
button svg { display: block; flex: none; width: 16px; height: 16px; pointer-events: none; }

button.primary, button.ghost, .chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 30px;
  padding: 4px 12px;
  border: 1px solid transparent;
  border-radius: var(--sk-r-control);
  font-weight: 600;
  line-height: 1.3;
}
button.primary { background: var(--sk-accent); color: var(--sk-on-accent); }
button.ghost { border-color: var(--sk-control-edge); background: transparent; color: var(--sk-text); }
.chip {
  min-height: 28px;
  padding: 3px 10px;
  border-color: var(--sk-hairline);
  border-radius: ${RADIUS.pill};
  background: var(--sk-raised);
  color: var(--sk-text-2);
  font-size: 12px;
  font-weight: 500;
}
.chip[aria-pressed=true] {
  border-color: var(--sk-accent-text);
  background: var(--sk-selected);
  color: var(--sk-text);
  font-weight: 650;
}
.iconbtn, button.sk-x {
  display: inline-flex;
  flex: none;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  color: var(--sk-text-2);
}

textarea {
  display: block;
  width: 100%;
  min-height: 64px;
  padding: 8px 10px;
  border: 1px solid var(--sk-control-edge);
  border-radius: ${RADIUS.field};
  background: var(--sk-raised);
  color: var(--sk-text);
  caret-color: var(--sk-accent-text);
  line-height: 1.45;
  resize: vertical;
}
textarea::placeholder { color: var(--sk-text-3); opacity: 1; }

.status {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  color: var(--sk-text-2);
  font-size: 12px;
  line-height: 1.4;
}
.status svg { flex: none; width: 14px; height: 14px; }
code, .mono { font-family: var(--sk-mono); font-size: 12px; }

@media (hover: hover) {
  button.primary:hover { background: var(--sk-accent-hover); }
  button.ghost:hover, .iconbtn:hover, button.sk-x:hover { background: var(--sk-hover); color: var(--sk-text); }
  .chip:hover { border-color: var(--sk-control-edge); color: var(--sk-text); }
  .chip[aria-pressed=true]:hover { border-color: var(--sk-accent-text); }
}

button:disabled, button[class]:disabled, button[class][aria-disabled=true] {
  border: 1px dashed var(--sk-control-edge);
  background: transparent;
  color: var(--sk-text-3);
  cursor: not-allowed;
}
textarea:disabled { border-style: dashed; background: transparent; color: var(--sk-text-3); cursor: not-allowed; resize: none; }

button.sk-x { min-height: 28px; width: 28px; height: 28px; }
.hd .sk-x { margin-left: auto; }
input[type=checkbox], input[type=radio] { accent-color: var(--sk-accent); }
:focus-visible { outline: 2px solid var(--sk-focus); outline-offset: 2px; }
.hd :focus-visible, textarea:focus-visible { outline-offset: 0; }

@media (pointer: coarse) {
  .hd { min-height: 52px; padding-block: 3px; }
  button, button.primary, button.ghost, .chip { min-width: 44px; min-height: 44px; }
  .iconbtn, button.sk-x { width: 44px; height: 44px; }
  textarea { min-height: 88px; font-size: 16px; }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation: none !important; transition: none !important; scroll-behavior: auto !important; }
}
@media (forced-colors: active) {
  .chip[aria-pressed=true] { forced-color-adjust: none; border-color: Highlight; background: Highlight; color: HighlightText; }
  button:disabled, button[class][aria-disabled=true] { border-color: GrayText; color: GrayText; }
}
`;
}

/** The speaker is named in .who; its shape (agent square, reviewer disc) repeats that. */
export function threadCSS() {
  return `
.thread { display: flex; flex-direction: column; gap: 8px; min-width: 0; margin: 0; padding: 0; list-style: none; }
.m {
  min-width: 0;
  margin: 0;
  padding: 8px 10px 9px;
  border: 1px solid var(--sk-hairline);
  border-radius: var(--sk-r-control);
  color: var(--sk-text);
  font-size: 13px;
  line-height: 1.5;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.m.agent { background: var(--sk-raised); }
.m.reviewer { background: var(--sk-surface); }
.who {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 0 0 3px;
  color: var(--sk-text-2);
  font-size: 12px;
  font-weight: 650;
  line-height: 1.4;
  white-space: normal;
}
.who::before { content: ""; flex: none; width: 8px; height: 8px; background: currentColor; }
.m.agent .who::before { border-radius: 2px; }
.m.reviewer .who { color: var(--sk-accent-text); }
.m.reviewer .who::before { border-radius: 50%; background: var(--sk-accent); }
`;
}

/**
 * Styles for an agent's marker, a <button> in the page. The caller sets left
 * and top to the marker's centre in page coordinates; the transform centres it.
 * `display` is left out on purpose: set inline, it would defeat `hidden`.
 * `outline` is left out so the focus rule can draw it.
 */
export function markerStyle() {
  return {
    position: "absolute",
    zIndex: "2147483634",
    boxSizing: "border-box",
    width: "auto",
    minWidth: "22px",
    maxWidth: "none",
    height: "22px",
    minHeight: "0",
    maxHeight: "none",
    margin: "0",
    padding: "0 4px",
    transform: "translate(-50%, -50%)",
    alignItems: "center",
    justifyContent: "center",
    border: "1.5px solid " + CHALK,
    borderRadius: "6px",
    background: INK,
    color: CHALK,
    boxShadow: "0 1px 4px rgba(" + INK_RGB + ",.45)",
    fontFamily: FONT,
    fontSize: "12px",
    fontStyle: "normal",
    fontWeight: "700",
    fontVariantNumeric: "tabular-nums",
    lineHeight: "19px",
    letterSpacing: "0",
    textAlign: "center",
    textDecoration: "none",
    textIndent: "0",
    textShadow: "none",
    textTransform: "none",
    whiteSpace: "nowrap",
    appearance: "none",
    cursor: "pointer",
    pointerEvents: "auto",
    userSelect: "none",
  };
}
