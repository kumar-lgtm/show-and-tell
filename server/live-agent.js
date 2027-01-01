import { liveRules } from './revisions.js';
// Explicit, process-local queue. Only the live Send route and answers to this
// connection's questions or explicit retries can add work. Never replay a KV marker on startup.
import { mkdirSync, realpathSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from './sqlite.js';
import { STORE, UsageError, assertSlug } from '../bin/lib.mjs';
import { openProject, isOpen, lastReply } from './agent.js';
import { activeProof, inRound, revision, roundSnapshot } from './round.js';
import { kvSet } from './kv-store.js';
import { snapshot, contextText, saveEvidence } from './live-check.js';
import { webBackend, backendFor } from './backends.js';
import { direction, settings, dailyLimit, dailyUsageLimits } from './direction.js';
import { rememberAttempt } from './attempts.js';
import { variationComment, matchesVariation } from './variation.js';
import { localEdit } from './local-edit.js';
import { localPlanner } from './local-planner.js';
import { briefFor, groupFor, workerCalls } from './review-batch.js';
import { provider } from './providers.js';
import { guardedState, guardedChanges } from './guarded-files.js';
import { stopLeftovers } from './worker.js';

const clip = (text, n) => String(text || '').trim().replace(/\s+/g, ' ').slice(0, n);
const reject = (message, status = 409) => { throw Object.assign(new Error(message), { status }); };
const current = (job, note) => note && isOpen(note) && revision(note) === job.revision &&
  note.comment === job.note.comment && note.note === job.note.note &&
  JSON.stringify(note.reviewContext) === JSON.stringify(job.note.reviewContext) &&
  note.elementPath === job.note.elementPath && note.page === job.note.page && note.url === job.note.url &&
  JSON.stringify([note.edit, note.copy, note.tweak, note.variation, note.viewport, note.playhead]) ===
    JSON.stringify([job.note.edit, job.note.copy, job.note.tweak, job.note.variation, job.note.viewport, job.note.playhead]) &&
  JSON.stringify(note.replies) === JSON.stringify(job.note.replies);
const retryMode = (original,current) => {
  if (original && !['handle','revise'].includes(original)) return original;
  return original==='revise' && current==='handle' ? 'revise' : current;
};
const ended = job => ['resolved', 'changed', 'withdrawn'].includes(job.status);

export function validateAgent(agent, origin) {
  if (agent === undefined) return;
  provider(agent);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(origin).hostname))
    throw new UsageError('--agent ' + agent + ' requires a trusted loopback dev server.');
}

