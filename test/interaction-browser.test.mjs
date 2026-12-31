import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { stopPreview } from './_preview.mjs';

test('Record, trim, attach and scrub an interaction after reload', {
  skip:!process.env.SHOW_AND_TELL_BROWSER_TESTS,timeout:40000
},async t=>{
  const { CLI, STORE, cleanup, tree, cli }=await import('./_seed.mjs');
  const { chromium }=createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT||'playwright');
  const root=tree({'index.html':'<!doctype html><h1>Review this motion</h1><button id="toggle"><span>Show card</span></button><input value="Private sample"><script>toggle.onclick=()=>document.body.style.background="pink"</script>'});
  const app=spawn(process.execPath,[CLI,'setup',root],{env:{...process.env,SHOW_AND_TELL_STORE:STORE}});
  const browser=await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM?{executablePath:process.env.SHOW_AND_TELL_CHROMIUM}:{});
  t.after(async()=>{await browser.close();await stopPreview(app);cleanup(root);});
  const url=await new Promise((ok,no)=>{
    let out='';
    app.stdout.on('data',data=>{out+=data;const match=out.match(/Review at\s+(http:\/\/\S+)\n/);if(match)ok(match[1]);});
    app.stderr.on('data',data=>{out+=data;});
    app.on('exit',()=>no(Error(out)));
  });
  const p=await browser.newPage({viewport:{width:1280,height:800}}),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.setDefaultTimeout(4500);
  const button=name=>p.getByRole('button',{name,exact:true});
  await p.goto(url);
  await p.locator('.sat-shell.collapsed').click();
  await button('More tools').click();
  await p.getByRole('menuitem',{name:'Record interaction'}).click();
  await button('Start preview').click();
  await p.waitForTimeout(220);
  await p.locator('#toggle span').click();
  assert.equal(await p.evaluate(()=>document.body.style.background),'pink');
  await p.waitForTimeout(750);
  await button('Stop').click();
  const scrub=p.getByRole('slider',{name:'Review recording'});
  await scrub.fill('1');
  await button('Set start').click();
  await button('Attach to note').click();
  await p.locator('h1').click();
  const field=p.locator('[data-annotation-popup] textarea');
  await field.fill('Tighten the transition');
  const saved = p.waitForResponse(r=>r.url().endsWith('/annotations')&&r.request().method()==='POST');
  const sent = p.waitForResponse(r=>r.url().endsWith('/sequence')&&r.request().method()==='POST');
  await button('Add').click();
  const note=await (await saved).json();
  assert(note.reviewContext.interaction.frames[0].ms>0);
  assert(!JSON.stringify(note.reviewContext.interaction).includes('Private sample'));
  assert.equal((await sent).status(),200);
  const project=await p.evaluate(()=>window.__SAT_PROJECT__);
  const output=cli(['feedback',project,'list','--src',root]);
  assert.equal(output.code,0,output.err);
  assert.match(output.out,/Interaction .*sequence-\d+\.jpg/);
  await p.waitForFunction(()=>!Object.keys(sessionStorage).some(k=>k.startsWith('sat:pending-frames:')));
  await p.reload();
  await p.locator('.sat-shell.collapsed').click();
  await p.locator('[data-review=inbox]').click();
  await p.locator('[data-annotation="'+note.id+'"] summary').filter({hasText:'Interaction'}).click();
  const slider=p.getByRole('slider',{name:'Saved interaction frames'});
  await slider.fill('1');
  await p.waitForFunction(()=>[...document.querySelectorAll('.sk-edit-ui')].some(h=>h.shadowRoot?.querySelector('details[open] small')?.textContent.includes(' s')));
  await p.reload();
  await p.evaluate(()=>{
    document.body.style.cssText='height:240px;overflow:hidden';
    const canvas=document.createElement('canvas');
    canvas.width=320;canvas.height=180;
    canvas.style.cssText='position:fixed;inset:0;width:100%;height:100%;pointer-events:none';
    const ctx=canvas.getContext('2d');
    ctx.fillStyle='rgb(22, 201, 64)';
    ctx.fillRect(0,0,320,180);
    document.body.append(canvas);
  });
  await p.locator('.sat-shell.collapsed').click();
  for(const [name,hidden] of [['Start preview',false],['Record canvas',false],['Record canvas',true]]){
    if(hidden)await p.locator('body > canvas').first().evaluate(el=>el.style.filter='blur(12px)');
    await button('Record interaction').click();
    await button(name).click();
    await p.waitForTimeout(450);await button('Stop').click();
    const tile=p.getByRole('dialog',{name:'Record interaction'}).locator('canvas');
    const pixel=await tile.evaluate(c=>Array.from(c.getContext('2d').getImageData(160,123,1,1).data));
    assert.equal(pixel[1]===201 && pixel[0]===22,name==='Record canvas' && !hidden,name+': '+pixel);
    await p.getByRole('dialog',{name:'Record interaction'}).getByRole('button',{name:'Discard'}).click();
    assert.equal(await p.evaluate(()=>!!window.__SAT_DRAW__?.afterDraw),false);
  }
  assert.deepEqual(errors,[]);
});
