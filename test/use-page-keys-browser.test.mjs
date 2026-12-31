// "Use the page" with a real mouse: the project gets its keys back, on a
// standalone page and in a same-origin frame that fills the window. A key typed
// in a note stays in the note, and the keyboard keeps its place on the bar.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/use-page-keys-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { keyGuardScript } from '../server/key-guard.js';
import { createRequire } from 'node:module';

const HEAR = `<script>window.heard=[];window.slide=1;for(const t of ['keydown','keyup'])addEventListener(t,e=>{heard.push(t+' '+e.code+(e.isTrusted?'':' fake'));if(t==='keydown'&&(e.code==='ArrowRight'||e.code==='Space'))slide++;});</script>`;
const DECK = `<!doctype html><title>Deck</title><style>body{margin:0;font:16px system-ui}main{padding:60px}</style><main><h1 id="title">First slide</h1><p id="words">Some words</p><input id="field" aria-label="Field"></main>${HEAR}`;
const FRAMED = (src, style = 'position:fixed;inset:0;width:100%;height:100%') => `<!doctype html><title>Host</title><script src="/__review/loader.js"></script><style>body{margin:0}iframe{border:0;${style}}</style><h1 id="host">Host page</h1><iframe id="stage" src="${src}"></iframe>${HEAR}`;

