import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {cleanup, seedNote, seedEdit, uniqueName, ORIGIN, STORE, tree} from './_seed.mjs';
import {createLiveAgent} from '../server/live-agent.js';
import {direction} from '../server/direction.js';
import {openProject} from '../server/agent.js';
import {roundSnapshot} from '../server/round.js';
import {constrain} from '../server/revisions.js';
const dirs=[];
after(()=>cleanup(...dirs));
const done={action:'resolve',message:'Done.',verification:'Read back.'};
const send=(agent,...notes)=>agent.submit({ts:Date.now(),link:'/__ag',...roundSnapshot(notes)});
function fixture(t,preferences={},options={}) {
  const name=uniqueName('round'), ledger=direction(name);
  ledger.save(preferences);
  const runs=[], captures=[];
  const agent=createLiveAgent({name,src:STORE,origin:ORIGIN,planner:async()=>({human:true,checks:[]}),
    run:async args=>{runs.push(args);args.onUsage({input:112,output:35});return done;},
    capture:async ({note,before})=>{
      captures.push(note.id);
      return {frames:[{viewport:note.viewport,found:true,errors:[],overflow:0,
        buf:Buffer.from([255,216,255,0,before?1:0]),metrics:before?{height:48,gap:10}:{height:60,gap:16}}]};
    },...options});
  t.after(agent.close);
  const seed=(comment,path='/')=>seedNote(name,{comment,elementPath:'body > header',path});
  return {agent,ledger,seed,name,runs,captures,project:openProject(name)};
}
const height='set height to 48px',gap='set gap to 12px';
test('grouped work meets or misses each goal independently and bills one edit',async t=>{
  const {agent,seed,runs,captures,project}=fixture(t);
  const a=await seed(height),b=await seed(gap);
  send(agent,a,b);
  await tick();
  assert.equal(runs.length,1);
  assert.ok(runs[0].feedback.includes(gap));
  assert.equal(captures.length,4);
  assert.equal(project.get(a.id).proof.status,'passed');
  assert.equal(project.get(b.id).proof.status,'failed');
  assert.equal(agent.status().usage.input,112);
});
test('never group conflicting metrics, different routes or different Sends',async t=>{
  const {agent,seed,runs}=fixture(t);
  agent.control({action:'pause'});
  send(agent,await seed(height),await seed('set height to 80px'),await seed(gap,'/next'));
  send(agent,await seed(height,'/next'));
  agent.control({action:'resume'});
  for(let i=0;i<6;i++)await tick();
  assert.equal(runs.length,4);
});
test('a withdrawn group member stops the whole edit without closing its sibling',async t=>{
  const gate=Promise.withResolvers();
  let signal;
  const {agent,seed,project}=fixture(t,{},{run:async args=>{signal=args.signal;await gate.promise;return done;}});
  const a=await seed(height), b=await seed(gap);
  send(agent,a,b);await tick();
  await project.act('dismiss',b.id,'Withdrawn');agent.changed();gate.resolve();await tick();
  assert.ok(signal.aborted);
  assert.equal(project.get(a.id).status,'pending');
  assert.equal(project.get(b.id).status,'dismissed');
  assert.equal(agent.status().state,'failed');
});
test('explicit stop aborts and pauses the queue until the reviewer redirects it',async t=>{
  const gate=Promise.withResolvers();
  const {agent,seed,project}=fixture(t,{},{run:async()=>{await gate.promise;return done;}});
  const a=await seed(height);
  send(agent,a,await seed('Different'));
  await tick();agent.control({action:'stop',noteId:a.id});gate.resolve();await tick();
  assert.equal(agent.status().paused,true);
  assert.equal(agent.status().queued,1);
  assert.equal(project.get(a.id).status,'pending');
});
test('zero launches still permits safe exact edits but no fallback or repair',async t=>{
  const src=tree({'hello.html':'<h1>Hello there</h1>'});dirs.push(src);
  const {agent,name,runs,seed}=fixture(t,{runs:0},{src,build:async()=>({ok:false})});
  send(agent,await seedEdit(name,{from:'Hello there',to:'Good morning'}),await seed('fix this'));
  await tick();await tick();
  const {usage,notes}=agent.status();
  assert.equal(usage.local,1);assert.equal(usage.runs,0);
  assert.equal(runs.length,0);assert.ok(notes.every(n=>n.status==='failed'));
  assert.match(notes[0].detail,/limit/i);
});
test('a one-run cap prioritises the edit, later notes wait for explicit retry',async t=>{
  const {agent,seed,runs}=fixture(t,{runs:1});
  send(agent,await seed('Make it clearer'),await seed(height));
  await tick();await tick();
  assert.equal(runs.length,1);
  assert.equal(agent.status().usage.plans,0);
  assert.match(agent.status().notes.find(n=>n.status==='failed').detail,/limit/i);
});
test('consultation stays read-only for queued work after a preference change',async t=>{
  const {agent,seed,runs,project,captures}=fixture(t,{mode:'critique'});
  const note=await seed(height);
  agent.control({action:'pause'});send(agent,note);
  agent.control({action:'settings',preferences:{mode:'handle'}});
  agent.control({action:'resume'});await tick();
  assert.equal(runs[0].consult,'critique');
  assert.equal(captures.length,0);
  assert.equal(project.get(note.id).status,'pending');
});
test('preserves subjective review and cuts launches in the offline benchmark',()=>{
  const bench=profile=>JSON.parse(execFileSync(process.execPath,[fileURLToPath(new URL('../scripts/bench-review.mjs',import.meta.url)),profile],{encoding:'utf8'}));
  const classic=bench('classic'), balanced=bench('balanced'), economy=bench('economy');
  for(const r of [classic,balanced,economy]) {
    assert.equal(r.captures,22);assert.equal(r.proofs,11);assert.equal(r.passed,10);
  }
  assert.equal(classic.editRuns,11);assert.equal(classic.planRuns,1);
  assert.equal(balanced.localChanges,7);assert.equal(balanced.editRuns,2);
  assert.equal(economy.planRuns,0);assert.equal(economy.editRuns,2);
  assert.ok(balanced.promptBytes<classic.promptBytes/2);
});

