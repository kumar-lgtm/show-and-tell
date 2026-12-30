import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Three P1s from the video QA round (2026-11-13), end to end:
// 1. A caption element that shows a different line per cue: an Edit text note
//    said the FROM and time of the first line ever edited there, not the one on
//    screen when the edit was made, so `apply` targeted the wrong caption.
// 2. In Edit text, a press on text while the film played did not stop it; the
//    caption moved on under the caret and the first keystroke was lost.
// 3. A HyperFrames preview is built from index.html AND compositions/*.html. The
//    agent fixed a composition, index.html never changed, and the toolbar never
//    offered Reload and check.

const SKIP = !process.env.SHOW_AND_TELL_BROWSER_TESTS;

// One caption element, three cues. It redraws only when the cue changes, as most caption players do.
const CAPTIONS = `<!doctype html><html><head><meta charset="utf-8"><title>Captions</title>
<style>*{margin:0} body{width:800px;height:450px;background:#111;color:#fff;font:16px system-ui} #cc{position:absolute;left:40px;bottom:40px;font-size:28px;padding:8px}</style>
<script src="/__review/loader.js"></script></head><body>
<div id="root" data-composition-id="main" data-start="0" data-duration="20" data-width="800" data-height="450"><p id="cc">Cue one</p></div>
<script>
  (function () {
    var time = 0, playing = false, from = 0, shown = '';
    var CUES = [[0, 5, 'Cue one'], [5, 10, 'Cue two'], [10, 20, 'Cue three']];
    var now = function () { return playing ? Math.min(20, time + (performance.now() - from) / 1000) : time; };
    function render() {
      var t = now(), cue = CUES.find(function (c) { return t >= c[0] && t < c[1]; }) || CUES[2];
      if (cue[2] !== shown) { shown = cue[2]; document.getElementById('cc').textContent = shown; }
    }
    function paint() { render(); requestAnimationFrame(paint); }
    window.__player = {
      getTime: now, getDuration: function () { return 20; }, isPlaying: function () { return playing; },
      play: function () { if (!playing) { from = performance.now(); playing = true; } },
      pause: function () { time = now(); playing = false; },
      seek: function (t) { time = t; from = performance.now(); render(); },
    };
    window.__playerReady = true;
    paint();
  })();
</script></body></html>`;

