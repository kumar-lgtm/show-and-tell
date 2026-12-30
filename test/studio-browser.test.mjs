import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {cleanup,tree} from './_seed.mjs';
import {studioBrowser} from '../server/stage.js';
import {studio} from '../server/studio.js';
import {validateEdit,editHTML} from '../server/studio-edits.js';

const dir=tree({});
after(()=>cleanup(dir));
process.env.GIT_CONFIG_GLOBAL='/dev/null';
process.env.GIT_CONFIG_NOSYSTEM='1';
const html='<!doctype html><html><head><meta name="viewport" content="width=device-width"><style>body {background:white;color:black}</style></head><body><h1 id="title">Hello</h1><button onclick="this.textContent=\'Clicked\'">Next</button><p id="timing" data-duration="3">Stage</p></body></html>';
function site(name,source=html,extra={}) {
  const src=join(dir,name);
  mkdirSync(src);
  writeFileSync(join(src,'index.html'),source);
  for (const [file,content] of Object.entries(extra)) writeFileSync(join(src,file),content);
  const git=(...args)=>execFileSync('git',['-C',src,...args],{stdio:'ignore'});
  git('init','-q','-b','main');
  git('config','user.name','Test');
  git('config','user.email','test@example.invalid');
  git('add','index.html',...Object.keys(extra));
  git('commit','-qm','Base');
  return src;
}
const change=(property,value,selector='#title')=>({property,value,selector});
test('visual changes reject CSS injection, markup and unbounded selectors',()=>{
  for (const edit of [change('width','2px!important'),change('color','url(data:)'),change('text','<script>'),
    change('text','A','*'),change('text','A','#test,body'),change('data-start','Infinity'),change('order',1)])
    assert.throws(()=>validateEdit(edit));
});
const browserOnly={skip:process.env.SHOW_AND_TELL_BROWSER_TESTS!=='1'};
test('select, generate, compare, annotate, combine and approve only the reviewed commit',browserOnly,async t=>{
  const browser=await studioBrowser(),src=site('visual');
  const app=studio({src,browser});
  t.after(async()=>{await app.close();await browser.close();});
  const read=()=>readFileSync(join(src,'index.html'),'utf8');
  const {head}=await app.handle({action:'state'});
  const compare=(choices,steps=[])=>app.handle({action:'compare',head,choices,steps});
  let {token}=await compare([]);
  const send=(action,name,data={})=>app.handle({action,name,token,...data});
  const pick=await send('select','original',{point:[.02,.04]});
  assert.equal(pick.selector,'#title');
  const {choices}=await send('generate','original',{variants:[[change('text','Welcome')],[change('font-size','28px')]]});
  assert.equal(read(),html);
  const [a,b]=choices;
  ({token}=await compare(choices,[{click:'button'}]));
  assert.equal((await send('select',a.name,{point:[.02,.04]})).text,'Welcome');
  const noted=await send('note',a.name,{body:'Keep this',point:[.02,.04]});
  assert.equal(noted.experiments.find(r=>r.name===a.name).notes[0].steps.length,1);
  const {choices:[combo]}=await send('combine',a.name,{source:b.name,indices:[0]});
  const old=token;
  ({token}=await compare([combo]));
  await assert.rejects(send('approve',combo.name,{token:old}),/expired/);
  await assert.rejects(send('approve',combo.name,{head:combo.head}),/Check/);
  const check=await send('check',combo.name);
  assert.deepEqual(check.checks,[]);
  assert.deepEqual(check.screens,['desktop','phone']);
  await assert.rejects(send('approve',combo.name,{...check.approval,head:a.head}),/Check/);
  assert.equal(read(),html);
  const result=await send('approve',combo.name,check.approval);
  assert.equal(result.approved,combo.head);
  assert.match(read(),/Welcome/);
  assert.match(read(),/font-size: 28px/);
});

