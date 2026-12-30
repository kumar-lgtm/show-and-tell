/** Settings' choices about notes going out and how the bar opens (output.js has what they do). */
import { h } from './dom.js';
import { DETAILS, OPENS, restoreLabel, saveOutput } from './output.js';

const S = '#sat-root .sat-settings';
export const outputCss = `
${S} .sat-group { margin-top: 10px; }
${S} .sat-choice.sat-three label { padding: 0 2px; }
${S} .sat-help { margin: 4px 0 0; color: var(--sat-soft); font-size: 12px; line-height: 1.4; }
${S} .sat-option { align-items: flex-start; padding: 7px 0; margin: 0; }
${S} .sat-option .sat-help { display: block; margin: 2px 0 0; }
${S} .sat-restore { width: 100%; margin: 2px 0 6px; padding: 0 10px; justify-content: center; border: 1px solid var(--sat-line); border-radius: 8px; background: var(--sat-raised); }
${S} .sat-restore:hover { background: var(--sat-over); }
${S} .sat-restore:focus-visible { outline: 2px solid var(--sat-ring); outline-offset: 1px; }
`;

/**
 * @param copy     whether this link may copy notes at all
 * @param hidden   () => how many of this page's notes are cleared
 * @param restore  () => how many it brought back
 */
export function createOutputSettings({ flow, storage, tick, copy = true, hidden, restore }) {
  const group = (name, title, options, key, help) => {
    const id = `sat-${name}-help`;
    return h('fieldset', { class: 'sat-group', 'aria-describedby': id },
      h('legend', { class: 'sat-legend' }, title),
      h('div', { class: `sat-choice${options.length > 2 ? ' sat-three' : ''}` }, options.map((o) => h('label', {}, h('input', { type: 'radio', name: `sat-${name}`, value: o.key, onchange: () => flow.set({ [key]: o.key }) }), o.name))),
      Object.assign(help, { id }));
  };
  const detailHelp = h('p', { class: 'sat-help' }), opensHelp = h('p', { class: 'sat-help' });
  const detail = copy && group('detail', 'Detail in copied notes', DETAILS, 'detail', detailHelp);
  const opens = group('opens', 'When the bar opens', OPENS, 'opens', opensHelp);

  const clears = h('input', { type: 'checkbox', 'aria-labelledby': 'sat-clear-name', 'aria-describedby': 'sat-clear-help', onchange: () => flow.set({ clearAfter: clears.checked }) });
  // Not .sat-check: that name is the plain checkboxes, one line each.
  const clear = h('label', { class: 'sat-option' }, clears, h('span', { class: 'sat-tick', 'aria-hidden': 'true', svg: tick }),
    h('span', {}, h('span', { id: 'sat-clear-name' }, copy ? 'Clear after copy or send' : 'Clear after send'),
      h('span', { class: 'sat-help', id: 'sat-clear-help' }, `Hides your ${copy ? 'copied or sent' : 'sent'} notes from the page and later copies, in this browser only. Nothing is deleted: they stay in the inbox and with the agent.`)));
  const said = h('p', { class: 'sat-help', role: 'status' });
  const back = h('button', { type: 'button', class: 'sat-go sat-restore', onclick: () => {
    const n = restore();
    said.textContent = n === 1 ? '1 note is showing again.' : `${n} notes are showing again.`;
    paint();
    if (back.hidden) clears.focus({ preventScroll: true }); // the button pressed has gone
  } });

  function paint(s = flow.state) {
    for (const [set, key] of [[detail, 'detail'], [opens, 'opens']]) if (set) for (const i of set.querySelectorAll('input')) i.checked = i.value === s[key];
    detailHelp.textContent = DETAILS.find((d) => d.key === s.detail)?.what || '';
    opensHelp.textContent = s.opens === 'page' ? 'Clicks go to the page. Choose Comment in the bar to leave notes.' : 'Clicks on the page leave notes.';
    clears.checked = s.clearAfter;
    const n = hidden();
    back.hidden = !n; if (n) back.textContent = restoreLabel(n);
    if (!s.settings) said.textContent = '';
  }
  flow.on((s, was) => saveOutput(storage, s, was));
  return { choices: [detail, opens], clearing: [clear, back, said], paint };
}
