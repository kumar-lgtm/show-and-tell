import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const skip = !process.env.SHOW_AND_TELL_BROWSER_TESTS || (!!spawnSync('ffmpeg', ['-version']).error && 'needs ffmpeg');
test('compare offline exports in Chromium, keep review local and reset it on replacement', {skip,timeout:45000}, async t=>{
  const { chromium }=createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { cli, STORE, cleanup }=await import('./_seed.mjs');
  t.after(()=>cleanup());
  const page=join(STORE,'compare.html'), result=cli(['compare']);
  assert.equal(result.code,0,result.err);
  assert.equal(cli(['compare','unwanted']).code,2);
  writeFileSync(page,result.out);
  const browser=await chromium.launch();
  t.after(()=>browser.close());
  const p=await browser.newPage({viewport:{width:1280,height:900}});
  p.setDefaultTimeout(7000);
  const issues=[];
  p.on('pageerror',e=>issues.push(e.message));
  p.on('request',r=>{if (/^https?:/.test(r.url())) issues.push(r.url());});
  p.on('console',m=>{if (m.type()==='error') issues.push(m.text());});
  // Keep the host clipboard untouched.
  await p.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{
    value:{writeText:async text=>{window.copied=text;}},
  }));
  await p.goto(pathToFileURL(page).href);
  const still=await p.screenshot({clip:{x:0,y:0,width:120,height:64}});
  const choose=(key,file)=>p.setInputFiles('#'+key+'-file',file);
  for (const [key,color,duration] of [['a','coral',4],['b','teal',2]]) {
    const film=join(STORE,'take-'+key+'.webm');
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=c='+color+':s=160x96:r=20:d='+duration,
      '-c:v','libvpx','-threads','1','-an',film]);
    await choose(key,film);
  }
  await p.waitForFunction(()=>!document.querySelector('#deck').disabled);
  const times=()=>p.locator('video').evaluateAll(v=>v.map(el=>el.currentTime));
  assert.deepEqual(await p.locator('video').evaluateAll(v=>v.map(el=>el.muted)),[true,true]);
  await p.locator('#seek').press('k');
  await p.waitForFunction(()=>[...document.querySelectorAll('video')].every(el=>!el.paused && el.currentTime>0.15));
  await p.locator('#seek').press('k');
  await p.waitForFunction(()=>[...document.querySelectorAll('video')].every(el=>el.paused && !el.seeking));
  const [a,b]=await times();
  assert.ok(Math.abs(a-b)<0.08);
  for (const key of ['Home','ArrowRight','i']) await p.locator('#seek').press(key);
  await p.waitForFunction(()=>document.querySelector('#marks').textContent.startsWith('In 0.10 s'));
  for (const key of ['Shift+ArrowRight','o']) await p.locator('#seek').press(key);
  await p.waitForFunction(()=>document.querySelector('#marks').textContent.endsWith('out 1.10 s'));
  assert.equal(await p.textContent('#marks'),'In 0.10 s, out 1.10 s');
  await p.waitForFunction(()=>[...document.querySelectorAll('video')].every(el=>!el.seeking && Math.abs(el.currentTime-1.1)<0.05));
  await p.locator('#seek').press('End');
  await p.waitForFunction(()=>document.querySelector('#b-time').textContent.includes('holding'));
  await p.check('#a-layout');
  await p.check('#b-pacing');
  await p.fill('#keep','Leave the approved title alone.');
  await p.locator('#avoid').pressSequentially('quick zooms');
  assert.equal(await p.textContent('#marks'),'In 0.10 s, out 1.10 s');
  assert.ok(await p.isDisabled('#download'));
  await p.check('#reviewed');
  await p.fill('#words','Point to the part you want to change.');
  assert.equal(await p.isChecked('#reviewed'),false);
  await p.fill('#hold','5');
  await p.check('#reviewed');
  await p.click('#copy');
  const [download]=await Promise.all([p.waitForEvent('download'),p.click('#download')]);
  const brief=readFileSync(await download.path(),'utf8');
  assert.equal(brief,await p.textContent('#handoff'));
  assert.equal(brief,await p.evaluate(()=>window.copied));
  assert.match(brief,/at least 5.00 s/);
  assert.match(brief,/Point to the part you want to change/);
  assert.ok(!brief.includes(STORE));
  for (const text of ['take-a.webm','A: Layout','B: Pacing','quick zooms','0.10 s','1.10 s']) assert.ok(brief.includes(text));
  for (const width of [1280,390,320]) {
    await p.setViewportSize({width,height:844});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'width '+width);
    if (process.env.SHOW_AND_TELL_QA_SHOTS) await p.screenshot({path:join(process.env.SHOW_AND_TELL_QA_SHOTS,'compare-'+width+'.png'),fullPage:true});
  }
  await choose('a',{name:'still.png',mimeType:'image/png',buffer:still});
  await p.waitForFunction(()=>document.querySelector('#a-time').textContent==='Still');
  assert.equal(await p.isChecked('#reviewed'),false);
  assert.equal(await p.isDisabled('#download'),true);
  await choose('b',{name:'alternate.png',mimeType:'image/png',buffer:still});
  await p.waitForFunction(()=>document.querySelector('#deck').hidden);
  assert.doesNotMatch(await p.textContent('#handoff'),/Pacing|Marked part/);
  assert.deepEqual(issues,[]);
});

test('ordinal frame comparison decodes the correct pictures and refuses missing frames',{skip,timeout:30000},async t=>{
  const {chromium}=createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const {cli,tree,cleanup}=await import('./_seed.mjs');
  const dir=tree({});
  t.after(()=>cleanup(dir));
  const video=join(dir,'cut<test>.webm'),page=join(dir,'pair.html');
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=red:s=64x64:d=1:r=1',
    '-f','lavfi','-i','color=blue:s=64x64:d=1:r=1','-filter_complex','[0:v][1:v]concat=n=2:v=1:a=0',
    '-c:v','libvpx','-threads','1','-r','1',video]);
  const result=cli(['compare','--frame','0,1',video,video]);
  assert.equal(result.code,0,result.err);
  assert.ok(!result.out.includes(dir) && !result.out.includes('<test>'));
  assert.notEqual(cli(['compare','--frame','2',video,video]).code,0);
  writeFileSync(page,result.out);
  const browser=await chromium.launch();t.after(()=>browser.close());
  const p=await browser.newPage();await p.goto(pathToFileURL(page).href);
  await p.waitForFunction(()=>document.querySelector('#a-time').textContent==='Still' && document.querySelector('#b-time').textContent==='Still');
  const [red,blue]=await p.locator('.stage img').evaluateAll(nodes=>nodes.map(img=>{
    const ctx=document.createElement('canvas').getContext('2d');
    ctx.drawImage(img,0,0);return [...ctx.getImageData(10,10,1,1).data];
  }));
  assert.ok(red[0]>200 && red[2]<40 && blue[0]<40 && blue[2]>200);
});
