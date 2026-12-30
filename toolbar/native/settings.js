/**
 * Settings: the theme, what copied notes say and whether they then clear
 * (settings-output.js), how the bar opens, whether markers show, and how agents
 * and webhooks get the notes. Opened from More; Esc puts focus back there (a11y.js).
 */
import { h } from './dom.js';
import { HOOK, THEME } from './hooks.js';
import { describeLinks, pageLinks } from './settings-links.js';
import { createOutputSettings, outputCss } from './settings-output.js';
import { ACCENT, ON_ACCENT, MONO } from '../brand.js';

const KEY = 'feedback-toolbar-theme';
export function savedTheme() { try { const t = localStorage.getItem(KEY); return t === 'light' ? 'light' : 'dark'; } catch { return 'dark'; } }

const EDGE = 12, GAP = 8;
/** Where the panel goes: beside the bar, on the side with more room, never past the screen's edge. */
export function placeSettings({ bar, shell, width, height, touch }) {
  const wide = Math.min(touch ? 440 : 288, width - 2 * EDGE);
  const right = Math.max(EDGE + wide, Math.min(shell.right, width - EDGE));
  const above = shell.top, below = height - shell.bottom, under = below > above;
  const room = Math.max(0, Math.floor(Math.max(above, below) - EDGE - GAP));
  return {
    left: right - wide - bar.left, width: wide, under,
    offset: under ? shell.bottom - bar.top + GAP : bar.bottom - shell.top + GAP,
    maxHeight: touch ? Math.min(room, Math.floor(height * 0.55)) : room,
  };
}

const chevron = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;
const S = '#sat-root .sat-settings';
const css = `
${S} { overflow-x: hidden; overscroll-behavior: contain; overflow-wrap: anywhere; }
${S} .sat-check, ${S} .sat-option { position: relative; }
${S} .sat-option { display: flex; gap: 8px; cursor: pointer; }
${S} .sat-check input, ${S} .sat-option input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
${S} .sat-tick { flex: none; display: grid; place-items: center; box-sizing: border-box; width: 18px; height: 18px; border: 1.5px solid var(--sat-soft); border-radius: 5px; color: transparent; }
${S} .sat-tick svg { width: 12px; height: 12px; }
${S} input:checked + .sat-tick { background: ${ACCENT}; border-color: ${ACCENT}; color: ${ON_ACCENT}; }
${S} .sat-check:has(:focus-visible), ${S} .sat-option:has(:focus-visible) { outline: 2px solid var(--sat-ring); outline-offset: 2px; border-radius: 6px; }
${S} .sat-go { display: flex; align-items: center; gap: 6px; box-sizing: border-box; min-height: 34px; margin: 0; padding: 0; border: 0; border-radius: 6px; background: transparent; color: var(--sat-text); font: inherit; font-weight: 500; text-align: left; cursor: pointer; }
${S} .sat-go svg { flex: none; }
${S} .sat-next { width: 100%; justify-content: space-between; margin-top: 8px; padding-top: 4px; border-top: 1px solid var(--sat-line); border-radius: 0; }
${S} .sat-links { box-sizing: border-box; min-width: 0; }
${S} .sat-links h2 { margin: 4px 0 8px; }
${S} .sat-links h3 { margin: 14px 0 4px; font: inherit; font-weight: 600; color: inherit; }
${S} .sat-links p { margin: 0 0 8px; color: var(--sat-soft); font-size: 12px; line-height: 1.45; }
${S} .sat-links code { display: block; margin: 0 0 8px; padding: 8px; border-radius: 8px; background: var(--sat-raised); color: var(--sat-text); font: 400 12px/1.45 ${MONO}; user-select: all; }
${S} .sat-links label { display: block; margin: 0 0 4px; font-size: 12px; color: var(--sat-text); }
${S} .sat-links input { display: block; box-sizing: border-box; width: 100%; height: 36px; min-height: 0; margin: 0 0 8px; padding: 0 10px; border: 1px solid var(--sat-line); border-radius: 8px; background: var(--sat-raised); color: var(--sat-text); font: 400 13px/1.4 ${MONO}; text-overflow: ellipsis; }
${S} .sat-links input:focus-visible { outline: 2px solid var(--sat-ring); outline-offset: 1px; }
@media (pointer: coarse) {
  ${S} .sat-choice label, ${S} .sat-check, ${S} .sat-option, ${S} .sat-go { min-height: 44px; }
  ${S} .sat-links input { height: 44px; font-size: 16px; }
}
`;

