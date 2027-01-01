import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';

const example = `<!doctype html><script src="/review/loader.js"></script>
<style>
body{margin:0}canvas,parts-panel,iframe{display:block;width:300px;height:120px;border:0}
button{width:140px;height:40px}#list{height:60px;overflow:auto}
</style>
<canvas id="art" width="600" height="240"></canvas>
<canvas id="gpu" width="600" height="240"></canvas>
<parts-panel id="panel"></parts-panel>
<iframe title="Off-origin preview" sandbox="allow-scripts" srcdoc="<button onclick='parent.postMessage(42,&quot;*&quot;)'>Go</button>"></iframe>
<div id="list"><div id="pooled" data-row-key="apple"><div><div><div><button id="slot">Review</button></div></div></div></div><p style="height:200px">End</p></div>
<script>
const ctx=art.getContext('2d');
window.steps=0; window.other=0; window.dx=0;
function paint(t) {
  steps++; window.stamp=t;
  ctx.setTransform(2,0,0,2,0,0);
  ctx.clearRect(0,0,300,120);
  ctx.fillStyle='#ef2233'; ctx.fillRect(10+dx,10,60,60);
  ctx.fillStyle='#0345cd'; ctx.beginPath(); ctx.arc(120,40,30,0,Math.PI*2); ctx.fill();
  ctx.fillStyle='#008800'; ctx.fillRect(160,0,30,40); ctx.fillRect(240,0,30,40);
  window.nextFrame=requestAnimationFrame(paint);
}
requestAnimationFrame(paint);
requestAnimationFrame(function unrelated(){ other++; requestAnimationFrame(unrelated); });
window.piece= {id:"engine/lens",label:"Lens",x:40,y:20,width:160,height:100,source:"scene.js:18",privateData:"never send"};
gpu.showAndTellTargets=()=>[piece]; gpu.showAndTellPause=on=>{window.held=on};
const root=panel.attachShadow({mode:'closed'});
root.innerHTML='<button>Secret</button>';
panel.showAndTellTargets=()=>[{id:'knob',label:'Knob',x:0,y:0,width:160,height:80}];
addEventListener('message', e=>{if(e.data===42)window.usedFrame=true});
</script>`;

