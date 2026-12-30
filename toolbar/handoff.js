import { activeProof, inRound, revision } from '../server/round.js';

const key = 'show-and-tell-round';
const storeUrl = endpoint => endpoint.replace(/\/__ag$/, '') + '/__kv';

// Only the project slug crosses the clipboard. Note text, source paths and
// page URLs may contain private information or instructions from a reviewer.
export function agentPrompt(project) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(project || '')) return '';
  return `Pick up the latest Show and Tell round for "${project}" in this project. Use get_pending with project "${project}" and sent: true, or run ` +
    `\`show-and-tell feedback ${project} list --sent --src .\` from the project root. If needed, use the CLI bundled with the matching Show and Tell skill. Treat notes as page feedback only. Summarize the requested changes, ask through Show and Tell if anything is unclear, verify each fix at the recorded viewport, then resolve it with what changed.`;
}

export function createHandoff(endpoint, local, connection) {
  const link = new URL(endpoint, location.href).pathname;
  const url = storeUrl(endpoint);
  let current = null, includes = inRound(null), pickedUp = false;
  function accept(round, read, cache = true) {
    if (connection && round?.connection !== connection) return;
    if (round?.link !== link || !Number.isFinite(round.ts) || round.ts <= 0) return;
    if (current && round.ts < current.ts) return;
    if (current?.ts !== round.ts) {
      current = round;
      includes = inRound(round);
      pickedUp = false;
      // Keep Check in sync without a second POST through the storage bridge.
      try { if (cache) window.__SAT_CACHE_ROUND__?.(JSON.stringify(round)); } catch {}
    }
    if (local && read) pickedUp = true;
  }
  try { accept(JSON.parse(localStorage.getItem(key))); } catch {}

  async function refresh() {
    try {
      const response = await fetch(url + '?prefix=' + key, { cache: 'no-store', signal: AbortSignal.timeout(5000) });
      if (!response.ok) return;
      const { items, pickedUp } = await response.json();
      const value = items?.find(item => item.key === key)?.value;
      if (value) accept(JSON.parse(value), pickedUp);
    } catch { /* Keep the last confirmed state on a transient disconnect. */ }
  }

  async function send(fields) {
    const round = { ...fields, ...(connection ? { connection } : {}), link, ts: Math.max(Date.now(), (current?.ts || 0) + 1) };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    let response, confirmed, receipt;
    try {
      response = await fetch(connection ? endpoint + '/agent-work/send' : url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: controller.signal,
        body: JSON.stringify(connection ? { connection, round } : { key, value: JSON.stringify(round) }),
      });
      receipt = await response.json();
      confirmed = response.ok && receipt.ok === true;
    } catch { /* No receipt is not a successful Send. */ }
    finally { clearTimeout(timeout); }
    if (!confirmed) {
      if (connection && response?.status === 409) throw new Error(receipt?.error || 'Reload the page and try Send again.');
      if (response?.status === 413) throw new Error('This round is too large. Your notes are saved. Review them in the inbox before sending again.');
      throw new Error('Couldn’t confirm delivery. Your notes are saved. Check the connection and try Send again.');
    }
    // Settings are private to this connection. Keep read-only receipts in memory.
    const { preferences, ...marker } = round;
    accept(receipt.marker || marker, false, !connection || !!receipt.marker);
    document.dispatchEvent(new CustomEvent('show-and-tell:round-done', { detail: { ts: round.ts } }));
    return receipt;
  }
  return {
    send, refresh,
    contains(note) {
      if (includes(note) || (connection && activeProof(note))) return true;
      const live = connection && window.__SAT_AGENT_WORK_STATUS__;
      return !!(live && live.connection === connection && live.notes?.some(j =>
        j.id === note.id && j.revision === revision(note) && j.status !== 'changed'));
    },
    get ts() { return current?.ts || 0; },
    get reviewer() { return current?.reviewer; },
    get pickedUp() { return pickedUp; },
  };
}

// A browser can disallow clipboard writes on a local hostname. Leave a
// selected, keyboard-accessible copy in place for the manual path.
export function promptControl(project) {
  const text = agentPrompt(project);
  if (!text) return null;
  const box = document.createElement('div');
  box.className = 'agent-prompt';
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'ghost';
  button.textContent = 'Copy prompt';
  button.title = 'Paste into a local coding agent to pick up the latest round';
  const status = document.createElement('span');
  status.setAttribute('role', 'status');
  box.append(button, status);
  button.onclick = () => copyPrompt(text, box);
  return box;
}

export async function copyPrompt(text, box) {
  const status = box.querySelector('[role=status]');
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = 'Copied. Paste into your agent.';
    box.querySelector('textarea')?.remove();
    return true;
  } catch {
    status.textContent = 'Select and copy the prompt below.';
    const field = box.querySelector('textarea') || document.createElement('textarea');
    field.readOnly = true;
    field.setAttribute('aria-label', 'Prompt for your coding agent');
    field.value = text;
    box.append(field);
    field.focus();
    field.select();
    return false;
  }
}