test('studio refuses a protected edit, stale source or a regression and disambiguates repeated text',browserOnly,async t=>{
  const browser=await studioBrowser(),src=site('gates'), app=studio({src,browser});
  t.after(async()=>{await app.close();await browser.close();});
  const {head}=await app.handle({action:'state'});
  const compare=choices=>app.handle({action:'compare',choices,steps:[],head});
  const {token}=await compare([]);
  const make=edit=>app.handle({action:'generate',token,name:'original',variants:[[edit]]});
  await app.handle({action:'rule',head,kind:'preserve',body:'Hello',path:'index.html'});
  await assert.rejects(make(change('text','Replace')), /preserved/);
  const a='<section id="a">One</section>',b='<section id="b">Two</section>';
  const slides='<main>'+a+'\n'+b+'</main>';
  assert.equal(await editHTML(browser,slides,[change('slot','2','#a')]),'<main>'+b+'\n'+a+'</main>');
  await assert.rejects(editHTML(browser,slides,[change('slot','2','section:nth-child(1)')]),/unique IDs/);
  await assert.rejects(editHTML(browser,html,[change('border-radius','10001px')]),/supported literal/);
  const repeated=html.replace('Stage','Hello');
  const picked=await editHTML(browser,repeated,[change('text','One & two')]);
  assert.equal(picked,repeated.replace('Hello','One &amp; two'));
  await assert.rejects(editHTML(browser,html.replace('<body>','<body><h1>Hello</h1>'),[change('text','Ambiguous','h1')]),/one element/);
  assert.match(await editHTML(browser,html,[change('data-duration','2.5','#timing')]),/data-duration="2.5"/);
  const {choices}=await app.handle({action:'generate',name:'original',token,
    variants:[[change('color','#ffffff')],[change('color','#000000')]]});
  const res=await compare(choices);
  const report=await app.handle({action:'check',name:choices[0].name,token:res.token});
  assert.match(report.checks.join(' '),/lowContrast/);
  assert.equal(report.approval,undefined);
  const unchanged=await app.handle({action:'check',name:choices[1].name,token:res.token});
  assert.match(unchanged.checks.join(' '),/no measured effect/);
  assert.equal(unchanged.approval,undefined);
  writeFileSync(join(src,'index.html'),html+' ');
  await assert.rejects(compare([]),/uncommitted/);
});

test('private Studio UI supports keyboard-free comparison and approval on a phone width',browserOnly,async t=>{
  const {startStudio}=await import('../server/studio-server.js');
  const src=site('interface');
  const server=await startStudio({src,name:'studio-interface'});
  t.after(()=>server.close());
  const url=new URL(server.url), api=url.origin+'/api';
  for (const [origin,key] of [[url.origin,''],['http://localhost',url.hash.slice(1)]]) {
    const denied=await fetch(api,{method:'POST',headers:{'Content-Type':'application/json',Origin:origin,
      Authorization:'Bearer '+key},body:JSON.stringify({action:'state'})});
    assert.equal(denied.status,403);
  }
  const browser=await studioBrowser();
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.setDefaultTimeout(20000);
  await page.goto(url.href);
  const idle=async()=>page.waitForSelector('body:not([aria-busy])');
  const shot=page.locator('.shot img').first();
  await shot.waitFor();
  await idle();
  await page.locator('#screen').selectOption('phone');
  await idle();
  await shot.click({position:{x:20,y:32}});
  await idle();
  assert.equal(await page.inputValue('#selector'),'#title');
  await page.fill('#value','Welcome | Hello again');
  await page.click('#generate');
  await idle();
  assert.equal(await page.locator('article').count(),3,await page.textContent('#status'));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  await page.click('#check');
  await idle();
  assert.ok(await page.isVisible('#approve'),await page.textContent('#status'));
  page.once('dialog',d=>d.accept());
  await page.click('#approve');
  await idle();
  assert.match(await page.textContent('#status'),/Approved/);
  assert.match(readFileSync(join(src,'index.html'),'utf8'),/Welcome/);
  assert.deepEqual(errors,[]);
});