test('Use the page gives the project its keys', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 60000, concurrency: 3 }, async (t) => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { code } = await bundle();
  let app, other;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(code); }
    if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' });
    res.end({ '/': DECK.replace('<title>', '<script src="/__review/loader.js"></script><title>'), '/framed': FRAMED('/deck'), '/setup': FRAMED('/deck?setup').replace('<title>', '<script>window.__SAT_SETUP__=true</script><title>'), '/small': FRAMED('/deck', 'width:400px;height:200px'), '/foreign': FRAMED(other + '/deck') }[path] || (req.url === '/deck?setup' ? DECK.replace('<title>', `<script>window.__SAT_SETUP__=true;${keyGuardScript()}</script><title>`) : DECK));
  });
  let browser; const errors = [];
  t.after(async () => { await browser?.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address(), origin = `http://127.0.0.1:${port}`; other = `http://localhost:${port}`;
  app = createReviewApp({ name: uniqueName('use-page'), base: '/__review', origins: [origin], config: {} });
  browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});

  const visit = async (path) => {
    const p = await (await browser.newContext({ viewport: { width: 1200, height: 800 } })).newPage();
    await p.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
    p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(origin + path);
    await p.waitForFunction(() => window.__SAT_NATIVE__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
    return p;
  };
  const deckOf = (p) => p.frames().find((f) => new URL(f.url()).pathname === '/deck') || p.mainFrame();
  const open = async (p) => { await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor(); };
  const field = (p) => p.locator('[data-annotation-popup] textarea');
  const useThePage = async (p) => {
    await p.locator('[data-review=more]').click(); await p.getByRole('menuitem', { name: 'Use the page' }).click();
    await p.waitForFunction(() => window.__SAT_NATIVE__.usingPage); await p.waitForTimeout(80);
  };
  const press = async (p, key, where = deckOf(p)) => {
    await where.evaluate(() => { heard.length = 0; slide = 1; });
    await p.keyboard.press(key); await p.waitForTimeout(80);
    return where.evaluate(() => ({ heard: [...heard], slide }));
  };
  const owner = (p) => p.evaluate(() => window.__SHOW_AND_TELL__.keys.owner);
  const expanded = (p) => p.locator('.sat-shell.expanded').count();
  const moves = async (p, where) => {
    for (const code of ['ArrowRight', 'Space', 'KeyS'])
      assert.deepEqual(await press(p, code, where), { heard: [`keydown ${code}`, `keyup ${code}`], slide: code === 'KeyS' ? 1 : 2 }, code);
  };
  const SILENT = { heard: [], slide: 1 };
  const comment = async (p, words) => {
    await deckOf(p).locator('#words').click(); await field(p).waitFor();
    await deckOf(p).evaluate(() => { heard.length = 0; slide = 1; });
    await field(p).pressSequentially(words); await p.keyboard.press('ArrowRight');
    assert.equal(await field(p).inputValue(), words);
    assert.deepEqual(await deckOf(p).evaluate(() => ({ heard, slide })), SILENT, 'typing stays in the note');
    await p.keyboard.press('Enter'); await field(p).waitFor({ state: 'detached' }); await p.waitForTimeout(250);
  };

  // Each case has its own browser context, so they run side by side.
  const jobs = [], run = (name, fn) => { jobs.push(t.test(name, { timeout: 25000 }, fn)); };
  for (const [name, path] of [['a standalone page', '/'], ['a frame that fills the window', '/framed']]) {
    run(name, async () => {
      const p = await visit(path);
      if (path === '/framed') await deckOf(p).locator('#title').click();
      await open(p); await comment(p, 'a note c');
      assert.equal(await owner(p), 'review');
      await useThePage(p);
      assert.equal(await owner(p), 'project'); await moves(p);
      // Back to comments with a press, and round again.
      await p.locator('[data-mode=comment]').click(); assert.equal(await owner(p), 'review');
      await comment(p, 'and again'); await useThePage(p); await moves(p);
      // One of our own fields, with the page still in use: nothing leaks.
      await p.locator('[data-annotation-marker]').last().click(); await field(p).waitFor(); await field(p).focus();
      assert.deepEqual(await press(p, 'Space'), SILENT); assert.deepEqual(await press(p, 'ArrowRight'), SILENT);
      assert.equal(await owner(p), 'review');
      await p.locator('[data-annotation-popup] .sat-cancel').click(); await field(p).waitFor({ state: 'detached' });
      await p.waitForFunction((framed) => window.__SHOW_AND_TELL__.keys.owner === 'project' &&
        (!framed || document.activeElement.localName === 'iframe'), path === '/framed');
      await moves(p);
      // Escape and the launcher still lead out, and the project hears neither.
      assert.deepEqual(await press(p, 'Escape'), SILENT); assert.equal(await expanded(p), 0);
      await open(p); await useThePage(p);
      assert.deepEqual(await press(p, 'Backquote'), SILENT); assert.equal(await expanded(p), 0);
      await moves(p);
      await p.context().close();
    });
  }

  run('a focused slide starts Comment and Edit directly, blocking pointer navigation and typing until closed', async () => {
    const p = await visit('/setup'), f = deckOf(p);
    await f.locator('#words').click();
    await f.evaluate(() => {
      for (const t of ['pointerdown', 'pointerup', 'click', 'beforeinput', 'input', 'focusout'])
        document.querySelector('main').addEventListener(t, () => slide++);
    });
    assert.deepEqual(await press(p, 'c'), SILENT);
    assert.equal(await expanded(p), 1);
    await f.locator('#title').click(); await field(p).waitFor();
    assert.equal(await f.evaluate(() => slide), 1);
    await p.keyboard.press('Escape'); await field(p).waitFor({ state: 'detached' });
    await p.keyboard.press('Backquote'); assert.equal(await expanded(p), 0);
    assert.deepEqual(await press(p, 'e'), SILENT);
    const line = f.locator('#words[contenteditable=true]');
    await line.click(); await p.keyboard.press('End'); await p.keyboard.type(' c e n');
    await p.keyboard.press('Enter');
    assert.equal(await line.innerText(), 'Some words c e n');
    await f.locator('main').click({ position: {x: 5, y: 5} });
    assert.deepEqual(await f.evaluate(() => ({ heard, slide })), SILENT);
    await p.keyboard.press('Backquote'); assert.equal(await expanded(p), 0);
    assert.equal(await line.count(), 0); await moves(p);
    await open(p); await useThePage(p); assert.deepEqual(await press(p, 'c'), SILENT);
    assert.equal(await owner(p), 'review');
    await p.context().close();
  });

  run('a full frame nobody had used yet gets the keys, and keeps them on its next page', async () => {
    const p = await visit('/framed'); await open(p); await useThePage(p); await moves(p);
    await p.locator('[data-review=inbox]').click();
    await deckOf(p).locator('#title').click();
    assert.deepEqual(await press(p, 'Escape'), SILENT);
    assert.equal(await expanded(p), 1, 'Esc closes the panel before the bar');
    await deckOf(p).evaluate(() => { location.href = '/deck?2'; }); await p.waitForTimeout(400);
    await moves(p); await press(p, 'Escape'); assert.equal(await expanded(p), 0);
    await p.context().close();
  });

  run('a small frame gets them only if it had them; a field does not get them back', async () => {
    let p = await visit('/small'); await open(p); await useThePage(p);
    await moves(p, p.mainFrame()); await p.context().close();
    p = await visit('/small'); await deckOf(p).locator('#field').click(); await open(p); await useThePage(p);
    await moves(p); assert.equal(await deckOf(p).locator('#field').inputValue(), '');
    await p.context().close();
    p = await visit('/'); await p.locator('#field').click(); await open(p); await useThePage(p);
    await moves(p); assert.equal(await p.locator('#field').inputValue(), '');
    await p.context().close();
  });

  run('another origin is left alone', async () => {
    const p = await visit('/foreign'); await open(p); await useThePage(p);
    assert.equal(await p.evaluate(() => document.activeElement === document.body), true);
    await moves(p, p.mainFrame()); await press(p, 'Escape', p.mainFrame()); assert.equal(await expanded(p), 0);
    await p.context().close();
  });

  run('from the keyboard, focus stays on the bar and its keys still work', async () => {
    const p = await visit('/framed'); await open(p);
    await p.locator('[data-review=more]').focus(); await p.keyboard.press('Enter');
    await p.getByRole('menuitem', { name: 'Use the page' }).focus(); await p.keyboard.press('Enter');
    await p.waitForFunction(() => window.__SAT_NATIVE__.usingPage); await p.waitForTimeout(80);
    assert.equal(await p.evaluate(() => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a.dataset.review || a.outerHTML.slice(0, 200); }), 'more');
    assert.deepEqual(await press(p, 'ArrowRight', p.mainFrame()), SILENT);
    await p.keyboard.press('Space'); await p.getByRole('menuitem', { name: 'Use the page' }).waitFor();
    await p.keyboard.press('Escape'); await p.locator('[data-mode=comment]').focus(); await p.keyboard.press('Enter');
    assert.equal(await owner(p), 'review', 'Enter pressed Comment');
    await p.context().close();
  });
  await Promise.all(jobs);
  assert.deepEqual(errors, []);
});
