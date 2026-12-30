import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createRequire} from 'node:module';

test('listener activity UI: real Send, progress, queue, focus, reload affordance and stale/offline state',{
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout:60000,
},async t=>{
  const require=createRequire(import.meta.url);
  const {chromium}=require(process.env.SHOW_AND_TELL_PLAYWRIGHT||'playwright');
  const {cleanup,uniqueName}=await import('./_seed.mjs');
  const {createReviewApp}=await import('../server/app.js');
  const {kvSet}=await import('../server/kv-store.js');
  const {AGENT_WORK_KEY}=await import('../server/agent-work.js');
  const {openProject}=await import('../server/agent.js');
  let app;
  const server=createServer((req,res)=>{
    if(req.url.startsWith('/__review/'))return app.handler(req,res,new URL(req.url,'http://x').pathname.slice(9));
    res.writeHead(200,{'Content-Type':'text/html'});res.end('<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script></head><body><h1>Demo</h1></body></html>');
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const origin=`http://127.0.0.1:${server.address().port}`,name=uniqueName('work-browser');
  app=createReviewApp({name,base:'/__review',origins:[origin],config:{agentWork:true}});
  const browser=await chromium.launch(),page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  t.after(async()=>{await browser.close();server.closeAllConnections();await new Promise(r=>server.close(r));cleanup();});
  const set=(state,message,extra={})=>kvSet(name,AGENT_WORK_KEY,JSON.stringify({state,message,updatedAt:Date.now(),...extra}));
  const api=async(path,body)=>{
    const res=await fetch(`${origin}/__review/${path}`,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});return {res,data:await res.json()};
  };
  const forbidden=await api('__kv',{key:AGENT_WORK_KEY,value:'forged'});assert.equal(forbidden.res.status,422);
  const write=await api('__ag/agent-work',{});assert.equal(write.res.status,405);
  set('listening','Listening for Send to agent.');
  await page.addInitScript(()=>localStorage.setItem('feedback-toolbar-reviewer','BK'));
  await page.goto(origin);await page.waitForFunction(()=>window.__SAT_AGENT_WORK_STATUS__?.state==='listening');
  const inbox=page.locator('[data-review=inbox]');
  const toggle=page.locator('.work-switch');
  const avatar=page.locator('.bub');
  assert.equal(await page.locator('[data-agent-work-ui] .activity').count(),0);
  await page.keyboard.press('Control+Shift+f');
  await inbox.click();
  await avatar.locator('svg[data-art=bub]').waitFor();
  assert.equal(await avatar.getAttribute('data-pose'),'listening');
  assert.equal(await page.locator('[data-sat-toolbar] [data-art=bub]').count(),0);
  const session=(await api('__ag/sessions',{url:`${origin}/`})).data;
  await api(`__ag/sessions/${session.id}/annotations`,{id:crypto.randomUUID(),comment:'Make title blue',reviewer:'BK',element:'h1'});
  await page.evaluate(async()=>{await window.__SAT_REVIEW__.refresh();window.__SAT_REVIEW__.open('inbox');});
  await page.getByRole('button',{name:/^Send( \d+| to agent)$/}).click();
  // Send persists its marker asynchronously after committing drafts: wait for it.
  const project=openProject(name);for(let i=0;i<40&&!project.round()?.ts;i++)await page.waitForTimeout(50);assert.ok(project.round()?.ts,'real button persists the Send marker');
  assert.equal(project.round().noteIds.length,1,'Send freezes the submitted server IDs');
  set('working','Updating the title.',{queued:true});await page.evaluate(()=>window.__SAT_AGENT_WORK__.check());
  await inbox.click();await toggle.click();await page.getByText('Your next round is queued. One agent works at a time.',{exact:true}).waitFor();
  const close=page.getByRole('button',{name:'Close review panel'});await close.focus();
  await page.evaluate(()=>window.__SAT_AGENT_WORK__.check());assert.equal(await close.evaluate(n=>n.getRootNode().activeElement===n),true,'heartbeat does not replace focused controls');
  assert.equal(await avatar.getAttribute('data-pose'),'working');
  // Hold an old heartbeat until a newer refresh is waiting. The newer caller
  // must see the completion before its promise resolves.
  await page.evaluate(async () => {
    const original = window.fetch;
    const held = new Promise(done => { window.releaseHeartbeat = done; });
    let started;
    const waiting = new Promise(done => { started = done; });
    window.fetch = async function (...args) {
      if (!String(args[0]).endsWith('/agent-work')) return original.apply(this, args);
      window.fetch = original;
      const response = await original.apply(this, args);
      started();
      await held;
      return response;
    };
    void window.__SAT_AGENT_WORK__.check();
    await waiting;
  });
  set('complete','Changes ready. Reload the preview to review them.');
  await page.evaluate(async () => {
    const fresh = window.__SAT_AGENT_WORK__.check();
    window.releaseHeartbeat();
    await fresh;
  });
  assert.equal(await page.getByRole('button',{name:'Reload preview',exact:true}).isVisible(),true);
  // Optional structured progress and results render as lists; plain text stays the fallback.
  set('working','Updating the title.',{steps:[{label:'Read notes',state:'done'},{label:'Edit index.html',state:'active'},{label:'Resolve notes',state:'pending'}]});await page.evaluate(()=>window.__SAT_AGENT_WORK__.check());
  const dialog=page.getByRole('region',{name:'Agent activity'});
  assert.equal(await dialog.getByText('Edit index.html',{exact:true}).isVisible(),true);
  assert.equal(await page.locator('.agent-label').textContent(),'Step 2 of 3');
  set('complete','Changes ready.',{changes:[{noteId:'a',summary:'Title is blue',status:'resolved'},{noteId:'b',summary:'Which heading?',status:'needs-input'}]});await page.evaluate(()=>window.__SAT_AGENT_WORK__.check());
  assert.equal(await dialog.getByText('What changed',{exact:true}).isVisible(),true);
  assert.equal(await dialog.getByText('Needs your input',{exact:true}).isVisible(),true);
  assert.equal(await dialog.getByText('Progress',{exact:true}).isVisible(),false,'absent steps hide the progress list');
  // Reloading would end a voice recording: it waits until the reviewer stops.
  await page.evaluate(()=>{window.__SAT_VOICE_RECORDING__=true;window.__SAT_VOICE_KIND__='session';document.dispatchEvent(new CustomEvent('show-and-tell:voice-capture',{detail:{active:true,kind:'session'}}));});
  assert.equal(await page.getByRole('button',{name:'Reload preview',exact:true}).isDisabled(),true);
  await page.evaluate(()=>{window.__SAT_VOICE_RECORDING__=false;document.dispatchEvent(new CustomEvent('show-and-tell:voice-capture',{detail:{active:false}}));});
  assert.equal(await page.getByRole('button',{name:'Reload preview',exact:true}).isDisabled(),false);
  await page.evaluate(()=>{window.savedTweak=window.__SAT_TWEAK__;window.__SAT_TWEAK__={count:1};});
  await page.getByRole('button',{name:'Reload preview',exact:true}).click();
  await dialog.getByText(/Save or discard your tweak/i).waitFor();
  await page.evaluate(()=>{window.__SAT_TWEAK__=window.savedTweak;});
  await close.focus();await page.keyboard.press('Escape');
  assert.equal(await dialog.isVisible(),false);
  assert.equal(await inbox.evaluate(n=>document.activeElement===n),true,'Escape returns focus to Inbox');
  set('working','old work',{updatedAt:Date.now()-16000});await page.evaluate(()=>window.__SAT_AGENT_WORK__.check());
  assert.equal(await page.evaluate(()=>window.__SAT_AGENT_WORK_STATUS__.state),'offline');
  // Said once: not "Agent offline: Local agent listener is offline."
  const said=await inbox.getAttribute('aria-label');
  assert.match(said,/offline/i);assert.doesNotMatch(said,/offline.*offline/is,said);
  const barTip=await page.evaluate(()=>document.querySelector('[data-review=inbox]')?.dataset.tip||'');
  assert.doesNotMatch(barTip,/offline.*offline/is,barTip);
  await inbox.click();
  assert.equal(await avatar.getAttribute('data-pose'),'asleep');
  await toggle.click();
  assert.equal(await dialog.isVisible(), true);
  await page.getByRole('button',{name:'Back to inbox'}).click();
  assert.equal(await dialog.isVisible(), false);
  assert.equal(await toggle.evaluate(n=>n.getRootNode().activeElement===n),true);
  await close.click();
  await page.setViewportSize({width:1280,height:820});
  await page.locator('[data-mode=edit]').click();
  await inbox.click();await toggle.click();
  await page.keyboard.press('Escape');
  assert.equal(await inbox.evaluate(n=>document.activeElement===n),true,'Activity returns to Inbox even with Edit text active');
  await page.locator('[data-mode=edit]').click();
  await page.setViewportSize({width:320,height:620});
  await page.emulateMedia({reducedMotion:'reduce'});
  set('working','Editing the page.');
  await page.evaluate(()=>window.__SAT_AGENT_WORK__.check());
  await inbox.click();await toggle.click();
  assert.equal(await avatar.evaluate(n=>getComputedStyle(n).animationName),'none');
  assert.equal(await toggle.evaluate(n=>n.offsetHeight>=44 && n.closest('.hd').scrollWidth<=n.closest('.hd').clientWidth), true);
  assert.deepEqual(errors,[]);
});
