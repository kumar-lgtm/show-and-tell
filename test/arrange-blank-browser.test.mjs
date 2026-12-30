// Opt in after building: SHOW_AND_TELL_BROWSER_TESTS=1 SHOW_AND_TELL_PLAYWRIGHT=<module path> node --test test/arrange-blank-browser.test.mjs
// Blank canvas and kept drafts inside the real toolbar and review server: every
// reload here is a real page load, and what the agent reads is the CLI's own words.
// SHOW_AND_TELL_SCREENSHOTS=<dir> keeps pictures.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const page = (faq) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shop</title><script src="/__review/loader.js"></script><style>
  body{margin:0;font:16px/1.5 system-ui} main{padding:20px 40px;max-width:700px} section{height:140px;margin:0 0 20px;background:#eef1f6}
</style><main><section id="hero"><h1>Shop</h1><a id="link" href="/other">Other</a></section><section id="pricing"><h2>Pricing</h2></section>${faq}</main>`;
const FAQ = '<section id="faq"><h2>FAQ</h2></section>';

test('blank canvas and kept drafts in the review round', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 180000 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { cleanup, uniqueName, CLI, STORE } = await import('./_seed.mjs');
  const { execFileSync } = await import('node:child_process');
  const { createReviewApp } = await import('../server/app.js');
  const { describeAnnotation } = await import('../server/format.js');
  let app, faq = FAQ; const name = uniqueName('arrange-blank');
  const server = createServer((req, res) => {
    if (req.url.startsWith('/__review/')) return app.handler(req, res, new URL(req.url, 'http://x').pathname.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(page(faq));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  app = createReviewApp({ name, base: '/__review', origins: [origin], config: { critique: true, agentWork: true, layoutIntent: true } });
  const browser = await chromium.launch(), shots = process.env.SHOW_AND_TELL_SCREENSHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });
  const errors = [];
  const ready = async (p) => {
    await p.waitForFunction(() => window.__SAT_REVIEW__);
    await p.locator('[data-sat-toolbar] .sat-shell').click();
    await p.locator('[data-review=more]').waitFor();
    await p.waitForFunction(() => window.__SAT_NATIVE__.notes.page === location.pathname);
  };
  const visit = async (who = 'Ana', options = {}, path = '/') => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    await context.addInitScript((n) => { if (!localStorage.getItem('feedback-toolbar-reviewer')) localStorage.setItem('feedback-toolbar-reviewer', n); }, who);
    const p = await context.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.message));
    p.posts = []; p.on('request', (r) => { if (r.method() !== 'GET' && /annotations/.test(r.url())) p.posts.push(`${r.method()} ${new URL(r.url()).pathname.split('__ag/')[1].replace(/(ann|ses|sess)_\w+/g, ':id')}`); });
    await p.goto(origin + path); await ready(p); return p;
  };
  const reload = async (p) => { await p.reload(); await ready(p); };
  const ui = (p) => p.locator('[data-sk-arrange]'), act = (p, n) => ui(p).locator(`[data-act="${n}"]`), says = (p) => ui(p).locator('[role=status]').textContent();
  const openArrange = async (p) => { await p.locator('[data-review=more]').click(); await p.getByRole('menuitem', { name: /Layout moves/ }).click(); await ui(p).getByRole('dialog').waitFor(); };
  const openBlank = async (p) => { await openArrange(p); await ui(p).getByRole('button', { name: /Blank canvas/ }).click(); await ui(p).locator('.paper').waitFor(); };
  const stored = async (path = '/') => (await (await fetch(`${origin}/__review/__ag/sessions?author=all`)).json()).sessions.filter((s) => new URL(s.url).pathname === path).flatMap((s) => s.annotations);
  const blocks = (p) => ui(p).locator('.block').evaluateAll((l) => l.map((n) => n.getAttribute('aria-label')));
  const kept = (p) => p.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('sk-layout-draft:')).length);
  const until = async (what, fn) => { for (let i = 0; i < 60; i++) { if (await fn()) return; await new Promise((r) => setTimeout(r, 100)); } assert.fail(what); };
  const shot = async (p, file) => { if (shots) await p.screenshot({ path: `${shots}/${file}.png` }); };
  const pull = async (p, from, to) => { await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(...to, { steps: 5 }); await p.mouse.up(); };
  const moveIt = async (p, sel) => { const b = await p.locator(sel).boundingBox(); await pull(p, [b.x + 300, b.y + 90], [b.x + 330, b.y + 150]); };
  let html;

  await t.test('sketch a page, reload in the middle, review it, add it once, and the agent can read it', async () => {
    const p = await visit(); html = await p.evaluate(() => document.querySelector('main').outerHTML);
    await openBlank(p);
    await act(p, 'b-add:section').click(); await ui(p).locator('#b-label').fill('Hero');
    await act(p, 'b-add:card').click(); await ui(p).locator('#b-label').fill('Solo');
    // Drag it on the paper: window pixels become the new page's own.
    const paper = await ui(p).locator('.paper').boundingBox(), scale = paper.width / 1280, card = await ui(p).locator('.block.on').boundingBox();
    await pull(p, [card.x + card.width / 2, card.y + card.height / 2], [card.x + card.width / 2 + 200 * scale, card.y + card.height / 2 + 40 * scale]);
    await ui(p).locator('[data-place=x]').fill('240'); await p.keyboard.press('Enter');
    await ui(p).locator('[data-place=y]').fill('350'); await p.keyboard.press('Enter');
    const c = await ui(p).locator('.block.on').boundingBox();
    await pull(p, [c.x + c.width, c.y + c.height], [c.x + c.width + 100 * scale, c.y + c.height + 50 * scale]);
    const sized = (await blocks(p))[1]; assert.match(sized, /^Card “Solo”, 4(19|20|21)×2(69|70|71) at 240, 350$/);
    await act(p, 'b-undo').click(); assert.equal((await blocks(p))[1], 'Card “Solo”, 320×220 at 240, 350');
    await act(p, 'b-redo').click(); assert.equal((await blocks(p))[1], sized);
    await ui(p).locator('#b-name').fill('Plans'); await shot(p, 'blank-edit');
    const was = await blocks(p);
    await reload(p); assert.deepEqual(p.posts, [], 'a reload sends nothing');
    await openArrange(p); assert.match(await act(p, 'blank').textContent(), /2 blocks, not added yet/);
    await act(p, 'blank').click();
    assert.deepEqual(await blocks(p), was); assert.equal(await ui(p).locator('#b-name').inputValue(), 'Plans');
    await act(p, 'b-undo').click(); assert.equal((await blocks(p))[1], 'Card “Solo”, 320×220 at 240, 350', 'undo works across the reload');
    // Reviewed first: nothing can be added from the editing view.
    assert.equal(await act(p, 'b-commit').isVisible(), false);
    await act(p, 'b-review').click();
    assert.deepEqual(await ui(p).locator('.lines li').allTextContents(), ['Section “Hero”, 1280×280 at x 0, y 0, full width', 'Card “Solo”, 320×220 at x 240, y 350, below 1']);
    await ui(p).locator('#b-why').fill('People ask for prices'); await shot(p, 'blank-review');
    assert.deepEqual(p.posts, []);
    await act(p, 'b-commit').dblclick(); await ui(p).locator('[data-act^=withdraw]').waitFor();
    assert.deepEqual(p.posts, ['POST sessions/:id/annotations', 'PATCH annotations/:id'], 'a double press is one note');
    const [note, ...rest] = await stored(); assert.equal(rest.length, 0);
    assert.deepEqual([note.kind, note.reviewer, note.note, note.placement.componentType, note.layout.blocks.length], ['placement', 'Ana', 'People ask for prices', 'new page', 2]);
    const cli = execFileSync(process.execPath, [CLI, 'feedback', name, 'list'], { encoding: 'utf8', env: { ...process.env, SHOW_AND_TELL_STORE: STORE } });
    assert.match(cli, /NEW PAGE — sketch for a separate page/); assert.match(cli, /“Plans”\. A new page, not a change to this one/); assert.match(cli, /2\. Card “Solo”, 320×220 at x 240, y 350, below 1/); assert.match(cli, /People ask for prices/);
    assert.equal(describeAnnotation(note).actionable, true);
    assert.equal(await ui(p).locator('.ghost').count(), 0, 'no outline of it on this page');
    assert.equal(await p.locator(`[data-kit-note="${note.id}"]`).count(), 0, 'and no marker');
    assert.equal(await kept(p), 0);
    await reload(p); await openArrange(p); assert.match(await act(p, 'blank').textContent(), /Sketch a new page/);
    await p.waitForTimeout(1500);
    assert.equal((await stored()).length, 1, 'nothing is filed again after a reload');
    assert.equal(await p.getByRole('dialog', { name: 'Explain this layout change' }).count(), 0);
    assert.equal(await p.evaluate(() => document.querySelector('main').outerHTML), html, 'the project is untouched');
    await p.context().close();
  });

  await t.test('the keyboard alone, and taking it back keeps the drawing', async () => {
    const p = await visit(), had = (await stored()).length; await openArrange(p);
    await act(p, 'blank').focus(); await p.keyboard.press('Enter');
    assert.equal(await p.evaluate(() => document.querySelector('[data-sk-arrange]').shadowRoot.activeElement.dataset.act), 'b-add:section');
    await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); // Card
    await p.keyboard.press('ArrowRight'); await p.keyboard.press('Shift+ArrowDown');
    assert.deepEqual(await blocks(p), ['Card, 320×220 at 41, 10']);
    await p.keyboard.press('Tab'); await p.keyboard.press('Shift+ArrowRight'); assert.deepEqual(await blocks(p), ['Card, 330×220 at 41, 10']);
    await p.keyboard.press('Shift+Tab'); await p.keyboard.press('Enter'); await p.keyboard.type('Quotes'); await p.keyboard.press('Escape');
    assert.deepEqual(await blocks(p), ['Card “Quotes”, 330×220 at 41, 10']);
    await p.keyboard.press('Delete'); assert.deepEqual(await blocks(p), []);
    await p.keyboard.press('ControlOrMeta+z'); assert.deepEqual(await blocks(p), ['Card “Quotes”, 330×220 at 41, 10']);
    // Tab never lands in the page that cannot be seen.
    for (let i = 0; i < 40; i++) { await p.keyboard.press('Tab'); assert.equal(await p.evaluate(() => !!document.activeElement.closest('main')), false); }
    await ui(p).locator('.block').focus(); await p.keyboard.press('ControlOrMeta+Enter'); await p.keyboard.press('ControlOrMeta+Enter');
    await until('added', async () => (await stored()).length === had + 1);
    await ui(p).locator('[data-act^=withdraw]').click(); await until('taken back', async () => (await stored()).at(-1).status === 'dismissed');
    await until('a draft again', async () => /1 block, not added yet/.test(await act(p, 'blank').textContent()));
    // Esc steps out one level at a time and loses nothing.
    await act(p, 'blank').click(); await act(p, 'b-review').click();
    await p.keyboard.press('Escape'); assert.equal(await act(p, 'b-review').isVisible(), true);
    await p.keyboard.press('Escape'); assert.equal(await ui(p).locator('.paper').isVisible(), false);
    await p.keyboard.press('Escape'); await ui(p).waitFor({ state: 'detached' });
    await openBlank(p); assert.equal((await blocks(p)).length, 1);
    await act(p, 'b-discard').click(); assert.match(await says(p), /again/); assert.equal(await kept(p), 1);
    await act(p, 'b-discard').click(); assert.equal(await kept(p), 0);
    assert.equal((await stored()).length, had + 1);
    await p.context().close();
  });

  await t.test('a sketch stays with its page and its reviewer', async () => {
    const p = await visit(), before = (await stored()).length; await openBlank(p); await act(p, 'b-add:form').click();
    await p.evaluate(() => history.pushState({}, '', '/other')); await ui(p).waitFor({ state: 'detached' });
    await until('the other page has its session', () => p.evaluate(() => window.__SAT_NATIVE__.notes.page === '/other'));
    await openArrange(p); assert.match(await act(p, 'blank').textContent(), /Sketch a new page/);
    await act(p, 'blank').click(); assert.deepEqual(await blocks(p), []); await act(p, 'b-add:text').click();
    await p.evaluate(() => history.pushState({}, '', '/')); await ui(p).waitFor({ state: 'detached' });
    await until('back', () => p.evaluate(() => window.__SAT_NATIVE__.notes.page === '/'));
    await openBlank(p); assert.match((await blocks(p))[0], /^Form/); await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    await p.evaluate(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ben')); await reload(p);
    await openArrange(p); assert.match(await act(p, 'blank').textContent(), /Sketch a new page/, 'Ben does not see it');
    await p.evaluate(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana')); await reload(p);
    await openArrange(p); assert.match(await act(p, 'blank').textContent(), /1 block, not added yet/);
    assert.equal((await stored()).length, before); assert.equal((await stored('/other')).length, 0);
    await p.context().close();
  });

  await t.test('an ordinary move comes back after a reload, and is added once', async () => {
    const p = await visit(), had = (await stored()).length; await openArrange(p); await moveIt(p, '#faq');
    await ui(p).locator('#why').fill('Later'); await reload(p); assert.deepEqual(p.posts, []);
    await openArrange(p); assert.match(await says(p), /Your draft is back/);
    assert.equal(await ui(p).locator('#why').inputValue(), 'Later'); assert.match(await ui(p).locator('dl').textContent(), /30px right and 60px down/);
    await act(p, 'undo').click(); assert.equal(await act(p, 'commit').isDisabled(), true); await act(p, 'redo').click();
    // The answer is lost: the server has it, the page never hears, and then it is reloaded.
    await p.route(/sessions\/[^/]+\/annotations$/, async (r) => { await r.fetch(); await r.abort(); });
    await act(p, 'commit').click(); await until('it failed', () => act(p, 'commit').isEnabled());
    assert.equal((await stored()).length, had + 1); await p.unroute(/sessions\/[^/]+\/annotations$/);
    await reload(p); await openArrange(p); assert.match(await says(p), /may already be in your notes/);
    await act(p, 'commit').click(); await ui(p).locator('[data-act^=withdraw]').waitFor();
    const all = await stored(); assert.equal(all.length, had + 1, 'the same note, not a second'); assert.equal(all.at(-1).note, 'Later'); assert.equal(await kept(p), 0);
    await p.context().close();
  });

  await t.test('it asks when the page is not what it was', async () => {
    const p = await visit(), had = (await stored()).length;
    const again = async (html, size) => { faq = html; if (size) await p.setViewportSize(size); await reload(p); await openArrange(p); };
    const ask = () => ui(p).getByRole('group', { name: 'A change you had not added' });
    await openArrange(p); await moveIt(p, '#faq');
    await again('<section id="faq"><h2>Terms</h2></section>'); await ask().waitFor(); assert.match(await ask().textContent(), /looks different/); await shot(p, 'ask');
    assert.equal(await ui(p).locator('.after').isVisible(), false, 'nothing is put on the wrong element');
    await p.keyboard.press('Escape'); await ui(p).waitFor({ state: 'detached' });
    await again(''); assert.match(await ask().textContent(), /not on this page/);
    await again(FAQ, { width: 900, height: 700 }); assert.match(await ask().textContent(), /1280px wide, and this one is 900px/);
    await again('', { width: 1280, height: 800 }); await act(p, 'restore').click(); assert.match(await says(p), /not on the page/);
    await act(p, 'commit').click(); await ui(p).locator('[data-act^=withdraw]').waitFor();
    assert.equal((await stored()).at(-1).layout.targetMissing, true); assert.equal((await stored()).length, had + 1);
    await again(FAQ); await moveIt(p, '#faq'); await again(''); await act(p, 'discard').click(); assert.equal(await kept(p), 0);
    await again(FAQ); assert.equal(await ask().isVisible(), false); assert.equal((await stored()).length, had + 1);
    await p.context().close();
  });

  await t.test('a browser that keeps nothing says so, and still works', async () => {
    const p = await visit(); await openBlank(p);
    await p.evaluate(() => { const put = Storage.prototype.setItem; Storage.prototype.setItem = function (k, v) { if (k.startsWith('sk-layout-draft:')) throw new DOMException('full', 'QuotaExceededError'); return put.call(this, k, v); }; });
    await act(p, 'b-add:card').click(); await ui(p).getByText(/not keeping drafts/).waitFor();
    await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await openBlank(p); assert.equal((await blocks(p)).length, 1);
    await p.context().close();
  });

  for (const [what, viewport] of [['phone', { width: 390, height: 844 }], ['small phone', { width: 320, height: 480 }], ['phone on its side', { width: 844, height: 390 }]]) {
    await t.test(`${what}: everything is in reach and a finger moves a block`, async () => {
      const p = await visit('Ana', { viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }, '/touch'); await openBlank(p);
      await act(p, 'b-size:phone').tap(); await act(p, 'b-add:card').tap(); await ui(p).locator('.block').waitFor();
      const m = await p.evaluate(() => {
        const root = document.querySelector('[data-sk-arrange]').shadowRoot, box = (s) => root.querySelector(s).getBoundingClientRect(), panel = box('.panel'), stage = box('.stage'), paper = box('.paper'), foot = box('.foot:not([hidden])');
        const bar = document.querySelector('[data-sat-toolbar] .sat-shell').getBoundingClientRect();
        const over = (a, b) => Math.min(a.right, b.right) > Math.max(a.left, b.left) + 1 && Math.min(a.bottom, b.bottom) > Math.max(a.top, b.top) + 1;
        return { panel: panel.toJSON(), inside: panel.left >= 0 && panel.right <= innerWidth && panel.top >= 0 && panel.bottom <= innerHeight, paper: paper.left >= 0 && paper.right <= innerWidth, clear: !over(paper, panel) || stage.bottom <= panel.top + 1, room: Math.min(stage.bottom, innerHeight) - stage.top, foot: foot.bottom <= panel.bottom + 1, bar: over(bar, panel),
          small: [...root.querySelectorAll('.panel button')].filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 43.5 && !b.matches('.sk-x')).map((b) => b.textContent) };
      });
      await shot(p, `blank-${what.replace(/ /g, '-')}`);
      assert.ok(m.inside && m.paper && m.clear && m.foot && m.room > 120, JSON.stringify(m)); assert.deepEqual(m.small, []);
      const cdp = await p.context().newCDPSession(p), b = await ui(p).locator('.block').boundingBox(), x = b.x + b.width / 3, y = b.y + Math.min(b.height / 3, 30);
      const was = (await blocks(p))[0];
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + i * 6 }] });
      // Hold at the drop point before lifting. A fling makes Linux Chromium consume the next tap to stop it.
      await p.waitForTimeout(150);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      assert.notEqual((await blocks(p))[0], was);
      await act(p, 'b-review').tap(); await act(p, 'b-commit').tap();
      await until('added from a phone', async () => (await stored('/touch')).filter((n) => n.status === 'pending').length > 0);
      await ui(p).locator('[data-act^=withdraw]').first().tap(); await until('and taken back', async () => (await stored('/touch')).every((n) => n.status === 'dismissed'));
      await p.context().close();
    });
  }
  assert.deepEqual(errors, []);
});
