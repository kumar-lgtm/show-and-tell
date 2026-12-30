// The webhook panel in a real page, in the real Settings panel, posting to receivers on 127.0.0.1 only.
// The source modules are served as they are: no build, no dist/, no review store.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/hook-delivery-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdirSync, readFileSync } from 'node:fs';

const ROOT = new URL('../', import.meta.url);
// The same Settings and sender instance that the toolbar mounts.
const PAGE = `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>Host</title><h1>Host page</h1>
<div id="sat-root" data-sat-root><div class="sat-bar" data-sat-toolbar><div class="sat-shell"><button data-review="more">More</button></div></div></div>
<script type="module">
import { css } from '/toolbar/native/style.js';
import { createFlow } from '/toolbar/native/flow.js';
import { createSettings } from '/toolbar/native/settings.js';
import { createHookDelivery } from '/toolbar/native/hook-delivery.js';
const q = new URLSearchParams(location.search), root = document.getElementById('sat-root');
const style = document.createElement('style'); style.textContent = css; document.head.append(style);
window.said = [];
window.flow = createFlow({ open: true, theme: q.get('theme') || 'dark' });
window.hook = createHookDelivery({ webhookUrl: q.get('hook') || undefined, say: (t) => said.push(t) });
const { panel } = createSettings({ root, bar: root.querySelector('.sat-bar'), flow, hook, copy: true });
window.ready = hook.panel() === hook.panel();
</script>`;