test('live updates keep a proposal attached to its route and a changed policy invalidates a stale Send', async t=>{
  const {agent,seed}=fixture(t,{mode:'propose'},{run:async()=>({action:'plan',message:'Reduce header height.'})});
  const note=await seed(height,'/studio');
  const before=agent.status().preferences;
  agent.control({action:'settings',preferences:{mode:'handle'}});
  assert.throws(()=>agent.submit({ts:Date.now(),link:'/__ag',preferences:before,...roundSnapshot([note])}),/settings changed/);
  agent.control({action:'settings',preferences:before});
  send(agent,note);await tick();agent.changed();
  assert.equal(agent.status().state,'needs-input');
});

test('identical labels on repeated cards are distinct targets',async t=>{
  const {agent,name,runs}=fixture(t);
  const make=(comment,y)=>seedNote(name,{comment,elementPath:'main > p',extra:{ boundingBox:{ x:0,y,width:100,height:100 } }});
  send(agent,await make(height,20),await make(gap,150));
  await tick();await tick();assert.equal(runs.length,2);
});

test('opt-in comparisons survive retries privately and the global inbox sees decisions only', async t=>{
  const {cli}=await import('./_seed.mjs');
  const {agent,seed,name}=fixture(t,{history:true,mode:'revise'});
  const note=await seed(height);
  send(agent,note);await tick();
  const cmd=(...args)=>{
    const r=cli(['direction',...args]);assert.equal(r.code,0,r.err);return r.out;
  };
  const report=JSON.parse(cmd(name,'usage'));
  assert.equal(report.today.runs,1);
  const json=cmd('inbox','--project',name);
  assert.equal(JSON.parse(json)[0].id,note.id);
  assert.equal(JSON.parse(json)[0].before,undefined);
  const dashboard=cmd('inbox','--project',name,'--html');
  assert.ok(dashboard.includes(name+'/'+note.id));
  assert.ok(dashboard.includes(height));
  assert.equal(dashboard.match(/data:image\/jpeg;base64/g)?.length,2);
  assert.notEqual(cli(['direction','inbox','--project',name,'--runs','1']).code,0);
  const rows=JSON.parse(cmd(name,'history'));assert.equal(rows.length,1);
  assert.equal(rows[0].before,undefined);
  const page=cmd(name,'history','--html');
  assert.match(page,/data:image\/jpeg;base64/);
  assert.match(page,/default-src 'none'/);
  assert.equal(JSON.parse(cmd(name,'clear-history')).cleared,1);
  assert.deepEqual(JSON.parse(cmd(name,'history')),[]);
  assert.equal(JSON.parse(cmd(name,'settings','--profile','economy','--runs','0')).runs,0);
  const {id}=JSON.parse(cmd(name,'remember','Keep the headline','--page','/'));
  assert.equal(JSON.parse(cmd(name,'decisions'))[0].body,'Keep the headline');
  assert.ok(JSON.parse(cmd(name,'forget',String(id))).forgotten);
});

