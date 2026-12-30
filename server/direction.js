// Server-side only. Preferences and counters deliberately live outside the
// browser's mirrored KV namespace. Never put a prompt, path or transcript in usage.
import { randomUUID } from 'node:crypto';
import { openDb } from './store.js';

import { profiles, modes } from './review-profiles.js';
const invalid = () => { throw Object.assign(new Error('Invalid review settings.'), {status:422}); };
export function settings({ profile = 'balanced', mode = 'handle', ...input } = {}) {
  if (!Object.hasOwn(profiles,profile) || typeof profile !== 'string' || !modes.includes(mode)) invalid();
  const out = { profile, mode, history:false, tokens:null, usd:null, ...profiles[profile] };
  for (const [k,v] of Object.entries(input)) {
    if (['local','group','planner','repair','history'].includes(k) && typeof v === 'boolean') out[k] = v;
    else if (k === 'runs' && Number.isSafeInteger(v) && v >= 0 && v <= 1000) out.runs = v;
    else if (k === 'tokens' && (v===null || (Number.isSafeInteger(v) && v>=0 && v<=1e12))) out.tokens = v;
    else if (k === 'usd' && (v===null || (typeof v==='number' && v>=0 && v<=1e6 && Math.round(v*10000)/10000===v))) out.usd = v;
    else if (k === 'variations' && Number.isSafeInteger(v) && v >= 1 && v <= 3) out.variations = v;
    else invalid();
  }
  return out;
}
const day = () => new Date().toISOString().slice(0,10);
const totals = `COUNT(*) AS runs, SUM(kind='plan') AS plans, SUM(provider='local-planner') AS localPlans, SUM(kind='repair') AS repairs,
  SUM(input) AS input, SUM(output) AS output, SUM(cached) AS cached, SUM(usd) AS usd, SUM(input+output) AS tokens,
  COUNT(usd) AS priced, SUM(bytes) AS bytes, COUNT(input+output) AS metered,
  SUM(ended-at) AS elapsedMs, COUNT(ended) AS finished`;

// Stops apply between launches. A single run may cross a threshold.
// A provider that omits a receipt cannot be counted as free.
function stop(reason) { throw Object.assign(new Error(reason), {budget:true}); }
function enforce(limits, usage, scope) {
  const remote = usage.runs - (usage.localPlans || 0);
  if (limits.tokens!=null) {
    if (remote>usage.metered) stop(scope+' token usage is incomplete. No further provider runs.');
    if ((usage.tokens || 0)>=limits.tokens) stop(scope+' token limit reached.');
  }
  if (limits.usd!=null) {
    if (remote>usage.priced) stop(scope+' cost is unknown. No further provider runs.');
    if ((usage.usd || 0)+1e-10>=limits.usd) stop(scope+' USD limit reached.');
  }
}
export function dailyUsageLimits(env=process.env) {
  const read=(key,pattern)=>{
    const raw=env['SHOW_AND_TELL_DAILY_'+key];
    if (raw===undefined) return null;
    if (!pattern.test(raw)) throw new Error('Invalid SHOW_AND_TELL_DAILY_'+key);
    return Number(raw);
  };
  const {tokens,usd}=settings({tokens:read('TOKENS',/^\d+$/),usd:read('USD',/^\d+(?:\.\d{1,4})?$/)});
  return {tokens,usd};
}