async function stage(t, prefix, src, route) {
  const require = createRequire(import.meta.url);
  const playwright = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  let app;
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://x');
    if (url.pathname.startsWith('/__review/')) return app.handler(req, res, url.pathname.slice(9));
    const html = route(url.pathname);
    if (html == null) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end(html);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`, name = uniqueName(prefix);
  app = createReviewApp({ name, base: '/__review', origins: [origin], src });
  const browser = await playwright.chromium.launch();
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(src); });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await ctx.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'BK'));
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  return { origin, page, errors, project: openProject(name, { src }) };
}

test('a film: an edit on a reused caption carries the line and moment it started on, and the press stops the film', { skip: SKIP, timeout: 120000 }, async (t) => {
  const { tree } = await import('./_seed.mjs');
  const src = tree({ 'index.html': CAPTIONS });
  const { origin, page, errors, project } = await stage(t, 'video-caption', src, (p) => (p === '/' ? readFileSync(join(src, 'index.html')) : null));
  await page.goto(origin);
  await page.waitForFunction(() => window.__SAT_EDIT__ && window.__SHOW_AND_TELL__?.playhead);
  const film = () => page.evaluate(() => ({ t: window.__player.getTime(), playing: window.__player.isPlaying() }));

  // A draft on cue one, which the page then redraws away when the film moves on.
  await page.evaluate(() => { window.__player.seek(1); window.__SAT_EDIT__.toggle(true); });
  await page.locator('#cc').click();
  await page.keyboard.press('End');
  await page.keyboard.type(' zz');
  assert.equal(await page.locator('#cc').innerText(), 'Cue one zz');
  await page.evaluate(() => window.__player.seek(12));
  assert.equal(await page.locator('#cc').innerText(), 'Cue three', 'the page redrew the caption');

  // The reviewer plays it inside Edit text, then presses the caption: the press stops it there.
  await page.evaluate(() => window.__player.play());
  await page.waitForTimeout(300);
  assert.equal((await film()).playing, true);
  const box = await page.locator('#cc').boundingBox();
  await page.mouse.move(box.x + box.width - 4, box.y + box.height / 2);
  await page.mouse.down();
  const pressed = await film();
  await page.mouse.up();
  await page.waitForTimeout(400);
  const held = await film();
  assert.equal(held.playing, false, 'the press that starts an edit stops the film');
  assert.ok(Math.abs(held.t - pressed.t) < 0.12, `stopped where they pressed: ${pressed.t.toFixed(2)} vs ${held.t.toFixed(2)}`);
  assert.ok(held.t < 20, 'still on cue three');

  await page.keyboard.press('End');
  await page.keyboard.type(' now');
  assert.equal(await page.locator('#cc').innerText(), 'Cue three now', 'no keystroke lost');
  await page.evaluate(() => window.__player.seek(2)); // they move on before saving: the page redraws cue one over their words
  await page.evaluate(() => window.__SAT_EDIT__.commit());
  let edits = [];
  for (let i = 0; i < 60 && !edits.length; i++) { edits = project.items().filter((a) => a.kind === 'edit'); if (!edits.length) await page.waitForTimeout(50); }
  for (let i = 0; i < 60 && edits.length < 2; i++) { await page.waitForTimeout(50); edits = project.items().filter((a) => a.kind === 'edit'); }
  assert.equal(edits.length, 2, 'the draft the page redrew away is still sent, as its own note');
  const one = edits.find((e) => e.edit.from === 'Cue one'), three = edits.find((e) => e.edit.from === 'Cue three');
  assert.ok(one && three, `each edit keeps the line it was typed on: ${edits.map((e) => e.edit.from)}`);
  assert.equal(one.edit.to, 'Cue one zz');
  assert.equal(one.playhead.time, 1);
  assert.equal(three.edit.to, 'Cue three now');
  assert.ok(Math.abs(three.playhead.time - held.t) < 0.05, `the moment the edit started: ${three.playhead.time} vs ${held.t}`);

  // Leaving Edit text gives the film back, as for the hold on entry.
  await page.evaluate((at) => { window.__player.seek(at); window.__SAT_EDIT__.toggle(false); }, held.t);
  await page.waitForFunction(() => window.__player.isPlaying(), null, { timeout: 5000 });
  assert.deepEqual(errors, []);
});

// A stand-in HyperFrames preview: an API route whose document inlines the compositions.
test('a preview built from several files: a fixed composition offers Reload and check', { skip: SKIP, timeout: 120000 }, async (t) => {
  const { tree } = await import('./_seed.mjs');
  const src = tree({
    'index.html': '<!doctype html><html><head><meta charset="utf-8"><script>window.__SHOW_AND_TELL__ = { timeline: { time: function () { return 0; }, duration: function () { return 10; }, playing: function () { return false; }, pause: function () {}, play: function () {}, seek: function () { return Promise.resolve(); }, settled: function () {} } };</script><script src="/__review/loader.js"></script></head><body><main id="root">{{s2}}</main></body></html>',
    'compositions/s2.html': '<h1 id="cap">Caption for scene 2</h1>',
  });
  const PREVIEW = '/api/projects/demo/preview';
  const build = () => readFileSync(join(src, 'index.html'), 'utf8').replace('{{s2}}', readFileSync(join(src, 'compositions/s2.html'), 'utf8'));
  const { origin, page, errors, project } = await stage(t, 'video-preview', src, (p) => (p === PREVIEW ? build() : null));
  await page.goto(origin + PREVIEW);
  await page.waitForFunction(() => window.__SAT_CHECK__ && window.__SAT_REVIEW__ && window.__SAT_FRESH__);

  const api = async (path, body) => (await fetch(`${origin}/__review/__ag/${path}`, { method: body ? 'POST' : 'GET', headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })).json();
  const session = await api('sessions', { url: origin + PREVIEW });
  const note = await api(`sessions/${session.id}/annotations`, { id: crypto.randomUUID(), reviewer: 'BK', comment: 'Say what the turn is', element: 'h1', elementPath: '#cap', viewport: { name: 'desktop', width: 1280, height: 800 } });
  await page.evaluate(async () => { await window.__SAT_REVIEW__.refresh(); window.__SAT_REVIEW__.open('inbox'); });
  await page.getByRole('button', { name: /^Send( \d+| to agent)$/ }).click();
  for (let i = 0; i < 40 && !project.round()?.ts; i++) await page.waitForTimeout(50);
  assert.ok(project.round()?.ts, 'the round was sent');
  await page.evaluate(() => window.__SAT_REVIEW__.open(null));
  await page.waitForTimeout(3000); // the page has taken its first read of the preview

  // The fix: a composition, not index.html.
  await page.waitForTimeout(1100);
  writeFileSync(join(src, 'compositions/s2.html'), '<h1 id="cap">The turn: point at the moment</h1>');
  await project.act('resolve', note.id, 'Caption now says what the turn is (compositions/s2.html)');

  const reloadCheck = page.locator('[data-check-ui]').getByRole('button', { name: /^Reload and check/ });
  await reloadCheck.waitFor({ state: 'visible', timeout: 25000 });
  await Promise.all([page.waitForEvent('load'), reloadCheck.click()]);
  await page.waitForFunction(() => document.getElementById('cap')?.textContent === 'The turn: point at the moment');
  assert.deepEqual(errors, []);
});

test('a preview whose HTML differs on every read is never called old', { skip: SKIP, timeout: 120000 }, async (t) => {
  const { tree } = await import('./_seed.mjs');
  const src = tree({ 'index.html': '<p>x</p>' });
  let n = 0;
  const { origin, page, project } = await stage(t, 'video-volatile', src, (p) => (p === '/live' ? `<!doctype html><html><head><script>window.__SHOW_AND_TELL__ = { timeline: { time: function () { return 0; }, duration: function () { return 10; }, playing: function () { return false; }, pause: function () {}, play: function () {}, seek: function () { return Promise.resolve(); }, settled: function () {} } };</script><script src="/__review/loader.js"></script></head><body><p id="n">${++n}</p></body></html>` : null));
  await page.goto(origin + '/live');
  await page.waitForFunction(() => window.__SAT_CHECK__ && window.__SAT_FRESH__);
  const api = async (path, body) => (await fetch(`${origin}/__review/__ag/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const session = await api('sessions', { url: origin + '/live' });
  const note = await api(`sessions/${session.id}/annotations`, { id: crypto.randomUUID(), reviewer: 'BK', comment: 'x', element: 'p', elementPath: '#n' });
  await page.evaluate(async () => { await window.__SAT_REVIEW__.refresh(); window.__SAT_REVIEW__.open('inbox'); });
  await page.getByRole('button', { name: /^Send( \d+| to agent)$/ }).click();
  for (let i = 0; i < 40 && !project.round()?.ts; i++) await page.waitForTimeout(50);
  await page.waitForTimeout(1100);
  await project.act('resolve', note.id, 'done');
  await page.waitForTimeout(20000); // two content rounds
  assert.deepEqual(await page.evaluate(() => window.__SAT_FRESH__.stale), [], 'a route that changes on every read is not compared');
});

