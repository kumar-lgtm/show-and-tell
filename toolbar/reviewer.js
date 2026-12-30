/**
 * Keep existing reviewer names so older notes remain editable. New browsers
 * get a project-local tag. The loader scopes sk-* keys by project, outside
 * the shared show-and-tell-* KV that is mirrored into everyone else's browser.
 */
const KEY = "feedback-toolbar-reviewer";
const GUEST = "sk-reviewer-id";
export const isGuest = value => /^Guest [0-9a-f]{8}$/.test(value);
let temporary;
const newGuest = () => 'Guest ' + crypto.getRandomValues(new Uint32Array(1))[0].toString(16).padStart(8, '0');
export const reviewerLabel = value => isGuest(value) ? 'Guest' : value;
export const MAX_NAME = 40;

/** Same rules as the server's cleanReviewer: one line, printable, short. */
export function cleanName(raw) {
  if (typeof raw !== "string") return "";
  // eslint-disable-next-line no-control-regex
  return raw.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, " ").replace(/\s+/g, " ").trim().slice(0, MAX_NAME).trim();
}

export function reviewerName() {
  try {
    const saved = cleanName(localStorage.getItem(KEY));
    if (saved) return saved;
    const id = localStorage.getItem(GUEST);
    if (isGuest(id)) return id;
    const tag = temporary ||= newGuest();
    localStorage.setItem(GUEST, tag);
    temporary = undefined;
    return tag;
  } catch {
    // Blocked storage still permits an uninterrupted review in this tab.
    return temporary ||= newGuest();
  }
}

const norm = (s) => cleanName(s || "").toLowerCase();
/** Did this browser's reviewer write it? Compare browser tags and legacy names the same way. */
export const isMine = (reviewer) => norm(reviewer) === norm(reviewerName());
/** A question on a note is for me if the note is mine or nobody signed it. */
export const isForMe = (note) => !norm(note?.reviewer) || isMine(note.reviewer);

// Keep both IDs for unsigned notes and drafts from older builds.
const OWN = "sk-own-notes";
const UNSIGNED = "sk-unsigned-notes";
const readIds = (k) => { try { const v = JSON.parse(localStorage.getItem(k) || "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const writeIds = (k, ids) => { try { localStorage.setItem(k, JSON.stringify(ids.slice(-500))); } catch { /* private mode */ } };
export function rememberOwn(...ids) {
  const have = readIds(OWN); let changed = false;
  for (const id of ids) if (id && !have.includes(String(id))) { have.push(String(id)); changed = true; }
  if (changed) writeIds(OWN, have);
}
const createdHere = (id) => !!id && readIds(OWN).includes(String(id));

/** Mine, Edit, Check and Clear all use the same ownership rule. */
export function ownsNote(a) {
  if (!a) return false;
  if (norm(a.reviewer)) return isMine(a.reviewer);
  return createdHere(a.id) || createdHere(a.clientId);
}

let endpointUrl = "";
let signing = null;
/**
 * Attach my name to notes I sent unsigned. Needs the server to accept
 * `reviewer` on PATCH for a note that has none; a server that ignores the
 * field leaves the note unsigned for others, and ownership here still holds
 * through `sk-own-notes`.
 */
async function signUnsigned() {
  if (signing) { await signing; return signUnsigned(); }
  const name = reviewerName();
  const ids = readIds(UNSIGNED);
  if (!name || !ids.length || !endpointUrl) return;
  signing = (async () => {
    const done = new Set();
    await Promise.all(ids.map(async (id) => {
      try {
        const res = await fetch(`${endpointUrl}/annotations/${encodeURIComponent(id)}`, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reviewer: name }),
        });
        if (res.ok && norm((await res.json()).reviewer) === norm(name)) done.add(id);
        else if (res.status === 404 || res.status === 409) done.add(id);
      } catch { /* Keep failed writes queued for the next connection. */ }
    }));
    writeIds(UNSIGNED, readIds(UNSIGNED).filter((id) => !done.has(id)));
    document.dispatchEvent(new CustomEvent("show-and-tell:annotations-refresh"));
  })();
  try { await signing; } finally { signing = null; }
}

/** Save immediately. Keep track of unsigned responses from older servers. */
export function syncNew(send, local) {
  rememberOwn(local?.id);
  const sent = send();
  Promise.resolve(sent).then((server) => {
    rememberOwn(local?.id, server?.id);
    if (server?.id) document.dispatchEvent(new CustomEvent('show-and-tell:note-saved', { detail: { local: local?.id, server: server.id } }));
    if (server?.id && !norm(server.reviewer)) {
      writeIds(UNSIGNED, [...readIds(UNSIGNED), String(server.id)]);
      return signUnsigned();
    }
  }).catch((err) => { window.__SAT_SAVE_FAILED__?.(err); });
  return sent;
}

export function installReviewerGlobals(endpoint) {
  endpointUrl = endpoint || "";
  window.__SAT_REVIEWER__ = reviewerName;
  window.__SAT_SYNC_NEW__ = syncNew;
  window.__SAT_OWNS__ = ownsNote;
  document.addEventListener("show-and-tell:health", (e) => { if (e.detail?.ok) signUnsigned(); });
  signUnsigned();
}
