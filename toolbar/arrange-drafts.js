/**
 * Layout drafts that outlive a reload.
 *
 * What a reviewer has planned but not added (arrange.js, arrange-blank.js) is
 * put by in this browser only, for one project, page and reviewer. Nothing here
 * ever sends anything: a draft that comes back still needs Add.
 *
 * ⚠️ The key starts with `sk-` on purpose. The loader (server/app.js) stashes
 * `sk-*` keys when another project takes over the same dev origin, and only
 * `show-and-tell-*` keys are mirrored to other people. The review server's address
 * is in the key too, for a hosted page that has no loader.
 *
 * Everything read back is checked, because storage outlives the code that wrote
 * it: anything of the wrong shape is no draft, never a broken one.
 */
const VERSION = 1;
const PREFIX = "sk-layout-draft:";
const STEPS = 50; // undo steps kept through a reload

export const isRect = (r) => !!r && ["x", "y", "width", "height"].every((k) => Number.isFinite(r[k]) && Math.abs(r[k]) < 1e6);
export const rectOnly = (r) => ({ x: r.x, y: r.y, width: r.width, height: r.height });
export const textOf = (s, max) => (typeof s === "string" ? s.slice(0, max) : "");
export const steps = (list, ok, tidy) => (Array.isArray(list) ? list.slice(-STEPS).filter(ok).map(tidy) : []);
/** A note the server already has, whose reason is still to be saved. */
export const storedNote = (s) => (s && typeof s === "object" && typeof s.id === "string" && isRect(s.layout?.after) ? s : null);

export function createDrafts({ project = "", storage = () => window.localStorage } = {}) {
  const keyFor = (slot, page, who) => PREFIX + [project, String(who || "").toLowerCase(), page, slot].map(encodeURIComponent).join("|");
  return {
    keyFor,
    /** False when the browser would not keep it: private mode, blocked or full. */
    write(slot, page, who, data) {
      try { storage().setItem(keyFor(slot, page, who), JSON.stringify({ v: VERSION, at: Date.now(), data })); return true; } catch { return false; }
    },
    read(slot, page, who) {
      try { const got = JSON.parse(storage().getItem(keyFor(slot, page, who))); return got?.v === VERSION && got.data && typeof got.data === "object" ? got.data : null; } catch { return null; }
    },
    drop(slot, page, who) { try { storage().removeItem(keyFor(slot, page, who)); } catch { /* nothing was kept */ } },
  };
}

// ---- a change to the page there is now ----------------------------------------

/** What of a move or a placeholder is kept. The element itself cannot be: only what finds it again. */
export function packMove(d, width) {
  const { id, kind, piece, base, offset, fixed, selector, nth, tag, label, words, why, intent, past, future, stored, storedAs, sent, missing } = d;
  return { id, kind, piece, base, offset, fixed, selector, nth, tag, label, words, why, intent, past: past.slice(-STEPS), future: future.slice(-STEPS), stored, storedAs, sent, missing, width };
}
export function readMove(raw, pieces, intents) {
  if (!raw || typeof raw.id !== "string" || !raw.id || !isRect(raw.base) || !isRect(raw.offset)) return null;
  const placing = raw.kind === "placement";
  if (placing ? !pieces.includes(raw.piece) : raw.kind !== "rearrange" || typeof raw.selector !== "string" || typeof raw.tag !== "string") return null;
  const nth = Number.isInteger(raw.nth?.index) && Number.isInteger(raw.nth?.of) ? raw.nth : undefined;
  return {
    id: raw.id.slice(0, 128), kind: raw.kind, ...(placing ? { piece: raw.piece } : { selector: raw.selector, nth, tag: raw.tag, words: textOf(raw.words, 200) }),
    base: rectOnly(raw.base), offset: rectOnly(raw.offset), fixed: raw.fixed === true, label: textOf(raw.label, 200), why: textOf(raw.why, 4000),
    intent: intents.includes(raw.intent) ? raw.intent : "change", past: steps(raw.past, isRect, rectOnly), future: steps(raw.future, isRect, rectOnly),
    stored: storedNote(raw.stored), storedAs: textOf(raw.storedAs, 4000), sent: raw.sent === true, missing: raw.missing === true, width: Number.isFinite(raw.width) ? raw.width : 0,
  };
}

const NEAR = 40; // a window this much wider or narrower is still the same layout, px

/**
 * Why a kept change cannot simply be put back, in the reviewer's words; "" when
 * it can. `found` is what its selector leads to now: {tag, words, nth, fixed},
 * or null. A look-alike in its place is not it, so any difference asks.
 */
export function doubts(saved, found, width) {
  const out = [];
  if (saved.kind === "rearrange" && !saved.missing) {
    if (!found) out.push("What it moves is not on this page now.");
    else if (found.tag !== saved.tag || found.words !== saved.words || found.fixed !== saved.fixed || (found.nth?.index || 0) !== (saved.nth?.index || 0) || (found.nth?.of || 0) !== (saved.nth?.of || 0)) out.push("What it moves looks different now, so this may be the wrong element.");
  }
  if (saved.width && Math.abs(saved.width - width) > NEAR) out.push(`It was planned in a window ${Math.round(saved.width)}px wide, and this one is ${Math.round(width)}px.`);
  return out.join(" ");
}