test('a region guard catches visual drift and an outside agent gets the marked checkpoint only',browserOnly,async t=>{
  const {checkpoint,constrain}=await import('../server/revisions.js');
  const browser=await studioBrowser(),src=site('regions'),app=studio({src,browser});
  t.after(async()=>{await app.close();await browser.close();});
  const {head}=await app.handle({action:'state'});
  const compare=choices=>app.handle({action:'compare',choices,steps:[],head});
  const {token}=await compare([]);
  const {choices}=await app.handle({action:'generate',name:'original',variants:[[change('text','Test')]],token});
  const name=choices[0].name;
  const now=await compare(choices);
  const send=(action,data={})=>app.handle({action,token:now.token,name,...data});
  await send('rule',{head,kind:'region',page:'/',selector:'#title'});
  const report=await send('check');
  assert.match(report.checks.join(' '),/Protected region/);
  await send('select',{point:[.02,.04]});
  await send('note',{point:[.02,.04],body:'Keep title centered'});
  await send('note',{point:[.02,.04],sketch:true,body:'Box'});
  constrain(src,{kind:'avoid',page:'/private',body:'not in handoff'});
  const info=await send('brief');
  assert.equal(info.notes[0].selector,'#title');
  assert.equal(info.notes[1].selector,undefined);
  assert.equal(info.constraints.length,1);
  assert.ok(!JSON.stringify(info).includes(dir));
  writeFileSync(join(src+'-'+name,'index.html'),html.replace('Hello','Revised'));
  const {commit}=checkpoint(src,name,'Refine the heading');
  await assert.rejects(send('check'),/changed/);
  await compare([{name,head:commit}]);
});

test('a stale Studio tab cannot change project rules after a commit or branch switch',async()=>{
  const src=site('stale-rule'), app=studio({src});
  const {head}=await app.handle({action:'state'});
  const lock={action:'rule',kind:'lock',path:'index.html',head};
  const {rules:[{id}]}=await app.handle(lock);
  const git=(...args)=>execFileSync('git',['-C',src,...args],{stdio:'ignore'});
  git('commit','--allow-empty','-qm','Advance');
  await assert.rejects(app.handle({action:'unrule',id,head}),/changed/);
  const fresh=await app.handle({action:'state'});
  git('switch','-qc','other');
  await assert.rejects(app.handle({...lock,head:fresh.head}),/branch changed/);
  git('switch','-q','main');
  assert.deepEqual((await app.handle({action:'state'})).rules.map(r=>r.id),[id]);
});

test('a different document cannot direct an edit to a matching selector in the entry',browserOnly,async t=>{
  const browser=await studioBrowser();
  const src=site('navigation',html.replace('Next</button>','Next</button><a href="about.html">Open</a>'),
    {'about.html':html.replace('Hello','About')});
  const app=studio({src,browser});
  t.after(async()=>{await app.close();await browser.close();});
  const {head}=await app.handle({action:'state'});
  const compare=steps=>app.handle({action:'compare',head,choices:[],steps});
  const {token}=await compare([]);
  await assert.rejects(compare([{click:'a'}]),/entry page/);
  const pick=await app.handle({action:'select',token,name:'original',point:[.02,.04]});
  assert.equal(pick.text,'Hello');
});

test('phone overflow and layout declarations without a rendered effect block approval',browserOnly,async t=>{
  const browser=await studioBrowser();
  const src=site('layout',html.replace('width=device-width','width=device-width,initial-scale=1')
    .replace('</body>','<span id="label">Hi</span></body>'));
  const app=studio({src,browser});
  t.after(async()=>{await app.close();await browser.close();});
  const {head}=await app.handle({action:'state'});
  const compare=choices=>app.handle({action:'compare',head,choices,steps:[]});
  const {token}=await compare([]);
  const {choices}=await app.handle({action:'generate',token,name:'original',
    variants:[[change('width','700px')],[change('gap','32px','body'),change('padding','8px','body')],
      [change('width','220px','#label')]]});
  const after=await compare(choices);
  for (const [i,row] of choices.entries()) {
    const result=await app.handle({action:'check',token:after.token,name:row.name});
    assert.equal(result.approval,undefined);
    assert.match(result.checks.join(' '),i===0?/phone .*overflow/:/no measured effect/);
  }
});

