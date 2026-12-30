import { directionPanel, directionCSS } from './direction.js';
import { reloadBlocker } from './fresh.js';
import { agentName } from './agent-name.js';
import { typing } from './keyboard.js';
import { createHost, slotPanel, placeNearToolbar, reserveSurface, Z, statusLine, focusFirst, deepActive, CLOSE_ICON } from './ui.js';

/**
 * One activity view inside the feedback inbox. A page that explicitly omits
 * the toolbar still gets a standalone listener badge and dialog. Keep the
 * polling, queue controls and their focus independent of the note list.
 *
 * Status shape: {state, message, updatedAt, roundTs, queued} plus OPTIONAL
 * {steps:[{label,state}], changes:[{noteId,summary,status}]}. Absent optional
 * fields keep the plain behaviour. All text is set with textContent.
 */

const ICONS = {
  // A terminal prompt: the local agent process.
  listening: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="m7.5 9.5 3 2.5-3 2.5M13 15h4"/>',
  // Same process, idle: the prompt is replaced by a flat line. Calm, not an error.
  offline: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M8.5 12h7"/>',
  working: '<circle cx="12" cy="12" r="8" opacity=".25"/><path d="M20 12a8 8 0 0 0-8-8"/>',
  complete: '<circle cx="12" cy="12" r="9"/><path d="m8 12.5 2.7 2.7L16 9.5"/>',
  'needs-input': '<path d="M4 5h16v11H10l-4.5 3.5V16H4z"/><path d="M10 9a2 2 0 1 1 2.8 1.8c-.5.3-.8.7-.8 1.2M12 13.6h.01"/>',
  failed: '<path d="M12 3.5 2.5 20h19z"/><path d="M12 10v4.5M12 17.2h.01"/>',
  resume: '<path d="M7 5v14l11-7z"/>',
  paused: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  queued: '<path d="M4 8h16M4 12h16M4 16h10"/>',
  'step-done': '<path d="m6 12.5 4 4L18 8"/>',
  'step-active': '<circle cx="12" cy="12" r="7" opacity=".25"/><path d="M19 12a7 7 0 0 0-7-7"/>',
  'step-pending': '<circle cx="12" cy="12" r="6.5"/>',
  'step-failed': '<path d="m7 7 10 10M17 7 7 17"/>',
  resolved: '<path d="m6 12.5 4 4L18 8"/>',
  rejected: '<path d="M6 12h12"/>',
};
const icon = (key, cls = '') => `<svg class="${cls}" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[key] || ICONS.listening}</svg>`;
const TITLES = { paused: 'Queue paused', listening: 'Agent listening', working: 'Agent working', complete: 'Changes ready', 'needs-input': 'Agent needs input', failed: 'Agent run failed', offline: 'Agent listener offline' };
const STATES = new Set(Object.keys(TITLES));
const STEP_STATES = new Set(['done', 'active', 'pending', 'failed']);
const CHANGE_STATES = new Set(['resolved', 'needs-input', 'rejected']);
// The inbox's words for the same outcomes (review-tools.js statusWord): a note the agent set aside says so in both.
const CHANGE_WORDS = { resolved: 'Done', 'needs-input': 'Needs your input', rejected: 'Set aside' };
const clip = (s, n) => { const t = String(s ?? '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

/** Bounded, whitelisted copy of the optional fields. Malformed entries are skipped. */
/**
 * The panel's body under its heading, or '' when it would only repeat it.
 * "Changes ready" over "Changes ready." said the same thing twice (UX review
 * 5, #15): the same words, whatever the case or trailing punctuation, are
 * dropped, and so is listening's or offline's own status line.
 */
export function bodyText(title, message, state) {
  const m = String(message || '').trim();
  const norm = (t) => String(t || '').trim().replace(/[\s.!?…:]+$/u, '').toLowerCase();
  if (!m || norm(m) === norm(title)) return '';
  if (state === 'complete' && /^changes ready[.!…]\s+/i.test(m)) return m.replace(/^changes ready[.!…]\s+/i, '');
  if (statusLine(title, m) === m && /offline|listening/i.test(m) && (state === 'offline' || state === 'listening')) return '';
  return m;
}

export function cleanSteps(steps) {
  if (!Array.isArray(steps)) return null;
  const out = steps.slice(0, 8).filter((s) => s && typeof s.label === 'string' && s.label.trim())
    .map((s) => ({ label: clip(s.label, 120), state: STEP_STATES.has(s.state) ? s.state : 'pending' }));
  return out.length ? out : null;
}
export function cleanChanges(changes) {
  if (!Array.isArray(changes)) return null;
  const out = changes.slice(0, 12).filter((c) => c && typeof c.summary === 'string' && c.summary.trim())
    .map((c) => ({ noteId: clip(c.noteId, 128), summary: clip(c.summary, 200), status: CHANGE_STATES.has(c.status) ? c.status : 'resolved' }));
  return out.length ? out : null;
}

const liveTitles = () => ({ ...TITLES, listening: agentName() + ' connected', working: agentName() + ' activity', 'needs-input': 'Question for you', failed: 'Needs review', offline: agentName() + ' disconnected' });
const NOTE_WORDS = { review: 'Check result', resolved: 'Done', 'needs-input': 'Question', queued: 'Queued', working: 'Working', failed: 'Needs review', changed: 'Edited', withdrawn: 'Withdrawn' };

const POSES = { listening: 'listening', working: 'working', paused: 'paused', 'needs-input': 'question', failed: 'concerned', complete: 'cheering', offline: 'asleep' };

// Short enough for the shared inbox header. The full message and the queue
// controls live in Activity. A pause holds the next note, not the running one.
export function activityHeader(status, live) {
  if (!status) return { state: 'checking', pose: 'listening', label: 'Connecting…' };
  const state = STATES.has(status.state) ? status.state : 'offline';
  const queue = Number(status.queued) || 0;
  let label = (live ? liveTitles() : TITLES)[state];
  if (state === 'working') {
    const steps = cleanSteps(status.steps);
    const index = steps?.findIndex(s => s.state === 'active') ?? -1;
    label = index >= 0 ? `Step ${index+1} of ${steps.length}` : (live ? agentName() : 'Agent') + ' working';
    if (status.paused) label = 'Working · queue paused';
    else if (queue) label = 'Working · ' + queue + ' queued';
  } else if (state === 'paused' && queue) label = 'Paused · ' + queue + ' queued';
  else if (state === 'offline') label = (live ? agentName() : 'Agent') + ' offline';
  else if (state === 'needs-input') label = 'Question for you';
  else if (state === 'failed') label = 'Needs review';
  return { state, pose: POSES[state], label };
}

export function createAgentWork({ endpoint, hint: idleHint, livePage = false, connection, integrated = false }) {
  const ui = createHost(`
    ${directionCSS}
    [hidden]{display:none!important}
    :host{--aw-accent:#FF9C87}
    :host([data-sk-theme=light]){--aw-accent:var(--sk-accent)}
    .activity{position:fixed;right:16px;bottom:20px;z-index:${Z.notice};display:flex;align-items:center;gap:7px;box-sizing:border-box;min-width:36px;height:36px;max-width:calc(100vw - 32px);border:0;border-radius:18px;padding:0 10px;background:var(--sk-surface);color:var(--sk-text-2);box-shadow:var(--sk-ring);cursor:pointer;font:500 12px/1 var(--sk-font);transition:color .15s ease}
    .activity:hover{color:var(--sk-text)}
    .activity:focus-visible{outline:2px solid var(--sk-focus);outline-offset:3px}
    .activity svg{flex:none;width:16px;height:16px}
    .activity[data-state=offline]{color:var(--sk-text-3);box-shadow:0 0 0 1px var(--sk-hairline);background:var(--sk-surface)}
    .activity[data-state=working]{color:var(--sk-text)}
    .activity[data-state=working] svg,.activity[data-state=complete] svg{color:var(--aw-accent)}
    .activity[data-state=complete],.activity[data-state=needs-input],.activity[data-state=failed]{color:var(--sk-text)}
    .activity .label{overflow:hidden;white-space:nowrap;text-overflow:ellipsis;max-width:240px;line-height:1.3}
    .activity .count{font-variant-numeric:tabular-nums;color:var(--sk-text-2);margin-right:2px}
    .spin{animation:agent-work-turn 1s linear infinite;transform-origin:50% 50%}
    @keyframes agent-work-turn{to{transform:rotate(360deg)}}
    @media(prefers-reduced-motion:reduce){.spin{animation:none}}
    @media(pointer:coarse){.activity{height:44px;min-width:44px;border-radius:22px;padding:0 13px}}
    .work-panel{width:320px;max-width:calc(100vw - 24px);box-sizing:border-box;display:flex;flex-direction:column}
    :host([data-embedded]){display:contents}
    .work-panel.embedded{width:100%;max-width:none;min-height:0;color:var(--sk-text);font:13px/1.5 var(--sk-font)}
    .embedded .body{overscroll-behavior:contain;padding:12px 14px}
    .embedded .body>:first-child{margin-top:0}
    .embedded .body>:last-child{margin-bottom:0}
    .embedded .actions{flex-shrink:0}
    .work-panel .hd{padding:4px 4px 4px 12px;min-height:44px}
    .work-panel .hd svg{width:16px;height:16px;flex:none}
    .work-panel .hd[data-state=working] .state,.work-panel .hd[data-state=complete] .state{color:var(--aw-accent)}
    .work-panel .hd strong{flex:1}
    .work-panel .body{padding:12px;overflow:auto;min-height:0}
    .work-panel p{margin:0 0 10px;overflow-wrap:anywhere;line-height:1.5}
    .work-panel .msg{font-size:13px;color:var(--sk-text)}
    .work-panel h3{margin:12px 0 6px;font-size:12px;font-weight:600;color:var(--sk-text-2)}
    .work-panel ol,.work-panel ul{list-style:none;margin:0;padding:0;display:grid;gap:6px}
    .work-panel li{display:grid;grid-template-columns:18px 1fr;gap:8px;align-items:start;font-size:12.5px;line-height:1.45;overflow-wrap:anywhere}
    .work-panel li svg{width:16px;height:16px;margin-top:1px}
    .work-panel li[data-state=done],.work-panel li[data-state=pending]{color:var(--sk-text-2)}
    .work-panel li[data-state=pending] svg{color:var(--sk-text-3)}
    .work-panel li[data-state=active]{color:var(--sk-text);font-weight:500}
    .work-panel li[data-state=active] svg,.work-panel li[data-state=resolved] svg{color:var(--aw-accent)}
    .work-panel li small{display:block;color:var(--sk-text-3);font-size:12px}
    .callout{display:grid;grid-template-columns:18px 1fr;gap:8px;align-items:start;background:var(--sk-raised);border-radius:6px;padding:8px 10px;margin:12px 0 0;font-size:12.5px;line-height:1.45}
    .callout svg{width:16px;height:16px;margin-top:1px;color:var(--sk-text-2)}
    .work-panel .hint{font-size:12px;color:var(--sk-text-3);margin:12px 0 0}
    .work-panel .jobs{gap:0}
    .work-panel .jobs li{padding:9px 0;border-bottom:1px solid var(--sk-hairline)}
    .work-panel .jobs li:first-child{padding-top:2px}
    .work-panel .jobs li[data-state=working] svg,.work-panel .jobs li[data-state=needs-input] svg{color:var(--aw-accent)}
    .work-panel .jobs strong{display:block;font-size:12px;font-weight:600;margin-bottom:2px}
    .work-panel .jobs small{margin-top:4px;color:var(--sk-text-2)}
    .work-panel .jobs button{margin:6px 0 0;padding:5px 9px;min-height:30px;border:1px solid var(--sk-hairline);border-radius:8px;background:var(--sk-raised);color:var(--sk-text);font:600 12px/1.25 var(--sk-font);cursor:pointer}
    .work-panel .jobs button:hover{background:var(--sk-hover)}
    .work-panel .jobs li:last-child{border-bottom:0;padding-bottom:2px}
    .work-panel .jobs li{grid-template-columns:17px minmax(0,1fr)}
    .work-panel .jobs li[data-state=failed] svg{color:var(--sk-accent-text)}
    .work-panel .jobs li[data-state=working] strong{color:var(--sk-accent-text)}
    .work-panel .jobs strong{color:var(--sk-text-2)}
    .work-panel .jobs li span{font-size:13px}
    .work-panel .msg{margin-bottom:0}
    .work-panel .actions .pause{margin-right:auto}
    .embedded .actions .pause{margin-right:0;display:flex;align-items:center;gap:5px}
    .embedded .actions .summary{margin-right:auto;align-self:center;color:var(--sk-text-2);font:500 12px/1.3 var(--sk-font)}
    .embedded .actions button{min-height:32px}
    .work-panel .actions{display:flex;justify-content:flex-end;gap:8px;padding:10px 12px;border-top:1px solid var(--sk-hairline)}
    .work-panel .actions button{min-height:36px}
    .work-panel .actions .secondary{font:inherit;font-size:12.5px;color:var(--sk-text);background:var(--sk-raised);border:1px solid var(--sk-hairline);border-radius:6px;padding:7px 12px;cursor:pointer}
    .work-panel .actions .secondary:hover{background:var(--sk-hover)}
    .work-panel button:focus-visible{outline:2px solid var(--sk-focus);outline-offset:2px}
    @media(pointer:coarse){.work-panel .jobs button,.work-panel .actions button{min-height:44px;min-width:44px}}
  `);
  ui.host.dataset.agentWorkUi = '';
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  const badge = el('button', 'activity'); badge.type = 'button'; badge.hidden = true;
  const glyph = el('span'); glyph.setAttribute('aria-hidden', 'true'); glyph.style.display = 'contents';
  const label = el('span', 'label');
  badge.append(glyph, label);
  badge.setAttribute('aria-haspopup', 'dialog'); badge.setAttribute('aria-expanded', 'false'); badge.setAttribute('aria-controls', 'agent-work-panel');
  const live = el('span'); live.setAttribute('role', 'status'); live.setAttribute('aria-live', 'polite');
  Object.assign(live.style, { position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clipPath: 'inset(50%)' });

  const panel = el('section', integrated ? 'embedded work-panel' : 'panel work-panel'); panel.id = 'agent-work-panel'; panel.hidden = true;
  panel.setAttribute('role', integrated ? 'region' : 'dialog'); panel.setAttribute('aria-label', 'Agent activity');
  const hd = el('div', 'hd'); const hdIcon = el('span'); hdIcon.style.display = 'contents'; const heading = el('strong', 'sk-title');
  const x = el('button', 'x sk-x'); x.type = 'button'; x.innerHTML = CLOSE_ICON; x.setAttribute('aria-label', 'Close agent activity'); x.title = 'Close';
  hd.append(hdIcon, heading, x);
  const body = el('div', 'body');
  const text = el('p', 'msg');
  const stepsHead = el('h3', '', 'Progress'); const steps = el('ol');
  const changesHead = el('h3', '', 'What changed'); const changes = el('ul');
  const queue = el('div', 'callout'); queue.innerHTML = icon('queued'); const queueText = el('span', '', 'Your next round is queued. One agent works at a time.'); queue.append(queueText);
  const recording = el('div', 'callout'); recording.innerHTML = icon('listening'); recording.append(el('span', '', 'You are recording voice feedback. Stop and save it before reloading; reloading ends the recording.'));
  const hint = el('p', 'hint');
  const jobs = el('ul', 'jobs'); jobs.hidden = true; jobs.setAttribute('aria-label', 'Note progress');
  const problem = el('p', 'hint'); problem.hidden = true; problem.setAttribute('role', 'alert');
  body.append(text, stepsHead, steps, changesHead, changes, jobs, queue, recording, hint, problem);
  const actions = el('div', 'actions');
  const close = el('button', 'secondary', 'Close'); close.type = 'button';
  const reload = el('button', 'primary', 'Reload preview'); reload.type = 'button'; reload.hidden = true;
  reload.onclick = () => {
    const reason = reloadBlocker();
    if (!reason) return location.reload();
    problem.textContent = reason;
    problem.hidden = false;
    problem.scrollIntoView({block:'nearest'});
  };
  const pause = el('button', 'secondary pause', 'Pause queue'); pause.type = 'button'; pause.hidden = true;
  pause.onclick = () => control(status.paused ? 'resume' : 'pause', pause);
  const summary = el('span', 'summary');
  if (integrated && connection) actions.append(summary);
  actions.append(pause, close, reload);
  const recordingNow = () => !!window.__SAT_VOICE_RECORDING__ && window.__SAT_VOICE_KIND__ === 'session';
  const place = () => { if (!integrated && !panel.hidden) placeNearToolbar(panel, 320); };
  let slot;
  const hide = () => { slot?.want(false); focusFirst(badge); };
  const onKey = e => {
    if (e.key !== 'Escape' || panel.hidden) return;
    if (!e.composedPath().includes(panel) && typing(e)) return;
    e.stopPropagation(); hide();
  };
  if (integrated) {
    ui.host.dataset.embedded = '';
    panel.append(body, actions);
    ui.root.append(panel);
    close.hidden = true;
  } else {
    panel.append(hd, body, actions);
    ui.root.append(badge, live, panel);
    reserveSurface(badge, 'bottom');
    slot = slotPanel('agent-work', visible => {
      panel.hidden = !visible;
      badge.setAttribute('aria-expanded', String(visible));
      if (visible) requestAnimationFrame(() => {
        if (panel.hidden) return;
        place();
        if (!panel.contains(deepActive())) x.focus({ preventScroll: true });
      });
    });
    x.onclick = close.onclick = hide;
    badge.onclick = () => slot.want(panel.hidden, { bump: true });
    addEventListener('keydown', onKey, true);
    addEventListener('resize', place);
  }

  let status = { state: 'offline', message: 'Checking local listener.' };
  let lastAnnouncement = '';
  let fetching = null, refreshRequested = false;
  let alive = true;

  const policy = connection && directionPanel(body,el,control);
  async function control(action, button, noteId, extra) {
    if (button.disabled) return;
    problem.hidden = true;
    button.disabled = true;
    try {
      const result = await fetch(endpoint + '/agent-work/control', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ connection, action, noteId, ...extra }), signal: AbortSignal.timeout(5000),
      });
      if (!result.ok) throw new Error();
      await check();
      return true;
    } catch {
      problem.textContent = 'Couldn’t confirm that action. Check the connection and try again.';
      problem.hidden = false;
    } finally { button.disabled = false; }
  }

  let fingerprint;
  function paintJobs(notes) {
    const key = JSON.stringify(notes);
    if (key === fingerprint) return;
    fingerprint = key;
    const focus = ui.root.activeElement;
    const held = focus && jobs.contains(focus) ? focus.dataset.note : null;
    jobs.hidden = !notes?.length;
    jobs.replaceChildren();
    for (const note of notes || []) {
      if (!Object.hasOwn(NOTE_WORDS, note.status)) continue;
      const li = el('li'); li.dataset.state = note.status;
      li.innerHTML = icon(note.status === 'review' ? 'failed' : note.status === 'withdrawn' || note.status === 'changed' ? 'rejected' : note.status, note.status === 'working' ? 'spin' : '');
      const info = el('div');
      info.append(el('strong', '', NOTE_WORDS[note.status]), el('span', '', note.title));
      if (note.detail) info.append(el('small', '', note.detail));
      if (note.proofId && integrated && ['review', 'resolved'].includes(note.status)) {
        const compare = el('button', '', 'Review result');
        compare.type = 'button'; compare.dataset.note = note.id;
        compare.onclick = async () => {
          const check = window.__SAT_CHECK__;
          await check?.refresh();
          if (!compare.isConnected) return;
          if (check?.start(note.id)) window.__SAT_REVIEW__?.open(null, { keepFocus: true });
          else compare.textContent = 'No pending review';
        };
        info.append(compare);
      } else if (note.status === 'failed' || note.status === 'needs-input') {
        const retry = note.status === 'failed';
        const button = el('button', '', retry ? 'Retry this note' : 'Answer in inbox');
        button.type = 'button'; button.dataset.note = note.id;
        button.onclick = () => {
          if (retry) return control('retry', button, note.id);
          if (integrated) window.__SAT_REVIEW__?.showQuestion(note.id);
          else hide();
        };
        info.append(button);
      }
      li.append(info); jobs.append(li);
    }
    if (held) focusFirst([...jobs.querySelectorAll('button')].find(b => b.dataset.note === held), pause, x);
  }
  function paint(raw) {
    const next = { ...raw, state: STATES.has(raw?.state) ? raw.state : 'offline', message: clip(raw?.message, 400) };
    const stepList = cleanSteps(raw?.steps), changeList = cleanChanges(raw?.changes);
    status = next;
    window.__SAT_AGENT_WORK_STATUS__ = status;
    const s = status.state, title = (connection ? liveTitles() : TITLES)[s];
    if (connection) {
      policy(status);
      paintJobs(status.notes);
      pause.hidden = s === 'offline';
      pause.textContent = status.paused ? 'Resume' : 'Pause queue';
      if (integrated) {
        pause.insertAdjacentHTML('afterbegin', icon(status.paused ? 'resume' : 'paused'));
        const count = status.notes?.length || 0;
        summary.textContent = count ? count + (count === 1 ? ' note' : ' notes') : 'No notes sent';
        summary.hidden = s === 'offline' || (s === 'complete' && !livePage);
      }
      pause.title = status.paused ? 'Resume queued notes' : 'Pausing holds the next note. The current note can finish.';
    }
    badge.hidden = false; badge.dataset.state = s;
    glyph.innerHTML = icon(s, s === 'working' ? 'spin' : '');
    const active = stepList?.find((x) => x.state === 'active');
    const progress = stepList && s === 'working' ? `${stepList.filter((x) => x.state === 'done').length + (active ? 1 : 0)} of ${stepList.length}` : '';
    const words = s === 'working' ? (active?.label || status.message || 'Working') : s === 'complete' ? 'Changes ready' : s === 'needs-input' || s === 'failed' ? title : '';
    label.replaceChildren(); if (progress) label.append(el('span', 'count', progress));
    label.append(words); label.hidden = !words;
    const queuedText = !connection && status.queued ? ' Another round is queued.' : '';
    const message = `${statusLine(title, status.message)}${queuedText}`.trim();
    badge.title = message; badge.setAttribute('aria-label', message);
    // Announce state changes, not every progress line: a polite region that
    // speaks every heartbeat would talk over the reviewer.
    const announce = `${title}.${queuedText}${s === 'complete' ? ' Reload the preview to review the changes.' : ''}`;
    if (lastAnnouncement !== announce) { live.textContent = announce; lastAnnouncement = announce; }

    hd.dataset.state = s; hdIcon.innerHTML = icon(s, s === 'working' ? 'state spin' : 'state'); heading.textContent = title;
    // The heading already says the state: drop a message that only repeats it.
    text.textContent = bodyText(title, status.message, s);
    text.hidden = !text.textContent;
    steps.replaceChildren(); stepsHead.hidden = steps.hidden = !stepList;
    for (const step of stepList || []) {
      const li = el('li'); li.dataset.state = step.state;
      li.innerHTML = icon('step-' + step.state, step.state === 'active' && s === 'working' ? 'spin' : '');
      const t = el('span'); t.append(el('span', '', step.label));
      if (step.state !== 'pending' && step.state !== 'done') t.append(el('small', '', step.state === 'active' ? 'In progress' : 'Failed'));
      li.append(t); li.setAttribute('aria-label', `${step.label}: ${({ done: 'done', active: 'in progress', pending: 'not started', failed: 'failed' })[step.state]}`);
      steps.append(li);
    }
    changes.replaceChildren(); changesHead.hidden = changes.hidden = !changeList;
    for (const c of changeList || []) {
      const li = el('li'); li.dataset.state = c.status;
      li.innerHTML = icon(c.status === 'needs-input' ? 'needs-input' : c.status);
      const t = el('span'); t.append(el('span', '', c.summary)); t.append(el('small', '', CHANGE_WORDS[c.status])); li.append(t);
      changes.append(li);
    }
    queue.hidden = !!connection || !status.queued;
    const rec = recordingNow();
    recording.hidden = !(rec && s === 'complete');
    hint.textContent = s === 'offline' ? 'Your feedback is saved. Start the local listener to apply it automatically, or ask your agent to read the round.'
      : s === 'failed' ? 'Your notes are kept. Open Inbox and choose Send again to retry.'
      : s === 'needs-input' ? 'Open the inbox to answer the agent.'
      : (typeof idleHint === 'string' && idleHint.trim() ? idleHint.trim().slice(0, 200) : 'Inbox → Send starts a local run. Changes stay local for review.');
    hint.hidden = s === 'complete' || s === 'working' && !!stepList;
    if (connection) hint.textContent = s === 'offline' ? 'Reconnect the review server and reload. Unfinished notes stay in the inbox.'
      : status.paused ? 'The current note can finish. Resume to start the next one.'
      : s === 'complete' ? 'Check the changes in the preview. Reopen a note in the inbox if it still needs work.'
      : 'Inbox → Send starts local edits, one note at a time. Keep reviewing while ' + agentName() + ' works.';
    if (connection) {
      hint.hidden = !!status.notes?.length && !status.paused;
      text.hidden = !text.textContent || !!status.notes?.length;
    }
    // A live page repaints itself when a run finishes; Reload would only end a recording.
    reload.hidden = livePage || s !== 'complete'; reload.disabled = rec;
    actions.hidden = integrated && pause.hidden && reload.hidden;
    reload.title = rec ? 'Stop recording first: reloading ends it' : 'Reload to see the changes';
    place();
    document.dispatchEvent(new CustomEvent('show-and-tell:agent-work', { detail: status }));
  }
  // A Send or a manual refresh can arrive during the heartbeat. An earlier
  // response cannot tell us about that change. Coalesce requests made during
  // one read into one more read, and let callers await the fresh result.
  function check() {
    if (!alive) return Promise.resolve();
    refreshRequested = true;
    if (!fetching) fetching = Promise.resolve().then(async () => {
      try {
        while (alive && refreshRequested) {
          refreshRequested = false;
          await readStatus();
        }
      } finally { fetching = null; }
    });
    return fetching;
  }
  async function readStatus() {
    try {
      const r = await fetch(`${endpoint}/agent-work`, { cache: 'no-store', signal: AbortSignal.timeout(6000) });
      if (!r.ok) throw new Error();
      const data = await r.json();
      if (connection && connection !== data.connection) throw new Error();
      if (alive && JSON.stringify(data) !== JSON.stringify(status)) paint(data);
    } catch { if (alive) paint({ state: 'offline', message: 'The local agent listener is not reachable. Your feedback is kept.' }); }
  }
  const onCapture = () => paint(status);
  const interval = setInterval(() => { if (!fetching) check(); }, 2000);
  document.addEventListener('show-and-tell:round-done', check);
  document.addEventListener('show-and-tell:voice-capture', onCapture);
  check();
  return {
    check,
    mount(container) {
      if (!integrated) return;
      // Keep announcements available even with the inbox closed.
      container.getRootNode().append(live);
      container.append(ui.host);
    },
    show(visible) {
      if (!integrated) return;
      if (visible && panel.hidden) body.scrollTop = 0;
      panel.hidden = !visible;
    },
    toggle() {
      if (integrated) window.__SAT_REVIEW__?.toggleActivity();
      else badge.click();
    },
    destroy() {
      alive = false; clearInterval(interval);
      document.removeEventListener('show-and-tell:round-done', check);
      document.removeEventListener('show-and-tell:voice-capture', onCapture);
      removeEventListener('resize', place); removeEventListener('keydown', onKey, true);
      slot?.want(false); live.remove(); ui.host.remove();
    },
  };
}
