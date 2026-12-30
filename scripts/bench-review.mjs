// No login or network. The real queue and verifier see synthetic browser
// observations. CLI sessions are counted, never billed or called.
import { performance } from 'node:perf_hooks';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate as tick } from 'node:timers/promises';
import { cleanup, seedNote, seedEdit, tree, ORIGIN } from '../test/_seed.mjs';
import { createLiveAgent } from '../server/live-agent.js';
import { editPrompt, planPrompt } from '../server/worker.js';
import { roundSnapshot } from '../server/round.js';
import { openProject } from '../server/agent.js';

const name = 'benchmark';
const labels = ['Read the story', 'Discover the collection', 'Visit our studio', 'Meet the artists'];
const classes = ['lead','price','intro'];
const src = tree({
  'index.html': labels.map(s => '<p>' + s + '</p>').join('\n'),
  'style.css': classes.map(s => '.' + s + ' { font-size: 16px; }').join('\n'),
});
const notes = [], counts = { editRuns: 0, planRuns: 0, promptBytes: 0, captures: 0 };
let agent;
try {
  for (const [i,from] of labels.entries()) notes.push(await seedEdit(name, {
    from, to: from + ' today', element:'p', elementPath: 'main > p:nth-child(' + (i + 1) + ')',
  }));
  for (const c of classes) {
    const selector = '.' + c;
    notes.push(await seedNote(name, { comment: `Tweak: ${selector} font-size 16px → 20px (off scale), rule in style.css ${selector}`, elementPath: selector, extra: { kind:'tweak',
      tweak:{ selector, property:'font-size', from:'16px', to:'20px', ruleSource:{ href:'style.css',selector } } } }));
  }
  for (const comment of ['Set header height to 48px','Set header gap to 12px','Set header width to 850px'])
    notes.push(await seedNote(name,{ comment, element:'header', elementPath:'body > header' }));
  notes.push(await seedNote(name, { path:'/design', comment:'Give this a calmer, more editorial feel.' }));
  const profile = process.argv[2] || 'classic';
  const start = performance.now();
  agent = createLiveAgent({ name, src, origin:ORIGIN, profile, maxDaily:Infinity, daily:{},
    run: async task => {
      counts.editRuns++;
      counts.promptBytes += Buffer.byteLength(editPrompt({ ...task, checks:'browser' }));
      return { action:'resolve', message:'Simulated change', verification:'Simulated worker' };
    },
    planner: async task => {
      counts.planRuns++;
      counts.promptBytes += Buffer.byteLength(planPrompt(task.request,task.target));
      return { human:true, checks:[] };
    },
    capture: async ({before,note}) => {
      counts.captures++;
      return { frames:[{ viewport:note.viewport, found:true, uniqueRule:true, errors:[], overflow:0,
        buf:Buffer.from([255,216,255,0,before ? 1:0]), textMatches:!!before,
        css:{'font-size':before?'20px':'16px'},
        metrics:before ? {height:48,width:850,gap:12} : {height:70,width:940,gap:18} }] };
    },
  });
  agent.submit({ link:'/__ag', ts:Date.now(), ...roundSnapshot(notes) });
  while (agent.status().notes.some(n=>['working','queued'].includes(n.status))) {
    if (performance.now()-start > 10000) throw Error('Queue did not finish');
    await tick();
  }
  const project = openProject(name);
  const text = readFileSync(join(src,'index.html'),'utf8'), css = readFileSync(join(src,'style.css'),'utf8');
  console.log(JSON.stringify({ profile, notes:notes.length, ...counts,
    localChanges:labels.filter(s=>text.includes(s+' today')).length+(css.match(/20px/g)||[]).length,
    proofs:notes.filter(n=>project.get(n.id).proof).length,
    passed:notes.filter(n=>project.get(n.id).proof?.status==='passed').length,
    elapsedMs:Math.round(performance.now()-start) }));
} finally { agent?.close(); cleanup(src); }