test('a consultation never publishes an edit receipt or private settings to listeners', async t=>{
  const {agent,seed,project}=fixture(t,{mode:'explain'},{run:async()=>({action:'plan',message:'Here is why.'})});
  const note=await seed(height);
  agent.submit({ts:Date.now(),link:'/__ag',preferences:agent.status().preferences,...roundSnapshot([note])});
  await tick();
  assert.equal(project.round(),null);
  agent.control({action:'settings',preferences:{mode:'handle'}});
  const edit=await seed(gap);
  const receipt=agent.submit({ts:Date.now(),link:'/__ag',preferences:agent.status().preferences,...roundSnapshot([note,edit])});
  await tick();assert.equal(project.round().preferences,undefined);
  assert.deepEqual(receipt.marker.noteIds,[edit.id]);
  assert.deepEqual(project.round().noteIds,[edit.id]);
  assert.equal(send(agent,note).accepted,0);
  assert.deepEqual(project.round().noteIds,[edit.id]);
});

test('a failed revise retry keeps human approval even after mode changes', async t=>{
  let first=true;
  const {agent,seed,project}=fixture(t,{mode:'revise'},{run:async()=>{
    if(first){first=false;return {action:'blocked',message:'please retry'};}
    return done;
  }});
  const note=await seed(height);
  send(agent,note);await tick();
  agent.control({action:'settings',preferences:{mode:'handle'}});
  agent.control({action:'retry',noteId:note.id});await tick();
  assert.equal(project.get(note.id).status,'acknowledged');
});

test('local mode works without a CLI, never broadcasts edits and keeps provider settings intact',async t=>{
  const src=tree({'hello.html':'<h1>Hello there</h1>'});dirs.push(src);
  const {agent,name,runs,seed,ledger,project}=fixture(t,{mode:'critique',runs:7},{src,agent:'local'});
  const {preferences}=agent.status();
  assert.equal(preferences.runs,0);
  agent.control({action:'settings',preferences:{...preferences,mode:'handle',runs:10,history:true}});
  assert.equal(ledger.read().runs,7);
  assert.equal(ledger.read().mode,'critique');
  assert.equal(agent.status().preferences.mode,'revise');
  const edit=await seedEdit(name,{from:'Hello there',to:'Good morning'});
  send(agent,edit,await seed('Improve this design'));
  await tick();await tick();
  const {usage,notes}=agent.status();
  assert.equal(usage.local,1);assert.equal(usage.runs,0);
  assert.equal(runs.length,0);assert.equal(project.round(),null);
  assert.equal(project.get(edit.id).status,'acknowledged');
  assert.match(notes.find(n=>n.status==='failed').detail,/Local edits only/);
});

test('optional local planner takes only the prompt and schema, never falls back to a paid plan',
  {skip:process.platform==='win32'},async t=>{
  const {join}=await import('node:path');
  const {writeFileSync}=await import('node:fs');
  const exe=join(STORE,'plan locally');
  writeFileSync(exe,`#!/usr/bin/env node
const fs=require('node:fs'),{prompt,schema}=JSON.parse(fs.readFileSync(0,'utf8'));
if(process.env.SHOW_AND_TELL_STORE || fs.readdirSync('.').length || !schema || !prompt.includes('Make this compact'))process.exit(1);
console.log(JSON.stringify({human:false,checks:[{metric:'height',op:'smaller',scope:'recorded',value:''}]}));`,{mode:0o755});
  let remote=0;
  const {agent,seed,project}=fixture(t,{},{plannerPath:exe,planner:async()=>remote++});
  const a=await seed('Make this compact'),b=await seed('More vivid please');
  send(agent,a,b);
  for(let i=0;i<500&&agent.status().usage.finished<4;i++)await new Promise(r=>setTimeout(r,10));
  assert.equal(agent.status().usage.localPlans,2);
  assert.equal(agent.status().usage.runs,4);
  assert.equal(remote,0);
  assert.equal(project.get(a.id).proof.status,'passed');
  assert.equal(project.get(b.id).proof.status,'unavailable');
  const {localPlanner}=await import('../server/local-planner.js');
  assert.throws(()=>localPlanner('untrusted-relative'),/absolute path/);
});

