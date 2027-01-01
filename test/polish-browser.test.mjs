// What a whole-product review of 0.8.2 found on real kinds of page: dialogs, apps
// that scroll inside a panel, sites that swap <body>, and words that got lost.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/polish-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const head = '<meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script>';
const PAGES = {
  '/': '<h1 id="headline">Pricing</h1><p id="lede">Two plans.</p><button id="cta" style="padding:12px">Start free trial</button><div style="height:1400px"></div>',
  '/native': `<p>Page</p><dialog id="d" style="transform:translate(0,40px);overflow:hidden"><p id="in">Invoice details</p><input id="field"><button onclick="this.closest('dialog').close()">Done</button></dialog>
    <script>d.addEventListener('click',e=>{const r=d.getBoundingClientRect();if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)d.close();});d.showModal()</script>`,
  // A focus trap as the usual libraries write it: on the document, one in capture and one not.
  '/trap': `<div id="modal" role="dialog" style="padding:40px;background:#eee"><p id="in">Invite your team</p><input id="field"></div>
    <script>const inside=e=>modal.contains(e.target);field.focus();
    document.addEventListener('focusin',e=>{if(!inside(e))field.focus();});document.addEventListener('focusin',e=>{if(!inside(e)){e.stopImmediatePropagation();field.focus();}},true);
    document.addEventListener('pointerdown',e=>{if(!inside(e))modal.hidden=true;});document.addEventListener('focusout',e=>{if(e.relatedTarget&&!modal.contains(e.relatedTarget))field.focus();});</script>`,
  '/shell': `<style>html,body{height:100%;margin:0}body{display:flex;flex-direction:column}header{height:60px}main{flex:1;overflow:auto}</style><header>App</header><main>${Array.from({ length: 30 }, (_, i) => `<p class="row" id="r${i}" style="height:80px;margin:0">Row ${i}</p>`).join('')}</main>`,
  '/tabs': '<div id="one"><p id="a">First tab</p></div><div id="two" hidden><p id="b">Second tab</p></div>',
  '/cards': `<main>${['One', 'Two', 'Three', 'Four'].map((n) => `<div class="card"><h3>${n}</h3><p class="stock">In stock</p></div>`).join('')}</main>`,
  '/break': '<h1 id="t">Fresh coffee</h1><p id="link">Read the <a href="/docs" target="_blank" data-x="1">docs</a> first</p>',
  '/ok': '<style>:root{--ink:oklch(0.2 0.02 260);--sky:oklch(0.8 0.1 230)}#t{color:var(--ink)}#avatar{width:40px;height:40px;border-radius:50%;background:#ccc}#box{border-radius:16px 16px 0 0;padding:10px 20px 30px}</style><h1 id="t">Colour</h1><div id="avatar">A</div><div id="box">Box</div>',
  '/slide': '<div id="knob" style="width:200px;height:30px;background:#ccc"></div><script>window.dragging=false;knob.onmousedown=()=>{dragging=true;};document.addEventListener("mouseup",()=>{dragging=false;});</script>',
  '/radix': '<div role="dialog" style="pointer-events:auto"><p id="in">Invite your team</p></div><script>document.body.style.pointerEvents="none"</script>',
  '/shadow': `<style>html,body{height:100%;margin:0}body{display:flex;flex-direction:column}header{height:60px}main{flex:1;overflow:auto}</style><header>App</header><main><x-list></x-list></main><script>const s=document.querySelector('x-list').attachShadow({mode:'open'});s.innerHTML=Array.from({length:30},(_,i)=>'<p id="r'+i+'" style="height:80px;margin:0">Row '+i+'</p>').join('');</script>`,
  '/wrapped': '<h1 id="t">Build<br>faster websites</h1><p id="w">Made for\n   <strong>small</strong> teams\n   everywhere</p><p id="v">Read the <a href="/docs" id="z" data-x="1" target="_blank">docs</a> first</p>',
  '/late': '<div id="pad" style="--s:12px;padding:var(--s)">Padded</div><script>setTimeout(()=>{const b=document.createElement("button");b.id="late";b.style.cssText="";b.textContent="Later";document.body.append(b);window.came=true;},700)</script>',
  '/form': '<dialog id="d"><p id="in">Invoice</p><input id="field"></dialog><script>window.sent=0;window.heard=[];d.addEventListener("keydown",e=>{heard.push(e.key);if(e.key==="Enter")sent++;});for(const t of ["input","change"])d.addEventListener(t,()=>heard.push(t));d.showModal()</script>',
  '/inline': '<div style="display:contents;overflow:hidden"><p id="a">Inside contents</p></div><a style="overflow:hidden;position:relative">link<b id="b" style="position:absolute;top:60px;left:0;width:120px">Placed</b></a><p class="lede">The same sentence</p>',
  '/tabs2': '<nav><button id="tab">Overview</button></nav><main><h2 id="" class="title">Overview</h2><p>Text</p></main>',
  '/menu': `<div id="menu" role="menu" style="padding:30px"><div role="menuitem" tabindex="0" id="item">Rename</div></div><script>item.focus();document.addEventListener('focusin',e=>{if(!menu.contains(e.target))item.focus();});document.addEventListener('focusout',e=>{if(e.relatedTarget&&!menu.contains(e.relatedTarget))item.focus();});</script>`,
  '/checks': '<h1 style="color:#111">Title</h1><div style="height:22px;overflow:hidden;width:300px"><p style="margin:0;line-height:22px;color:#111">One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen</p></div><div style="height:1500px"></div><div style="position:relative;height:200px"><img alt="" style="position:absolute;inset:0;width:100%;height:200px" src="data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%2210%22 height=%2210%22%3E%3Crect width=%2210%22 height=%2210%22/%3E%3C/svg%3E"><p id="over" style="position:relative;color:#fff">White on a photo</p></div>',
};

