/**
 * The page's notes, and keeping them in step with the review server.
 *
 * A note is on the page the moment it is added and on the server a moment
 * later. Until the server has it, it is `unsent`, kept in this browser (a
 * reload or a stopped server loses nothing) and posted again when the server
 * is back. Its own id goes with it as the server's `clientId`, so posting the
 * same note twice is one note.
 *
 * Nothing here says "saved" on its own: `edit` and `remove` reject when the
 * server refuses, and put back what was there.
 *
 * Comments an earlier toolbar left unsent for this page join the same queue
 * (legacy-notes.js), on load and on a route change. Those it marked as sent
 * join only when the server's own list shows it never got them.
 */
import { dropLegacy, readLegacy } from './legacy-notes.js';

const STORE = 'sk-native-unsent';
// Ids that left the queue, by being sent or taken back. Without it another tab can't
// tell that from a page that cleared its storage, and would post the note again.
const LEFT = 'sk-native-unsent-left', LEFT_MAX = 100;
// Limit imports only. A new note must never evict a draft already stored.
const IMPORT_LIMIT = 200;
const CLOSED = new Set(['resolved', 'dismissed']);
export const isOpen = (n) => !CLOSED.has(n.status);
/** Worth sending again by itself: the server was away or busy. A refusal (too long) needs the reviewer. */
export const willRetry = (status) => !status || status === 404 || status === 408 || status === 429 || status >= 500;

/** The words end in ": 413", which ui.js statusOf reads to say why. */
export function failed(what, status) { return Object.assign(new Error(`Failed to ${what}: ${status}`), { status }); }

