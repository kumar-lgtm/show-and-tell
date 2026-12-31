// Holding Space: the page is used for as long as it is down, then the mode from
// before is back. Text, focused controls, notes, menus, modifiers, repeats, games
// and a lost window keep Space, or end the hold.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/hold-space-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const BODY = `<style>body{margin:0;font:16px system-ui;height:3000px}main{padding:90px 60px}</style>
<main><h1 id="title">First slide</h1><p id="words">Some words</p><button id="go" onclick="pressed++">Go on</button> <a id="link" href="#there">Link</a> <input id="field" aria-label="Field"></main>
<script>window.heard=[];window.pressed=0;window.ups=0;addEventListener('mouseup',()=>ups++);for(const t of ['keydown','keyup'])addEventListener(t,e=>heard.push(t+' '+e.code));</script>`;
const LOADER = '<script src="/__review/loader.js"></script>';
const PAGES = {
  '/': `<!doctype html><title>Page</title>${LOADER}${BODY}`,
  '/deck': `<!doctype html><title>Deck</title>${BODY}`,
  '/framed': `<!doctype html><title>Host</title>${LOADER}<style>body{margin:0}iframe{border:0;position:fixed;inset:0;width:100%;height:100%}</style><iframe id="stage" src="/deck"></iframe>`,
};

test('Hold Space to use the page', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 90000, concurrency: 3 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { code } = await bundle();
  let app, browser; const errors = [];
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(code); }
    if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGES[path] || '');
  });
  t.after(async () => { await browser?.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  app = createReviewApp({ name: uniqueName('hold-space'), base: '/__review', origins: [origin], config: {} });
  browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});

  const visit = async (path = '/') => {
    const p = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
    await p.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
    p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(origin + path);
    await p.waitForFunction(() => window.__SAT_NATIVE__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
    return p;
  };
  const deckOf = (p) => p.frames().find((f) => f.url().endsWith('/deck')) || p.mainFrame();
  const open = async (p) => { await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor(); };
  const state = (p) => p.evaluate(() => ({ holding: __SAT_NATIVE__.holding, picking: document.documentElement.hasAttribute('data-sat-picking'), owner: __SHOW_AND_TELL__.keys.owner }));
  const HELD = { holding: true, picking: false, owner: 'project' }, REVIEW = { holding: false, picking: true, owner: 'review' };
  const down = async (p) => { await p.keyboard.down('Space'); assert.deepEqual(await state(p), HELD); };
  const up = async (p, want = REVIEW) => { await p.keyboard.up('Space'); await p.waitForTimeout(30); assert.deepEqual(await state(p), want); };
  const heard = (f) => f.evaluate(() => heard.splice(0));
  const popup = (p) => p.locator('[data-annotation-popup]');
  const tag = (p) => p.locator('.sat-hold');
  const jobs = [], run = (name, fn) => { jobs.push(t.test(name, { timeout: 30000 }, fn)); };

  for (const path of ['/', '/framed']) run(`commenting, then the page, then commenting: ${path}`, async () => {
    const p = await visit(path), f = deckOf(p); await open(p);
    assert.equal(await tag(p).textContent(), 'Hold Space to use the page', 'told on opening');
    for (let i = 1; i <= 2; i++) {
      await down(p);
      assert.equal(await tag(p).textContent(), 'Using the page. Release Space to go back to commenting');
      await p.keyboard.down('Space'); await p.keyboard.down('Space'); // the system's repeats
      assert.deepEqual(await state(p), HELD);
      await f.locator('#go').click();
      assert.equal(await f.evaluate(() => pressed), i); assert.equal(await popup(p).count(), 0);
      await p.keyboard.down('Space'); await p.keyboard.press('ArrowRight');
      await up(p);
      assert.equal(await f.evaluate(() => pressed), i, 'letting go does not press the button that has focus');
      assert.deepEqual(await heard(f), ['keydown ArrowRight', 'keyup ArrowRight'], 'the page hears its own keys and never Space');
      assert.equal(await tag(p).textContent(), '');
    }
    assert.equal(await f.evaluate(() => scrollY), 0);
    await f.locator('#words').click(); await popup(p).waitFor();
    // In a note Space is a space.
    await popup(p).locator('textarea').pressSequentially('a b'); assert.equal(await popup(p).locator('textarea').inputValue(), 'a b');
    assert.equal((await state(p)).holding, false);
    await p.keyboard.press('Enter'); await popup(p).waitFor({ state: 'detached' }); await p.waitForTimeout(300);
    await down(p); await up(p); // focus is on Comment after a note
    await p.context().close();
  });

  run('after Add the returning focus cannot steal the page’s arrows during a hold', async () => {
    const p = await visit();
    await p.keyboard.press('c'); await p.locator('.sat-shell.expanded').waitFor();
    await p.locator('#words').click(); await popup(p).locator('textarea').fill('Review this');
    await popup(p).getByText('Add',{exact:true}).click();
    await p.waitForFunction(()=>document.activeElement?.matches('[data-mode=comment]'));
    await down(p);
    await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    await p.keyboard.press('ArrowRight');
    await up(p);
    assert.deepEqual(await heard(p), ['keydown ArrowRight', 'keyup ArrowRight']);
    await p.context().close();
  });

  run('a press begun on the page is finished there', async () => {
    const p = await visit(); await open(p); await down(p);
    await p.locator('#go').hover(); await p.mouse.down(); await up(p, HELD);
    await p.mouse.up(); await p.waitForTimeout(50);
    assert.deepEqual(await p.evaluate(() => [pressed, ups]), [1, 2], 'one to open the bar, one here');
    assert.deepEqual(await state(p), REVIEW); await p.context().close();
  });

  run('Edit text and Tweak come back as they were', async () => {
    const p = await visit(); await open(p);
    await p.locator('[data-mode=edit]').click();
    const line = p.locator('#words'), editable = () => line.getAttribute('contenteditable');
    assert.equal(await editable(), 'true');
    await line.click(); await p.keyboard.press('End'); await p.keyboard.type(' and more');
    assert.equal(await line.innerText(), 'Some words and more', 'Space types in the text');
    await p.keyboard.press('Enter'); await p.keyboard.down('Space');
    assert.equal((await state(p)).holding, true); assert.equal(await editable(), null);
    assert.match(await tag(p).textContent(), /back to editing text$/);
    await p.locator('#go').click(); assert.equal(await p.evaluate(() => pressed), 1);
    await p.keyboard.up('Space');
    assert.deepEqual(await p.evaluate(() => ({ holding: __SAT_NATIVE__.holding, active: __SAT_EDIT__.active })), { holding: false, active: true });
    assert.equal(await editable(), 'true'); assert.equal(await line.innerText(), 'Some words and more');
    assert.equal(await p.evaluate(() => __SAT_EDIT__.active), true);
    await p.locator('[data-mode=tweak]').click(); await p.keyboard.down('Space');
    assert.match(await tag(p).textContent(), /back to Tweak$/);
    await p.locator('#go').click(); assert.equal(await p.evaluate(() => pressed), 2);
    await p.keyboard.up('Space');
    await p.locator('#go').click(); assert.equal(await p.evaluate(() => pressed), 2, 'Tweak has the clicks again');
    assert.equal(await p.evaluate(() => __SAT_TWEAK__.active && __SAT_TWEAK__.selected), true);
    await p.context().close();
  });

  run('Space keeps its own meaning in fields, on controls, in menus, with modifiers and when closed', async () => {
    const p = await visit();
    const not = async (why, key = 'Space') => { await p.keyboard.down(key); assert.equal((await state(p)).holding, false, why); await p.keyboard.up(key); };
    await not('closed'); assert.deepEqual(await heard(p), ['keydown Space', 'keyup Space']);
    await open(p);
    await p.locator('#field').focus(); await not('a field'); assert.equal(await p.locator('#field').inputValue(), ' ');
    await p.locator('#link').focus(); await not('a link with focus');
    await p.evaluate(() => document.activeElement.blur());
    for (const m of ['Shift', 'Control', 'Alt', 'Meta']) { await p.keyboard.down(m); await not(m); await p.keyboard.up(m); }
    assert.deepEqual(await state(p), REVIEW);
    await p.locator('[data-review=more]').focus(); await p.keyboard.press('Space');
    await p.getByRole('menuitem', { name: /^Use the page/ }).waitFor(); assert.equal((await state(p)).holding, false, 'Space opened the menu');
    await p.keyboard.press('Escape');
    await p.evaluate(() => { document.activeElement.blur(); window.__SAT_GAME__ = {}; }); await not('a game');
    await p.context().close();
  });

  run('C, E, the launcher and Escape end the hold and do what they do', async () => {
    const p = await visit(); await open(p);
    await down(p); await p.keyboard.press('c'); assert.deepEqual(await state(p), REVIEW);
    await p.keyboard.up('Space'); assert.deepEqual(await state(p), REVIEW);
    await down(p); await p.keyboard.press('e'); assert.equal(await p.evaluate(() => __SAT_EDIT__.active && !__SAT_NATIVE__.holding), true);
    await p.keyboard.up('Space'); await p.keyboard.press('c');
    for (const key of ['Backquote', 'Escape']) {
      await down(p); await p.keyboard.press(key); await p.waitForTimeout(50);
      assert.equal(await p.locator('.sat-shell.expanded').count(), 0, key);
      await p.keyboard.up('Space'); assert.deepEqual(await heard(p), [], key);
      await open(p); assert.deepEqual(await state(p), REVIEW, `${key}: not still held on reopening`);
    }
    await down(p); await p.keyboard.down('Meta'); assert.equal((await state(p)).holding, false, 'Cmd'); await p.keyboard.up('Meta'); await p.keyboard.up('Space');
    await p.context().close();
  });

  run('losing the window ends the hold', async () => {
    const p = await visit(); await open(p); await down(p);
    await p.evaluate(() => { document.hasFocus = () => false; dispatchEvent(new Event('blur')); }); await p.waitForTimeout(50);
    assert.deepEqual(await state(p), REVIEW);
    await p.evaluate(() => { delete document.hasFocus; }); await p.keyboard.up('Space');
    await down(p); await up(p);
    await p.context().close();
  });

  run('the keys panel lists it', async () => {
    const p = await visit(); await open(p); await p.keyboard.press('?');
    await p.getByText('Use the page while held').waitFor(); await p.context().close();
  });
  await Promise.all(jobs);
  assert.deepEqual(errors, []);
});
