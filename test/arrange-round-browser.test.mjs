// Opt in after building: SHOW_AND_TELL_BROWSER_TESTS=1 SHOW_AND_TELL_PLAYWRIGHT=<module path> node --test test/arrange-round-browser.test.mjs
// Layout moves inside the real toolbar: opened from More, saved to the page's
// own session through the review server, listed in the inbox, ready to Send.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const HTML = `<!doctype html><meta charset="utf-8"><title>Shop</title><script src="/__review/loader.js"></script><style>
  body{margin:0;font:16px/1.5 system-ui} main{padding:20px 40px;width:700px} section{height:140px;margin:0 0 20px;background:#eef1f6}
</style><main><section id="hero"><h1>Shop</h1></section><section id="pricing"><h2>Pricing</h2></section><section id="faq"><h2>FAQ</h2></section></main>
<script>window.clicks=0;document.addEventListener('click',e=>{if(e.target.closest('main'))clicks++});</script>`;

test('layout moves in the review round', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 120000 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  let app;
  const server = createServer((req, res) => {
    if (req.url.startsWith('/__review/')) return app.handler(req, res, new URL(req.url, 'http://x').pathname.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(HTML);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  app = createReviewApp({ name: uniqueName('arrange-round'), base: '/__review', origins: [origin], config: { critique: true, agentWork: true, layoutIntent: true } });
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });
  const errors = [];
  const visit = async (options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    await context.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
    const p = await context.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.message));
    p.posts = []; p.on('request', (r) => { if (r.method() !== 'GET' && /annotations/.test(r.url())) p.posts.push(`${r.method()} ${new URL(r.url()).pathname.split('__ag/')[1].replace(/(ann|ses|sess)_\w+/g, ':id')}`); });
    await p.goto(origin);
    await p.waitForFunction(() => window.__SAT_REVIEW__);
    await p.locator('[data-sat-toolbar] .sat-shell').click();
    await p.locator('[data-review=more]').waitFor();
    return p;
  };
  const ui = (p) => p.locator('[data-sk-arrange]');
  const act = (p, name) => ui(p).locator(`[data-act="${name}"]`);
  const openArrange = async (p) => { await p.locator('[data-review=more]').click(); await p.getByRole('menuitem', { name: /Layout moves/ }).click(); await ui(p).getByRole('dialog').waitFor(); };
  const stored = async (path = '/') => (await (await fetch(`${origin}/__review/__ag/sessions?author=all`)).json()).sessions.filter((s) => new URL(s.url).pathname === path).flatMap((s) => s.annotations);
  const move = async (p, sel = '#pricing') => { const b = await p.locator(sel).boundingBox(); await p.mouse.move(b.x + 300, b.y + 90); await p.mouse.down(); await p.mouse.move(b.x + 330, b.y + 260, { steps: 5 }); await p.mouse.up(); };
  const until = async (what, fn) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail(what); };

  await t.test('a move is one signed note on the server, in the inbox, and never asked about again', async () => {
    const p = await visit(), html = await p.evaluate(() => document.querySelector('main').outerHTML);
    await openArrange(p);
    assert.equal(await p.evaluate(() => document.documentElement.hasAttribute('data-sat-picking')), false, 'the comment picker stands aside');
    await move(p);
    assert.equal(await p.locator('[data-annotation-popup]').count(), 0, 'no comment box opened');
    await ui(p).locator('#why').fill('Price after the questions');
    await act(p, 'commit').click();
    await ui(p).locator('[data-act^="withdraw"]').waitFor();
    assert.deepEqual(p.posts, ['POST sessions/:id/annotations', 'PATCH annotations/:id']);
    const [note, ...rest] = await stored();
    assert.equal(rest.length, 0); assert.match(note.id, /^ann_/);
    assert.deepEqual([note.kind, note.reviewer, note.note, note.viewport.name, note.elementPath], ['rearrange', 'Ana', 'Price after the questions', 'desktop', '#pricing']);
    assert.equal(await p.evaluate(() => localStorage.getItem('sk-native-unsent')), null, 'nothing waits in the comment outbox');
    assert.deepEqual(await p.evaluate(() => [document.querySelector('main').outerHTML, clicks]), [html, 0], 'the page is untouched');
    // A second one with no reason: the old prompt must stay away.
    await act(p, 'piece:card').focus(); await p.keyboard.press('Enter');
    await p.keyboard.press('ArrowRight'); await p.keyboard.press('Control+Enter');
    await until('the placeholder is stored', async () => (await stored()).length === 2);
    await p.waitForTimeout(2500); // the stream has brought it back
    assert.equal(await p.getByRole('dialog', { name: 'Explain this layout change' }).count(), 0);
    // The inbox button works over the layer, and closes it.
    await p.locator('[data-review=inbox]').click();
    await ui(p).waitFor({ state: 'detached' });
    await p.getByText(/Place card here/).first().waitFor();
    await p.getByText('Price after the questions').first().waitFor();
    await p.getByRole('button', { name: /^Send 2/ }).first().waitFor();
    await p.context().close();
  });

  await t.test('Esc closes it, focus stays on the bar, and the other modes work', async () => {
    const p = await visit(); await openArrange(p);
    await p.keyboard.press('Escape'); await ui(p).waitFor({ state: 'detached' });
    assert.equal(await p.evaluate(() => !!document.activeElement.closest('[data-sat-toolbar]')), true);
    assert.equal(await p.evaluate(() => document.documentElement.hasAttribute('data-sat-picking')), true, 'commenting again');
    for (const mode of ['edit', 'tweak', 'comment']) {
      await openArrange(p); await p.locator(`[data-mode=${mode}]`).click();
      await ui(p).waitFor({ state: 'detached' });
      await until(`${mode} is on`, () => p.locator(`[data-mode=${mode}]`).getAttribute('aria-pressed').then((v) => v === 'true'));
    }
    await openArrange(p); await act(p, 'close').click(); await ui(p).waitFor({ state: 'detached' });
    await p.locator('#hero h1').click(); await p.locator('[data-annotation-popup]').waitFor();
    await p.context().close();
  });

  await t.test('a route change closes it, keeps the change, and never files it under the new page', async () => {
    const p = await visit(), had = (await stored()).length;
    await openArrange(p); await move(p, '#faq');
    await p.evaluate(() => history.pushState({}, '', '/pricing'));
    await ui(p).waitFor({ state: 'detached' });
    await until('the new page has its session', async () => (await p.evaluate(() => window.__SAT_NATIVE__.notes.page)) === '/pricing');
    await openArrange(p); await act(p, 'commit').click();
    assert.match(await ui(p).locator('[role=status]').textContent(), /another page/);
    assert.deepEqual([p.posts, (await stored('/pricing')).length], [[], 0]);
    await p.evaluate(() => history.pushState({}, '', '/'));
    await ui(p).waitFor({ state: 'detached' });
    await openArrange(p); await act(p, 'commit').click();
    await until('stored on its own page', async () => (await stored()).length === had + 1);
    assert.equal((await stored('/pricing')).length, 0);
    await p.context().close();
  });

  await t.test('a failed save is retried by the reviewer only, as the same note', async () => {
    const p = await visit(), had = (await stored()).length; let down = true;
    await p.route(/sessions\/[^/]+\/annotations$/, (r) => (down ? r.fulfill({ status: 503, body: '{}' }) : r.continue()));
    await openArrange(p); await move(p, '#hero'); await act(p, 'commit').click();
    await until('it can be tried again', () => act(p, 'commit').isEnabled());
    assert.equal(await p.evaluate(() => localStorage.getItem('sk-native-unsent')), null);
    down = false;
    await p.evaluate(() => document.dispatchEvent(new CustomEvent('show-and-tell:health', { detail: { ok: true } })));
    await p.waitForTimeout(500); assert.equal((await stored()).length, had, 'nothing was sent behind the reviewer');
    await act(p, 'commit').click();
    await until('stored once', async () => (await stored()).length === had + 1);
    await p.context().close();
  });
  assert.deepEqual(errors, []);
});