export function direction(name) {
  const db = openDb(name);
  db.exec(`CREATE TABLE IF NOT EXISTS review_settings (id INTEGER PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS review_runs (
      id INTEGER PRIMARY KEY, day TEXT NOT NULL, batch TEXT NOT NULL, provider TEXT NOT NULL,
      kind TEXT NOT NULL, at INTEGER NOT NULL, ended INTEGER, bytes INTEGER NOT NULL,
      input INTEGER, output INTEGER, cached INTEGER, usd REAL);
    CREATE INDEX IF NOT EXISTS by_review_day ON review_runs(day);
    CREATE INDEX IF NOT EXISTS by_review_batch ON review_runs(batch);
    CREATE TABLE IF NOT EXISTS studio_approvals (id INTEGER PRIMARY KEY, day TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS review_local (day TEXT PRIMARY KEY, edits INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS review_decisions (id INTEGER PRIMARY KEY, scope TEXT, body TEXT NOT NULL);
  `);
  function read() {
    const row = db.prepare('SELECT value FROM review_settings WHERE id=1').get();
    return settings(row ? JSON.parse(row.value) : undefined);
  }
  function save(values) {
    const value = settings(values);
    db.prepare('INSERT OR REPLACE INTO review_settings VALUES (1,?)').run(JSON.stringify(value));
    return value;
  }
  function today(date=day()) {
    const a = db.prepare('SELECT '+totals+' FROM review_runs WHERE day=?').get(date);
    a.local = db.prepare('SELECT edits FROM review_local WHERE day=?').get(date)?.edits || 0;
    return a;
  }
  // Include unsuccessful launches and retries. A missing receipt must never
  // imply free work. Local planning has no remote token or billing receipt.
  function approved() {
    db.prepare('INSERT INTO studio_approvals(day) VALUES (?)').run(day());
  }
  function perApproval(accepted) {
    accepted+=db.prepare('SELECT COUNT(*) AS n FROM studio_approvals').get().n;
    const usage=db.prepare('SELECT '+totals+" FROM review_runs WHERE provider!='local-planner'").get();
    const rate=(sum,count)=>accepted && count===usage.runs ? (sum??0)/accepted : null;
    return {providerRuns:usage.runs, accepted,
      usdPerApproval:rate(usage.usd,usage.priced),tokensPerApproval:rate(usage.tokens,usage.metered),
      promptBytesPerApproval:rate(usage.bytes,usage.runs)};
  }
  const byProvider = () => db.prepare('SELECT provider, '+totals+' FROM review_runs WHERE day=? GROUP BY provider ORDER BY provider').all(day());
  const forBatch = batch => db.prepare('SELECT '+totals+' FROM review_runs WHERE batch=?').get(batch.id);
  function begin(prefs = read()) {
    return { id:randomUUID(), prefs:settings(prefs), used:0, local:0 };
  }
  // Studio and the live worker can share a daily limit. Reserve atomically,
  // including the read of previous usage, before starting the process.
  // A timeout or a crash still costs one run. A new Send cannot reset the day.
  function call(...args) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const receipt=reserve(...args);
      db.exec('COMMIT');
      return receipt;
    } catch(e) { db.exec('ROLLBACK'); throw e; }
  }
  function reserve(batch, provider, kind, bytes, maxDaily, daily={}) {
    const at = Date.now();
    const date=new Date(at).toISOString().slice(0,10), total=today(date);
    if (batch.used >= batch.prefs.runs || total.runs >= maxDaily)
      stop('Run limit reached. Review usage before retrying.');
    enforce(daily,total,'Daily');
    if (batch.prefs.tokens!=null || batch.prefs.usd!=null) enforce(batch.prefs,forBatch(batch),'Send');
    const {lastInsertRowid:id} = db.prepare(
      'INSERT INTO review_runs(day,batch,provider,kind,at,bytes) VALUES (?,?,?,?,?,?)')
      .run(date,batch.id,provider,kind,at,bytes);
    batch.used++;
    let usage;
    return {
      onUsage: data => { usage = data; },
      finish() {
        const field = k => {
          const n = usage?.[k];
          return Number.isFinite(n) && n >= 0 && (k === 'usd' || Number.isSafeInteger(n)) ? n : null;
        };
        db.prepare('UPDATE review_runs SET ended=?,input=?,output=?,cached=?,usd=? WHERE id=?')
          .run(Date.now(),field('input'),field('output'),field('cached'),field('usd'),id);
      },
    };
  }
  function local(batch) {
    batch.local++;
    db.prepare('INSERT INTO review_local VALUES (?,1) ON CONFLICT(day) DO UPDATE SET edits=edits+1').run(day());
  }
  // Only preferences deliberately saved for this project are sent to workers.
  function remember(scope, body) {
    if (typeof scope !== 'string' || scope.length>300 || !scope || typeof body !== 'string'
      || !body.trim() || body.length>320) invalid();
    return db.prepare('INSERT INTO review_decisions(scope,body) VALUES (?,?)').run(scope,body.trim()).lastInsertRowid;
  }
  const forget = id => db.prepare('DELETE FROM review_decisions WHERE id=?').run(id).changes;
  const decisions = () => db.prepare('SELECT * FROM review_decisions ORDER BY id DESC').all();
  const relevant = path => db.prepare("SELECT body FROM review_decisions WHERE scope='*' OR scope=? ORDER BY scope=? DESC,id DESC LIMIT 6")
    .all(path || '/',path || '/').map(r=>r.body);
  return { read, save, today, approved, perApproval, forBatch, byProvider, begin, call, local, remember, forget, decisions, relevant };
}

export function dailyLimit(raw = process.env.SHOW_AND_TELL_DAILY_RUNS) {
  if (raw === undefined) return Infinity;
  if (!/^\d+$/.test(raw) || !Number.isSafeInteger(Number(raw))) throw new Error('Set SHOW_AND_TELL_DAILY_RUNS to a nonnegative integer.');
  return Number(raw);
}