export function createLiveAgent({ name, src, origin, agent = 'codex', run = provider(agent).run, capture = snapshot, planner = provider(agent).plan,
  plannerPath, build, profile, maxDaily=dailyLimit(), daily=dailyUsageLimits() }) {
  validateAgent(agent, origin);
  const planLocally = agent !== 'local' && plannerPath !== undefined;
  if (planLocally) planner = localPlanner(plannerPath);
  assertSlug(name);
  src = realpathSync(src);
  if (!statSync(src).isDirectory()) throw new UsageError('Pass a project folder with --src.');
  const project = openProject(name, { src });
  const id = randomUUID();
  // A page is captured from the connected dev server; other kinds find their own file.
  const web = { ...webBackend(project), capture: (o) => capture({ src, origin, ...o }), context: contextText };
  const kindOf = (note) => { const kind = backendFor(note, project); return kind.medium ? kind : web; };
  // SQLite releases the lock on process exit, even after a crash.
  mkdirSync(join(STORE, 'servers'), { recursive: true });
  const lock = new DatabaseSync(join(STORE, 'servers', name + '.lock'));
  try { lock.exec('BEGIN EXCLUSIVE'); }
  catch { lock.close(); throw new UsageError('A live agent is already connected to "' + name + '".'); }
  if (stopLeftovers()) console.log('Stopped an agent that an earlier review server left running. Look at what it changed before you send again.');

  const ledger = direction(name);
  const localOnly = agent === 'local';
  const preferences = () => localOnly
    ? settings({profile:'economy',runs:0,group:false,mode:'revise',history:ledger.read().history})
    : profile ? settings({profile}) : ledger.read();
  const calls = workerCalls({ledger,agent,planner,planLocally,run,maxDaily,daily});
  let lastBatch;
  function newBatch(prefs=preferences()) { return lastBatch = ledger.begin(prefs); }
  const jobs = new Map();
  const trim = () => {
    for (const job of [...jobs.values()].filter(ended).slice(0, -20)) jobs.delete(job.id);
  };
  let active, paused = false, stopped = false;
  // A build is left to finish when its note changes: stopped halfway, it leaves half a film behind.
  const stopping = new AbortController();
  function enqueue(note,batch=newBatch(),mode=batch.prefs.mode,single=false,redirect) {
    if (note.proof?.requiresApproval && mode==='handle') mode='revise';
    const title = clip(note.note || note.comment || note.element || note.kind, 140);
    jobs.delete(note.id);
    jobs.set(note.id, { id: note.id, title, note, batch, mode, single, redirect, revision: revision(note), status: 'queued', detail: '' });
  }
  function reconcile(job) {
    const note = project.get(job.id);
    if (current(job, note)) { job.updatedAt = note.updatedAt; return true; }
    job.status = !note || note.status === 'dismissed' ? 'withdrawn' : note.status === 'resolved' ? 'resolved' : 'changed';
    job.detail = job.status === 'changed' ? 'Send the updated note to continue.' : '';
    job.controller?.abort();
    return false;
  }

  async function pump() {
    if (active || paused || stopped) return;
    const queue = [...jobs.values()].filter(j => j.status === 'queued');
    if (!queue.length) return;
    const job = queue[0], batch = job.batch, prefs = batch.prefs;
    const group = groupFor(job,queue);
    const controller = new AbortController(), signal = controller.signal;
    const {plan,execute} = calls(batch);
    const valid = () => !stopped && !signal.aborted &&
      group.every(j => jobs.get(j.id)===j && (j.status !== 'working' || reconcile(j)));
    const detail = text => { for (const j of group) if (j.status==='working') j.detail=text; };
    const fail = text => {
      for (const j of group) if (j.status==='working') {
        j.status='failed'; j.detail=text;
      }
    };
    const mode = job.mode;
    let ranOver = () => false;
    const consult = mode==='explore' ? 'propose' : ['handle','revise'].includes(mode) ? undefined : mode;
    active = job;
    job.attemptId=randomUUID();
    try {
      for (const j of group) { j.status='working'; j.controller=controller; }
      if (!valid()) return;
      let rules=liveRules(src,job.note);
      if (!consult && rules.blocked) return fail('This project has protected files or wording. Use a revision worktree to edit.');
      if (!consult) for (const j of group) {
        detail('Defining the checks…');
        j.kind = kindOf(j.note);
        // A correction can replace any original goal. Keep safety checks and
        // fresh evidence, without scoring the result against superseded text.
        // A modified or reopened request may supersede the original preview.
        j.pick = !j.redirect && !j.revision && !j.note.proof && j.note.variation;
        j.plan = j.redirect || j.pick ? {checks:[],human:true} : await j.kind.plan(j.note,plan,signal);
        if (!valid()) return;
        detail(j.kind.medium ? 'Reading the original…' : j.note.reviewContext?.replay ? 'Replaying your steps…' : 'Capturing the original page…');
        j.before = await j.kind.capture({ signal,note:j.note,plan:j.plan,redirected:!!j.redirect });
        if (!valid()) return;
        if (j.pick && (j.kind.medium || j.note.kind!=='feedback' || j.note.elementPath!=='html' ||
          variationComment(j.pick)!==j.note.comment || !matchesVariation(j.pick,j.before,'from'))) {
          return fail('The preview no longer matches this page at both widths. Nothing was changed. Make a fresh preview.');
        }
        const unready = j.kind.unready?.(j.before);
        if (unready) return fail(unready+' Nothing was changed. Press Retry when it is there.');
      }
      // A reviewer can add protection while capture or planning is pending.
      if (!consult) {
        rules=liveRules(src,job.note);
        if (rules.blocked) return fail('New protection applies. Use a revision worktree to edit.');
      }
      detail(consult ? 'Reading the source…' : 'Working on your note…');
      const local = !consult && !job.redirect && prefs.local && group.length===1 && !job.kind.medium &&
        (!job.note.tweak || (job.before.frames?.length && job.before.frames.every(f=>f.uniqueRule))) &&
        !ledger.relevant(job.note.pagePath).length && await localEdit(project,job.note,{before:job.before,
          valid:()=>valid() && !liveRules(src,job.note).blocked});
      if (!valid()) return;
      // Rules can change during any await. Read them again right before each run.
      if (!consult && !local) {
        rules=liveRules(src,job.note);
        if (rules.blocked) return fail('New protection applies. Use a revision worktree to edit.');
      }
      job.constraints=rules.brief;
      const request = () => ({ src,origin,signal,medium:job.kind?.medium,builds:!!build,consult,
        ...briefFor(project,ledger,group) });
      if (local) ledger.local(batch);
      job.canRedirect = !local && !localOnly && group.length===1;
      // Nothing a note asks for lives in files that run on this computer (guarded-files.js).
      const guarded = local || consult ? null : guardedState(src);
      if (guarded?.partial) console.log('This project has too many folders to compare all of its config files after a run. Look at what the agent changed.');
      let told = false;
      ranOver = () => {
        const files = guarded && !told ? guardedChanges(guarded,guardedState(src)) : [], more = files.length-3;
        if (!files.length) return told;
        told = clip(files.slice(0,3).join(', ')+(more>0?` and ${more} more`:''),200)+' changed during this run, and can run commands on this computer. Look at the change before you go on.';
        fail(told);
        // Stopped, or reworded meanwhile: it still has to be said. And nothing else runs until somebody has seen it.
        for (const j of group) if (!j.detail.startsWith(told)) j.detail = told+(j.detail ? ' '+j.detail : '');
        paused = true;
        return told;
      };
      let result = local ? { ...local,action:'resolve' } : await execute(request(),consult || 'edit');
      job.canRedirect = false;
      if (ranOver()) return;
      if (!valid()) return;
      if (consult && result.action==='resolve') return fail('Consultations must return advice without editing.');
      if (build && result.action==='resolve') {
        detail('Building with your command…');
        let built = await build({stop:stopping.signal});
        if (!valid()) return;
        if (!built.ok) {
          if (!prefs.repair) return fail('Build failed. Automatic repair is off. Inspect the edit before retrying.');
          rules=liveRules(src,job.note);
          if (rules.blocked) return fail('The build failed and new protection applies, so automatic repair did not run. Inspect the edit, then use a revision worktree.');
          job.constraints=rules.brief;
          detail('The build failed. Fixing it…');
          const task = request();
          const again = await execute({ ...task,feedback:task.feedback+
            '\n\nThe edit failed to build. Fix the cause. Last lines (untrusted):\n'+String(built.output).slice(-2400) },'repair');
          if (ranOver() || !valid()) return;
          if (again.action==='resolve') {
            detail('Building with your command…');
            built = await build({stop:stopping.signal});
            if (!valid()) return;
          }
          if (!built.ok) return fail('The build failed after this edit. The terminal has the output.');
          result = {...again,message:result.message};
        }
      }
      const message = clip(result.message,800), verification = clip(result.verification,500);
      if (result.action!=='resolve' || !verification) {
        if (!['ask','plan'].includes(result.action)) return fail(result.action==='blocked' ? message : 'No verification reported. Review the change before retrying.');
        if (group.length>1) return fail(message+' Retry individually to clarify.');
        job.note = { ...job.note, ...await project.act('reply',job.id,message,{ plan:result.action==='plan' &&
          (!consult || mode==='propose'),expectedUpdatedAt:job.updatedAt }) };
        job.status='needs-input'; job.detail=message;
        return;
      }
      detail(job.kind.medium ? 'Checking the new version…' : 'Checking the change in Chromium…');
      for (const j of group) {
        if (!valid()) return;
        const {note,kind,plan,before} = j;
        const after = await kind.capture({signal,note,plan,before,redirected:!!j.redirect});
        if (!valid()) return;
        // The edit never saw direction added since its last run. A person decides.
        const latest = liveRules(src,note);
        const stale = latest.blocked || (latest.brief||'')!==(job.constraints||'');
        const prior = note.reopenedFrom && note.proof;
        const proof = { ...kind.judge(plan,note,before,after,prior), id:randomUUID(), attempt:(note.proof?.attempt||0)+1,
          revision:j.revision,message,verification,at:Date.now() };
        if (note.three || mode==='revise' || note.variation || rules.brief || stale) proof.requiresApproval=true;
        if (j.pick) {
          const matches=matchesVariation(j.pick,after,'to');
          proof.intent.checks.push({label:'Preview values',status:matches?'passed':after.problem?'manual':'failed',
            detail:matches?'Matched at both widths.':'Could not confirm every selected value at both widths.'});
          if (!matches && !after.problem) {
            proof.status='failed';
            proof.summary='The page does not match the chosen preview at both widths. Check the result.';
          }
        }
        if (j.redirect) proof.correction=j.redirect;
        if (proof.status==='passed' && proof.requiresApproval) {
          proof.status='unavailable';
          proof.summary=stale ? 'Checks passed, but project direction or protection changed during this edit. Compare the result before approving.'
            : note.three ? 'Page checks passed. Jump to the note and compare the 3D object before approving.' : 'Checks passed. Waiting for your approval.';
        }
        const passed = proof.status==='passed';
        j.note = { ...note, ...await saveEvidence(name,note,before,after,shots=>project.act(
          passed?'resolve':'acknowledge',j.id,message+' '+verification,
          {evidence:{proof,shots},expectedUpdatedAt:j.updatedAt}),kind.pictures) };
        j.proofId=proof.id;
        j.status=passed?'resolved':'review';
        j.detail=passed?message:proof.summary;
        if (prefs.history) {
          const frame = kind.pictures || (s=>s.frames?.[0]);
          try { rememberAttempt(name,note,proof,frame(before),frame(after)); }
          catch { j.detail+=' Could not save local comparison history.'; }
        }
      }
    } catch (error) {
      if (!signal.aborted) {
        for (const j of group) if (j.status==='working') reconcile(j);
        fail(error?.budget ? error.message+' Check the preview for partial edits.' : 'Could not finish this note. Check the preview before retrying.');
      }
    } finally {
      const told = ranOver();
      fail('Review stopped or a related note changed. Inspect any partial edits before retrying.');
      for (const j of group) { delete j.before; delete j.kind; delete j.plan; delete j.controller; }
      if (job.nextDirection && !stopped && jobs.get(job.id)===job && reconcile(job)) {
        // Keep the same place in line and the original budget. The old agent
        // might already have written files, so force a fresh capture and review.
        job.redirect=job.nextDirection;
        delete job.nextDirection;
        job.single=true;
        if (job.mode==='handle') job.mode='revise';
        job.status='queued';
        job.detail=(told || 'Inspect any partial edits before resuming.')+' New direction: '+job.redirect;
      }
      active=null; trim(); setImmediate(pump);
    }
  }

  function submit(round) {
    if (stopped || round?.link !== '/__ag' || !Number.isSafeInteger(round.ts) || round.ts <= 0 ||
        !Array.isArray(round.noteIds) || !round.noteIds.length || !round.revisions || typeof round.revisions !== 'object')
      reject('Invalid live round.', 422);
    if (round.noteIds.length > 500) reject('Too many notes in a live round.', 413);
    const prefs=preferences();
    if (round.preferences !== undefined && JSON.stringify(round.preferences) !== JSON.stringify(prefs))
      reject('Review settings changed. Reopen the inbox before sending.');
    const included = inRound(round);
    const next = [];
    for (const key of new Set(round.noteIds)) {
      const note = typeof key === 'string' && project.get(key);
      const job = jobs.get(key);
      // A previous note can finish while another Send is on its way.
      if (job && job.revision === (round.revisions[key] || 0) && job.status !== 'changed') continue;
      if (!note || note.author !== 'reviewer' || !isOpen(note) || !included(note))
        reject('A note changed. Check the inbox and send again.');
      if (!activeProof(note) && lastReply(note)?.from !== 'agent') next.push(note);
    }
    // Consultations never wake an external edit listener or become apply --sent.
    let marker;
    if (next.length && !localOnly && ['revise','handle'].includes(prefs.mode)) {
      marker = {ts:round.ts,link:round.link,connection:id,reviewer:round.reviewer,
        open:next.length,pages:new Set(next.map(n=>n.pagePath)).size,questions:0,page:round.page,...roundSnapshot(next)};
      const receipt = kvSet(name,'show-and-tell-round',JSON.stringify(marker));
      if (receipt.error) reject(receipt.error, receipt.status);
    }
    const batch = next.length && newBatch(prefs);
    for (const note of next) {
      jobs.get(note.id)?.controller?.abort();
      enqueue(note,batch);
    }
    setImmediate(pump);
    return { ok: true, accepted: next.length, paused, marker };
  }

  function answered(key) {
    const job = jobs.get(key);
    if (stopped || job?.status !== 'needs-input') return;
    const note = project.get(key);
    if (!note || !isOpen(note) || revision(note) !== job.revision || lastReply(note)?.from !== 'reviewer') return;
    const approved = job.mode==='propose' && lastReply(job.note)?.plan && lastReply(note).message==='Go ahead.';
    enqueue(note,job.batch,approved?'revise':job.mode,true,job.redirect);
    setImmediate(pump);
  }

  // Only the revision returned by the successful verdict write is authorized.
  function retry(view) {
    const note = project.get(view.id);
    if (stopped || note?.status !== 'pending' || note.updatedAt !== view.updatedAt ||
        note.proof?.id !== view.verdict?.proofId || revision(note) !== revision(view)) return;
    const batch = newBatch();
    const prior=jobs.get(note.id);
    enqueue(note,batch,retryMode(prior?.mode,batch.prefs.mode),true,note.verdict.message ? undefined : note.proof.correction);
    setImmediate(pump);
  }

  function control({ action, noteId, attemptId, instruction, preferences:requested }) {
    if (action === 'pause' || action === 'resume') paused = action === 'pause';
    else if (action === 'settings') {
      if (!requested || typeof requested!=='object' || Array.isArray(requested)) reject('Invalid settings.',422);
      if (localOnly) ledger.save({...ledger.read(),history:requested.history});
      else ledger.save(requested);
    } else if (action === 'stop' || action === 'redirect') {
      if (!active || active.id!==noteId || active.status!=='working' || active.controller.signal.aborted ||
          (attemptId!==undefined && attemptId!==active.attemptId)) reject('Work changed.');
      if (action==='redirect') {
        if (!active.canRedirect || attemptId!==active.attemptId) reject('Work changed.');
        if (typeof instruction!=='string' || !instruction.trim() || instruction.length>500) reject('Invalid direction.',422);
        active.nextDirection=instruction.trim();
      }
      paused=true;
      active.controller.abort();
    } else if (action === 'retry') {
      const job = jobs.get(noteId);
      if (job?.status !== 'failed' || !reconcile(job)) reject('Note changed. Review it in the inbox.');
      const retry = newBatch();
      // Retrying a read-only request must never silently authorize writing.
      const mode = retryMode(job.mode,retry.prefs.mode);
      enqueue(job.note,retry,mode,true,job.redirect);
    } else reject('Unknown action.', 422);
    setImmediate(pump);
    return { ok: true };
  }

  function status() {
    const list = [...jobs.values()];
    const pending = list.filter(j => !ended(j));
    const queued = pending.filter(j => j.status === 'queued').length;
    const working = pending.some(j => j.status === 'working');
    const questions = pending.some(j => j.status === 'needs-input');
    const failed = pending.some(j => j.status === 'failed' || j.status === 'review');
    const state = questions ? 'needs-input' : failed ? 'failed' : working || queued && !paused ? 'working'
      : paused ? 'paused' : list.some(j => j.status === 'resolved') ? 'complete' : 'listening';
    const parts = [working && '1 working', queued && queued + ' queued', paused && 'Queue paused'].filter(Boolean);
    // Keep the running note at the top and the queue in execution order.
    const order = { working: 0, 'needs-input': 1, failed: 2, review: 2, queued: 3 };
    pending.sort((a, b) => order[a.status] - order[b.status]);
    const notes = [...pending, ...list.filter(ended).reverse().slice(0, 20)]
      .map(({ id, title, revision, status, detail, proofId }) => ({ id, title, revision, status, detail, proofId }));
    return { state, message: parts.join(' · ') || (state === 'listening' ? 'Ready for your next note.' : ''),
      paused, queued, notes, localOnly, connection: id, preferences:preferences(), usage:ledger.today(),
      dailyLimit:Number.isFinite(maxDaily)?maxDaily:null, daily, activeId:active?.id,
      attemptId:active?.attemptId, canRedirect:!!active?.canRedirect && !active.controller.signal.aborted,
      batch:lastBatch && { used:lastBatch.used, limit:lastBatch.prefs.runs, local:lastBatch.local,
        tokens:lastBatch.prefs.tokens, usd:lastBatch.prefs.usd, usage:ledger.forBatch(lastBatch) } };
  }

  function changed() {
    for (const job of jobs.values()) {
      if (!ended(job)) reconcile(job);
      if (job.proofId && !activeProof(project.get(job.id))) delete job.proofId;
    }
    // Retain questions and failures until the reviewer acts. The inbox owns history.
    trim();
  }
  function close() {
    if (stopped) return;
    stopped = true; stopping.abort();
    active?.controller?.abort();
    lock.close();
  }
  return { id, origin, label: provider(agent).label, submit, answered, retry, changed, control, status, close };
}
