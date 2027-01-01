// Ordinary review (no --game), automatic renderer discovery, in a real browser.
// No fixture or application code reaches into Show & Tell.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';

const model = `
import * as THREE from 'three';
const canvas = document.querySelector('canvas');
const renderer = new THREE.WebGLRenderer({canvas});
renderer.setSize(600, 400);
const scene = new THREE.Scene(), camera = new THREE.OrthographicCamera(-3,3,2,-2,0.1,100);
camera.position.z = 5;
scene.name = 'Workshop';
const group = new THREE.Group(); group.name = 'Desk'; scene.add(group);
const geo = new THREE.BoxGeometry(1,1,1);
const paint = new THREE.MeshBasicMaterial({color: '#996644'}); paint.name = 'Wood';
paint.map = new THREE.DataTexture(new Uint8Array([255,255,255,255]),1,1);
paint.map.name = 'Walnut grain'; paint.map.needsUpdate = true;
const mesh = new THREE.Mesh(geo, paint);
mesh.name = 'Drawer'; mesh.userData = {source:'desk.js:14', reviewId:'furniture/drawer', secret:'never copy this'};
group.add(mesh);
const copies = new THREE.InstancedMesh(geo,paint,2); copies.name='Handles';
copies.setMatrixAt(0, new THREE.Matrix4().makeTranslation(-2,0,0));
copies.setMatrixAt(1, new THREE.Matrix4().makeTranslation(2,0,0));
scene.add(copies);
const back = new THREE.Mesh(geo,paint);
back.position.z = -1; back.name='Back'; scene.add(back);
const transparent = new THREE.Mesh(geo,new THREE.MeshBasicMaterial({transparent:true,opacity:0}));
transparent.position.z = 1; scene.add(transparent);
window.demo = {scene, camera, mesh, group, copies, steps:0};
if (location.pathname==='/merged') {
  scene.clear();
  const geometry = new THREE.BufferGeometry();
  const data = new THREE.PlaneGeometry(.8,.8).toNonIndexed().attributes.position.array;
  geometry.setAttribute('position',new THREE.Float32BufferAttribute([...data,...data],3));
  geometry.setAttribute('partId',new THREE.Float32BufferAttribute([1,1,1,1,1,1,2,2,2,2,2,2],1));
  const material=new THREE.ShaderMaterial({
    vertexShader:'attribute float partId;uniform float shift;void main(){vec3 p=position;p.x+=partId==1.?-1.:1.;p.y+=shift;gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);}',
    fragmentShader:'void main(){gl_FragColor=vec4(1.);}',
    uniforms:{shift:{value:0}},
  });
  demo.parts = new THREE.Mesh(geometry,material);
  demo.parts.name='Panels';
  scene.add(demo.parts);
}
const second = camera.clone();
demo.second = second;
renderer.setAnimationLoop(()=>{
  demo.steps++;
  if (location.pathname !== '/split') return renderer.render(scene,camera);
  renderer.setScissorTest(true);
  for (const [x, eye] of [[0, camera], [300, second]]) {
    renderer.setScissor(x,0,300,400);
    renderer.setViewport(x,0,300,400);
    renderer.render(scene,eye);
  }
});
`;
const page = (body, script = 'loader') => `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
<script src="/review/${script}.js"></script><style>body{margin:0;overflow-x:hidden}canvas{display:block}</style>
${body}`;
const canvas = '<canvas id="view"></canvas><script src="/model.js"></script>';

