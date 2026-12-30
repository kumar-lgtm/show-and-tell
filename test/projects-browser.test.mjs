import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawnSync} from 'node:child_process';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { cleanup, tree } from './_seed.mjs';
import { asset } from '../server/stage.js';
import { benchmark } from '../scripts/bench-projects.mjs';

const page='<h1>Keep me</h1><button onclick="this.hidden=true;document.querySelector(\'p\').hidden=false">Open</button><p hidden>Details</p>';
const root=tree({'index.html':page,'.private.html':'private','second.html':'<p>Same</p><b>Same</b>',
  'overflow.html':'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><p style="width:700px">Wide</p>',
  'tasks.json':JSON.stringify([
    {root:'.',target:'h1',from:'Keep me',to:'Updated',screen:'phone'},
    {root:'.',target:'p',steps:[{click:'button'}],from:'Details'},
    {root:'.',entry:'second.html',target:'b',from:'Same',to:'Other',expectRefusal:true},
    {root:'.',target:'h1',from:'Wrong'},
    {root:'.',entry:'overflow.html',target:'p',screen:'phone'},
  ])});
after(()=>cleanup(root));
test('stage excludes private paths, traversal and links',()=>{
  symlinkSync(join(root,'index.html'),join(root,'link.html'));
  for (const p of ['link.html','../index.html','.private.html','/index.html','index.html/../index.html'])
    assert.throws(()=>asset(root,p));
});
test('project benchmark checks rendered edits and interactions without changing sources',
  {skip:process.env.SHOW_AND_TELL_BROWSER_TESTS!=='1'},async()=>{
    const report=await benchmark(join(root,'tasks.json'));
    assert.deepEqual(report.results.map(r=>r.passed),[true,true,true,false,false],JSON.stringify(report));
    assert.match(report.results[4].error,/"overflow":3\d\d/);
    assert.equal(report.results[0].captures.length,2);
    assert.equal(readFileSync(join(root,'index.html'),'utf8'),page);
  });

test('the requested frame is invalid once the player resumes', {
  skip: process.env.SHOW_AND_TELL_BROWSER_TESTS!=='1' || !!spawnSync('ffmpeg',['-version']).error,
},async t=>{
  const {stage,studioBrowser,playStep,confirmSeek}=await import('../server/stage.js');
  execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','color=blue:s=64x64:r=30:d=3',
    '-c:v','libvpx','-threads','1',join(root,'clip.webm')]);
  const browser=await studioBrowser();t.after(()=>browser.close());
  const {page}=await stage(browser,{root,html:'<video muted src="clip.webm"></video>'});
  const step={seek:1};
  await playStep(page,step);
  await page.evaluate(()=>document.querySelector('video').play());
  await assert.rejects(confirmSeek(page,step),/resumed/);
});

test('hosted timelines confirm arrival and refuse another playhead position',
  {skip:process.env.SHOW_AND_TELL_BROWSER_TESTS!=='1'},async()=>{
    const {stage,studioBrowser,playStep}=await import('../server/stage.js');
    const browser=await studioBrowser();
    try {
      const view=await stage(browser,{root,html:'<p>Opening</p><script>let at=0;window.__player={getTime:()=>at,getDuration:()=>10,seek:t=>{at=Math.floor(t);document.querySelector("p").textContent=at}}</script>'});
      await playStep(view.page,{timeline:3,fps:30});
      assert.equal(await view.page.textContent('p'),'3');
      await assert.rejects(playStep(view.page,{timeline:3.5,fps:30}),/instead/);
      await view.close();
    } finally { await browser.close(); }
  });