test('phone replay and selection share scaled CSS coordinates and a stable captured target',browserOnly,async t=>{
  const browser=await studioBrowser();
  const src=site('scaled','<!doctype html><style>button{position:absolute;top:0;left:41%;width:17%;height:20%}</style>'+
    '<button id="hit" onclick="this.textContent=1;setTimeout(()=>this.textContent=2,900)">0</button>');
  const app=studio({src,browser});
  t.after(async()=>{await app.close();await browser.close();});
  const {head}=await app.handle({action:'state'}),point=[.5,.1];
  const {token,frames:[{layout}]}=await app.handle({action:'compare',steps:[{point}],head,choices:[],screen:'phone'});
  await new Promise(resolve=>setTimeout(resolve,1050));
  const picked=await app.handle({action:'select',name:'original',point,token});
  assert.equal(picked.text,'1');
  assert.ok(Math.abs(picked.x/layout.width-.41)<.01);
});

test('drag drafts account for prior translation and padding, and replay restores the timing controls',browserOnly,async t=>{
  const {startStudio}=await import('../server/studio-server.js');
  const src=site('drag',html.replace('<h1 id="title">','<h1 id="title" style="translate:40px;width:240px;padding:40px">')
    .replace('</body>','<script>let at=0;window.__player={getTime:()=>at,getDuration:()=>10,seek:t=>{at=t}}</script></body>'));
  const server=await startStudio({src,name:'studio-drag'});
  t.after(()=>server.close());
  const browser=await studioBrowser();
  t.after(()=>browser.close());
  const p=await browser.newPage({viewport:{width:1500,height:980}});
  p.setDefaultTimeout(20000);
  await p.goto(server.url);
  const idle=()=>p.waitForSelector('body:not([aria-busy])');
  const shot=p.locator('.shot').first();
  await shot.waitFor();await idle();
  for (const [tool,expect] of [['move',/translate → 55px 0px/],['resize',/width → 255px/]]) {
    await p.selectOption('#tool',tool);
    await shot.scrollIntoViewIfNeeded();
    const {x,y,width,height}=await shot.boundingBox();
    const mouse=xCSS=>p.mouse.move(x+xCSS*width/1366,y+65*height/850);
    await mouse(110);await p.mouse.down();await mouse(125);await p.mouse.up();
    await idle();
    assert.match(await p.textContent('#draft'),expect,await p.textContent('#status'));
  }
  await p.click('#motion summary');
  await p.selectOption('#player','host');await p.fill('#fps','25');await p.fill('#time','2');
  await p.click('#seek');await idle();
  await p.click('#down');await idle();
  await p.selectOption('#player','media');await p.fill('#fps','30');await p.fill('#time','8');
  await p.click('#undo');await idle();
  assert.equal(await p.inputValue('#player'),'host');
  assert.equal(await p.inputValue('#fps'),'25');
  await p.click('#next');await idle();
  assert.equal(await p.inputValue('#time'),'2.04');
});

test('live Send sees new protection before dispatch even if the change arrives during capture',async t=>{
  const {uniqueName,seedNote,ORIGIN}=await import('./_seed.mjs');
  const {roundSnapshot}=await import('../server/round.js');
  const {createLiveAgent}=await import('../server/live-agent.js');
  const {constrain}=await import('../server/revisions.js');
  const src=site('live'),name=uniqueName('guarded');
  const note=await seedNote(name,{comment:'Set height to 64px'});
  let calls=0;
  const agent=createLiveAgent({src,name,origin:ORIGIN,profile:'economy',
    run:async()=>{calls++;},capture:async()=>{
      constrain(src,{kind:'lock',path:'index.html'});
      return {frames:[{viewport:note.viewport,found:true,errors:[],overflow:0}]};
    }});
  t.after(agent.close);
  agent.submit({link:'/__ag',ts:Date.now(),...roundSnapshot([note])});
  const end=Date.now()+4000;
  while (Date.now()<end && agent.status().state==='working')
    await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,0);
  assert.match(agent.status().notes[0].detail,/New protection/);
});
