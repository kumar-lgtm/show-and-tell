import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, uniqueName } from './_seed.mjs';
import { direction, settings, dailyLimit } from '../server/direction.js';
after(()=>cleanup());

test('the offline inbox keeps conditions beyond the compact JSON preview',async()=>{
  const {seedNote,cli}=await import('./_seed.mjs');
  const {openProject}=await import('../server/agent.js');
  const name=uniqueName('complete'), project=openProject(name);
  const tails=['Keep the final slide.','Can I change the font?'];
  for (const [i,tail] of tails.entries()) {
    const note=await seedNote(name,{comment:'Read this first '+i});
    await project.act('reply',note.id,'Review this. '.repeat(40)+tail,{plan:i===0});
  }
  const args=['direction','inbox','--project',name];
  const html=cli([...args,'--html']), json=cli(args);
  assert.equal(html.code,0,html.err); assert.equal(json.code,0,json.err);
  assert.deepEqual(JSON.parse(json.out).map(row=>row.detail.length),[400,400]);
  for (const tail of tails) assert.ok(html.out.includes(tail),tail);
});

test('round and daily limits count failures, plans and retries across restarts without guessing costs',()=>{
  const name=uniqueName('spend'), a=direction(name);
  const batch=a.begin(a.save({profile:'economy',runs:2}));
  a.call(batch,'codex','plan',100,3).finish();
  const log=a.call(batch,'claude','edit',500,3);
  log.onUsage({input:30, cached:20, output:5, usd:.06, prompt:'No text belongs here'});
  log.finish();
  assert.throws(()=>a.call(batch,'codex','repair',50,3), /limit/);
  const again=direction(name);
  assert.equal(again.read().runs,2);
  const next=again.begin();
  again.call(next,'codex','repair',50,3);
  assert.throws(()=>again.call(next,'codex','edit',1,3), /limit/);
  again.local(next);
  const usage=again.today();
  assert.equal(usage.runs,3);assert.equal(usage.metered,1);assert.equal(usage.finished,2);
  assert.equal(usage.priced,1);assert.equal(usage.input,30);assert.equal(usage.cached,20);
  assert.equal(usage.local,1);assert.equal(usage.usd,.06);assert.equal(usage.bytes,650);
  assert.doesNotMatch(JSON.stringify(usage),/No text/);
  assert.equal(direction(uniqueName('other')).today().usd,null);
});
test('bounded settings, zero means no CLI and context is opt-in and scoped',()=>{
  assert.equal(dailyLimit('0'),0);
  for (const raw of ['-5','3.5','']) assert.throws(()=>dailyLimit(raw));
  for(const entry of [{profile:'constructor'},{mode:'publish'},{local:'true'},{runs:-2},{runs:1.1},{variations:4}])
    assert.throws(()=>settings(entry));
  const a=direction(uniqueName('memory'));
  assert.throws(()=>a.call(a.begin(settings({runs:0})),'codex','plan',0,Infinity),/limit/);
  a.remember('*','Preserve labels');
  const id=a.remember('/hero','Avoid animation');
  assert.deepEqual(a.relevant('/hero'),['Avoid animation','Preserve labels']);
  assert.deepEqual(a.relevant('/elsewhere'),['Preserve labels']);
  a.forget(id);assert.deepEqual(a.relevant('/hero'),['Preserve labels']);
});

test('per-Send stops check known totals, unknown receipts, local plans and day limits across restarts', async()=>{
  const {dailyUsageLimits}=await import('../server/direction.js');
  const name=uniqueName('stops'), ledger=direction(name);
  const batch=ledger.begin(settings({tokens:100,usd:0.3}));
  const use=(provider,usage)=>{
    const r=ledger.call(batch,provider,'edit',100,20);
    r.onUsage(usage);r.finish();
  };
  use('local-planner',undefined);
  use('claude',{input:5,output:5,usd:0.1});
  use('claude',{input:10,output:5,usd:0.2});
  assert.throws(()=>use('claude'),/USD limit/);
  assert.equal(ledger.forBatch(batch).tokens,25);
  assert.equal(batch.used,3);
  const fresh=direction(name);
  assert.throws(()=>fresh.call(fresh.begin(),'codex','repair',100,20,{tokens:25}),/Daily token limit/);
  const next=fresh.begin(settings({tokens:100}));
  const run=fresh.call(next,'codex','edit',100,20);
  run.onUsage({input:55});run.finish();
  assert.throws(()=>fresh.call(next,'codex','repair',10,20),/incomplete/);
  assert.throws(()=>fresh.call(fresh.begin(),'claude','edit',100,20,{usd:5}),/cost is unknown/);
  assert.equal(fresh.today().tokens,25);
  assert.equal(fresh.today().runs,4);
  assert.equal(fresh.byProvider().find(p=>p.provider==='claude').tokens,25);
  assert.deepEqual(dailyUsageLimits({SHOW_AND_TELL_DAILY_TOKENS:'0',SHOW_AND_TELL_DAILY_USD:'1.20'}),{tokens:0,usd:1.2});
  for(const bad of ['-5','1e4','0.00001','free','']) assert.throws(()=>dailyUsageLimits({SHOW_AND_TELL_DAILY_USD:bad}));
  for(const v of [{tokens:false},{tokens:0.5},{tokens:-1},{usd:Infinity},{usd:-1},{usd:'1'}])assert.throws(()=>settings(v));
});

test('CLI profile changes retain usage stops unless explicitly cleared',async()=>{
  const {cli}=await import('./_seed.mjs'),name=uniqueName('budget-cli');
  const cmd=(...args)=>{
    const r=cli(['direction',name,'settings',...args]);assert.equal(r.code,0,r.err);return JSON.parse(r.out);
  };
  cmd('--tokens','2500','--usd','1.20');
  const next=cmd('--profile','economy');
  assert.equal(next.tokens,2500);assert.equal(next.usd,1.2);
  assert.equal(cmd('--tokens','off').tokens,null);
  assert.equal(cmd('--usd','off').usd,null);
});

test('cost per approval includes failed runs but never fabricates incomplete receipts',()=>{
  const ledger=direction(uniqueName('unit-cost')), batch=ledger.begin();
  assert.equal(ledger.perApproval(0).tokensPerApproval,null);
  assert.equal(ledger.perApproval(1).usdPerApproval,0);
  ledger.call(batch,'local-planner','plan',11,10).finish();
  const edit=ledger.call(batch,'codex','edit',60,10);
  edit.onUsage({input:24,output:12,usd:0.5});
  edit.finish();
  assert.deepEqual(ledger.perApproval(2),{providerRuns:1,accepted:2,usdPerApproval:0.25,tokensPerApproval:18,promptBytesPerApproval:30});
  ledger.call(batch,'codex','edit',40,10).finish();
  assert.deepEqual(ledger.perApproval(1),{providerRuns:2,accepted:1,usdPerApproval:null,tokensPerApproval:null,promptBytesPerApproval:100});
});
