/**
 * The keys, and which ones: More › Keyboard, or ?. Everything shown comes from
 * the map in use (keyboard.js), so the list, the tooltips and what a key does
 * can't disagree.
 */
import { keyFor, keySettings, setKeys, launcherName, nextKey, canLaunch, late, quickKeys } from './keyboard.js';

const mac = () => /Mac|iPhone|iPad/.test(navigator.platform);
export const keysCSS = `
    .owner.launch:not([hidden]){display:flex;align-items:center;gap:12px;padding:7px 10px}
    .launch span{display:flex;align-items:center;gap:5px}
    .launch kbd{font:600 12px/18px var(--sk-font);min-width:18px;text-align:center;padding:0 2px;border-radius:4px;box-shadow:inset 0 0 0 1px var(--sk-hairline);background:var(--sk-raised)}
    .keys{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:5px 12px;align-items:center;margin:0 0 12px}
    .keys dt{color:var(--sk-text)}.keys dd{margin:0;text-align:right;white-space:nowrap}
    .keys kbd{display:inline-block;min-width:20px;padding:1px 5px;border:1px solid var(--sk-hairline);border-radius:5px;font:12px/16px var(--sk-font);text-align:center;color:var(--sk-text-2)}
    .keys kbd + kbd{margin-left:3px}
    .key-set{display:flex;align-items:center;gap:8px;margin:8px 0 0}.key-set .name{flex:1;min-width:0}
    .key-set button{padding:3px 10px;min-height:28px}
    .key-set label{display:flex;align-items:center;gap:8px;margin:0;color:var(--sk-text)}
    .key-set .chips{display:flex;gap:2px;border-radius:9px;background:var(--sk-raised);padding:2px}
    .key-set .chips button{border:0;border-radius:7px;font-weight:500;min-height:26px;padding:3px 9px}
    .key-set .chips button[aria-pressed=true]{background:var(--sk-surface);box-shadow:0 1px 3px rgba(0,0,0,.12),inset 0 0 0 1px var(--sk-hairline);font-weight:600}
    @media (pointer:coarse){.key-set button,.key-set .chips button{min-height:44px}}
`;

const TOOLS = [['comment', 'Comment'], ['edit', 'Edit text'], ['tweak', 'Tweak'], ['voice', 'Talk'], ['inbox', 'Inbox'], ['layout', 'Layout moves'], ['pause', 'Pause animations'], ['markers', 'Show or hide markers'], ['copy', 'Copy notes'], ['help', 'This list']];
let waiting = null;
/** Introduce the closed button on automatic previews. Keep its shortcuts
 * available on hover and focus without adding a hit area over the project. */
export function launcherHint(root, canEdit) {
  const hint = document.createElement('div');
  hint.className = 'owner launch'; hint.hidden = true;
  hint.setAttribute('aria-hidden', 'true'); root.append(hint);
  let intro = !!window.__SAT_SETUP__;
  function show() {
    const bar = document.querySelector('[data-sat-toolbar] .sat-shell.collapsed');
    hint.hidden = true;
    if (!bar || !(intro || bar.matches(':hover,:focus-visible'))) return;
    const pos = bar.getBoundingClientRect();
    hint.replaceChildren();
    const add = (label, key) => {
      const item = document.createElement('span');
      if (key) { const k = document.createElement('kbd'); k.textContent = key; item.append(k); }
      item.append(label); hint.append(item);
    };
    const touch = matchMedia('(pointer:coarse)').matches;
    add('Show & tell', !touch && launcherName());
    if (!touch && quickKeys()) {
      add('Comment', keyFor('comment'));
      if (canEdit) add('Edit text', keyFor('edit'));
    }
    hint.hidden = false;
    const w = hint.offsetWidth, h = hint.offsetHeight;
    if (w > innerWidth - 16) { hint.hidden = true; return; }
    const left = pos.left >= w + 18, beside = left || pos.right + w + 18 <= innerWidth;
    const x = left ? pos.left - w - 10 : beside ? pos.right + 10 : pos.right - w;
    const y = beside ? pos.top + (pos.height - h) / 2 : pos.top >= h + 18 ? pos.top - h - 10 : pos.bottom + 10;
    hint.style.left = Math.round(Math.max(8, Math.min(x, innerWidth - w - 8))) + 'px';
    hint.style.top = Math.round(Math.max(8, Math.min(y, innerHeight - h - 8))) + 'px';
  }
  const hide = () => { intro = false; hint.hidden = true; };
  for (const type of ['pointerover', 'pointerout', 'focusin', 'focusout']) document.addEventListener(type, e => {
    if (e.target.closest?.('.sat-shell.collapsed')) requestAnimationFrame(show);
  }, true);
  document.addEventListener('pointerdown', hide, true);
  document.addEventListener('show-and-tell:keys', hide);
  document.addEventListener('show-and-tell:toolbar-position', () => { if (!hint.hidden) requestAnimationFrame(show); });
  if (intro) {
    setTimeout(show, 450);
    setTimeout(() => { intro = false; show(); }, 5500);
  }
}
/** Leaving the panel stops waiting for a key. */
export function stopWaiting() { waiting?.(); waiting = null; }

