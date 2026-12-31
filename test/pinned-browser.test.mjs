// Notes on things held to the window: each keeps its own marker, where it was left.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/pinned-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const HEAD = '<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">';
const LOADER = '<script src="/__review/loader.js"></script>';
const DECK = '<style>body{margin:0}canvas{position:fixed;inset:0;width:100%;height:100%;background:#cde}#next{position:fixed;right:0;top:0;width:120px;height:60px}</style><canvas></canvas><button id="next">Next</button>';
const FRAMED = '<style>body{margin:0}iframe{position:fixed;inset:0;width:100%;height:100%;border:0}</style><iframe src="/slides"></iframe>';
const PAGES = { '/': LOADER + DECK, '/framed': LOADER + FRAMED, '/slides': DECK };

test('pinned notes keep their place and never cover each other', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 60000 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { code } = await bundle();
  let app;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(code); }
    if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(HEAD + (PAGES[path] || ''));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  app = createReviewApp({ name: uniqueName('pinned'), base: '/__review', origins: [origin], config: {} });
  const browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });

  const visit = async (path, width = 1000) => {
    const context = await browser.newContext({ viewport: { width, height: 700 }, hasTouch: width < 768 });
    await context.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
    const p = await context.newPage(); p.setDefaultTimeout(6000);
    await p.goto(origin + path);
    await p.waitForFunction(() => window.__SAT_NATIVE__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
    await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor();
    return p;
  };
  let p = await visit('/');
  const popup = () => p.locator('[data-annotation-popup]'), marker = (words) => p.locator(`[data-annotation-marker][aria-label*="${words}"]`);
  const note = async (x, y, words) => {
    await p.mouse.click(x, y); await popup().locator('textarea').fill(words);
    await popup().getByRole('button', { name: 'Add', exact: true }).click(); await popup().waitFor({ state: 'detached' });
  };
  const more = async (name) => { await p.locator('[data-review=more]').click(); await p.getByRole('menuitem', { name }).click(); };
  await note(940, 40, 'Button one'); await note(940, 40, 'Button two');
  await note(400, 350, 'Canvas one');
  // The first marker now sits on that very place: put markers away to press it again.
  await more('Hide markers');
  await note(400, 350, 'Canvas two');
  await more('Show markers');

  const all = ['Button one', 'Button two', 'Canvas one', 'Canvas two'];
  const middle = async (words) => { await marker(words).waitFor(); const b = await marker(words).boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const near = (at, x, y, by, what) => assert.ok(Math.hypot(at.x - x, at.y - y) <= by, `${what}: ${JSON.stringify(at)}, wanted ${x},${y}`);
  const eachOpens = async (list = all) => {
    for (const words of list) {
      await marker(words).click(); // fails when another marker takes the press
      assert.equal(await popup().locator('textarea').inputValue(), words);
      await p.keyboard.press('Escape'); await popup().waitFor({ state: 'detached' });
    }
  };
  near(await middle('Canvas one'), 400, 350, 2, 'where it was left'); near(await middle('Canvas two'), 400, 350, 30, 'beside it');
  await eachOpens();

  // Positions follow a resize within a viewport class. A phone has its own notes.
  await p.setViewportSize({ width: 800, height: 560 });
  await p.waitForFunction(() => document.querySelector('[aria-label*="Canvas one"]').getBoundingClientRect().right < 350);
  near(await middle('Canvas one'), 320, 280, 2, 'same share after resize');
  await eachOpens();
  p = await visit('/', 400);
  await note(340, 40, 'Phone one'); await note(340, 40, 'Phone two');
  await note(160, 350, 'Phone canvas');
  await p.setViewportSize({ width: 320, height: 560 });
  await p.waitForFunction(() => {
    const pins = [...document.querySelectorAll('[data-annotation-marker]')];
    return pins.length === 3 && pins.every(n => { const r = n.getBoundingClientRect(); return r.width && r.right <= innerWidth; });
  });
  near(await middle('Phone canvas'), 128, 280, 2, 'the same place, narrow');
  const mobile = ['Phone one', 'Phone two', 'Phone canvas'];
  for (const words of mobile) { const b = await marker(words).boundingBox(); assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.width <= 320 && b.y + b.height <= 560, words + JSON.stringify(b)); }
  await eachOpens(mobile);

  // Two on one button of a deck in a full-screen frame.
  p = await visit('/framed');
  await p.frameLocator('iframe').locator('#next').waitFor();
  await note(940, 40, 'Framed one'); await note(940, 40, 'Framed two');
  await eachOpens(['Framed one', 'Framed two']);
});
