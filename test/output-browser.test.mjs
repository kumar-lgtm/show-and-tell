// Settings for copied and sent notes, in a real page: a disposable server on
// 127.0.0.1, a temporary store and a bundle built here (never dist/).
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/output-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const PAGE = `<!doctype html><html><head><title>Plans</title><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script>
<style>body{margin:0;font:16px/1.5 system-ui}main{padding:40px}button{padding:8px 14px}</style></head><body><main><h1 id="one">Plans</h1><p id="two">One price each.</p><p id="three">Cancel whenever.</p><button id="counter">Clicked 0</button></main>
<script>let n=0;counter.onclick=()=>counter.textContent='Clicked '+(++n)</script></body></html>`;

test('copied and sent notes', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 120000, concurrency: 3 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle: build } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const { code: bundle } = await build();
  const browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});
  const closers = [], errors = [], shots = process.env.SHOW_AND_TELL_SCREENSHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  t.after(async () => { await browser.close(); for (const c of closers) await c(); cleanup(); });

  const site = async (label) => {
    let app;
    const server = createServer((req, res) => {
      const path = new URL(req.url, 'http://x').pathname;
      if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(bundle); }
      if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
      res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE);
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    closers.push(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); });
    const origin = `http://127.0.0.1:${server.address().port}`, name = uniqueName(label);
    app = createReviewApp({ name, base: '/__review', origins: [origin] });
    const ready = (p) => p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
    const expand = async (p, touch) => { const shell = p.locator('.sat-shell'); await (touch ? shell.tap() : shell.click()); await p.locator('.sat-shell.expanded').waitFor(); };
    const visit = async (reviewer = 'Ana', options = {}) => {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
      await context.addInitScript((n) => {
        if (localStorage.getItem('feedback-toolbar-reviewer')) return;
        localStorage.setItem('feedback-toolbar-reviewer', n);
      }, reviewer);
      await context.addInitScript(() => { window.clips = []; Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (x) => { await window.hold; if (window.refuse) throw new Error('no'); window.clips.push(x); } } }); });
      const p = await context.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.stack || e.message));
      await p.goto(origin); await ready(p); await expand(p, options.hasTouch);
      return p;
    };
    const again = async (p) => { await p.reload(); await ready(p); await expand(p); };
    return { origin, project: openProject(name), visit, again };
  };
  const until = async (fn, what) => { for (let i = 0; i < 100; i++) { const v = await fn(); if (v) return v; await new Promise((r) => setTimeout(r, 60)); } assert.fail('never: ' + what); };
  const box = (p) => p.locator('[data-annotation-popup]');
  const note = async (p, s, target, words) => {
    await p.locator(target).click(); await box(p).locator('textarea').fill(words); await box(p).getByRole('button', { name: 'Add', exact: true }).click(); await box(p).waitFor({ state: 'detached' });
    await until(() => s.project.items().some((n) => n.comment === words), `"${words}" saved`);
    await until(() => p.evaluate((w) => window.__SAT_NATIVE__.notes.list().some((n) => n.comment === w && !n.unsent), words), 'and known to be');
  };
  const more = async (p, name) => { await p.locator('[data-review=more]').click(); await p.getByRole('menuitem', { name }).first().click(); };
  const panel = (p) => p.getByRole('dialog', { name: 'Settings' });
  const settings = async (p, fn) => { await more(p, 'Settings'); await panel(p).waitFor(); await fn(panel(p)); await p.keyboard.press('Escape'); await panel(p).waitFor({ state: 'hidden' }); };
  const clearing = (p) => settings(p, (d) => d.getByRole('checkbox', { name: 'Clear after copy or send' }).check());
  const markers = (p) => p.locator('[data-annotation-marker]').evaluateAll((l) => l.map((m) => m.getAttribute('aria-label').replace(/^Note \d+ by [^:]+: |\. Not saved yet\.$/g, '')));
  const shows = (p, want) => until(async () => JSON.stringify(await markers(p)) === JSON.stringify(want), `markers ${want}`);
  const copy = async (p) => { const n = await p.evaluate(() => window.clips.length); await more(p, 'Notes as Markdown'); await p.waitForFunction((n) => window.clips.length > n, n); return p.evaluate(() => window.clips.at(-1)); };
  const statuses = (s) => s.project.items().map((n) => n.status);
  const jobs = [], run = (name, fn) => { jobs.push(t.test(name, fn)); };

  run('detail: Standard to begin with, a choice changes the next copy and is kept over a reload', async () => {
    const s = await site('out-detail'), p = await s.visit(); await note(p, s, '#one', 'Shorter');
    assert.match(await copy(p), /1\. Shorter\n   - On: .*\n   - Selector: `#one`\n   - Viewport: 1280×800\n   - From: Ana\n$/);
    assert.deepEqual(await markers(p), ['Shorter'], 'off: a copy clears nothing');
    await settings(p, async (d) => { await d.getByText('Concise', { exact: true }).click(); await d.getByText('The comment and what it is on.').waitFor(); });
    assert.doesNotMatch(await copy(p), /Selector|Viewport|From/);
    await settings(p, (d) => d.getByText('Developer', { exact: true }).click());
    await s.again(p);
    const dev = await copy(p); for (const x of ['Selector: `#one`', 'Position: ', 'Styles: ', 'Context: desktop width', 'Note: `']) assert.ok(dev.includes(x), x + '\n' + dev);
    await p.context().close();
  });

  run('copy: only my notes that were in it clear, here only, and Settings brings them back', async () => {
    const s = await site('out-copy'), ben = await s.visit('Ben'), p = await s.visit('Ana');
    await note(ben, s, '#three', 'From Ben'); await shows(p, ['From Ben']);
    await clearing(p); await note(p, s, '#one', 'First');
    // Copying takes a moment here: a note added meanwhile was not in it.
    await p.evaluate(() => { window.hold = new Promise((r) => { window.release = r; }); });
    await more(p, 'Notes as Markdown'); await note(p, s, '#two', 'Added while copying');
    await p.evaluate(() => { window.hold = null; window.release(); });
    await shows(p, ['From Ben', 'Added while copying']);
    await p.getByText('2 notes copied as Markdown. 1 of yours cleared from the page', { exact: false }).first().waitFor();
    assert.doesNotMatch(await copy(p), /First/, 'and is not copied again');
    await shows(p, ['From Ben']);
    await shows(ben, ['From Ben', 'First', 'Added while copying']);
    assert.deepEqual([...new Set(statuses(s))], ['pending'], 'the server heard nothing of it');
    await s.again(p); await shows(p, ['From Ben']);
    await p.locator('[data-review=inbox]').click(); await p.locator('section.panel article').filter({ hasText: 'First' }).waitFor(); await p.keyboard.press('Escape');
    await settings(p, async (d) => {
      const back = d.getByRole('button', { name: 'Show 2 cleared notes again' }); await back.focus(); await p.keyboard.press('Enter');
      await d.getByText('2 notes are showing again.').waitFor(); assert.equal(await back.isVisible(), false);
      assert.equal(await d.getByRole('checkbox', { name: 'Clear after copy or send' }).evaluate((n) => n === document.activeElement), true, 'focus stays in Settings');
    });
    await shows(p, ['From Ben', 'First', 'Added while copying']);
    await p.context().close(); await ben.context().close();
  });

  run('a refused copy clears nothing, and one the server does not have stays', async () => {
    const s = await site('out-fail'), p = await s.visit(); await clearing(p); await note(p, s, '#one', 'Saved');
    await p.evaluate(() => { window.refuse = true; document.execCommand = () => false; });
    await more(p, 'Notes as Markdown'); await p.getByText('The browser did not allow copying.').first().waitFor();
    assert.deepEqual(await markers(p), ['Saved']);
    await p.evaluate(() => { window.refuse = false; });
    await p.route('**/annotations', (r) => (r.request().method() === 'POST' ? r.fulfill({ status: 503, body: '{}' }) : r.continue()));
    await p.locator('#two').click(); await box(p).locator('textarea').fill('Not saved'); await box(p).getByRole('button', { name: 'Add', exact: true }).click(); await box(p).waitFor({ state: 'detached' });
    assert.match(await copy(p), /Not saved/); await shows(p, ['Not saved']);
    await p.context().close();
  });

  run('send: a failed one clears nothing, a confirmed one its own notes; later, reworded and restored ones show', async () => {
    const s = await site('out-send'), p = await s.visit(); await clearing(p);
    await note(p, s, '#one', 'Alpha'); await note(p, s, '#two', 'Beta');
    let down = true;
    await p.route('**/__kv', (r) => (down && r.request().method() === 'POST' && r.request().postData()?.includes('show-and-tell-round') ? r.fulfill({ status: 503, body: '{}' }) : r.continue()));
    const send = async () => { if (!await p.locator('[data-focus=send]').isVisible()) await p.locator('[data-review=inbox]').click(); await p.locator('[data-focus=send]').click(); };
    await send(); await p.getByText('Couldn’t confirm delivery.', { exact: false }).waitFor();
    assert.deepEqual(await markers(p), ['Alpha', 'Beta']);
    down = false; await send(); await p.getByText('Sent. 2 notes cleared from the page', { exact: false }).waitFor(); await shows(p, []);
    assert.equal(s.project.round().noteIds.length, 2); assert.deepEqual(statuses(s), ['pending', 'pending']);
    await note(p, s, '#three', 'Gamma'); await s.again(p); await shows(p, ['Gamma']);
    // Clear all is for what can be seen: the two with the agent are not taken back.
    await more(p, /^Clear/); await more(p, /^Press again/); await shows(p, []);
    await until(() => s.project.items().find((n) => n.comment === 'Gamma')?.status !== 'pending', 'Gamma cleared');
    assert.deepEqual(['Alpha', 'Beta'].map((c) => s.project.items().find((n) => n.comment === c)?.status), ['pending', 'pending']);
    const id = s.project.items().find((n) => n.comment === 'Alpha').id;
    await p.evaluate((id) => window.__SAT_NATIVE__.notes.edit(id, 'Alpha, reworded'), id);
    await shows(p, ['Alpha, reworded']);
    await settings(p, (d) => d.getByRole('button', { name: 'Show 1 cleared note again' }).click()); await shows(p, ['Alpha, reworded', 'Beta']);
    // Another name in the same browser is another reviewer: Ana's notes are not theirs to have cleared.
    await copy(p); await shows(p, []);
    await p.evaluate(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ben')); await s.again(p); await shows(p, ['Alpha, reworded', 'Beta']);
    await p.context().close();
  });

  run('the bar can open with clicks going to the page, and Comment takes them back', async () => {
    const s = await site('out-opens'), p = await s.visit();
    await settings(p, async (d) => { await d.getByRole('radio', { name: 'Use the page' }).check(); await d.getByText('Choose Comment in the bar to leave notes.', { exact: false }).waitFor(); });
    await p.locator('#one').click(); await box(p).waitFor(); await p.keyboard.press('Escape'); await box(p).waitFor({ state: 'detached' }); // this time it was already open
    await s.again(p);
    await p.locator('#counter').click(); assert.equal(await p.locator('#counter').textContent(), 'Clicked 1'); assert.equal(await box(p).count(), 0);
    assert.equal(await p.locator('[data-mode=comment]').first().getAttribute('aria-pressed'), 'false');
    await p.locator('[data-mode=comment]').first().click(); await p.locator('#counter').click(); await box(p).waitFor();
    assert.equal(await p.locator('#counter').textContent(), 'Clicked 1');
    await p.context().close();
  });

  run('Settings fits a narrow phone and a short window, reads in both themes and works by keyboard', async () => {
    const s = await site('out-fit');
    for (const [name, options] of [['phone', { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true }], ['short', { viewport: { width: 800, height: 356 } }], ['desktop', {}]]) {
      const p = await s.visit('Ana', options), d = panel(p);
      if (options.hasTouch) { await p.locator('[data-review=more]').tap(); await p.getByRole('menuitem', { name: 'Settings' }).tap(); } else await more(p, 'Settings');
      await d.waitFor(); await p.waitForTimeout(300);
      for (const theme of ['Light', 'Dark']) {
        await d.getByRole('radio', { name: theme }).check(); await p.waitForTimeout(60);
        if (shots) await p.screenshot({ path: `${shots}/output-${name}-${theme}.png` });
        const seen = await d.evaluate((el) => {
          const lum = (c) => { const [r, g, b] = c.map((v) => ((v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
          const rgba = (v) => { const m = v.match(/[\d.]+/g).map(Number); return [m.slice(0, 3), m[3] ?? 1]; }, over = ([c, a], b) => c.map((v, i) => v * a + b[i] * (1 - a));
          const base = rgba(getComputedStyle(el).backgroundColor)[0], r = el.getBoundingClientRect(), poor = [], cut = [];
          for (const n of el.querySelectorAll('legend,label,label span,p,button')) {
            if (!n.getClientRects().length || !n.textContent.trim()) continue;
            let bg = base; for (let up = n, chain = []; ; up = up.parentElement) { if (up === el) { for (const c of chain) bg = over(c, bg); break; } chain.unshift(rgba(getComputedStyle(up).backgroundColor)); }
            const a = lum(over(rgba(getComputedStyle(n).color), bg)), b = lum(bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
            if (ratio < 4.5) poor.push([n.textContent.slice(0, 30), ratio]);
            if (n.scrollWidth > n.clientWidth + 1 && n.clientWidth) cut.push(n.textContent.slice(0, 30));
          }
          const small = matchMedia('(pointer: coarse)').matches ? [...el.querySelectorAll('button,label,input')].filter((n) => n.getClientRects().length && n.getBoundingClientRect().height < 44).map((n) => n.textContent || n.value) : [];
          return { poor, cut, small, inside: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, wide: el.scrollWidth - el.clientWidth };
        });
        assert.deepEqual(seen, { poor: [], cut: [], small: [], inside: true, wide: 0 }, `${name} ${theme}`);
      }
      if (!options.hasTouch) {
        // Tab goes through every group, arrows choose, Space ticks, and what has focus is scrolled into view.
        await d.getByRole('radio', { name: 'Dark' }).focus();
        await p.keyboard.press('Tab'); await p.keyboard.press('ArrowRight'); assert.equal(await d.getByRole('radio', { name: 'Developer' }).isChecked(), true);
        await p.keyboard.press('Tab'); await p.keyboard.press('ArrowRight'); assert.equal(await d.getByRole('radio', { name: 'Use the page' }).isChecked(), true);
        await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await p.keyboard.press('Space');
        const clear = d.getByRole('checkbox', { name: 'Clear after copy or send' });
        assert.equal(await clear.isChecked(), true);
        const [c, o] = [await clear.boundingBox(), await d.boundingBox()]; assert.ok(c.y + c.height > o.y && c.y < o.y + o.height, name);
        await p.keyboard.press('Escape'); await d.waitFor({ state: 'hidden' });
      }
      await p.context().close();
    }
  });

  await Promise.all(jobs);
  assert.deepEqual(errors, []);
});
