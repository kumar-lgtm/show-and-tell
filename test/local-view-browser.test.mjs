// Exercise the default local handoff without a live agent or network service.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';

const options = { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 42000 };
async function setup(t, { remote = false, config = {} } = {}) {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { uniqueName, STORE } = await import('./_seed.mjs');
  const { openProject } = await import('../server/agent.js');
  const { createReviewApp } = await import('../server/app.js');
  const name = uniqueName('view');
  let app;
  const server = createServer((req, res) => {
    if (/^\/(?:__|loader\.js|show-and-tell\.js)/.test(req.url)) return app.handler(req, res);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end(`<!doctype html><script src="/loader.js"></script>
      <main style="padding:80px"><input aria-label="Secret">
      <button id="billingToggle" aria-pressed="false" onclick="this.setAttribute('aria-pressed','true');titleEl.textContent='Pricing'">Show annual billing</button>
      <h1 id="titleEl">Overview</h1></main>`);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { server.closeAllConnections(); server.close(); });
  const origin = 'http://127.0.0.1:' + server.address().port;
  app = createReviewApp({ name, base: origin, origins: [origin], src: STORE, remote, config });
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const p = await browser.newPage();
  p.setDefaultTimeout(6000);
  await p.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
  await p.goto(origin + '/deck?id=1&other=initial');
  await p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_SESSION__);
  return { p, origin, project: openProject(name, { src: STORE }), share() {
    app = createReviewApp({ name, base: origin, origins: [origin], src: STORE, remote: true, config });
  } };
}
test.after(async () => { if (!options.skip) (await import('./_seed.mjs')).cleanup(); });

for (const remote of [false, true]) {
  test(remote ? 'a shared link does not record local replay' : 'offline handoff keeps a removable path and no form values', options, async t => {
    const { p, project } = await setup(t, { remote });
    await p.getByLabel('Secret').fill('personal-text');
    await p.locator('#billingToggle').click();
    await p.keyboard.press('Control+Shift+f');
    const inbox = p.locator('[data-review=inbox]');
    await inbox.waitFor();
    await p.locator('h1').click();
    const field = p.locator('[data-annotation-popup] textarea');
    await field.fill('Make this bigger');
    await field.press('Enter');
    await inbox.and(p.locator('[data-unsent="1"]')).waitFor();
    const note = project.items()[0];
    assert.equal(note.comment, 'Make this bigger');
    if (remote) return assert.equal(note.reviewContext, undefined);
    assert.ok(note.reviewContext?.box);
    assert.deepEqual(note.reviewContext.replay.steps.map(s => s.kind), ['toggle']);
    assert.doesNotMatch(JSON.stringify(note.reviewContext), /personal-text|Show annual billing/);
    await inbox.click();
    const remove = p.locator('.replay-steps button');
    await remove.click();
    await remove.waitFor({ state: 'detached' });
    assert.equal(project.get(note.id).reviewContext.replay, undefined);
    assert.deepEqual(project.get(note.id).reviewContext.box, note.reviewContext.box);
  });
}

