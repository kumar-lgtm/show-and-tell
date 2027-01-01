// The verifier for an agent that works through notes itself (`feedback check`,
// the MCP `check` tool). Same measurements and the same verdict as a live Send:
//
//   before(id)   fix the goals and record the page, BEFORE the edit
//   after(id)    look again, compare, and keep the verdict
//   finish(id)   what `resolve` does: check once more, then close the note with
//                the result, hand it to the reviewer open, or refuse
//
// The record lives in the store, next to the note's screenshots, because the
// halves are separate commands. It holds words from the page, so it is readable
// by this user only and removed once the note is closed.
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { STORE } from '../bin/lib.mjs';
import { isOpen } from './agent.js';
import { activeProof, revision } from './round.js';
import { saveEvidence } from './live-check.js';
import { backendFor } from './backends.js';
import { viewIssue } from './view.js';

const pack = (key, value) => (value?.type === 'Buffer' ? { $bytes: Buffer.from(value.data).toString('base64') } : value);
const unpack = (key, value) => (typeof value?.$bytes === 'string' ? Buffer.from(value.$bytes, 'base64') : value);
/** Everything the reviewer said. A rewording or an answer can change what done means. */
const asked = (note) => JSON.stringify([revision(note), note.comment, note.note, note.edit, note.copy, note.tweak, (note.replies || []).filter((r) => r.from === 'reviewer').map((r) => r.message)]);
const plain = (text) => String(text || '').trim().replace(/[.\s]+$/, '');

export function createChecker(project, { backend = (note) => backendFor(note, project) } = {}) {
  const dir = join(STORE, project.name + '.checks');
  const path = (id) => {
    if (!/^[\w:.-]{1,200}$/.test(id) || id.startsWith('.')) throw new Error(`No annotation ${id} on "${project.name}".`);
    return join(dir, id.replace(/:/g, '_') + '.json');
  };
  const read = (id) => { try { return JSON.parse(readFileSync(path(id), 'utf8'), unpack); } catch { return null; } };
  function write(id, record) {
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const file = path(id), tmp = file + '.' + process.pid + '.tmp';
    writeFileSync(tmp, JSON.stringify({ id, ...record }, pack), { mode: 0o600 });
    renameSync(tmp, file);
  }
  const drop = (id) => { try { rmSync(path(id), { force: true }); } catch {} };
  // A note can also be closed by `apply`, a live agent or the reviewer.
  function sweep() {
    let files = [];
    try { files = readdirSync(dir).filter((f) => f.endsWith('.json')); } catch { return; }
    for (const f of files) {
      try { const { id } = JSON.parse(readFileSync(join(dir, f), 'utf8')), note = project.get(id); if (!note || !isOpen(note)) rmSync(join(dir, f), { force: true }); } catch {}
    }
  }

  function open(id) {
    path(id);
    const note = project.get(id);
    if (!note) throw new Error(`No annotation ${id} on "${project.name}".`);
    if (note.author === 'agent') throw new Error(`${id} is your own critique note; check is for the reviewer's.`);
    if (!isOpen(note)) { drop(id); throw new Error(`${id} is already ${note.status}.`); }
    return note;
  }

  /**
   * Fix what "done" means and record how it is now. `goals` are the agent's own
   * ("fontSize larger", "mobile: visible equals no"), used where the note
   * doesn't already say it exactly. `human`: part of the request can't be
   * measured. `planner` asks another session for the goals instead.
   */
  async function before(id, { goals = [], human = false, planner, signal = new AbortController().signal } = {}) {
    sweep();
    const note = open(id), kind = backend(note);
    project.mustHaveRead?.(note); // recording it here would pass for having read it when it is closed
    if (goals.length > 5) throw new Error('At most five goals. Pick the ones the reviewer would look at.');
    if (goals.length && planner) throw new Error('Give goals or let another session plan them, not both.');
    const parsed = goals.map(kind.readGoal), bad = parsed.map((goal) => kind.goalProblem(goal, note)).find(Boolean);
    if (bad) throw new Error(bad);
    kind.ready();
    const plan = await kind.plan(note, planner || (async () => ({ checks: parsed, human: human || !parsed.length })), signal);
    if (human) plan.human = true;
    const shot = await kind.capture({ note, signal, plan });
    if (shot.problem) throw new Error(shot.problem);
    // Recording again over an edit would make the edit the starting point, and
    // hide what it broke. Allowed, because goals can be wrong, but not unseen.
    const old = read(id), same = old && old.asked === asked(note);
    const restarted = same && (old.restarted || (old.proof && old.proof.status !== 'passed' && plain(old.proof.summary)) || (!kind.same(old.before, shot) && 'the page had already changed'));
    write(id, { asked: asked(note), plan, before: shot, at: Date.now(), attempt: 0, ...(restarted ? { restarted } : {}) });
    const covered = parsed.every((g) => plan.checks.some((c) => c.metric === g.metric && c.op === g.op));
    return { id, goals: plan.checks.length ? kind.goalsText(plan, note) : '', human: plan.human, own: goals.length > 0 && !covered, found: kind.found(shot), ...(kind.byEye?.(note) ? { byEye: kind.byEye(note) } : {}), ...viewLine(shot, note), ...(restarted ? { restarted } : {}) };
  }

  async function after(id, { signal = new AbortController().signal } = {}) {
    const note = open(id), kind = backend(note), record = read(id);
    if (!record) throw new Error(`${id} has no record from before the edit. Run check with --before first, then edit. If you have already edited, put the change aside, record, and apply it again.`);
    if (record.asked !== asked(note)) throw new Error(`The reviewer changed or answered ${id} after you recorded it. Read it again, then run check with --before.`);
    kind.ready();
    const { plan, before } = record;
    const shot = await kind.capture({ note, signal, plan, before });
    const prior = note.reopenedFrom && note.proof;
    const proof = { ...kind.judge(plan, note, before, shot, prior), id: randomUUID(), attempt: (note.proof?.attempt || 0) + 1, revision: revision(note), at: Date.now() };
    if (record.restarted) {
      proof.intent.checks.push({ label: 'Starting point', status: 'manual', detail: 'Recorded again: ' + record.restarted });
      if (proof.status === 'passed') Object.assign(proof, { status: 'unavailable', summary: 'The starting point was recorded again after an earlier try. Compare the pictures.' });
    }
    write(id, { ...record, after: shot, proof, attempt: record.attempt + 1 });
    return { id, ...summary(proof), attempt: record.attempt + 1 };
  }

  /**
   * What `resolve` does. Looks again first, because the page can have changed
   * since the last check. Null when the note was never recorded: a plain close.
   */
  async function finish(id, message = '', { anyway = false } = {}) {
    const note = open(id), record = read(id);
    if (!record) {
      if (activeProof(note) && !anyway) throw new Error(`${id} is already with the reviewer to judge. Wait for their answer, or move on to the next note.`);
      return null;
    }
    // Closed before it was rendered: say so and keep the record, so it can still be checked.
    const kind = backend(note), early = !anyway && kind.unready?.(record.before, await kind.capture({ note, signal: new AbortController().signal, plan: record.plan, before: record.before }));
    if (early) throw new Error(early);
    let result;
    try { result = await after(id); } catch (e) { if (!anyway) throw e; }
    if (anyway) {
      if (!plain(message)) throw new Error('Say why you are closing it anyway: the reviewer reads it.');
      drop(id);
      return { anyway: result && result.status !== 'passed' ? `${plain(message)}. (The check said: ${plain(result.summary)}.)` : message };
    }
    if (result.status === 'failed') throw new Error(`the check failed.\n${renderVerdict(result)}\nFix it and resolve again. If the check is wrong, close it anyway and say why.`);
    const { proof, before, after: shot } = read(id), text = message || 'Applied in source.';
    const evidence = { ...proof, message: text.slice(0, 800), verification: 'Checked with show-and-tell check.' };
    const fresh = project.get(id);
    const view = await saveEvidence(project.name, fresh, before, shot, (shots) =>
      project.act(proof.status === 'passed' ? 'resolve' : 'acknowledge', id, text, { evidence: { proof: evidence, shots }, expectedUpdatedAt: fresh.updatedAt }), kind.pictures);
    drop(id);
    return { view, result, line: `resolve → ${id} (${view.status === 'resolved' ? 'resolved, with the check attached' : 'sent to the reviewer to judge, with the check attached'}): ${text}` };
  }

  return { before, after, finish, drop, recorded: (id) => !!read(id) };
}

