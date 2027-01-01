import { agentName } from './agent-name.js';
import { createHost, markChrome, threadCSS, paintThread, slotPanel, Z, failMessage, statusOf, placeNearToolbar, placeToast, slotFront, toolbarShell, holdFocus, focusFirst, focusKeeper, focusMode, onScreen, CLOSE_ICON } from './ui.js';
import { focusInto } from './a11y.js';
import { viewport, belongsToViewport, createViewportSimulator } from './viewport.js';
import { createHandoff, promptControl, agentPrompt, copyPrompt } from './handoff.js';
import { delivered, sentText } from './native/output.js';
import { cleanReplay, stepLabel } from '../server/replay.js';
import { activeProof, revision, roundSnapshot } from '../server/round.js';
import { jumpPage, keyOf, pageKey, readConfig } from './page-key.js';
import { answerDrafts } from './answer-drafts.js';
import { takeKeys } from './listen.js';
import { reviewerName, reviewerLabel, isMine, isForMe, ownsNote } from './reviewer.js';
import { openCopyView } from './copy-open.js';
import { GO_AHEAD } from './replies.js';
import { FONT, MONO } from './brand.js';
import { modes as directionModes } from './direction.js';
import { activityHeader } from './agent-work.js';
import { MARK, BUB } from './brand-art.js';
import { typing, isTheirs, setCommands, keyFor, setKeys, askWhichKeys, launcherName } from './keyboard.js';
import { parameters, variations } from './variations.js';
import { mapPreview } from './reference.js';
import { createRecorder, sequenceView } from './interaction.js';
import { returnToNote,reviewSurface } from './return.js';
import { reviewContext } from './review-context.js';
import { keysCSS, paintKeys, stopWaiting, launcherHint } from './keys-panel.js';
import { reopenNote, installNoteDraft } from './note-draft.js';

const icons = {
  record:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="4" fill="currentColor" stroke="none"/>',
  grip: '<path d="M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01" stroke-width="3"/>',
  edit: '<path d="M4 5h16M12 5v15M8 20h8"/>',
  inbox: '<rect x="3" y="7" width="14" height="14" rx="3"/><path d="M7 3h11a3 3 0 0 1 3 3v11M7 12h6M7 16h4"/>',
  locate: '<circle cx=\"12\" cy=\"12\" r=\"6\"/><path d=\"M12 2v4M12 18v4M2 12h4M18 12h4\"/>',
  voice: '<path d="M8.5 6.5a3.5 3.5 0 0 1 7 0v4a3.5 3.5 0 0 1-7 0ZM5 11a7 7 0 0 0 14 0M12 18v3m-3 0h6"/>',
  viewport: '<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>',
  // More › Viewport draws the device it is on (UX review 4, N16).
  'viewport-tablet': '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M11 18h2"/>',
  'viewport-mobile': '<path d="M9 2.5h6q2.5 0 2.5 2.5v14q0 2.5-2.5 2.5H9q-2.5 0-2.5-2.5V5q0-2.5 2.5-2.5ZM10.5 18.5h3"/>',
  done: '<path d="M21 3 3 10l8 3 3 8 7-18zM11 13 21 3"/>',
  keyboard: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M6 9h.01M10 9h.01M14 9h.01M18 9h.01M6 13h.01M18 13h.01M9.5 15h5"/>',
  more: '<path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.6"/>',
  comment: '<path d="M4 5h16v11H9.5L5 19.5V16H4z"/>',
  tweak: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  updown: '<path d="M8 9l4-4 4 4M8 15l4 4 4-4"/>',
  layout: '<path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>',
  pause: '<path d="M9 5v14M15 5v14"/>',
  page: '<path d="M5 4l6 15 2.2-6.2L19 10.5z"/>',
  markers: '<path d="M3 3l18 18M10.6 5.1A9.7 9.7 0 0 1 12 5c5 0 8.5 4.5 9.5 7a13 13 0 0 1-2.6 3.8M6.6 6.6C4.5 8 3.1 10 2.5 12c1 2.5 4.5 7 9.5 7 1.6 0 3-.4 4.3-1.1M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  markdown: '<rect x="6" y="4" width="12" height="17" rx="2"/><path d="M9 4V3h6v1M9 10h6M9 14h4"/>',
  clear: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  read: '<path d="m2 12 4 4 8-9M10 13l3 3 9-10"/>',
  commit: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  revise: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
  reject: '<path d="M6 6l12 12M18 6L6 18"/>',
  chevron: '<path d="M6 15l6-6 6 6"/>',
  checks: '<path d="M5.2 16.5a7.5 7.5 0 1 1 13.6 0"/><path d="M12 13.5l3.2-3.6"/>'
};
// Mine / Everyone in the inbox. A per-browser view setting, so not a show-and-tell-* key.
const FILTER = 'feedback-toolbar-inbox-filter';
const readFilter = () => { try { return localStorage.getItem(FILTER) === 'mine' ? 'mine' : 'all'; } catch { return 'all'; } };
const sentLabel = ts => { const d = new Date(ts), time = d.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}); return d.toDateString() === new Date().toDateString() ? time : d.toLocaleDateString([], {month:'short',day:'numeric'}) + ', ' + time; };
// The agent's critique has its own panel (critique.js). Your inbox is your notes.
// A note cleared with Clear all is a tombstone on the server (status
// dismissed, resolution "Cleared by …"). It was deleted from the reviewer's
// point of view, so it leaves the inbox as it did when Clear all hard-deleted.
// Rejected notes stay as history.
// A Fix it the reviewer undid in From the agent (critique.js) is the same: the
// note it made never stood, so it doesn't sit under Done as "Not applied".
export const cleared = a => a.status === 'dismissed' && /^(Cleared by |Undone by .*: Fix it taken back\.$)/.test(a.resolution || '');
const mine = a => a.author !== 'agent' && !cleared(a);
const open_ = a => !['resolved','dismissed'].includes(a.status);
/** An open note whose newest message is the agent's: it is waiting on the reviewer. */
export const isQuestion = a => open_(a) && a.author !== 'agent' && a.replies?.length > 0 && a.replies[a.replies.length-1].from === 'agent';
/**
 * The questions waiting on this browser's reviewer: on a note of theirs, or
 * one nobody signed. The inbox's badge, its list and the question notice all count
 * with this, so they agree (UX review 6, N6: the sheet counted everyone's).
 */
export const questionsForMe = rows => rows.filter(a => isQuestion(a) && isForMe(a));
/**
 * A note row's label: its kind, then its viewport when it was left at one.
 * "Any viewport" was the default on nearly every row and pushed the author
 * past the ellipsis (UX review 6, N10). Text edit mode lists only edits, so
 * there the kind goes too.
 */
export function rowLabel(a, editing = false) {
  const kind = editing ? '' : a.kind === 'edit' ? 'Text edit' : a.kind === 'tweak' ? 'Tweak' : 'Comment';
  return [kind, a.viewport?.name].filter(Boolean).join(' · ');
}
// A page is its key (page-key.js): the pathname, or pathname + the host's route params.
const pathOf = url => keyOf(url);
const ART = { comment: MARK };
const svg = key => ART[key] || `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[key] || ''}</svg>`;
// Browser-local like `feedback-toolbar-position`: a `show-and-tell-*` key would ride the KV
// bridge to every reviewer, and one reviewer's drag would switch avoidance off for all.
const HAND_PLACED = 'feedback-toolbar-placed';
// The badge counts new work. Manual pickup also carries older open notes.
// Live mode queues only new work, so show its destination and write access.
export function sendSummary({fresh = 0, n = 0, pages = 1, drafts = 0, tweaks = 0, live = false, agent = agentName(), project = ''} = {}) {
  if (!n) return null;
  const plural = (k, word) => k + ' ' + word + (k === 1 ? '' : 's');
  const facts = [];
  if (drafts) facts.push(plural(drafts, 'text edit') + ' will be saved first.');
  if (tweaks) facts.push(plural(tweaks, 'tweak') + ' will be saved first.');
  const scope = [];
  if (fresh && n > fresh && !live) scope.push('+ ' + plural(n - fresh, 'open note'));
  if (pages > 1) scope.push(plural(pages, 'page'));
  if (live && scope.length) facts.push('Feedback spans ' + scope.join(' · ') + '.');
  return {
    heading: live ? [agent, project].filter(Boolean).join(' · ') : plural(fresh || n, fresh ? 'new note' : 'open note'),
    detail: live ? 'Can edit this project.' : scope.join(' · '),
    facts,
    label: fresh ? 'Send ' + fresh : 'Send again',
  };
}