test('sharing an existing local project hides the original replay in sessions and the draft mirror', options, async t => {
  const { p, origin, project, share } = await setup(t);
  const session = await p.evaluate(() => window.__SAT_SESSION__);
  const context = { view: { step: { slide: 'local-only' } }, replay: { steps: [{ kind: 'toggle', key: 'deadbeef', on: true }] } };
  const post = async (path, body) => {
    const response = await fetch(origin + path, { method: 'POST', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(response.ok, true, String(response.status));
    return response.json();
  };
  const note = await post('/__ag/sessions/' + session + '/annotations', { id: crypto.randomUUID(), comment: 'Keep me', element: 'h1', reviewContext: context });
  await post('/__kv', { key: 'show-and-tell-edit_fixture', value: JSON.stringify({ from: 'Visible', context }) });
  const read = async path => (await fetch(origin + path)).text();
  assert.match(await read('/__ag/sessions/' + session), /local-only/);
  assert.match(await read('/__kv'), /local-only/);
  share();
  for (const path of ['/__ag/sessions/' + session, '/__kv']) {
    const body = await read(path);
    assert.match(body, /Keep me|Visible/);
    assert.doesNotMatch(body, /local-only|reviewContext/);
  }
  const join = await post('/__ag/sessions', { url: p.url() });
  assert.equal(join.id, session);
  assert.doesNotMatch(JSON.stringify(join), /local-only|reviewContext/);
  assert.deepEqual(project.get(note.id).reviewContext, context);
});

test('a comment on a shadow child records the host, even with a duplicate on the page', options, async t => {
  const { p, project } = await setup(t);
  await p.evaluate(() => {
    const el = document.createElement('aside');
    el.id = 'panel';
    document.querySelector('main').append(el);
    el.attachShadow({ mode: 'open' }).innerHTML = '<h1 class="lg:text">Overview</h1>';
  });
  await p.keyboard.press('Control+Shift+f');
  await p.locator('[data-review=inbox]').waitFor();
  await p.locator('#panel h1').click();
  const field = p.locator('[data-annotation-popup] textarea');
  await field.fill('Only the heading in this panel');
  await field.press('Enter');
  await p.locator('[data-review=inbox][data-unsent="1"]').waitFor();
  assert.equal(project.items()[0].elementPath, '#panel >>> h1.lg\\:text');
});

test('a comment keeps the step on screen when the reviewer chose the target', options, async t => {
  const { p, project } = await setup(t);
  await p.evaluate(() => {
    window.step = 3;
    (window.__SHOW_AND_TELL__ ||= {}).view = { state: () => ({ step: window.step }) };
  });
  await p.keyboard.press('Control+Shift+f');
  await p.locator('[data-review=inbox]').waitFor();
  await p.locator('h1').click();
  const field = p.locator('[data-annotation-popup] textarea');
  await field.fill('This build');
  await p.evaluate(() => { window.step = 4; });
  await field.press('Enter');
  await p.locator('[data-review=inbox][data-unsent="1"]').waitFor();
  assert.deepEqual(project.items()[0].reviewContext.view.step, { step: 3 });
});

test('fragment sessions follow back, ignore unrelated query params and agree with the CLI', options, async t => {
  const { p, origin, project } = await setup(t, { config: { routeHash: true, routeKey: ['id'] } });
  const session = () => p.evaluate(() => window.__SAT_SESSION__);
  const initial = await session();
  const change = async (hash, previous) => {
    await p.evaluate(hash => { location.hash = hash; }, hash);
    await p.waitForFunction(old => window.__SAT_SESSION__ !== old, previous);
    return session();
  };
  const first = await change('one', initial);
  const second = await change('two', first);
  assert.equal(new Set([initial, first, second]).size, 3);
  await p.goBack();
  await p.waitForFunction(id => window.__SAT_SESSION__ === id, first);
  await p.evaluate(() => history.replaceState(null, '', '/deck?id=1&other=ignored#one'));
  assert.equal(await p.evaluate(() => window.__SAT_PAGE_KEY__()), '/deck?id=1#one');
  const critique = async hash => (await project.annotate(origin + '/deck?id=1' + hash, [{ comment: 'Critique' }])).sessionId;
  assert.equal(await critique('#one'), first);
  assert.equal(await critique('#two'), second);
  assert.equal(await critique(''), initial);
  assert.equal(await change('', first), initial);
});

test('by default, anchor links stay in the same review', options, async t => {
  const { p } = await setup(t);
  const keys = await p.evaluate(() => {
    location.hash = 'contents';
    return [window.__SAT_PAGE_KEY__(), window.__SAT_SESSION_KEY_OF__(location.href)];
  });
  assert.deepEqual(keys, ['/deck', null]);
});

test('a late response cannot move a note to the previous slide', options, async t => {
  const { p, project } = await setup(t, { config: { routeHash: true } });
  const { promise: release, resolve: finish } = Promise.withResolvers();
  const { promise: intercepted, resolve: held } = Promise.withResolvers();
  await p.route('**/__ag/sessions', async route => {
    const req = route.request();
    if (req.method() !== 'POST' || !req.postDataJSON().url.endsWith('#slow')) return route.continue();
    const response = await route.fetch();
    held();
    await release;
    await route.fulfill({ response });
  });
  const initial = await p.evaluate(() => window.__SAT_SESSION__);
  await p.evaluate(() => { location.hash = 'slow'; });
  await intercepted;
  await p.evaluate(() => { location.hash = 'current'; });
  await p.waitForFunction(old => window.__SAT_SESSION__ !== old, initial);
  const current = await p.evaluate(() => window.__SAT_SESSION__);
  const delayed = p.waitForResponse(r => r.url().endsWith('/sessions') && r.request().postDataJSON()?.url?.endsWith('#slow'));
  finish();
  await delayed;
  await p.keyboard.press('Control+Shift+f');
  await p.locator('[data-review=inbox]').waitFor();
  await p.locator('h1').click();
  const field = p.locator('[data-annotation-popup] textarea');
  await field.fill('Current slide');
  await field.press('Enter');
  await p.locator('[data-review=inbox][data-unsent="1"]').waitFor();
  assert.equal(await p.evaluate(() => window.__SAT_SESSION__), current);
  assert.equal(project.items()[0].pagePath, '/deck#current');
});