test('an ordinary page whose HTML changes with its data is never called old by content', { skip: SKIP, timeout: 120000 }, async (t) => {
  const { tree } = await import('./_seed.mjs');
  const src = tree({ 'index.html': '<p>x</p>' });
  let rows = 1;
  const { origin, page, project } = await stage(t, 'video-ordinary', src, (p) => (p === '/orders' ? `<!doctype html><html><head><script src="/__review/loader.js"></script></head><body><p id="n">${rows} orders</p></body></html>` : null));
  await page.goto(origin + '/orders');
  await page.waitForFunction(() => window.__SAT_CHECK__ && window.__SAT_FRESH__);
  const api = async (path, body) => (await fetch(`${origin}/__review/__ag/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })).json();
  const session = await api('sessions', { url: origin + '/orders' });
  const note = await api(`sessions/${session.id}/annotations`, { id: crypto.randomUUID(), reviewer: 'BK', comment: 'x', element: 'p', elementPath: '#n' });
  await page.evaluate(async () => { await window.__SAT_REVIEW__.refresh(); window.__SAT_REVIEW__.open('inbox'); });
  await page.getByRole('button', { name: /^Send( \d+| to agent)$/ }).click();
  for (let i = 0; i < 40 && !project.round()?.ts; i++) await page.waitForTimeout(50);
  await page.waitForTimeout(3000);
  rows = 2; // the data changed; the source did not
  await project.act('resolve', note.id, 'done');
  await page.waitForTimeout(20000);
  assert.deepEqual(await page.evaluate(() => window.__SAT_FRESH__.stale), [], 'no film, a document that maps to a file: only its mtime counts');
});
