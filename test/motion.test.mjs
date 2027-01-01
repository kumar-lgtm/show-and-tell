import { test } from 'node:test';
import assert from 'node:assert/strict';
import { holdClocks, releaseClocks } from '../toolbar/motion.js';
import { drawingScript } from '../server/draw-observe.js';
import { cleanSurface, spotRows } from '../server/spot.js';
import { toMarkdown } from '../toolbar/native/markdown.js';

function clock(parent = null, initial = false) {
  let stopped = initial;
  return { parent, paused: (value = stopped) => stopped = value, isActive: () => !stopped };
}

test('a nested GSAP tween shares a hold with its parent and other targets keep moving', () => {
  const root = clock(), group = clock(root), child = clock(group), other = clock(root), alreadyPaused = clock(root, true);
  const target = { parentElement: {}, getRootNode: () => ({}) };
  const gsap = { globalTimeline:root, getTweensOf: nodes => nodes.includes(target) ? [child,alreadyPaused] : [other] };
  const w = { document:{body:target.parentElement}, __SHOW_AND_TELL__:{gsap} };
  const comment = new Set(), pointer = new Set(), page = new Set();
  holdClocks(pointer,w,target); holdClocks(comment,w,target);
  releaseClocks(pointer);
  assert.ok(group.paused() && !other.paused() && !root.paused());
  holdClocks(page,w);
  releaseClocks(comment);
  assert.ok(root.paused() && !group.paused());
  releaseClocks(page);
  assert.ok(!root.paused() && alreadyPaused.paused());
  w.__SHOW_AND_TELL__.timeline = {};
  holdClocks(page,w); assert.equal(root.paused(),false);
});

test('active smooth scrolling, stopped and locked Lenis instances retain their ownership', () => {
  const page = new Set(), note = new Set();
  const lenis = { isStopped:false, isScrolling:'smooth', stop(){this.isStopped=true;}, start(){this.isStopped=false;} };
  const w = {lenis};
  holdClocks(note,w,{}); assert.ok(lenis.isStopped);
  holdClocks(page,w); releaseClocks(note); assert.ok(lenis.isStopped);
  releaseClocks(page); assert.ok(!lenis.isStopped);
  lenis.stop(); holdClocks(page,w); releaseClocks(page); assert.ok(lenis.isStopped);
  lenis.start(); lenis.isLocked=true; holdClocks(page,w); assert.ok(!lenis.isStopped);
});

function fakeWindow() {
  let id=0;
  const queue=new Map();
  const w={HTMLCanvasElement:class {}, GPUCanvasContext:class {getCurrentTexture(){return 1;}},
    requestAnimationFrame(fn){queue.set(++id,fn);return id;},cancelAnimationFrame(n){queue.delete(n);}};
  new Function('window',drawingScript())(w);
  return {w,tick(time) {const batch=[...queue.values()];queue.clear();for(const fn of batch)fn(time);}};
}
test('a held WebGPU callback stops, comes back at the real time, and leaves other frames and cancellations alone', () => {
  const {w,tick}=fakeWindow(), ctx=new w.GPUCanvasContext();
  ctx.canvas={};
  const times=[];
  let id, ui=0;
  function render(t){ctx.getCurrentTexture(); times.push(t); id=w.requestAnimationFrame(render);}
  function other(){ui++;w.requestAnimationFrame(other);}
  w.requestAnimationFrame(render); w.requestAnimationFrame(other); tick(10);
  w.__SAT_DRAW__.hold(ctx.canvas,true);
  tick(20); tick(30); tick(1000);
  assert.equal(ui,4);assert.deepEqual(times,[10]);
  w.__SAT_DRAW__.hold(ctx.canvas,false);tick(1010);
  // As after another tab: a time that lags performance.now() would slow every tween from here on.
  assert.deepEqual(times,[10,1010]);
  w.__SAT_DRAW__.hold(ctx.canvas,true);tick(1020);
  w.__SAT_DRAW__.hold(ctx.canvas,false);
  w.cancelAnimationFrame(id);tick(1030);
  assert.deepEqual(times,[10,1010]);
});

test('an animation that paints multiple canvases and a one-shot callback are never suspended together', () => {
  const {w,tick}=fakeWindow(), a={}, b={};
  let shared=0, once=0;
  function render(){w.__SAT_DRAW__.draw(a);w.__SAT_DRAW__.draw(b);shared++;w.requestAnimationFrame(render);}
  w.requestAnimationFrame(render);tick(10);
  w.__SAT_DRAW__.hold(a,true);w.requestAnimationFrame(()=>once++);tick(20);
  assert.equal(shared,2);assert.equal(once,1);
});

test('only bounded part metadata reaches agent and Markdown output',()=>{
  const part={kind:'part',label:'Dial',id:'control/dial',source:'deck.js:30',local:[.3,.7]};
  assert.deepEqual(cleanSurface({...part,secret:'never',points:[[0,0]]}),part);
  for(const local of [[],[0,1,2],[0,Infinity],[0,-1]]) assert.equal(cleanSurface({...part,local}),undefined);
  const note={surface:part,comment:'Bigger'};
  for(const out of [spotRows(note).flat().join(' '),toMarkdown([note],{detail:'developer'})]){
    assert.match(out,/control\/dial/);
    assert.match(out,/deck.js:30/);
    assert.match(out,/30%, 70%/);
  }
});