export function createReviewTools({ endpoint, sessionId, editMode, copyView = true, localHandoff = false, connection }) {
  const handoff = createHandoff(endpoint, localHandoff, connection);
  const work = window.__SAT_AGENT_WORK__;
  const inInbox = () => mode === 'inbox' || mode === 'activity';
  let critiqueCount = window.__SAT_CRITIQUE_COUNT__ || 0;
  const activity = () => window.__SAT_AGENT_WORK_STATUS__;
  const connected = () => connection && activity()?.connection === connection;
  const liveLabel = { review: 'Check result', working: 'Working', queued: 'Queued', failed: 'Needs review', 'needs-input': 'Question', resolved: 'Done', changed: 'Not sent', withdrawn: 'Withdrawn' };
  const liveJob = a => connected() && activity().notes?.find(j => j.id === a.id && j.revision === revision(a));
  let sending = false, lost = null, jump = 0;
  const jumpKey = 'sat-jump:' + String(window.__SAT_PROJECT__ || '');
  function resumeJump() {
    try {
      const saved=JSON.parse(sessionStorage.getItem(jumpKey));
      if (!saved || saved.path!==pageKey() || Date.now()-saved.at>15000) return;
      sessionStorage.removeItem(jumpKey);
      const note=rows.find(n=>n.id===saved.id);
      if (note) setTimeout(()=>locate(note),150);
    } catch { /* Storage may be disabled. The inbox still works. */ }
  }
  const project = localHandoff && typeof window.__SAT_PROJECT__ === 'string' ? window.__SAT_PROJECT__ : '';
  // All text needs the review server's copy view; a host without one passes copyView:false.
  const canCopyView = copyView !== false && !!endpoint;
  let rows = [], sessions = [], mode = null, expanded = false, loading = false, error = '', focused = null, saving = false, armedAt = 0, who = readFilter();
  const openRows = new Set();
  // A note just added, until the server lists it. The component posts it after
  // telling us, and the event stream polls every 3s, so without this Send's
  // count lagged a new note by up to 3s.
  //
  // ⚠️ One note, two ids. The component makes the note with its own id
  // (Date.now()), and the server stores it under a new one ("ann_…") with the
  // component's id as clientId. Matching on id alone counted the optimistic
  // copy and the server copy as two notes until the optimistic one aged out
  // (15s): Send went 3, 4, 5 for one note and the inbox listed it twice. So
  // `added` is keyed by the component's id, and a note is the same note when
  // either id matches.
  const added = new Map();
  const idsOf = a => [a.id, a.clientId].filter(Boolean).map(String);
  const listed = () => sessions.length ? sessions.flatMap(s => s.annotations.map(a => ({ ...a, page: s.url, here: s.id === sessionId }))) : rows.map(a => ({ ...a, page: location.href, here: true }));
  const knownIds = list => new Set(list.flatMap(idsOf));
  const allRows = () => { const list = listed(); if (!added.size) return list; const known = knownIds(list); return list.concat([...added.values()].filter(a => !idsOf(a).some(id => known.has(id))).map(a => ({ ...a, page: location.href, here: true }))); };
  function noteAdded(a) {
    if (!a?.id || a.author === 'agent' || ['resolved','dismissed'].includes(a.status)) return;
    document.dispatchEvent(new CustomEvent('show-and-tell:note-added'));
    const key = String(a.clientId || a.id);
    // The server's copy (from the stream) replaces the optimistic one, never joins it.
    if (!idsOf(a).some(id => knownIds(listed()).has(id))) added.set(key, { ...added.get(key), ...a, reviewer: a.reviewer || reviewerName() || undefined, status: a.status || 'pending', timestamp: Number(a.timestamp) || Number(a.createdAt) || Date.now(), seen: Date.now() });
    updateButtons(); if (mode === 'inbox' && !focused && !saving) render();
    refresh(true); setTimeout(() => refresh(true), 700);
  }
  const simulator = createViewportSimulator();
  const ui = createHost(`
    [hidden],.panel[data-deferred]{display:none!important}
    .panel{position:fixed;right:20px;bottom:122px;width:320px;max-width:calc(100vw - 24px);max-height:calc(100dvh - 150px);overflow:auto;z-index:${Z.panel};font:13px/1.5 var(--sk-font)}
    .panel.strip{width:max-content}.panel.strip .hd{border-bottom:0;padding:6px 6px 6px 11px;white-space:nowrap}.panel.strip .body{display:none}
    .hd #commit-all,.hd #all-copy{padding:3px 9px;min-height:26px;font-size:12px}.hd #toggle{display:grid;place-items:center;width:26px;height:26px;min-height:26px;padding:0}.hd #toggle[aria-expanded=true] svg{transform:rotate(180deg)}
    .hd{position:sticky;top:0;background:var(--sk-surface);z-index:2}
    .body{padding:12px}.hint{color:var(--sk-text-2);margin:0 0 12px}.empty{padding:16px 8px 12px;text-align:center;margin:0;line-height:1.5;text-wrap:balance}
    .empty strong{display:block;color:var(--sk-text);margin-bottom:3px}
    .row .replay-steps{display:flex;align-items:center;gap:6px;margin:4px 0 0;overflow-wrap:anywhere}
    .row .replay-steps button{flex:none;font-size:12px;margin-left:auto}
    .row{padding:7px 0 9px;border-bottom:1px solid var(--sk-hairline)}.row:last-child{border-bottom:0}
    /* An answered row holds focus (F-Answer): its ring clears the text it surrounds. */
    .row[tabindex="-1"]:focus{outline:2px solid var(--sk-focus);outline-offset:4px;border-radius:4px}
    /* Brought into view, a row leaves room for that ring (6px) below and above it (UX review 6, N9). */
    .row{scroll-margin-block:8px}
    .meta{display:flex;align-items:center;gap:6px;color:var(--sk-text-2);font-size:12px;min-height:26px;margin-bottom:3px}.meta .tools{margin-left:auto;display:flex;align-items:center;gap:1px;flex:none}.meta .tools button{padding:0;width:26px;min-height:26px;display:grid;place-items:center}.meta .label{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .copy{white-space:pre-wrap;overflow-wrap:anywhere;margin:2px 0;font-size:13px}.row:not(.open) .copy{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}.row[data-expandable]{cursor:pointer}
    /* Before and After are words, not a coloured bar down one side: the old
       text keeps its strike-through, the new text reads at full strength. */
    .diff{display:grid;grid-template-columns:max-content minmax(0,1fr);gap:2px 8px;align-items:baseline;margin:0}.diff>div{display:contents}
    .diff small{font-size:12px;color:var(--sk-text-3)}.diff .txt{white-space:pre-wrap;overflow-wrap:anywhere;min-width:0}
    .before .txt{color:var(--sk-text-2);text-decoration:line-through;text-decoration-thickness:1px}.after .txt{font-size:12.5px}
    .row:not(.open) .before .txt{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.row:not(.open) .after .txt{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}
    .actions{display:flex;gap:6px;flex-wrap:wrap;margin-top:8px}button{min-height:32px}button:focus-visible,textarea:focus-visible,select:focus-visible{outline:2px solid var(--sk-focus);outline-offset:2px}
    .actions button{padding:4px 10px;font:inherit}
    label{display:block;margin:10px 0 4px;color:var(--sk-text-2)}textarea{width:100%;min-height:90px;box-sizing:border-box;resize:vertical}
    .message{padding:9px 12px;color:var(--sk-text-2);overflow-wrap:anywhere}.message.error{color:#df8989}:host([data-sk-theme=light]) .message.error{color:#c53030}
    .devices{display:grid;gap:8px}.devices button{text-align:left;display:flex;justify-content:space-between;padding:10px 12px}
    select{font:inherit;background:var(--sk-surface);color:var(--sk-text);padding:6px;border:1px solid var(--sk-hairline);border-radius:8px;max-width:100%}
    .sec{display:flex;align-items:center;gap:6px;font-size:12px;font-weight:600;color:var(--sk-text-2);margin:14px 0 0;padding-bottom:4px;border-bottom:1px solid var(--sk-hairline)}.sec:first-child{margin-top:0}
    .sec .n{font-weight:500;color:var(--sk-text-3)}
    .meta .label.page{color:var(--sk-text-2);overflow-wrap:anywhere}.meta .q{color:var(--sk-text);font-weight:600}
    .tweak-what{margin:2px 0 3px;font:12px/1.4 var(--sk-mono);overflow-wrap:anywhere}
    .who-bar{margin:0 0 8px;color:var(--sk-text-2);font-size:12px}
    .who-bar .chips{display:flex;gap:2px;border-radius:9px;background:var(--sk-raised);padding:2px}
    .who-bar .chip{flex:1;border:0;border-radius:7px;font-weight:500;min-height:26px;padding:3px 9px}
    .who-bar .chip[aria-pressed=true]{background:var(--sk-surface);box-shadow:0 1px 3px rgba(0,0,0,.12),inset 0 0 0 1px var(--sk-hairline);font-weight:600}
    .meta .by{color:var(--sk-text);font-weight:500}.meta .label.with-by{display:flex}.meta .label.with-by .txt{min-width:0;overflow:hidden;text-overflow:ellipsis}.meta .label.with-by .sep{flex:none;white-space:pre}.meta .label.with-by .by{flex:none;max-width:60%;overflow:hidden;text-overflow:ellipsis}
    .row.from-agent{display:flex;align-items:center;justify-content:space-between;gap:12px}.row.from-agent .copy{margin:0}
    .hd .heading{display:contents}
    .hd .agent-label,.hd .bub,.hd .work-switch{display:none}
    .with-work .hd{gap:8px;padding:9px 9px 9px 12px}
    .with-work .hd .heading{display:grid;flex:1;min-width:0;grid-template-columns:auto 1fr;gap:2px 6px;align-items:baseline}
    .with-work .hd .grow{margin:0;font-size:12px;align-self:center;justify-self:start;min-width:18px;text-align:center;padding:0 4px;border-radius:5px;background:var(--sk-raised);color:var(--sk-text-2)}
    .with-work .hd .grow:empty{display:none}
    .with-work .hd .agent-label{display:block;grid-column:1/-1;font:500 12px/1.3 var(--sk-font);color:var(--sk-text-2);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .with-work .hd .bub,.with-work .hd .bub svg{display:block;width:35px;height:35px;flex:none}
    .with-work .hd .bub[data-pose=working]{animation:bub-bob 1.5s ease-in-out infinite}
    .with-work .hd .bub[data-pose=cheering]{animation:bub-hop .45s ease-out}
    @keyframes bub-bob{50%{transform:translateY(-1.5px) rotate(-4deg)}}
    @keyframes bub-hop{35%{transform:translateY(-3px) rotate(7deg)}70%{transform:rotate(-4deg)}}
    @media(prefers-reduced-motion:reduce){.with-work .hd .bub[data-pose]{animation:none}}
    .with-work .hd .work-switch{display:inline-flex;align-items:center;gap:3px;padding:5px 8px;border-radius:8px;border:1px solid var(--sk-hairline);color:var(--sk-text);font:600 12px/1 var(--sk-font);flex:none}
    .work-switch svg{width:13px;height:13px;transform:rotate(90deg)}
    [data-mode=activity] .work-switch svg{transform:rotate(-90deg)}
    .work-switch:disabled{opacity:.55;cursor:default}
    @media(max-width:360px){.with-work .hd{padding:7px 4px 7px 9px;gap:5px}.with-work .hd .bub,.with-work .hd .bub svg{width:31px;height:31px}}
    .panel:is([data-mode=inbox],[data-mode=activity]){display:flex;flex-direction:column;overflow:hidden}
    .panel[data-mode=inbox] :is(.hd,.message){flex:none}
    .panel[data-mode=inbox] .body{min-height:0;overflow:auto;overscroll-behavior:contain}
    @media(max-height:490px){
      .with-work .hd{padding-block:4px}
      .panel[data-mode=inbox] .body{padding-block:6px}
      .panel[data-mode=inbox] .sec:first-child{margin-top:0}
      .panel[data-mode=inbox] .row{padding-block:3px 5px}
      .panel[data-mode=inbox] .who-bar{margin:8px 0 0}
      .panel[data-mode=inbox] .send-footer{padding-block:6px}
      .panel[data-mode=inbox].short{overflow:auto;overscroll-behavior:contain}
      .panel[data-mode=inbox].short .body{overflow:visible;flex:none}
      .panel[data-mode=inbox].short .send-footer{max-height:none;overflow:visible}
    }
    .send-footer:empty{display:none}
    .send-footer{flex:none;padding:10px 12px;border-top:1px solid var(--sk-hairline);font-size:12px;line-height:1.4;background:var(--sk-surface);max-height:25dvh;overflow:auto}
    .delivery + .actions{padding-top:6px}
    .send-footer .actions{margin:0;align-items:center;flex-wrap:nowrap}
    .send-footer button{flex:none;font-weight:600;white-space:nowrap}
    .send-footer .summary{min-width:0;flex:1;margin:0;color:var(--sk-text-2);text-wrap:pretty}
    .send-footer .summary b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600;color:var(--sk-text);font-size:13px}
    .send-footer .hint{margin:0 0 6px}
    .send-footer .primary,.copy-send{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:5px 10px}
    .send-footer .copy-send{padding:5px 6px;font-size:12px;color:var(--sk-text-2)}
    .send-footer .actions svg{width:16px;height:16px}
    .send-footer button[aria-disabled=true]{opacity:.65;cursor:progress}
    .delivery{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:6px}
    .sent{display:flex;align-items:flex-start;gap:6px}.sent svg{flex:none;width:14px;height:14px;margin-top:2px}
    .delivery .sent{margin:2px 0 0;font-size:12px;overflow-wrap:anywhere;grid-column:1}
    .delivery .sent svg{color:var(--sk-accent-text)}
    .delivery strong{font-size:13px;font-weight:600}
    .agent-prompt{display:contents}
    .agent-prompt button.ghost{grid-column:2;grid-row:1/3;color:var(--sk-text);border:1px solid var(--sk-hairline);font-weight:600}
    .agent-prompt :is(span,textarea){grid-column:1/-1;font-size:12px;margin-top:6px}
    .agent-prompt span:empty{display:none}
    .agent-prompt span{color:var(--sk-text-2)}
    /* The notice's shape and type (voice.css.js .notice). A guard or a heads-up
       is not an error: its lead is the text colour. Red is for a real failure,
       a note that did not save (UX review 6, N8). */
    .toast{position:fixed;z-index:${Z.toast};max-width:min(320px,calc(100vw - 24px));padding:9px 12px;border-radius:8px;font:12px/1.45 var(--sk-font);background:var(--sk-surface);color:var(--sk-text);box-shadow:0 4px 18px rgba(0,0,0,.25),0 0 0 1px var(--sk-hairline)}
    .toast strong{color:var(--sk-text);font-weight:600}.toast.fail strong{color:#df8989}:host([data-sk-theme=light]) .toast.fail strong{color:#c53030}
${threadCSS()}
${keysCSS}
    /* Who has the keys, beside the bar for a moment as they change hands. */
    .owner{position:fixed;z-index:${Z.toast};padding:6px 10px;border-radius:8px;background:var(--sk-surface);color:var(--sk-text);font:500 12px/1.3 var(--sk-font);white-space:nowrap;pointer-events:none;box-shadow:0 2px 8px rgba(0,0,0,.2),0 0 0 1px var(--sk-hairline)}
    .toast .actions{margin-top:6px}
    /* Text is 12px or more (ui.js's shared sizes go to 11px). */
    .hd .grow,.chip,.status,.who{font-size:12px}
    @media (pointer:coarse){button{min-height:44px}.who-bar .chip{min-height:44px}.meta .tools button{width:44px;min-height:44px}.hd #commit-all,.hd #all-copy,.hd #toggle{min-height:44px}.hd #toggle{width:44px;height:44px;min-width:44px;display:grid;place-items:center}.panel.strip .hd{padding:3px 3px 3px 12px}}
  `);
  const panel = document.createElement('section'); panel.className = 'panel'; panel.hidden = true;
  panel.setAttribute('aria-label', 'Review tools');
  panel.innerHTML = '<div class="hd"><span class="bub" aria-hidden="true"></span><span class="heading"><span id="title" class="title sk-title">Feedback inbox</span><span class="grow" id="count"></span><span class="agent-label"></span></span><button type="button" class="work-switch ghost"></button><button id="all-copy" class="ghost" hidden title="Edit every string, full page">All text</button><button id="commit-all" class="primary" hidden>Save</button><button id="toggle" class="iconbtn" hidden></button><button id="close" class="sk-x" aria-label="Close review panel" title="Close">' + CLOSE_ICON + '</button></div><div class="message" id="message" role="status" aria-live="polite"></div><div class="body" id="body"></div>';
  const footer = document.createElement('footer');
  footer.className = 'send-footer';
  panel.append(footer);
  ui.root.append(panel);
  const switchView = panel.querySelector('.work-switch');
  const avatar = panel.querySelector('.bub');
  const agentLabel = panel.querySelector('.agent-label');
  work?.mount(panel);
  switchView.onclick = toggleActivity;
  function toggleActivity() {
    if (!work || saving || focused || !popupYields()) return;
    open(mode === 'activity' ? 'inbox' : 'activity');
    switchView.focus({preventScroll:true});
  }
  let pendingQuestion;
  function showQuestion(id) {
    if (mode !== 'activity') return;
    open('inbox');
    switchView.focus({preventScroll:true});
    pendingQuestion = id;
    focusQuestion();
  }
  // The queue can arrive before the question thread, even during a refresh.
  // Keep the jump pending only while the reviewer stays on the switch.
  switchView.onblur = () => { pendingQuestion = null; };
  function focusQuestion() {
    if (!pendingQuestion || ui.root.activeElement !== switchView) return;
    const row = [...panel.querySelectorAll('article.question')].find(el => el.dataset.annotation === pendingQuestion);
    if (!row) return;
    pendingQuestion = null;
    row.scrollIntoView({block:'nearest'});
    row.querySelector('.actions button')?.focus({preventScroll:true});
  }
  ui.el('close').onclick = () => open(null);
  ui.el('toggle').innerHTML = svg('chevron');
  ui.el('toggle').onclick = () => { expanded = !expanded; render(); };
  // All text (copy edit mode): every string on the page and in its scripts, full page.
  const allText = () => act(async () => {
    const r = await openCopyView(endpoint);
    if (!r.ok) throw new Error(`Couldn’t open All text: ${r.error}.`);
    if (r.blocked) throw new Error(`The browser blocked the new tab. Open ${r.url}`);
  });
  ui.el('all-copy').onclick = allText;
  ui.el('commit-all').onclick = () => act(async () => {
    const n = draftEdits().filter(d => !d.unplaced).length; const result = await editMode.commit();
    if (result.failed || result.count < n) throw new Error('Could not save. Your drafts are kept; retry when connected.');
  });
  const toast = document.createElement('div'); toast.className = 'toast'; toast.hidden = true; toast.setAttribute('role','alert'); ui.root.append(toast);
  let toastTimer = null;
  const pageHint = document.createTextNode('Clicks go to the page. Press the pointer again to comment.');
  // `fail`: something the reviewer made was lost or not saved. Only that is red.
  function showToast(node, ms = 5000, fail = false) {
    toast.replaceChildren(node); toast.hidden = false; toast.classList.toggle('fail', fail);
    const r = toolbarShell()?.getBoundingClientRect();
    const w = Math.min(320, innerWidth - 24);
    toast.style.left = Math.max(12, Math.min((r ? r.right : innerWidth - 12) - w, innerWidth - w - 12)) + 'px';
    const below = r && r.top < innerHeight - r.bottom;
    toast.style.top = below ? Math.ceil(r.bottom + 10) + 'px' : 'auto';
    toast.style.bottom = below ? 'auto' : Math.max(12, innerHeight - (r ? r.top : innerHeight - 70) + 10) + 'px';
    // Leave the Inbox actions reachable on narrow screens.
    const openPanel=ui.root.querySelector('.panel:not([hidden])');
    if (openPanel?.offsetWidth) {
      const p=openPanel.getBoundingClientRect(), t=toast.getBoundingClientRect();
      if(t.left<p.right&&t.right>p.left&&t.bottom>p.top&&t.top<p.bottom){
        if(p.left>t.width+22)toast.style.left=(p.left-t.width-10)+'px';
        else if(p.right+t.width+22<innerWidth)toast.style.left=(p.right+10)+'px';
        else { toast.style.top=Math.max(8,p.top-t.height-10)+'px';toast.style.bottom='auto'; }
      }
    }
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { toast.hidden = true; }, ms);
  }
  function offerUndo(label, restore) {
    const path=pageKey(), at=sessionId;
    const undo=button('Undo',async()=>{
      undo.disabled=true;
      if(path!==pageKey()||at!==sessionId){showToast('Return to the original view first.');return;}
      try{
        await restore();
        document.dispatchEvent(new CustomEvent('show-and-tell:annotations-refresh'));
        showToast('Restored.',1800);
      }catch{showToast('Unable to undo. Check the latest version in your Inbox.',4000,true);}
    });
    const node=document.createElement('div');
    node.style.cssText='display:flex;align-items:center;gap:14px;justify-content:space-between';
    node.append(label,undo);showToast(node,12000);
  }
  function receipt(result,label){
    if(!result?.undoToken)return;
    const {id,undoToken}=result;
    offerUndo(label,()=>request('annotations/'+encodeURIComponent(id)+'?undo=apply','PATCH',{undoToken,reviewer:reviewerName()}));
  }
  // ⚠️ Clear all used to delete every note on this page, everyone's, in one
  // click or a bare X key. It now clears only the notes this reviewer owns
  // (the seam in build.mjs filters with ownsNote and asks this first). The
  // first press arms it and says exactly what it will clear; only a second
  // press within the window does it.
  window.__SAT_CONFIRM_CLEAR__ = (count, others = 0) => {
    const t = document.createElement('div'); const s = document.createElement('strong');
    const theirs = others ? ' Notes from other reviewers stay.' : '';
    if (!count) {
      armedAt = 0;
      s.textContent = others ? 'None of the notes on this page are yours.' : 'Nothing to clear on this page.';
      t.append(s, document.createTextNode(others ? ' Clear removes only your own notes.' : ''));
      showToast(t); return false;
    }
    const now = Date.now();
    if (armedAt && now - armedAt < 5000) { armedAt = 0; toast.hidden = true; return true; }
    armedAt = now;
    s.textContent = count === 1 ? 'Clear your note on this page?' : 'Clear your ' + count + ' notes on this page?';
    t.append(s, document.createTextNode(' Press Clear again within 5 seconds.' + theirs + ' To drop one note, delete it in the inbox instead.'));
    showToast(t); return false;
  };
  // One floating layer at a time (UX review 5, #1). The toolbar's own comment
  // popup is not in the panel slot, so More, the inbox and the rest
  // opened over it, and on a phone a half-typed note sat behind the sheet.
  // A bar button that opens something closes an empty popup first. A popup
  // with words in it stays and the button waits: the note is the reviewer's,
  // and the popup is the component's, with no draft to keep it in.
  // Returns true when the way is clear.
  function popupYields() {
    // Any popup on the page that is not on its way out, whatever its opacity:
    // one still fading in (a slow machine) holds words too, and onScreen()'s
    // opacity floor let a bar button walk past it. Hidden ones (visibility,
    // display, no size) still don't count: nothing invisible blocks the bar.
    const pop = [...document.querySelectorAll('[data-annotation-popup]')].find(n => { if (!n.isConnected || n.hidden || /is-exiting/.test(n.className)) return false; const r = n.getBoundingClientRect(), cs = getComputedStyle(n); return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden'; });
    if (!pop) return true;
    const field = pop.querySelector('textarea');
    // Any words count, an edit popup's too: React keeps defaultValue in step
    // with what is typed, so an unchanged note can't be told from a changed one.
    if ((field?.value || '').trim()) {
      const t = document.createElement('div'); const b = document.createElement('strong'); b.textContent = 'Finish or cancel the note first.';
      t.append(b); showToast(t, 4000); field.focus({ preventScroll: true });
      return false;
    }
    pop.querySelector('.sat-cancel')?.click();
    return true;
  }
  // Exit is the component's own button, and the one that threw a typed note
  // away: it collapsed the bar and the popup with it (UX review 6, N3). It
  // waits behind words as our bar buttons do. Capture on the document runs
  // before React's listener on its root.
  const isExit = b => b?.parentElement?.querySelector(':scope>.sat-tip')?.firstChild?.textContent?.trim() === 'Exit';
  document.addEventListener('click', e => {
    const b = e.target?.closest?.('[data-sat-toolbar] .sat-controls button');
    if (!b || !isExit(b) || popupYields()) return;
    e.preventDefault(); e.stopPropagation();
  }, true);
  // A new note the server would not take (413 too long, 409, offline). The
  // toolbar keeps it on the page and in this browser; say so, never silently.
  window.__SAT_SAVE_FAILED__ = err => {
    if (err?.shown) return; // Layout moves says it beside its own Add
    const t = document.createElement('div'); const s = document.createElement('strong');
    const status = statusOf(err), away = !status || status === 404 || status === 408 || status === 429 || status >= 500;
    s.textContent = away ? 'Not saved yet.' : 'Your note was not saved.';
    t.append(s, document.createTextNode(' ' + (away ? 'The review server isn’t answering. Your note is kept here and saves when it’s back.'
      : status === 413 ? 'It is too long. Open it from its marker and make it shorter.' : status === 409 ? 'This project has no room for more notes. Close some first.' : 'The review server refused it. It is kept on this page.')));
    showToast(t, 9000, true);
  };
  window.__SAT_NOT_YOURS__ = a => {
    const t = document.createElement('div'); const s = document.createElement('strong');
    s.textContent = a?.reviewer ? 'This note is ' + reviewerLabel(a.reviewer) + '\u2019s.' : 'This note is not yours.';
    t.append(s, document.createTextNode(' Only the reviewer who left it can delete it.'));
    showToast(t);
  };
  // The bar (show-and-tell.pen, "Show and tell redesign", chapter 1). It reads
  // as a round: move, the four ways to give feedback, then the round's own
  // controls (Inbox, More). Exactly one mode is on; names and
  // keys live in tooltips. On a phone the current mode is one named button that
  // opens a short sheet, because phones have no hover for tooltips.
  // The component's own tools (layout, pause, markers, copy, clear, settings)
  // stay mounted but hidden: React owns them. More lists them and clicks them.
  let dock = null, dockEnd = null, more = false, sheetOpen = false;
  const MODES = [
    { key:'comment', name:'Comment', hint:'Select an element and leave a note.' },
    { key:'voice', name:'Talk', hint:'Point as you speak to attach voice notes.' },
    { key:'edit', name:'Edit text', hint:'Rewrite text in place or edit all page text.' },
    { key:'tweak', name:'Tweak', hint:'Adjust size, spacing and colour using the page’s styles.' },
  ];
  const tweak = () => window.__SAT_TWEAK__;
  const modeAvailable = m => m.key === 'tweak' ? !!tweak() : m.key === 'voice' ? !!window.__SAT_VOICE__ : m.key === 'edit' ? !readConfig().media : true; // a finished film has no text to rewrite
  const native = () => window.__SAT_NATIVE__;
  const voiceOn = () => !!window.__SAT_VOICE_RECORDING__ || slotFront() === 'voice';
  function currentMode() {
    if (voiceOn()) return 'voice';
    if (editMode?.active) return 'edit';
    if (tweak()?.active) return 'tweak';
    return 'comment';
  }
  function setMode(key) {
    if (key !== 'comment' && key !== currentMode() && !popupYields()) return;
    setMore(false); setSheet(false); native()?.stopArrange();
    // Choosing any tool takes clicks back from the page (Use the page).
    if (native()?.usingPage) native().usePage(false);
    // Talk's setup panel closes on any other mode, and on Talk again (voice.js
    // close). A recording keeps going: it has its own Stop.
    const voice = window.__SAT_VOICE__;
    if (key === 'voice' && slotFront() === 'voice' && !window.__SAT_VOICE_RECORDING__) { voice?.close?.(); updateButtons(); return; }
    if (key !== 'voice' && !window.__SAT_VOICE_RECORDING__) voice?.close?.();
    if (key === 'edit') { tweak()?.toggle(false); editMode?.toggle(); open(editMode?.active ? 'edits' : null); return; }
    // Talk owns the page while it points: leave Edit text and Tweak first, or
    // Tweak would keep swallowing the clicks that pick a target.
    if (key === 'voice') { tweak()?.toggle(false); if (editMode?.active) editMode.toggle(false); window.__SAT_VOICE__?.open(); updateButtons(); return; }
    if (editMode?.active) editMode.toggle(false);
    tweak()?.toggle(key === 'tweak');
    updateButtons();
  }
  // Clicks go to the page with the bar still open: to open a menu, sign in, move
  // a step on. The bar's own button and More both come here; again is Comment.
  function togglePage() {
    if (native()?.usingPage) { setMode('comment'); return; }
    if (!native() || !popupYields()) return;
    // Talk decides who gets clicks while it records, so this would do nothing.
    if (window.__SAT_VOICE_RECORDING__) { showToast(document.createTextNode('Stop recording first, or choose Interact in Talk to use the page.'), 3600); return; }
    setMode('comment'); native().usePage(true); updateButtons();
    showToast(pageHint, 2400);
  }
  const barOpen = () => !!document.querySelector('[data-sat-toolbar] .sat-shell.expanded');
  // What each key does while the bar is open. Which key that is, and whether a
  // press counts, is keyboard.js's to say.
  const byKey = key => () => {
    const m = MODES.find(x => x.key === key);
    if (!modeAvailable(m) || (key === 'edit' && !editMode)) return;
    setMode(key);
    // Comment goes back to the words Esc put by, when there are some (note-draft.js).
    if (key === 'comment') reopenNote();
    whichKeys();
  };
  const clickBarTool = label => () => { const b = barTool(label); if (b && !b.disabled) b.click(); };
  function toggleMarkers() {
    const b = barTool('Show markers') || barTool('Hide markers');
    if (!b || b.disabled) return;
    b.click();
    requestAnimationFrame(() => {
      if (!barOpen()) return;
      const key = keyFor('markers');
      showToast(document.createTextNode(window.__SAT_MARKERS_SHOWN__
        ? 'Markers shown' : `Markers hidden. ${key ? `Press ${key}` : 'Use More tools'} to show them.`), 2400);
    });
  }
  setCommands({
    canStart: key => key === 'comment' || (key === 'edit' && !!editMode && !readConfig().media),
    // Escape in a same-origin frame doesn't bubble to the top document.
    closePanel() {
      if (more || sheetOpen) { setMore(false); setSheet(false); return true; }
      if (native()?.flow.state.settings) { native().flow.set({ settings: false }); return true; }
      if (mode && mode !== 'edits') { open(null, { keepFocus: true }); return true; }
      return false;
    },
    comment: byKey('comment'), voice: byKey('voice'), edit: byKey('edit'), tweak: byKey('tweak'),
    // Focus goes with it: Cmd or Ctrl Enter sends only from the inbox.
    inbox: () => { const b = dock?.querySelector('[data-review=inbox]'); b?.focus({ preventScroll: true }); b?.click(); },
    help: () => { if (mode === 'keys') { open(null); return; } if (popupYields()) openKeys(); },
    layout: clickBarTool('Layout mode'), pause: clickBarTool('Pause animations'),
    markers: toggleMarkers, copy: clickBarTool('Copy feedback'),
  });
  function openKeys() { setMore(false); setSheet(false); open('keys'); requestAnimationFrame(() => panel.querySelector('.key-set button')?.focus({ preventScroll: true })); }
  installNoteDraft(() => keyFor('comment'), localHandoff);
  // T was Edit text, N was Comment. Someone who knew those keys is told once, and can have them back.
  function whichKeys() {
    if (!askWhichKeys()) return;
    const t = document.createElement('div'), s = document.createElement('strong'), row = document.createElement('div');
    s.textContent = 'The keys have changed.';
    row.className = 'actions';
    const done = map => () => { setKeys({ map }); toast.hidden = true; focusMode(); };
    row.append(button('Use the new keys', done('review')), button('Keep the old ones', done('classic')));
    t.append(s, document.createTextNode(' C comments, E edits text, T tweaks. They were N, T and D.'), row);
    showToast(t, 12000);
  }
  // Who has the keys, said beside the bar when a key opened it, and for as long
  // as the page has them with the bar still open (Talk, on Interact).
  const ownerTag = document.createElement('div'); ownerTag.className = 'owner'; ownerTag.setAttribute('role', 'status'); ownerTag.hidden = true; ui.root.append(ownerTag);
  launcherHint(ui.root, !!editMode && !readConfig().media);
  let ownerTimer = 0;
  document.addEventListener('show-and-tell:keys', e => {
    const mine = e.detail.owner === 'review', stay = !mine && barOpen();
    clearTimeout(ownerTimer); ownerTag.hidden = true;
    if (!(stay || mine && e.detail.by === 'key') || innerWidth < 600) return;
    ownerTag.textContent = mine && launcherName() ? `Press ${launcherName()} to close Review` : mine ? 'Review has the keys' : 'The page has the keys';
    // Once the bar has its full width.
    ownerTimer = setTimeout(() => {
      const r = toolbarShell()?.getBoundingClientRect(); if (!r || !barOpen()) return;
      ownerTag.hidden = false;
      const w = ownerTag.offsetWidth, h = ownerTag.offsetHeight;
      ownerTag.style.left = Math.round(r.left - w - 10 > 8 ? r.left - w - 10 : Math.min(r.right + 10, innerWidth - w - 8)) + 'px';
      ownerTag.style.top = Math.round(r.top + (r.height - h) / 2) + 'px';
      if (!stay) ownerTimer = setTimeout(() => { ownerTag.hidden = true; }, 2200);
    }, 320);
  });
  // Bar buttons carry no native title: one styled tooltip (below) reads data-tip
  // and data-key, like the component's own "Exit Esc". The aria-label stays.
  const make = (cls, key, label) => { const b = document.createElement('button'); b.className = cls; b.dataset.review = key; b.dataset.tip = label; b.setAttribute('aria-label', label); b.innerHTML = svg(key); return b; };
  let resumeFreeze=false;
  const recorder = (localHandoff || connection) && createRecorder({
    endpoint, usePage:()=>{
      setMode('comment');
      resumeFreeze=!!native()?.flow.state.paused;
      native()?.flow.set({paused:false,usePage:true});
      updateButtons();
    },
    comment:()=>{
      setMode('comment');
      if (resumeFreeze) native()?.flow.set({paused:true});
      resumeFreeze=false;
      updateButtons();
    }, say:text=>showToast(document.createTextNode(text),4300)
  });
  function startTake(source){
    if (!popupYields() || window.__SAT_VOICE_RECORDING__) return;
    setMore(false);setSheet(false);open(null);
    recorder.open(source);
  }
  function attachDock() {
    const controls = document.querySelector('[data-sat-toolbar] .sat-controls');
    if (!controls || dock?.isConnected) return;
    const cls = controls.querySelector('button')?.className || '';
    dock = markChrome(document.createElement('div')); dock.className = 'sk-review-controls';
    dock.append(make(cls, 'grip', 'Move toolbar'));
    const modes = document.createElement('div'); modes.className = 'sk-modes'; modes.setAttribute('role','group'); modes.setAttribute('aria-label','Feedback mode');
    for (const m of MODES) {
      const b = make(cls, m.key, m.name); b.dataset.mode = m.key;
      // Build each button once. Replacing its contents during a click leaves
      // the click's target detached, and the component then reads the click
      // as one on the page and opens a comment on it.
      const word = document.createElement('span'); word.className = 'sk-label'; word.textContent = m.name; word.setAttribute('aria-hidden', 'true'); b.append(word);
      b.setAttribute('aria-pressed','false');
      b.onclick = e => { e.stopPropagation(); setMode(m.key); };
      modes.append(b);
    }
    const pick = make(cls + ' sk-mode-pick', 'mode', 'Change mode'); pick.setAttribute('aria-haspopup','menu'); pick.setAttribute('aria-expanded','false');
    pick.onclick = e => { e.stopPropagation(); if (!sheetOpen && !popupYields()) return; setSheet(!sheetOpen); };
    const page = make(cls, 'page', 'Use the page'); page.setAttribute('aria-pressed','false');
    page.onclick = e => { e.stopPropagation(); togglePage(); };
    const divider = document.createElement('span'); divider.className = 'sk-divider'; divider.setAttribute('aria-hidden','true');
    const inbox = make(cls, 'inbox', 'Feedback inbox'); inbox.setAttribute('aria-pressed','false');
    inbox.onclick = e => { e.stopPropagation(); if (!inInbox() && !popupYields()) return; setMore(false); setSheet(false); open(inInbox() ? null : 'inbox'); };
    dock.append(modes, pick, page);
    if (recorder) {
      const record=make(cls,'record','Record interaction');
      const caption=document.createElement('span');
      caption.className='sk-record-label';caption.textContent='Record';caption.setAttribute('aria-hidden','true');
      record.append(caption);
      record.onclick=e=>{e.stopPropagation();startTake(record);};
      dock.append(record);
      const freeze=make(cls,'pause','Freeze motion');
      freeze.onclick=e=>{e.stopPropagation();barTool('Pause animations')?.click();updateButtons();};
      dock.append(freeze);
    }
    dock.append(divider,inbox);
    dockEnd = markChrome(document.createElement('div')); dockEnd.className = 'sk-review-controls sk-review-end';
    const moreButton = make(cls, 'more', 'More tools'); moreButton.setAttribute('aria-haspopup','menu'); moreButton.setAttribute('aria-expanded','false');
    moreButton.onclick = e => { e.stopPropagation(); if (!more && !popupYields()) return; setSheet(false); setMore(!more); };
    dockEnd.append(moreButton);
    controls.prepend(dock);
    controls.insertBefore(dockEnd, controls.querySelector(':scope>[class*="divider"]') || controls.lastElementChild);
    controls.querySelectorAll('button:not([aria-label])').forEach(b => {
      const tooltip = b.parentElement.querySelector('.sat-tip');
      if (tooltip) b.setAttribute('aria-label', tooltip.childNodes[0]?.textContent?.trim() || tooltip.textContent.trim());
    });
    if (!editMode) { const edit = dock.querySelector('[data-mode=edit]'); edit.disabled = true; edit.dataset.tip = window.__SAT_EDIT_STANDDOWN__ || 'Text editing unavailable'; }
    paintShortcuts();
    for (const el of [dock, dockEnd]) { el.addEventListener('pointerover', tipOver); el.addEventListener('pointerout', tipOut); el.addEventListener('focusin', tipFocus); el.addEventListener('focusout', hideTip); el.addEventListener('pointerdown', hideTip, true); }
    watchInert();
    const grip = dock.querySelector('[data-review=grip]');
    grip.style.touchAction = 'none'; grip.style.cursor = 'grab';
    let drag = null;
    grip.onpointerdown = e => {
      if (e.button !== 0) return;
      placedByHand(); setMore(false); setSheet(false);
      e.preventDefault(); e.stopPropagation();
      const r = document.querySelector('[data-sat-toolbar]').getBoundingClientRect();
      drag = { x:e.clientX, y:e.clientY, left:r.left, top:r.top };
      grip.setPointerCapture(e.pointerId);
    };
    grip.onpointermove = e => { if (drag) move(drag.left + e.clientX-drag.x, drag.top+e.clientY-drag.y); };
    grip.onpointerup = grip.onpointercancel = () => { drag = null; };
    grip.onkeydown = e => {
      if (!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home'].includes(e.key)) return;
      e.preventDefault();e.stopPropagation();placedByHand();const r = document.querySelector('[data-sat-toolbar]').getBoundingClientRect();
      const step = e.shiftKey ? 40 : 10;
      move(e.key === 'Home' ? innerWidth-r.width-20 : r.left+(e.key==='ArrowRight'?step:e.key==='ArrowLeft'?-step:0),e.key === 'Home' ? innerHeight-r.height-20 : r.top+(e.key==='ArrowDown'?step:e.key==='ArrowUp'?-step:0));
    };
    updateButtons();
  }
  // More, and the phone's mode sheet: small menus just above the bar, one at
  // a time in the panel slot. They cover nothing but the bar's own band.
  const menuStyle = document.createElement('style');
  menuStyle.textContent = `
    .menu{position:fixed;z-index:${Z.panel};width:max-content;min-width:232px;max-width:calc(100vw - 24px);padding:6px;background:var(--sk-surface);color:var(--sk-text);border-radius:14px;box-shadow:var(--sk-ring);font:400 13px/1.4 var(--sk-font)}
    .menu{overflow-y:auto;overscroll-behavior:contain;scrollbar-width:thin}
    .menu button{display:flex;align-items:center;gap:10px;width:100%;min-height:34px;padding:6px 10px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;text-align:left;cursor:pointer}
    .menu button:hover,.menu button:focus-visible{background:var(--sk-hover);outline:none}
    /* The keyboard's place in the menu is a ring, not only the hover tint (UX review 6, N11). */
    .menu button:focus-visible{outline:2px solid var(--sk-focus);outline-offset:-2px}
    .menu button svg{flex:none;width:16px;height:16px;color:var(--sk-text-2)}.menu button svg[data-art]{width:18px;height:18px;color:var(--sk-text)}
    .menu .k,.menu .v{margin-left:auto;padding-left:16px;color:var(--sk-text-3);font-size:12px}
    .menu .k{min-width:20px;padding:1px 5px;border:1px solid var(--sk-hairline);border-radius:5px;line-height:16px;text-align:center}
    .menu .v{color:var(--sk-text-2)}
    .menu hr{border:0;border-top:1px solid var(--sk-hairline);margin:5px 4px}
    .menu .danger,.menu .danger svg{color:#FF8FB3}
    /* Light: the dark theme's danger pink is 2.4:1 on white; this is 5.9:1 (N6). */
    :host([data-sk-theme=light]) .menu .danger,:host([data-sk-theme=light]) .menu .danger svg{color:#B0204A}
    .menu .two{display:grid;gap:2px}.menu .two small{color:var(--sk-text-2);font-size:12px;line-height:1.35}
    .menu.sheet button{align-items:flex-start;padding:10px}.menu.sheet button svg{margin-top:1px}
    .menu.sheet button[aria-checked=true]{background:var(--sk-raised)}
    .menu.sheet .two>span{font-weight:600}
    .menu .tick{margin-left:auto;padding-left:4px;visibility:hidden}
    .menu .tick svg{color:var(--sk-accent-text)}.menu [aria-checked=true] .tick{visibility:visible;color:var(--sk-text)}
    @media (pointer:coarse){.menu button{min-height:44px}.menu .k{display:none}}
    /* The bar's tooltip, drawn like the component's own ("Exit Esc"). */
    .tip{position:fixed;z-index:${Z.toast};padding:6px 10px;background:#1D1A2F;color:rgba(255,244,224,.94);font:500 12px/1.3 var(--sk-font);border-radius:8px;width:max-content;max-width:min(316px,calc(100vw - 16px));white-space:normal;text-wrap:balance;pointer-events:none;box-shadow:0 2px 8px rgba(12,10,24,.3),0 0 0 1px rgba(255,244,224,.14)}
    .tip::after{content:"";position:absolute;left:var(--x,50%);top:calc(100% - 4px);width:8px;height:8px;background:inherit;border-radius:0 0 2px 0;transform:translateX(-50%) rotate(45deg)}
    .tip.below::after{top:-4px;border-radius:2px 0 0 0}
    /* The key hint is quieter than the name but still 4.5:1 (N6): dark .65, light .6. */
    .tip .k{margin-left:4px;color:rgba(255,244,224,.68)}
    :host([data-sk-theme=light]) .tip{background:#FFFCF5;color:rgba(29,26,47,.94);box-shadow:0 2px 8px rgba(0,0,0,.08),0 4px 16px rgba(0,0,0,.06),0 0 0 1px rgba(0,0,0,.04)}
    :host([data-sk-theme=light]) .tip .k{color:rgba(29,26,47,.66)}
  `;
  ui.root.append(menuStyle);
  const menu = document.createElement('div'); menu.className = 'menu'; menu.setAttribute('role','menu'); menu.setAttribute('aria-label','More tools'); menu.hidden = true;
  const sheet = document.createElement('div'); sheet.className = 'menu sheet'; sheet.setAttribute('role','menu'); sheet.setAttribute('aria-label','Feedback mode'); sheet.hidden = true;
  ui.root.append(menu, sheet);
  // A menu is one tab stop (UX review 6, N11): ArrowUp and ArrowDown move
  // between its items and wrap, Home and End go to the first and last.
  for (const m of [menu, sheet]) {
    m.addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const items = [...m.querySelectorAll('button')].filter(b => !b.disabled && !b.hidden);
      if (!items.length) return;
      const i = items.indexOf(ui.root.activeElement), last = items.length - 1;
      const to = { ArrowDown: i < 0 ? 0 : i === last ? 0 : i + 1, ArrowUp: i <= 0 ? last : i - 1, Home: 0, End: last }[e.key];
      if (to === undefined) return;
      e.preventDefault(); e.stopPropagation(); items[to].focus();
    });
    m.addEventListener('focusin', e => { for (const b of m.querySelectorAll('button')) b.tabIndex = b === e.target ? 0 : -1; });
  }
  // One tooltip for every button on the bar. Hover waits as the component's
  // does (a short pause, then at once while moving along the bar); keyboard focus shows
  // it at once. Never on touch: there is no hover, and the phone's mode button
  // is labelled.
  const tipEl = document.createElement('div'); tipEl.className = 'tip'; tipEl.setAttribute('aria-hidden', 'true'); tipEl.hidden = true; tipEl.dataset.barTip = '';
  ui.root.append(tipEl);
  let tipFor = null, tipTimer = 0, tipShownAt = 0;
  const tipButton = e => { const b = e.target?.closest?.('button[data-tip]'); return b && !b.hidden ? b : null; };
  const settingsOpen = () => !!document.querySelector('[data-sat-toolbar] .sat-settings.enter');
  function paintTip(b) {
    tipEl.replaceChildren(document.createTextNode(b.dataset.tip));
    if (b.dataset.key) { const k = document.createElement('span'); k.className = 'k'; k.textContent = b.dataset.key; tipEl.append(k); }
    tipEl.hidden = false;
    const r = b.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const left = Math.round(Math.max(8, Math.min(r.left + r.width / 2 - w / 2, innerWidth - w - 8)));
    const below = r.top - 14 - h < 8;
    tipEl.classList.toggle('below', below);
    let top = below ? r.bottom + 14 : r.top - 14 - h;
    // The agent's question notice sits just above the bar: open above it, not
    // over it, a dark tooltip on a dark line (UX review 5, #3).
    const n = noticeRect();
    if (n && !below && left < n.right && left + w > n.left && top < n.bottom && top + h > n.top) top = Math.max(8, n.top - 6 - h);
    tipEl.style.left = left + 'px'; tipEl.style.top = Math.round(top) + 'px';
    tipEl.style.setProperty('--x', Math.round(r.left + r.width / 2 - left) + 'px');
  }
  function noticeRect() {
    const n = document.querySelector('[data-replies-ui]')?.shadowRoot?.querySelector('[data-question-notice]');
    if (!n || n.hidden) return null;
    const r = n.getBoundingClientRect();
    return r.width ? r : null;
  }
  function showTip(b, now) {
    clearTimeout(tipTimer);
    if (more || sheetOpen || settingsOpen() || (mode && b.getAttribute('aria-pressed') === 'true')) return;
    const go = () => { if (!b.isConnected || b.hidden) return; tipFor = b; paintTip(b); tipShownAt = Date.now(); };
    if (now || Date.now() - tipShownAt < 400) go(); else tipTimer = setTimeout(go, 350);
  }
  function hideTip() { clearTimeout(tipTimer); if (!tipEl.hidden) tipShownAt = Date.now(); tipEl.hidden = true; tipFor = null; }
  // Expanding the row can scroll its controls under a stationary pointer.
  // The keyboard hint belongs to the focused button throughout that motion.
  const keyboardHint = () => tipFor && document.activeElement === tipFor && tipFor.matches(':focus-visible');
  function tipOver(e) { if (keyboardHint() || e.pointerType === 'touch') return; const b = tipButton(e); if (b && b !== tipFor) showTip(b, false); }
  function tipOut(e) { if (keyboardHint()) return; const b = tipButton(e); if (b && !b.contains(e.relatedTarget)) hideTip(); }
  // Focus that a closing panel handed back says nothing new, and a message on screen is what there is to read.
  let keyAt = 0; addEventListener('keydown', e => { if (e.key === 'Tab' || e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End') keyAt = Date.now(); }, true);
  function tipFocus(e) { const b = tipButton(e); if (b && b.matches(':focus-visible') && Date.now() - keyAt < 400 && toast.hidden && !noticeRect()) showTip(b, true); }
  addEventListener('scroll', () => {
    if (keyboardHint()) paintTip(tipFor);
    else hideTip();
  }, { passive: true, capture: true });
  // The component's own tooltips ("Exit Esc") open on hover under
  // every layer of ours. More, Talk's setup or its dock opening over a tooltip
  // the pointer rests on left an empty dark tab poking out past the layer
  // (UX review 6, N1). While a wrapper is hovered, each frame asks what is on
  // top at points across its tooltip; if any is one of our layers, the
  // tooltip is hidden until it is clear again. Never half covered.
  const BAR_TIPS = '[data-sat-toolbar] .sat-controls .sat-tool';
  function underUs(t) {
    const r = t.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    // Its edges too: Talk's setup tucks over the top by under 2px.
    const xs = [r.left + 0.5, r.left + r.width / 4, r.left + r.width / 2, r.right - r.width / 4, r.right - 0.5], ys = [r.top + 0.5, r.top + r.height / 2, r.bottom - 0.5];
    for (const x of xs) for (const y of ys) {
      const top = document.elementFromPoint(x, y);
      if (top?.closest?.('.sk-edit-ui') && !top.closest('[data-sat-root]')) return true;
    }
    return false;
  }
  let tipLoop = 0;
  function coverTips() {
    for (const t of document.querySelectorAll(BAR_TIPS + '>.sat-tip')) {
      const on = t.parentElement.matches(':hover') && underUs(t);
      if (t.hasAttribute('data-sk-covered') !== on) t.toggleAttribute('data-sk-covered', on);
    }
  }
  function watchTips() {
    if (tipLoop) return;
    const tick = () => { coverTips(); tipLoop = document.querySelector(BAR_TIPS + ':hover') ? requestAnimationFrame(tick) : 0; };
    tick();
  }
  document.addEventListener('pointerover', e => { if (e.target?.closest?.(BAR_TIPS)) watchTips(); }, true);
  document.addEventListener('show-and-tell:slot', watchTips);
  document.addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); }, true);
  // Hidden controls take no focus. Collapsed, the bar's controls (our dock
  // with them) stay mounted but hidden; closed, the component's Settings panel
  // is only faded out. Both are inert until they show, so Tab can't land on
  // Move toolbar or the docs link that no one can see.
  let inertWatch = null;
  function syncInert() {
    const bar = document.querySelector('[data-sat-toolbar]'); if (!bar) return;
    const controls = bar.querySelector('.sat-controls');
    if (controls) {
      const off = /hidden/.test(controls.className);
      if (controls.inert !== off) {
        controls.inert = off;
        if (!off) sizeBar();
      }
      if (off) hideTip();
    }
    for (const s of bar.querySelectorAll('.sat-settings')) {
      const off = !/enter/.test(s.className);
      if (s.inert !== off) s.inert = off;
      const page = s.querySelector('.sat-integrations.sat-current') ? 'integrations' : 'settings';
      if (s.dataset.skPage !== page) {
        const navigating = !off && !!s.dataset.skPage;
        s.dataset.skPage = page;
        s.scrollTop = 0;
        if (navigating) {
          const target = s.querySelector(page === 'settings' ? '.sat-settings-links' : '.sat-settings-back');
          target?.focus({preventScroll:true});
          target?.scrollIntoView({block:'nearest'});
        }
      }
    }
  }
  function watchInert() {
    const bar = document.querySelector('[data-sat-toolbar]'); if (!bar) return;
    if (inertWatch?.bar !== bar) { inertWatch?.obs.disconnect(); const obs = new MutationObserver(syncInert); obs.observe(bar, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] }); inertWatch = { bar, obs }; }
    syncInert();
  }
  // The key on each button's tooltip and in aria-keyshortcuts, from the map in use.
  function paintShortcuts() {
    if (!dock) return;
    for (const b of dock.querySelectorAll('[data-mode],[data-review=inbox]')) {
      const key = b.disabled ? '' : keyFor(b.dataset.mode || 'inbox');
      if (key) { b.dataset.key = key; b.setAttribute('aria-keyshortcuts', key); } else { delete b.dataset.key; b.removeAttribute('aria-keyshortcuts'); }
    }
  }
  document.addEventListener('show-and-tell:keys-change', () => { paintShortcuts(); if (mode === 'keys') render(); });
  // The component's own tools only: the dock has a Use the page of its own.
  const barTool = label => document.querySelector(`[data-sat-toolbar] .sat-controls .sat-tool>button[aria-label="${label}"]`);
  function item(parent, iconKey, label, action, { key = '', value = '', danger = false, checked = null, hint = '' } = {}) {
    const b = document.createElement('button'); b.type = 'button'; b.setAttribute('role', checked === null ? 'menuitem' : 'menuitemradio');
    if (checked !== null) b.setAttribute('aria-checked', String(checked));
    if (danger) b.className = 'danger';
    b.innerHTML = svg(iconKey);
    if (hint) { const two = document.createElement('span'); two.className = 'two'; const n = document.createElement('span'); n.textContent = label; const s = document.createElement('small'); s.textContent = hint; two.append(n, s); b.append(two); }
    else b.append(document.createTextNode(label));
    if (value) { const v = document.createElement('span'); v.className = 'v'; v.textContent = value; b.append(v); }
    if (key) { const k = document.createElement('span'); k.className = 'k'; k.textContent = key; b.append(k); }
    if (checked !== null) { const t = document.createElement('span'); t.className = 'tick'; t.innerHTML = svg('commit'); b.append(t); }
    b.onclick = e => { e.stopPropagation(); action(); };
    parent.append(b); return b;
  }
  function secondaryMode(m,cur) {
    return recorder && cur!==m.key && (m.key==='voice' || m.key==='tweak') &&
      !!(window.__SAT_GAME__ || window.__player?.getTime || readConfig().media ||
        document.querySelector('section.shot,[aria-roledescription="slideshow" i],#leftPage'));
  }
  function buildMenu() {
    menu.replaceChildren();
    // The Layout palette and Settings take focus as they open (a11y.js): More
    // closes under the item that opened them, and focus would fall to the page.
    const proxy = (label, into) => () => { setMore(false); barTool(label)?.click(); if (into) focusInto(into); requestAnimationFrame(updateButtons); };
    const on = label => barTool(label)?.dataset.active === 'true';
    const name = viewport().name;
    item(menu, name === 'desktop' ? 'viewport' : 'viewport-' + name, 'Viewport', () => { setMore(false); open('viewport'); }, { value: name[0].toUpperCase() + name.slice(1) });
    if (recorder && !dock.querySelector('[data-review=record]')?.offsetWidth)
      item(menu,'record','Record interaction',()=>startTake(dockEnd.querySelector('[data-review=more]')));
    for(const m of MODES) if(modeAvailable(m) && secondaryMode(m,currentMode()) && !dock.querySelector('.sk-mode-pick')?.offsetWidth)
      item(menu,m.key,m.name,()=>{setMore(false);setMode(m.key);},{key:keyFor(m.key)});
    // On is a state (shown everywhere); the letter is a key hint (hidden on touch).
    if (barTool('Layout mode')) item(menu, 'layout', 'Layout moves', proxy('Layout mode'), on('Layout mode') ? { value: 'On' } : { key: keyFor('layout') });
    if (native()) item(menu, 'page', 'Use the page', () => { setMore(false); togglePage(); }, native().usingPage ? { value: 'On' } : {});
    if (barTool('Pause animations')) item(menu, 'pause', 'Pause animations', proxy('Pause animations'), on('Pause animations') ? { value: 'On' } : { key: keyFor('pause') });
    if (window.__SAT_CRITIQUE__?.runChecks) item(menu, 'checks', 'Run checks', () => { setMore(false); window.__SAT_CRITIQUE__.runChecks(); });
    // Use the live marker state for both labels.
    const markers = window.__SAT_MARKERS_SHOWN__ === false ? 'Show markers' : 'Hide markers';
    if (barTool('Hide markers') || barTool('Show markers')) item(menu, 'markers', markers, () => { setMore(false); toggleMarkers(); requestAnimationFrame(updateButtons); }, { key: keyFor('markers') });
    menu.append(document.createElement('hr'));
    if (barTool('Copy feedback')) item(menu, 'markdown', 'Notes as Markdown', proxy('Copy feedback'), { key: keyFor('copy') });
    if (canCopyView) item(menu, 'edit', 'All text', () => { setMore(false); allText(); });
    const gone = new Set((native()?.cleared?.() || []).map(String)), n = allRows().filter(a => a.here && open_(a) && ownsNote(a) && !idsOf(a).some(id => gone.has(String(id)))).length;
    // Armed by a first press (the toast says so): the item itself now says the second press clears.
    const armed = armedAt && Date.now() - armedAt < 5000;
    if (barTool('Clear all')) item(menu, 'clear', armed ? `Press again to clear ${n === 1 ? 'your note' : n ? `your ${n} notes` : 'your notes'}` : n ? `Clear my ${n} ${n === 1 ? 'note' : 'notes'}` : 'Clear my notes', proxy('Clear all'), { danger: true });
    menu.append(document.createElement('hr'));
    if (sessionId && parameters().length) item(menu,'layout','Try variations',()=>{
      setMore(false);
      if (experiment) return open('variations');
      const session=sessionId, url=location.href;
      const instance=variations(parameters(),async (comment,variation)=>{
        if (session!==sessionId || location.href!==url) throw new Error('Page changed');
        const reviewer=reviewerName();
        const note=await request('sessions/'+session+'/annotations','POST',{
          id:crypto.randomUUID(),kind:'feedback',comment,variation,element:'Page styles',elementPath:'html',
          ...(connection || localHandoff ? {reviewContext:reviewContext({},document.documentElement)} : {}),
          viewport:{width:innerWidth,height:innerHeight},url,...(reviewer?{reviewer}:{}),
        });
        noteAdded(note);
        if (experiment===instance) open('inbox');
      },button);
      experiment=instance;
      open('variations');
    });
    item(menu, 'keyboard', 'Keyboard', openKeys, { key: keyFor('help') });
    if (barTool('Settings')) item(menu, 'settings', 'Settings', proxy('Settings', 'settings'));
  }
  function buildSheet() {
    sheet.replaceChildren();
    const cur = currentMode();
    for (const m of MODES) if (modeAvailable(m) && (m.key !== 'edit' || editMode)) item(sheet, m.key, m.name, () => setMode(m.key), { hint: m.hint, checked: cur === m.key && !native()?.usingPage });
  }
  function placeMenu(el) {
    const r = toolbarShell()?.getBoundingClientRect(); if (!r?.width) return;
    const recording = document.querySelector('[data-voice-ui]')?.shadowRoot?.querySelector('.dock:not([hidden])')?.getBoundingClientRect();
    const top = Math.min(r.top, recording?.top ?? r.top), bottom = Math.max(r.bottom, recording?.bottom ?? r.bottom);
    const above = top - 20, below = innerHeight - bottom - 20;
    const up = above >= below;
    el.style.maxHeight = Math.max(0, Math.floor(up ? above : below)) + 'px';
    el.style.top = up ? 'auto' : Math.ceil(bottom + 8) + 'px';
    el.style.bottom = up ? Math.ceil(innerHeight - top + 8) + 'px' : 'auto';
    if (innerWidth < 600) Object.assign(el.style, { left: '12px', right: '12px', width: 'auto' });
    else { el.style.width = ''; el.style.right = 'auto'; const w = el.getBoundingClientRect().width || 240; el.style.left = Math.round(Math.max(12, Math.min(r.right - w, innerWidth - w - 12))) + 'px'; }
  }
  const moreSlot = slotPanel('more', visible => { menu.hidden = !(visible && more); if (!visible && more) { more = false; syncMenus(); } else if (visible) placeMenu(menu); });
  const sheetSlot = slotPanel('mode-sheet', visible => { sheet.hidden = !(visible && sheetOpen); if (!visible && sheetOpen) { sheetOpen = false; syncMenus(); } else if (visible) placeMenu(sheet); });
  function syncMenus() {
    dockEnd?.querySelector('[data-review=more]')?.setAttribute('aria-expanded', String(more));
    dock?.querySelector('[data-review=mode]')?.setAttribute('aria-expanded', String(sheetOpen));
  }
  // Closing a menu that had focus (Esc, or an item that opens nothing) puts
  // focus back on the button that opened it, not on the page (F-Return).
  function setMore(next) {
    if (next === more) return;
    const back = !next && menu.contains(ui.root.activeElement);
    more = next; if (more) { buildMenu(); toast.hidden = true; hideTip(); }
    moreSlot.want(more, { bump: true }); syncMenus();
    if (more && moreSlot.visible) { placeMenu(menu); menu.querySelector('button')?.focus(); }
    if (back) focusFirst(dockEnd?.querySelector('[data-review=more]'));
  }
  function setSheet(next) {
    if (next === sheetOpen) return;
    const back = !next && sheet.contains(ui.root.activeElement);
    sheetOpen = next; if (sheetOpen) { buildSheet(); hideTip(); }
    sheetSlot.want(sheetOpen, { bump: true }); syncMenus();
    if (sheetOpen && sheetSlot.visible) { placeMenu(sheet); (sheet.querySelector('[aria-checked=true]') || sheet.querySelector('button'))?.focus(); }
    if (back) focusFirst(dock?.querySelector('[data-review=mode]'));
  }
  function move(x,y) {
    const r = document.querySelector('[data-sat-toolbar]').getBoundingClientRect(), v = shell(), off = v.left - r.left;
    // Clamp what is visible, not the wrapper: collapsed, the wrapper is still
    // the open bar's width and the 44px button sits at its right end. Clamped
    // by the wrapper, a page narrowed to phone width (a browser's device mode)
    // left the button just past the right edge, out of reach.
    const position = {x:Math.max(12-off,Math.min(x,innerWidth-12-off-v.width)), y:Math.max(12,Math.min(y,innerHeight-r.height-12))};
    document.dispatchEvent(new CustomEvent('show-and-tell:toolbar-position',{detail:position}));
    requestAnimationFrame(positionPanel);
    try {localStorage.setItem('feedback-toolbar-position',JSON.stringify(position));} catch {}
  }
  // The component clamps its position against a hardcoded 337px width (build.mjs seam).
  window.__SAT_TOOLBAR_WIDTH__ = () => document.querySelector('[data-sat-toolbar]')?.getBoundingClientRect().width || 337;
  // The visible shell inside the wrapper: the open bar, or the collapsed button.
  function shell() { const bar = document.querySelector('[data-sat-toolbar]'); return (bar?.querySelector('.sat-shell') || bar).getBoundingClientRect(); }
  window.__SAT_TOOLBAR_OFFSET__ = () => { const bar = document.querySelector('[data-sat-toolbar]'); return bar ? Math.max(0, shell().left - bar.getBoundingClientRect().left) : 0; };
  // Measure the available controls, which vary with the mode and agent.
  function sizeBar() {
    const bar = document.querySelector('[data-sat-toolbar]'); const controls = bar?.querySelector('.sat-controls'); if (!controls || !barOpen()) return;
    const pick = dock?.querySelector('[data-review=mode]'); if (pick) sizePick(pick);
    let left = Infinity, right = -Infinity;
    // The toolbar entrance scales the row. Its painted bounds can be
    // half the final size, causing a second jump once the animation ends.
    for (const c of controls.children) {
      if (!c.offsetWidth) continue;
      left = Math.min(left, c.offsetLeft);
      right = Math.max(right, c.offsetLeft + c.offsetWidth);
    }
    if (left === Infinity) return;
    // The component keeps the bar 20px from each edge (its own clamp), so the
    // bar may be at most the screen less 40px.
    const w = Math.min(Math.ceil(right - left + 12), innerWidth - 40);
    const now = parseFloat(bar.style.getPropertyValue('--sk-toolbar-width')) || 0;
    if (Math.abs(now - w) > 1) bar.style.setProperty('--sk-toolbar-width', w + 'px');
    // Keep the whole bar inside the screen, whichever way it grew.
    // A bar nobody dragged stays on the right edge as its width changes.
    requestAnimationFrame(() => { const r = bar.getBoundingClientRect(); let hand = false; try { hand = !!localStorage.getItem(HAND_PLACED); } catch {}
      if (!hand && Math.abs(r.right - (innerWidth - 20)) > 1) move(innerWidth - 20 - r.width, r.top);
      else if (r.left < 11 || r.right > innerWidth - 19) move(Math.min(r.left, innerWidth - r.width - 20), r.top);
      if (Math.abs(now - w) > 1) positionPanel(); });
  }
  const style = document.createElement('style');
  style.textContent = `
    [data-sat-toolbar]{--sk-toolbar-width:316px;--sk-toolbar-height:38px;--sk-hit:30px;--sk-launch:36px;width:var(--sk-toolbar-width)!important;font-family:${FONT}!important}
    [data-sat-toolbar] button{font-family:inherit}
    /* A fixed control layout prevents rewrapping while the shell opens. Only
       the small shell changes size; icons keep their size and position. */
    [data-sat-toolbar] .sat-shell{box-sizing:border-box;min-height:0;padding:0!important;animation:none;box-shadow:0 4px 16px rgba(12,10,24,.26),0 0 0 1px rgba(255,244,224,.16)!important;transition:width 280ms cubic-bezier(.22,1,.36,1),height 280ms cubic-bezier(.22,1,.36,1)}
    /* Clip only while the shell shrinks, so the full-width controls row can't
       show past it. Once it's a circle the count badge overhangs its corner,
       and a permanent clip cut the badge off. The badge waits for the clip. */
    [data-sat-toolbar] .sat-shell.collapsed{width:var(--sk-launch)!important;height:var(--sk-launch)!important;animation:sk-toolbar-conceal 280ms linear}
    /* The component counts visible markers on one page. Use Send's project total. */
    [data-sat-toolbar] .sat-mark [class*="badge"]{display:none!important}
    [data-sat-toolbar] .sat-mark{width:var(--sk-launch)!important;height:var(--sk-launch)!important;background-size:21px 21px!important}
    [data-sat-toolbar] [class*="collapsed"][data-unsent]::after{content:attr(data-unsent);position:absolute;top:-5px;right:-5px;box-sizing:border-box;min-width:17px;height:17px;padding:0 4px;border-radius:10px;text-align:center;background:#FF5436;color:#1D1A2F;font:700 12px/17px ${FONT};pointer-events:none}
    [data-sat-toolbar] .sat-shell.expanded{width:var(--sk-toolbar-width)!important;height:var(--sk-toolbar-height)!important;border-radius:12px!important;animation:sk-toolbar-reveal 280ms linear}
    [data-sat-theme=light] [data-sat-toolbar] .sat-shell,[data-sat-toolbar] .sat-shell[class*="light"]{box-shadow:0 2px 8px rgba(29,26,47,.1),0 8px 24px rgba(29,26,47,.12),0 0 0 1px rgba(29,26,47,.1)!important}
    @keyframes sk-toolbar-reveal{from,to{overflow:hidden}}
    @keyframes sk-toolbar-conceal{from,to{overflow:hidden}}
    [data-sat-toolbar] .sat-controls{position:absolute;right:6px;top:50%;width:calc(var(--sk-toolbar-width) - 12px);max-width:none!important;flex-shrink:0;flex-wrap:nowrap;gap:2px;justify-content:flex-end;filter:none!important;transform:translateY(-50%);transition:opacity 120ms ease-out,transform 180ms ease-out}
    [data-sat-toolbar] .sat-controls[class*="hidden"]{opacity:0;transform:translate(8px,-50%)}
    [data-sat-toolbar] .sat-controls[class*="visible"]{opacity:1;transform:translate(0,-50%);transition-delay:70ms}
    /* Host pages' bare button rules leak in (the Ghost theme gives every
       button min 44x44 under 1024px wide). Zero the minimums; rules below
       re-raise them for our dock. */
    [data-sat-toolbar] button,[data-sat-root] button{min-width:0;min-height:0}
    /* Order, not DOM position: React owns the component's own nodes. Its tools
       stay mounted, hidden, and More clicks them; only its close stays. */
    .sk-review-controls{display:flex;align-items:center;gap:1px;flex-shrink:0;order:1!important}
    .sk-review-end{order:30!important}
    [data-sat-toolbar] .sat-controls>[class*="divider"]{display:none!important}
    [data-sat-toolbar] .sat-controls>:last-child{order:50}
    [data-sat-toolbar] .sat-controls>.sat-tool:not(:last-child){display:none!important}
    .sk-record-label{display:none}
    @media(min-width:930px){[data-sat-toolbar] .sk-review-controls [data-review=record]{width:auto;gap:5px;padding:0 8px}.sk-record-label{display:inline;font:600 12px/1 ${FONT}}}
    .sk-modes{display:flex;align-items:center;gap:1px}
    .sk-divider{flex:none;width:1px;height:16px;margin:0 4px;background:rgba(128,128,128,.36)}
    .sk-review-controls button{display:flex!important;align-items:center;justify-content:center;gap:4px;position:relative;white-space:nowrap}
    [data-sat-toolbar] .sk-review-controls button,
    [data-sat-toolbar] .sat-controls>.sat-tool>button{width:var(--sk-hit);height:var(--sk-hit);min-width:var(--sk-hit);min-height:var(--sk-hit);border-radius:8px!important}
    [data-sat-toolbar] .sat-controls button>svg{width:16px;height:16px}
    /* A stable row: changing mode never moves the next target. The selected
       icon has an inset outline, a fill and a name on hover or focus. */
    .sk-modes button .sk-label{display:none}
    .sk-modes button[aria-pressed=true],.sk-review-controls [data-review=page][aria-pressed=true]{box-shadow:inset 0 0 0 1.25px #FF5436}
    .sk-review-controls button[aria-expanded=true]{background:rgba(128,128,128,.21)!important}
    [data-sat-toolbar] .sk-review-controls button>svg{stroke-width:1.8}
    [data-sat-theme=light] [data-sat-toolbar] .sk-review-controls button:not(:disabled):not([aria-pressed=true]){color:rgba(29,26,47,.74)!important}
    .sk-review-controls [data-review=grip]{opacity:.62}
    .sk-review-controls [data-review=grip]:hover,.sk-review-controls [data-review=grip]:focus-visible{opacity:1}
    .sk-review-controls button[hidden]{display:none!important}
    .sk-review-controls button[aria-pressed=true]{background:#573227!important;color:#FFF4E0!important}
    [data-sat-theme=light] .sk-review-controls button[aria-pressed=true]{background:#FFDDD1!important;color:#1D1A2F!important}
    [data-sat-toolbar] .sat-shell.collapsed:focus-visible{outline:2px solid #FFC72C!important;outline-offset:2px}
    [data-sat-toolbar] .sk-review-controls [data-review=grip]{width:16px!important;min-width:16px;flex-shrink:0}
    [data-sat-toolbar] [data-review=grip] svg{width:14px}
    /* Activity shares Inbox's existing badge space, with priority for counts. */
    .sk-review-controls [data-review=inbox][data-progress]:not(:has(.sk-badge))::after{content:attr(data-progress);position:absolute;right:0;top:0;width:13px;height:13px;border-radius:50%;background:#FFF4E0;color:#1D1A2F;font:700 11px/13px ${FONT};text-align:center;pointer-events:none}
    .sk-review-controls [data-review=inbox][data-agent=working]:not(:has(.sk-badge))::after{background:transparent;box-sizing:border-box;border:2px solid #FF5436;border-right-color:transparent;animation:sk-turn 1s linear infinite}
    @media(pointer:fine){
      .sk-review-controls [data-review=inbox]:is([data-progress],:has(.sk-badge)) svg{transform:translate(-1px,1px)}
      .sk-review-controls [data-review=inbox][data-progress]:not(:has(.sk-badge))::after{right:-2px;top:-2px}
    }
    [data-sat-theme=light] .sk-review-controls [data-review=inbox][data-progress]:not(:has(.sk-badge)):not([data-agent=working])::after{background:#1D1A2F;color:#FFF4E0}
    @keyframes sk-turn{to{transform:rotate(360deg)}}
    .sk-review-controls .sk-mode-pick{display:none!important}
    @media(max-width:640px){[data-sat-toolbar] .sk-review-controls button[data-review=record],[data-sat-toolbar] .sk-review-controls button[data-review=pause]{display:none!important}}
    @media(min-width:680px){[data-sat-toolbar] [data-motion] .sk-modes [data-mode=comment] .sk-label{display:inline;font:600 12px/1 ${FONT}}[data-sat-toolbar] [data-motion] .sk-modes button[data-mode=comment]{width:auto;padding-inline:7px}}
    .sk-review-controls .sk-badge{position:absolute;top:-3px;right:-3px;min-width:16px;height:16px;padding:0 4px;box-sizing:border-box;border-radius:8px;background:#FF5436;color:#1D1A2F;font:700 12px/16px ${FONT};text-align:center;pointer-events:none}
    [data-sat-root] textarea:focus-visible,[data-sat-toolbar] button:focus-visible{outline:2px solid #FFC72C!important;outline-offset:1px}
    /* A component tooltip one of our layers covers stays hidden (N1, below). */
    [data-sat-toolbar] .sat-tip[data-sk-covered]{opacity:0!important;visibility:hidden!important;transition:none!important}
    /* Open, the shell is a container, not a control: clicking it to open left
       it focused, and the next key press drew a ring round the whole bar. The
       collapsed shell is the open button and keeps its ring. */
    [data-sat-toolbar] .sat-shell.expanded:focus-visible{outline:none}
    /* Touch: every control on the bar is a 44px target, ours and the
       component's own close. */
    @media(pointer:coarse){
      [data-sat-toolbar]{--sk-hit:44px;--sk-launch:44px;--sk-toolbar-height:52px}
      [data-sat-toolbar] .sk-review-controls [data-review=grip]{width:44px!important;min-width:44px}
      [data-sat-toolbar] .sat-controls button>svg{width:18px;height:18px}
      .sk-review-controls .sk-badge{top:0;right:0}
    }
    /* Phone: the current mode is one named button; the sheet explains all four. */
    @media(max-width:600px),(pointer:coarse) and (max-width:640px){
      .sk-modes,.sk-divider,.sk-review-controls [data-review=grip]{display:none!important}
      .sk-review-controls button{gap:4px}
      .sk-review-controls .sk-mode-pick{display:flex!important;width:auto!important;padding:0 6px!important;font:600 12px/1 ${FONT}}
      .sk-mode-pick svg{width:16px;height:16px}
      /* Its name is text, not an icon: 4.5:1 in light too. The component's
         rgba(0,0,0,.5) is 3.98:1 on the white bar (UX review 4, N6). */
      [data-sat-theme=light] .sk-review-controls .sk-mode-pick{color:rgba(0,0,0,.75)!important}
    }
    [data-sat-toolbar] .sk-mode-pick .sk-label + svg{width:12px;height:14px;opacity:.78}
    /* Narrowest phones: the mode keeps its name and gives up its two icons, so
       Use the page fits. Under 301px the name goes instead, and its icon is back. */
    @media(min-width:301px) and (max-width:350px){.sk-review-controls .sk-mode-pick>svg{display:none}}
    @media(max-width:306px){.sk-review-controls .sk-mode-pick .sk-label + svg{display:none}}
    @media(max-width:300px){.sk-review-controls .sk-mode-pick .sk-label{display:none}}
    @media(prefers-reduced-motion:reduce){
      [data-sat-toolbar] .sat-shell,[data-sat-toolbar] .sat-controls{transition:none!important;animation:none!important}
      .sk-review-controls [data-review=inbox]::after{animation:none!important}
    }
  `;
  style.dataset.satOurs='';document.head.append(style);
  // Order the history by when each note was last changed.
  // A note reopened in Check the fix (check.js) counts from when it was reopened.
  // A note reworded after it was sent counts from the rewording (revisedAt).
  const stamp = a => Math.max(Number(a.reopenedAt) || 0, Number(a.revisedAt) || 0, Number(a.timestamp) || Date.parse(a.createdAt || a.created_at || '') || 0);
  // A committed note being revised is one change, not two: its draft counts, its row doesn't.
  const unsent = () => { const d = draftEdits(), revising = new Set(d.map(x => x.annotationId).filter(Boolean)); return d.length + (tweak()?.count || 0) + allRows().filter(a => open_(a) && !isQuestion(a) && !revising.has(a.id) && !handoff.contains(a)).length; };
  const label = (b, iconKey, text, cls = '') => { const key = iconKey + '|' + text + '|' + cls; if (b.dataset.paint === key) return false; b.dataset.paint = key; b.innerHTML = svg(iconKey).replace('<svg', `<svg class="${cls}"`); if (text) { const s = document.createElement('span'); s.className = 'sk-label'; s.textContent = text; b.append(s); } return true; };
  // The phone's mode button is as wide as its longest name, whichever mode is
  // on: sized to the current one, the bar's left edge moved 20, 41, 56px as
  // Comment, Tweak and Talk swapped in (UX review 4, N16). Measured in the
  // label's own font, so it holds for any system font.
  let measure = null;
  function sizePick(pick) {
    const lab = pick.querySelector('.sk-label');
    if (!lab || !lab.getClientRects().length) return;
    measure ||= document.createElement('canvas').getContext('2d');
    if (!measure) return;
    measure.font = getComputedStyle(lab).font;
    const widest = Math.max(...MODES.filter(m => modeAvailable(m) && (m.key !== 'edit' || editMode)).map(m => measure.measureText(m.name).width));
    const w = widest.toFixed(2) + 'px';
    if (lab.style.minWidth !== w) { lab.style.minWidth = w; lab.style.textAlign = 'left'; }
  }
  function updateButtons() {
    if (!dock) return;
    const q = sel => dock.querySelector(sel) || dockEnd?.querySelector(sel);
    const cur = currentMode();
    for (const m of MODES) { const b = q(`[data-mode=${m.key}]`); if (!b) continue; b.hidden = !modeAvailable(m) || secondaryMode(m,cur); b.setAttribute('aria-pressed', String(cur === m.key && !(m.key === 'comment' && (native()?.usingPage || native()?.arranging)))); }
    const now = MODES.find(m => m.key === cur);
    const moving=!!(window.__SAT_GAME__ || window.__player || readConfig().media || document.querySelector('video,canvas,iframe,[data-review-motion],svg animate,#leftPage'));
    dock.toggleAttribute('data-motion',moving);
    const record=q('[data-review=record]');
    if(record)record.hidden=!moving;
    const freeze=q('[data-review=pause]');
    if(freeze){
      freeze.hidden=!!window.__SAT_GAME__ || !moving;
      const held=barTool('Pause animations')?.dataset.active==='true';
      freeze.dataset.tip=held?'Resume motion':'Freeze motion';
      freeze.setAttribute('aria-label',freeze.dataset.tip);
      freeze.setAttribute('aria-pressed',String(held));
    }
    const paging = !!native()?.usingPage, page = q('[data-review=page]');
    // The mode hint must never cover the next comment or its Add button.
    if (!paging && toast.firstChild === pageHint) toast.hidden = true;
    page.setAttribute('aria-pressed', String(paging));
    page.dataset.tip = paging ? 'Using the page. Press to comment again' : 'Use the page: click and type in it';
    const pick = q('[data-review=mode]'); if (label(pick, paging ? 'page' : cur, paging ? 'Page' : now.name)) pick.insertAdjacentHTML('beforeend', svg('updown'));
    pick.setAttribute('aria-label', `Mode: ${paging ? 'Use the page' : now.name}. Change mode`); pick.dataset.tip = 'Change mode';
    sizePick(pick);
    const badge = (b,n) => { let el = b.querySelector('.sk-badge'); if (n && !el) { el = document.createElement('span'); el.className = 'sk-badge'; b.append(el); } if (el) { if (n) el.textContent = n > 99 ? '99+' : String(n); else el.remove(); } };
    const inbox = q('[data-review=inbox]'); inbox.setAttribute('aria-pressed', String(inInbox()));
    const qs = questionsForMe(allRows()).length, crit = critiqueCount;
    const n = unsent();
    badge(inbox, n || qs + crit);
    if (n) inbox.dataset.unsent = String(n); else delete inbox.dataset.unsent;
    inbox.dataset.state = n ? 'ready' : handoff.ts ? 'sent' : 'empty';
    const read = !connection && !n && handoff.ts && handoff.pickedUp;
    const status = n ? n + ' unsent' : read ? 'Read by agent' : handoff.ts ? 'Sent' : '';
    const attention = qs ? qs + (qs === 1 ? ' question' : ' questions') + ' for you' : '';
    const decisions = crit ? crit + ' from the agent to decide' : '';
    const summary = work && activityHeader(activity(), connection);
    const progress = {working:'', paused:'Ⅱ', failed:'!', 'needs-input':'?', complete:'✓'}[summary?.state];
    if (summary) inbox.dataset.agent = summary.state;
    if (progress !== undefined) inbox.dataset.progress = progress;
    else delete inbox.dataset.progress;
    inbox.setAttribute('aria-label', ['Feedback inbox', status, attention, decisions, summary?.label].filter(Boolean).join(', '));
    inbox.dataset.tip = ['Inbox', n ? 'Send ' + n + (connection ? ' to ' + agentName() : '') : status, attention, decisions, summary?.label].filter(Boolean).join(' · ');
    const edit = q('[data-mode=edit]'); const d = draftEdits().length; badge(edit, d);
    if (d) edit.setAttribute('aria-description', d + (d === 1 ? ' unsaved edit' : ' unsaved edits')); else edit.removeAttribute('aria-description');
    const tw = q('[data-mode=tweak]'); if (tw && tweak()) { const k = tweak().count || 0; badge(tw, k); if (k) tw.setAttribute('aria-description', k + (k === 1 ? ' unsaved tweak' : ' unsaved tweaks')); else tw.removeAttribute('aria-description'); }
    const launcher = toolbarShell();
    if (launcher) {
      if (n) {
        launcher.dataset.unsent = String(n);
        launcher.setAttribute('aria-description', n + (n === 1 ? ' unsent note' : ' unsent notes'));
      } else {
        delete launcher.dataset.unsent;
        launcher.removeAttribute('aria-description');
      }
    }
    if (tipFor && !tipEl.hidden) paintTip(tipFor);
    requestAnimationFrame(sizeBar);
  }
  function paintAgent() {
    if (!work || !inInbox()) return;
    const { pose, label } = activityHeader(activity(), connection);
    if (avatar.dataset.pose !== pose) {
      avatar.dataset.pose = pose;
      avatar.innerHTML = BUB[pose];
    }
    agentLabel.textContent = label;
    agentLabel.title = label;
    if (connection && mode === 'inbox' && !focused && !saving) {
      const notes = new Map(allRows().map(a => [a.id, a]));
      for (const row of panel.querySelectorAll('article[data-annotation]')) {
        const a = notes.get(row.dataset.annotation), status = row.querySelector('.status');
        if (a && status) status.textContent = besides(statusWord(a));
      }
    }
  }
  document.addEventListener('show-and-tell:check', e => {
    if (e.detail?.retry && !e.detail.more)
      showToast(document.createTextNode(activity()?.paused ? 'Retry queued. Agent paused.' : 'Sent to ' + agentName() + ' for another attempt.'), 2200);
  });
  document.addEventListener('show-and-tell:agent-work', () => {
    updateButtons(); paintAgent();
    if (mode === 'activity') requestAnimationFrame(positionPanel);
    if (mode === 'inbox' && connection && !focused && !saving) render();
  });
  document.addEventListener('show-and-tell:voice-capture', () => { updateButtons(); requestAnimationFrame(positionPanel); });
  document.addEventListener('show-and-tell:slot', () => updateButtons());
  document.addEventListener('show-and-tell:tweak-change', () => updateButtons());
  document.addEventListener('show-and-tell:critique-count', e => {
    critiqueCount = e.detail?.count || 0;
    updateButtons(); if (mode === 'inbox' && !focused && !saving) render();
  });
  // Opening the bar changes no state of ours, so re-measure on a light timer.
  // A resize that lands mid-animation (the bar opening or collapsing) measures
  // a shell that is still changing width, and nothing re-placed it after: the
  // bar ended half past the right edge of a phone-width screen. Once its width
  // holds for a tick, put it back: in its corner when nobody dragged it, else
  // just on screen.
  let lastShell = 0;
  function settleBar() {
    const bar = document.querySelector('[data-sat-toolbar]'); if (!bar || window.__SAT_POINTER_DRAG__) return;
    const v = shell(), r = bar.getBoundingClientRect(); if (!v.width) return;
    const steady = Math.abs(v.width - lastShell) < 1; lastShell = v.width; if (!steady) return;
    let hand = false; try { hand = !!localStorage.getItem(HAND_PLACED); } catch {}
    const off = v.left - r.left;
    if (!hand && Math.abs(v.right - (innerWidth - 20)) > 1) move(innerWidth - 20 - off - v.width, r.top);
    else if (v.left < 11 || v.right > innerWidth - 11 || r.top < 11 || r.bottom > innerHeight - 11) move(r.left, r.top);
  }
  // The mode's icons come and go with the screen's width, and the bar with them.
  addEventListener('resize', () => requestAnimationFrame(sizeBar));
  setInterval(() => { if (document.visibilityState === 'visible') { sizeBar(); settleBar(); } }, 400);
  const observer = new MutationObserver(attachDock); observer.observe(document.body,{childList:true,subtree:true}); attachDock();
  // Focus in the list survives every re-render (F-Answer): it is kept by row
  // and control, not by node, and put back as the new row is drawn, whenever
  // that render comes (a save, the stream, a critique arriving minutes later).
  const keeper = focusKeeper(panel, {
    rows: 'article.row[data-annotation],article.row[data-draft],article.row[data-batch]',
    rowKey: r => r.dataset.annotation ? 'a:' + r.dataset.annotation : r.dataset.draft ? 'd:' + r.dataset.draft : 'b:' + r.dataset.batch,
    when: () => !!mode && !panel.hidden && !panel.hasAttribute('data-deferred'),
    fallback: () => ui.el('close'),
  });
  // Text editing rests as a one-line strip, so the page stays readable and
  // clickable while typing. Leaving any other panel in edit mode returns to it.
  // The panel shares one slot with the question and the
  // narrow More tray (ui.js). Losing the slot hides it without closing it.
  const reviewSlot = slotPanel('review', visible => { panel.toggleAttribute('data-deferred', !visible); if (visible && mode) requestAnimationFrame(positionPanel); else announce(); });
  let experiment;
  function open(next, { keepFocus = false } = {}) {
    hideTip();
    if (next === 'done') next = 'inbox'; // Older integrations opened Send directly.
    pendingQuestion = null;
    if (mode === 'inbox' && next !== mode) jump++;
    if (next && next !== 'edits') native()?.stopArrange(); // one thing over the page at a time; an unadded move is kept
    if (next !== 'variations' && experiment) { experiment.close();experiment=null; }
    if (next !== 'keys') stopWaiting();
    if (next && !toast.classList.contains('fail')) toast.hidden = true;
    const returnToInbox = !next && inInbox() && !keepFocus;
    if (!next && editMode?.active) next = 'edits';
    mode = next; expanded = mode !== 'edits'; focused = null; error=''; panel.hidden = !mode; updateButtons();
    reviewSlot.want(!!mode, { passive: mode === 'edits', bump: true });
    if (mode) {
      render();
      // Keep the receipt stationary if the reviewer scrolls immediately.
      // renderPanel also remeasures on the following frame.
      if (mode === 'inbox') positionPanel();
      if (mode === 'activity') work.check();
      else if (mode !== 'viewport' && mode !== 'keys') refresh();
      if (returnToInbox) dock?.querySelector('[data-review=inbox]')?.focus();
    }
    else if (!keepFocus) dock?.querySelector('[data-review=inbox]')?.focus();
    if (!mode) announce();
  }
  // Other panels (critique.js) make room for the bar and whichever panel is open.
  function announce() { document.dispatchEvent(new CustomEvent('show-and-tell:review-chrome',{detail:{panel:mode&&!panel.hidden&&!panel.hasAttribute('data-deferred')?panel.getBoundingClientRect():null}})); }
  const isChrome = e => e.composedPath().some(n => n.nodeType === 1 && n.matches('[data-sat-root],[data-sat-toolbar],[data-feedback-toolbar],.sk-edit-ui'));
  // Clicking back into the page gets the panel out of the way. Unsaved typing in
  // a row holds it open.
  document.addEventListener('pointerdown', e => {
    if (isChrome(e)) return;
    setMore(false); setSheet(false);
    if (!mode || focused || saving) return;
    if (mode !== 'edits') open(null,{keepFocus:true});
    else if (expanded) { expanded = false; render(); }
  }, true);
  function setSession(id) { if (!id || id === sessionId) return; if (experiment) open(null); sessionId = id; rows = []; if (mode && !focused && !saving) refresh(); else refresh(true); }
  // Site-wide first: a review round spans the link, and an agent's question
  // about /pricing has to reach a reviewer reading /. Falls back to this page
  // alone against a Worker that predates GET /sessions.
  /** Deleted before the server had it: no answer will ever list it, so it is dropped here. */
  const forgetAdded = list => { const ids = new Set(list.flatMap(idsOf)); for (const [key, a] of added) if (idsOf(a).some(id => ids.has(id))) added.delete(key); };
  const unsaved = a => { const list = native()?.notes.unsaved?.() || []; return idsOf(a).some(id => list.some(u => u.id === id)); };
  let again = false, refreshVersion = 0;
  async function refresh(quiet = false) {
    // Asked again while loading: run once more after, so a change is never dropped.
    if (loading || saving || !sessionId) { if (loading || saving) again = true; return; }
    // Quiet polls leave the inbox usable, so a newer refresh can overtake
    // one. Only the latest request may replace the rows or clear loading.
    const version = ++refreshVersion;
    again = false;
    loading = !quiet; if (!quiet) renderMessage();
    try {
      const all = await fetch(`${endpoint}/sessions?author=all`).catch(() => null);
      if (version !== refreshVersion) return;
      if (all?.ok) {
        const result = await all.json();
        if (version !== refreshVersion) return;
        sessions = (result.sessions || []).map(s => ({ ...s, annotations: (s.annotations || []).filter(mine) }));
        rows = sessions.find(s => s.id === sessionId)?.annotations || [];
        // The site-wide list is the complete set, so it can say which committed
        // edits were deleted out from under their overlays.
        // History is capped at 200 recent pages. Older servers also cap open notes.
        // A cleared or resolved note is still listed (DELETE tombstones it as
        // dismissed), so pass statuses, not just ids.
        if (sessions.length < 200 && editMode?.reconcile(new Map(sessions.flatMap(s => s.annotations.map(a => [a.id, a.status]))))) render();
      } else {
        const response = await fetch(`${endpoint}/sessions/${sessionId}?author=all`);
        if (!response.ok) throw new Error('offline');
        const result = await response.json();
        if (version !== refreshVersion) return;
        sessions = []; rows = (result.annotations || []).filter(mine);
      }
      await handoff.refresh();
      if (version !== refreshVersion) return;
      if (!quiet) error = '';
      const known = knownIds(listed());
      for (const [key, a] of added) if (idsOf(a).some(id => known.has(id)) || (Date.now() - a.seen > 15000 && !unsaved(a))) added.delete(key);
    } catch { if (!quiet) error = 'Can’t reach the review server. This is what was here last.'; }
    if (version !== refreshVersion) return;
    loading = false; updateButtons(); if (rows.length) resumeJump();
    if (again) { again = false; setTimeout(() => refresh(true), 0); }
    if (quiet && !mode) return;
    if (!focused && !saving) render(); else renderMessage();
  }
  // Poll only the small receipt while waiting, without rebuilding the
  // panel, moving focus or replacing a manually selected prompt.
  let checking = false;
  setInterval(async () => {
    if (connection || !localHandoff || !handoff.ts || handoff.pickedUp || saving || loading || checking ||
        document.visibilityState !== 'visible' || !barOpen()) return;
    if (!mode && Date.now() - handoff.ts > 120000) return; // normal refresh takes over
    checking = true;
    const ts = handoff.ts;
    try {
      await handoff.refresh();
      if (ts !== handoff.ts) { refresh(true); return; }
      if (handoff.pickedUp) {
        updateButtons();
        for (const el of panel.querySelectorAll('[data-pickup]')) el.textContent = 'Read by agent';
      }
    } finally { checking = false; }
  }, 3000);
  // Keep the question badge honest without the panel open: questions on other
  // pages arrive on no stream this tab is subscribed to.
  setInterval(() => { if (document.visibilityState === 'visible' && !mode) refresh(true); }, 30000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refresh(!mode); });
  refresh(true);
  function positionPanel() {
    if (more) placeMenu(menu);
    if (sheetOpen) placeMenu(sheet);
    if (!mode || panel.hasAttribute('data-deferred')) return;
    if(!document.querySelector('[data-sat-toolbar]'))return;
    // Panels reserve their space (ui.js): a side or bottom sheet, the one-line
    // edit strip a slot in the toolbar band. The page reflows; nothing covers it.
    // The strip is as wide as its words, and its right edge meets the bar's:
    // placed once to measure, then again at its own width.
    if(panel.classList.contains('strip')){panel.style.maxHeight='';placeToast(panel,Math.min(520,innerWidth-24));panel.style.width='max-content';panel.style.maxWidth=(innerWidth-24)+'px';placeToast(panel,Math.min(Math.ceil(panel.getBoundingClientRect().width),innerWidth-24));}
    else placeNearToolbar(panel,320);
    if (mode === 'inbox') {
      const body = ui.el('body'), filters = body.querySelector('.who-bar');
      // Keep a full note above the fold in landscape, including during Talk.
      const short = innerHeight <= 490;
      if (filters && filters !== (short ? body.lastElementChild : body.firstElementChild)) {
        // Moving an existing element on rotation can blur its focused button.
        const active = filters.querySelector(':focus');
        if (short) body.append(filters); else body.prepend(filters);
        active?.focus();
      }
      panel.classList.toggle('short', short && parseFloat(panel.style.maxHeight) < 205);
    }
    announce();
  }
  // The bar's width animates when controls appear: the strip meets its final right edge.
  document.addEventListener('transitionend',e=>{if(e.propertyName==='width'&&e.target?.matches?.('[data-sat-toolbar] .sat-shell'))positionPanel();},true);
  // A bar nobody dragged belongs to the bottom-right corner, at any width: a
  // clamp on the way down to phone width must not strand it bottom-left once
  // the screen widens again. A dragged bar keeps its place, clamped on screen.
  window.addEventListener('resize',()=>requestAnimationFrame(()=>{const r=document.querySelector('[data-sat-toolbar]')?.getBoundingClientRect();if(r){let hand=false;try{hand=!!localStorage.getItem(HAND_PLACED);}catch{}if(hand)move(r.left,r.top);else{const v=shell();move(innerWidth-20-(v.left-r.left)-v.width,innerHeight-20-r.height);}}positionPanel();clearHostWidgets();}));
  // The host page's own fixed widgets (Ghost's Portal button, chat bubbles,
  // cookie badges) often sit in the bar's corner and cover its controls. Until
  // the reviewer places the bar by hand, lift it just clear of them. Not saved.
  function placedByHand() { try { localStorage.setItem(HAND_PLACED, '1'); } catch {} }
  function clearHostWidgets() {
    let hand = false; try { hand = !!localStorage.getItem(HAND_PLACED); } catch {}
    // Any open panel (voice, agent status) is placed against the bar: moving the bar under it would bury the bar.
    if (hand || more || mode || slotFront() || window.__SAT_VOICE_RECORDING__) return;
    const bar = document.querySelector('[data-sat-toolbar]'); if (!bar) return;
    const r = bar.getBoundingClientRect(); if (!r.width || !r.height) return;
    // Sample the visible shell (collapsed: a 44px button), not the transparent 232px wrapper.
    const v = bar.querySelector('.sat-shell')?.getBoundingClientRect() || r;
    const kit = bar.closest('body > *');
    let top = Infinity;
    for (let x = v.left + 4; x < v.right; x += Math.min(16, Math.max(4, (v.width - 8) / 3))) for (const y of [v.top + 4, v.top + v.height / 2, v.bottom - 4]) {
      // The bar also has to move when it is the one covering a fixed control.
      const hit = document.elementsFromPoint(x, y).find(n => !kit?.contains(n) && !panel.contains(n) && !n.closest('[data-feedback-toolbar]'));
      if (!hit) continue;
      // Pinned by the page: fixed, or sticky (a scroll-pinned hero whose CTA
      // sits where the bar does stays under it for the whole pinned scroll).
      let el = hit; while (el && el !== document.body && el !== document.documentElement && !/^(fixed|sticky)$/.test(getComputedStyle(el).position)) el = el.parentElement;
      if (!el || el === document.body || el === document.documentElement || el.closest('dialog,[role=dialog],[role=alertdialog]')) continue;
      let w = el.getBoundingClientRect();
      // A widget, not an open modal or a full-height drawer. Inside a big pinned
      // container, what matters is the control itself (a button, a link).
      if (w.height > innerHeight / 2 || w.width > innerWidth * 0.6) {
        const control = hit.closest('a,button,input,select,textarea,[role="button"],[role="link"]');
        if (!control || !el.contains(control)) continue;
        w = control.getBoundingClientRect();
        if (w.height > innerHeight / 3) continue;
      }
      top = Math.min(top, w.top);
    }
    if (top === Infinity) return;
    // Move the wrapper so the visible shell ends 12px above the widget.
    const y = Math.round(r.top - (v.bottom - top + 12));
    if (y < 12) return;
    document.dispatchEvent(new CustomEvent('show-and-tell:toolbar-position', { detail: { x: Math.max(12, Math.min(r.left, innerWidth - r.width - 12)), y } }));
    requestAnimationFrame(positionPanel);
  }
  let press = null;
  document.addEventListener('pointerdown', e => { press = e.button === 0 && e.target.closest?.('[data-sat-toolbar]') ? { x: e.clientX, y: e.clientY } : null; }, true);
  document.addEventListener('pointermove', e => { if (press && e.buttons & 1 && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 6) { press = null; placedByHand(); } }, true);
  document.addEventListener('pointerup', () => { press = null; }, true);
  // Skipped while a panel was open: check again once the last one closes.
  document.addEventListener('show-and-tell:slot', e => { if (!e.detail?.panel) setTimeout(clearHostWidgets, 80); });
  // Host widgets often load late (Ghost Portal mounts after the page).
  for (const ms of [300, 1500, 4000, 8000]) setTimeout(clearHostWidgets, ms);
  // While the review server is unreachable, every panel says so first: the
  // toolbar falls back to this browser's storage and nothing reaches the agent.
  const offline = () => window.__SAT_HEALTH__?.ok === false;
  function renderMessage() { const down = !error && offline(); ui.el('message').textContent = error || (down ? 'Review server not reachable. Notes aren\u2019t being saved.' : loading ? 'Loading feedback…' : saving ? (sending ? 'Sending feedback…' : 'Saving…') : ''); ui.el('message').className = 'message'+(error||down?' error':''); ui.el('message').hidden = !error && !down && !loading && !saving; panel.setAttribute('aria-busy',String(loading||saving)); }
  document.addEventListener('show-and-tell:health', () => { if (mode) renderMessage(); });
  function button(label, action, cls='ghost') {const b=document.createElement('button');b.className=cls;b.textContent=label;b.onclick=action;return b;}
  function diff(parent, from, to) {
    const d=document.createElement('div');d.className='diff';
    for (const [cls,label,text] of [['before','Before',from],['after','After',to]]) {const line=document.createElement('div');line.className=cls;const small=document.createElement('small');small.textContent=label;const t=document.createElement('span');t.className='txt';t.textContent=text??'';line.append(small,t);d.append(line);}parent.append(d);
  }
  // A tweak (tweak.js): one property, before and after, with the token it moved onto.
  function tweakDiff(row,t){
    const what=document.createElement('p');what.className='hint tweak-what';what.textContent=`${t.selector||'element'} · ${t.property||''}`;row.append(what);
    diff(row,t.from,`${t.to??''}${t.token?` (${t.token})`:t.onScale?'':' (off scale)'}`);
  }
  function batchRow(list) {
    const row=document.createElement('article');row.className='row';row.dataset.batch=list[0].copy.batch;
    const waiting=list.filter(open_).length, done=list.filter(a=>a.status==='resolved').length;
    const status=document.createElement('span');status.className='status';
    status.textContent=waiting?(done?`${done} of ${list.length} done`:'Saved'):done===list.length?'Done':`${done} of ${list.length} done`;
    row.append(byline(meta_(`All text · ${list.length} edit${list.length===1?'':'s'}`,status,iconButton('revise','Edit in All text',allText)),list[0]));
    for(const a of list){
      const where=document.createElement('p');where.className='hint';
      const u=a.copy.unit||{};
      where.textContent=`${u.file||''}${u.line?`:${u.line}`:''}${open_(a)?'':` · ${a.status==='resolved'?'Done':'Set aside'}${a.resolution?`: ${a.resolution}`:''}`}`;
      row.append(where);diff(row,a.copy.from,a.copy.to);
      if(a.replies?.length){const t=document.createElement('div');t.className='thread';paintThread(t,a.replies,'reviewer');row.append(t);}
    }
    expandable(row,list[0].copy.batch);
    return row;
  }
  function draftEdits() { return (editMode?.pendingEdits()||[]).filter(e=>!e.annotationId || e.dirty); }
  function render() {
    // Stream, activity and resize events can all redraw the inbox. Keep an
    // editor or a selected fallback prompt intact until the reviewer finishes.
    if (focused || (mode === 'inbox' && ui.root.activeElement?.matches('.agent-prompt textarea'))) return;
    renderPanel();
    keeper.restore();
    focusQuestion();
  }
  function renderPanel() {
    if (!mode) return;
    requestAnimationFrame(positionPanel);
    const body = ui.el('body'); body.replaceChildren(); renderMessage();
    panel.dataset.mode = mode;
    const showingWork = mode === 'activity';
    panel.classList.toggle('with-work', !!work && inInbox());
    work?.show(showingWork);
    switchView.disabled = false;
    if (work && inInbox()) {
      switchView.innerHTML = showingWork ? svg('chevron') + 'Inbox' : 'Activity' + svg('chevron');
      switchView.setAttribute('aria-label', showingWork ? 'Back to inbox' : 'Activity');
      paintAgent();
    }
    body.hidden = showingWork;
    footer.replaceChildren();
    footer.hidden = false;
    const editing = mode === 'edits';
    panel.classList.toggle('strip', editing && !expanded);
    ui.el('title').textContent = mode === 'variations' ? 'Try variations' : mode === 'viewport' ? 'Viewport' : mode === 'keys' ? 'Keyboard' : editing ? 'Text edits' : showingWork ? 'Agent activity' : work ? 'Inbox' : 'Feedback inbox';
    ui.el('count').textContent = '';
    ui.el('count').removeAttribute('title');
    ui.el('close').hidden = editing; ui.el('commit-all').hidden = true; ui.el('all-copy').hidden = !editing || !canCopyView; ui.el('toggle').hidden = true;
    if (showingWork) return;
    if(mode === 'viewport') {
      const p=document.createElement('p');p.className='hint';p.textContent='Render the page at its real responsive width. Feedback stays with the viewport it was captured in.';body.append(p);
      const list=document.createElement('div');list.className='devices';body.append(list);
      for(const [name,size] of [['mobile','390 × 844'],['tablet','820 × 1180'],['desktop','1440 × 900']]) list.append(button(name[0].toUpperCase()+name.slice(1)+' · '+size,()=>{open(null);simulator.choose(name);}));
      return;
    }
    if (mode === 'variations') { experiment?.mount(body);return; }
    if (mode === 'keys') { paintKeys(body, { say: text => showToast(document.createTextNode(text), 3600), repaint: render }); return; }
    if(error) body.append(button('Retry',()=>refresh()));
    const drafts=draftEdits();
    const changedIds=new Set(drafts.map(d=>d.annotationId).filter(Boolean));
    // Several reviewers: Mine narrows to notes signed with this browser's name.
    // Questions for you are always yours, whatever the filter: one on someone
    // else's note is theirs to answer, and shows with its thread under Everyone.
    const shown=a=>who!=='mine'||ownsNote(a);
    const questions=mode==='edits'?[]:questionsForMe(allRows());
    const qIds=new Set(questions.map(a=>a.id));
    if (mode === 'inbox') {
      renderInbox(body,drafts,questions,shown,changedIds,qIds);
      whoBar(body);
      renderSendFooter(drafts, shown, changedIds);
      return;
    }
    const items=rows.filter(a=>!changedIds.has(a.id)&&!qIds.has(a.id)&&(a.kind==='edit'||a.kind==='copy')&&shown(a));
    const count=drafts.length+items.length;
    const saved=items.filter(open_).length, parts=[];
    // "2 edits", as the Tweak strip says "2 tweaks": a count of the thing, not of drafts.
    if(drafts.length)parts.push(drafts.length+(drafts.length===1?' edit':' edits'));
    if(saved)parts.push(saved+' saved');
    ui.el('title').textContent=parts.join(' · ')||(count?'Text edits':'Click any text to edit');
    ui.el('count').textContent='';
    const ready = drafts.filter(d => !d.unplaced).length;
    ui.el('commit-all').hidden = !ready;
    ui.el('commit-all').textContent = `Save ${ready}`;
    if(!count)expanded=false;
    panel.classList.toggle('strip',!expanded);
    const t=ui.el('toggle');t.hidden=!count;t.setAttribute('aria-expanded',String(expanded));t.setAttribute('aria-label',expanded?'Hide text edits':'Show text edits');t.title=t.getAttribute('aria-label');
    for(const d of drafts)body.append(draftRow(d));
    appendNotes(body,items,true);
  }
  // The inbox (chapter 6): grouped by where each note stands, not by person or
  // page. Needs you first (the agent asked), then what you haven't sent, what
  // the agent has, and what's done. A note on another page says which page.
  function renderInbox(body,drafts,questions,shown,changedIds,qIds){
    const all=allRows().filter(a=>!changedIds.has(a.id)&&!qIds.has(a.id)&&shown(a));
    const waiting=all.filter(a=>open_(a)&&!handoff.contains(a)&&!isQuestion(a));
    const withAgent=all.filter(a=>open_(a)&&(handoff.contains(a)||isQuestion(a)));
    const done=all.filter(a=>!open_(a)).sort((a,b)=>stamp(b)-stamp(a)).slice(0,20);
    const crit=critiqueCount&&window.__SAT_CRITIQUE__?critiqueCount:0;
    // Tweaks not saved yet (tweak.js) are in Send's count, so they're listed here too.
    const tweaks=tweak()?.drafts?.()||[];
    const openCount=questions.length+crit+drafts.length+tweaks.length+waiting.length+withAgent.length;
    ui.el('count').textContent=openCount?(work ? String(openCount) : `${openCount} open`):'';
    if (project && !work) {
      const identity = document.createElement('div'); identity.className='hint'; identity.textContent='Project · ' + project;
      identity.style.overflowWrap='anywhere'; body.append(identity);
    }
    if(!openCount&&!done.length&&!loading){
      const p=document.createElement('p');p.className='empty hint';
      const title=document.createElement('strong'), filtered=who==='mine'&&allRows().length;
      title.textContent=filtered?'No notes from you yet':'No feedback yet';
      const action = matchMedia('(pointer: coarse)').matches ? 'Tap' : 'Click';
      p.append(title, filtered?'Choose Everyone to see other reviewers’ notes.':action+' an element in Comment mode to leave your first note.');
      body.append(p);return;
    }
    // The agent's critique waits on a decision too; it opens in its own panel.
    if(questions.length||crit){section(body,'Needs you',questions.length+crit);
      if(crit){const row=document.createElement('div');row.className='row from-agent';const t=document.createElement('p');t.className='copy';t.textContent=`From the agent: ${crit} ${crit===1?'note':'notes'} to decide`;row.append(t,button('Decide',()=>{open(null,{keepFocus:true});window.__SAT_CRITIQUE__.open();},'primary'));body.append(row);}
      for(const a of questions)body.append(questionRow(a));}
    if(drafts.length||waiting.length||tweaks.length){section(body,'Not sent yet',drafts.length+waiting.length+tweaks.length);for(const d of drafts)body.append(draftRow(d));for(const t of tweaks)body.append(tweakDraftRow(t));appendNotes(body,waiting,false);}
    if(withAgent.length){section(body,localHandoff && handoff.ts ? 'Sent' : 'With the agent',withAgent.length);if(!done.length)checkEntry(body.lastChild);appendNotes(body,withAgent,false);}
    if(done.length){section(body,'Done',done.length);checkEntry(body.lastChild);appendNotes(body,done,false);}
  }
  function tweakDraftRow(t){
    const row=document.createElement('article');row.className='row';
    const go=button('Review',()=>{open(null,{keepFocus:true});setMode('tweak');tweak()?.review?.();},'ghost');
    // Kind first, then where it stands, as a draft text edit reads: "Tweak · draft".
    row.append(meta_('Tweak · draft',go));
    const what=document.createElement('p');what.className='hint tweak-what';what.textContent=`${t.selector||'element'} · ${t.property||''}`;row.append(what);
    diff(row,t.from??'',t.to??'');return row;
  }
  function draftRow(d){
    const row=document.createElement('article');row.className='row';row.dataset.draft=d.id;
    if (d.unplaced) {
      const reason = d.placement === 'ambiguous' ? 'More than one line matches.'
        : d.placement === 'stale' ? 'The original text changed.' : 'The original line is missing.';
      const choose = button('Choose text', async () => {
        if (!editMode.active) setMode('edit');
        if (!editMode.active) return;
        open(null, { keepFocus: true });
        showToast('Click the line to edit. Esc cancels.', 12000);
        const placed = await editMode.reselect(d.id);
        toast.hidden = true;
        if (!editMode.active) return;
        open('inbox');
        if (placed === false) showToast('Choose an editable line without another draft.');
      });
      row.append(meta_('Text edit · needs a location', iconButton('reject','Delete',()=>{editMode.discardDraft(d.id);render();})));
      diff(row,d.from,d.to);
      const help = document.createElement('p'); help.className = 'hint'; help.textContent = reason;
      row.append(help, choose);
      return row;
    }
    // "Text edit · draft": the same kind word the row keeps once it is saved
    // ("Text edit · desktop"), so a row doesn't change name when it goes out.
    row.append(meta_('Text edit · draft',
      iconButton('commit','Save',()=>act(async()=>{const result=await editMode.commit(d.id);if(!result.count)throw new Error('Could not save. Your draft is kept; retry when connected.');})),
      iconButton('revise','Edit',()=>editDraft(row,d)),
      iconButton('reject','Delete',()=>{editMode.discardDraft(d.id);render();}),
      locateButton(()=>locate({node:d.node}))));
    diff(row,d.from,d.to);enableDoubleClick(row,()=>editDraft(row,d));expandable(row,d.id);return row;
  }
  // One All text save is one row ("3 edits"), though each string is its own note.
  function appendNotes(body,list,editing){
    const batches=new Map(), entries=[];
    for(const a of list){
      const b=a.kind==='copy'&&a.copy?.batch;
      if(!b){entries.push(a);continue;}
      if(!batches.has(b)){batches.set(b,[]);entries.push({batch:b});}
      batches.get(b).push(a);
    }
    for(const a of [...entries].reverse())body.append(a.batch?batchRow(batches.get(a.batch)):a.here===false?elsewhereRow(a):noteRow(a,editing));
  }
  function noteRow(a,editing){
    const row=document.createElement('article');row.className='row';row.dataset.annotation=a.id;
    const status=document.createElement('span');status.className='status';status.textContent=besides(statusWord(a));
    // Someone else's note is theirs to reword or withdraw: editing it here
    // would put my words under their name.
    // One rule with Mine and Clear all (reviewer.js ownsNote): unsigned is
    // only mine if this browser sent it.
    const live=open_(a), own=ownsNote(a);
    row.append(byline(meta_(rowLabel(a,editing),
      status,
      // Not sent yet: Delete takes it back before the agent sees it. Sent: Withdraw tells the agent to leave it.
      ...(live&&own?[...(a.tweak?[]:[iconButton('revise','Edit',()=>editAnnotation(row,a))]),!handoff.contains(a)?iconButton('reject','Delete',()=>confirmRemove(row,a,false)):iconButton('reject','Withdraw',()=>confirmRemove(row,a,true))]:[]),
      locateButton(()=>locate(a))),a));
    if(a.edit)diff(row,a.edit.from,a.edit.to);else if(a.tweak)tweakDiff(row,a.tweak);else {const text=document.createElement('p');text.className='copy';text.textContent=a.note||a.comment||`${a.kind} change`;row.append(text);}
    const t = a.playhead?.time;
    const label = [a.three || a.surface ? a.element : '', Number.isFinite(t) ? Math.floor(t/60) + 'm ' + (t%60).toFixed(2) + 's' : ''].filter(Boolean).join(' · ');
    if (label) { const detail=document.createElement('div'); detail.className='hint'; detail.textContent=label; row.append(detail); }
    if(localHandoff || connection){
      const clip=sequenceView(a,endpoint);
      if(clip)row.append(clip);
      const info=a.reviewContext, saved=info?.returnPoint?.step || info?.view?.step;
      const where=Number.isInteger(saved?.slide)?'Slide '+(saved.slide+1):
        Number.isInteger(saved?.stop)?'Stop '+saved.stop:
        /^pg-\d+$/.test(saved?.page)?'Page '+Number(saved.page.slice(3)):
        a.game&&!a.game.restores?'Reference frame':a.point?.of==='canvas'&&!a.three&&!a.surface?'Canvas position':'';
      const map=mapPreview(a);
      if(where || map){
        const jumpTo=button(where || 'Saved view',()=>locate(a),'ghost');
        if(map)jumpTo.prepend(map);
        jumpTo.title='Jump to location';
        jumpTo.style.cssText='display:inline-flex;align-items:center;gap:7px;font-size:12px;padding:3px 7px;min-height:26px;margin-top:5px';
        row.append(jumpTo);
      }
    }
    if (lost?.id === a.id) {
      const help = document.createElement('div'); help.className='hint'; help.setAttribute('role','status');
      help.textContent = lost.issue;
      if (localHandoff && a.game) {
        const img = document.createElement('img'); img.alt='Saved game frame';
        img.style.cssText='display:block;width:100%;margin-top:8px;border-radius:6px';
        img.onerror=()=>img.remove(); img.src=endpoint+'/pictures/'+encodeURIComponent(a.id)+'/moment';
        help.append(img);
      }
      if (localHandoff && own && live && a.kind==='feedback' && !a.proof && !a.media && !a.game && !handoff.contains(a)) {
        const move = button('Reattach', () => {
          const id = sessionId;
          if (window.__SAT_NATIVE__?.reattach(a, async fields => {
            const moved=await request('annotations/' + encodeURIComponent(a.id),'PATCH',{
              offerUndo:true,reattach:fields, sessionId:id, expectedUpdatedAt:a.updatedAt, reviewer:reviewerName()
            });
            receipt(moved,'Note moved');
            lost=null;
            document.dispatchEvent(new CustomEvent('show-and-tell:annotations-refresh'));
          })) open(null);
        },'ghost');
        help.append(document.createTextNode(' '),move);
      }
      row.append(help);
    }
    const replay = (connection || localHandoff) && cleanReplay(a.reviewContext?.replay);
    if (replay && live && own && !handoff.contains(a)) {
      const steps = document.createElement('div'); steps.className = 'hint replay-steps';
      steps.textContent = replay.incomplete ? 'Path incomplete. Check on the page.' : 'Replay · ' + replay.steps.map(stepLabel).join(' → ');
      const remove = button('Remove steps', () => act(() => request('annotations/' + a.id, 'PATCH',
        { removeReplay: true, reviewer: reviewerName(), expectedUpdatedAt: a.updatedAt })), 'ghost');
      steps.append(remove); row.append(steps);
    }
    // What the agent did about it, in its own words — a resolved note that
    // just vanished left the reviewer guessing whether it was done or lost.
    if(a.resolution&&!open_(a)&&statusWord(a)!=='Withdrawn'){const r=document.createElement('p');r.className='hint';r.textContent=(a.status==='resolved'?'Done: ':'Set aside: ')+a.resolution;row.append(r);}
    if(a.replies?.length){const t=document.createElement('div');t.className='thread';paintThread(t,a.replies,'reviewer');row.append(t);}
    if(live&&own&&!a.tweak)enableDoubleClick(row,()=>editAnnotation(row,a));
    expandable(row,a.id);return row;
  }
  function elsewhereRow(a){
    const row=document.createElement('article');row.className='row';row.dataset.annotation=a.id;
    const go=locateButton(()=>goTo(a));
    const meta=meta_(pathOf(a.page),...(connection?[Object.assign(document.createElement('span'),{className:'status',textContent:statusWord(a)})]:[]),go);meta.querySelector('.label').classList.add('page');row.append(byline(meta,a));
    if(a.edit)diff(row,a.edit.from,a.edit.to);else if(a.tweak)tweakDiff(row,a.tweak);else{const text=document.createElement('p');text.className='copy';text.textContent=a.note||a.comment||`${a.kind} change`;row.append(text);}
    if(a.resolution&&!open_(a)&&statusWord(a)!=='Withdrawn'){const r=document.createElement('p');r.className='hint';r.textContent=(a.status==='resolved'?'Done: ':'Set aside: ')+a.resolution;row.append(r);}
    if(a.replies?.length){const t=document.createElement('div');t.className='thread';paintThread(t,a.replies,'reviewer');row.append(t);}
    expandable(row,a.id);return row;
  }
  // Check the fix (check.js): what the agent closed since your Send, one at a time.
  function checkEntry(h){const c=window.__SAT_CHECK__,n=c?.count()||0;if(!n)return;const b=button(`Check ${n}`,()=>{open(null,{keepFocus:true});c.start();});b.dataset.check='';b.style.cssText='margin-left:auto;padding:2px 8px;font-size:12px;color:var(--sk-text)';b.title='Check what the agent changed, one at a time';h.append(b);}
  function section(body,label,n){const h=document.createElement('h3');h.className='sec';h.textContent=label+' ';const c=document.createElement('span');c.className='n';c.textContent=String(n);h.append(c);body.append(h);}
  // A question the agent asked, answerable right here whichever page it is on.
  function questionRow(a){
    const row=document.createElement('article');row.className='row question';row.dataset.annotation=a.id;
    // A question is labelled by the word, not by a coloured bar down its side.
    // Scoped to what the note is on (h2 "Starter"), as its marker is. Only a
    // note on the whole page says "about this page"; another page names it.
    const on=String(a.element||'').trim(), whole=!on||on==='Page feedback';
    const where=a.here?(whole?'about this page':on):(whole?'about ':on+' on ')+pathOf(a.page);
    const meta=meta_(where,locateButton(()=>a.here?locate(a):goTo(a)));const l=meta.querySelector('.label');l.classList.add('page');l.title=where;const q=document.createElement('span');q.className='q';const plan=!!a.replies?.[a.replies.length-1]?.plan;q.textContent=plan?'Plan':'Question';l.prepend(q,document.createTextNode(' · '));row.append(meta);row.classList.add('open');
    if(a.edit)diff(row,a.edit.from,a.edit.to);else if(a.tweak)tweakDiff(row,a.tweak);else{const text=document.createElement('p');text.className='copy';text.textContent=a.note||a.comment||`${a.kind} change`;row.append(text);}
    const t=document.createElement('div');t.className='thread';paintThread(t,a.replies,'reviewer');row.append(t);
    const actions=document.createElement('div');actions.className='actions';
    // A plan ("Here's what I'll do: …") wants a go-ahead in one press, as its
    // notice does (replies.js); saying what to change instead is the second choice.
    const send=msg=>{
      // Keep the keyboard user where they were: the row they just answered.
      row.tabIndex=-1;row.focus({preventScroll:true});keeper.set({row:'a:'+a.id,control:''});
      const hold=holdFocus(()=>keeper.target()||ui.el('close'),{ms:5000,when:()=>mode==='inbox'&&!panel.hidden});
      return act(async()=>{const name=reviewerName();await request(`annotations/${a.id}/reply`,'POST',{message:msg,...(name?{name}:{}),...(connection?{connection,questionTs:a.replies.at(-1).ts}:{})});answerDrafts.delete(a.id);focused=null;}).then(()=>hold);
    };
    if(plan)actions.append(button('Go ahead',()=>{send(GO_AHEAD);},'primary'));
    actions.append(button(plan?'Change it':'Answer',()=>{startRowEdit(row,a.id);const keep=[...row.children].slice(0,3);row.replaceChildren(...keep);
      const field=document.createElement('textarea');field.id='sk-review-answer';const l=document.createElement('label');l.htmlFor=field.id;l.textContent=plan?'What to change':'Your answer';
      // A half-typed answer survives closing the panel (kept per question, this page only).
      field.value=answerDrafts.get(a.id)||'';field.oninput=()=>{if(field.value)answerDrafts.set(a.id,field.value);else answerDrafts.delete(a.id);};
      const act2=document.createElement('div');act2.className='actions';
      act2.append(button(plan?'Send changes':'Send answer',()=>{const msg=field.value.trim();if(!msg){error=plan?'Say what to change first.':'Write an answer first.';renderMessage();return;}
        // Sending disables the button and removes the field, and the list
        // re-renders on the save and again on the stream (up to 1.3s later),
        // each time with a new row. The keeper puts focus back on this row after
        // every render; the hold covers the gaps between them (F-Answer).
        send(msg).then(hold=>{if(error&&field.isConnected){hold.stop();field.focus();}});},'primary'),button('Cancel',()=>{focused=null;error='';render();}));
      field.onkeydown=e=>{if(e.key==='Enter'&&!e.shiftKey&&!e.altKey&&!e.isComposing&&e.keyCode!==229){e.preventDefault();act2.firstChild.click();}};
      row.append(l,field,act2);field.focus();},plan?'ghost':'primary'));
    row.append(actions);return row;
  }
  async function goTo(a) {
    const token = ++jump, from = location.href;
    const destination = jumpPage(a.page, location, project && readConfig().staticPreview === true, readConfig().localHandoff === false);
    if (!destination) { error = 'That page is on a different address.'; renderMessage(); return; }
    const { url, checkPreview } = destination;
    if (checkPreview) {
      // The old process may be gone, and the file may have moved. Confirm
      // the active preview still serves it before leaving the open Inbox.
      const page = await fetch(endpoint + '/preview-page?note=' + encodeURIComponent(a.id),
        { redirect:'error', signal:AbortSignal.timeout(4000) })
        .then(r => r.ok ? r.json() : null).catch(() => null);
      if (token !== jump || location.href !== from || mode !== 'inbox') return;
      if (page?.available !== true) {
        error = page?.available === false
          ? 'Couldn’t find that page in this preview. Your note is still in the Inbox.'
          : 'Couldn’t check the saved page. Reconnect to the preview and try again.';
        renderMessage();
        return;
      }
    }
    try { sessionStorage.setItem(jumpKey, JSON.stringify({ id:a.id, path:keyOf(url.href), at:Date.now() })); }
    catch { /* Still open the page if tab storage is unavailable. */ }
    location.assign(url.href);
  }
  takeKeys(document, e => {
    if (mode !== 'inbox' || focused || e.key !== 'Enter' || !(e.metaKey || e.ctrlKey) || e.repeat || e.isComposing || typing(e)) return;
    if (!e.composedPath().includes(panel) && e.target !== dock?.querySelector('[data-review=inbox]')) return;
    const submit = footer.querySelector('button[aria-keyshortcuts*="Control+Enter"]');
    if (!submit || submit.disabled || panel.hasAttribute('data-deferred')) return;
    e.preventDefault(); e.stopPropagation();
    submit.click();
  }, true);
  function renderSendFooter(drafts, shown, changedIds) {
    const sentAt = handoff.ts, sentBy = handoff.reviewer;
    const notes = allRows().filter(a => open_(a) && !changedIds.has(a.id) && !(connection && activeProof(a)));
    const tweaks = tweak()?.count || 0;
    const n = notes.length + drafts.length + tweaks;
    if (!n && !sentAt) return;

    const fresh = unsent();
    const queued = a => !handoff.contains(a) && !isQuestion(a);
    const included = connection && fresh ? notes.filter(queued) : notes;
    const paths = new Set(included.map(a => pathOf(a.page)));
    if (drafts.length || tweaks) paths.add(pageKey());

    const line = document.createElement('div');
    line.className = 'actions';
    const summary = document.createElement('p');
    summary.className = 'summary';
    const hint = text => {
      const el = document.createElement('p');
      el.className = 'hint';
      el.textContent = text;
      footer.append(el);
    };
    if (drafts.some(d => d.unplaced)) {
      hint('Choose text for each unplaced draft or delete it before sending.');
      return;
    }
    if (sentAt && !fresh) {
      const receipt = document.createElement('div'); receipt.className = 'delivery';
      const state = document.createElement('strong');
      state.dataset.pickup = ''; state.setAttribute('role','status');
      state.textContent = connection ? 'Sent to ' + agentName() : !localHandoff ? 'Last sent' : handoff.pickedUp ? 'Read by agent' : 'Awaiting pickup';
      const when = document.createElement('p'); when.className = 'hint sent'; when.innerHTML = svg('commit');
      when.append(document.createTextNode((localHandoff ? 'Sent ' : '') + (sentBy && !isMine(sentBy) ? 'by ' + reviewerLabel(sentBy) + ' · ' : '') + sentLabel(sentAt)));
      receipt.append(state, when);
      const copy = !connection && project && promptControl(project);
      if (copy) receipt.append(copy);
      footer.append(receipt);
      if (!n || (connection && notes.every(a => liveJob(a) || isQuestion(a)))) return;
    }

    // Mine is a view filter. Sending the project while other reviewers' work
    // is hidden would make the action and the list disagree.
    const hidden = included.filter(a => !shown(a)).length;
    if (hidden) {
      summary.textContent = hidden + (hidden === 1 ? ' open note is' : ' open notes are') + ' outside Mine.';
      line.append(summary, button('Review all', () => setFilter('all')));
      footer.append(line);
      return;
    }
    const say = sendSummary({fresh, n, pages:paths.size, drafts:drafts.length, tweaks, live:!!connection, project});
    for (const fact of say.facts) hint(fact);
    if (connection && activity()?.paused) hint('Queue paused. Open Activity to resume.');
    const heading = document.createElement('b');
    heading.textContent = say.heading;
    heading.title = say.heading;
    const prefs = connected() && activity()?.preferences;
    if (prefs) {
      const [label,help] = directionModes[prefs.mode];
      const editing = prefs.mode==='handle' || prefs.mode==='revise';
      say.detail = activity().localOnly ? 'Local edits only · Review each change' :
        (editing ? say.detail+' ' : 'Read only. ')+label+' · '+prefs.runs+' runs';
      summary.title = help+' Change in Activity.';
    }
    summary.append(heading, say.detail);
    line.append(summary);
    if (fresh && !connection && project && agentPrompt(project)) {
      const copy = button('Send & copy', () => submitRound(true), 'ghost copy-send');
      copy.setAttribute('aria-label', 'Send & copy prompt');
      copy.title = 'Send this round and copy a prompt for your coding agent';
      line.append(copy);
    }
    const send = button(say.label, () => submitRound(false,prefs), fresh ? 'primary' : 'ghost');
    if (connection && !prefs) {
      send.disabled=true;
      hint('Waiting for review settings. Check Activity if this persists.');
    }
    send.dataset.focus = fresh ? 'send' : 'resend';
    if (connection) send.setAttribute('aria-label', say.label + ' to ' + agentName());
    if (fresh) {
      send.insertAdjacentHTML('afterbegin', svg('done'));
      send.setAttribute('aria-keyshortcuts', 'Control+Enter Meta+Enter');
      send.title = 'Send feedback (' + (/Mac/.test(navigator.platform) ? '⌘' : 'Ctrl+') + 'Enter)';
    }
    line.append(send);
    footer.append(line);
  }
  async function submitRound(copy,preferences) {
    // A failed Send may already have saved the drafts. Re-read them on
    // each attempt so retry only writes work that is still outstanding.
    if (saving || focused || draftEdits().some(d => d.unplaced)) return;
    if (connection && (!connected() || !preferences ||
        JSON.stringify(preferences)!==JSON.stringify(activity()?.preferences))) return;
    sending = true;
    let sentNow = false, savedDrafts = false, gone = '';
    // Freeze the set at the click, including optimistic client IDs. A second
    // comment made during the request must remain unsent.
    const clicked = new Map(allRows().filter(open_).flatMap(a => idsOf(a).map(key => [key, revision(a)])));
    await act(async () => {
      const edits = draftEdits().length, tweaks = tweak()?.count || 0;
      const includeSaved = result => {
        // The save may succeed even if the handoff fails. Cache the confirmed
        // annotation now so an immediate retry can include it before polling.
        for (const a of result.saved || []) {
          savedDrafts = true;
          clicked.set(a.id, revision(a));
          const existing = rows.find(row => row.id === a.id);
          if (existing) Object.assign(existing, a);
          else added.set(String(a.clientId || a.id), { ...a, seen: Date.now() });
        }
      };
      if (edits) {
        const result = await editMode.commit();
        includeSaved(result);
        if (result.failed || result.count < edits) throw new Error('Some text edits could not be saved. Retry when connected.');
      }
      if (tweaks) {
        const result = await tweak().save();
        includeSaved(result);
        if (result.failed || result.count < tweaks) throw new Error('Some tweaks could not be saved. Retry when connected.');
      }
      // A note whose save failed is still only in this browser. Save it now, or
      // send nothing: a round that leaves it behind reads as complete.
      const notes = native()?.notes;
      if (notes?.waiting) {
        includeSaved({ saved: (await notes.retry()).filter(Boolean) });
        const left = () => (notes.unsaved?.() || []).filter(u => !u.refused);
        for (let i = 0; i < 24 && left().some(u => u.sending); i++) await new Promise(r => setTimeout(r, 200));
        if (left().some(u => u.here)) throw new Error('A note on this page is not saved yet. Nothing was sent; try again in a moment.');
      }
      // What can't go now must not hold the rest back: one the server refused
      // (too long), or one from a page this tab has no session for.
      const leftOut = new Set((notes?.unsaved?.() || []).filter(u => u.refused || !u.here).map(u => u.id));
      const reviewer=reviewerName();
      // Snapshot server IDs at Send, after committing drafts. Later notes must
      // not silently join a queued round while its agent is still busy.
      // A note still saving would be left out of the round and then read as
      // sent (its time predates Send). Wait for every optimistic note to reach
      // the server, briefly; if one never does, send nothing and say so.
      let submitted=null;
      for(let i=0;!submitted;i++){
        const snapshot=await fetch(`${endpoint}/sessions?author=all`, { signal: AbortSignal.timeout(10000) }).catch(()=>null);
        if(!snapshot?.ok)throw new Error('Feedback could not be loaded. Nothing was sent; retry when connected.');
        const all=((await snapshot.json()).sessions||[]).flatMap(s=>(s.annotations||[]).map(a=>({...a,page:s.url})));
        const known=knownIds(all), waiting=[...added.values()].filter(a=>
          idsOf(a).some(id=>clicked.has(id)) && !idsOf(a).some(id=>known.has(id)||leftOut.has(id)));
        if(!waiting.length)submitted=all.filter(mine).filter(open_).filter(a=>(!connection||!activeProof(a)) &&
          idsOf(a).some(id=>clicked.get(id)===revision(a)));
        else if(i>=24)throw new Error('A note is still saving. Nothing was sent; try again in a moment.');
        else await new Promise(r=>setTimeout(r,200));
      }
      if (!submitted.length && leftOut.size) throw new Error('This note is not saved yet, so nothing was sent. Open it on its page to try again.');
      if (!submitted.length) throw new Error('No open notes remain. Reopen the inbox to check the latest changes.');
      if(recorder)await recorder.flush(submitted);
      const receipt = await handoff.send({
        ...(preferences ? {preferences} : {}),
        page: pageKey(), open: submitted.length, pages: new Set(submitted.map(a=>pathOf(a.page))).size,
        questions: questionsForMe(submitted).length, ...roundSnapshot(submitted), ...(reviewer ? { reviewer } : {}),
      });
      // Settings › Clear after copy or send.
      try { gone = sentText(native()?.sent?.(delivered(submitted, receipt, !!connection))); } catch { /* it is delivered: never report that as a failed Send */ }
      if (leftOut.size) gone += leftOut.size === 1 ? ' One note is not saved yet and was left out.' : ` ${leftOut.size} notes are not saved yet and were left out.`;
      if (connection) {
        const n = receipt.accepted;
        showToast(document.createTextNode((n ? n + (n === 1 ? ' note' : ' notes') + (receipt.paused ? ' queued. Agent paused.' : ' sent to ' + agentName() + '.') : 'No new notes for ' + agentName() + '.') + gone), gone ? 3600 : 2400);
      } else if (gone && !copy) showToast(document.createTextNode('Sent.' + gone), 3600);
      sentNow=true;
      if (mode === 'inbox') focusFirst(dock?.querySelector('[data-review=inbox]'));
    });
    sending = false;
    if (!sentNow && savedDrafts) { updateButtons(); render(); }
    if (!sentNow || error || mode !== 'inbox') return;
    if (copy) {
      // Clipboard permission is independent of delivery. If the browser
      // refuses, leave the receipt open with the prompt selected.
      let control = footer.querySelector('.agent-prompt');
      if (!control) { control = promptControl(project); footer.append(control); }
      if (!await copyPrompt(agentPrompt(project), control)) { if (gone) showToast(document.createTextNode('Sent.' + gone), 3600); return; }
      showToast(document.createTextNode('Sent. Paste the copied prompt into your agent.' + gone), gone ? 4400 : 3200);
    }
    open(null, { keepFocus: true });
  }
  // Who wrote it, after what it is. Legacy unsigned notes show none.
  // The label's text gives way first, never the name: an ellipsis on the end
  // of "Comment · Any viewport · You" hid who wrote it (UX review 6, N10).
  function byline(meta,a){
    if(!a.reviewer)return meta;
    const by=document.createElement('span');by.className='by';by.textContent=isMine(a.reviewer)?'You':reviewerLabel(a.reviewer);by.title=by.textContent;
    const label=meta.querySelector('.label'),txt=document.createElement('span');txt.className='txt';txt.append(...label.childNodes);
    const what=txt.textContent;label.title=(what?what+' · ':'')+by.textContent;label.classList.add('with-by');
    if(what)label.append(txt,Object.assign(document.createElement('span'),{className:'sep',textContent:' · '}));
    label.append(by);return meta;
  }
  // Only show the filters when there is another reviewer to filter out.
  function setFilter(key) {
    if (focused || saving) return;
    who = key;
    try { localStorage.setItem(FILTER, key); } catch {}
    render();
  }
  function whoBar(body){
    const rows=allRows();
    if (!rows.length || (who !== 'mine' && rows.every(ownsNote))) return;
    const bar=document.createElement('div');bar.className='who-bar';
    const chips=document.createElement('span');chips.className='chips';chips.setAttribute('role','group');chips.setAttribute('aria-label','Show feedback from');
    for(const [key,label] of [['mine','Mine'],['all','Everyone']]){
      const c=button(label,()=>setFilter(key),'chip');c.setAttribute('aria-pressed',String(who===key));chips.append(c);
    }
    bar.append(chips);
    if (innerHeight <= 490) body.append(bar); else body.prepend(bar);
  }
  // One line per row: what it is on the left, what you can do on the right.
  function meta_(label,...tools){
    const m=document.createElement('div');m.className='meta';
    const l=document.createElement('span');l.className='label';l.textContent=label;
    const t=document.createElement('span');t.className='tools';t.append(...tools);
    m.append(l,t);return m;
  }
  function iconButton(icon,label,action,cls='ghost'){const b=button('',action,cls);b.innerHTML=svg(icon);b.title=label;b.setAttribute('aria-label',label);return b;}
  // Long text is clamped so a list stays scannable. A click shows all of it.
  function expandable(row,id){
    row.dataset.expandable='';row.classList.toggle('open',openRows.has(id));
    row.onclick=e=>{if(saving||focused||e.target.closest('button,textarea,input,label,a,select'))return;
      if(openRows.has(id))openRows.delete(id);else openRows.add(id);row.classList.toggle('open',openRows.has(id));requestAnimationFrame(positionPanel);};
  }
  function locateButton(action) {
    const b=button('',action,'ghost locate');b.innerHTML=svg('locate');b.title='Jump to location';b.setAttribute('aria-label','Jump to location');return b;
  }
  function enableDoubleClick(row,edit) {
    row.classList.add('editable');
    row.ondblclick=e=>{if(saving||focused||e.target.closest('button,textarea,input,label'))return;e.preventDefault();edit();};
  }
  function startRowEdit(row, id) {
    focused = id;
    switchView.disabled = true;
    // Other actions would rebuild the list and discard the editor. Cancel
    // and Save both rebuild these controls once the current action is done.
    for (const el of ui.el('body').children) if (el !== row) el.inert = true;
    footer.hidden = true;
  }
  function editDraft(row,d) { startRowEdit(row,d.id);editor(row,d.to, async text=>{editMode.revise(d.id,text);focused=null;render();},'Save draft'); }
  const wordDrafts=new Map(); // a rewording typed and not saved, by note: closing the panel keeps it
  function editor(row,value,save,label='Save changes') {
    const id=focused, done=()=>wordDrafts.delete(id);
    row.replaceChildren();const field=document.createElement('textarea');field.id='sk-review-edit-value';field.value=wordDrafts.get(id)??value;
    field.oninput=()=>{if(field.value===value)done();else wordDrafts.set(id,field.value);};
    const l=document.createElement('label');l.htmlFor=field.id;l.textContent='Revised text';row.append(l,field);
    const actions=document.createElement('div');actions.className='actions';actions.append(button(label,()=>act(async()=>{await save(field.value);done();}),'primary'),button('Cancel',()=>{done();focused=null;error='';render();}));row.append(actions);field.focus();
  }
  function editAnnotation(row,a) {startRowEdit(row,a.id);editor(row,a.edit?.to??a.note??a.comment,async value=>{
    if(unsaved(a)){await native().notes.edit(String(a.clientId||a.id),value);focused=null;return;} // the server has no such note yet
    const body=a.edit?{edit:{to:value},comment:`Change to: "${value}"`}:a.kind==='placement'||a.kind==='rearrange'?{note:value}:{comment:value};
    const saved=await request('annotations/'+a.id,'PATCH',{...body,reviewer:reviewerName()||undefined,...(a.kind==='feedback'?{offerUndo:true}:{})});
    receipt(saved,'Comment edited');
    if(a.edit)editMode?.revise(a.edit.id,value,true);focused=null;
  });}
  // Delete (not sent yet) clears the note as Clear all would, so it leaves the
  // inbox. Withdraw (sent) keeps it under Done, marked Withdrawn, so the agent
  // and the reviewer both see it was taken back. Neutral, not red: neither
  // loses anyone else's work.
  function confirmRemove(row,a,sent) {
    startRowEdit(row,a.id);const tools=row.querySelector('.tools');[...tools.querySelectorAll('button')].forEach(b=>{if(b.getAttribute('aria-label')!=='Jump to location')b.hidden=true;});const actions=document.createElement('div');actions.className='actions';row.append(actions);const hint=document.createElement('p');hint.className='hint';
    hint.textContent=sent?'Withdraw this note? The agent will leave it. It stays under Done.':'Delete this note? It was not sent, so the agent never sees it.';
    actions.append(hint,button('Keep note',()=>{focused=null;render();}),button(sent?'Withdraw note':'Delete note',()=>act(async()=>{
      if(unsaved(a)){const id=String(a.clientId||a.id);await native().notes.remove(id);forgetAdded([a]);}
      else if(sent)await request(`annotations/${a.id}/withdraw`,'POST',{reviewer:reviewerName()||undefined});
      else{
        const name=reviewerName();
        const result=await request('annotations/'+a.id+'?undo=offer'+(name?'&reviewer='+encodeURIComponent(name):''),'DELETE');
        receipt(result,'Note deleted');
      }
      editMode?.clearCommitted(a.id,'dismissed');focused=null;}),'ghost'));
  }
  // Its list is called Not sent yet: the word again on each row only takes room from the note's name.
  const besides = word => word === 'Not sent' ? '' : word;
  // Done, not Resolved; a note the reviewer took back says so.
  function statusWord(a){
    if(a.status==='resolved')return 'Done';
    if(a.status==='dismissed')return /^Withdrawn by /.test(a.resolution||'')?'Withdrawn':'Set aside';
    if (connection && activeProof(a)) return 'Check result';
    return liveLabel[liveJob(a)?.status] || (!handoff.contains(a)?'Not sent':'Sent');
  }
  // A failed save keeps the editor (and the typed text) open: act() only
  // re-renders on success. The message says why (413 too long, 409 conflict).
  async function request(path,method,body) {let r;try { r=await fetch(`${endpoint}/${path}`,{method,headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}); } catch { throw new Error(failMessage(0)); } if(!r.ok)throw new Error(failMessage(r.status));return r.json();}
  // The pressed button keeps focus while it works (UX review 6, N12): disabled,
  // it dropped focus to the page. It is marked busy instead; act() ignores a
  // second press while saving.
  async function act(work) {if(saving)return;saving=true;error='';renderMessage();const held=ui.root.activeElement;panel.querySelectorAll('button').forEach(b=>{if(b===held)b.setAttribute('aria-disabled','true');else b.disabled=true;});try{await work();document.dispatchEvent(new CustomEvent('show-and-tell:annotations-refresh'));}catch(e){error=e.message;}finally{saving=false;panel.querySelectorAll('button').forEach(b=>{b.disabled=false;b.removeAttribute('aria-disabled');});switchView.disabled=!!focused;if(!error)await refresh();renderMessage();}}
  async function locate(a) {
    const token=++jump, path=pageKey(), active=()=>token===jump && pageKey()===path;
    lost=null;
    if(!belongsToViewport(a)) { simulator.choose(a.viewport?.name || (a.viewport.width<768?'mobile':a.viewport.width<1200?'tablet':'desktop'),a);return; }
    let found;
    try { found = await returnToNote(a,active,localHandoff || !!connection); }
    catch { found={issue:'This view could not be restored. Your feedback is still in the inbox.'}; }
    if (!active()) return;
    if (found.el) {
      open(null);
      window.__SAT_NATIVE__?.highlight(a,found.el);
      if (found.hint) showToast(document.createTextNode(found.hint));
      else if(found.confirmed)showToast(document.createTextNode('Target confirmed · '+(a.three || a.surface ? a.element : 'Saved view')),1800);
    } else if (found.issue) {
      lost={id:a.id,issue:found.issue};
      if (!mode) open('inbox'); else render();
      showToast(document.createTextNode(found.issue));
    }
  }
  document.addEventListener('show-and-tell:edit-change',()=>{updateButtons();if(!editMode?.active&&mode==='edits')open(null,{keepFocus:true});else if(editMode?.active&&!mode)open('edits');else if(mode==='edits'&&!focused&&!saving)render();});
  document.addEventListener('show-and-tell:annotations-refresh',()=>{if(mode)refresh();});
  document.addEventListener('show-and-tell:reviewer-change',()=>{updateButtons();if(mode&&!focused&&!saving)render();});
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||e.isComposing||isTheirs(e))return;
    if(more||sheetOpen){setMore(false);setSheet(false);e.stopPropagation();return;}
    // Typing in one of our fields: the first Escape only leaves the field (its
    // text is kept); the next one closes the panel.
    if(mode&&mode!=='edits'&&ui.root.activeElement?.matches?.('textarea,input')){ui.root.activeElement.blur();ui.el('close')?.focus();e.stopPropagation();return;}
    if(mode==='edits'){
      // A first Escape while typing only leaves the text. Left to the toolbar,
      // it would exit feedback mode.
      if(expanded){focused=null;expanded=false;render();e.stopPropagation();}
      // Leaving the text puts focus on the mode button, not the page (UX review 5, #12).
      else if(document.activeElement?.matches?.('[data-sk-edit]')){const t=document.activeElement;if(!focusMode())t.blur();e.stopPropagation();}
      else if(editMode?.active && !e.defaultPrevented){editMode.toggle(false);e.stopPropagation();}
      return;
    }
    if(mode){open(null);e.stopPropagation();}
  },true);
  document.addEventListener('show-and-tell:route',()=>{if(mode&&!focused&&!saving)render();});
  return {receipt,offerUndo,say:text=>showToast(document.createTextNode(text),3600),open,refresh,locate,setSession,toggleActivity,showQuestion,added:noteAdded,forget:list=>{forgetAdded(list);updateButtons();},ingest:payload=>{
    // A reviewer note the list doesn't have yet counts at once; the fetch below confirms it.
    // Not while one of ours is still unconfirmed: the stream frame carries the
    // server id but no clientId, so it can't be matched to the optimistic copy
    // and would count the same note twice. The fetch below matches it exactly.
    if(payload?.id&&payload.author!=='agent'&&payload.createdAt&&!added.size&&!idsOf(payload).some(id=>knownIds(listed()).has(id)))noteAdded(payload);
    if(mode&&!focused&&!saving)refresh();else refresh(true);},focusViewport:()=>{setMore(false);open('viewport');}};
}
