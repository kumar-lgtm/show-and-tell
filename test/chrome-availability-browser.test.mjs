// A page that expands a same-origin frame over itself and makes every other
// child of <body> inert until it closes. Our controls stay usable; the page's
// own inert stays as the page set it.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/chrome-availability-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const SLIDES = `<!doctype html><title>Slides</title><style>html,body{margin:0;height:100%}button{width:100%;height:100%;border:0;font:40px system-ui}</style>
<button id="slide">Slide 1</button><script>let n=1;parent.presses=0;slide.onclick=()=>{slide.textContent='Slide '+(++n);parent.presses++}</script>`;
const PAGE = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deck</title><script src="/__review/loader.js"></script>
<style>body{margin:0;font:16px system-ui}iframe{border:0;width:400px;height:240px}iframe.full{position:fixed;inset:0;width:100%;height:100%;z-index:2147483000}</style>
<header id="top"><button id="menu">Menu</button></header><main id="copy"><h1>Deck</h1><button id="expand">Expand</button></main>
<iframe id="deck" src="/slides"></iframe><aside id="dialog"><button id="ready">Ready</button><div id="off" inert><button>Not yet</button></div></aside>
<footer id="always" inert><button>Later</button></footer>
<script>
let held=[];
window.enter=()=>{deck.classList.add('full');held=[...document.body.children].filter(n=>n!==deck&&!n.inert);for(const n of held)n.inert=true};
window.leave=()=>{deck.classList.remove('full');for(const n of held)n.inert=false;held=[]};
expand.onclick=enter;addEventListener('keydown',e=>{if(e.key==='F9')leave()});
</script>`;

test('our controls while the page makes everything around a frame inert', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 90000 }, async (t) => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle: build } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { code } = await build();
  let app;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(code); }
    if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(path === '/slides' ? SLIDES : PAGE);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  app = createReviewApp({ name: uniqueName('availability'), base: '/__review', origins: [origin] });
  let browser;
  const errors = [];
  t.after(async () => { await browser?.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });
  browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});

  const visit = async (options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    await context.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
    const p = await context.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.stack || e.message));
    await p.goto(origin);
    await p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
    return p;
  };
  /** Which direct children of <body> are inert: the page's by id, ours counted. */
  const inert = (p) => p.evaluate(() => {
    const all = [...document.body.children].filter((n) => n.inert), ours = all.filter((n) => n.matches('#sat-root,[data-feedback-toolbar]'));
    return { page: all.filter((n) => !ours.includes(n)).map((n) => n.id || n.localName), ours: ours.length };
  });
  const presses = (p) => p.evaluate(() => window.presses);
  const HELD = ['top', 'copy', 'dialog', 'always', 'script'];

  await t.test('the bar and a panel work over the frame, and the page keeps its own inert until it leaves', async () => {
    const p = await visit();
    assert.ok(await p.evaluate(() => document.querySelectorAll('body > .sk-edit-ui[data-feedback-toolbar]').length) > 0, 'shadow hosts sit beside the page');
    await p.locator('#expand').click();
    assert.deepEqual(await inert(p), { page: HELD, ours: 0 });
    // The frame still gets a press that is meant for it.
    await p.mouse.click(300, 200);
    assert.equal(await presses(p), 1);
    await p.locator('.sat-shell').click();
    await p.locator('.sat-shell.expanded').waitFor();
    await p.locator('[data-review=inbox]').click();
    const panel = p.locator('section.panel[data-mode=inbox]'); await panel.waitFor();
    await panel.getByRole('button', { name: /^Close/ }).first().click();
    await panel.waitFor({ state: 'hidden' });
    await p.locator('[data-review=inbox]').focus(); await p.keyboard.press('Enter'); await panel.waitFor();
    assert.equal(await presses(p), 1, 'no press on our controls reached the frame');
    assert.deepEqual(await inert(p), { page: HELD, ours: 0 }, 'the page is still held');
    await p.evaluate(() => leave());
    assert.deepEqual(await inert(p), { page: ['always'], ours: 0 });
    assert.equal(await p.locator('#off').evaluate((n) => n.inert), true, 'what a dialog disabled stays disabled');
    await panel.getByRole('button', { name: /^Close/ }).first().click();
    await panel.waitFor({ state: 'hidden' });
    await p.context().close();
  });

  await t.test('focus in our controls survives, a host added later is covered, and our own hidden controls stay inert', async () => {
    const p = await visit();
    assert.equal(await p.locator('.sat-controls').evaluate((n) => n.inert), true, 'collapsed');
    await p.evaluate(() => enter());
    assert.equal(await p.locator('.sat-controls').evaluate((n) => n.inert), true, 'still collapsed');
    await p.evaluate(() => leave());
    await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor();
    await p.locator('[data-review=inbox]').focus();
    await p.evaluate(async () => { enter(); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
    assert.equal(await p.evaluate(() => document.activeElement?.dataset.review), 'inbox');
    const late = await p.evaluate(async () => {
      const ours = document.createElement('div'), theirs = document.createElement('div');
      ours.setAttribute('data-feedback-toolbar', ''); ours.inert = theirs.inert = true;
      document.body.append(ours, theirs); await Promise.resolve();
      const out = [ours.inert, theirs.inert]; ours.remove(); theirs.remove(); return out;
    });
    assert.deepEqual(late, [false, true]);
    await p.context().close();
  });

  await t.test('a page that insists wins, and does not hang the tab', async () => {
    const p = await visit();
    const n = await p.evaluate(async () => {
      const root = document.getElementById('sat-root'); let puts = 0;
      const o = new MutationObserver(() => { if (!root.inert) { puts++; root.inert = true; } });
      o.observe(root, { attributes: true, attributeFilter: ['inert'] });
      root.inert = true; await new Promise((r) => setTimeout(r, 100)); o.disconnect();
      return { puts, inert: root.inert };
    });
    assert.equal(n.inert, true); assert.ok(n.puts <= 10, String(n.puts));
    await p.context().close();
  });

  await t.test('the viewport simulator still holds our other hosts, and gives them back', async () => {
    const p = await visit();
    await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor();
    await p.evaluate(() => window.__SAT_REVIEW__.focusViewport());
    await p.locator('section.panel .devices button').first().click();
    await p.waitForFunction(() => window.__SAT_SIMULATOR__);
    assert.equal(await p.locator('#sat-root').evaluate((n) => n.inert), true);
    await p.evaluate(() => window.__SAT_SIMULATOR__.close());
    assert.deepEqual(await inert(p), { page: ['always'], ours: 0 });
    await p.context().close();
  });

  await t.test('on a phone, a tap on the bar is ours and not the frame’s', async () => {
    const p = await visit({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await p.locator('#expand').tap();
    await p.locator('.sat-shell').tap(); await p.locator('.sat-shell.expanded').waitFor();
    await p.locator('[data-review=inbox]').tap();
    await p.locator('section.panel[data-mode=inbox]').waitFor();
    assert.equal(await presses(p), 0);
    assert.deepEqual(await inert(p), { page: HELD, ours: 0 });
    await p.context().close();
  });
  assert.deepEqual(errors, []);
});
