/**
 * What happens to notes that have been copied or sent: which are put out of
 * sight here ("Clear after copy or send"), and the choices behind it.
 *
 * Clearing is this browser's view and nothing else. The note stays open on the
 * server, in the inbox and in the agent's round; only its id and which version
 * went out are kept here. A note that has changed since (reworded, reopened) or
 * has a question waiting is work again, so it shows again.
 */
import { revision } from '../../server/round.js';

export const DETAILS = [
  { key: 'concise', name: 'Concise', what: 'The comment and what it is on.' },
  { key: 'standard', name: 'Standard', what: 'Adds the selector, viewport and author.' },
  { key: 'developer', name: 'Developer', what: 'Adds position, layout, computed styles, device settings and note IDs.' },
];
export const OPENS = [{ key: 'comment', name: 'Comment' }, { key: 'page', name: 'Use the page' }];

// `sk-` keys belong to one project and stay in this browser (server/app.js).
const KEYS = { detail: 'sk-copy-detail', clearAfter: 'sk-clear-after', opens: 'sk-bar-opens' };
const one = (list, key, fallback) => (list.some((o) => o.key === key) ? key : fallback);
/** The saved choices, as flow.js holds them. Anything unknown is the default. */
export function savedOutput(storage) {
  const get = (k) => { try { return storage?.getItem(KEYS[k]); } catch { return null; } };
  return { detail: one(DETAILS, get('detail'), 'standard'), clearAfter: get('clearAfter') === 'on', opens: one(OPENS, get('opens'), 'comment') };
}
export function saveOutput(storage, s, was) {
  for (const k of Object.keys(KEYS)) if (s[k] !== was[k]) try { storage?.setItem(KEYS[k], typeof s[k] === 'boolean' ? (s[k] ? 'on' : 'off') : s[k]); } catch { /* private mode: this tab only */ }
}

const STORE = 'sk-cleared-notes', KEEP = 1000;
/** Which version of a note went out. The words too: the event stream brings those before it brings the time they changed. */
export function versionOf(n) {
  let hash = 2166136261;
  for (const c of String(n.comment ?? '')) hash = Math.imul(hash ^ c.codePointAt(0), 16777619) >>> 0;
  return `${revision(n)}.${hash.toString(36)}`;
}
const asked = (n) => n.replies?.at?.(-1)?.from === 'agent';

export function createCleared({ storage = null, owns = () => true } = {}) {
  let gone = read() || new Map(), stuck = false; // `stuck`: storage would not take the last write, so this tab's copy is the true one
  function read() {
    try { const v = JSON.parse(storage?.getItem(STORE) || '[]'); return new Map(Array.isArray(v) ? v.filter((e) => Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string') : []); } catch { return null; }
  }
  const reload = () => { if (!stuck && storage) gone = read() || gone; };
  function write() {
    gone = new Map([...gone].slice(-KEEP));
    try { if (gone.size) storage?.setItem(STORE, JSON.stringify([...gone])); else storage?.removeItem(STORE); stuck = false; } catch { stuck = true; }
  }
  /** Out of sight here? Only ever this reviewer's own, so another name in this browser sees them again. */
  const has = (n) => gone.get(String(n.id)) === versionOf(n) && !asked(n) && owns(n);
  return {
    has, reload,
    /** Exactly these notes went out, in these versions. One the server does not have yet stays. Returns how many are now out of sight. */
    add(notes) {
      const ready = notes.filter((n) => n?.id && !n.unsent && owns(n));
      if (!ready.length) return 0;
      reload(); // another tab may have cleared some of its own
      for (const n of ready) { gone.delete(String(n.id)); gone.set(String(n.id), versionOf(n)); }
      write();
      return ready.filter(has).length;
    },
    /** Bring these back. */
    restore(notes) { reload(); for (const n of notes) gone.delete(String(n.id)); write(); },
  };
}

/**
 * Which of the submitted notes a confirmed Send took. A round takes them all. A
 * live agent may take only some: those its marker names, or, when it sends no
 * marker, all but the ones waiting on the reviewer; none when it accepted none.
 */
export function delivered(submitted, receipt, live) {
  if (!live) return submitted;
  if (!receipt?.accepted) return [];
  const took = receipt.marker?.noteIds;
  return submitted.filter((n) => (Array.isArray(took) ? took.includes(n.id) : !asked(n)));
}

const count = (n) => (n === 1 ? '1 note' : `${n} notes`);
export function copiedText(total, cleared) {
  const said = `${count(total)} copied as Markdown.`;
  return cleared ? `${said} ${cleared === total ? 'Cleared from the page' : `${cleared} of yours cleared from the page`}, still in the inbox. Settings can show ${cleared === 1 ? 'it' : 'them'} again.` : said;
}
export const sentText = (cleared) => (cleared ? ` ${count(cleared)} cleared from the page, still in the inbox.` : '');
export const restoreLabel = (n) => `Show ${n === 1 ? '1 cleared note' : `${n} cleared notes`} again`;
