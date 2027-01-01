/**
 * The webhook: which address notes are posted to, the posting, and its part of
 * the "MCP and webhooks" page.
 *
 *   const hook = createHookDelivery({ webhookUrl, say });
 *   hook.panel()                   // one element, always the same one
 *   hook.tell('note.added', note)  // never throws, nothing has to wait for it
 *
 * The project's own address is on until it is disabled here. Any other address
 * is on only after "Use for this tab", and is held in this closure alone: never
 * in storage, in the DOM or in a message. A reload forgets it.
 */
import { h } from './dom.js';
import { redactUrl } from './settings-links.js';
import { ACCENT, ON_ACCENT, MONO } from '../brand.js';

const SLOW = 15000;
/** Browsers refuse a keepalive request over 64 KB, so a bigger one goes without. */
const KEEPALIVE = 60000;
const LOOPBACK = /^(localhost|.+\.localhost|127(\.\d+){3}|\[::1\])$/;

/** { url } when notes may be posted there, or { error } in words that never repeat the address. */
export function checkHookUrl(raw, { base, origin, typed = false } = {}) {
  const text = String(raw ?? '').trim();
  if (!text) return { error: 'Enter an address first.' };
  // Typed without https://, "example.com/x" would mean a path on this very site.
  if (typed && !/^(https?:\/\/|\/(?![/\\]))/i.test(text)) return { error: 'Start the address with https://.' };
  let u; try { u = new URL(text, base); } catch { return { error: 'That is not a valid address.' }; }
  if (!/^https?:$/.test(u.protocol)) return { error: 'Only http and https addresses can be used.' };
  if (u.username || u.password) return { error: 'An address with a sign-in name or password in it cannot be used.' };
  if (u.protocol === 'http:' && u.origin !== origin && !LOOPBACK.test(u.hostname)) return { error: 'Use https. Plain http works only for this computer or this site.' };
  return { url: u.href };
}

/** The same shape as a real delivery, with nothing of the page, its notes or the reviewer in it. */
export const dummyDelivery = (at = Date.now()) => ({
  event: 'webhook.test', url: 'https://example.com/', at,
  notes: [{ id: 'note-test', kind: 'feedback', comment: 'Test from Show and tell. This is not a real note.', timestamp: at }],
});

const S = '#sat-root .sat-settings .sat-hook';
const css = `
${S} { box-sizing: border-box; min-width: 0; }
${S} .sat-hook-url { display: block; box-sizing: border-box; width: 100%; min-width: 200px; height: 36px; min-height: 0; margin: 0 0 8px; padding: 0 10px; border: 1px solid var(--sat-line); border-radius: 8px; background: var(--sat-raised); color: var(--sat-text); font: 400 13px/1.4 ${MONO}; }
${S} .sat-hook-url::placeholder { color: var(--sat-soft); opacity: 1; }
${S} .sat-hook-url[aria-invalid=true] { border-color: var(--sat-danger); }
${S} .sat-hook-acts { display: flex; flex-wrap: wrap; gap: 6px; margin: 0 0 8px; }
${S} .sat-hook-acts button { min-height: 34px; margin: 0; padding: 6px 10px; border: 0; border-radius: 10px; background: var(--sat-raised); color: var(--sat-text); font: inherit; font-weight: 500; cursor: pointer; }
${S} .sat-hook-acts button:hover { background: var(--sat-over); }
${S} .sat-hook-acts .sat-hook-use, ${S} .sat-hook-acts .sat-hook-use:hover { background: ${ACCENT}; color: ${ON_ACCENT}; font-weight: 600; }
${S} .sat-hook-acts button[aria-disabled=true] { opacity: .5; cursor: default; }
${S} .sat-hook-url:focus-visible, ${S} .sat-hook-acts button:focus-visible { outline: 2px solid var(--sat-ring); outline-offset: 1px; }
${S} .sat-hook-last { margin: 0; scroll-margin-bottom: 12px; color: var(--sat-text); }
${S} .sat-hook-last[data-failed] { color: var(--sat-danger); }
@media (pointer: coarse) {
  ${S} .sat-hook-url { height: 44px; font-size: 16px; }
  ${S} .sat-hook-acts button { min-height: 44px; }
}
`;
const HELP = 'sat-links-help';

