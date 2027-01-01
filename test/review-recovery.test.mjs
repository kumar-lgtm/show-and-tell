import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {seedNote,uniqueName,ORIGIN,cleanup,readNote} from './_seed.mjs';
import {handle} from '../server/store.js';
import {locateEditor} from '../toolbar/native/placement.js';
import {compareObjects} from '../toolbar/object-check.js';
import {cleanThree} from '../server/spot.js';
import {passOf} from '../toolbar/three-parts.js';

import {cleanPlayhead} from '../server/playhead.js';
after(()=>cleanup());
test('a frame keeps its number across storage and reloads',()=>{
  for(const fps of [24,30,60,120,240])for(let frame=0;frame<500;frame++){
    const moment=cleanPlayhead({time:frame/fps,fps});
    assert.equal(cleanPlayhead(moment).frame,frame);
  }
});
test('a visual viewport and the toolbar take precedence over the old below-first position',()=>{
  const size={width:312,height:216}, bar={left:800,right:1260,top:680,bottom:740};
  const r={left:710,top:360,right:1110,bottom:500};
  const a=locateEditor(r,{x:885,y:422},size,{width:1280,height:800,top:0,left:0},bar);
  assert.ok(a.top+216<r.top||a.left+312<r.left||a.left>r.right);
  const b=locateEditor(null,{x:220,y:150},{width:350,height:208},{width:390,height:346,left:0,top:122},null,true);
  assert.equal(b.left,20);
  assert.equal(b.top+208,456);
});
test('compare only from the same camera, distinguish shadow passes without storing shader code',()=>{
  const sample={kind:'mesh',way:[1],names:['Cube'],local:[1,0,0],position:[1,2,3],pose:Array(32).fill(0),projection:[1280,800,100,100,200,150],material:'Paper',focus:'material',texture:'https://private.invalid/a'};
  const saved=cleanThree(sample);
  assert.equal(saved.focus,'material');assert.equal(saved.texture,undefined);
  assert.match(compareObjects(saved,{...saved,projection:[1280,800,80,85,240,180]}),/Width \+20%.*Height \+20%.*0, 0 px/);
  assert.match(compareObjects(saved,{...saved,pose:Array(32).fill(100)}),/View changed/);
  const m={material:{side:0,depthWrite:true,blending:1}};
  assert.notEqual(passOf(m),passOf({...m,renderOrder:-1}));
});
test('local undo keeps note identity, is single-use, and cannot replace a later edit',async()=>{
  const project=uniqueName('recover');
  const n=await seedNote(project,{comment:'Original'});
  async function change(method,suffix,body,remote=false){
    const path='annotations/'+n.id;
    const res=await handle(new Request('http://127.0.0.1:55930/__ag/'+path+suffix,{
      method,headers:{Origin:ORIGIN,'Content-Type':'application/json'},body:body&&JSON.stringify(body)
    }),project,path,{remote});
    return {status:res.status,...await res.json(),code:res.status};
  }
  const undo=(undoToken,remote=false)=>change('PATCH','?undo=apply',{undoToken},remote);
  const gone=await change('DELETE','?undo=offer');
  assert.ok(gone.undoToken,JSON.stringify(gone));
  assert.equal((await undo(gone.undoToken,true)).code,403);
  const back=await undo(gone.undoToken);
  assert.equal(back.id,n.id);assert.equal(back.status,'pending');
  assert.equal((await undo(gone.undoToken)).code,409);
  const first=await change('PATCH','',{offerUndo:true,comment:'First change'});
  assert.ok(first.undoToken);
  await change('PATCH','',{comment:'Newer change'});
  assert.equal((await undo(first.undoToken)).code,409);
  assert.equal((await readNote(project,n.id)).comment,'Newer change');
});