const viewLine = (shot, note) => {
  const frame = shot.frames?.find((f) => f?.recorded), view = viewIssue(frame?.view?.why, note) || (frame?.view?.unknown && 'The note does not say which view of the page it is about, so the reviewer decides at the end.');
  return view ? { view } : {};
};

function summary(proof) {
  return { status: proof.status, summary: proof.summary, widths: proof.widths,
    checks: proof.intent.checks.map(({ label, status, detail, goal }) => ({ label, status, detail, ...(goal ? { goal } : {}) })) };
}

const MARK = { passed: '✓', failed: '✗', manual: '?' };
export function renderVerdict(r) {
  const head = { passed: 'passed', failed: 'FAILED', unavailable: 'needs the reviewer’s eye' }[r.status];
  return [`check → ${r.id} ${head}: ${r.summary}`,
    ...r.checks.map((c) => `  ${MARK[c.status]} ${c.label}: ${c.detail}${c.status === 'failed' && c.goal ? ` (${c.goal.toLowerCase()})` : ''}`)].join('\n');
}
export function renderRecord(r, { cli = true } = {}) {
  return [`recorded → ${r.id} · ${r.goals ? `goals: ${r.goals}` : r.byEye ? `${r.byEye}.` : `no goal yet, so this only shows whether anything else changed. Add one with ${cli ? '--goal' : 'goals'}`}`,
    r.own && '  The note says this exactly, so its own words are the goal.',
    r.human && r.goals && '  Part of it can’t be measured, so the reviewer decides at the end.',
    !r.found && '  The target was not visible on a fresh load, so the reviewer may have to decide.',
    r.view && `  ${r.view}`,
    r.restarted && `  Recorded over an earlier try (${r.restarted}), so the reviewer will be asked to compare.`].filter(Boolean).join('\n');
}
