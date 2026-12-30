// End to end, using the shipped bundle, the local server and a separate CLI process.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

test('compact toolbar delivers one round and tracks pickup without consuming later notes', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 60000,
}, async t => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { cleanup, uniqueName, cli } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const html = readFileSync(new URL('../example/fieldnote.html', import.meta.url), 'utf8')
    .replace('</head>', '<script src="/__review/loader.js"></script></head>');
  let app;
  const server = createServer((req, res) => {
    if (req.url.startsWith('/__review/')) return app.handler(req, res, new URL(req.url, 'http://x').pathname.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(html);
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const origin = 'http://127.0.0.1:' + server.address().port;
  const name = uniqueName('handoff'), project = openProject(name);
  app = createReviewApp({ name, base: '/__review', origins: [origin] });
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close(); server.closeAllConnections();
    await new Promise(r => server.close(r)); cleanup();
  });
  const p = await browser.newPage({ viewport: { width: 1240, height: 820 } });
  p.setDefaultTimeout(7000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.addInitScript(() => {
    localStorage.setItem('feedback-toolbar-reviewer', 'Dee');
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: async text => { window.clip = text; } } });
  });
  let posts = 0;
  await p.route('**/__kv', r => {
    const req = r.request();
    if (req.method() === 'POST' && req.postDataJSON().key === 'show-and-tell-round' && ++posts === 1)
      return r.fulfill({ status: 503, body: '{}' });
    return r.continue();
  });
  const shell = p.locator('[data-sat-toolbar] .sat-shell');
  const inboxButton = p.locator('[data-review=inbox]');
  const submit = p.getByRole('button', { name: 'Send & copy prompt', exact: true });
  const comment = async text => {
    const field = p.locator('[data-annotation-popup] textarea');
    await field.fill(text);
    await field.press('Enter');
    await field.waitFor({ state: 'hidden' });
    await inboxButton.and(p.locator('[data-unsent="1"]')).waitFor();
  };
  await p.goto(origin);
  await p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
  await p.keyboard.press('Control+Shift+f');
  await inboxButton.waitFor();
  await p.waitForTimeout(420);
  const box = await shell.boundingBox();
  assert.ok(box.width <= 290 && box.height <= 40, JSON.stringify(box));

  // The keyboard click at (0,0) must land on the second identical CTA.
  const target = p.locator('button.cta').last();
  await target.focus();
  const rect = await target.boundingBox();
  await p.keyboard.press('Enter');
  await comment('Reword the second trial button');
  // Markers have a button in More, and a key (H) only with the classic keys.
  await p.keyboard.press('h');
  const markers = async name => { await p.locator('[data-review=more]').click(); await p.getByRole('menuitem', { name }).click(); };
  await markers('Hide markers');
  await p.getByText('Markers hidden. Use More tools to show them.', { exact: true }).waitFor();
  await markers('Show markers');
  await p.getByText('Markers shown', { exact: true }).waitFor();
  await p.keyboard.press('Escape');
  await shell.and(p.locator('[aria-label="Open review toolbar"]')).waitFor();
  assert.equal(await shell.getAttribute('data-unsent'), '1');
  await p.keyboard.press('x'); await p.keyboard.press('x');
  await shell.press('Enter');
  await inboxButton.click();
  await submit.click();
  await p.getByText('Couldn’t confirm delivery.', { exact: false }).waitFor();
  assert.equal(await p.evaluate(() => window.clip), undefined);
  assert.equal(project.round(), null);
  assert.equal(await inboxButton.getAttribute('data-unsent'), '1');
  await submit.click();
  await inboxButton.and(p.locator('[data-state=sent]')).waitFor();
  await p.waitForFunction(() => !!window.clip);
  const prompt = await p.evaluate(() => window.clip);
  assert.ok(prompt.includes('feedback ' + name + ' list --sent --src .'));
  assert.ok(!prompt.includes('Reword') && !prompt.includes(origin));
  assert.equal(await shell.getAttribute('data-unsent'), null);
  assert.equal(posts, 2);
  const [note] = project.items();
  assert.ok(Math.abs(note.x * 12.4 - rect.x - rect.width / 2) < 2, JSON.stringify(note.x));
  assert.deepEqual(project.round().noteIds, [note.id]);
  await inboxButton.click();
  await p.getByText('Awaiting pickup', { exact: true }).waitFor();
  const result = cli(['feedback', name, 'json', '--sent']);
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(JSON.parse(result.out).map(n => n.id), [note.id]);
  await p.getByText('Read by agent', { exact: true }).waitFor();
  assert.match(await inboxButton.getAttribute('aria-label'), /Read by agent/);
  await p.keyboard.press('Escape');

  // An invisible layer should not intercept the reviewer’s next target.
  const point = await p.locator('h1').evaluate(el => {
    const r = el.getBoundingClientRect();
    const layer = document.createElement('div');
    layer.textContent = 'Invisible future scene';
    layer.style.cssText = 'position:fixed;inset:0;opacity:0;z-index:100';
    document.body.append(layer);
    return [r.x + 20, r.y + 15];
  });
  await p.mouse.click(...point);
  await comment('Shorten the headline');
  await p.evaluate(() => { navigator.clipboard.writeText = async () => { throw new Error('denied'); }; });
  await inboxButton.click();
  await submit.click();
  const manual = p.getByRole('textbox', { name: 'Prompt for your coding agent' });
  await manual.waitFor();
  await p.evaluate(() => document.dispatchEvent(new CustomEvent('show-and-tell:agent-work', { detail: { state: 'listening' } })));
  await p.waitForTimeout(450);
  assert.equal(await manual.inputValue(), prompt);
  assert.equal(await manual.evaluate(e => e.selectionEnd - e.selectionStart), prompt.length);
  assert.equal(posts, 3);
  assert.match(project.items()[1].element, /heading|h1|plan/i);
  assert.equal(project.round().noteIds.length, 2);
  assert.equal(await inboxButton.getAttribute('data-state'), 'sent', 'old pickup must not cover a new round');
  // Move straight to Inbox while the previous popup is still exiting.
  // Its delayed autofocus must not steal the next keyboard command.
  await p.goto(origin + '/new');
  await p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
  if (!(await shell.getAttribute('class')).includes('expanded')) await p.keyboard.press('Control+Shift+f');
  await inboxButton.and(p.locator('[data-state=sent]')).waitFor();
  await p.waitForTimeout(420);
  await p.locator('button.cta').first().press('Space');
  const fast = p.locator('[data-annotation-popup] textarea');
  await fast.fill('Change the first trial button');
  await fast.press('Enter');
  await inboxButton.and(p.locator('[data-unsent="1"]')).press('Enter');
  await submit.waitFor();
  await fast.waitFor({ state: 'hidden' });
  assert.ok(await inboxButton.evaluate(b => document.activeElement === b), 'the exiting popup left focus on Inbox');
  await p.keyboard.press('Control+Enter');
  await inboxButton.and(p.locator('[data-state=sent]')).waitFor();
  assert.equal(posts, 4);
  assert.equal(project.round().noteIds.length, 3);

  // Manual review without a listener needs only Inbox, even at phone widths.
  const phone = await browser.newPage({ viewport: { width: 320, height: 760 }, hasTouch: true });
  phone.setDefaultTimeout(6000);
  await phone.goto(origin);
  await phone.waitForFunction(() => window.__SAT_REVIEW__);
  await phone.keyboard.press('Control+Shift+f');
  assert.equal(await phone.locator('[data-review=agent]').count(), 0);
  for (const width of [320, 390, 410]) {
    await phone.setViewportSize({ width, height: 760 });
    await phone.waitForTimeout(450);
    const layout = await phone.locator('.sat-shell').evaluate(el => {
      const bar = el.getBoundingClientRect();
      const targets = [...el.querySelectorAll('.sat-controls button')].map(b => b.getBoundingClientRect()).filter(r => r.width);
      return targets.every(r => r.width >= 44 && r.height >= 44 && r.left >= bar.left && r.right <= bar.right);
    });
    assert.ok(layout, 'controls inside the shell at ' + width);

  }
  // The list scrolls independently while the receipt and actions stay put.
  await phone.setViewportSize({ width: 320, height: 570 });
  await phone.locator('[data-review=inbox]').tap();
  const footer = phone.locator('.send-footer');
  assert.equal(await phone.locator('.bub').isVisible(), false);
  await footer.getByRole('button', { name: 'Send again' }).waitFor();
  const before = await footer.boundingBox();
  const scrolled = await phone.locator('section.panel .body').evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  assert.ok(scrolled > 0);
  assert.deepEqual(await footer.boundingBox(), before);
  assert.equal(await footer.evaluate(el => el.scrollWidth <= el.clientWidth), true);
  assert.equal(posts, 4);
  assert.deepEqual(errors, []);
});