test('Three.js in Comment', {skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 60000}, async t => {
  const {chromium} = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const {cleanup, uniqueName} = await import('./_seed.mjs');
  const {build} = await import('esbuild');
  const {createReviewApp} = await import('../server/app.js');
  const {openProject} = await import('../server/agent.js');
  const {outputFiles} = await build({stdin:{contents:model,resolveDir:process.cwd()},bundle:true,write:false});
  let app;
  const server = createServer((req,res) => {
    const path = new URL(req.url,'http://x').pathname;
    if(path.startsWith('/review/')) return app.handler(req,res,path.slice(7));
    if(path==='/model.js') { res.writeHead(200,{'Content-Type':'text/javascript'}); return res.end(outputFiles[0].contents); }
    res.writeHead(200,{'Content-Type':'text/html'});
    res.end(path==='/frame' ? page(canvas,'three') : path==='/touch'
      ? page('<div style="overflow:hidden;width:100%"><iframe src="/frame" width="620" height="420" style="transform:scale(.5);transform-origin:0 0;margin:20px;border:0"></iframe></div>')
      : page(canvas));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(async()=>{server.closeAllConnections();await new Promise(resolve=>server.close(resolve));cleanup();});
  const origin = 'http://127.0.0.1:'+server.address().port, name=uniqueName('three');
  app=createReviewApp({name,base:'/review',origins:[origin]});
  const project=openProject(name);
  const browser=await chromium.launch({args:['--enable-unsafe-swiftshader']});
  t.after(()=>browser.close());
  const errors=[];
  async function visit(touch=false, path='/') {
    const p=await browser.newPage(touch ? {viewport:{width:390,height:844},isMobile:true,hasTouch:true} : {});
    p.setDefaultTimeout(6000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(origin+(touch?'/touch':path));
    const f=touch?p.frames()[1]:p;
    await f.waitForFunction(()=>window.demo?.steps>2);
    const open=p.getByRole('button',{name:'Open review toolbar'});
    if(touch) await open.tap(); else await open.click();
    await p.locator('.sat-shell.expanded').waitFor();
    return p;
  }
  const p=await visit(), field=p.locator('.sat-field'), what=p.locator('.sat-what');
  const pins=p.locator('.sat-marker:visible');
  const saved=async(page,comment)=>{
    await page.locator('.sat-field').fill(comment);
    const response=page.waitForResponse(r=>r.url().endsWith('/annotations') && r.request().method()==='POST');
    await page.locator('.sat-primary').click();
    assert.ok((await response).ok());
    return project.items().find(n=>n.comment===comment);
  };
  await p.mouse.move(325,200);
  await p.locator('.sat-object-outline[data-kind=hover] polygon[points]').waitFor({state:'attached'});
  assert.equal(await p.locator('.sat-name').innerText(),'3D object · Drawer');
  await p.mouse.click(325,200);
  assert.equal(await what.innerText(),'3D · Drawer');
  const stopped=await p.evaluate(()=>demo.steps);
  await field.fill('Lighter');
  await field.press('Alt+ArrowUp');assert.equal(await what.innerText(),'3D · Desk');
  await field.press('Alt+ArrowUp');assert.equal(await what.innerText(),'Canvas');
  await p.locator('.sat-pick').click();
  await p.getByRole('option',{name:/Drawer/}).click();
  assert.equal(await field.inputValue(),'Lighter');
  assert.equal(await p.evaluate(()=>demo.steps),stopped);
  await p.getByRole('button',{name:'Material',exact:true}).click();
  assert.match(await p.locator('.sat-context').innerText(),/Wood/);
  await p.getByRole('button',{name:'Texture',exact:true}).click();
  const n=await saved(p,'Lighter');
  assert.equal(n.three.focus,'texture');
  assert.equal(n.three.texture,'Walnut grain');
  assert.equal(n.game,undefined);
  assert.equal(n.point.of,'canvas');
  assert.equal(n.three.id,'furniture/drawer');
  assert.deepEqual(n.three.names,['Desk','Drawer']);
  assert.equal(n.three.color,'#996644');assert.equal(n.three.source,'desk.js:14');
  assert.equal(n.three.material,'Wood');
  assert.ok(Math.abs(n.three.local[0]-.25)<.0001);
  assert.doesNotMatch(JSON.stringify(n),/never copy/);
  await p.waitForFunction(steps=>demo.steps>steps,stopped);
  const at=async(x,y)=>p.waitForFunction(([x,y])=>{
    const r=document.querySelector('.sat-marker:not([hidden])')?.getBoundingClientRect();
    return r && Math.hypot(r.x+r.width/2-x,r.y+r.height/2-y)<2;
  },[x,y]);
  await at(325,200);
  await p.evaluate(()=>{demo.group.position.x=1;demo.camera.position.x=.5;demo.mesh.rotation.z=Math.PI/2;});
  await at(350,175);
  await p.evaluate(()=>demo.mesh.visible=false);
  await pins.waitFor({state:'hidden'});
  await p.evaluate(()=>demo.mesh.visible=true);
  await at(350,175);
  await p.reload();await p.waitForFunction(()=>window.demo?.steps>2);
  if(!await p.locator('.sat-shell.expanded').count()) await p.getByRole('button',{name:'Open review toolbar'}).click();
  await at(325,200);
  await pins.click();assert.equal(await field.inputValue(),'Lighter');
  await p.locator('.sat-cancel').click();
  await p.mouse.click(500,200);
  assert.equal(await what.innerText(),'3D · Handles #2');
  const copy=await saved(p,'Second handle');
  assert.equal(copy.three.instance,1);
  await p.mouse.click(280,50);
  assert.equal(await what.innerText(),'Canvas');
  assert.equal((await saved(p,'Empty space')).three,undefined);
  // An overlay still wins the first click. Its layer menu offers the mesh.
  await p.evaluate(()=>{
    const badge=document.createElement('button');
    badge.textContent='Info';
    badge.style.cssText='position:absolute;left:80px;top:180px;width:40px;height:40px';
    document.body.append(badge);
  });
  await p.mouse.click(100,200);
  await p.locator('.sat-pick').click();
  await p.getByRole('option',{name:/Handles #1/}).click();
  assert.equal(await what.innerText(),'3D · Handles #1');
  await field.fill('Arm');
  await p.keyboard.press('Escape');
  await p.mouse.click(290,210);
  assert.equal(await field.inputValue(),'');
  await p.locator('.sat-cancel').click();
  // Replacing an object with another of the same name and child index
  // must not inherit a pin bound to an explicit ID.
  await p.evaluate(()=>{
    const other=demo.mesh.clone();
    other.userData.reviewId='other';
    demo.group.remove(demo.mesh);demo.group.add(other);
  });
  await p.getByRole('button',{name:/Note .*Lighter/}).waitFor({state:'hidden'});
  await p.close();

  const phone=await visit(true);
  await phone.touchscreen.tap(170,120);
  assert.equal(await phone.locator('.sat-what').innerText(),'3D · Drawer');
  await phone.locator('.sat-pick').tap();
  await phone.getByRole('option',{name:/3D object · Desk/}).tap();
  const group=await saved(phone,'Whole desk');
  assert.equal(group.three.kind,'group');
  assert.deepEqual(group.three.names,['Desk']);
  assert.match(group.elementPath,/iframe.*>>>.*#view/);
  await phone.close();

  // Two cameras can show the same object in different parts of one canvas.
  const split=await visit(false,'/split');
  await split.evaluate(()=>{
    window.unplaced=false;
    new MutationObserver(()=>{
      for(const pin of document.querySelectorAll('.sat-marker:not([hidden])')){
        if(!pin.style.left || !pin.style.top) window.unplaced=true;
      }
    }).observe(document.body,{childList:true,subtree:true});
  });
  for(const [x,side] of [[150,'Left'],[450,'Right']]){
    await split.mouse.click(x,200);
    assert.equal(await split.locator('.sat-what').innerText(),'3D · Drawer');
    const outline=await split.locator('.sat-object-outline[data-kind=target] polygon[points]').boundingBox();
    assert.ok(Math.abs(outline.x+outline.width/2-x)<2,side+' outline follows its view');
    await saved(split,side+' drawer');
  }
  const pinAt=async(side,x)=>split.waitForFunction(([side,x])=>{
    const r=document.querySelector('.sat-marker[aria-label*="'+side+' drawer"]:not([hidden])')?.getBoundingClientRect();
    return r && Math.abs(r.x+r.width/2-x)<2;
  },[side,x]);
  await pinAt('Left',150);
  await pinAt('Right',450);
  await split.evaluate(()=>{demo.second.position.x=1;});
  await pinAt('Right',400);
  await pinAt('Left',150);
  assert.equal(await split.evaluate(()=>window.unplaced),false,'no visible pin before its first projection');
  await split.reload();
  await split.waitForFunction(()=>window.demo?.steps>2);
  if(!await split.locator('.sat-shell.expanded').count()) await split.getByRole('button',{name:'Open review toolbar'}).click();
  await pinAt('Right',450);
  await pinAt('Left',150);
  await split.close();
  // Both panels have identical rest geometry. Only the vertex shader and
  // part IDs distinguish them. The page supplies no review integration.
  const merged=await visit(false,'/merged');
  const ids=[];
  for (const [x,i] of [[200,1],[400,2]]) {
    await merged.mouse.click(x,200);
    assert.equal(await merged.locator('.sat-what').innerText(),'3D · Part '+i);
    const n=await saved(merged,'Panel '+i);
    assert.equal(n.three.kind,'part');
    assert.deepEqual(n.three.names,['Panels','Part '+i]);
    assert.equal(n.three.weights.length,3);
    ids.push(n.three.id);
  }
  assert.notEqual(ids[0],ids[1]);
  const locations=y=>merged.waitForFunction(y=>{
    const pins=[...document.querySelectorAll('.sat-marker:not([hidden])')];
    const boxes=pins.map(e=>e.getBoundingClientRect()).sort((a,b)=>a.x-b.x);
    return boxes.length===2 && boxes.every((r,i)=>Math.hypot(r.x+r.width/2-200*(i+1),r.y+r.height/2-y)<2);
  },y);
  await locations(200);
  await merged.evaluate(()=>{demo.parts.material.uniforms.shift.value=.5;});
  await locations(150);
  await merged.reload();
  await merged.waitForFunction(()=>window.demo?.steps>2);
  if(!await merged.locator('.sat-shell.expanded').count()) await merged.getByRole('button',{name:'Open review toolbar'}).click();
  await locations(200);
  assert.equal(await merged.evaluate(()=>demo.scene.children.length),1);
  await merged.close();
  assert.deepEqual(errors,[]);
});
