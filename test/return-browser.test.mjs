// A real cold launch through the installed CLI, with a fresh store for every run.
// The examples contain no project-specific review code beyond the public view hook.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { cpSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

test('Inbox returns to a saved view and recovers safely when the target has changed', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 75000
}, async t => {
  const { CLI, STORE, cleanup, tree } = await import('./_seed.mjs');
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? {executablePath:process.env.SHOW_AND_TELL_CHROMIUM} : {});
  const root = tree({});
  cpSync(fileURLToPath(new URL('../example/review',import.meta.url)), root, { recursive:true });
  let app, url;
  async function stop() {
    if (app?.exitCode === null && app.signalCode === null) {
      const exit = once(app,'exit');
      app.kill();
      await exit;
    }
  }
  t.after(async () => {
    await browser.close();
    await stop();
    cleanup(root);
  });
  async function launch(...options) {
    app = spawn(process.execPath,[CLI,'setup',root,...options],{ env:{...process.env,SHOW_AND_TELL_STORE:STORE} });
    url = await new Promise((done,fail)=>{
      let out='';
      app.stdout.on('data', chunk => {
        out += chunk;
        const match = out.match(/Review at\s+(http:\/\/\S+)\n/);
        if (match) done(match[1]);
      });
      app.stderr.on('data', chunk => {out+=chunk;});
      app.on('exit',()=>fail(new Error(out)));
    });
  }
  writeFileSync(join(root,'export.html'),`<div data-fig-d="2:1022" data-fig-text style="position:absolute;top:30px;left:20px;width:90px">Contact us</div>
    <div style="position:absolute;left:10px;top:10px;width:300px;height:300px"><img alt="" style="margin-top:200px"></div>`);
  writeFileSync(join(root,'repeat.html'),'<main><article><h2>Apricot</h2><button><span>Edit</span></button></article><article><h2>Pear</h2><button><span>Edit</span></button></article></main>');
  await launch();
  const errors=[];
  async function visit(path) {
    const page = await browser.newPage({viewport:{width:1280,height:800}});
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(7000);
    await page.goto(new URL(path,url).href);
    await page.waitForFunction(()=>!!window.__SAT_REVIEW__);
    return page;
  }
  const popup = '[data-annotation-popup]';
  const bar = '.sat-shell.collapsed';
  const inbox = '[data-review=inbox]';
  const annotation = (p,id) => p.locator('article[data-annotation="'+id+'"]');
  const open = async p => { await p.locator(bar).click(); await p.locator(inbox).click(); };
  const jump = async (p,id) => {
    await open(p);
    await annotation(p,id).getByRole('button',{name:'Jump to location'}).click();
  };
  async function add(p,el) {
    await p.keyboard.press('c');
    await el.click();
    await p.locator(popup+' textarea').fill('Keep this comment');
    const saved = p.waitForResponse(r=>r.request().method()==='POST'&&r.url().endsWith('/annotations'));
    await p.locator(popup).getByText('Add',{exact:true}).click();
    const res=await saved;
    assert.equal(res.ok(),true);
    return res.json();
  }
  const highlight = p => p.locator('.sat-outline[data-kind=target]').first().waitFor();
  await t.test('restore a private page in the host and in an embedded presentation', async ()=>{
    for (const path of ['index.html','frame.html']) {
      const p = await visit(path);
      const doc = path==='index.html' ? p : p.frameLocator('iframe');
      await doc.locator('#next').click();
      const a = await add(p,doc.locator('#heading'));
      await p.reload(); await doc.locator('h1').waitFor();
      assert.equal(await doc.locator('h1').textContent(),'Morning');
      await jump(p,a.id); await highlight(p);
      assert.equal(await doc.locator('h1').textContent(),'Evening');
      await p.close();
    }
  });
  await t.test('recover a tab, then move a stale note without duplicating it',async()=>{
    const p=await visit('story.html');
    await p.getByRole('tab',{name:'Finish'}).click();
    const a=await add(p,p.locator('#two h1'));
    await p.reload(); await jump(p,a.id); await highlight(p);
    assert.equal(await p.locator('#two h1').isVisible(),true);
    await p.reload();
    await p.locator('#two h1').evaluate(el=>{el.textContent='Different item'});
    await jump(p,a.id);
    const row=annotation(p,a.id);
    await row.getByRole('button',{name:'Reattach'}).click();
    await p.locator('#two h1').click();
    const saved=p.waitForResponse(r=>r.request().method()==='PATCH' && r.url().endsWith(a.id));
    await p.getByRole('button',{name:'Move note'}).click();
    const response=await saved;
    assert.ok(response.ok(),await response.text());
    const updated=await response.json();
    assert.equal(updated.id,a.id);
    assert.equal(updated.comment,'Keep this comment');
    assert.match(updated.element,/Different item/);
    const undone=p.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().includes('?undo=apply'));
    await p.getByRole('button',{name:'Undo',exact:true}).click();
    const original=await (await undone).json();
    assert.equal(original.id,a.id);
    assert.equal(original.element,a.element);
    await p.locator(inbox).click();
    await row.waitFor();
    assert.equal(await row.count(),1);
    await p.close();
  });
  await t.test('an empty illustration wrapper over an exported label keeps the design node',async()=>{
    const p=await visit('export.html');
    const item=await add(p,{click:()=>p.mouse.click(54,40)});
    assert.match(item.element,/Contact us/);
    assert.match(item.elementPath,/data-fig-d/);
    await p.reload();await jump(p,item.id);await highlight(p);
    await p.close();
  });
  await t.test('a copied control cannot inherit an unkeyed note when the title changes',async()=>{
    const p=await visit('repeat.html');
    const item=await add(p,p.locator('article span').first());
    assert(item.reviewContext.group,'the parent control is selected');
    assert(item.reviewContext.map?.length);
    const pin=p.locator('[data-kit-note="'+item.id+'"]:visible').first();
    await pin.waitFor();
    await p.locator('article h2').first().evaluate(h=>{h.firstChild.data='Pear';});
    await pin.waitFor({state:'hidden'});
    await p.keyboard.press('Backquote');
    await jump(p,item.id);
    await annotation(p,item.id).getByRole('button',{name:'Reattach'}).waitFor();
    assert.equal(await pin.count(),0);
    await p.close();
  });
  await t.test('a reload keeps an unfinished comment, but Cancel removes it',async()=>{
    const p=await visit('index.html');
    async function start(){
      await p.locator(bar).waitFor(); await p.keyboard.press('c'); await p.locator('#caption').click();
    }
    const field=p.locator(popup+' textarea');
    await start();await field.fill('Still drafting');
    await p.reload();await start();
    assert.equal(await field.inputValue(),'Still drafting');
    await p.locator(popup).getByText('Cancel',{exact:true}).click();
    await p.reload();await start();
    assert.equal(await field.inputValue(),'');
    await p.close();
  });
  await t.test('one click reopens a note on another page after a static preview changes ports', async t => {
    const path = 'second%20page.html?mode=preview&v=2#finish';
    const file = join(root,'second page.html');
    cpSync(join(root,'story.html'), file);
    const old = new URL(url);
    const first = await visit(path);
    await first.getByRole('tab',{name:'Finish'}).click();
    const note = await add(first, first.locator('#two h1'));
    await first.close();
    await stop();

    // Occupy the old port. A jump must never ask its new occupant for the page.
    let requests = 0;
    const other = createServer((req,res) => { requests++; res.writeHead(404); res.end(); });
    other.listen(Number(old.port),old.hostname);
    await once(other,'listening');
    t.after(() => { other.closeAllConnections(); other.close(); });
    // Offline exports may only connect to the toolbar's review server.
    writeFileSync(join(root,'offline.html'), `<!doctype html><html><head>
      <meta http-equiv="Content-Security-Policy" content="connect-src 'none'">
      </head><body>Offline export</body></html>`);
    await launch('--preview-policy');
    assert.notEqual(new URL(url).port,old.port);
    // Missing files should leave the Inbox open with no pending jump.
    renameSync(file, file + '.moved');
    const p = await visit('index.html');
    const here = p.url();
    const pending = () => p.evaluate(() => sessionStorage.getItem('sat-jump:' + window.__SAT_PROJECT__));
    await jump(p,note.id);
    await p.getByText(/Couldn’t find that page in this preview/).waitFor();
    assert.equal(p.url(),here);
    assert.equal(await pending(),null);

    renameSync(file + '.moved', file);
    await annotation(p,note.id).getByRole('button',{name:'Jump to location'}).click();
    await p.waitForURL(new URL(path,url).href);
    await highlight(p);
    assert.equal(await p.locator('#two h1').isVisible(),true);
    assert.equal(await pending(),null);
    await p.close();

    const offline = await visit('offline.html');
    await jump(offline,note.id);
    await offline.waitForURL(new URL(path,url).href);
    await highlight(offline);
    assert.equal(await offline.locator('#two h1').isVisible(),true);
    assert.equal(requests,0);
    await offline.close();
  });
  assert.deepEqual(errors,[]);
});
