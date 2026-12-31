// The native toolbar in a real page: a disposable server on 127.0.0.1, a
// temporary store, and a bundle built here from toolbar/entry.jsx (never dist/).
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/native-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const PAGE = (title) => `<!doctype html><html><head><title>${title}</title><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script>
<style>body{margin:0;font:16px/1.5 system-ui}main{padding:40px;max-width:900px}.plans{display:flex;gap:20px}.plan{flex:1;padding:20px;border:1px solid #ccc}button{padding:8px 14px}.tall{height:1400px}#pin{position:fixed;left:30px;bottom:30px;padding:8px}@keyframes slide{to{transform:translateX(200px)}}#mover{width:40px;height:40px;background:#39c;animation:slide 4s linear infinite}</style></head><body><main>
<h1 id="headline">Pricing for ${title}</h1><p id="lede">Two plans, one price each. Change or cancel whenever you like.</p>
<section class="plans"><article class="plan"><h2>Solo</h2><p>For one person.</p><button class="buy">Start free trial</button></article><article class="plan"><h2>Team</h2><p>For everyone else.</p><button class="buy">Start free trial</button></article></section>
<p><a id="link" href="/elsewhere">Read the details</a> <button id="counter">Clicked 0</button> <input id="name" placeholder="Your email"></p><x-card></x-card><div id="mover"></div><div class="tall"></div></main><button id="pin">Help</button>
<script>let n=0;counter.onclick=()=>counter.textContent='Clicked '+(++n);window.keys=[];addEventListener('keydown',e=>keys.push(e.key));document.querySelector('x-card').attachShadow({mode:'open'}).innerHTML='<div><button>Inside a card</button></div>'</script></body></html>`;

