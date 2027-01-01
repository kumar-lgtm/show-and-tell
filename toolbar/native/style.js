/**
 * How the native toolbar looks. Everything is under #sat-root and a
 * `sat-` class, so nothing here reaches the page and little of the page's own
 * CSS reaches in. The bar's final size and its mode buttons are set by
 * review-tools.js; these rules stand on their own until it has loaded.
 *
 * NO BACKTICKS in the CSS: it is a template literal.
 */
import { INK, PAPER, CHALK, RAISED, ACCENT, ON_ACCENT, ACCENT_TINT, ACCENT_INK, FOCUS, FONT, CHALK_RGB, INK_RGB, ACCENT_RGB, DANGER_TINT, DANGER_INK } from '../brand.js';

// Page content under markers, markers under the bar, the comment box over all three.
export const LEVEL = { outline: 2147483632, markers: 2147483634, bar: 2147483636, note: 2147483637 };

export const css = `
#sat-root { --sat-bg: ${INK}; --sat-raised: ${RAISED}; --sat-text: ${CHALK}; --sat-soft: rgba(${CHALK_RGB},.74); --sat-line: rgba(${CHALK_RGB},.16); --sat-over: rgba(${CHALK_RGB},.1); --sat-ring: ${FOCUS}; --sat-danger: ${DANGER_TINT}; --sat-link: ${ACCENT_TINT}; }
#sat-root[data-sat-theme=light] { --sat-bg: ${PAPER}; --sat-raised: rgba(${INK_RGB},.05); --sat-text: ${INK}; --sat-soft: rgba(${INK_RGB},.74); --sat-line: rgba(${INK_RGB},.16); --sat-over: rgba(${INK_RGB},.07); --sat-ring: ${INK}; --sat-danger: ${DANGER_INK}; --sat-link: ${ACCENT_INK}; }
#sat-root [hidden] { display: none !important; }
#sat-root .sat-sr { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; border: 0; }

/* ---- the bar ---- */
.sat-bar { position: fixed; right: 20px; bottom: 20px; z-index: ${LEVEL.bar}; display: flex; justify-content: flex-end; pointer-events: none; font: 500 13px/1.4 ${FONT}; color: var(--sat-text); }
.sat-shell { position: relative; pointer-events: auto; display: flex; align-items: center; justify-content: center; box-sizing: border-box; min-height: 38px; color: var(--sat-text); background: var(--sat-bg); border-radius: 12px; box-shadow: 0 4px 16px rgba(${INK_RGB},.26), 0 0 0 1px var(--sat-line); }
.sat-shell[role=button] { width: 36px; height: 36px; min-height: 0; border-radius: 50%; cursor: pointer; touch-action: none; }
.sat-shell[role=button]:focus-visible { outline: 2px solid var(--sat-ring); outline-offset: 2px; }
.sat-mark { display: grid; place-items: center; }
.sat-mark svg { display: block; width: 21px; height: 21px; }
.sat-shell:not([role=button]) .sat-mark { display: none; }
.sat-controls { display: flex; align-items: center; gap: 2px; padding: 0 6px; }
.sat-shell[role=button] .sat-controls { position: absolute; visibility: hidden; pointer-events: none; }
.sat-tool { position: relative; display: flex; flex: none; }
.sat-btn { display: grid; place-items: center; width: 30px; height: 30px; padding: 0; margin: 0; border: 0; border-radius: 8px; background: transparent; color: var(--sat-soft); font: 500 12px/1 ${FONT}; box-shadow: none; cursor: pointer; }
.sat-btn:hover { background: var(--sat-over); color: var(--sat-text); }
.sat-btn:disabled { opacity: .4; cursor: default; }
.sat-btn[data-active=true] { background: var(--sat-over); color: var(--sat-link); }
.sat-btn:focus-visible { outline: 2px solid var(--sat-ring); outline-offset: 1px; }
.sat-tip { position: absolute; bottom: calc(100% + 12px + var(--sk-tip-lift, 0px)); right: 0; padding: 6px 10px; border-radius: 8px; background: var(--sat-bg); color: var(--sat-text); box-shadow: 0 2px 8px rgba(${INK_RGB},.3), 0 0 0 1px var(--sat-line); font: 500 12px/1.3 ${FONT}; white-space: nowrap; pointer-events: none; opacity: 0; visibility: hidden; }
.sat-tip span { margin-left: 6px; color: var(--sat-soft); }
.sat-bar[data-low] .sat-tip { bottom: auto; top: calc(100% + 12px); }
@media (hover: hover) { .sat-tool:hover .sat-tip { opacity: 1; visibility: visible; transition: opacity .12s .35s, visibility 0s .35s; } }
.sat-btn:focus-visible + .sat-tip { opacity: 1; visibility: visible; }

/* ---- Space held: the page, for now ---- */
.sat-hold { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); z-index: ${LEVEL.note}; box-sizing: border-box; max-width: calc(100vw - 24px); padding: 7px 12px; border-radius: 10px; pointer-events: none; background: var(--sat-bg); color: var(--sat-text); box-shadow: 0 4px 16px rgba(${INK_RGB},.3), 0 0 0 1px var(--sat-line); font: 500 13px/1.4 ${FONT}; }
.sat-hold:empty { visibility: hidden; }
.sat-hold[data-on] { box-shadow: 0 4px 16px rgba(${INK_RGB},.3), 0 0 0 2px ${ACCENT}; }
.sat-bar[data-low] ~ .sat-hold { top: auto; bottom: 16px; }

/* ---- settings ---- */
#sat-root .sat-settings { position: absolute; right: 0; bottom: calc(100% + 8px); box-sizing: border-box; width: 264px; max-width: calc(100vw - 24px); max-height: calc(100dvh - 90px); overflow: auto; padding: 12px; pointer-events: auto; border-radius: 16px; background: var(--sat-bg); color: var(--sat-text); box-shadow: 0 8px 28px rgba(${INK_RGB},.3), 0 0 0 1px var(--sat-line); font: 400 13px/1.45 ${FONT}; }
#sat-root .sat-bar[data-low] .sat-settings { bottom: auto; top: calc(100% + 8px); }
#sat-root .sat-settings:focus { outline: none; }
#sat-root .sat-settings h2 { margin: 0 0 8px; font: 600 14px/1.3 ${FONT}; color: inherit; }
#sat-root .sat-settings fieldset { margin: 0; padding: 0; border: 0; min-width: 0; }
#sat-root .sat-settings legend { padding: 0; margin: 0 0 4px; color: var(--sat-soft); font-size: 12px; }
#sat-root .sat-choice { display: flex; gap: 2px; padding: 2px; border-radius: 10px; background: var(--sat-raised); }
#sat-root .sat-choice label { position: relative; flex: 1; display: grid; place-items: center; min-height: 30px; margin: 0; border-radius: 8px; cursor: pointer; font-weight: 500; }
#sat-root .sat-choice label:has(:checked) { background: var(--sat-bg); box-shadow: 0 0 0 1px var(--sat-line); font-weight: 600; }
#sat-root .sat-choice label:has(:focus-visible) { outline: 2px solid var(--sat-ring); }
#sat-root .sat-choice input { position: absolute; inset: 0; margin: 0; opacity: 0; cursor: pointer; }
#sat-root .sat-check { display: flex; align-items: center; gap: 8px; min-height: 34px; margin: 8px 0 0; cursor: pointer; }
#sat-root .sat-check input { width: 16px; height: 16px; margin: 0; accent-color: ${ACCENT}; }

/* ---- what is being pointed at ---- */
.sat-outlines { position: fixed; inset: 0; z-index: ${LEVEL.outline}; pointer-events: none; overflow: hidden; }
#sat-root .sat-object-outline { position: absolute; inset: 0; width: 100%; height: 100%; overflow: hidden; pointer-events: none; }
#sat-root .sat-object-outline polygon { stroke: ${ACCENT}; stroke-width: 2px; fill: rgba(${ACCENT_RGB},.055); stroke-linejoin: round; pointer-events: none; }
#sat-root .sat-object-outline[data-kind=preview] polygon { stroke-dasharray: 5 3; }
.sat-outline { position: absolute; box-sizing: border-box; border: 2px solid ${ACCENT}; border-radius: 4px; }
.sat-outline[data-kind=hover] { background: rgba(${ACCENT_RGB},.07); border-width: 1.5px; }
.sat-outline[data-kind=words] { border: 0; border-radius: 2px; background: rgba(${ACCENT_RGB},.3); }
.sat-outline[data-kind=box] { border-style: dashed; background: rgba(${ACCENT_RGB},.08); }
html[data-sk-picture] .sat-outline[data-kind=hover] { background: transparent; border-color: transparent; }
.sat-name { position: absolute; max-width: min(280px, calc(100vw - 16px)); padding: 3px 7px; border-radius: 6px; background: ${INK}; color: ${CHALK}; font: 500 12px/1.4 ${FONT}; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.sat-name[data-hint]::after { content: attr(data-hint); margin-left: 8px; opacity: .72; font-weight: 400; }
:where(html[data-sat-picking] body) * { cursor: crosshair; } /* Next.js: index.js adds its own while picking */

/* ---- markers ---- */
.sat-markers { position: absolute; left: 0; top: 0; height: 0; z-index: ${LEVEL.markers}; }
.sat-markers[data-pinned] { position: fixed; }
#sat-root .sat-marker { position: absolute; display: grid; place-items: center; box-sizing: border-box; width: 22px; height: 22px; padding: 0; margin: 0; border: 0; border-radius: 50%; transform: translate(-50%, -50%); background: ${ACCENT}; color: ${ON_ACCENT}; font: 700 12px/1 ${FONT}; box-shadow: 0 2px 6px rgba(0,0,0,.25), 0 0 0 1px rgba(${INK_RGB},.12); cursor: pointer; }
#sat-root .sat-marker[data-by=other] { background: ${CHALK}; box-shadow: 0 2px 6px rgba(0,0,0,.25), 0 0 0 1.5px ${INK}; }
#sat-root .sat-marker[data-kind=box] { border-radius: 6px; }
#sat-root .sat-marker[data-state=unsent] { background: ${PAPER}; box-shadow: 0 0 0 2px ${ACCENT}; }
#sat-root .sat-marker[data-state]::after { position: absolute; right: -6px; top: -6px; width: 13px; height: 13px; border-radius: 50%; background: ${INK}; color: ${CHALK}; font: 700 10px/13px ${FONT}; text-align: center; }
#sat-root .sat-marker[data-state=question]::after { content: "?"; }
#sat-root .sat-marker[data-state=refused]::after { content: "!"; }
#sat-root .sat-marker:focus-visible { outline: 2px solid ${INK}; outline-offset: 2px; box-shadow: 0 0 0 4px ${FOCUS}; }
.sat-peek { position: fixed; z-index: ${LEVEL.note}; box-sizing: border-box; max-width: min(280px, calc(100vw - 24px)); padding: 8px 10px; border-radius: 10px; pointer-events: none; background: var(--sat-bg); color: var(--sat-text); box-shadow: 0 4px 16px rgba(${INK_RGB},.3), 0 0 0 1px var(--sat-line); font: 400 13px/1.4 ${FONT}; overflow-wrap: anywhere; }
.sat-peek b { display: block; font: 600 12px/1.4 ${FONT}; color: var(--sat-soft); }
.sat-peek span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 4; overflow: hidden; white-space: pre-line; }

#sat-root[data-single] .sat-shell::before {content:'Quick note · Click once';position:absolute;bottom:calc(100% + 8px);right:0;white-space:nowrap;background:var(--sat-bg);color:var(--sat-text);border-radius:8px;padding:6px 10px;font:500 12px system-ui;pointer-events:none}
#sat-root[data-single]:has(.sat-note) .sat-shell::before{content:none}
/* ---- the comment box ---- */
/* A dialog library can turn the pointer off for everything in <body> but its own dialog. */
#sat-root :is(.sat-note, .sat-marker, .sat-moving, .sat-shell, .sat-settings, [role=menu]) { pointer-events: auto; }
#sat-root .sat-note { position: fixed; z-index: ${LEVEL.note}; box-sizing: border-box; width: 312px; max-width: calc(100vw - 24px); max-height: calc(100dvh - 24px); overflow: auto; padding: 10px; border-radius: 16px; background: var(--sat-bg); color: var(--sat-text); box-shadow: 0 8px 28px rgba(${INK_RGB},.28), 0 0 0 1px var(--sat-line); font: 400 13px/1.45 ${FONT}; text-align: left; }
#sat-root .sat-about { display: flex; align-items: center; gap: 4px; min-height: 28px; margin: 0 0 6px; }
#sat-root .sat-what { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--sat-soft); font: 500 12px/1.4 ${FONT}; }
#sat-root .sat-pick { flex: 0 1 auto; display: flex; align-items: center; gap: 2px; min-width: 0; min-height: 28px; margin: 0 auto 0 -6px; padding: 0 4px 0 6px; border: 0; border-radius: 8px; background: transparent; color: var(--sat-soft); text-align: left; cursor: pointer; }
#sat-root .sat-pick:hover, #sat-root .sat-pick[aria-expanded=true] { background: var(--sat-over); color: var(--sat-text); }
#sat-root .sat-pick .sat-what { flex: 0 1 auto; color: inherit; }
#sat-root .sat-chevron { display: grid; flex: none; }
#sat-root .sat-pick[aria-expanded=true] .sat-chevron { transform: rotate(180deg); }
#sat-root .sat-pick:focus-visible, #sat-root .sat-layer:focus-visible { outline: 2px solid var(--sat-ring); outline-offset: -2px; }
#sat-root .sat-footprint { position:relative; flex:none; width:28px; height:18px; border:1px solid color-mix(in srgb,currentColor 20%,transparent); border-radius:3px; overflow:hidden; background:var(--sat-over); }
#sat-root .sat-footprint i { position:absolute; display:block; min-width:3px; min-height:3px; background:currentColor; opacity:.8; border-radius:1px; }
#sat-root .sat-orbit { display:block; color:var(--sat-link); padding:4px 8px; margin:0 0 6px; font:inherit; font-size:12px; cursor:pointer; background:var(--sat-over); border:0; border-radius:6px; }
#sat-root .sat-orbit[hidden], #sat-root .sat-note[data-orbiting] > :not(.sat-orbit) { display:none!important; }
#sat-root .sat-note[data-orbiting] { width:auto!important; }
#sat-root .sat-note[data-orbiting] .sat-orbit { margin:0; }
#sat-root .sat-note { max-width:var(--sat-visible,calc(100vw - 24px)); }
#sat-root .sat-note .sat-about { display:grid;grid-template-columns:minmax(0,1fr) auto; width:100%; height:auto; }
#sat-root .sat-note .sat-about > * {position:static;transform:none;float:none;letter-spacing:normal;box-sizing:border-box}
#sat-root .sat-note .sat-pick {width:100%;max-width:none;height:auto;justify-content:flex-start;}
#sat-root .sat-note .sat-what {display:block;position:static;white-space:nowrap;width:auto;max-width:100%;overflow:hidden;text-overflow:ellipsis;}
#sat-root .sat-note .sat-focus {display:flex;gap:4px;align-items:center;margin-bottom:8px;flex-wrap:wrap;}
#sat-root .sat-note .sat-focus button {position:static;width:auto;height:auto;max-width:100%;border:0;border-radius:8px;padding:6px 9px;background:var(--sat-raised);color:var(--sat-soft);font:500 12px/1.4 system-ui;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#sat-root .sat-note .sat-focus button[aria-pressed=true]{background:var(--sat-over);color:var(--sat-link)}
@media(pointer:coarse){#sat-root .sat-note .sat-focus button{min-height:44px}}
#sat-root .sat-note .sat-context {font:500 11px/1.45 system-ui;color:var(--sat-soft);margin:0 0 8px;overflow-wrap:anywhere;letter-spacing:normal}
#sat-root .sat-note [hidden]{display:none!important}
#sat-root .sat-note[data-sheet] { width:min(312px,var(--sat-visible)) !important; max-width:var(--sat-visible)!important;padding:12px 12px max(12px,env(safe-area-inset-bottom));border-radius:20px; }
#sat-root .sat-note[data-sheet] .sat-field {font-size:16px;min-height:64px;}
#sat-root .sat-note[data-sheet] .sat-actions {position:sticky;bottom:0;background:var(--sat-bg);flex-wrap:wrap}
#sat-root .sat-note[data-sheet] .sat-primary {min-width:80px;}
@media(pointer:coarse) and (max-height:480px) {
  #sat-root .sat-note .sat-field {height:64px;min-height:54px;font-size:16px;}
  #sat-root .sat-note .sat-actions{position:sticky;bottom:0;background:var(--sat-bg)}
}
@media(pointer:coarse) { #sat-root .sat-layers .sat-layer,#sat-root .sat-about .sat-pick,#sat-root .sat-orbit { min-height:44px; } }
#sat-root .sat-layers { margin: 0 0 6px; padding: 2px; max-height: min(184px, 34dvh); overflow: auto; overscroll-behavior: contain; border-radius: 10px; background: var(--sat-raised); }
#sat-root .sat-layer { display: flex; align-items: center; gap: 8px; box-sizing: border-box; width: 100%; min-height: 30px; margin: 0; padding: 4px 8px; border: 0; border-radius: 8px; background: transparent; color: var(--sat-text); font: 500 12px/1.4 ${FONT}; text-align: left; cursor: pointer; }
#sat-root .sat-layer:focus { background: var(--sat-over); }
#sat-root .sat-layer[aria-selected=true] { color: var(--sat-link); font-weight: 600; }
#sat-root .sat-layer span { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#sat-root .sat-layer small { flex: none; max-width: 45%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--sat-soft); font: 400 12px/1.4 ${FONT}; }
#sat-root .sat-steps { display: flex; flex: none; gap: 2px; }
#sat-root .sat-step { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; margin: 0; border: 0; border-radius: 8px; background: var(--sat-raised); color: var(--sat-text); cursor: pointer; }
#sat-root .sat-step:hover { background: var(--sat-over); }
#sat-root .sat-step[aria-disabled=true] { opacity: .38; cursor: default; }
#sat-root .sat-quote { margin: 0 0 6px; padding: 6px 8px; border: 0; border-radius: 8px; background: var(--sat-raised); color: var(--sat-soft); font: 400 12px/1.4 ${FONT}; max-height: 52px; overflow: auto; overflow-wrap: anywhere; }
#sat-root .sat-field { display: block; box-sizing: border-box; width: 100%; min-height: 72px; max-height: 40dvh; margin: 0; padding: 8px 10px; resize: vertical; field-sizing: content; border: 1px solid var(--sat-line); border-radius: 8px; background: var(--sat-raised); color: var(--sat-text); font: 400 13px/1.45 ${FONT}; }
#sat-root .sat-field::placeholder { color: var(--sat-soft); opacity: 1; }
#sat-root .sat-said { margin: 0; padding: 2px 0; white-space: pre-wrap; overflow-wrap: anywhere; color: var(--sat-text); }
#sat-root .sat-why { margin: 6px 0 0; color: var(--sat-soft); font-size: 12px; }
#sat-root .sat-why[role=alert] { color: var(--sat-danger); }
#sat-root .sat-actions { display: flex; flex-wrap:wrap; align-items: center; justify-content: flex-end; gap: 6px; margin: 8px 0 0; }
#sat-root .sat-actions button { width:auto;box-sizing:border-box;position:static;flex:none;white-space:nowrap;min-height: 32px; margin: 0; padding: 6px 12px; border: 0; border-radius: 10px; background: transparent; color: var(--sat-soft); font: 500 13px/1.3 ${FONT}; cursor: pointer; }
#sat-root .sat-actions button:hover { background: var(--sat-over); color: var(--sat-text); }
#sat-root .sat-actions .sat-primary, #sat-root .sat-actions .sat-primary:hover { background: ${ACCENT}; color: ${ON_ACCENT}; font-weight: 600; }
#sat-root .sat-actions .sat-primary[aria-disabled=true] { opacity: .5; cursor: default; }
#sat-root .sat-actions .sat-delete { margin-right: auto; color: var(--sat-danger); }

@media (pointer: coarse) {
  .sat-btn, #sat-root .sat-step { width: 44px; height: 44px; }
  .sat-shell[role=button] { width: 44px; height: 44px; }
  #sat-root .sat-pick, #sat-root .sat-layer { min-height: 44px; }
  #sat-root .sat-choice label, #sat-root .sat-check, #sat-root .sat-actions button { min-height: 44px; }
}
@media (prefers-reduced-motion: reduce) { .sat-tool:hover .sat-tip { transition: none; } }
/* Edges here are shadows, which a high-contrast theme takes away. */
@media (forced-colors: active) {
  #sat-root .sat-note, #sat-root .sat-shell, .sat-peek, #sat-root [data-annotation-marker], #sat-root [role=menu], #sat-root .sat-settings { border: 1px solid CanvasText; }
  #sat-root [aria-pressed=true], #sat-root [aria-selected=true] { forced-color-adjust: none; background: Highlight; color: HighlightText; }
}
`;
