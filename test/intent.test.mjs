import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { STORE, ORIGIN, cleanup, seedNote, uniqueName } from './_seed.mjs';
import { handle } from '../server/store.js';
import { planIntent, evaluateIntent } from '../server/intent.js';
import { judge } from '../server/verdict.js';
import { cleanReplay } from '../server/replay.js';
import { planWithCodex } from '../server/codex.js';

after(() => cleanup());
const frame = (width, metrics) => ({ viewport: { width }, found: true, metrics });
const screens = (overrides = {}, desktop = 'desktop') => ({
  frames:[frame(390, {height:72, controls:'same', touch:44, clipped:0, ...overrides}), frame(1280,{ layout:desktop })],
});
const noCall = () => { throw Error('No planning pass expected'); };

test('the acceptance criteria distinguish compactness, controls, clipping, and the untouched layout', async () => {
  const note = {comment:'Make the navigation more compact on mobile'};
  const plan = await planIntent(note,noCall);
  assert.deepEqual(plan.checks.map(c=>[c.metric,c.scope]),[['height','mobile'],['layout','desktop']]);
  const verify = (change,desktop,prior) => evaluateIntent(plan,note,screens(),screens(change,desktop),prior);
  const misses = result => result.checks.filter(c=>c.status === 'failed').map(c=>c.label);
  assert.deepEqual(misses(verify({height:52})),[]);
  assert.deepEqual(misses(verify({color:'red'})),['Mobile · Height']);
  assert.deepEqual(misses(verify({height:30, clipped:1})),['Mobile · Clipping']);
  assert.deepEqual(misses(verify({height:52, touch:32, controls:'different'},'changed')),
    ['Mobile · Controls','Mobile · Smallest control','Desktop · Layout']);
  const first = verify({height:52,touch:30});
  const retry = evaluateIntent(plan,note,screens({height:52,touch:30}),screens({height:54,touch:40}),{intent:first});
  assert.deepEqual(misses(retry),['Mobile · Smallest control']);
  const missing = evaluateIntent(plan,note,{frames:[{found:false,viewport:{width:390}}]},screens());
  assert.deepEqual(misses(verify({height:52},'desktop',{intent:missing})),[]);
  assert.equal(verify({height:52},'desktop',{intent:missing}).human,false);
});

test('exact text, min/max, line height and actual tweak CSS are evaluated locally', async () => {
  for (const [comment, metric, op] of [['Set line height to 24px','lineHeight','equals'],
    ['Set min width to 375px','width','min'],['Set maximum height to 32px','height','max'],
    ['Set the font size to 16px','fontSize','equals'],['Shorten this label','characters','smaller']]) {
    const plan = await planIntent({comment},noCall);
    assert.equal(plan.checks[0]?.metric,metric,comment);
    assert.equal(plan.checks[0]?.op,op);
  }
  for (const note of [{edit:{to:'New'}},{copy:{to:'New'}},{tweak:{property:'padding',to:'4px 8px'}}]) {
    const plan = await planIntent(note,noCall);
    for (const matches of [true,false]) {
      const after = screens();
      Object.assign(after.frames[0],{textMatches:matches,css:{padding:matches?'4px 8px':'12px'}});
      assert.equal(evaluateIntent(plan,note,screens(),after).checks[0].status,matches?'passed':'failed');
    }
  }
});

test('an independent read-only translation runs in a fresh directory with only the request', async () => {
  const executable = join(STORE,'intent-planner');
  writeFileSync(executable, `#!/usr/bin/env node
const fs = require('node:fs'), args = process.argv;
const input = fs.readFileSync(0, 'utf8');
const schema = JSON.parse(fs.readFileSync(args[args.indexOf('--output-schema')+1]));
if (!args.includes('read-only') || !args.includes('--ephemeral') || args.includes('workspace-write') ||
    !input.includes('at least 18px') || input.includes('private.test') || input.includes('secret') ||
    !schema.properties.checks || !process.cwd().includes('show-and-tell-codex-')) process.exit(1);
fs.writeFileSync(args[args.indexOf('--output-last-message')+1],JSON.stringify({
  checks:[{metric:'fontSize',op:'min',scope:'recorded',value:'18'}],human:false
}));
`,{mode:0o755});
  const original = process.env.SHOW_AND_TELL_CODEX;
  process.env.SHOW_AND_TELL_CODEX = executable;
  try {
    const note = {comment:'The label needs to be at least 18px',page:'http://private.test',reviewContext:{style:{color:'secret'}}};
    const plan = await planIntent(note,planWithCodex,new AbortController().signal);
    assert.equal(plan.human,false);
    assert.equal(plan.checks[0].metric,'fontSize');
    const retry = await planIntent({...note,proof:{intent:{plan},revision:0},reopenedAt:1,
      replies:[{from:'reviewer',message:'Reopened: not right yet.',reopen:true}]},noCall);
    assert.deepEqual(retry,plan);
  } finally {
    if (original === undefined) delete process.env.SHOW_AND_TELL_CODEX;
    else process.env.SHOW_AND_TELL_CODEX = original;
  }
});

