import { freezeScene } from '../server/studio-game.js';
// Run trusted local HTML projects in Chromium. Only the entry is copied for
// editing. Read-only assets stay in place, screenshots stay in memory.
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { localEdit } from '../server/local-edit.js';
import { asset, stage, playStep, studioBrowser, stageLayout, confirmSeek } from '../server/stage.js';

async function exercise(browser, task, dir) {
  const {entry='index.html',screen='desktop',target,steps=[],from,to}=task;
  if ((task.expectRefusal && !to) || !target || !task.root || !Array.isArray(steps) || steps.length>32 ||
      (to!==undefined && (!from || !to || from===to))) throw Error('Invalid target, steps or edit');
  const root=realpathSync(resolve(dir,task.root)), original=asset(root,entry).body;
  const stats=[];
  async function visit(html,expected) {
    const view=await stage(browser,{root,entry,screen,html,game:!!task.game});
    try {
      const {page}=view;
      for (const step of steps) await playStep(page,step);
      const node=page.locator(target);
      await node.waitFor({state:'visible'});
      if (expected!==undefined && await node.textContent()!==expected) throw Error('Unexpected target text');
      const scene=task.game ? await freezeScene(page) : null;
      if (task.three && !scene?.objects.length) throw Error('No Three.js objects found');
      const bytes=(await node.screenshot({type:'jpeg',quality:65})).length;
      await confirmSeek(page,steps.at(-1));
      const {overflow}=await page.evaluate(stageLayout);
      const frame={bytes,overflow,...view.stats(),sceneObjects:scene?.objects.length};
      stats.push(frame);
      if (frame.errors || frame.missing || frame.overflow>(task.maxOverflow??0))
        throw Error('Runtime error, missing asset or overflow '+JSON.stringify(frame));
    } finally { await view.close(); }
  }
  await visit(original,from);
  if (to!==undefined) {
    const tmp=mkdtempSync(join(tmpdir(),'show-bench-'));
    try {
      const path=join(tmp,'index.html');
      writeFileSync(path,original);
      const changed=await localEdit({root:tmp,name:'bench'},{id:'sample',author:'reviewer',status:'pending',
        kind:'edit',elementPath:target,edit:{from,to},comment:'Change to: "'+to+'"'});
      if (task.expectRefusal) {
        if (changed || !readFileSync(path).equals(original)) throw Error('Unsafe edit accepted');
      } else if (!changed) throw Error('Exact local edit refused');
      else await visit(readFileSync(path),to);
    } finally { rmSync(tmp,{recursive:true,force:true}); }
  }
  if (!asset(root,entry).body.equals(original)) throw Error('Entry changed during measurement');
  return {captures:stats,localEdits:Number(to!==undefined && !task.expectRefusal),refused:!!task.expectRefusal,steps:steps.length};
}

export async function benchmark(manifest) {
  const cases=JSON.parse(readFileSync(manifest,'utf8'));
  if (!Array.isArray(cases) || !cases.length) throw Error('Expected an array of benchmark cases');
  const browser=await studioBrowser(), results=[];
  try {
    for (const task of cases) {
      const start=performance.now(), row={name:task.name,screen:task.screen||'desktop'};
      try { Object.assign(row,await exercise(browser,task,dirname(manifest)),{passed:true}); }
      catch(e) { row.passed=false; row.error=e.message.split('\n')[0].slice(0,240); }
      results.push({...row,ms:Math.round(performance.now()-start)});
    }
  } finally { await browser.close(); }
  return {cases:results.length,passed:results.filter(r=>r.passed).length,providerRuns:0,promptBytes:0,results};
}

if (resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  const report=await benchmark(resolve(process.argv[2]||'scripts/projects.json'));
  console.log(JSON.stringify(report,null,2));
  if (report.passed!==report.cases) process.exitCode=1;
}
