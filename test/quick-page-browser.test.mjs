// Use the page, one press from the open bar: clicks and typing reach the page,
// Comment takes them back, and nothing typed or recorded is lost on the way.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/quick-page-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const PAGE = `<!doctype html><title>Sample</title><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script>
<style>body{margin:0;padding:24px;font:16px system-ui}button,input{padding:10px}</style>
<h1 id="headline">Sample page</h1><button id="counter">Clicked 0</button><p><input id="name" aria-label="Name"></p>
<script>let n=0;counter.onclick=()=>counter.textContent='Clicked '+(++n)</script>`;

test('Use the page from the bar', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 120000 }, async (t) => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs'); // sets a temporary store
  const { createReviewApp } = await import('../server/app.js');
  const { code } = await bundle();
  let app;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(code); }
    if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE);
  });
  let browser;
  t.after(async () => { await browser?.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  app = createReviewApp({ name: uniqueName('quick-page'), base: '/__review', origins: [origin], config: {} });
  browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});
  const errors = [], shots = process.env.SHOW_AND_TELL_SCREENSHOTS;
  if (shots) mkdirSync(shots, { recursive: true });

  const visit = async (options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    await context.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
    const p = await context.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.stack || e.message));
    await p.goto(origin);
    await p.waitForFunction(() => window.__SAT_NATIVE__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
    await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor();
    await p.waitForTimeout(900); // the bar settles its width after opening
    return p;
  };
  const use = (p) => p.getByRole('button', { name: 'Use the page', exact: true });
  const pressed = (l) => l.getAttribute('aria-pressed');
  const popup = (p) => p.locator('[data-annotation-popup]');
  const count = (p) => p.locator('#counter').textContent();
  const shot = async (p, name) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png` }); };

  await t.test('desktop: one press each way, by mouse and keyboard, with the bar open', async () => {
    const p = await visit(), comment = p.locator('[data-mode=comment]');
    assert.equal(await pressed(use(p)), 'false');
    await use(p).hover();
    const tip = p.locator('[data-bar-tip]'); await tip.waitFor();
    assert.match(await tip.textContent(), /^Use the page: click and type/);
    await use(p).click();
    assert.deepEqual([await pressed(use(p)), await pressed(comment)], ['true', 'false']);
    await p.getByText('Clicks go to the page.', { exact: false }).waitFor();
    await shot(p, 'desktop-on');
    await p.locator('#counter').click(); assert.equal(await count(p), 'Clicked 1');
    await p.locator('#name').click(); await p.keyboard.type('Sample words');
    assert.equal(await p.locator('#name').inputValue(), 'Sample words');
    assert.equal(await popup(p).count(), 0);
    assert.equal(await p.locator('.sat-shell.expanded').count(), 1, 'the bar stays open');
    await comment.click();
    await p.getByText('Clicks go to the page.', { exact: false }).waitFor({ state: 'hidden', timeout: 500 });
    assert.deepEqual([await pressed(use(p)), await pressed(comment)], ['false', 'true']);
    await use(p).focus(); await p.keyboard.press('Enter'); assert.equal(await pressed(use(p)), 'true');
    await p.keyboard.press('Space'); assert.equal(await pressed(comment), 'true', 'a second press is Comment');
    await p.locator('#counter').click();
    assert.equal(await count(p), 'Clicked 1'); assert.equal(await popup(p).count(), 1, 'a click is a note again');
    await p.context().close();
  });

  await t.test('from Edit text and Tweak, and in step with More', async () => {
    const p = await visit();
    for (const [mode, api] of [['edit', '__SAT_EDIT__'], ['tweak', '__SAT_TWEAK__']]) {
      await p.locator(`[data-mode=${mode}]`).click(); await p.waitForFunction((k) => window[k].active, api);
      await use(p).click();
      assert.equal(await p.evaluate((k) => !!window[k].active, api), false, `${mode} is off`);
      assert.equal(await pressed(use(p)), 'true');
    }
    await p.locator('#counter').click(); assert.equal(await count(p), 'Clicked 1');
    const more = async () => { await p.locator('[data-review=more]').click(); return p.getByRole('menuitem', { name: /^Use the page/ }); };
    let item = await more(); assert.match(await item.textContent(), /On$/); await item.click();
    assert.equal(await pressed(p.locator('[data-mode=comment]')), 'true');
    item = await more(); await item.click(); assert.equal(await pressed(use(p)), 'true');
    await p.context().close();
  });

  await t.test('a note being written and a recording both stay as they are', async () => {
    const p = await visit(), field = popup(p).locator('textarea');
    await p.locator('#headline').click(); await field.fill('Keep these words');
    await use(p).click();
    assert.equal(await field.inputValue(), 'Keep these words'); assert.equal(await pressed(use(p)), 'false');
    await p.getByText('Finish or cancel the note first.').waitFor();
    await field.fill(''); await use(p).click();
    await popup(p).waitFor({ state: 'detached' }); assert.equal(await pressed(use(p)), 'true', 'an empty note gives way');
    await p.locator('[data-mode=comment]').click();
    await p.evaluate(() => { window.__SAT_VOICE_RECORDING__ = true; });
    await use(p).click();
    assert.equal(await pressed(use(p)), 'false');
    assert.equal(await p.evaluate(() => window.__SAT_VOICE_RECORDING__), true);
    await p.getByText('Stop recording first', { exact: false }).waitFor();
    await p.context().close();
  });

  for (const width of [280, 303, 320, 350, 390, 820]) await t.test(`touch at ${width}px: whole 44px controls, tap to use and to comment`, async () => {
    const p = await visit({ viewport: { width, height: 740 }, hasTouch: true, isMobile: true });
    const clipped = () => p.evaluate(() => {
      const bar = document.querySelector('.sat-shell').getBoundingClientRect();
      const all = [...document.querySelectorAll('.sat-controls button')].filter((b) => b.offsetParent).map((b) => ({ b, r: b.getBoundingClientRect() }));
      const bad = all.filter(({ b, r }, i) => r.width < 43.5 || r.height < 43.5 || r.left < bar.left - 1 || r.right > bar.right + 1 || b.scrollWidth > b.clientWidth + 1
        || all.some((o, j) => j > i && r.left < o.r.right - 1 && o.r.left < r.right - 1)).map(({ b, r }) => [b.dataset.review || b.ariaLabel, r.left, r.width]);
      return bar.left < 0 || bar.right > innerWidth ? [['bar', bar.left, bar.width]] : bad;
    });
    assert.deepEqual(await clipped(), []); await shot(p, `touch-${width}`);
    await use(p).tap(); await p.waitForTimeout(450);
    assert.equal(await pressed(use(p)), 'true'); assert.deepEqual(await clipped(), []);
    await shot(p, `touch-${width}-on`);
    await p.locator('#counter').tap(); assert.equal(await count(p), 'Clicked 1'); assert.equal(await popup(p).count(), 0);
    if (width < 600) {
      const pick = p.locator('[data-review=mode]');
      assert.equal(await pick.getAttribute('aria-label'), 'Mode: Use the page. Change mode');
      await pick.tap(); await p.getByRole('menuitemradio', { name: /^Comment/ }).tap();
      assert.match(await pick.getAttribute('aria-label'), /^Mode: Comment/);
    } else await p.locator('[data-mode=comment]').tap();
    assert.equal(await pressed(use(p)), 'false');
    await p.locator('#counter').tap(); await popup(p).waitFor(); assert.equal(await count(p), 'Clicked 1');
    await p.context().close();
  });
  assert.deepEqual(errors, []);
});