test('unsupported plans, invented thresholds and ambiguous notes always need human review', async () => {
  const check = {metric:'fontSize',op:'min',scope:'recorded',value:'18'};
  for (const invalid of [check,{...check,metric:'execute'}, {...check,op:'smaller',value:'script'},
    {...check,metric:'layout',op:'same',value:''}]) {
    const plan = await planIntent({comment:'Fix the heading'},async()=>({human:false,checks:[invalid]}));
    assert.equal(plan.human,true);
  }
  assert.ok((await planIntent({comment:'Do magic'},async()=>{throw Error('unavailable');})).human);
  assert.ok((await planIntent({comment:'Premium look',replies:[{from:'reviewer',message:'x'.repeat(5000)}]},noCall)).human);
});

test('replay strips arbitrary fields, refuses bad paths, and stays removed after an old client re-syncs', async () => {
  const step = {key:'01234abc',kind:'expand',on:true};
  const replay = {steps:[{...step,url:'https://private.test',selector:'#delete',text:'private input'}]};
  assert.deepEqual(cleanReplay(replay),{steps:[step]});
  for (const raw of [{steps:Array(7).fill(step)},{steps:[step,{...step,kind:'submit'}]},
    {steps:[{...step,key:'arbitrary script'}]},{steps:[{...step,on:'true'}]}])
    assert.deepEqual(cleanReplay(raw),{incomplete:true,steps:[]});
  const name = uniqueName('remove-steps');
  const extra = {id:'same-client',reviewer:'A',reviewContext:{replay,dark:true}};
  const note = await seedNote(name,{comment:'Heading',extra});
  assert.deepEqual(note.reviewContext.replay,{steps:[step]});
  const path = 'annotations/'+note.id;
  const remove = (reviewer,expectedUpdatedAt) => handle(new Request(ORIGIN+'/'+path,{
    method:'PATCH',body:JSON.stringify({reviewer,removeReplay:true,expectedUpdatedAt}),
  }),name,path);
  assert.equal((await remove('B',note.updatedAt)).status,403);
  assert.equal((await remove('A',0)).status,409);
  const response = await remove('A',note.updatedAt);
  assert.equal(response.status,200);
  assert.ok((await response.json()).revisedAt);
  assert.deepEqual((await seedNote(name,{comment:'Heading',extra})).reviewContext,{dark:true});
});

const seen = (fontSize, paint = 'ink', more = {}) => ({ frames: [{ viewport: { width: 1280, height: 800 }, found: true, errors: [], overflow: 0, twins: ['a'], self: 'h1|Title', own: 'h1|Title', spot: 'a', peers: [],
  label: 'Title', content: 'Title', box: [0, 0, fontSize, 9], buf: Buffer.from('b' + fontSize + paint), target: Buffer.from('t' + fontSize), boxes: [],
  metrics: { fontSize, layout: 'x' }, others: [{ key: 'p|Hello|0', tag: 'p', paint, shape: 's' }], ...more }] });
const bigger = { human: false, checks: [{ metric: 'fontSize', op: 'larger', scope: 'recorded', value: '' }] };

test('damage from one attempt stays in view on the retry, once', () => {
  const first = judge(bigger, {}, seen(40), seen(50, 'red'));
  assert.equal(first.status, 'unavailable');
  assert.match(first.summary, /1 paragraph restyled/);
  const second = judge(bigger, {}, seen(50, 'red'), seen(56, 'red'), first);
  assert.equal(second.status, 'unavailable');
  assert.match(second.summary, /Last attempt: Also 1 paragraph restyled/);
  const third = judge(bigger, {}, seen(56, 'red'), seen(60, 'red'), second);
  assert.equal(third.summary.match(/Last attempt/g).length, 1);
  assert.equal(judge(bigger, {}, seen(40), seen(50)).status, 'passed');
});

test('nothing read from the rest of the page is stored with the result', () => {
  const secret = [{ key: 'p|Private words|0', tag: 'p', paint: 'a', shape: 's' }];
  const proof = JSON.stringify(judge(bigger, {}, seen(40, 'ink', { others: secret, twins: ['Private words'], peers: ['Private words'] }), seen(50, 'ink', { others: [{ ...secret[0], paint: 'b' }] })));
  assert.doesNotMatch(proof, /Private/);
});

test('a goal that was already met is not credited to the edit, except against the first attempt', () => {
  const plan = { human: false, checks: [{ metric: 'fontSize', op: 'equals', scope: 'recorded', value: '50' }] };
  assert.equal(judge(plan, {}, seen(50), seen(50, 'red')).intent.checks[0].status, 'manual');
  const first = judge(plan, {}, seen(40), seen(45));
  assert.equal(first.status, 'failed');
  assert.equal(judge(plan, {}, seen(45), seen(50), first).status, 'passed');
});

test('a reference saved before the newer measurements still matches an untouched layout', () => {
  const plan = { human: false, checks: [...bigger.checks, { metric: 'layout', op: 'same', scope: 'recorded', value: '' }] };
  const prior = { intent: { reference: { 1280: { found: true, metrics: { fontSize: 40, layout: 'x' } } } } };
  const now = seen(50); now.frames[0].metrics.look = 'new';
  assert.equal(evaluateIntent(plan, {}, seen(40), now, prior).checks[1].status, 'passed');
});