test('the native toolbar', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 120000, concurrency: 4 }, async (t) => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle: build } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const { code: bundle, inputs } = await build();
  const browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});
  const closers = [], errors = [], shots = process.env.SHOW_AND_TELL_SCREENSHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  t.after(async () => { await browser.close(); for (const c of closers) await c(); cleanup(); });

  /** One project on its own origin with an empty store. `down` stops the notes API, as a stopped server would. */
  const site = async (label, config = {}, deferred = false) => {
    let app; const state = { down: false, status: 503 };
    const server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(bundle); }
      if (path.startsWith('/__review/__ag') && state.down) { res.writeHead(state.status, { 'Content-Type': 'application/json' }); return res.end('{"error":"away"}'); }
      if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
      res.writeHead(200, { 'Content-Type': 'text/html' }); const html = PAGE(path === '/' ? 'teams' : path.slice(1));
      res.end(deferred ? html.replace('<script src=', '<script defer src=') : html);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    closers.push(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); });
    const origin = `http://127.0.0.1:${server.address().port}`, name = uniqueName(label);
    app = createReviewApp({ name, base: '/__review', origins: [origin], config });
    const project = openProject(name);
    const visit = async (reviewer = 'Ana', { path = '/', open = true, ...options } = {}) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
      await context.addInitScript((n) => localStorage.setItem('feedback-toolbar-reviewer', n), reviewer);
      const p = await context.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.stack || e.message));
      await p.goto(origin + path);
      await p.waitForFunction(() => window.__SAT_NATIVE__ && (window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok || window.__SAT_HEALTH__?.ok === false));
      if (open) { const shell = p.locator('.sat-shell'); await (options.hasTouch ? shell.tap() : shell.click()); await p.locator('.sat-shell.expanded').waitFor(); }
      return p;
    };
    return { origin, project, visit, state };
  };
  const box = (p) => p.locator('[data-annotation-popup]'), field = (p) => box(p).locator('textarea');
  const until = async (fn, what) => { for (let i = 0; i < 160; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 75)); } assert.fail('never: ' + what); };
  const saved = (s, comment) => until(() => s.project.items().find((n) => n.comment === comment), `"${comment}" on the server`);
  const shot = async (p, name) => { if (shots) await p.screenshot({ path: `${shots}/${name}.png` }); };
  const note = async (p, target, words) => { await target.click(); await field(p).fill(words); await box(p).getByRole('button', { name: 'Add', exact: true }).click(); await box(p).waitFor({ state: 'detached' }); };

  // Each case has its own origin, store and browser context, so they run side by side.
  const jobs = [], run = (name, fn) => { jobs.push(t.test(name, fn)); };

  run('the bundle contains only the native toolbar and local modules', () => {
    const from = Object.keys(inputs);
    assert.deepEqual(from.filter((f) => /node_modules/.test(f)), [], 'nothing from node_modules');
    assert.ok(from.some((f) => f.endsWith('toolbar/native/index.js')));
  });

  run('a click leaves a note, the page does not act on it, and closed the page is itself', async () => {
    const s = await site('native-add'), p = await s.visit('Ana', { open: false });
    await p.locator('#counter').click();
    assert.equal(await p.locator('#counter').textContent(), 'Clicked 1', 'closed: the page works');
    await p.locator('.sat-shell').click();
    await p.locator('.sat-shell.expanded').waitFor();
    await p.locator('#counter').hover();
    await p.locator('.sat-outline[data-kind=hover]').waitFor();
    await p.locator('#counter').click();
    assert.equal(await p.locator('#counter').textContent(), 'Clicked 1', 'open: a press is a note, not a press');
    assert.equal(await field(p).evaluate((n) => n === document.activeElement), true, 'ready to type');
    await field(p).fill('Say what this counts');
    await shot(p, 'composer');
    await p.keyboard.press('Enter');
    const n = await saved(s, 'Say what this counts');
    assert.equal(n.elementPath, '#counter'); assert.equal(n.element, 'button "Clicked 1"'); assert.equal(n.reviewer, 'Ana');
    assert.equal(n.viewport.name, 'desktop'); assert.ok(n.boundingBox.width > 40 && n.x > 0 && n.y > 0, JSON.stringify(n));
    const marker = p.locator('[data-annotation-marker]');
    assert.equal(await marker.count(), 1); assert.match(await marker.getAttribute('aria-label'), /^Note 1 by You: Say what this counts/);
    // A link is not followed either; the inbox lists one note, once.
    await p.locator('#link').click(); assert.equal(new URL(p.url()).pathname, '/');
    await p.keyboard.press('Escape');
    await p.locator('[data-review=inbox]').click();
    await p.locator('section.panel article').filter({ hasText: 'Say what this counts' }).waitFor();
    assert.equal(await p.locator('section.panel article').filter({ hasText: 'Say what this counts' }).count(), 1);
    await shot(p, 'inbox');
    await p.context().close();
  });

  run('parent and child, while writing: buttons and keys, and back to the very element pressed', async () => {
    const s = await site('native-scope'), p = await s.visit();
    await p.locator('.plan').nth(1).locator('button').click();
    await field(p).fill('This one stands out too little');
    const what = () => box(p).locator('.sat-what').textContent();
    assert.equal(await what(), 'Button “Start free trial”');
    const back = box(p).getByRole('button', { name: /^Select child/ });
    assert.equal(await back.getAttribute('aria-disabled'), 'true', 'nothing further in');
    await box(p).getByRole('button', { name: /^Select parent: Article/ }).click();
    assert.match(await what(), /^Article “Team For everyone else/);
    await field(p).focus();
    await p.keyboard.press('Alt+ArrowUp'); assert.match(await what(), /^Section/);
    await p.keyboard.press('Alt+ArrowDown'); await p.keyboard.press('Alt+ArrowDown');
    assert.equal(await what(), 'Button “Start free trial”');
    assert.match(await box(p).locator('[role=status]').textContent(), /1 of \d/);
    await box(p).getByRole('button', { name: /^Select parent/ }).click();
    assert.equal(await field(p).inputValue(), 'This one stands out too little', 'the words stay');
    await shot(p, 'parent');
    await box(p).getByRole('button', { name: 'Add', exact: true }).click();
    const n = await saved(s, 'This one stands out too little');
    assert.match(n.elementPath, /article\.plan$/); assert.deepEqual([n.nth.index, n.nth.of], [2, 2]);
    assert.match(n.element, /^article "Team/);
    await p.context().close();
  });

  run('a deferred loader also lets Option + arrows move the target without losing the draft', async () => {
    const s = await site('native-defer', {}, true), p = await s.visit();
    assert.equal(await p.evaluate(() => window.__SAT_KEYS__.early), false);
    await p.locator('.buy').last().click();
    await field(p).fill('Keep these words');
    // Model a CTA halfway down a long card with room to its left.
    await p.locator('.plan').last().evaluate(el => { el.style.height = '385px'; });
    await field(p).press('Alt+ArrowUp');
    assert.match(await box(p).locator('.sat-what').textContent(), /^Article “Team/);
    const card = await p.locator('.plan').last().boundingBox(), popup = await box(p).boundingBox();
    assert.ok(popup.x + popup.width <= card.x || popup.x >= card.x + card.width ||
      popup.y + popup.height <= card.y || popup.y >= card.y + card.height, 'the whole card stays visible');
    assert.equal(await field(p).evaluate(el => el === document.activeElement), true);
    await field(p).press('Alt+ArrowDown');
    assert.equal(await box(p).locator('.sat-what').textContent(), 'Button “Start free trial”');
    assert.equal(await field(p).inputValue(), 'Keep these words');
    assert.equal(s.project.items().length, 0);
    await p.context().close();
  });

  run('a box, some words, a shadow root and a pinned button', async () => {
    const s = await site('native-kinds'), p = await s.visit();
    const at = async (l) => l.boundingBox();
    const plans = await at(p.locator('.plans'));
    // From the gap above the plans to below them: both are inside.
    await p.mouse.move(plans.x - 14, plans.y - 6); await p.mouse.down();
    await p.mouse.move(plans.x + 200, plans.y + 80, { steps: 4 });
    assert.equal(await p.evaluate(() => window.__SAT_POINTER_DRAG__), true);
    await p.mouse.move(plans.x + plans.width - 40, plans.y + plans.height + 6, { steps: 4 }); await p.mouse.up();
    assert.equal(await p.evaluate(() => window.__SAT_POINTER_DRAG__), false);
    await field(p).fill('Even these up'); await shot(p, 'box'); await p.keyboard.press('Enter');
    const boxed = await saved(s, 'Even these up');
    assert.ok(boxed.box.width > 400 && boxed.box.of, JSON.stringify(boxed.box));
    // Dragging from a letter selects words.
    const words = await p.evaluate(() => { const r = document.createRange(), n = lede.firstChild; r.setStart(n, 0); r.setEnd(n, 9); const b = r.getBoundingClientRect(); return { x: b.left + 2, y: b.top + b.height / 2, to: b.right }; });
    await p.mouse.move(words.x, words.y); await p.mouse.down(); await p.mouse.move(words.to, words.y, { steps: 6 }); await p.mouse.up();
    assert.equal(await box(p).locator('blockquote').textContent(), 'Two plans');
    await field(p).fill('Three plans now'); await shot(p, 'words'); await p.keyboard.press('Enter');
    const said = await saved(s, 'Three plans now');
    assert.equal(said.selectedText, 'Two plans'); assert.equal(said.elementPath, '#lede');
    await note(p, p.locator('x-card button'), 'In a component');
    assert.match((await saved(s, 'In a component')).elementPath, /x-card >>> .*button$/);
    await note(p, p.locator('#pin'), 'Move this left');
    const fixed = await saved(s, 'Move this left');
    assert.equal(fixed.isFixed, true);
    // Server persistence can finish before the browser replaces its temporary
    // marker. Measure the saved pin, never a handle detached during that swap.
    const marker = p.locator(`.sat-markers[data-pinned] .sat-marker[data-kit-note="${fixed.id}"]`);
    await marker.waitFor({ state: 'visible' });
    await p.evaluate(() => scrollTo(0, 500));
    const pin = await at(p.locator('#pin')), m = await at(marker);
    assert.ok(Math.abs(m.y + 11 - pin.y) < 24, 'its marker stays with it');
    await p.context().close();
  });

  run('from the keyboard: Enter on a focused button, Esc puts the words by, C brings them back', async () => {
    const s = await site('native-keys'), p = await s.visit('Ana', { open: false });
    await p.locator('#counter').focus();
    await p.keyboard.press('Backquote'); await p.locator('.sat-shell.expanded').waitFor();
    await p.locator('#counter').focus(); await p.keyboard.press('Enter');
    await field(p).waitFor(); assert.equal(await p.locator('#counter').textContent(), 'Clicked 0');
    await p.keyboard.type('Half a thought');
    await p.keyboard.press('Escape'); await box(p).waitFor({ state: 'detached' });
    assert.equal(await p.locator('.sat-shell.expanded').count(), 1, 'one press, one layer');
    await p.waitForTimeout(100); await p.keyboard.press('c');
    assert.equal(await field(p).inputValue(), 'Half a thought');
    await p.keyboard.press('End'); await p.keyboard.press('Shift+Enter'); await p.keyboard.type('and the rest'); await p.keyboard.press('Enter');
    await saved(s, 'Half a thought\nand the rest');
    assert.deepEqual((await p.evaluate(() => window.keys)).filter((k) => k.length === 1), [], 'the page heard none of it');
    await p.waitForTimeout(300); await p.keyboard.press('Escape');
    await p.locator('.sat-shell.collapsed').waitFor();
    await p.context().close();
  });

  run('words are never thrown away by a press elsewhere, or by Exit', async () => {
    const s = await site('native-words'), p = await s.visit();
    await p.locator('#headline').click(); await p.locator('#lede').click();
    assert.match(await box(p).locator('.sat-what').textContent(), /^Text “Two plans/, 'an empty one gives way');
    await field(p).fill('Keep me');
    await p.locator('#headline').click();
    assert.equal(await field(p).inputValue(), 'Keep me'); assert.match(await box(p).locator('.sat-what').textContent(), /^Text/);
    await p.getByRole('button', { name: 'Exit', exact: true }).click();
    assert.equal(await field(p).inputValue(), 'Keep me'); assert.equal(await p.locator('.sat-shell.expanded').count(), 1);
    await box(p).getByRole('button', { name: 'Cancel', exact: true }).click();
    await p.getByRole('button', { name: 'Exit', exact: true }).click();
    await p.locator('.sat-shell.collapsed').waitFor();
    await p.context().close();
  });

  run('two reviewers: each changes their own, reads the other, and clears only theirs', async () => {
    const s = await site('native-two'), ana = await s.visit('Ana');
    await note(ana, ana.locator('#headline'), 'Bigger'); const first = await saved(s, 'Bigger');
    const ben = await s.visit('Ben');
    const theirs = ben.getByRole('button', { name: /^Note 1 by Ana: Bigger/ });
    await theirs.click();
    assert.equal(await field(ben).count(), 0); assert.match(await box(ben).textContent(), /Only the reviewer who left it can change it/);
    assert.equal(await box(ben).getByRole('button', { name: 'Delete' }).count(), 0);
    await box(ben).getByRole('button', { name: 'Close', exact: true }).click();
    await note(ben, ben.locator('#lede'), 'Shorter'); await saved(s, 'Shorter');
    await ana.getByRole('button', { name: /by Ben: Shorter/ }).waitFor({ timeout: 9000 }); // the stream
    await ana.getByRole('button', { name: /by You: Bigger/ }).click();
    await field(ana).fill('Much bigger'); await box(ana).getByRole('button', { name: 'Save', exact: true }).click();
    await until(() => s.project.items().find((n) => n.id === first.id)?.comment === 'Much bigger', 'the new words saved');
    await ben.getByRole('button', { name: /by Ana: Much bigger/ }).waitFor({ timeout: 9000 });
    await ben.locator('[data-review=more]').click();
    await ben.getByRole('menuitem', { name: /Clear my 1 note/ }).click();
    assert.equal(s.project.items().filter((n) => n.status === 'pending').length, 2, 'the first press only asks');
    await ben.locator('[data-review=more]').click(); await ben.getByRole('menuitem', { name: /Press again to clear/ }).click();
    await until(() => s.project.items().filter((n) => n.status === 'pending').length === 1, 'one cleared');
    assert.equal(s.project.items().find((n) => n.status === 'pending').comment, 'Much bigger');
    // The agent closes the last one: its marker goes from the open page.
    await s.project.act('resolve', first.id, 'Done');
    await until(async () => await ana.locator('[data-annotation-marker]').count() === 0, 'both gone from the open page');
    await ana.context().close(); await ben.context().close();
  });

  run('a server that is away: the note stays, survives a reload, and is sent once when it is back', async () => {
    const s = await site('native-away'), p = await s.visit();
    s.state.down = true;
    await note(p, p.locator('#headline'), 'Written offline');
    await p.locator('.sat-marker[data-state=unsent]').waitFor();
    assert.equal(s.project.items().length, 0);
    await p.reload(); await p.waitForFunction(() => window.__SAT_HEALTH__?.ok === false);
    await p.locator('.sat-shell').click(); // The offline indicator must leave the centre of the launcher clickable.
    await p.locator('.sat-marker[data-state=unsent]').waitFor();
    s.state.down = false;
    await saved(s, 'Written offline'); // found by the health check, up to 10s
    await p.locator('.sat-marker:not([data-state])').waitFor();
    await p.waitForTimeout(400);
    assert.equal(s.project.items().filter((n) => n.comment === 'Written offline').length, 1);
    // A refused change keeps the words and says why; it does not look saved.
    await p.locator('[data-annotation-marker]').click(); await field(p).fill('Reworded');
    s.state.down = true; s.state.status = 413;
    await box(p).getByRole('button', { name: 'Save', exact: true }).click();
    await box(p).getByRole('alert').filter({ hasText: 'Too long' }).waitFor();
    assert.equal(await field(p).inputValue(), 'Reworded');
    s.state.down = false; await box(p).getByRole('button', { name: 'Save', exact: true }).click();
    await saved(s, 'Reworded');
    await p.locator('[data-annotation-marker]').click(); await box(p).getByRole('button', { name: 'Delete', exact: true }).click();
    await until(() => s.project.items().every((n) => n.status === 'dismissed'), 'deleted');
    assert.equal(await p.locator('[data-annotation-marker]').count(), 0);
    await p.context().close();
  });

  run('a route change: the new page has its own notes, and an open note stays with the page it was about', async () => {
    const s = await site('native-route'), p = await s.visit();
    await note(p, p.locator('#headline'), 'On the first page'); await saved(s, 'On the first page');
    await p.locator('#lede').click(); await field(p).fill('Also the first page');
    await p.evaluate(() => history.pushState({}, '', '/pricing'));
    await until(async () => await p.locator('[data-annotation-marker]').count() === 0, 'the first page’s markers gone');
    await p.keyboard.press('Enter'); await saved(s, 'Also the first page');
    await note(p, p.locator('#headline'), 'On the second page'); await saved(s, 'On the second page');
    const { sessions } = await (await fetch(`${s.origin}/__review/__ag/sessions`)).json();
    const by = Object.fromEntries(sessions.map((x) => [new URL(x.url).pathname, x.annotations.map((a) => a.comment)]));
    assert.deepEqual(by, { '/': ['On the first page', 'Also the first page'], '/pricing': ['On the second page'] });
    await p.evaluate(() => history.back());
    await until(async () => await p.locator('[data-annotation-marker]').count() === 2, 'back: both of its notes');
    await p.context().close();
  });

  run('Edit text and Tweak own the page while they are on; Use the page gives it back', async () => {
    const s = await site('native-modes'), p = await s.visit();
    await p.locator('[data-mode=edit]').click();
    await p.waitForFunction(() => window.__SAT_EDIT__.active && document.querySelector('#headline[data-sk-edit]'));
    await p.locator('#headline').click(); await p.keyboard.press('End'); await p.keyboard.type(' today');
    assert.equal(await box(p).count(), 0); assert.match(await p.locator('#headline').textContent(), /today$/);
    await p.evaluate(() => window.__SAT_EDIT__.commit());
    await until(() => s.project.items().find((n) => n.kind === 'edit'), 'the edit saved');
    await p.locator('[data-mode=tweak]').click();
    await p.locator('.plan').first().click(); assert.equal(await box(p).count(), 0, 'Tweak takes the press');
    await p.locator('[data-mode=comment]').click();
    await p.locator('[data-review=more]').click(); await shot(p, 'more'); await p.getByRole('menuitem', { name: 'Use the page' }).click();
    assert.equal(await p.locator('[data-mode=comment]').getAttribute('aria-pressed'), 'false');
    await p.locator('#counter').click(); assert.equal(await p.locator('#counter').textContent(), 'Clicked 1'); assert.equal(await box(p).count(), 0);
    await p.locator('[data-mode=comment]').click(); assert.equal(await p.locator('[data-mode=comment]').getAttribute('aria-pressed'), 'true');
    await p.locator('#counter').click(); assert.equal(await box(p).count(), 1);
    await p.context().close();
  });

  run('More: markers, pause, copy and Settings', async () => {
    const s = await site('native-more'), p = await s.visit('Ana', { permissions: ['clipboard-read', 'clipboard-write'] });
    await note(p, p.locator('#headline'), 'Copy me'); await saved(s, 'Copy me');
    const more = async (name) => { await p.locator('[data-review=more]').click(); await p.getByRole('menuitem', { name }).click(); };
    await more('Hide markers'); assert.equal(await p.locator('[data-annotation-marker]').isVisible(), false);
    await more('Show markers'); assert.equal(await p.locator('[data-annotation-marker]').isVisible(), true);
    const x = () => p.locator('#mover').evaluate((n) => n.getBoundingClientRect().left);
    await more('Pause animations'); const a = await x(); await p.waitForTimeout(200); assert.equal(await x(), a, 'held');
    await more('Pause animations'); await p.waitForTimeout(200); assert.notEqual(await x(), a, 'and given back');
    await more('Notes as Markdown');
    await until(async () => (await p.evaluate(() => navigator.clipboard.readText())).includes('1. Copy me'), 'copied');
    assert.match(await p.evaluate(() => navigator.clipboard.readText()), /Selector: `#headline`/);
    await more('Settings'); const settings = p.getByRole('dialog', { name: 'Settings' });
    await settings.getByText('Light', { exact: true }).click(); await shot(p, 'settings-light');
    assert.equal(await p.locator('#sat-root').getAttribute('data-sat-theme'), 'light');
    await p.keyboard.press('Escape'); await settings.waitFor({ state: 'hidden' });
    assert.equal(await p.locator('.sat-shell.expanded').count(), 1, 'Esc closed Settings only');
    await p.reload(); assert.equal(await p.locator('#sat-root').getAttribute('data-sat-theme'), 'light', 'kept');
    await p.context().close();
  });

  run('a phone: tap to comment, a swipe still scrolls, nothing off screen', async () => {
    const s = await site('native-phone'), p = await s.visit('Ana', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await p.locator('#counter').tap();
    await field(p).waitFor(); assert.equal(await p.locator('#counter').textContent(), 'Clicked 0');
    await p.waitForTimeout(300);
    const r = await box(p).boundingBox(); assert.ok(r.x >= 12 && r.x + r.width <= 378 && r.y >= 0 && r.y + r.height <= 844, JSON.stringify(r));
    for (const b of await box(p).getByRole('button').all()) { const q = await b.boundingBox(); assert.ok(q.height >= 44, `${await b.getAttribute('aria-label') || await b.textContent()}: ${q.height}`); }
    await shot(p, 'phone');
    await field(p).fill('From a phone'); await box(p).getByRole('button', { name: 'Add', exact: true }).tap();
    assert.equal((await saved(s, 'From a phone')).viewport.name, 'mobile');
    const bar = await p.locator('.sat-shell').boundingBox(); assert.ok(bar.x >= 0 && bar.x + bar.width <= 390, JSON.stringify(bar));
    await p.context().close();
  });

  await Promise.all(jobs);
  assert.deepEqual(errors, [], 'no page errors');
});