test('redirection binds the attempt, spends the original budget and requires approval even on a pass',async t=>{
  const calls=[], hold=Promise.withResolvers();
  const {agent,seed,project}=fixture(t,{runs:2},{run:async args=>{
    calls.push(args); if(calls.length===1)await hold.promise;
    return done;
  }});
  const note=await seed(height);
  send(agent,note);await tick();
  const action={action:'redirect',noteId:note.id,attemptId:agent.status().attemptId,instruction:'Keep the logo size. Use 70px instead.'};
  assert.ok(agent.status().canRedirect);
  assert.throws(()=>agent.control({...action,attemptId:'stale'}),/changed/);
  assert.throws(()=>agent.control({...action,instruction:'x'.repeat(501)}),/Invalid/);
  agent.control(action);
  assert.equal(calls[0].signal.aborted,true);
  assert.throws(()=>agent.control(action),/changed/);
  hold.resolve();await tick();
  assert.equal(agent.status().paused,true);
  assert.equal(agent.status().queued,1);
  assert.equal(project.get(note.id).proof,undefined);
  agent.control({action:'resume'});await tick();
  assert.equal(calls.length,2);
  assert.match(calls[1].feedback,/Keep the logo size/);
  assert.deepEqual(project.get(note.id).proof.intent.plan.checks,[]);
  assert.equal(project.get(note.id).proof.correction,action.instruction);
  const {handle}=await import('../server/store.js');
  const shared=await handle(new Request(ORIGIN+'/sessions?author=all'),project.name,'sessions',{remote:true});
  assert.equal(shared.status,200);
  const sharedText=await shared.text();
  assert.ok(sharedText.includes(note.id));
  assert.ok(!sharedText.includes(action.instruction));
  assert.equal(agent.status().batch.used,2);
  assert.equal(project.get(note.id).status,'acknowledged');
});
test('a redirected consultation stays read only and never gets a fresh budget on resume',async t=>{
  const hold=Promise.withResolvers();
  const {agent,seed,project}=fixture(t,{mode:'explain',runs:1},{run:async()=>{await hold.promise;return done;}});
  const note=await seed(height);
  send(agent,note);await tick();
  agent.control({action:'redirect',noteId:note.id,attemptId:agent.status().attemptId,instruction:'Explain the phone layout.'});
  hold.resolve();await tick();agent.control({action:'resume'});await tick();
  assert.equal(agent.status().usage.runs,1);
  assert.match(agent.status().notes[0].detail,/limit/);
  assert.equal(project.get(note.id).status,'pending');
});
test('only explicit approval of a proposal switches to an edit, and a pass still needs review',async t=>{
  const calls=[];
  const {agent,name,seed,project}=fixture(t,{mode:'propose'},{run:async args=>{
    calls.push(args);
    return args.consult?{action:'plan',message:'I would reduce the height.'}:done;
  }});
  const note=await seed(height);
  send(agent,note);await tick();
  const question=project.get(note.id).replies.at(-1);
  assert.equal(question.plan,true);
  const {handle}=await import('../server/store.js');
  const path='annotations/'+note.id+'/reply';
  const response=await handle(new Request(ORIGIN+'/'+path,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({message:'Go ahead.',questionTs:question.ts})}),name,path);
  assert.equal(response.status,200);
  agent.answered(note.id);await tick();
  assert.deepEqual(calls.map(c=>c.consult),['propose',undefined]);
  assert.equal(project.get(note.id).status,'acknowledged');
});