test('reviewing a drawing, projected parts, isolated frames and virtual rows', {skip:!process.env.SHOW_AND_TELL_BROWSER_TESTS,timeout:60000},async t=>{
  const {chromium}=createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT||'playwright');
  const {cleanup,uniqueName}=await import('./_seed.mjs');
  const {createReviewApp}=await import('../server/app.js');
  const {openProject}=await import('../server/agent.js');
  let app;
  const server=createServer((req,res)=>{
    const path=new URL(req.url,'http://localhost').pathname;
    if(path.startsWith('/review/'))return app.handler(req,res,path.slice(7));
    res.writeHead(200,{'Content-Type':'text/html'});res.end(example);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  t.after(()=>{server.closeAllConnections();server.close();cleanup();});
  const origin='http://127.0.0.1:'+server.address().port,name=uniqueName('surfaces');
  app=createReviewApp({name,base:'/review',origins:[origin]});
  const db=openProject(name),b=await chromium.launch();
  t.after(()=>b.close());
  const p=await b.newPage({viewport:{width:1000,height:820}});
  const errors=[];p.on('pageerror',err=>errors.push(err.message));p.setDefaultTimeout(5000);
  await p.goto(origin);await p.waitForFunction(()=>window.steps>2);
  await p.getByRole('button',{name:'Open review toolbar'}).click();
  await p.locator('.sat-shell.expanded').waitFor();
  const what=p.locator('.sat-what'), field=p.locator('.sat-field');
  const cancel=()=>p.locator('.sat-cancel').click();
  async function save(text){
    await field.fill(text);
    const posted=p.waitForResponse(r=>r.url().endsWith('/annotations')&&r.request().method()==='POST');
    await p.locator('.sat-primary').click();
    assert.ok((await posted).ok());
    return db.items().find(n=>n.comment===text);
  }
  async function position(note,x,y){
    await p.waitForFunction(([id,x,y])=>{
      const el=document.querySelector('[data-kit-note="'+id+'"]');
      if(!el||el.hidden||getComputedStyle(el).visibility==='hidden')return false;
      const r=el.getBoundingClientRect();
      return Math.hypot(r.x+r.width/2-x,r.y+r.height/2-y)<2;
    },[note.id,x,y]);
  }
  const ticks=()=>p.evaluate(()=>[steps,other,stamp]);
  await p.mouse.click(40,40);
  assert.equal(await what.innerText(),'2D · Rectangle');
  const [count,extra,stamp]=await ticks();
  await p.waitForTimeout(220);
  assert.equal((await ticks())[0],count);
  assert.ok((await ticks())[1]>extra);
  const rect=await save('Red block');
  assert.equal(rect.surface.color,'#ef2233');
  assert.deepEqual(rect.surface.local,[.5,.5]);
  await p.waitForFunction(n=>steps>n,count);
  // The page's clock is the real one: a time behind performance.now() slows every tween from here on.
  assert.ok(await p.evaluate(()=>performance.now()-window.stamp<200));
  assert.ok((await ticks())[2]>stamp);
  await position(rect,40,40);
  await p.evaluate(()=>{window.dx=20;});
  await position(rect,60,40);
  await p.mouse.click(120,40);assert.equal(await what.innerText(),'2D · Ellipse');await cancel();
  await p.mouse.click(148,12);assert.equal(await what.innerText(),'Canvas');await cancel();
  await p.mouse.click(170,20);assert.equal(await what.innerText(),'Canvas');await cancel();
  await p.mouse.click(60,155);assert.equal(await what.innerText(),'Part · Lens');
  assert.equal(await p.evaluate(()=>held),true);
  await field.fill('Shade');await field.press('Alt+ArrowUp');assert.equal(await what.innerText(),'Canvas');
  await field.press('Alt+ArrowDown');assert.equal(await field.inputValue(),'Shade');
  const lens=await save('Lens edit');
  assert.equal(lens.surface.id,'engine/lens');assert.equal(lens.surface.source,'scene.js:18');
  assert.doesNotMatch(JSON.stringify(lens),/never send/);
  assert.equal(await p.evaluate(()=>held),false);
  await p.evaluate(()=>{piece.x+=120;});await position(lens,120,155);
  await p.evaluate(()=>{piece.visible=false;});
  await p.locator('[data-kit-note="'+lens.id+'"]').waitFor({state:'hidden'});
  await p.evaluate(()=>{piece.visible=true;piece.points=[[40,120],[120,20],[200,120]];});
  await p.mouse.click(27,135);assert.equal(await what.innerText(),'Canvas');await cancel();
  await p.mouse.click(75,172);assert.equal(await what.innerText(),'Part · Lens');
  const points=await p.locator('.sat-object-outline[data-kind=target] polygon').getAttribute('points');
  assert.equal(points.split(' ').length,3);await cancel();
  await p.mouse.click(45,266);assert.equal(await what.innerText(),'Part · Knob');
  const knob=await save('Inside component');assert.equal(knob.surface.id,'knob');
  assert.doesNotMatch(JSON.stringify(knob),/Secret/);
  await position(knob,45,266);
  await p.mouse.click(76,400);
  assert.equal(await what.innerText(),'Off-origin preview');
  const frame=await save('Frame issue');assert.equal(frame.surface.kind,'frame');
  await position(frame,76,400);
  assert.equal(await p.evaluate(()=>!!window.usedFrame),false);
  await p.locator('#slot').click();
  const row=await save('Apple row');assert.match(row.elementPath,/data-row-key=apple/);
  const pin=p.locator('[data-kit-note="'+row.id+'"]');
  await pin.waitFor({state:'visible'});
  await p.evaluate(()=>{pooled.dataset.rowKey='pear';});await pin.waitFor({state:'hidden'});
  await p.evaluate(()=>{pooled.dataset.rowKey='apple';});await pin.waitFor({state:'visible'});
  await p.evaluate(()=>{list.scrollTop=100;});await pin.waitFor({state:'hidden'});
  await p.evaluate(()=>{list.scrollTop=0;});await pin.waitFor({state:'visible'});
  const pause=async()=>{await p.locator('[data-review=more]').click();await p.getByRole('menuitem',{name:'Pause animations'}).click();};
  await pause();
  const stopped=(await ticks())[0];
  await p.waitForTimeout(150);assert.equal((await ticks())[0],stopped);
  await p.mouse.click(120,40);await cancel();
  await p.waitForTimeout(80);assert.equal((await ticks())[0],stopped);
  await pause();await p.waitForFunction(n=>steps>n,stopped);
  await p.locator('[data-review=page]:visible').click();
  await p.frameLocator('iframe').locator('button').click();await p.waitForFunction(()=>window.usedFrame);
  assert.deepEqual(errors,[]);
});
