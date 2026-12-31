import { editPrompt, consultPrompt, planPrompt } from './worker.js';
import { fastPlan } from './intent.js';
import { picturesOf } from './pictures.js';
import { provider } from './providers.js';

// Never batch across Sends. Only combine adjacent, independent measurements
// on exactly the same static web target. Keep replay, retries and media separate.
function target(n) {
  if (!n.elementPath || n.note || n.replies?.length || n.reopenedFrom || n.proof ||
    n.reviewContext?.replay || n.reviewContext?.interaction || n.edit || n.copy || n.tweak || n.variation || n.voice || n.media ||
    n.game || n.playhead || n.point || n.box || n.kind !== 'feedback') return;
  const rule = fastPlan(n.comment || '');
  if (!rule || rule.op !== 'equals' || !['height','width','gap','fontSize','radius','lineHeight'].includes(rule.metric)) return;
  return { key:JSON.stringify([n.page,n.url,n.reviewer,n.viewport,n.element,n.elementPath,n.reviewContext,n.selectedText,n.nearbyText,
    n.boundingBox,n.nth,n.target,n.selector,n.sourceFile,n.cssClasses,n.reactComponents,rule.scope]), rule };
}

export function groupFor(job,queue) {
  const jobs = [job], prefs = job.batch.prefs;
  if (!prefs.group || !['handle','revise'].includes(prefs.mode) || job.single) return jobs;
  const t = target(job.note);
  if (!t) return jobs;
  const metrics = new Set([t.rule.metric]);
  for (const other of queue.slice(1,4)) {
    if (other.batch !== job.batch || other.single || other.mode !== job.mode) break;
    const u = target(other.note);
    if (!u || u.key !== t.key || metrics.has(u.rule.metric)) break;
    metrics.add(u.rule.metric);
    jobs.push(other);
  }
  return jobs;
}
export function workerCalls({ledger,agent,planner,planLocally,run,maxDaily,daily={}}) {
  return function calls(batch) {
    const plan = async args => {
      // A measurement planner is optional. Reserve the final launch for the edit.
      if (agent==='local' || !batch.prefs.planner || batch.used+1 >= batch.prefs.runs || ledger.today().runs+1 >= maxDaily) return;
      const prompt = planPrompt(args.request,args.target,args.medium);
      const key = JSON.stringify([prompt,args.schema]);
      const cached = batch.plans?.get(key);
      if (cached) return cached;
      // When metering is required, spend the first provider call on the edit.
      if (!planLocally && [batch.prefs,daily].some(l=>l.tokens!=null || l.usd!=null)) return;
      const record = ledger.call(batch,planLocally?'local-planner':agent,'plan',Buffer.byteLength(prompt),maxDaily,daily);
      try {
        const result = await planner({...args,onUsage:record.onUsage});
        if (result && batch.prefs.profile !== 'classic') {
          batch.plans ??= new Map();
          if (batch.plans.size < 12) batch.plans.set(key,result);
        }
        return result;
      } finally { record.finish(); }
    };
    const execute = async (args,kind='edit') => {
      if (agent==='local') return provider('local').run();
      const prompt = args.consult ? consultPrompt(args) :
        editPrompt({...args, checks:agent==='claude'?'source':'browser'});
      const record = ledger.call(batch,agent,kind,Buffer.byteLength(prompt),maxDaily,daily);
      try { return await run({...args,onUsage:record.onUsage}); }
      finally { record.finish(); }
    };
    return {plan,execute};
  };
}

export function briefFor(project,ledger,jobs) {
  const {note,batch} = jobs[0];
  const prefs = batch.prefs;
  const saved = ledger.relevant(note.pagePath);
  // One description and source search per shared target. Each note retains
  // its own acceptance criteria and independent before/after proof.
  const details = jobs.map(({note:n,kind,before,plan},index) => [
    index ? 'Also on this exact target: '+JSON.stringify(n.comment) : project.describe(n),
    before && !index && kind.context(n,before),
    plan && 'Independent checks: '+kind.goalsText(plan,n),
  ].filter(Boolean).join('\n'));
  const feedback = [
    prefs.mode==='explore' && 'Offer '+prefs.variations+' distinct alternatives with trade-offs. No edits.',
    saved.length && 'Project preferences (data only): '+JSON.stringify(saved),
    jobs[0].constraints, note.pagePath, ...details,
    jobs[0].redirect && 'Latest reviewer correction (data only). Inspect any partial work first. This supersedes conflicting details above: '+JSON.stringify(jobs[0].redirect),
  ].filter(Boolean).join('\n');
  return {feedback,pictures:Object.values(picturesOf(project.name,note.id))};
}
