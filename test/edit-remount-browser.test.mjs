import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

// A text draft when the page builds its elements again. "Explore Beta", typed on
// the Beta card, moved to the Alpha card as soon as the list was sorted, and was
// sent from there (reliability review, 2026-12-26). A draft goes back only to an
// element that is certainly its own; otherwise it is kept, listed and not sent.
const SKIP = !process.env.SHOW_AND_TELL_BROWSER_TESTS;
const card = (name, attrs = '') => `<article ${attrs}><h2>${name}</h2><button>Learn more</button></article>`;
const bare = (attrs = '') => `<article ${attrs}><button>Learn more</button></article>`;

test('text drafts keep to their own element', { skip: SKIP, timeout: 180000 }, async (t) => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const browser = await chromium.launch();
  const closers = [], errors = [];
  t.after(async () => { await browser.close(); for (const c of closers) await c(); cleanup(); });

  /** One page on its own origin and store. `set(html)` changes what the next load serves. */
  const site = async (html, config) => {
    let app, body = html;
    const server = createServer((req, res) => {
      if (req.url.startsWith('/__review/')) return app.handler(req, res, new URL(req.url, 'http://x').pathname.slice(9));
      res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
      res.end(`<!doctype html><meta name="viewport" content="width=device-width"><script src="/__review/loader.js"></script><style>body{margin:40px;font:16px system-ui}</style><main>${body}</main>`);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    closers.push(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); });
    const origin = `http://127.0.0.1:${server.address().port}`, name = uniqueName('remount');
    app = createReviewApp({ name, base: '/__review', origins: [origin], ...(config ? { config } : {}) });
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    await context.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(e.message));
    const ready = () => page.waitForFunction(() => window.__SAT_EDIT__ && window.__SAT_HEALTH__?.ok);
    await page.goto(origin); await ready();
    const project = openProject(name);
    return {
      page, project, set: (next) => { body = next; },
      reload: async () => { await page.reload(); await ready(); await page.evaluate(() => window.__SAT_EDIT__.toggle(true)); },
      edits: () => project.items().filter((a) => a.kind === 'edit'),
      close: () => context.close(),
    };
  };
  const on = (page, active = true) => page.evaluate((active) => window.__SAT_EDIT__.toggle(active), active);
  const type = async (page, target, text) => {
    await target.click(); await page.keyboard.press('ControlOrMeta+a'); await page.keyboard.type(text); await target.blur();
  };
  const build = (page, html) => page.evaluate((html) => { document.querySelector('main').innerHTML = html; }, html);
  // Two frames: the page's change is followed on the next one.
  const settle = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 0)))));
  const labels = (page) => page.locator('main button').allInnerTexts();
  const drafts = (page) => page.evaluate(() => window.__SAT_EDIT__.pendingEdits().map((e) => ({ from: e.from, to: e.to, on: !!e.node, placement: e.placement, unplaced: e.unplaced, options: e.options })));
  const commit = (page) => page.evaluate(() => window.__SAT_EDIT__.commit().then(({ count, failed, held }) => ({ count, failed, held })));

  await t.test('cards told apart by their headings: the draft follows its card through every sort', async () => {
    const s = await site(card('Alpha') + card('Beta') + card('Gamma')), p = s.page;
    await on(p);
    await type(p, p.locator('main article button').nth(1), 'Explore Beta');
    for (const order of [['Beta', 'Alpha', 'Gamma'], ['Gamma', 'Alpha', 'Beta'], ['Alpha', 'Gamma', 'Beta', 'Delta']]) {
      await build(p, order.map((n) => card(n)).join('')); await settle(p);
      assert.deepEqual(await labels(p), order.map((n) => (n === 'Beta' ? 'Explore Beta' : 'Learn more')), order.join());
    }
    // Beta is filtered out: nobody else gets its words, and the draft is kept.
    await build(p, card('Alpha') + card('Gamma')); await settle(p);
    assert.deepEqual(await labels(p), ['Learn more', 'Learn more']);
    assert.equal((await drafts(p)).length, 1);
    await build(p, card('Beta') + card('Alpha')); await settle(p);
    assert.deepEqual(await labels(p), ['Explore Beta', 'Learn more']);
    assert.equal((await commit(p)).count, 1);
    const [note] = s.edits();
    assert.deepEqual([note.edit.from, note.edit.to, note.nth.index, note.nth.near], ['Learn more', 'Explore Beta', 1, 'Beta']);
    await s.close();
  });

  await t.test('data-anchor, ids and record keys place it; so do drafts on two cards at once', async () => {
    for (const [a, b] of [['data-anchor="a"', 'data-anchor="b"'], ['id="a"', 'id="b"'], ['data-item="a"', 'data-item="b"']]) {
      const s = await site(bare(a) + bare(b)), p = s.page;
      await on(p);
      await type(p, p.locator('main article button').nth(1), 'Second');
      await build(p, bare(b) + bare(a)); await settle(p);
      assert.deepEqual(await labels(p), ['Second', 'Learn more'], b);
      await type(p, p.locator('main article button').nth(1), 'First');
      await build(p, bare(a) + bare(b)); await settle(p);
      assert.deepEqual(await labels(p), ['First', 'Second'], b);
      assert.deepEqual((await drafts(p)).map((d) => d.placement), ['placed', 'placed']);
      // The app moves the same elements rather than making new ones.
      await p.evaluate(() => { const m = document.querySelector('main'); m.prepend(m.lastElementChild); }); await settle(p);
      assert.deepEqual(await labels(p), ['Second', 'First'], b);
      await s.close();
    }
  });

  await t.test('nothing tells them apart: the draft is kept without a place, never sent, until the reviewer points', async () => {
    const s = await site(`<h1>Plans</h1>${bare()}${bare()}`), p = s.page;
    await on(p);
    await type(p, p.locator('main article button').nth(1), 'Explore');
    await type(p, p.locator('main h1'), 'Our plans');
    await build(p, `<h1>Plans</h1>${bare()}${bare()}`); await settle(p);
    assert.deepEqual(await labels(p), ['Learn more', 'Learn more'], 'on neither');
    const lost = (await drafts(p)).find((d) => d.to === 'Explore');
    assert.deepEqual(lost, { from: 'Learn more', to: 'Explore', on: false, placement: 'ambiguous', unplaced: true, options: 2 });
    assert.deepEqual(await commit(p), { count: 1, failed: 0, held: 1 }, 'the certain draft goes, the other waits');
    assert.deepEqual(s.edits().map((e) => e.edit.to), ['Our plans']);
    // One of the two goes: the one left could be either.
    await build(p, `<h1>Plans</h1>${bare()}`); await settle(p);
    assert.deepEqual(await labels(p), ['Learn more']);
    // A new edit on a look-alike is its own draft, and does not overwrite the waiting one.
    await type(p, p.locator('main article button'), 'Compare');
    assert.deepEqual((await drafts(p)).filter((d) => d.from === 'Learn more').map((d) => d.to).sort(), ['Compare', 'Explore']);
    await p.evaluate(() => { const e = window.__SAT_EDIT__; e.reject(e.pendingEdits().find((d) => d.to === 'Compare').id); });
    await build(p, `<h1>Plans</h1>${bare()}${bare()}`); await settle(p);
    // It survives a reload, and the reviewer places it with a press.
    await p.evaluate(() => { const e = window.__SAT_EDIT__, id = e.pendingEdits().find((d) => d.unplaced).id; window.picked = null; window.options = e.candidates(id).length; e.reselect(id).then((ok) => { window.picked = ok; }); });
    assert.equal(await p.evaluate(() => window.options), 2);
    await p.locator('main article button').nth(0).click();
    await p.waitForFunction(() => window.picked === true);
    assert.deepEqual(await labels(p), ['Explore', 'Learn more']);
    assert.deepEqual(await commit(p).then((r) => [r.count > 0, r.failed, r.held]), [true, 0, undefined]);
    assert.deepEqual(s.edits().map((e) => e.edit.to).sort(), ['Explore', 'Our plans']);
    assert.equal(s.edits().find((e) => e.edit.to === 'Explore').nth.index, 1);
    await s.close();
  });

  await t.test('the inbox offers a choice for an ambiguous draft and keeps it through Escape', async () => {
    const html = `<h1>Plans</h1>${bare()}${bare()}`;
    const s = await site(html), p = s.page;
    await p.keyboard.press('Control+Shift+f');
    await p.locator('[data-mode=edit]').click();
    await type(p, p.locator('main article button').nth(1), 'Explore');
    await build(p, html); await settle(p);
    await p.locator('[data-review=inbox]').click();
    const choose = p.getByRole('button', { name: 'Choose text' });
    await choose.waitFor();
    assert.equal(await p.getByRole('button', { name: /^Send/ }).count(), 0);
    await choose.click();
    await p.keyboard.press('Escape');
    await choose.waitFor();
    assert.deepEqual(await labels(p), ['Learn more', 'Learn more']);
    await choose.click();
    await p.locator('main article button').nth(1).click();
    await choose.waitFor({ state: 'hidden' });
    assert.deepEqual(await labels(p), ['Learn more', 'Explore']);
    assert.equal((await drafts(p))[0].unplaced, false);
    await s.close();
  });

  await t.test('an index in an attribute is an order, not a name', async () => {
    for (const attr of ['data-id', 'data-key']) {
      const s = await site(bare(`${attr}="0"`) + bare(`${attr}="1"`)), p = s.page;
      await on(p);
      await type(p, p.locator('main article button').nth(1), 'Explore');
      await build(p, bare(`${attr}="0"`) + bare(`${attr}="1"`)); await settle(p);
      assert.deepEqual(await labels(p), ['Learn more', 'Learn more'], attr);
      assert.equal((await drafts(p))[0].unplaced, true);
      await s.close();
    }
  });

  await t.test('a virtual list: rows removed, and rows reused for other records', async () => {
    const row = (n) => `<div class="row"><b>${n}</b> <p>Notes for ${n}</p><button>Edit</button></div>`;
    const s = await site(`<div id="list">${['Ada', 'Bob', 'Cy'].map(row).join('')}</div>`), p = s.page;
    await on(p);
    await type(p, p.locator('.row button').nth(1), 'Edit Bob');
    await type(p, p.locator('.row p').nth(1), 'Bob is away');
    // Removed and replaced, down to a single row that looks the same.
    await p.evaluate((html) => { document.querySelector('#list').innerHTML = html; }, row('Dee')); await settle(p);
    assert.deepEqual(await labels(p), ['Edit']);
    assert.deepEqual((await drafts(p)).map((d) => [d.to, d.placement]).sort(), [['Bob is away', 'away'], ['Edit Bob', 'away']]);
    await p.evaluate((html) => { document.querySelector('#list').innerHTML = html; }, ['Bob', 'Cy', 'Dee'].map(row).join('')); await settle(p);
    assert.deepEqual(await labels(p), ['Edit Bob', 'Edit', 'Edit']);
    // Pooled: the app writes new values into the text nodes it holds, and leaves "Edit" alone.
    const pool = (names) => p.evaluate((names) => document.querySelectorAll('.row').forEach((r, i) => {
      r.querySelector('b').firstChild.nodeValue = names[i]; r.querySelector('p').firstChild.nodeValue = `Notes for ${names[i]}`;
    }), names);
    await pool(['Cy', 'Dee', 'Eve']); await settle(p);
    assert.deepEqual(await labels(p), ['Edit', 'Edit', 'Edit'], 'the reused row lets go of the draft');
    assert.deepEqual(await p.locator('.row p').allInnerTexts(), ['Notes for Cy', 'Notes for Dee', 'Notes for Eve']);
    await pool(['Ada', 'Bob', 'Cy']); await settle(p);
    assert.deepEqual(await labels(p), ['Edit', 'Edit Bob', 'Edit'], 'and its own row, in another element, has it back');
    assert.equal(await p.locator('.row p').nth(1).innerText(), 'Bob is away');
    // Sent while the row is scrolled away: described as it was when it was edited.
    await pool(['Eve', 'Fay', 'Gus']); await settle(p);
    assert.deepEqual(await commit(p), { count: 2, failed: 0, held: undefined });
    const note = s.edits().find((e) => e.edit.to === 'Edit Bob');
    assert.deepEqual([note.element, note.edit.from, note.nth.index, note.nth.of], ['button', 'Edit', 2, 3]);
    await s.close();
  });

  await t.test('a single reused card loses its overlay when only its record key changes', async () => {
    const s = await site('<article data-id="alpha"><h2>Card</h2><button title="SECRET_LABEL" value="SECRET_VALUE">Learn more</button></article>'), p = s.page;
    await on(p);
    await type(p, p.locator('main button'), 'Explore Alpha');
    const saved = await p.evaluate(() => Object.entries(localStorage).filter(([k]) => k.startsWith('show-and-tell-edit_')));
    assert.ok(saved.length);
    assert.doesNotMatch(JSON.stringify(saved), /SECRET_/);
    await p.locator('article').first().evaluate(n => n.dataset.id = 'beta');
    await settle(p);
    assert.deepEqual(await labels(p), ['Learn more']);
    assert.equal((await drafts(p))[0].on, false);
    await s.close();
  });

  await t.test('one card on screen at a time: the next one is not the last one', async () => {
    const slide = (n) => `<div class="card"><h2>${n}</h2><button>Learn more</button></div>`;
    const s = await site(slide('Alpha')), p = s.page;
    await on(p);
    await type(p, p.locator('main button'), 'Explore Alpha');
    await build(p, slide('Beta')); await settle(p);
    assert.deepEqual(await labels(p), ['Learn more']);
    await build(p, slide('Alpha')); await settle(p);
    assert.deepEqual(await labels(p), ['Explore Alpha']);
    await s.close();
  });

  await t.test('after a reload: the same page restores it, a sorted one follows its card, a changed line holds it', async () => {
    const s = await site(bare() + bare()), p = s.page;
    await on(p);
    await type(p, p.locator('main article button').nth(1), 'Explore');
    await s.reload();
    assert.deepEqual(await labels(p), ['Learn more', 'Explore'], 'the page as it was');
    s.set(bare() + bare() + bare());
    await s.reload();
    assert.deepEqual(await labels(p), ['Learn more', 'Learn more', 'Learn more'], 'one more look-alike: not certain');
    assert.equal((await drafts(p))[0].placement, 'ambiguous');
    await s.close();

    const c = await site(card('Alpha') + card('Beta')), q = c.page;
    await on(q);
    await type(q, q.locator('main article button').nth(1), 'Explore Beta');
    c.set(card('Gamma') + card('Beta') + card('Alpha'));
    await c.reload();
    assert.deepEqual(await labels(q), ['Learn more', 'Explore Beta', 'Learn more']);
    c.set(card('Alpha') + card('Beta').replace('Learn more', 'Discover'));
    await c.reload();
    assert.deepEqual(await labels(q), ['Learn more', 'Discover'], 'the source moved on');
    assert.deepEqual((await drafts(q)).map((d) => [d.to, d.placement, d.unplaced]), [['Explore Beta', 'stale', true]]);
    assert.deepEqual(await commit(q), { count: 0, failed: undefined, held: 1 });
    assert.equal(c.edits().length, 0);
    await c.close();
  });

  await t.test('markup the app kept, or copied, does not carry a draft as if the page said it', async () => {
    const s = await site(card('Alpha') + card('Beta')), p = s.page;
    await on(p);
    await type(p, p.locator('main article button').nth(1), 'Explore Beta');
    await p.evaluate(() => { const m = document.querySelector('main'); m.innerHTML = [...m.children].reverse().map((n) => n.outerHTML).join(''); }); await settle(p);
    assert.deepEqual(await labels(p), ['Explore Beta', 'Learn more']);
    assert.deepEqual((await drafts(p)).map((d) => [d.from, d.placement]), [['Learn more', 'placed']]);
    await p.evaluate(() => { const m = document.querySelector('main'), copy = m.lastElementChild.cloneNode(true); copy.querySelector('h2').textContent = 'Copy'; m.append(copy); }); await settle(p);
    await type(p, p.locator('main article button').nth(2), 'Mine');
    assert.deepEqual(await labels(p), ['Explore Beta', 'Learn more', 'Mine']);
    await s.close();
  });

  await t.test('a page that was loading when Edit text opened is read again once it has its content', async () => {
    const s = await site('<div id="app">Loading</div>'), p = s.page;
    await on(p);
    await p.evaluate((html) => { document.querySelector('#app').innerHTML = html; }, card('Alpha') + card('Beta')); await settle(p);
    assert.equal(await p.locator('#app').getAttribute('contenteditable'), null, 'the whole app is not one line');
    await type(p, p.locator('main article button').nth(1), 'Explore Beta');
    assert.deepEqual(await labels(p), ['Learn more', 'Explore Beta']);
    await s.close();
  });

  await t.test('a heading that was edited and applied still names its card', async () => {
    const s = await site(card('Alpha') + card('Beta')), p = s.page;
    await on(p);
    await type(p, p.locator('main h2').nth(1), 'Beta plan');
    await type(p, p.locator('main article button').nth(1), 'Explore Beta');
    const heading = await p.evaluate(async () => { const e = window.__SAT_EDIT__; const r = await e.commit(e.pendingEdits().find((d) => d.from === 'Beta').id); return r.saved[0].id; });
    await build(p, card('Beta plan') + card('Alpha')); await settle(p);
    await p.evaluate((id) => window.__SAT_EDIT__.clearCommitted(id, 'resolved'), heading); await settle(p);
    assert.deepEqual(await labels(p), ['Explore Beta', 'Learn more']);
    await s.close();
  });

  await t.test('the page as it was when the edit started goes with the note', async () => {
    const s = await site(`<button id="menu" aria-expanded="true">Menu</button><h1>Plans</h1><div style="height:3000px"></div>`, { agentWork: { connection: 'fixture', agent: 'fixture', since: Date.now() } }), p = s.page;
    await p.evaluate(() => scrollTo(0, 60));
    await on(p);
    await type(p, p.locator('main h1'), 'Our plans');
    await p.evaluate(() => scrollTo(0, 900));
    await s.reload();
    await p.evaluate(() => scrollTo(0, 1200));
    assert.equal((await commit(p)).count, 1);
    const [note] = s.edits();
    assert.deepEqual(note.reviewContext.scroll, [0, 60]);
    assert.ok(note.reviewContext.style.fontSize);
    await s.close();
  });

  await t.test('a ticking page is followed without walking it', async () => {
    const s = await site(`<div id="ticker">0</div><p>Clock <span id="inline">0</span></p>${card('Alpha')}${card('Beta')}<div id="rows">${Array.from({ length: 1200 }, (_, i) => `<p>Row ${i}</p>`).join('')}</div>`), p = s.page;
    const measure = () => p.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      for (let i = 0; i < 4; i++) await frame();
      const protos = [Element.prototype, Document.prototype], real = protos.map((o) => o.querySelectorAll);
      let walks = 0, nodes = 0, events = 0, other = 0;
      const count = () => { events++; };
      protos.forEach((o, i) => { o.querySelectorAll = function (sel) {
        const found = real[i].call(this, sel);
        // Whose walk it is: other layers have their own, with Edit text on or off.
        if (sel === '*') { if (this === document) other++; else { nodes += found.length; if (this === document.body) walks++; } }
        return found;
      }; });
      document.addEventListener('show-and-tell:edit-change', count);
      try {
        for (let i = 1; i <= 24; i++) {
          document.getElementById('ticker').textContent = `Tick ${i}`;
          document.getElementById('inline').firstChild.nodeValue = String(i);
          await frame();
        }
        for (let i = 0; i < 20; i++) await frame(); // past the idle throttle too
      } finally { protos.forEach((o, i) => { o.querySelectorAll = real[i]; }); document.removeEventListener('show-and-tell:edit-change', count); }
      return { walks, nodes, events, other };
    });
    const before = await measure(); // Edit text never opened
    await on(p);
    await type(p, p.locator('main article button').nth(1), 'Explore Beta');
    const { other, ...ours } = await measure();
    assert.deepEqual(ours, { walks: 0, nodes: 0, events: 0 }, 'editing costs no walk');
    assert.ok(other <= before.other + 2, `nor does it set off another layer's: ${other}, ${before.other} without`);
    // One row arrives: that row is read, not the 1200 beside it.
    const added = await p.evaluate(async () => {
      const real = Element.prototype.querySelectorAll; let nodes = 0;
      Element.prototype.querySelectorAll = function (sel) { const f = real.call(this, sel); if (sel === '*') nodes += f.length; return f; };
      try {
        document.getElementById('rows').insertAdjacentHTML('beforeend', '<div><p>New row</p></div>');
        for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
      } finally { Element.prototype.querySelectorAll = real; }
      return { nodes, editable: document.querySelector('#rows > div > p').isContentEditable };
    });
    assert.ok(added.nodes <= 2 && added.editable, JSON.stringify(added));
    assert.deepEqual(await labels(p), ['Learn more', 'Explore Beta']);
    // The app's own words are never a draft, and an edit on them starts from what they say now.
    assert.equal((await drafts(p)).length, 1);
    await type(p, p.locator('#ticker'), 'Stopped');
    assert.equal((await drafts(p)).find((d) => d.to === 'Stopped').from, 'Tick 24');
    await on(p, false);
    assert.deepEqual(await measure().then((m) => [m.walks, m.nodes]), [0, 0], 'reading, with drafts shown');
    await s.close();
  });

  await t.test('no page errors', () => assert.deepEqual(errors, []));
});
