import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { decisionInbox } from '../server/decision-inbox.js';

test('offline inbox filters projects, inspects proof and clears a search on a phone', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 30000,
}, async t => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { STORE, cleanup } = await import('./_seed.mjs');
  t.after(() => cleanup());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage({viewport:{width:320,height:720}});
  const problems=[];
  p.on('pageerror',e=>problems.push(e.message));
  p.on('request',r=>{if (/^https?:/.test(r.url())) problems.push(r.url());});
  const before=await p.screenshot({clip:{x:0,y:0,width:120,height:60}});
  await p.setContent('<body style="background:#282040">');
  const after=await p.screenshot({clip:{x:0,y:0,width:120,height:60}});
  const file=join(STORE,'inbox.html');
  writeFileSync(file,decisionInbox([
    {project:'pricing',action:'check',id:'note-1',title:'Make the plan easier to scan',before,after,
      summary:'Verified at phone and desktop widths.',updatedAt:Date.now()},
    {project:'intro',action:'approve plan',id:'note-2',title:'Slow down the headline',detail:'Hold the title for an extra second.'},
    {project:'intro',action:'answer',id:'note-3',detail:'Keep the original voiceover?'}
  ]));
  await p.goto(pathToFileURL(file).href);
  const count=()=>p.locator('#list li:visible').count();
  assert.equal(await count(),3);
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await p.selectOption('#project','intro');
  assert.equal(await count(),2);
  await p.locator('label').filter({hasText:/Approve plan/}).click();
  assert.equal(await count(),1);
  await p.fill('#search','voiceover');
  assert.equal(await count(),0);
  await p.click('#clear');
  await p.fill('#search','DESKTOP scan');
  assert.equal(await count(),1);
  await p.locator('.shot').first().click();
  assert.equal(await p.textContent('#viewer-title'),'Before');
  await p.click('#swap');
  assert.equal(await p.textContent('#viewer-title'),'After');
  await p.waitForFunction(()=>document.querySelector('#viewer img').naturalWidth===120);
  await p.keyboard.press('Escape');
  assert.equal(await p.isVisible('#viewer'),false);
  assert.deepEqual(problems,[]);
});