export function createSettings({ root, bar, flow, hook, storage, copy, hidden = () => 0, restore = () => 0, links = pageLinks() }) {
  const style = h('style', { 'data-feedback-toolbar': '' }); style.textContent = css + outputCss; document.head.append(style);
  const radio = (value, label) => h('label', {}, h('input', { type: 'radio', name: 'sat-theme', value, onchange: () => flow.set({ theme: value }) }), label);
  const shows = h('input', { type: 'checkbox', onchange: () => flow.set({ markers: shows.checked }) });
  const about = describeLinks(links, document.baseURI);
  const tick = chevron('M5 12l5 5 9-10');
  const output = createOutputSettings({ flow, storage, tick, copy, hidden, restore });
  const HELP = 'sat-links-help';

  const next = h('button', { type: 'button', class: 'sat-go sat-next sat-settings-links', onclick: () => turn(true) }, 'MCP and webhooks', h('span', { 'aria-hidden': 'true', svg: chevron('M9 6l6 6-6 6') }));
  const main = h('div', {},
    h('h2', {}, 'Settings'),
    h('fieldset', {}, h('legend', { class: 'sat-legend' }, 'Theme'), h('div', { class: 'sat-choice' }, radio('dark', 'Dark'), radio('light', 'Light'))),
    ...output.choices,
    h('label', { class: 'sat-check' }, shows, h('span', { class: 'sat-tick', 'aria-hidden': 'true', svg: tick }), 'Show markers on the page'),
    ...output.clearing,
    next);
  const back = h('button', { type: 'button', class: 'sat-go sat-settings-back', onclick: () => turn(false) }, h('span', { 'aria-hidden': 'true', svg: chevron('M15 6l-6 6 6 6') }), 'Back to Settings');
  const sub = h('div', { role: 'group', 'aria-labelledby': 'sat-links-title' },
    back,
    h('h2', { id: 'sat-links-title' }, 'MCP and webhooks'),
    h('p', { class: HELP }, 'MCP connection: an agent reads and answers these notes through Show and tell’s local MCP server or command line, on the computer that keeps them. Add this as an MCP server in the agent:'),
    h('code', {}, about.command),
    h('p', { class: HELP }, 'This page cannot tell whether an agent is connected.'),
    hook.panel());
  const panel = h('div', { class: 'sat-settings', role: 'dialog', 'aria-label': 'Settings', tabindex: -1, hidden: true }, main, sub);
  bar.append(panel);

  /** Show one page; focus follows, since the button pressed goes with the page it was on. */
  function show(linked) {
    main.hidden = linked; sub.hidden = !linked;
    main.className = 'sat-preferences';
    sub.className = `sat-links sat-integrations${linked ? ' sat-current' : ''}`;
    panel.scrollTop = 0;
  }
  function turn(linked) { show(linked); (linked ? back : next).focus({ preventScroll: true }); if (!linked) next.scrollIntoView({ block: 'nearest' }); }

  function place() {
    if (panel.hidden) return;
    const shell = bar.querySelector('.sat-shell') || bar;
    const at = placeSettings({ bar: bar.getBoundingClientRect(), shell: shell.getBoundingClientRect(), width: document.documentElement.clientWidth || innerWidth, height: innerHeight, touch: matchMedia('(pointer: coarse)').matches });
    Object.assign(panel.style, { left: at.left + 'px', right: 'auto', width: at.width + 'px', maxWidth: 'none', maxHeight: at.maxHeight + 'px', top: at.under ? at.offset + 'px' : 'auto', bottom: at.under ? 'auto' : at.offset + 'px' });
  }

  function paint(s = flow.state) {
    root.setAttribute(THEME, s.theme);
    for (const i of panel.querySelectorAll('[name=sat-theme]')) i.checked = i.value === s.theme;
    shows.checked = s.markers;
    output.paint(s);
    if (!s.settings) show(false); // it opens on its first page
    panel.hidden = panel.inert = !s.settings;
    panel.className = `sat-settings${s.settings ? ' ' + HOOK.entered : ''}`;
  }
  paint();
  flow.on((s, was) => {
    paint(s);
    if (s.settings && !was.settings) place();
    if (s.theme !== was.theme) { try { localStorage.setItem(KEY, s.theme); } catch { /* private mode */ } }
  });
  addEventListener('resize', place);
  document.addEventListener('show-and-tell:toolbar-position', () => requestAnimationFrame(place));
  if (typeof ResizeObserver === 'function') new ResizeObserver(place).observe(bar.querySelector('.sat-shell') || bar); // the bar's width follows its mode

  // A press anywhere else puts it away. A press in a menu waits for its click:
  // Settings there is a toggle, and closing first would make it open again.
  const inMenu = (e) => e.composedPath().some((n) => n.nodeType === 1 && n.getAttribute('role') === 'menu');
  document.addEventListener('pointerdown', (e) => { if (flow.state.settings && !e.composedPath().includes(bar) && !inMenu(e)) flow.set({ settings: false }); }, true);
  document.addEventListener('click', (e) => {
    if (!flow.state.settings || !inMenu(e)) return;
    setTimeout(() => {
      flow.set({ settings: false }); // another item was chosen; Settings itself has closed it already
      if (document.activeElement === document.body) bar.querySelector('[data-review=more]')?.focus({ preventScroll: true });
    });
  }, true);
  return { panel, paint };
}
