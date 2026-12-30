// Shared by the toolbar, the CLI/MCP and the optional local listener. A note
// stays in the next round if it was created, reopened or edited after Send.
// New rounds snapshot versions too, independent of browser/server clock skew.
export const revision = note => Math.max(Number(note.revisedAt) || 0, Number(note.reopenedAt) || 0);

// A comparison belongs to one revision and one decision, even across tabs.
export function activeProof(note) {
  const p = note?.proof;
  if (!p?.id || p.revision !== revision(note) || note.verdict?.proofId === p.id) return null;
  return note.status === (p.status === 'passed' ? 'resolved' : 'acknowledged') ? p : null;
}

export function inRound(round) {
  if (!Number.isFinite(round?.ts) || round.ts <= 0) return () => false;
  const ids = Array.isArray(round.noteIds) ? new Set(round.noteIds) : null;
  return note => {
    if (ids && !ids.has(note.id)) return false;
    if (ids && round.revisions) return revision(note) === (round.revisions[note.id] || 0);
    // Older clients sent ids alone or just a timestamp.
    return (ids || (Number(note.timestamp) || Date.parse(note.createdAt) || 0) <= round.ts)
      && revision(note) <= round.ts;
  };
}

export function roundSnapshot(notes) {
  return {
    noteIds: notes.map(note => note.id),
    revisions: Object.fromEntries(notes.filter(revision).map(note => [note.id, revision(note)])),
  };
}