export function paintKeys(body, { say, repaint }) {
  const make = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };
  const now = keySettings(), chord = mac() ? ['⌘', '⇧', 'F'] : ['Ctrl', 'Shift', 'F'];
  const list = make('dl', { className: 'keys' });
  const row = (name, ...sets) => list.append(make('dt', { textContent: name }), make('dd', {}, ...sets.flatMap((keys, i) => [...(i ? [' or '] : []), ...keys.map((k) => make('kbd', { textContent: k }))])));
  const open = [...(now.launcher ? [[launcherName()]] : []), ...(now.alias ? [chord] : [])];
  if (open.length) row('Open or close Review', ...open);
  if(keyFor('comment')) row('Quick note from closed toolbar', ['Hold '+keyFor('comment')]);
  for (const [action, name] of TOOLS) if (keyFor(action)) row(name, [keyFor(action)]);
  if (!window.__SAT_GAME__) row('Use the page while held', ['Space']);
  row('Save a note', ['Enter']);
  row('New line', ['Shift', 'Enter']);
  row('Send, from the inbox', [mac() ? '⌘' : 'Ctrl', 'Enter']);
  row('Go back one step', ['Esc']);
  body.append(make('p', { className: 'hint', textContent: 'Use the page, or hold Space, to interact with the project. Turn off quick shortcuts below if the project needs those keys.' }), list);

  const set = (...kids) => body.append(make('div', { className: 'key-set' }, ...kids));
  const button = (textContent, focus, onclick) => { const b = make('button', { type: 'button', className: 'ghost', textContent, onclick }); b.dataset.focus = focus; return b; };
  const chips = make('div', { className: 'chips', role: 'group' }); chips.setAttribute('aria-label', 'Tool keys');
  for (const [map, name] of [['review', 'C E T V'], ['classic', 'Classic N T D V']]) {
    const b = button(name, 'keys-' + map, () => { setKeys({ map }); repaint(); });
    b.className = ''; b.setAttribute('aria-pressed', String(now.map === map)); chips.append(b);
  }
  set(make('span', { className: 'name', textContent: 'Tools' }), chips);

  const change = button(waiting ? 'Press a key…' : now.launcher ? 'Change' : 'Choose', 'keys-launcher', () => {
    if (waiting) { stopWaiting(); repaint(); return; }
    waiting = nextKey((code) => {
      waiting = null;
      if (code && canLaunch(code)) setKeys({ launcher: code });
      else if (code) say('That key already does something in Review. Choose another.');
      repaint();
    });
    repaint();
  });
  change.setAttribute('aria-label', waiting ? 'Press the key that will open Review. Esc keeps the one you have' : `Change the key that opens Review${now.launcher ? `, now ${launcherName()}` : ''}`);
  set(make('span', { className: 'name', textContent: now.launcher ? `Opens with ${launcherName()}` : 'No single key opens it' }), change,
    ...(now.launcher && !waiting ? [button('Turn off', 'keys-off', () => { setKeys({ launcher: '' }); repaint(); })] : []));

  const also = make('input', { type: 'checkbox', checked: now.alias, onchange: () => { setKeys({ alias: also.checked }); repaint(); } });
  also.dataset.focus = 'keys-alias';
  set(make('label', {}, also, `Also open with ${chord.join(mac() ? '' : '+')}`));
  if (now.launcher && !window.__SAT_GAME__) {
    const quick = make('input', { type: 'checkbox', checked: now.quick, onchange: () => { setKeys({ quick: quick.checked }); repaint(); } });
    quick.dataset.focus = 'keys-quick';
    const actions = [`${keyFor('comment')} for Comment`];
    if (window.__SAT_EDIT__) actions.push(`${keyFor('edit')} for Edit text`);
    set(make('label', {}, quick, `Quick shortcuts for ${actions.join(' and ')}`));
  }
  if (late()) body.append(make('p', { className: 'hint late', textContent: 'This page was running before the toolbar loaded, so some of its own shortcuts may still hear keys you press here.' }));
}