test('the webhook panel', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 90000 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});
  const servers = [], shots = process.env.SHOW_AND_TELL_SCREENSHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  t.after(async () => { await browser.close(); for (const s of servers) { s.closeAllConnections(); await new Promise((r) => s.close(r)); } });
  const listen = async (handler) => { const s = createServer(handler); servers.push(s); await new Promise((r) => s.listen(0, '127.0.0.1', r)); return `http://127.0.0.1:${s.address().port}`; };

  const site = await listen((req, res) => {
    const { pathname } = new URL(req.url, 'http://x');
    if (/^\/(toolbar|server)\/[\w./-]+\.js$/.test(pathname) && !pathname.includes('..')) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(readFileSync(new URL('.' + pathname, ROOT))); }
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE);
  });
  const got = [];
  const receiver = await listen((req, res) => {
    const path = new URL(req.url, 'http://x').pathname, cors = path.startsWith('/closed') ? {} : { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' };
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
    let body = ''; req.on('data', (c) => { body += c; }); req.on('end', () => {
      got.push({ path, cookie: req.headers.cookie, body: JSON.parse(body || 'null') });
      if (path.startsWith('/moved')) { res.writeHead(307, { ...cors, Location: '/landed' }); return res.end(); }
      res.writeHead(path.startsWith('/broken') ? 500 : 200, cors); res.end('private answer');
    });
  });

  const visit = async ({ hook = '', theme = 'dark', open = true, ...options } = {}) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    t.after(() => context.close().catch(() => {}));
    const p = await context.newPage(); p.setDefaultTimeout(5000);
    await p.goto(`${site}/page?theme=${theme}&hook=${encodeURIComponent(hook)}`);
    await p.waitForFunction(() => window.ready);
    if (open) { await p.evaluate(() => flow.set({ settings: true })); await p.getByRole('button', { name: 'MCP and webhooks' }).click(); }
    return p;
  };
  const status = (p) => p.locator('#sat-hook-last');
  const says = (p, words) => status(p).filter({ hasText: words }).waitFor();
  const press = (p, name) => p.getByRole('button', { name, exact: true }).click();

  await t.test('a new address is on only after it is chosen, and is never shown or stored', async () => {
    const p = await visit(); got.length = 0;
    const input = p.getByLabel('New webhook address');
    assert.equal(await input.inputValue(), '');
    assert.match(await p.locator('#sat-hook-what').textContent(), /Before you turn this on.*comment.*name.*address/);
    await input.fill(`${receiver}/s3cret-path?key=s3cret`);
    assert.equal(await p.evaluate(() => hook.tell('note.added', { id: 'a' })), false);
    assert.equal(got.length, 0);
    await input.press('Enter');
    await p.getByRole('heading', { name: 'Webhook: on for this tab' }).waitFor();
    assert.equal(await input.inputValue(), '');
    assert.equal(got.length, 0, 'choosing it sends nothing');
    await p.evaluate(() => hook.tell('note.added', { id: 'a', comment: 'Shorter' }));
    await says(p, 'Last note: accepted. The address answered 200');
    assert.deepEqual([got[0].path, got[0].body.event, got[0].body.notes], ['/s3cret-path', 'note.added', [{ id: 'a', comment: 'Shorter' }]]);
    const seen = await p.evaluate(() => document.documentElement.outerHTML + JSON.stringify({ ...localStorage, ...sessionStorage }) + document.cookie + said);
    assert.doesNotMatch(seen, /s3cret|private answer/);
    await p.reload(); await p.waitForFunction(() => window.ready);
    assert.equal(await p.evaluate(() => hook.state().on), false);
  });

  await t.test('test, disable and reset, by keyboard, with focus kept', async () => {
    const p = await visit({ hook: `${receiver}/project-s3cret` }); got.length = 0;
    await p.getByRole('heading', { name: 'Webhook: on, set by the project' }).waitFor();
    assert.equal(await p.locator('#sat-hook-now').textContent(), `${receiver}/…`);
    await p.getByLabel('New webhook address').focus();
    const focused = () => p.evaluate(() => document.activeElement.textContent);
    await p.keyboard.press('Tab'); assert.equal(await focused(), 'Use for this tab');
    await p.keyboard.press('Tab'); await p.keyboard.press('Enter');
    await says(p, 'Test: accepted');
    assert.equal(got[0].body.event, 'webhook.test'); assert.doesNotMatch(JSON.stringify(got[0].body), /127\.0\.0\.1/);
    await p.keyboard.press('Tab'); await p.keyboard.press('Space');
    await says(p, 'Off for this tab');
    assert.equal(await focused(), 'Disable');
    assert.equal(await p.evaluate(() => hook.tell('note.added', {})), false);
    await p.getByRole('button', { name: 'Send a test' }).click({ force: true }); // aria-disabled: nothing happens
    assert.equal(got.length, 1);
    await p.getByRole('button', { name: 'Reset to project setting' }).focus(); await p.keyboard.press('Enter');
    await says(p, 'Back to the project’s address');
    await p.evaluate(() => hook.tell('note.deleted', { id: 'b' }));
    await says(p, 'Last note: accepted'); assert.equal(got[1].path, '/project-s3cret');
  });

  await t.test('says what the answer was: refused, redirected, unreadable; cookies stay home', async () => {
    const p = await visit(); got.length = 0;
    await p.evaluate(() => { document.cookie = 'session=s3cret'; });
    for (const [path, words] of [['/broken', 'Test: not accepted. The address answered 500'], ['/moved', 'Test: not delivered. The address redirects'], ['/closed', 'Test: not confirmed']]) {
      await p.getByLabel('New webhook address').fill(receiver + path); await press(p, 'Use for this tab'); await press(p, 'Send a test');
      await says(p, words);
      assert.equal(await status(p).getAttribute('data-failed'), '');
    }
    assert.deepEqual(got.map((g) => [g.path, g.cookie]), [['/broken', undefined], ['/moved', undefined]]);
    await p.getByLabel('New webhook address').fill('http://hooks.example.test/s3cret'); await press(p, 'Use for this tab');
    await says(p, 'Not changed. Use https.');
    assert.deepEqual(await p.evaluate(() => [document.activeElement.id, document.activeElement.getAttribute('aria-invalid'), said.length]), ['sat-hook', 'true', 0]);
  });

  await t.test('with Settings closed a failure is said once', async () => {
    const p = await visit({ hook: `${receiver}/broken`, open: false });
    await p.evaluate(async () => { await hook.tell('note.added', {}); await hook.tell('note.added', {}); });
    assert.deepEqual(await p.evaluate(() => said.length), 1);
  });

  await t.test('fits and is reachable on short and touch screens, in both themes', async () => {
    for (const [name, options, height] of [['short', { viewport: { width: 800, height: 356 } }, 36], ['phone', { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true, theme: 'light' }, 44], ['landscape', { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true }, 44]]) {
      const p = await visit({ hook: `${receiver}/x`, ...options });
      const r = await p.locator('#sat-hook').boundingBox();
      assert.ok(r.width >= 200, `${name} ${r.width}`); assert.equal(r.height, height, name);
      for (const b of ['Use for this tab', 'Send a test', 'Disable', 'Reset to project setting']) {
        const at = p.getByRole('button', { name: b, exact: true }); await at.scrollIntoViewIfNeeded();
        const q = await at.boundingBox();
        assert.ok(q.height >= (height === 44 ? 44 : 34) && q.x >= 0 && q.x + q.width <= options.viewport.width && q.y >= 0 && q.y + q.height <= options.viewport.height, `${name} ${b} ${JSON.stringify(q)}`);
      }
      await press(p, 'Send a test'); await says(p, 'Test: accepted');
      const s = await status(p).boundingBox(), box = await p.locator('.sat-settings').boundingBox();
      assert.ok(s.y >= box.y && s.y + s.height <= box.y + box.height, `${name}: all of the answer is in view`);
      assert.ok(await p.locator('.sat-settings').evaluate((n) => n.scrollWidth <= n.clientWidth), name);
      if (shots) await p.screenshot({ path: `${shots}/hook-${name}.png` });
    }
  });
});
