// What a whole-product review of 0.8.0 found in a real page: a note left behind
// by Send, markers on the wrong row, and a closed toolbar that changed the page.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/review-findings-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const head = '<meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script>';
const PAGES = {
  '/': `<h1 id="headline">Pricing</h1><p id="lede">Two plans.</p><button id="cta" style="background:#163d30;color:#fff;border:0;padding:12px">Start free trial</button>`,
  '/list': `<ul id="list"><li><p class="name">Alice</p></li><li><p class="name">Bob</p></li><li><p class="name">Cara</p></li></ul>`,
  '/cards': `<main>${['Solo', 'Team', 'Firm'].map((n) => `<div class="card"><h3>${n}</h3><button class="buy">Buy</button></div>`).join('')}</main>`,
  '/rows': `<table>${['Alice', 'Bob', 'Cara'].map((n) => `<tr><td>${n}</td><td><button class="edit">Edit</button></td></tr>`).join('')}</table>`,
  '/same': '<ul><li class="tier">Free</li><li class="tier">Free</li><li class="tier">Pro</li></ul>',
  '/near': '<style>html,body{height:100%;margin:0}</style><div style="height:740px">Slightly taller than the window</div>',
  '/app': '<style>html,body{height:100%;margin:0}</style><div style="height:100%">A full-height app</div>',
  '/private': '<div data-private><p>Card 4242</p></div><p id="mid">Your plan</p><div contenteditable="true">my secret reply</div><ul><li class="row"><h3 data-private>Ana Lopez</h3><button class="go">Open</button></li><li class="row"><h3>Team</h3><button class="go">Open</button></li></ul>',
  '/long': '<div style="height:3000px">A long page</div><p id="end">The end</p>',
};