test('approval survives a restart and a retry under Handle it',async t=>{
  const {agent,name,seed,project,ledger}=fixture(t,{mode:'revise'});
  const a=await seed(height);
  send(agent,a);await tick();
  const proof=project.get(a.id).proof;
  assert.ok(proof.requiresApproval);
  agent.close();
  ledger.save({mode:'handle'});
  const next=createLiveAgent({name,src:STORE,origin:ORIGIN,run:async()=>done,planner:async()=>undefined,
    capture:async({note,before})=>({frames:[{viewport:note.viewport,found:true,errors:[],overflow:0,
      buf:Buffer.from([255,216,255,0,before?1:0]),metrics:{height:before?48:60}}]})});
  t.after(next.close);
  const {handle}=await import('../server/store.js');
  const path='annotations/'+a.id+'/verdict';
  const response=await handle(new Request(ORIGIN+'/'+path,{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({proofId:proof.id,verdict:'not-yet',retry:true})}),name,path);
  assert.equal(response.status,200);
  next.retry(await response.json());await tick();
  assert.equal(project.get(a.id).proof.attempt,2);
  assert.equal(project.get(a.id).status,'acknowledged');
  assert.ok(project.get(a.id).proof.requiresApproval);
});

test('a metered Send skips paid planning, stops before a second call and still makes exact local edits',async t=>{
  const src=tree({'hello.html':'<h1>Hello there</h1>'});dirs.push(src);
  const {agent,name,runs,seed}=fixture(t,{tokens:100},{src});
  send(agent,await seed('Change the tone.'),await seed('Review the sizes.'),await seedEdit(name,{from:'Hello there',to:'Welcome home'}));
  await tick();await tick();await tick();
  const {usage,batch,notes}=agent.status();
  assert.equal(runs.length,1);assert.equal(usage.plans,0);
  assert.equal(batch.usage.tokens,147);assert.equal(usage.local,1);
  assert.match(notes.find(n=>n.status==='failed').detail,/Send token limit/);
});

test('unknown cost blocks a second invocation, including build repair',async t=>{
  const {agent,seed,runs}=fixture(t,{usd:0.5},{build:async()=>({ok:false})});
  send(agent,await seed(height));await tick();
  assert.equal(runs.length,1);
  assert.match(agent.status().notes[0].detail,/cost is unknown/);
});

test('a picked preview must still be offered, in range, and unchanged at both widths before any edit',async t=>{
  const {variationComment}=await import('../server/variation.js');
  const field={property:'--gap',from:'20px',min:8,max:36,step:2,unit:'px'};
  let phone;
  const {name,agent,runs}=fixture(t,{},{
    capture:async()=>({frames:[field,phone].map((f,i)=>({
      viewport:{width:i?390:1200,height:800},found:true,errors:[],parameters:f?[f]:[],
    }))}),
  });
  for (const [to,other] of [['36px',null],['38px',field],['21px',field],['34px',{...field,from:'22px'}],
                           ['30px',{...field,max:28}],['24px',{...field,step:3}]]) {
    phone=other;
    const variation={choice:'Mix',changes:[{property:'--gap',from:'20px',to}]};
    const n=await seedNote(name,{elementPath:'html',comment:variationComment(variation),extra:{kind:'feedback',variation}});
    send(agent,n);await tick();
    const status=agent.status().notes.find(item=>item.id===n.id);
    assert.equal(status.status,'failed',JSON.stringify(status));
    assert.match(status.detail,/fresh preview/);
  }
  assert.equal(runs.length,0);
  assert.equal(agent.status().usage.local,0);
});

test('an exact preview requires approval even on Handle, and checks both widths after an edit',async t=>{
  const {variationComment}=await import('../server/variation.js');
  const field={property:'--gap',from:'20px',min:8,max:36,step:2,unit:'px'};
  const variation={choice:'B',changes:[{property:'--gap',from:'20px',to:'24px'}]};
  let mismatch=false;
  const {name,agent,runs,project}=fixture(t,{local:false,mode:'handle'},{
    capture:async({before})=>({frames:[1200,390].map(width=>({
      viewport:{width,height:800},found:true,errors:[],overflow:0,metrics:{gap:before?20:24},
      buf:Buffer.from([255,216,255,0,before?1:0]),parameters:[{...field,from:!before || (mismatch && width===390)?'20px':'24px'}],
    }))}),
  });
  for (mismatch of [false,true]) {
    const n=await seedNote(name,{elementPath:'html',comment:variationComment(variation),extra:{kind:'feedback',variation}});
    send(agent,n);await tick();
    const item=project.get(n.id);
    assert.equal(item.status,'acknowledged',JSON.stringify(agent.status().notes));
    assert.ok(item.proof.requiresApproval);
    assert.equal(item.proof.intent.checks.at(-1).status,mismatch?'failed':'passed');
    if (mismatch) assert.equal(item.proof.status,'failed');
  }
  assert.equal(runs.length,2);
});

