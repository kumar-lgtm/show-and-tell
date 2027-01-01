import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { seedNote, tree, cleanup, cli, uniqueName, ORIGIN } from './_seed.mjs';
import { cleanInteraction, interactionLabel } from '../server/interaction.js';
import { controllerBinding } from '../server/setup.js';
import { viewTools } from '../server/view.js';
import { sharedField, handle } from '../server/store.js';
import { rememberLaunch } from '../server/launch.js';
import { openProject } from '../server/agent.js';

const dirs=[];
after(()=>cleanup(...dirs));
const frames=[{ms:100,action:'press'},{ms:600,stop:3}];
test('a local frame sequence contains only bounded time and action fields',()=>{
  assert.deepEqual(cleanInteraction({type:'tab',frames:[{...frames[0],value:'hello'}, {...frames[1],action:'type'}]}),{type:'tab',frames});
  for(const bad of [[],[frames[0]],[...frames].reverse(),[...frames,{ms:600}],[{ms:-1},{ms:2}],
     [...frames,{ms:13000}], [...frames,{ms:615.5}], Array.from({length:13},(_,ms)=>({ms}))])
    assert.equal(cleanInteraction({frames:bad}),undefined);
  assert.equal(interactionLabel({frames}),'Interaction · 0.10–0.60 s');
});
test('local agents receive the interval and shared session responses exclude the entire snapshot',async()=>{
  const name=uniqueName('interval');
  const item=await seedNote(name,{comment:'Check the end',extra:{reviewContext:{interaction:{frames},map:[[0,0,2,3]]}}});
  assert.deepEqual(item.reviewContext.interaction.frames,frames);
  assert.match(openProject(name).describe(item),/Interaction · 0.10–0.60 s · frames unavailable/);
  assert(!JSON.stringify(item,sharedField).includes('reviewContext'));
  const r=await handle(new Request('http://127.0.0.1:55930/__ag/sessions',{headers:{Origin:ORIGIN}}),name,'sessions',{remote:true});
  const data=await r.json();
  assert.equal(data.sessions[0].annotations[0].comment,'Check the end');
  assert(!JSON.stringify(data).includes('reviewContext'));
});
test('a named deck is opt-in, shape checked, bounded, and overridden by the explicit project view',async()=>{
  const tools=viewTools({});
  const doc={body:{dataset:{}},querySelectorAll:()=>[],querySelector:()=>null};
  const win={document:doc,deck:{slides:[1,2,3],currentIndex:1,goTo(i){this.currentIndex=i;}}};
  assert.equal(tools.controller(win),undefined);
  for(const name of ['top','location','foo.bar','x()','constructor','__proto__','a;'])assert.throws(()=>controllerBinding(name));
  win.__SAT_VIEW_CONTROLLER__='deck';
  const hook=tools.controller(win),state=hook.state();
  assert.equal(state.slide,1);
  win.deck.currentIndex=0;
  for(const bad of [{count:2},{slide:4},{method:'reset'},{controller:'other'}])await hook.restore({...state,...bad});
  assert.equal(win.deck.currentIndex,0);
  await hook.restore(state);
  assert.deepEqual(hook.state(),state);
  win.deck.slides.pop();
  assert.equal(hook.state(),undefined);
  const view={state:()=>({slide:1})};
  win.__SHOW_AND_TELL__={view};
  assert.equal(tools.controller(win),view);
});
test('camera deck waits for warm-up and a cancelled Jump cannot move it',async()=>{
  const doc={body:{dataset:{}},querySelectorAll:s=>s.startsWith('section')?[1,2,3]:[],querySelector:()=>({})};
  const d={look:{x:0,y:0,tx:0,ty:0,at:0},k:0,go(n){this.k=n;}};
  const win={document:doc,__bt:d,performance};
  const view=viewTools({}).controller(win);
  assert.equal(view.ready(),false);
  assert.equal(view.state(),undefined);
  const target={slide:2,x:-300,y:150};
  await view.restore(target,()=>false);
  assert.equal(d.k,0);
  d.ready=true;
  assert.equal(view.ready(),true);
  await view.restore({...target,x:1200});
  assert.equal(d.k,0);
  await view.restore(target);
  assert.deepEqual(view.state(),target);
  d.look.tx=0.65;
  assert.deepEqual(view.state(),target,'return to the visible camera, not its next destination');
});
test('setup applies a remembered controller to its preview only and still accepts --entry and --story',()=>{
  const dir=tree({'index.html':'<canvas></canvas>','show.html':'<p>Intro</p>',
    'storybook-static/iframe.html':'<div></div>','storybook-static/index.json':'{"entries":{"a":{"id":"one","type":"story"}}}'});
  dirs.push(dir);
  const plan=(...args)=>cli(['setup',dir,'--check',...args]);
  assert.match(plan('--view-controller','deck').out,/Checking deck/);
  assert.doesNotMatch(plan().out,/Checking deck/);
  rememberLaunch(dir,{controller:'deck'});
  assert.match(plan().out,/Checking deck/);
  assert.doesNotMatch(plan('--fresh').out,/Checking deck/);
  assert.match(plan('--entry','show.html').out,/Entry +show.html/);
  assert.match(plan('--story','one').out,/iframe.html · one/);
  assert.notEqual(plan('--view-controller','wrong.name').code,0);
});