test('findings from the 0.8.0 review', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 120000, concurrency: 3 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle: build } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const { code: bundle } = await build();
  const browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});
  const closers = [];
  t.after(async () => { await browser.close(); for (const c of closers) await c(); cleanup(); });

  const site = async (label, { next = false } = {}) => {
    let app; const state = { refuse: false, tooLong: false, hold: null };
    const server = createServer(async (req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(bundle); }
      if (state.hold && req.method === 'POST' && /\/annotations$/.test(path)) await state.hold;
      if (state.refuse && req.method === 'POST' && /\/annotations$/.test(path)) return req.socket.destroy();
      if (state.tooLong && req.method === 'POST' && /\/annotations$/.test(path)) { req.resume(); res.writeHead(413, { 'Content-Type': 'application/json' }); return res.end('{"error":"too long"}'); }
      if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
      res.writeHead(200, { 'Content-Type': 'text/html' });
      res.end(`<!doctype html><html><head><title>t</title>${head}${next ? '<script id="__NEXT_DATA__" type="application/json">{}</script>' : ''}</head><body>${PAGES[path] || ''}</body></html>`);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    closers.push(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); });
    const origin = `http://127.0.0.1:${server.address().port}`, name = uniqueName(label);
    app = createReviewApp({ name, base: '/__review', origins: [origin] });
    const visit = async (path, { open = true } = {}) => {
      const p = await (await browser.newContext({ viewport: { width: 1280, height: 700 } })).newPage(); p.setDefaultTimeout(8000);
      await p.goto(origin + path); await ready(p);
      if (open) { await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor(); }
      return p;
    };
    return { state, visit, items: () => openProject(name).items() };
  };
  const ready = (p) => p.waitForFunction(() => window.__SAT_NATIVE__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
  const until = async (fn, what) => { for (let i = 0; i < 200; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 75)); } assert.fail('never: ' + what); };
  const comment = async (p, target, text) => {
    await p.locator(target).click();
    await p.locator('[data-annotation-popup] textarea').fill(text); await p.keyboard.press('Enter');
    await p.locator('[data-annotation-popup]').waitFor({ state: 'detached' });
  };
  /** The words of the element a marker is about: the one outlined when it is pointed at. */
  const beside = async (p, selector) => {
    const marker = p.locator('[data-annotation-marker]').first();
    if (!await marker.isVisible()) return null;
    await p.mouse.move(2, 690); await marker.dispatchEvent('mouseenter');
    return p.evaluate((sel) => {
      const o = [...document.querySelectorAll('.sat-outline[data-kind=target]')].map((n) => n.getBoundingClientRect()).find((r) => r.width); if (!o) return null;
      const mid = [o.left + o.width / 2, o.top + o.height / 2];
      const n = [...document.querySelectorAll(sel)].find((n) => { const r = n.getBoundingClientRect(); return Math.abs(r.left + r.width / 2 - mid[0]) < 4 && Math.abs(r.top + r.height / 2 - mid[1]) < 4; });
      return n ? (n.closest('.card') || n).textContent : 'nothing known';
    }, selector);
  };

  await t.test('a note whose save failed between two health checks is saved by Send, or Send says no', async () => {
    const s = await site('left-behind'), p = await s.visit('/');
    s.state.refuse = true;
    await comment(p, '#lede', 'left behind');
    await until(() => p.evaluate(() => __SAT_NATIVE__.notes.unsaved()[0]?.sending === false), 'the save fails');
    await p.locator('[data-review=inbox]').click();
    // By keyboard: the alert about the failed save can lie over the button.
    // It sends only with focus in the inbox, which a redraw can move.
    const send = async () => { await p.getByRole('button', { name: /^Send 1$/ }).focus(); await p.keyboard.press('Control+Enter'); };
    await p.getByRole('button', { name: /^Send 1$/ }).waitFor(); await send();
    await p.getByText('A note on this page is not saved yet. Nothing was sent').first().waitFor();
    assert.equal(s.items().length, 0);
    s.state.refuse = false;
    await send();
    await until(() => s.items()[0]?.comment === 'left behind', 'saved by Send');
    await until(() => p.evaluate(() => __SAT_NATIVE__.notes.waiting === 0), 'nothing waits');
    await p.context().close();
  });

  await t.test('a note the server refuses is named and does not hold the rest back', async () => {
    const s = await site('refused'), p = await s.visit('/');
    const sentRound = () => p.evaluate(async () => { const r = await fetch('/__review/__kv?prefix=show-and-tell-round').then((x) => x.text()); return r.includes('"ts"') || /\d{13}/.test(r); });
    s.state.tooLong = true;
    await comment(p, '#lede', 'refused');
    await until(() => p.evaluate(() => __SAT_NATIVE__.notes.unsaved()[0]?.refused), 'the refusal');
    s.state.tooLong = false;
    await comment(p, '#headline', 'goes out');
    await until(() => s.items().length === 1, 'the other one saves');
    await p.evaluate(() => { const old = JSON.parse(localStorage.getItem('sk-native-unsent') || '[]'); localStorage.setItem('sk-native-unsent', JSON.stringify(old)); });
    await p.locator('[data-review=inbox]').click();
    await p.getByRole('button', { name: /^Send \d$/ }).waitFor();
    await p.keyboard.press('Control+Enter');
    await p.getByText('One note is not saved yet and was left out').first().waitFor();
    assert.ok(await sentRound(), 'the round went');
    assert.equal(s.items().length, 1);
    await p.context().close();
  });

  await t.test('and by the next health check when nobody presses Send', async () => {
    const s = await site('blip'), p = await s.visit('/');
    s.state.refuse = true;
    await comment(p, '#lede', 'after a blip');
    await until(() => p.evaluate(() => __SAT_NATIVE__.notes.unsaved()[0]?.sending === false), 'the save fails');
    s.state.refuse = false;
    await until(() => s.items()[0]?.comment === 'after a blip', 'saved without a change in health');
    await p.context().close();
  });

  await t.test('a marker stays with its row when one is added above, on reload and when rows are re-used', async () => {
    const s = await site('rows'), p = await s.visit('/list');
    await comment(p, '#list li:nth-child(2) p', 'about Bob');
    await until(() => s.items().length === 1, 'saved');
    assert.equal(await until(() => beside(p, '.name'), 'a marker'), 'Bob');
    // An unkeyed list: the same elements, other records.
    await p.evaluate(() => document.querySelectorAll('.name').forEach((n, i) => { n.textContent = ['Bob', 'Cara', 'Alice'][i]; }));
    await until(async () => await beside(p, '.name') === 'Bob', 'the marker follows Bob');
    await p.route('**/list', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('<ul id="list">', '<ul id="list"><li><p class="name">Zed</p></li>') }); });
    await p.reload(); await ready(p); await p.locator('.sat-shell').click();
    await until(async () => await beside(p, '.name') === 'Bob', 'Bob after a reload');
    await p.context().close();
  });

  await t.test('a marker keeps its element while the server is still giving the note an id', async () => {
    const s = await site('late-id'), p = await s.visit('/list');
    let release; s.state.hold = new Promise((r) => { release = r; });
    await comment(p, '#list li:nth-child(2) p', 'call him Robert');
    await until(() => beside(p, '.name'), 'a marker');
    await p.evaluate(() => { document.querySelectorAll('.name')[1].textContent = 'Robert'; document.querySelector('#list').insertAdjacentHTML('afterbegin', '<li><p class="name">Zed</p></li>'); });
    await until(async () => await beside(p, '.name') === 'Robert', 'the reworded row');
    release();
    await until(() => s.items().length === 1, 'saved');
    await until(() => p.evaluate(() => __SAT_NATIVE__.notes.list().every((n) => !n.unsent)), 'known by its new id');
    await p.evaluate(() => document.dispatchEvent(new CustomEvent('show-and-tell:annotations-refresh'))); await p.waitForTimeout(400);
    assert.equal(await beside(p, '.name'), 'Robert');
    await p.context().close();
  });

  await t.test('identical buttons are told apart by their card, and an edited one keeps its marker', async () => {
    const s = await site('cards'), p = await s.visit('/cards');
    await comment(p, '.card:nth-child(2) .buy', 'about Team');
    await until(() => s.items().length === 1, 'saved');
    assert.equal(await until(() => beside(p, '.buy'), 'a marker'), 'TeamBuy');
    await p.evaluate(() => document.querySelectorAll('.card h3').forEach((n, i) => { n.textContent = ['Team', 'Solo', 'Firm'][i]; }));
    await until(async () => await beside(p, '.buy') === 'TeamBuy', 'the marker follows Team');
    await p.evaluate(() => { document.querySelector('.buy').textContent = 'Get Team'; });
    await p.waitForTimeout(300);
    assert.equal(await beside(p, '.buy'), 'TeamGet Team', 'the agent reworded it: still the same button');
    await p.context().close();
  });

  await t.test('a reworded element keeps its marker where nothing but its place tells it apart, on reload too', async () => {
    for (const [path, target, words] of [['/rows', 'tr:nth-child(2) .edit', 'Manage'], ['/same', '.tier:nth-child(2)', 'Gratis']]) {
      const s = await site('reword'), p = await s.visit(path), sel = path === '/rows' ? '.edit' : '.tier';
      await comment(p, target, 'reword this');
      await until(() => s.items().length === 1, 'saved');
      assert.equal(await until(() => beside(p, sel), 'a marker'), path === '/rows' ? 'Edit' : 'Free');
      // The server's id for the note arrives after the agent's edit: still the same note.
      await p.evaluate(([t, w]) => { document.querySelector(t).textContent = w; document.dispatchEvent(new CustomEvent('show-and-tell:annotations-refresh')); }, [target, words]);
      await p.waitForTimeout(400);
      assert.equal(await beside(p, sel), words, path);
      if (path === '/rows') {
        await p.route('**/rows', async (r) => { const a = await r.fetch(); await r.fulfill({ response: a, body: (await a.text()).replace('<td>Bob</td><td><button class="edit">Edit', '<td>Bob</td><td><button class="edit">Manage') }); });
        await p.reload(); await ready(p); await p.locator('.sat-shell').click();
        await until(async () => await beside(p, sel) === words, 'after a reload');
      }
      await p.context().close();
    }
  });

  await t.test('the toolbar leaves the page its own size', async () => {
    const s = await site('size'), sizes = (p) => p.evaluate(() => [document.documentElement.scrollHeight, getComputedStyle(document.documentElement).paddingBottom]);
    const app = await s.visit('/app', { open: false });
    await app.waitForTimeout(700);
    assert.deepEqual(await sizes(app), [700, '0px'], 'closed');
    await app.locator('.sat-shell').click(); await app.waitForTimeout(700);
    assert.deepEqual(await sizes(app), [700, '0px'], 'open: a page that fits is not made to scroll');
    await app.setViewportSize({ width: 390, height: 700 }); await app.waitForTimeout(300);
    await app.locator('[data-review=inbox]').click(); await app.waitForTimeout(900);
    await app.keyboard.press('Escape');
    await until(async () => (await sizes(app)).join() === '700,0px', 'nor after a panel has come and gone');
    await app.context().close();
    // A little taller than the window: padding must not come and go as it is measured.
    const near = await s.visit('/near');
    await near.waitForTimeout(700);
    assert.equal(await near.evaluate(() => new Promise((done) => { let n = 0; document.addEventListener('show-and-tell:insets', () => n++); setTimeout(() => done(n), 2600); })), 0, 'steady');
    await near.context().close();
    const long = await s.visit('/long', { open: false });
    await long.waitForTimeout(700);
    assert.equal((await sizes(long))[1], '0px', 'closed');
    await long.locator('.sat-shell').click();
    await until(async () => parseFloat((await sizes(long))[1]) > 40, 'open: the end of a long page can be scrolled clear of the bar');
    await long.locator('.sat-shell').getByRole('button', { name: 'Exit' }).click();
    await until(async () => (await sizes(long))[1] === '0px', 'closed again');
    await long.context().close();
  });

  await t.test('no rule of the closed toolbar depends on the whole page, and Next.js still gets its cursor', async () => {
    const s = await site('cursor', { next: true }), p = await s.visit('/', { open: false });
    const broad = () => p.evaluate(() => [...document.styleSheets].flatMap((x) => { try { return [...x.cssRules]; } catch { return []; } }).map((r) => r.selectorText || '').filter((x) => /(?:html|body)[^,]*:has\(/.test(x)));
    const cursor = () => p.evaluate(() => getComputedStyle(document.querySelector('#lede')).cursor);
    assert.deepEqual(await broad(), []); assert.equal(await cursor(), 'auto');
    await p.locator('.sat-shell').click();
    await until(async () => await cursor() === 'crosshair', 'the crosshair while picking');
    assert.deepEqual(await broad(), []);
    await p.locator('.sat-shell').getByRole('button', { name: 'Exit' }).click();
    await until(async () => await cursor() === 'auto', 'and gone after');
    await p.context().close();
  });

  await t.test('a draft typed by a share visitor still says so when it is sent from here', async () => {
    const s = await site('draft'), p = await s.visit('/');
    await p.keyboard.press('e'); await p.locator('#cta').click();
    await p.keyboard.press('ControlOrMeta+A'); await p.keyboard.type('Their words');
    await until(() => p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('show-and-tell-edit_')); if (!k) return false; const d = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...d, viaShare: true })); return true; }), 'a draft');
    await p.evaluate(() => window.__SAT_EDIT__.commit());
    await until(() => s.items()[0]?.edit?.to === 'Their words', 'sent');
    assert.equal(s.items()[0].viaShare, true);
    // Signed by somebody else, and then added to here.
    await p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('show-and-tell-edit_')), d = JSON.parse(localStorage.getItem(k)); localStorage.setItem(k, JSON.stringify({ ...d, reviewer: 'Ann', own: undefined, clientId: 'hers' })); });
    await p.locator('#cta').click(); await p.keyboard.press('End'); await p.keyboard.type(' and mine');
    await until(() => p.evaluate(() => Object.entries(localStorage).some(([k, v]) => k.startsWith('show-and-tell-edit_') && v.includes('and mine'))), 'kept');
    await p.evaluate(() => window.__SAT_EDIT__.commit());
    await until(() => s.items().some((n) => n.edit?.to === 'Their words and mine'), 'sent again');
    assert.equal(s.items().find((n) => n.edit?.to === 'Their words and mine').viaShare, true);
    // Typed back to the original, which ends the draft, and then brought back by undo.
    const type = (html) => p.evaluate((h) => { const n = document.querySelector('#cta'); n.innerHTML = h; n.dispatchEvent(new InputEvent('input', { bubbles: true })); }, html);
    const draft = () => p.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith('show-and-tell-edit_')); return k ? JSON.parse(localStorage.getItem(k)) : null; });
    await type('Start free trial'); await until(async () => !await draft(), 'no draft');
    await type('Their words and mine'); assert.equal((await until(draft, 'the draft again')).viaShare, true);
    await p.context().close();
  });

  await t.test('editing text keeps the element\'s own background', async () => {
    const s = await site('edit'), p = await s.visit('/');
    await p.keyboard.press('e');
    const look = () => p.evaluate(() => getComputedStyle(document.querySelector('#cta')).backgroundColor);
    await p.locator('#cta').hover(); assert.equal(await look(), 'rgb(22, 61, 48)', 'hovered');
    await p.locator('#cta').click();
    await until(() => p.evaluate(() => document.activeElement?.id === 'cta'), 'editing');
    assert.equal(await look(), 'rgb(22, 61, 48)', 'white text on a dark button stays readable');
    await p.context().close();
  });

  await t.test('Esc keeps the words over a reload; Cancel does not', async () => {
    const { visit } = await site('draft-reload'), p = await visit('/'), field = p.locator('[data-annotation-popup] textarea');
    const again = async () => { await p.reload(); await ready(p); if (!await p.locator('.sat-shell.expanded').count()) await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor(); await p.locator('#lede').click(); await field.waitFor(); return field.inputValue(); };
    await p.locator('#lede').click(); await field.fill('Half a thought'); await p.keyboard.press('Escape'); await field.waitFor({ state: 'detached' });
    assert.equal(await again(), 'Half a thought');
    await p.keyboard.press('Escape'); await field.waitFor({ state: 'detached' });
    assert.equal(await again(), 'Half a thought', 'put by a second time');
    await p.locator('[data-annotation-popup] .sat-cancel').click(); await field.waitFor({ state: 'detached' });
    assert.equal(await again(), '');
    await field.fill('Sent, not kept'); await p.keyboard.press('Enter'); await field.waitFor({ state: 'detached' });
    await p.reload(); await ready(p); assert.ok(!await p.evaluate(() => Object.values({ ...sessionStorage }).some((v) => v.includes('Sent, not kept'))));
  });

  await t.test('a note says nothing that was typed beside it or marked private', async () => {
    const { visit, items } = await site('private'), p = await visit('/private');
    await comment(p, '#mid', 'Plainer'); await comment(p, '.go >> nth=0', 'Which one'); await comment(p, '.go >> nth=1', 'And this');
    const notes = await until(() => items().length === 3 && items(), 'three notes');
    const all = JSON.stringify(notes);
    for (const secret of ['4242', 'secret reply', 'Ana Lopez']) assert.ok(!all.includes(secret), secret);
    assert.match(all, /Your plan/); assert.match(all, /"near":"Team"/);
  });

  await t.test('moving the toolbar on a first review is not “the keys have changed”', async () => {
    const { visit } = await site('new-keys'), p = await visit('/');
    await p.evaluate(() => { localStorage.setItem('feedback-toolbar-position', '{"x":300,"y":300}'); localStorage.setItem('feedback-toolbar-placed', '1'); });
    await p.reload(); await ready(p); if (!await p.locator('.sat-shell.expanded').count()) await p.locator('.sat-shell').click();
    await p.locator('.sat-shell.expanded').waitFor(); await p.keyboard.press('t'); await p.waitForTimeout(500);
    assert.equal(await p.getByText('The keys have changed.').isVisible(), false);
    // Somebody from before the keys changed has the traces and no record of these keys.
    await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^feedback-toolbar-keys/.test(k)) localStorage.removeItem(k); });
    await p.reload(); await ready(p); if (!await p.locator('.sat-shell.expanded').count()) await p.locator('.sat-shell').click();
    await p.locator('.sat-shell.expanded').waitFor(); await p.keyboard.press('t'); await p.getByText('The keys have changed.').waitFor();
  });

  await t.test('a note deleted in one tab while the server is away does not come back from another', async () => {
    const { visit, state, items } = await site('two-tabs'), p = await visit('/'); state.refuse = true;
    await comment(p, '#lede', 'Delete me'); await comment(p, '#headline', 'Keep me');
    const q = await p.context().newPage(); await q.goto(p.url()); await ready(q);
    await p.evaluate(() => { const n = window.__SAT_NATIVE__.notes, x = n.list().find((y) => y.comment === 'Delete me'); return n.remove(x.id); });
    await until(() => q.evaluate(() => window.__SAT_NATIVE__.notes.list().length === 1), 'the other tab lets it go');
    state.refuse = false; await q.evaluate(() => window.__SAT_NATIVE__.notes.retry()); await p.evaluate(() => window.__SAT_NATIVE__.notes.retry());
    await until(() => items().length, 'the kept note arrives'); await p.waitForTimeout(400);
    assert.deepEqual(items().map((n) => n.comment), ['Keep me']);
  });
});