export function createNotes({ endpoint, page, reviewer = () => '', owns = () => true, sync = (send) => send(), storage = null, request = (...a) => fetch(...a), changed = () => {} }) {
  const notes = new Map();    // the note's own id → note, for the page on screen
  const sessions = new Map(); // page key → session id
  const sending = new Set(), removing = new Set(), loose = new Set(); // loose: waiting, and not in the store
  let here = page(), clock = 0, latest = 0, soon = 0;
  let unsent = read();
  const known = new Set(unsent.map((u) => u.note.id)); // every id this tab has queued
  const moved = new Map(); // id → the legacy record it came from

  function read() {
    try { const v = JSON.parse(storage?.getItem(STORE) || '[]'); return Array.isArray(v) ? v.filter((u) => u?.note?.id && typeof u.page === 'string') : []; } catch { return []; }
  }
  const gone = () => { try { const v = JSON.parse(storage?.getItem(LEFT) || '[]'); return new Set(Array.isArray(v) ? v.map(String) : []); } catch { return new Set(); } };
  const takenBack = (id) => '!' + id;
  /** Out of the queue for good, in every tab: the server has it, or the reviewer took it `back`. */
  function leave(entry, back = entry.dropped) {
    unsent = unsent.filter((u) => u !== entry);
    try { storage?.setItem(LEFT, JSON.stringify([...gone().add(back ? takenBack(entry.note.id) : String(entry.note.id))].slice(-LEFT_MAX))); } catch { /* this tab only */ }
    write();
  }
  /** What another tab did to the notes waiting here: sent them, took them back or reworded them. True when it did. */
  function catchUp() {
    if (!unsent.length) return false;
    const left = gone(), stored = new Map(read().map((u) => [u.note.id, u.note.comment]));
    let did = false;
    for (const u of [...unsent]) {
      const id = u.note.id, words = stored.get(id);
      if (sending.has(id)) continue; // post() settles it
      if (left.has(String(id)) || left.has(takenBack(id))) { unsent = unsent.filter((x) => x !== u); if (notes.get(id)?.unsent) notes.delete(id); did = true; continue; }
      if (words !== undefined && !loose.has(id) && words !== u.note.comment) { // loose: the store was full, and ours is the newer
        u.note = { ...u.note, comment: words }; delete u.status; did = true;
        if (notes.get(id)?.unsent) notes.set(id, { ...notes.get(id), comment: words, refused: false, stamp: ++clock });
      }
    }
    return did;
  }
  /** Another tab's waiting notes stay in the store. False when it could not be written. */
  function write() {
    const all = [...read().filter((u) => !known.has(u.note.id)), ...unsent];
    try {
      if (all.length) storage?.setItem(STORE, JSON.stringify(all)); else storage?.removeItem(STORE);
      loose.clear(); return !!storage;
    } catch { for (const u of unsent) loose.add(u.note.id); return false; /* full or blocked: still in this tab */ }
  }
  const keyOf = (n) => String(n.clientId || n.id);
  const find = (id) => notes.get(String(id)) || [...notes.values()].find((n) => n.id === id) || null;
  const put = (n) => { notes.set(keyOf(n), { ...n, stamp: ++clock }); changed(); };
  const queued = (id) => unsent.find((u) => u.note.id === id);

  /**
   * Queue this page's unsent comments from an earlier toolbar. A record leaves
   * the old array only once the queue is seen to hold it. With no room (IMPORT_LIMIT,
   * or the browser's own limit) it stays there for the next load or turn.
   * True when something was queued.
   */
  function takeLegacy(list = null) {
    const rows = readLegacy(storage, here, { reviewer, owns, list });
    if (!rows.length) return false;
    const stored = new Set(read().map((u) => u.note.id)), held = new Set([...stored, ...unsent.map((u) => u.note.id)]);
    const done = new Set(), fresh = [];
    for (const row of rows) {
      const { id, comment } = row.note, entry = queued(id);
      // Queued before, but the old copy could not be taken out then.
      if (moved.get(id) === row.raw || (entry?.legacy && entry.page === here && entry.note.comment === comment && stored.has(id))) done.add(row.raw);
      else if (!held.has(id) && !known.has(id) && held.size + fresh.length < IMPORT_LIMIT) fresh.push(row);
    }
    if (fresh.length) {
      const before = unsent;
      unsent = [...unsent, ...fresh.map((row) => ({ page: here, legacy: true, note: row.note }))];
      for (const row of fresh) known.add(row.note.id);
      const wrote = write(), now = new Set(read().map((u) => u.note.id));
      if (wrote && fresh.every((row) => now.has(row.note.id))) for (const row of fresh) { done.add(row.raw); moved.set(row.note.id, row.raw); }
      else { unsent = before; for (const row of fresh) known.delete(row.note.id); }
    }
    if (done.size) dropLegacy(storage, here, done);
    return unsent.some((u) => fresh.some((row) => row.note === u.note));
  }
  /** Comments marked as sent to this session that its list, closed notes included, does not have. */
  function recover(session, rows) {
    if (page() !== here || sessions.get(here) !== session) return false;
    const ids = new Set(rows.flatMap((r) => [r.id, r.clientId]).filter(Boolean).map(String));
    if (!takeLegacy({ session, ids })) return false;
    showUnsent(); changed();
    return true;
  }
  /** Already on the server (its answer was lost): posting the old copy again would undo what was done to it since. */
  function settle(on, rows) {
    const there = new Set(rows.filter((r) => r.author !== 'agent' && r.clientId).map((r) => String(r.clientId)));
    const done = unsent.filter((u) => u.legacy && u.page === on && !sending.has(u.note.id) && there.has(u.note.id));
    if (!done.length) return;
    unsent = unsent.filter((u) => !done.includes(u)); write();
    if (on === here) for (const u of done) notes.delete(u.note.id);
  }

  async function call(what, path, method = 'GET', body) {
    let r;
    try { r = await request(`${endpoint}/${path}`, { method, ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) }); } catch { throw failed(what, 0); }
    if (!r.ok) throw Object.assign(failed(what, r.status), { reason: (await r.json().catch(() => null))?.error });
    return r.json();
  }

  /** Post one unsent note. Resolves to the server's copy, or null when it has to wait. */
  async function post(entry) {
    const id = entry.note.id, session = sessions.get(entry.page);
    if (!endpoint || !session || sending.has(id)) return null;
    sending.add(id);
    try {
      if (entry.legacy) {
        // Tried before: it may have arrived and been edited or closed since. Look first.
        if (entry.status !== undefined) {
          const { annotations } = await call('load the notes', `sessions/${session}`);
          if (!Array.isArray(annotations)) throw failed('load the notes', 0);
          const there = annotations.find((r) => r.author !== 'agent' && String(r.clientId) === id);
          if (entry.dropped || (there && entry.legacy)) {
            leave(entry);
            if (there && entry.dropped) await call('delete the note', delPath(there), 'DELETE').catch(() => {});
            else if (entry.page === here && notes.has(id)) { if (isOpen(there)) put(there); else { notes.delete(id); changed(); } }
            return there || null;
          }
        }
        if (entry.legacy) { entry.status = 0; write(); } // kept, so that a reload during the post looks first too
      }
      const sent = { ...entry.note };
      const saved = await sync(() => call('save the note', `sessions/${session}/annotations`, 'POST', sent), sent);
      // Another tab may have taken it back or reworded it meanwhile.
      if (gone().has(takenBack(id))) { entry.dropped = true; if (notes.delete(id)) changed(); }
      const words = read().find((u) => u.note.id === id)?.note.comment;
      if (words !== undefined && !loose.has(id) && entry.note.comment === sent.comment) entry.note = { ...entry.note, comment: words };
      leave(entry);
      if (entry.page === here && notes.has(id)) put({ ...saved, clientId: saved.clientId || id });
      // Reworded or taken back while it was on its way.
      if (entry.dropped) await call('delete the note', delPath(saved), 'DELETE').catch(() => {});
      else if (entry.note.comment !== sent.comment) await edit(saved.id, entry.note.comment, saved).catch(() => {});
      return saved;
    } catch (e) {
      sending.delete(id);
      if (catchUp()) changed();
      if (!unsent.includes(entry)) return null; // another tab settled it
      entry.status = e.status ?? 0; write();
      if (entry.dropped) leave(entry);
      else if (entry.page === here && notes.has(id)) put({ ...notes.get(id), unsent: true, refused: !willRetry(entry.status) });
      return null;
    } finally { sending.delete(id); }
  }
  const delPath = (n) => { const name = reviewer(); return `annotations/${encodeURIComponent(n.id)}${name ? `?reviewer=${encodeURIComponent(name)}` : ''}`; };

  /** @param {string} [on] the page it is about, when the reviewer has since gone to another */
  function add(note, on = here) {
    const entry = { page: on, note: { ...note, reviewer: note.reviewer || reviewer() || undefined } };
    catchUp(); known.add(entry.note.id); unsent.push(entry); write();
    if (on === here) put({ ...entry.note, status: 'pending', unsent: true });
    return post(entry);
  }

  /** @param {object} [held] the note as the box has it: the page may have gone on to another route since */
  async function edit(id, comment, known = null, held = null) {
    if (catchUp()) await refresh().catch(() => {});
    const n = known || find(id) || held;
    if (!n) throw failed('save the note', 404);
    const entry = queued(n.id);
    if (entry) {
      entry.note = { ...entry.note, comment }; delete entry.status; delete entry.legacy; write();
      put({ ...n, comment, refused: false });
      if (!sending.has(n.id)) await post(entry);
      if (unsent.includes(entry) && entry.status && !willRetry(entry.status)) throw failed('save the note', entry.status);
      return find(id);
    }
    const saved = await call('save the note', `annotations/${encodeURIComponent(n.id)}`, 'PATCH', { comment, offerUndo:true, ...(reviewer() ? { reviewer: reviewer() } : {}) });
    if(saved.undoToken){globalThis.window?.__SAT_REVIEW__?.receipt?.(saved,'Comment edited');delete saved.undoToken;}
    if (notes.has(keyOf(saved))) put(saved);
    return saved;
  }

  async function remove(id, offerUndo = true) {
    catchUp();
    const n = find(id);
    if (!n) return;
    const key = keyOf(n), entry = queued(n.id);
    notes.delete(key); changed();
    if (entry) {
      if (sending.has(n.id)) entry.dropped = true; // post() takes it back once the server has it
      else leave(entry, true);
      return;
    }
    removing.add(n.id);
    try {
      const path=delPath(n);
      const result=await call('delete the note',offerUndo ? path+(path.includes('?')?'&':'?')+'undo=offer' : path,'DELETE');
      globalThis.window?.__SAT_REVIEW__?.receipt?.(result,'Note deleted');
    }
    catch (e) {
      if (e.status === 404 || e.status === 409) { refresh().catch(() => {}); return; } // already closed by the agent or in another tab
      if (page() === here) put(n);
      throw e;
    } finally { removing.delete(n.id); }
  }

  /** Mine on this page. Resolves to the ones that are gone; the rest are back on the page. */
  async function clear() {
    const mine = [...notes.values()].filter((n) => isOpen(n) && owns(n));
    const done = await Promise.all(mine.map((n) => remove(n.id, mine.length === 1).then(() => n, () => null)));
    return done.filter(Boolean);
  }

  /** The server's list, except where this tab has done something since it was asked for. */
  function adopt(rows, began) {
    const next = new Map();
    for (const row of rows) {
      if (row.author === 'agent' || !isOpen(row) || removing.has(row.id)) continue;
      const mine = notes.get(keyOf(row));
      if (mine ? mine.stamp > began : unsent.some((u) => u.dropped && u.note.id === row.clientId)) continue;
      next.set(keyOf(row), { ...row, stamp: mine?.stamp ?? ++clock });
    }
    for (const [k, n] of notes) if (n.stamp > began || (n.unsent && !next.has(k))) next.set(k, n);
    notes.clear(); for (const [k, n] of next) notes.set(k, n);
    changed();
  }

  async function refresh() {
    const session = sessions.get(here), asked = ++latest, began = clock, on = here;
    if (!endpoint || !session) return;
    const { annotations } = await call('load the notes', `sessions/${session}`), rows = annotations || [];
    if (asked !== latest || on !== here) return;
    settle(on, rows); adopt(rows, began);
    if (Array.isArray(annotations) && recover(session, annotations)) retry();
  }

  /** The review server's session for a page: its notes, and somewhere to post this browser's. */
  function setSession(session, on = here) {
    if (!session?.id) return;
    const known = sessions.get(on) === session.id;
    sessions.set(on, session.id);
    if (Array.isArray(session.annotations)) settle(on, session.annotations);
    // On a page seen before, this answer may be older than what has been done here since: ask again.
    if (known) { if (on === here) refresh().catch(() => {}); }
    else if (on === here && Array.isArray(session.annotations)) { adopt(session.annotations, clock); recover(session.id, session.annotations); }
    retry();
  }
  function retry() { if (catchUp()) { changed(); refresh().catch(() => {}); } return Promise.all(unsent.filter((u) => u.status === undefined || willRetry(u.status)).map(post)); }

  /** The reviewer is on another page of the same app: its notes only. */
  function turn() {
    if (page() === here) return;
    here = page(); latest++; notes.clear();
    takeLegacy(); showUnsent(); changed();
    refresh().catch(() => {}).then(() => { if (unsent.some((u) => u.legacy)) retry(); });
  }
  function showUnsent() { for (const u of unsent) if (u.page === here && !u.dropped) notes.set(u.note.id, { ...u.note, status: 'pending', unsent: true, refused: u.status !== undefined && !willRetry(u.status), stamp: ++clock }); }

  /** A change on the server (one event stream feeds every layer: entry.jsx). */
  function ingest(p) {
    if (!p?.id || p.author === 'agent') return;
    const n = find(p.id);
    if (!n) {
      // Not ours yet, from another reviewer or another tab. The frame has no
      // place on the page, so read the list. Old closed notes are replayed too.
      if (isOpen(p) && !removing.has(p.id)) { clearTimeout(soon); soon = setTimeout(() => refresh().catch(() => {}), 120); }
      return;
    }
    if (!isOpen(p)) { notes.delete(keyOf(n)); changed(); return; }
    if ((p.comment !== undefined && p.comment !== n.comment) || p.replyCount !== (n.replies?.length || 0) || p.status !== n.status)
      put({ ...n, status: p.status, comment: p.comment ?? n.comment, replies: p.replies || n.replies });
  }

  takeLegacy(); showUnsent();
  return {
    add, edit, remove, clear, refresh, setSession, retry, turn, ingest, find,
    /** The store changed in another tab. */
    follow() { if (catchUp()) { changed(); refresh().catch(() => {}); } },
    /** Waiting for the server with no copy in the browser: a reload would lose it. */
    loose: (id) => loose.has(id),
    get page() { return here; },
    get waiting() { return unsent.length; },
    /** Notes the server does not have yet: on this page or another, on their way, or refused. */
    unsaved() { return unsent.filter((u) => !u.dropped).map((u) => ({ id: u.note.id, here: u.page === here, sending: sending.has(u.note.id), refused: u.status !== undefined && !willRetry(u.status) })); },
    list: () => [...notes.values()].filter(isOpen).sort((a, b) => (Number(a.timestamp) || 0) - (Number(b.timestamp) || 0)),
  };
}
