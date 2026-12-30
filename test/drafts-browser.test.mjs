import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

// Three faults a code review found (2026-12-12), each as a reviewer meets it:
// a text edit on the second of two elements with the same words was listed
// twice and its note lost its selector; a first-time reviewer's unsigned draft
// was taken by a named reviewer's browser for its own; and an agent's question
// stayed hidden while the Check strip showed.
test('text drafts and the question notice', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 120000,
}, async (t) => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const PAGE = '<html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script></head><body style="margin:0;font:16px system-ui"><main style="padding:40px"><h1 id="plan">Pricing for teams</h1><section id="cards"><p id="lede">Two plans, one price each.</p><a class="btn" href="#a">Learn more</a> <a class="btn" href="#b">Learn more</a></section></main></body></html>';
  const browser = await chromium.launch();
  const closers = [];
  t.after(async () => { await browser.close(); for (const c of closers) await c(); cleanup(); });
  const errors = [];

  /** One project on its own origin, so each case starts with an empty store. */
  const site = async (label) => {
    let app;
    const server = createServer((req, res) => {
      if (req.url.startsWith('/__review/')) return app.handler(req, res, new URL(req.url, 'http://x').pathname.slice('/__review'.length));
      res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    closers.push(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); });
    const origin = `http://127.0.0.1:${server.address().port}`, name = uniqueName(label);
    app = createReviewApp({ name, base: '/__review', origins: [origin] });
    const api = async (path, body) => {
      const r = await fetch(`${origin}/__review/__ag/${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
      assert.ok(r.ok, `${path}: ${r.status}`); return r.json();
    };
    const open = async (reviewer) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
      if (reviewer) await context.addInitScript((n) => localStorage.setItem('feedback-toolbar-reviewer', n), reviewer);
      const page = await context.newPage(); page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(origin);
      await page.waitForFunction(() => window.__SAT_EDIT__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
      return page;
    };
    return { origin, name, api, open, project: openProject(name) };
  };
  const editing = async (p) => {
    await p.evaluate(() => window.__SAT_EDIT__.toggle(true));
    await p.waitForFunction(() => document.querySelectorAll('main [data-sk-edit]').length >= 4);
  };
  const typeInto = async (p, locator, words) => { await locator.click(); await p.keyboard.press('End'); await p.keyboard.type(words); };
  const drafts = (p) => p.evaluate(() => window.__SAT_EDIT__.pendingEdits().map((e) => ({ id: e.id, to: e.to, node: !!e.node })));

  await t.test('a draft on the second of two elements with the same words is one draft, and its note keeps its selector', async () => {
    const s = await site('drafts-twin');
    const p = await s.open('Ana');
    await editing(p);
    const second = p.locator('main a.btn').nth(1);
    assert.match(await second.getAttribute('data-sk-edit'), /~2$/, 'the second of the pair is named with ~2');
    await typeInto(p, second, ' today');
    const mine = await drafts(p);
    assert.deepEqual(mine.map((d) => [d.to, d.node]), [['Learn more today', true]], 'one draft, on its element');
    const sent = await p.evaluate(() => window.__SAT_EDIT__.commit());
    assert.equal(sent.count, 1);
    const session = await s.api('sessions', { url: `${s.origin}/` });
    const notes = (await s.api(`sessions/${session.id}`)).annotations.filter((a) => a.kind === 'edit');
    assert.equal(notes.length, 1, 'one note');
    assert.equal(await p.evaluate((sel) => [...document.querySelectorAll(sel)].includes(document.querySelectorAll('main a.btn')[1]), notes[0].elementPath), true, `its selector finds the link: ${notes[0].elementPath}`);
    assert.equal(notes[0].edit.to, 'Learn more today');
    await p.context().close();
  });

  await t.test('a new browser owns its first draft before saving and after reload', async () => {
    const s = await site('drafts-unsigned');
    const a = await s.open(null);
    await editing(a);
    await typeInto(a, a.locator('#plan'), ' and solo');
    assert.equal((await drafts(a)).length, 1, 'the new reviewer sees their draft');
    const stored = () => a.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('show-and-tell-edit_')).map((k) => JSON.parse(localStorage.getItem(k))));
    const owner = (await stored())[0].reviewer;
    assert.match(owner, /^Guest [0-9a-f]{8}$/);
    // The shared store carries it to the next browser.
    for (let i = 0; i < 60; i++) {
      const kv = await (await fetch(`${s.origin}/__review/__kv?prefix=show-and-tell-edit_`)).text();
      if (kv.includes('and solo')) break;
      await a.waitForTimeout(100);
    }
    const b = await s.open('Bea');
    await b.waitForFunction(() => document.querySelector('#plan')?.textContent.includes('and solo'), undefined, { timeout: 8000 });
    await editing(b);
    assert.deepEqual(await drafts(b), [], 'shown on the page, but not Bea\'s to send');
    await a.reload();
    await a.waitForFunction(() => window.__SAT_EDIT__ && window.__SAT_HEALTH__?.ok);
    await editing(a);
    assert.equal((await drafts(a)).length, 1);
    assert.equal((await a.evaluate(() => window.__SAT_EDIT__.commit())).count, 1);
    assert.equal((await stored())[0].reviewer, owner);
    const session = await s.api('sessions', { url: `${s.origin}/` });
    const notes = (await s.api(`sessions/${session.id}`)).annotations.filter((n) => n.kind === 'edit');
    assert.deepEqual(notes.map((n) => n.reviewer), [owner]);
    await a.context().close(); await b.context().close();
  });

  await t.test('two first-time reviewers save only their own drafts without a name prompt', async () => {
    const s = await site('drafts-nameless');
    const a = await s.open(null);
    await editing(a);
    await typeInto(a, a.locator('#plan'), ' and solo');
    for (let i = 0; i < 60; i++) {
      const kv = await (await fetch(`${s.origin}/__review/__kv?prefix=show-and-tell-edit_`)).text();
      if (kv.includes('and solo')) break;
      await a.waitForTimeout(100);
    }
    const b = await s.open(null);
    await b.waitForFunction(() => document.querySelector('#plan')?.textContent.includes('and solo'), undefined, { timeout: 8000 });
    await editing(b);
    await typeInto(b, b.locator('#lede'), ' For everyone.');
    const aId = await a.evaluate(() => window.__SAT_REVIEWER__());
    const bId = await b.evaluate(() => window.__SAT_REVIEWER__());
    assert.notEqual(aId, bId);
    assert.equal((await b.evaluate(() => window.__SAT_EDIT__.commit())).count, 1);
    assert.equal(await b.getByRole('textbox', { name: 'Your name' }).count(), 0);
    const session = await s.api('sessions', { url: `${s.origin}/` });
    const notes = (await s.api(`sessions/${session.id}`)).annotations.filter((n) => n.kind === 'edit');
    assert.deepEqual(notes.map((n) => [n.reviewer, n.edit.to]), [[bId, 'Two plans, one price each. For everyone.']]);
    const theirs = await b.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith('show-and-tell-edit_')).map((k) => JSON.parse(localStorage.getItem(k))).find((r) => /and solo/.test(r.html)));
    assert.equal(theirs.reviewer, aId, 'the original browser keeps its draft');
    assert.equal((await drafts(a)).length, 1, 'and is still theirs to send');
    await a.context().close(); await b.context().close();
  });

  await t.test('retry immediately after delivery fails includes both the saved draft and the comment', async () => {
    const s = await site('drafts-retry');
    const p = await s.open('Ana');
    p.setDefaultTimeout(6000);
    const session = await s.api('sessions', { url: s.origin + '/' });
    const comment = await s.api(`sessions/${session.id}/annotations`, {
      id: crypto.randomUUID(), reviewer: 'Ana', comment: 'Use a darker font.', element: 'p', elementPath: '#lede',
    });
    await editing(p);
    await typeInto(p, p.locator('#plan'), ' and solo');
    await p.evaluate(() => window.__SAT_REVIEW__.open('inbox'));
    const send = p.getByRole('button', {name:'Send 2', exact:true});
    await send.waitFor();
    let posts = 0;
    await p.route('**/__kv', route => {
      const req = route.request();
      if (req.method() === 'POST' && req.postDataJSON().key === 'show-and-tell-round' && ++posts === 1)
        return route.fulfill({status:503, body:'{}'});
      return route.continue();
    });
    await send.click();
    await p.getByText('Couldn’t confirm delivery.', {exact:false}).waitFor();
    assert.equal(s.project.round(), null);
    await send.click();
    await p.locator('.send-footer').waitFor({ state:'hidden' });
    const notes = s.project.items();
    assert.equal(notes.length, 2);
    assert.deepEqual(new Set(s.project.round().noteIds), new Set([comment.id, notes.find(a => a.kind === 'edit').id]));
    assert.equal(posts, 2);
    await p.context().close();
  });

  await t.test('an agent\'s question shows while the Check strip is up, and the strip comes back after', async () => {
    const s = await site('drafts-question');
    const p = await s.open('Ana');
    const session = await s.api('sessions', { url: `${s.origin}/` });
    const note = (comment, path) => s.api(`sessions/${session.id}/annotations`, { id: crypto.randomUUID(), reviewer: 'Ana', comment, element: 'p', elementPath: path });
    const fixed = await note('Make this line bolder.', '#lede'), asked = await note('Shorten the headline.', '#plan');
    await p.evaluate(async () => { await window.__SAT_REVIEW__.refresh(); window.__SAT_REVIEW__.open('inbox'); });
    await p.getByRole('button', { name: /^Send( \d+| to agent)$/ }).click();
    for (let i = 0; i < 40 && !s.project.round()?.ts; i++) await p.waitForTimeout(50);
    assert.ok(s.project.round()?.ts, 'the round was sent');
    await p.evaluate(() => window.__SAT_REVIEW__.open(null));
    await p.waitForTimeout(1100); // updated_at must be later than the Send
    await s.project.act('resolve', fixed.id, 'Bolded it in styles.css:8.');
    const strip = p.locator('[data-check-ui] section.strip'), notice = p.locator('[data-question-notice]');
    await strip.waitFor({ state: 'visible', timeout: 15000 });
    // The notice belongs to the open bar; the strip stays up beside it.
    await p.locator('[data-sat-toolbar] .sat-shell').first().click();
    await p.locator('[data-review=more]').waitFor({ state: 'visible' });
    await strip.waitFor({ state: 'visible' });
    await s.project.act('reply', asked.id, 'Shorter how: five words or three?');
    await notice.getByRole('button', { name: "Answer the agent's question" }).waitFor({ state: 'visible', timeout: 15000 });
    await strip.waitFor({ state: 'hidden', timeout: 5000 });
    // Answered: the strip has the space again.
    await notice.getByRole('button', { name: "Answer the agent's question" }).click();
    await p.getByRole('textbox', { name: /answer/i }).fill('Three words.');
    await p.keyboard.press('Control+Enter');
    await strip.waitFor({ state: 'visible', timeout: 15000 });
    await p.context().close();
  });

  await t.test('no page errors', () => assert.deepEqual(errors, []));
});