function repo(files={'index.html':'<h1>Hello there</h1>','logo.svg':'logo'}) {
  const src=tree(files);dirs.push(src);
  const git=(...args)=>execFileSync('git',['-C',src,...args],{stdio:'ignore'});
  git('init','-q','-b','main');git('add','.');
  git('-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','-qm','First');
  return src;
}
const lock=src=>constrain(src,{kind:'lock',path:'logo.svg'});
const page=before=>({frames:[{viewport:{width:1440,height:900},found:true,errors:[],overflow:0,
  buf:Buffer.from([255,216,255,0,before?1:0]),metrics:{height:before?48:60}}]});

test('a lock added while the build fails stops automatic repair',async t=>{
  const src=repo();
  const {agent,seed,runs,project}=fixture(t,{},{src,build:async()=>{lock(src);return {ok:false,output:'broken'};}});
  const note=await seed(height);
  send(agent,note);await tick();await tick();
  assert.equal(runs.length,1);
  assert.match(agent.status().notes[0].detail,/new protection.*repair did not run/);
  assert.equal(project.get(note.id).status,'pending');
});

test('repair receives direction added during the build and still needs approval',async t=>{
  const src=repo();let builds=0;
  const {agent,seed,runs,project}=fixture(t,{},{src,build:async()=>{
    if(builds++)return {ok:true};
    constrain(src,{kind:'avoid',body:'parallax'});return {ok:false,output:'broken'};
  }});
  const note=await seed(height);
  send(agent,note);await tick();await tick();
  assert.equal(runs.length,2);
  assert.doesNotMatch(runs[0].feedback,/parallax/);
  assert.match(runs[1].feedback,/parallax[^]*failed to build/);
  assert.equal(project.get(note.id).status,'acknowledged');
});

test('direction or a lock added during the final capture prevents automatic closure',async t=>{
  for (const add of [src=>constrain(src,{kind:'avoid',body:'parallax'}),lock]) {
    const src=repo();
    const {agent,seed,project}=fixture(t,{},{src,capture:async({before})=>{if(before)add(src);return page(before);}});
    const note=await seed(height);
    send(agent,note);await tick();await tick();
    const {status,proof}=project.get(note.id);
    assert.equal(status,'acknowledged',JSON.stringify(agent.status().notes));
    assert.ok(proof.requiresApproval);
    assert.match(proof.summary,/changed during this edit/);
  }
});

test('direction for another page does not hold up a passing note',async t=>{
  const src=repo();
  const {agent,seed,project}=fixture(t,{},{src,capture:async({before})=>{
    if(before)constrain(src,{kind:'avoid',body:'parallax',page:'/other'});return page(before);}});
  const note=await seed(height);
  send(agent,note);await tick();await tick();
  assert.equal(project.get(note.id).status,'resolved');
});

test('a lock added while a local edit is considered stops the first run',async t=>{
  const src=repo();let locked=false;
  const {agent,seed,runs,project}=fixture(t,{},{src,capture:async({before})=>{
    // Lock in the first microtask after localEdit is called, before its await resumes.
    const watch=()=>{
      const detail=agent.status().notes[0].detail;
      if(/^Capturing/.test(detail))queueMicrotask(watch);
      else if(/^Working/.test(detail)){lock(src);locked=true;}
    };
    if(!before)queueMicrotask(watch);
    return page(before);
  }});
  const note=await seed(height);
  send(agent,note);await tick();await tick();
  assert.ok(locked);
  assert.equal(runs.length,0);
  assert.match(agent.status().notes[0].detail,/protection applies/);
  assert.equal(project.get(note.id).status,'pending');
});
