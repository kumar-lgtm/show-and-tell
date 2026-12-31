import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tree, cli, cleanup, STORE } from './_seed.mjs';
import { planSetup, previewPolicy } from '../server/setup.js';
import { previewOrigin, previousLaunch, rememberLaunch } from '../server/launch.js';
const dirs = [];
function project(files) { const dir = tree(files); dirs.push(dir); return dir; }
after(() => cleanup(...dirs));

test('setup distinguishes themes, films, stories, game exports and custom builds without running code', async () => {
  const site = project({'default.hbs':'{{body}}','index.hbs':'hello'});
  assert.equal(planSetup(site).kind,'Ghost');
  const before = readdirSync(STORE);
  assert.match(cli(['setup',site,'--check']).out,/Ghost/);
  assert.deepEqual(readdirSync(STORE),before);
  const film = project({'hyperframes.json':'{}','index.html':'composition','review.html':'<video>'});
  assert.equal(planSetup(film).selected,'review.html');
  assert.equal(planSetup(film,undefined,{entry:'index.html'}).selected,'index.html');
  const book = project({'storybook-static/iframe.html':'story', 'storybook-static/index.json':
    JSON.stringify({entries:{a:{id:'card--one',type:'story'},b:{id:'card--two',type:'story'}}})});
  assert.equal(planSetup(book).storyId,'card--one');
  assert.equal(planSetup(book,undefined,{story:'card--two'}).storyId,'card--two');
  assert.throws(()=>planSetup(book,undefined,{story:'unknown'}),/Choose/);
  const game = project({'dist/a.html':'play','dist/b.html':'score','package.json':'{"dependencies":{"phaser":"3"}}'});
  assert.equal(planSetup(game).mode,'choose');
  assert.equal(planSetup(game,undefined,{entry:'dist/a.html'}).game,true);
  assert.equal(planSetup(game,undefined,{entry:'dist/a.html',game:false}).game,false);
  rememberLaunch(game,{entry:'dist/a.html'});
  assert.match(cli(['setup',game,'--check']).out,/Entry +dist[/]a.html/);
  assert.match(cli(['setup',game,'--check','--fresh']).out,/choose a preview/);
  assert.equal(previousLaunch(film).entry,undefined);
  const custom = project({'package.json':'{"scripts":{"build":"exit 11"}}'});
  assert.equal(planSetup(custom).mode,'build');
  assert.equal(cli(['setup',custom,'--check']).code,0);
  assert.equal(existsSync(join(game,'.show-and-tell')),false);
  assert.equal(readFileSync(join(game,'dist/a.html'),'utf8'),'play');
});

test('setup keeps remembered paths inside the chosen project and refuses bad script options',()=>{
  const a=project({'index.html':'hello'}), b=project({'index.html':'other'});
  for(const entry of ['../index.html',join(b,'index.html'),'.hidden/x.html'])
    assert.throws(()=>planSetup(a,undefined,{entry}),/relative/);
  symlinkSync(join(b,'index.html'),join(a,'other.html'));
  assert.throws(()=>planSetup(a,undefined,{entry:'other.html'}),/inside/);
  assert.equal(cli(['setup',a,'--view','x.txt','--check']).code,2);
  assert.equal(cli(['setup',a,'--game','--no-game','--check']).code,2);
});

test('preview suggestions require a matching framework response, not just an open port',async()=>{
  const calls=[];
  const fetch=async url=>{calls.push(url);return new Response('a different app')};
  assert.equal(await previewOrigin('Ghost','https://example.org',fetch),undefined);
  assert.deepEqual(calls,['http://localhost:2368/']);
  assert.equal(await previewOrigin('Ghost',null,async()=>new Response('<meta name="generator" content="Ghost 5">')),'http://localhost:2368');
  assert.equal(await previewOrigin('Storybook','http://localhost:6009',async()=>Response.json({entries:{a:{type:'story'}}})),'http://localhost:6009');
});

test('local offline preview retains the document policy and only adds the review origin',()=>{
  const page = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; img-src data:; connect-src \'none\'">';
  const out = previewPolicy(page,45001);
  assert.ok(out.includes("default-src 'none'"));
  assert.ok(out.includes("script-src 'unsafe-inline' http://127.0.0.1:45001"));
  assert.ok(out.includes('connect-src http://127.0.0.1:45001'));
  assert.ok(out.includes('img-src data: http://127.0.0.1:45001'));
  assert.throws(()=>previewPolicy(page,'*'));
});
