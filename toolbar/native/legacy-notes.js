/**
 * Comments an earlier toolbar kept in this browser and never got to the server.
 *
 * They sit in `feedback-annotations-<page key>`, one JSON array per page. This
 * only reads that array and takes single entries out of it; notes.js decides
 * when, and only after the entry is safely in its own queue. Anything not
 * understood, not this reviewer's or not waiting to be sent stays as it is.
 * Another project's keys are parked by the loader (server/app.js) before this runs.
 */
import { keyOf } from '../page-key.js';

const KINDS = new Set(['feedback', 'voice']);
const LOCAL = new Set(['status', 'unsent', 'refused']); // this browser's own state, not the note's
export const legacyKey = (page) => `feedback-annotations-${page}`;

const missing = (v) => v === undefined || v === null;
const text = (v) => missing(v) || typeof v === 'string';
const number = (v) => missing(v) || Number.isFinite(v);
const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const box = (v) => missing(v) || (plain(v) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(v[k])));

function load(storage, page) {
  try { const v = JSON.parse(storage?.getItem(legacyKey(page)) || '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

function onPage(url, page) {
  if (missing(url) || url === '') return true; // the key already says which page
  if (typeof url !== 'string' || keyOf(url) !== page) return false;
  if (typeof location === 'undefined') return true;
  try { return new URL(url, location.href).origin === location.origin; } catch { return false; }
}

/** The note to send for one stored record, or null to leave the record alone. */
function noteFrom(rec, page, reviewer, owns) {
  if (!plain(rec)) return null;
  const id = typeof rec.id === 'number' && Number.isFinite(rec.id) ? String(rec.id) : rec.id;
  if (typeof id !== 'string' || !id.trim() || id.length > 128 || id.startsWith('ann_') || rec._syncedTo) return null;
  if (typeof rec.comment !== 'string' || !rec.comment.trim()) return null;
  if (!missing(rec.status) && rec.status !== 'pending') return null;
  if (!missing(rec.author) && rec.author !== 'reviewer') return null;
  if (!missing(rec.kind) && !KINDS.has(rec.kind)) return null;
  if (![rec.reviewer, rec.element, rec.elementPath].every(text) || ![rec.x, rec.y, rec.timestamp].every(number)) return null;
  if (!box(rec.boundingBox) || (!missing(rec.reviewContext) && !plain(rec.reviewContext)) || !onPage(rec.url, page)) return null;
  const note = Object.fromEntries(Object.entries(rec).filter(([k]) => !k.startsWith('_') && !LOCAL.has(k)));
  const by = rec.reviewer?.trim() ? rec.reviewer : reviewer() || undefined;
  if (rec.reviewer?.trim() && !owns({ ...note, reviewer: by })) return null;
  const url = rec.url || (typeof location === 'undefined' ? undefined : location.href);
  return { ...note, id, kind: rec.kind || 'feedback', reviewer: by, ...(url ? { url } : {}) };
}

/** `_syncedTo` was sometimes set although the post had failed. Without it when it names this very session, else null. */
const unmarked = (rec, session) => (plain(rec) && rec._syncedTo === session ? { ...rec, _syncedTo: undefined } : null);

/**
 * What can be sent from this page's array: `raw` finds the same record again, `note` is what to send.
 * With `list` ({ session, ids }: every id in the session as the server has it now) it is instead
 * the records marked as sent to that session that are not in it.
 */
export function readLegacy(storage, page, { reviewer, owns, list = null }) {
  const found = new Map(), unclear = new Set();
  for (const rec of load(storage, page)) {
    if (typeof rec?.id !== 'string' && !Number.isFinite(rec?.id)) continue;
    let raw;
    try { raw = JSON.stringify(rec); } catch { return []; } // leave an excessively nested array untouched
    const id = String(rec.id);
    if (found.has(id) && found.get(id).raw !== raw) unclear.add(id); // one id, two texts: the server would keep only one
    else found.set(id, { raw, rec });
  }
  return [...found].filter(([id]) => !unclear.has(id))
    .map(([, { raw, rec }]) => ({ raw, note: noteFrom(list ? unmarked(rec, list.session) : rec, page, reviewer, owns) }))
    .filter((r) => r.note && !list?.ids.has(r.note.id));
}

/** Take exactly these records out, from the array as it is now: another tab may have changed it. */
export function dropLegacy(storage, page, raws) {
  const now = load(storage, page);
  let rest;
  try { rest = now.filter((rec) => !raws.has(JSON.stringify(rec))); } catch { return; }
  if (rest.length === now.length) return;
  try { if (rest.length) storage.setItem(legacyKey(page), JSON.stringify(rest)); else storage.removeItem(legacyKey(page)); } catch { /* still there: sent once all the same, by its id */ }
}