export function createHookDelivery({ webhookUrl, say = () => {}, request = (...a) => fetch(...a) } = {}) {
  const where = () => ({ base: globalThis.document?.baseURI ?? globalThis.location?.href, origin: globalThis.location?.origin });
  const project = webhookUrl ? checkHookUrl(webhookUrl, where()) : {};
  let source = 'project', mine = ''; // 'project', 'tab' or 'off'; `mine` is this tab's own address
  let last = project.error ? { text: `The project’s address is not used. ${project.error}`, failed: true } : { text: 'Nothing sent since this page loaded.' };
  let turn = 0, warned = false, el = null, paint = () => {};

  const target = () => (source === 'tab' ? mine : source === 'project' ? project.url || '' : '');
  const report = (text, bad = false) => { last = { text, failed: bad }; paint(); };
  const showing = () => !!el?.isConnected && el.getClientRects().length > 0;
  /** In the panel every time; beside the bar only when a run of failures starts, and only if the panel is not in view. */
  function failed(text) {
    report(text, true);
    if (!warned && !showing()) say('The webhook did not confirm the last delivery. Settings, MCP and webhooks says why.');
    warned = true;
  }

  async function post(make, what) {
    const url = target(), mark = ++turn, latest = () => mark === turn;
    if (!url) return false;
    let slow;
    try {
      const body = JSON.stringify(make());
      report(`${what}: sending…`);
      slow = setTimeout(() => { if (latest()) failed(`${what}: no answer after ${SLOW / 1000} seconds. It may still arrive.`); }, SLOW);
      const r = await request(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body,
        keepalive: new TextEncoder().encode(body).length <= KEEPALIVE,
        credentials: 'omit', redirect: 'manual',
      });
      try { r.body?.cancel?.()?.catch?.(() => {}); } catch { /* the answer's text is never read */ }
      if (!latest()) return r.ok;
      const time = new Date().toLocaleTimeString();
      if (r.ok) { warned = false; report(`${what}: accepted. The address answered ${r.status} at ${time}.`); }
      else if (r.type === 'opaqueredirect' || (r.status >= 300 && r.status < 400)) failed(`${what}: not delivered. The address redirects, and redirects are not followed. Use the final address.`);
      else failed(`${what}: not accepted. The address answered ${r.status} at ${time}.`);
      return r.ok;
    } catch {
      // The error itself can hold the address, so it is neither shown nor logged.
      if (latest()) failed(`${what}: not confirmed. The address could not be reached, or it does not let this page read its answer (CORS).`);
      return false;
    } finally { clearTimeout(slow); }
  }

  function tell(event, notes) {
    if (source === 'project' && project.error) { failed(`The project’s address is not used. ${project.error}`); return Promise.resolve(false); }
    return post(() => ({ event, url: location.href, at: Date.now(), notes: [notes].flat().map(({reviewContext,...note})=>{if(note.three){const {pose,projection,...target}=note.three;note.three=target;}return note;}) }), 'Last note');
  }
  const test = () => post(dummyDelivery, 'Test');

  /** From here on, answers from the address before are not this one's news. */
  function change(to, url, text) { turn++; warned = false; source = to; mine = url; report(text); }
  const state = () => ({ on: !!target(), source, address: target() ? redactUrl(target()) : 'Not set' });

  function build() {
    const style = h('style', { 'data-feedback-toolbar': '' }); style.textContent = css; document.head.append(style);
    const title = h('h3', { id: 'sat-hook-title' });
    const address = h('code', { id: 'sat-hook-now' });
    const input = h('input', { id: 'sat-hook', class: 'sat-hook-url', type: 'text', inputmode: 'url', placeholder: 'https://', autocomplete: 'off', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-describedby': 'sat-hook-what sat-hook-last',
      oninput: () => input.removeAttribute('aria-invalid'),
      onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); use(); } } });
    const status = h('p', { id: 'sat-hook-last', class: 'sat-hook-last', role: 'status' });
    // aria-disabled, not disabled: a button that turns itself off keeps the focus.
    const act = (label, run, props = {}) => h('button', { type: 'button', ...props, onclick: (e) => { if (e.currentTarget.getAttribute('aria-disabled') !== 'true') { run(); reveal(); } } }, label);
    const reveal = () => status.scrollIntoView({ block: 'nearest' });

    function use() {
      const { url, error } = checkHookUrl(input.value, { ...where(), typed: true });
      if (error) {
        report(`Not changed. ${error}`, true);
        input.setAttribute('aria-invalid', 'true'); input.focus({ preventScroll: true }); reveal();
        return;
      }
      input.value = ''; input.removeAttribute('aria-invalid');
      change('tab', url, 'On for this tab. Nothing has been sent to this address yet.');
      reveal();
    }
    const enable = act('Use for this tab', use, { class: 'sat-hook-use', 'aria-describedby': 'sat-hook-what' });
    const check = act('Send a test', () => test().then(() => { if (showing()) reveal(); }), { // the answer can be a line longer
      'aria-describedby': 'sat-hook-test' });
    const disable = act('Disable', () => change('off', '', 'Off for this tab until the page reloads. Notes are no longer posted.'));
    const reset = act('Reset to project setting', () => change('project', '', project.url ? 'Back to the project’s address.' : project.error ? `The project’s address is not used. ${project.error}` : 'Back to the project setting: no webhook.'));

    el = h('div', { class: 'sat-hook', role: 'group', 'aria-labelledby': 'sat-hook-title' },
      title,
      h('p', { class: HELP }, 'Current address. Part of it is hidden because it can hold a key.'),
      address,
      h('label', { for: 'sat-hook' }, 'New webhook address'),
      input,
      h('p', { class: HELP, id: 'sat-hook-what' }, 'Before you turn this on: every note you add, change, delete or clear here is then posted to this address at once, with your comment, your name, this page’s full address and what the note captured from the page. Use only an address you trust. It is forgotten when the page reloads.'),
      h('div', { class: 'sat-hook-acts' }, enable, check, disable, reset),
      h('p', { class: HELP, id: 'sat-hook-test' }, 'A test posts made-up data to the current address, not your notes.'),
      status);

    const allow = (b, yes) => (yes ? b.removeAttribute('aria-disabled') : b.setAttribute('aria-disabled', 'true'));
    paint = () => {
      const now = state();
      title.textContent = !now.on ? 'Webhook: off' : now.source === 'tab' ? 'Webhook: on for this tab' : 'Webhook: on, set by the project';
      address.textContent = now.address;
      allow(check, now.on); allow(disable, now.on); allow(reset, now.source !== 'project');
      if (status.textContent !== last.text) status.textContent = last.text;
      status.toggleAttribute('data-failed', !!last.failed);
    };
    paint();
    return el;
  }

  return { panel: () => el || build(), tell, test, state };
}