const req = createRequire(import.meta.url);
test('findings from the 0.8.2 review', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 110000, concurrency: 4 }, async (t) => {
  const pw = req(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle: build } = await import('../toolbar/build.mjs'), { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js'), { openProject } = await import('../server/agent.js');
  const { code: bundle } = await build();
  const browser = await pw.chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});
  const closers = [];
  t.after(async () => { await browser.close(); for (const c of closers) await c(); cleanup(); });
  const site = async (label, { engine = browser } = {}) => {
    let app; const state = { away: false };
    const server = createServer((rq, res) => {
      const path = new URL(rq.url, 'http://x').pathname;
      if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(bundle); }
      if (state.away && path.startsWith('/__review/')) return rq.socket.destroy();
      if (path.startsWith('/__review/')) return app.handler(rq, res, path.slice('/__review'.length));
      res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(`<!doctype html><html><head><title>t</title>${head}</head><body>${PAGES[path] || ''}</body></html>`);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r)); closers.push(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); });
    const origin = `http://127.0.0.1:${server.address().port}`, name = uniqueName(label); app = createReviewApp({ name, base: '/__review', origins: [origin] });
    const visit = async (path, { open = true, ...o } = {}) => { const p = await (await engine.newContext({ viewport: { width: 1280, height: 700 }, ...o })).newPage(); p.setDefaultTimeout(8000); await p.goto(origin + path); await ready(p); if (open) await openBar(p); return p; };
    return { state, visit, name, items: () => openProject(name).items(), project: () => openProject(name) };
  };
  const ready = (p) => p.waitForFunction(() => window.__SAT_NATIVE__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
  const openBar = async (p) => { if (!await p.locator('.sat-shell.expanded').count()) await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor(); };
  const until = async (fn, what) => { for (let i = 0; i < 160; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 50)); } assert.fail('never: ' + what); };
  const FIELD = '[data-annotation-popup] textarea';
  const comment = async (p, target, text) => { await p.locator(target).first().click(); await p.locator(FIELD).waitFor(); await p.keyboard.type(text); await p.keyboard.press('Enter'); await p.locator(FIELD).waitFor({ state: 'detached' }); };
  const marker = (p, n = 0) => p.locator('[data-annotation-marker]').nth(n).evaluate((el) => { const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, shown: getComputedStyle(el).visibility === 'visible' && r.width > 0 }; });

  await t.test('a native modal dialog can be commented on, and stays open', async () => {
    const { visit, items } = await site('native-modal'), p = await visit('/native');
    await comment(p, '#in', 'Say when');
    await until(() => items().length, 'the note'); assert.equal(items()[0].comment, 'Say when'); assert.match(items()[0].elementPath, /#in/);
    assert.deepEqual(await p.evaluate(() => [d.open, field.value]), [true, '']);
    const at = await p.locator('#in').boundingBox(); await until(async () => { const m = await marker(p); return m.shown && Math.abs(m.y - at.y) < 40; }, 'its marker beside it, in the dialog');
    await p.evaluate(() => d.close()); // (while commenting, a click on Done is a comment on Done) await until(() => p.evaluate(() => document.querySelector('#sat-root').parentNode === document.body && !document.querySelector('[data-sat-stage]')), 'back in the page');
    await until(() => p.locator('[data-annotation-marker]').first().evaluate((el) => !el.getClientRects().length || getComputedStyle(el).visibility === 'hidden'), 'its marker went with the dialog');
    await comment(p, 'p >> nth=0', 'And here'); await until(() => items().length === 2, 'a second note');
  });
  await t.test('a dialog that holds on to focus lets a note have it', async () => {
    const { visit, items } = await site('focus-trap'), p = await visit('/trap');
    await comment(p, '#in', 'Make this shorter'); await until(() => items().length, 'the note');
    assert.equal(items()[0].comment, 'Make this shorter'); assert.deepEqual(await p.evaluate(() => [field.value, modal.hidden]), ['', false]);
    await p.locator('[data-review=inbox]').click(); assert.equal(await p.evaluate(() => modal.hidden), false, 'the page does not hear a press on the bar');
    await p.evaluate(() => { window.seen = []; document.addEventListener('focusin', (e) => seen.push(e.target.id || 'host')); document.querySelector('.sat-shell button').focus(); field.focus(); }); assert.deepEqual(await p.evaluate(() => seen), ['field'], 'its own field taking focus from the bar is heard');
    await p.locator('[data-review=inbox]').click(); await p.keyboard.press('Escape'); await until(() => p.locator('.sat-shell.expanded').count().then((n) => !n), 'closed');
    await p.mouse.click(900, 600); assert.equal(await p.evaluate(() => modal.hidden), true, 'a press on the page is still the page’s');
  });
  await t.test('in an app that scrolls inside itself, markers stay on their rows and never stretch the page', async () => {
    const { visit } = await site('shell'), p = await visit('/shell');
    for (const i of [1, 20]) { await p.locator(`#r${i}`).scrollIntoViewIfNeeded(); await comment(p, `#r${i}`, `Row ${i}`); }
    for (const top of [0, 1200, 99999]) {
      await p.evaluate((y) => { document.querySelector('main').scrollTop = y; }, top); await p.waitForTimeout(150);
      const size = await p.evaluate(() => document.documentElement.scrollHeight); assert.ok(size <= 701, `page is ${size}px tall`);
      for (const n of [0, 1]) { const m = await marker(p, n); assert.ok(!m.shown || m.y > 40, 'nothing piles up on the header'); }
    }
    await p.evaluate(() => { document.querySelector('main').scrollTop = 0; }); await p.waitForTimeout(150); assert.equal((await marker(p, 0)).shown, true);
    const before = (await marker(p, 0)).y; await p.evaluate(() => document.querySelector('main').prepend(Object.assign(document.createElement('div'), { style: 'height:120px' })));
    await until(async () => Math.abs((await marker(p, 0)).y - before - 120) < 6, 'it follows what moved it');
  });
  await t.test('a note on something hidden or gone is not drawn on something else', async () => {
    const { visit, items } = await site('hidden'), p = await visit('/tabs'); await comment(p, '#a', 'First'); await until(async () => (await marker(p)).shown, 'drawn');
    await p.evaluate(() => { one.hidden = true; two.hidden = false; }); await until(async () => !(await marker(p)).shown, 'hidden with its element');
    const gone = await p.evaluateHandle(() => { const n = one; n.remove(); return n; }); await p.waitForTimeout(600); assert.equal((await marker(p)).shown, false, 'nor when the app takes the tab out altogether'); await p.evaluate((n) => document.body.prepend(n), gone);
    await p.evaluate(() => { one.hidden = false; two.hidden = true; }); await until(async () => (await marker(p)).shown, 'and back');
    const q = await visit('/cards'); await comment(q, '.stock >> nth=2', 'Only three'); await until(() => items().some((n) => n.comment === 'Only three'), 'saved');
    await q.evaluate(() => { const c = document.querySelectorAll('.card')[2], m = c.parentNode; c.remove(); m.innerHTML += ''; }); await q.waitForTimeout(700);
    assert.equal((await marker(q)).shown, false, 'Four is not Three');
  });
  await t.test('a site that swaps <body> keeps the toolbar, its styles and what was being written', async () => {
    const { visit, items } = await site('swap'), p = await visit('/');
    await p.evaluate(() => { window.__SAT_NATIVE__.flow; const b = document.createElement('body'); b.innerHTML = '<h1 id="next">Next page</h1><button id="buy" onclick="this.textContent=\'Bought\'">Buy</button>'; for (const s of document.head.querySelectorAll('style')) s.remove(); history.pushState({}, '', '/next'); document.body.replaceWith(b); });
    await until(() => p.evaluate(() => document.querySelector('#sat-root')?.parentNode === document.body), 'moved');
    assert.ok(await p.evaluate(() => getComputedStyle(document.querySelector('.sat-shell')).position !== 'static' || getComputedStyle(document.querySelector('.sat-shell')).borderRadius !== '0px'));
    await comment(p, '#next', 'On the new page'); await until(() => items().length, 'saved'); assert.match(items()[0].page, /\/next$/);
    await p.keyboard.press('Escape'); await until(() => p.locator('.sat-shell.expanded').count().then((n) => !n), 'closed'); await p.waitForTimeout(600); const at = await p.evaluate(() => { const r = buy.getBoundingClientRect(), n = document.elementFromPoint(r.x + 5, r.y + 5); return [n.id, document.documentElement.hasAttribute('data-sat-picking')]; }); assert.deepEqual(at, ['buy', false]);
    await p.locator('#buy').click(); assert.equal(await p.locator('#buy').textContent(), 'Bought');
  });
  await t.test('a rewording in the inbox survives closing it, and a closed note’s words can go as a new one', async () => {
    const { visit, items, project } = await site('reword'), p = await visit('/'); await comment(p, '#lede', 'First words'); await until(() => items().length, 'saved');
    const inbox = p.locator('[data-review=inbox]'); await inbox.click(); await p.locator('article.row [aria-label^=Edit]').first().click();
    await p.locator('#sk-review-edit-value').fill('Better words, half'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await openBar(p);
    if (!await p.locator('article.row [aria-label^=Edit]').count()) await inbox.click(); await p.locator('article.row [aria-label^=Edit]').first().click();
    assert.equal(await p.locator('#sk-review-edit-value').inputValue(), 'Better words, half'); await p.getByRole('button', { name: 'Cancel' }).click(); await inbox.click();
    await p.locator('[data-annotation-marker]').first().click(); await p.locator(FIELD).fill('Words for a closed note');
    await p.evaluate(() => { window.__SAT_NATIVE__.notes.ingest = () => {}; }); await project().act('resolve', items()[0].id, 'Done'); await p.locator(FIELD).press('Enter');
    await p.getByText('This note was closed while you were writing.', { exact: false }).waitFor(); await p.getByRole('button', { name: 'Add as new note' }).click();
    await until(() => items().some((n) => n.comment === 'Words for a closed note'), 'a new note');
  });
  await t.test('a note the server never had can be deleted from the inbox, and the rest still goes', async () => {
    const { visit, items, state } = await site('never-had'), p = await visit('/'); state.away = true; await comment(p, '#lede', 'Delete me'); await comment(p, '#headline', 'Keep me');
    await p.getByText('Not saved yet.', { exact: true }).waitFor(); await p.locator('[data-review=inbox]').click();
    const row = p.locator('article.row', { hasText: 'Delete me' }); await row.getByRole('button', { name: /^Delete/ }).click(); await p.getByRole('button', { name: 'Delete note' }).click(); await row.waitFor({ state: 'detached' });
    state.away = false; await p.evaluate(() => window.__SAT_NATIVE__.notes.retry()); await until(() => items().length, 'the other arrives'); await p.waitForTimeout(300); assert.deepEqual(items().map((n) => n.comment), ['Keep me']);
  });
  await t.test('a line break reaches the note, links stay links, and typing it back withdraws the saved edit', async () => {
    const { visit, items, project } = await site('breaks'), p = await visit('/break'); await p.keyboard.press('e');
    await p.locator('#t').click(); await p.keyboard.press('End'); await p.keyboard.press('Shift+Enter'); await p.keyboard.type('every day'); await p.evaluate(() => window.__SAT_EDIT__.commit());
    const note = await until(() => items()[0], 'the edit'); assert.equal(note.edit.to, 'Fresh coffee every day'); assert.equal(note.edit.breaks, 1); assert.match(note.comment, /coffee ⏎ every/);
    await p.locator('#t').click(); await p.keyboard.press('ControlOrMeta+ArrowDown'); for (let i = 0; i < ' every day'.length; i++) await p.keyboard.press('Backspace'); await p.keyboard.press('Enter'); // what Chrome leaves here is a trailing <br>
    await until(() => !items().length, 'withdrawn'); assert.equal(project().get(note.id).status, 'dismissed');
    await p.locator('#link').click({ position: { x: 4, y: 6 } }); await p.keyboard.press('Home'); await p.keyboard.type('Please: '); await p.keyboard.press('Enter'); await p.reload(); await ready(p);
    await until(() => p.locator('#link').textContent().then((s) => s.startsWith('Please')), 'the draft is back'); assert.deepEqual(await p.locator('#link a').evaluate((a) => [a.getAttribute('href'), a.target, a.dataset.x]), ['/docs', '_blank', '1']);
  });
  await t.test('Tweak on oklch colours, a round avatar and uneven corners', async () => {
    const { visit } = await site('oklch'), p = await visit('/ok');
    const r = await p.evaluate(async () => { const T = window.__SAT_TWEAK__; T.toggle(true); const $ = (s) => document.querySelector(s), before = getComputedStyle($('#t')).color; const k = T.draft({ element: $('#t'), property: 'color', to: 'oklch(0.8 0.1 230)' }), after = getComputedStyle($('#t')).color; const [d] = T.drafts(); T.undraft(k); const a = T.draft({ element: $('#avatar'), property: 'border-radius', to: '8px' }); const from = T.drafts().at(-1).from; T.undraft(a); $('#box').style.height = '80px'; const b = T.draft({ element: $('#box'), property: 'padding', to: '4px' }); $('#box').style.height = '120px'; T.undraft(b); return { before, after, d, from, height: $('#box').style.height, pad: $('#box').style.padding }; });
    assert.notEqual(r.before, r.after); assert.match(r.d.to, /^oklch\(0\.8 0\.1 230\)$/); assert.equal(r.from, '20px'); assert.equal(r.height, '120px', 'the page’s own change stays'); assert.equal(r.pad, '');
  });
  await t.test('tweaks not saved yet survive a reload and a route change, and come off the page once saved', async () => {
    const { visit, items } = await site('tweak-reload'), p = await visit('/ok'), T = (f, a) => p.evaluate(f, a);
    await T(() => { const t = window.__SAT_TWEAK__; t.toggle(true); t.draft({ element: document.querySelector('#t'), property: 'font-size', to: '40px' }); });
    await p.reload(); await ready(p); assert.equal(await T(() => window.__SAT_TWEAK__.count), 1);
    assert.deepEqual(await T(() => { const t = window.__SAT_TWEAK__; t.toggle(true); const on = getComputedStyle(document.querySelector('#t')).fontSize; t.toggle(false); return [on, document.querySelector('#t').getAttribute('style')]; }), ['40px', null]);
    await T(() => { history.pushState({}, '', '/elsewhere'); document.querySelector('#t').remove(); }); await p.waitForTimeout(200); assert.equal(await T(() => window.__SAT_TWEAK__.count), 1);
    await T(() => window.__SAT_TWEAK__.save()); const note = await until(() => items()[0], 'saved'); assert.equal(note.tweak.to, '40px'); assert.match(note.page, /\/ok$/);
    await p.goto(p.url().replace('elsewhere', 'ok')); await ready(p); assert.equal(await T(() => window.__SAT_TWEAK__.count), 0);
    await T(async () => { const t = window.__SAT_TWEAK__; t.draft({ element: document.querySelector('#box'), property: 'padding', to: '4px' }); await t.save(); }); assert.equal(await T(() => document.querySelector('#box').getAttribute('style')), null, 'the preview is off: what shows is the page');
  });
  await t.test('Run checks says what it could not measure and finds text its box cuts off', async () => {
    const { visit } = await site('checks'), p = await visit('/checks'), { measureDocument } = await import('../toolbar/measure.js'); assert.equal(typeof measureDocument, 'function');
    await p.evaluate(() => { window.scrollTo(0, 0); window.__SAT_CRITIQUE__.runChecks(); }); const panel = p.getByRole('dialog', { name: 'From the agent' });
    await until(() => panel.innerText().then((s) => /Passed|Couldn.t measure/.test(s)), 'results'); const text = await panel.innerText();
    assert.match(text, /cut off by the box|hidden/); assert.doesNotMatch(text, /1\.0:1|no overflow or clipped text/);
  });
  await t.test('the bar floats: dragged up, it never pushes the page down; panels have their X on the right', async () => {
    const { visit } = await site('float'), p = await visit('/'), y = (await p.locator('#headline').boundingBox()).y;
    await p.evaluate(() => { localStorage.setItem('feedback-toolbar-position', '{"x":600,"y":250}'); localStorage.setItem('feedback-toolbar-placed', '1'); }); await p.reload(); await ready(p); await openBar(p); await p.waitForTimeout(400);
    assert.equal((await p.locator('#headline').boundingBox()).y, y);
    await p.evaluate(() => window.__SAT_CRITIQUE__.runChecks()); const close = p.getByRole('dialog', { name: 'From the agent' }).getByRole('button', { name: 'Close' }), b = await close.boundingBox(), d = await p.getByRole('dialog', { name: 'From the agent' }).boundingBox();
    assert.ok(d.x + d.width - (b.x + b.width) < 20, 'the X is at the right edge');
    await p.keyboard.press('Escape'); await p.getByRole('button', { name: 'Record interaction' }).click().catch(() => {}); assert.doesNotMatch(await p.locator('body').innerText(), /null/);
  });
  await t.test('a drag that ends over the toolbar ends, for the page and for a region', async () => {
    const { visit } = await site('drag-over'), p = await visit('/slide', { open: false }), bar = async () => { const b = await p.locator('.sat-shell').boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };
    await p.mouse.move(50, 20); await p.mouse.down(); await p.mouse.move(...await bar(), { steps: 4 }); await p.mouse.up(); assert.equal(await p.evaluate(() => dragging), false);
    await openBar(p); await p.mouse.move(300, 200); await p.mouse.down(); await p.mouse.move(...await bar(), { steps: 6 }); await p.mouse.up(); await p.locator(FIELD).waitFor(); assert.ok(!await p.evaluate(() => window.__SAT_POINTER_DRAG__));
  });
  await t.test('a page that turns the pointer off outside its dialog leaves the note’s buttons working', async () => {
    const { visit, items } = await site('no-pointer'), p = await visit('/radix'); await p.locator('#in').click(); await p.keyboard.type('With the mouse'); await p.getByRole('button', { name: 'Add', exact: true }).click(); await until(() => items().length, 'saved'); await p.locator('[data-annotation-marker]').click(); await p.locator(FIELD).waitFor();
  });
  await t.test('a restyled element keeps its marker; the last look-alike does not take one; a component’s scroller counts', async () => {
    const { visit, items } = await site('marker-2'), p = await visit('/cards'); await p.evaluate(() => { const h = document.createElement('h2'); h.className = 'css-1ab2c'; h.textContent = 'Styled'; document.querySelector('main').append(h); });
    await comment(p, 'h2', 'About this'); await until(() => items().length, 'saved'); await p.reload(); await ready(p); await p.evaluate(() => { const h = document.createElement('h2'); h.className = 'css-9zz'; h.textContent = 'Changed'; document.querySelector('main').append(h); });
    await openBar(p); await until(async () => (await marker(p)).shown, 'where it was');
    const q = await visit('/cards'); await comment(q, '.stock >> nth=2', 'Only three'); await until(() => items().length === 2, 'saved'); await q.evaluate(() => { const [a, b, c] = document.querySelectorAll('.card'); a.remove(); b.remove(); c.remove(); }); await q.waitForTimeout(700);
    assert.equal(await q.locator('[data-annotation-marker]').evaluateAll((all) => all.filter((m) => m.style.visibility !== 'hidden' && !m.hidden).length), 1, 'only the heading’s, which was not on this page');
    const s = await site('shadow'), r = await s.visit('/shell'.replace('shell', 'shadow')); await comment(r, '#r1', 'Row'); await until(() => s.items().length, 'saved');
    await r.evaluate(() => { document.querySelector('main').scrollTop = 9999; }); await until(async () => !(await marker(r)).shown, 'scrolled away'); assert.ok(await r.evaluate(() => document.documentElement.scrollHeight) <= 701);
  });
  await t.test('with the browser’s storage full, a rewording still wins', async () => {
    const { visit, items, state } = await site('full'), p = await visit('/'); state.away = true; await comment(p, '#lede', 'short'); await p.waitForTimeout(200);
    await p.evaluate(() => { const set = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (/unsent/.test(k)) throw new DOMException('full', 'QuotaExceededError'); return set.call(this, k, v); }; });
    await p.locator('[data-annotation-marker]').first().click(); await p.locator(FIELD).fill('the longer words'); await p.locator(FIELD).press('Enter'); await p.waitForTimeout(200);
    state.away = false; await p.evaluate(() => window.__SAT_NATIVE__.notes.retry()); await until(() => items().length, 'sent'); await p.waitForTimeout(300); assert.deepEqual(items().map((n) => n.comment), ['the longer words']);
  });
  await t.test('while text is edited, the page hears neither the press nor the click on it', async () => {
    const { visit } = await site('edit-press'), p = await visit('/'); await p.evaluate(() => { window.heard = []; for (const t of ['pointerdown', 'mousedown', 'click']) { document.addEventListener(t, (e) => heard.push(t), true); cta.addEventListener(t, () => heard.push('cta ' + t)); } });
    await p.keyboard.press('e'); await until(() => p.evaluate(() => window.__SAT_EDIT__.active), 'editing'); await p.locator('#cta').click(); assert.deepEqual(await p.evaluate(() => heard), []);
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await until(() => p.evaluate(() => !window.__SAT_EDIT__.active), 'done'); await until(() => p.locator('.sat-shell.expanded').count().then(async (n) => { if (n) await p.keyboard.press('Escape'); return !n; }), 'closed'); await p.waitForTimeout(500); await p.locator('#cta').click(); assert.ok((await p.evaluate(() => heard)).includes('cta click'));
  });
  await t.test('in a native dialog: Esc is ours first, typing is not the form’s, and reopening it leaves the bar on top', async () => {
    const { visit, items } = await site('dialog-2'), p = await visit('/form'), up = () => p.evaluate(() => d.open);
    await comment(p, '#in', 'Typed here'); await until(() => items().length, 'saved'); assert.deepEqual(await p.evaluate(() => [sent, heard]), [0, []]);
    for (const open of ['[data-review=inbox]', '[data-review=more]', '[data-mode=edit]', '[data-mode=tweak]']) { await p.locator(open).first().click(); await p.waitForTimeout(150); await p.keyboard.press('Escape'); await p.waitForTimeout(150); assert.equal(await up(), true, open); if (!await p.locator('.sat-shell.expanded').count()) await openBar(p); }
    await p.evaluate(() => { d.close(); d.showModal(); }); await p.waitForTimeout(600); assert.ok(await p.evaluate(() => { const r = document.querySelector('.sat-shell').getBoundingClientRect(); return !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.sat-shell'); }), 'the bar is on top');
    for (let i = 0; i < 4 && await p.locator('.sat-shell.expanded').count(); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(200); } assert.equal(await up(), true); await p.locator('#field').click(); await p.keyboard.press('Escape'); await until(async () => !await up(), 'then it is the page’s again');
  });
  await t.test('a rewording in the inbox is what a discarded draft goes back to', async () => {
    const { visit, items } = await site('reword-discard'), p = await visit('/break'); await p.keyboard.press('e'); await until(() => p.evaluate(() => window.__SAT_EDIT__.active), 'editing');
    await p.locator('#t').click(); await p.keyboard.press('End'); await p.keyboard.type(' ONE'); await p.evaluate(() => window.__SAT_EDIT__.commit()); const note = await until(() => items()[0], 'saved');
    await p.evaluate((id) => window.__SAT_EDIT__.revise(id, 'Fresh coffee TWO', true), note.edit.id); await p.locator('#t').click(); await p.keyboard.press('End'); await p.keyboard.type(' extra'); await p.evaluate((id) => window.__SAT_EDIT__.reject(id), note.edit.id);
    assert.equal(await p.locator('#t').textContent(), 'Fresh coffee TWO'); assert.equal(await p.evaluate(() => window.__SAT_EDIT__.pendingEdits().filter((e) => e.dirty).length), 0);
  });
  await t.test('the page’s own style change outlives two tweaks, and a second step of one', async () => {
    const { visit } = await site('tweak-moved'), p = await visit('/ok'), run = (steps) => p.evaluate((steps) => { const T = window.__SAT_TWEAK__, el = document.querySelector('#t'); el.setAttribute('style', 'color:#111'); T.toggle(true); const keys = []; for (const [i, [property, to]] of steps.entries()) { keys.push(T.draft({ element: el, property, to })); if (!i) el.style.height = '120px'; } for (const k of new Set(keys)) T.undraft(k); T.toggle(false); return [el.style.height, el.style.padding, el.style.fontSize]; }, steps);
    assert.deepEqual(await run([['padding', '4px'], ['padding', '8px']]), ['120px', '', '']); assert.deepEqual(await run([['padding', '4px'], ['font-size', '40px']]), ['120px', '', '']);
  });
  await t.test('markers show inside inline and contents boxes, and find the same words in another tag', async () => {
    const { visit } = await site('inline'), p = await visit('/inline'); for (const [i, s] of ['#a', '#b', '.lede'].entries()) { await comment(p, s, s); await until(async () => (await marker(p, i)).shown, s); }
    await p.evaluate(() => { const h = document.createElement('h2'); h.className = 'lead'; h.textContent = 'The same sentence'; document.querySelector('.lede').replaceWith(h); }); await p.waitForTimeout(1600); const m = await marker(p, 2), at = await p.locator('.lead').boundingBox(); assert.ok(m.shown && Math.abs(m.y - at.y) < 40, JSON.stringify([m, at]));
  });
  await t.test('a marker does not move to a tab that says the same words, and comes back with its heading', async () => {
    const { visit } = await site('tabs-2'), p = await visit('/tabs2'); await comment(p, 'h2.title', 'This one'); await until(async () => (await marker(p)).shown, 'drawn'); await p.waitForTimeout(600); const y = (await marker(p)).y;
    await p.evaluate(() => { window.h = document.querySelector('h2.title'); h.remove(); }); await p.waitForTimeout(1500); assert.equal((await marker(p)).shown, false);
    await p.evaluate(() => document.querySelector('main').prepend(h)); await until(async () => { const m = await marker(p); return m.shown && Math.abs(m.y - y) < 4; }, 'back on its heading');
  });
  await t.test('a menu that holds on to focus lets a note have it', async () => {
    const { visit, items } = await site('menu'), p = await visit('/menu'); await comment(p, '#item', 'Say what it renames'); await until(() => items().length, 'saved'); assert.equal(items()[0].comment, 'Say what it renames');
  });
  await t.test('Esc in Tweak closes what is in front first, then leaves Tweak and keeps what was not saved', async () => {
    const { visit } = await site('tweak-esc'), p = await visit('/'), on = () => p.evaluate(() => window.__SAT_TWEAK__.active); await p.locator('[data-mode=tweak]').click(); await p.evaluate(() => window.__SAT_TWEAK__.draft({ element: document.querySelector('#lede'), property: 'font-size', to: '20px' }));
    for (const s of ['[data-review=more]', '[data-review=inbox]']) { await p.locator(s).first().click(); await p.waitForTimeout(200); await p.keyboard.press('Escape'); await p.waitForTimeout(200); assert.equal(await on(), true, s); assert.equal(await p.locator('[role=menu]:visible').count() + await p.getByRole('dialog', { name: /inbox/i }).count(), 0, s); }
    await p.evaluate(() => window.__SAT_CRITIQUE__.runChecks()); await p.getByRole('dialog', { name: 'From the agent' }).waitFor(); await p.keyboard.press('Escape'); await p.waitForTimeout(200); assert.equal(await on(), true, 'checks');
    for (let i = 0; i < 2 && await on(); i++) { await p.keyboard.press('Escape'); await p.waitForTimeout(200); } assert.equal(await on(), false); assert.equal(await p.evaluate(() => window.__SAT_TWEAK__.count), 1); assert.equal(await p.locator('.sat-shell.expanded').count(), 1);
  });
  await t.test('a hard space left behind does not keep a saved edit, and Esc in Use the page spares the dialog', async () => {
    const { visit, items } = await site('nbsp'), p = await visit('/break'); await p.keyboard.press('e'); await until(() => p.evaluate(() => window.__SAT_EDIT__.active), 'editing'); await p.locator('#t').click(); await p.keyboard.press('End'); await p.keyboard.type(' now'); await p.evaluate(() => window.__SAT_EDIT__.commit()); await until(() => items().length, 'saved');
    await p.locator('#t').click(); await p.keyboard.press('End'); for (let i = 0; i < 3; i++) await p.keyboard.press('Backspace'); await p.keyboard.press('Enter'); await until(() => !items().length, 'withdrawn');
    // At the start, in the middle and inside a link, the space stays where it was typed.
    for (const [line, keys, word] of [['#t', ['Home'], 'Very '], ['#t', ['Home', ...Array(6).fill('ArrowRight')], 'hot '], ['#link', ['Home', ...Array(13).fill('ArrowRight')], ' now']]) {
      await p.locator(line).click({ position: { x: 4, y: 6 } }); for (const k of keys) await p.keyboard.press(k); await p.keyboard.type(word); await p.evaluate(() => window.__SAT_EDIT__.commit()); await until(() => items().length, word);
      for (let i = 0; i < word.trim().length; i++) await p.keyboard.press(word.startsWith(' ') || i ? 'Backspace' : 'ArrowLeft'); if (!word.startsWith(' ')) await p.keyboard.press('Backspace'); await p.keyboard.press('Enter'); await until(() => !items().length, `withdrawn: ${word}`);
    }
    const q = await visit('/form'); await q.evaluate(() => window.__SAT_NATIVE__.usePage(true)); await q.waitForTimeout(200); await q.keyboard.press('Escape'); await q.waitForTimeout(300); assert.deepEqual(await q.evaluate(() => [d.open, !!document.querySelector('.sat-shell.expanded')]), [true, false]); await q.keyboard.press('Escape'); await until(() => q.evaluate(() => !d.open), 'then the dialog');
  });
  await t.test('leaving a field for the toolbar is heard by a page that saves then', async () => {
    const { visit } = await site('blur'), p = await visit('/'); await p.evaluate(() => { window.saved = 0; const i = document.createElement('input'); i.id = 'name'; document.body.prepend(i); document.addEventListener('focusout', (e) => { if (e.target.id === 'name') saved++; }); i.focus(); document.querySelector('.sat-shell button').focus(); }); assert.equal(await p.evaluate(() => saved), 1);
  });
  await t.test('a moved line break is an edit, a line typed back after a reload is withdrawn, and wrapped source keeps its bold', async () => {
    const { visit, items } = await site('breaks-2'), p = await visit('/wrapped'); await p.keyboard.press('e'); await until(() => p.evaluate(() => window.__SAT_EDIT__.active), 'editing');
    const type = (sel, html) => p.evaluate(([sel, html]) => { const t = document.querySelector(sel); t.focus(); t.innerHTML = html; t.dispatchEvent(new InputEvent('input', { bubbles: true })); t.blur(); }, [sel, html]);
    await type('#t', 'Build faster<br>websites'); await p.evaluate(() => window.__SAT_EDIT__.commit()); const moved = await until(() => items()[0], 'the break'); assert.match(moved.comment, /faster ⏎ websites/);
    await type('#v', 'Read the <a href="/docs" id="z" data-x="1" target="_blank">docs</a> first now'); await p.evaluate(() => window.__SAT_EDIT__.commit()); await until(() => items().length === 2, 'the line');
    await p.reload(); await ready(p); await until(() => p.locator('#v').textContent().then((s) => /now$/.test(s)), 'put back'); await openBar(p); await p.keyboard.press('e'); await until(() => p.evaluate(() => window.__SAT_EDIT__.active), 'editing');
    await p.evaluate(() => { const v = document.querySelector('#v'); v.focus(); v.lastChild.data = ' first'; v.dispatchEvent(new InputEvent('input', { bubbles: true })); v.blur(); }); await until(() => items().length === 1, 'withdrawn');
    await type('#w', 'Made for\n   <strong>small</strong> teams\n   everywhere!'); const d = await p.evaluate(() => window.__SAT_EDIT__.pendingEdits().find((e) => /Made/.test(e.to)).id); await p.evaluate((d) => window.__SAT_EDIT__.revise(d, 'Made for small teams everywhere! now'), d);
    assert.equal(await p.locator('#w strong').textContent(), 'small'); assert.match(await p.locator('#w').textContent(), /everywhere! now$/);
  });
  await t.test('a tweak finds an element drawn late, and undoing one leaves the page’s own var() padding', async () => {
    const { visit } = await site('late'), p = await visit('/late'); await p.waitForFunction(() => window.came);
    await p.evaluate(() => { const t = window.__SAT_TWEAK__; t.toggle(true); t.draft({ element: document.querySelector('#late'), property: 'padding', to: '9px' }); }); await p.reload(); await ready(p);
    await p.waitForFunction(() => window.came); const r = await p.evaluate(() => { const t = window.__SAT_TWEAK__; t.toggle(true); const shown = getComputedStyle(document.querySelector('#late')).paddingTop; t.draft({ element: document.querySelector('#late'), property: 'padding', to: '14px' }); const n = t.count;
      const pad = document.querySelector('#pad'), k = t.draft({ element: pad, property: 'padding', to: '4px' }); pad.style.height = '50px'; t.undraft(k); return [shown, n, getComputedStyle(pad).paddingTop, pad.style.height]; });
    assert.deepEqual(r, ['9px', 1, '12px', '50px']);
  });
  await t.test('Safari: a button’s words can be edited', { skip: process.env.SHOW_AND_TELL_WEBKIT ? false : 'set SHOW_AND_TELL_WEBKIT=1 with a Playwright that has WebKit' }, async () => {
    const engine = await pw.webkit.launch(); closers.push(() => engine.close());
    const { visit, items } = await site('safari', { engine }), p = await visit('/'); await comment(p, '#lede', 'From Safari'); await until(() => items().length, 'saved');
    await p.keyboard.press('e'); await p.locator('#cta').click(); await p.keyboard.type(' now'); const now = await p.locator('#cta').textContent();
    assert.ok(now.includes(' now') && now.replace(' now', '') === 'Start free trial', now); assert.equal(await p.evaluate(() => window.__SAT_EDIT__.active), true, 'no letter was taken as a shortcut');
  });
});
