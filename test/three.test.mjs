import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { cleanThree, spotRows } from '../server/spot.js';
import { threeAt } from '../toolbar/three.js';
import { toMarkdown } from '../toolbar/native/markdown.js';

function fixture() {
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
  scene.name = 'Atelier';
  const canvas = { localName:'canvas', ownerDocument:{}, showAndTellThree:()=>({scene, camera}) };
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({color:0x224466}));
  mesh.name='Switch'; mesh.userData.source='src/panel.js:72';
  scene.add(mesh);
  camera.position.z=4;
  camera.updateMatrixWorld();
  scene.updateMatrixWorld();
  return {canvas,scene,mesh,camera};
}
const centre = {x:50, y:50};

test('3D handoff is bounded plain data and keeps its source and the hit', () => {
  const {canvas,mesh}=fixture();
  mesh.userData.reviewId='panel/switch';
  mesh.userData.extra='unrelated';
  const [{three}]=threeAt(canvas,centre);
  assert.deepEqual(three.local,[0,0,.5]);
  assert.deepEqual(three.position,[0,0,.5]);
  const clean=cleanThree({...three, source:'src/panel.js:72\n', userData:mesh.userData});
  assert.deepEqual(clean,three);
  assert.equal(cleanThree({...three,local:[1,2,Infinity]}),undefined);
  assert.equal(cleanThree({...three,way:[-1]}),undefined);
  assert.deepEqual(cleanThree({...three,view:[.25,.5]}).view,[.25,.5]);
  assert.equal(cleanThree({...three,view:[2,0]}).view,undefined);
  assert.equal(cleanThree({...three,triangle:[0,1,2],weights:[1,1,1]}).triangle,undefined);
  const note={comment:'Brighter',three};
  for (const output of [spotRows(note).flat().join(' '),toMarkdown([note],{detail:'developer'})]) {
    assert.match(output,/panel\/switch/);
    assert.match(output,/src\/panel.js:72/);
    assert.match(output,/#224466/);
    assert.doesNotMatch(output,/unrelated/);
  }
});

test('duplicate names and unnamed meshes get a runtime identity, never just an index', () => {
  const {canvas,mesh,scene}=fixture();
  assert.equal(threeAt(canvas,centre)[0].three.session,undefined);
  const copy=mesh.clone();copy.position.x=3;scene.add(copy);scene.updateMatrixWorld();
  assert.equal(threeAt(canvas,centre)[0].three.session,mesh.uuid);
  mesh.name='';
  assert.equal(threeAt(canvas,centre)[0].three.session,mesh.uuid);
  mesh.visible=false;
  assert.deepEqual(threeAt(canvas,centre),[]);
});

test('an unavailable adapter, missed geometry or a hit past the far plane falls back to the canvas', () => {
  const {canvas,mesh,camera}=fixture();
  assert.deepEqual(threeAt(canvas,{x:0,y:0}),[]);
  camera.far=1;camera.updateProjectionMatrix();
  assert.deepEqual(threeAt(canvas,centre),[]);
  mesh.visible=false;
  canvas.showAndTellThree=()=>{throw Error('scene rebuilding');};
  assert.deepEqual(threeAt(canvas,centre),[]);
});
