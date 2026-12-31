// What a note is about when a clear layer lies over a canvas or an image, and
// the place in it that is kept. In the page and in a scaled frame, with a bundle
// built here from toolbar/entry.jsx (never dist/).
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/media-pick-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const PICTURE = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="teal"/></svg>');
// The stage is 800×400: words at the top left, open space from the middle on.
const STAGE = `<style>body{margin:0;font:16px/1.5 system-ui}main{position:relative;width:800px;height:400px}main>canvas,main>img,#live{position:absolute;inset:0;width:100%;height:100%}
#live section{position:absolute;left:20px;top:20px;width:260px}#live h1,#live p{margin:0}#go{position:absolute;left:600px;top:300px;width:120px;height:40px}
#tint{position:absolute;left:300px;top:20px;width:80px;height:80px;background:rgba(200,0,0,.4)}#badge{position:absolute;left:300px;top:120px;width:80px;height:80px}#badge::before{content:"New"}
#gap{position:absolute;left:300px;top:220px;width:80px;height:80px}#gap::before{content:"";display:table}#hit{position:absolute;left:300px;top:310px;width:80px;height:80px}</style>
<main><canvas id="scene" width="1600" height="800" aria-hidden="true"></canvas><div id="live" aria-live="polite"><section style="visibility:hidden">Hidden intro</section><section><h1>Opening words</h1><p>More about them.</p></section>
<div id="tint"></div><div id="badge"></div><div id="gap"></div><div id="hit" role="button" aria-label="Turn"></div><button id="go">Go on</button></div></main>
<script>const c=document.getElementById('scene').getContext('2d');c.fillStyle='#246';c.fillRect(0,0,1600,800)</script>`;
const PAGE = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script></head><body>${STAGE}
<iframe id="deck" src="/stage" style="position:absolute;left:40px;top:420px;width:800px;height:400px;border:4px solid #999;transform:scale(.5);transform-origin:0 0"></iframe></body></html>`;

test('a note through a clear layer is about the picture', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 120000 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const { code } = await bundle();
  const browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {}); // first: a browser that is missing leaves no server behind
  let app;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(code); }
    if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(path === '/stage' ? '<!doctype html>' + STAGE : PAGE);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`, name = uniqueName('media-pick');
  app = createReviewApp({ name, base: '/__review', origins: [origin] });
  const project = openProject(name), errors = [];
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
  const p = await context.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.stack || e.message));
  await p.goto(origin);
  await p.waitForFunction(() => window.__SAT_NATIVE__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
  await p.locator('.sat-shell').click(); await p.locator('.sat-shell.expanded').waitFor();

  const box = p.locator('[data-annotation-popup]'), what = () => box.locator('.sat-what').textContent();
  const parent = () => box.getByRole('button', { name: /^Select parent/ }).click(), child = () => box.getByRole('button', { name: /^Select child/ }).click();
  const drop = async () => { await box.getByRole('button', { name: 'Cancel', exact: true }).click(); await box.waitFor({ state: 'detached' }); };
  const add = async (comment) => {
    await box.locator('textarea').fill(comment); await box.getByRole('button', { name: 'Add', exact: true }).click(); await box.waitFor({ state: 'detached' });
    for (let i = 0; i < 100; i++) { const n = project.items().find((x) => x.comment === comment); if (n) return n; await new Promise((r) => setTimeout(r, 50)); }
    assert.fail(`never saved: ${comment}`);
  };
  const near = (point, x, y, of) => { assert.equal(point?.of, of); assert.ok(Math.abs(point.x - x) < 0.6 && Math.abs(point.y - y) < 0.6, JSON.stringify(point)); };

  await t.test('open space is the canvas, with the place in it, wherever the page is by the time it is added', async () => {
    assert.deepEqual(await p.evaluate(() => document.elementsFromPoint(500, 200).map((n) => n.localName)), ['div', 'canvas', 'main', 'body', 'html']);
    await p.mouse.click(500, 100);
    assert.equal(await what(), 'Canvas');
    await p.evaluate(() => { document.querySelector('main').style.marginTop = '30px'; });
    const n = await add('Brighter here');
    await p.evaluate(() => { document.querySelector('main').style.marginTop = ''; });
    assert.equal(n.elementPath, '#scene'); near(n.point, 62.5, 25, 'canvas');
    assert.deepEqual(n.point.source, { width: 1600, height: 800 });
    assert.match(n.nearbyText, /Opening words/); assert.doesNotMatch(n.nearbyText, /Hidden intro/);
  });

  await t.test('words, controls, painted layers and pseudo-content stay what was pressed', async () => {
    for (const [x, y, path] of [[60, 34, /h1$/], [660, 320, /^#go$/], [340, 60, /^#tint$/], [340, 180, /^#badge$/], [340, 350, /^#hit$/]]) {
      await p.mouse.click(x, y);
      const n = await add(`At ${x}, ${y}`);
      assert.match(n.elementPath, path); assert.equal(n.point, undefined, `${path} is not a place in the canvas`);
    }
    // An empty pseudo-element that only clears floats hides nothing.
    await p.mouse.click(340, 270); assert.equal(await what(), 'Canvas'); await drop();
  });

  await t.test('the place goes with the layer chosen, and is never left over', async () => {
    await p.mouse.click(400, 200); await parent();
    const up = await add('The whole stage');
    assert.match(up.elementPath, /main$/); assert.equal(up.point, undefined);
    await p.mouse.click(640, 200); await parent(); await child();
    near((await add('Back on the canvas')).point, 80, 50, 'canvas');
    // Pressed, then dropped: a note begun from the keyboard has no place.
    await p.mouse.click(500, 200); await drop();
    await p.locator('#go').focus(); await p.keyboard.press('Enter');
    const key = await add('From the keyboard'); assert.equal(key.elementPath, '#go'); assert.equal(key.point, undefined);
  });

  await t.test('a scaled frame: its canvas and the place in it, not the last press outside', async () => {
    const at = await p.locator('#deck').boundingBox(), inside = (x, y) => [at.x + (4 + x) * 0.5, at.y + (4 + y) * 0.5];
    await p.mouse.click(500, 100); await drop();
    await p.mouse.click(...inside(200, 300));
    assert.equal(await what(), 'Canvas');
    const n = await add('Darker in the deck');
    assert.match(n.elementPath, /#deck >>> #scene$/); near(n.point, 25, 75, 'canvas');
    await p.mouse.click(500, 100); await drop();
    await p.mouse.click(...inside(660, 320));
    const go = await add('Larger in the deck'); assert.match(go.elementPath, />>> #go$/); assert.equal(go.point, undefined);
    await p.mouse.click(...inside(500, 200)); await parent();
    assert.equal((await add('All of the deck')).point, undefined);
  });

  await t.test('an image, and a box drawn on the picture', async () => {
    await p.evaluate((src) => { const i = new Image(); i.id = 'photo'; i.src = src; scene.after(i); return i.decode(); }, PICTURE);
    await p.mouse.click(600, 100);
    const n = await add('Crop this'); assert.equal(n.elementPath, '#photo'); near(n.point, 75, 25, 'img');
    await p.evaluate(() => photo.remove());
    await p.mouse.move(420, 120); await p.mouse.down(); await p.mouse.move(500, 160, { steps: 4 }); await p.mouse.move(580, 240, { steps: 4 }); await p.mouse.up();
    const drawn = await add('This part'); assert.equal(drawn.elementPath, '#scene'); near(drawn.point, 52.5, 30, 'canvas');
    assert.ok(Math.abs(drawn.point.region.x1 - 72.5) < 0.6 && Math.abs(drawn.point.region.y1 - 60) < 0.6, JSON.stringify(drawn.point));
  });

  await t.test('hover looks once a frame, shows the canvas, and does not come back after a press', async () => {
    await p.mouse.move(60, 34); await p.mouse.move(500, 200);
    const hover = p.locator('.sat-outline[data-kind=hover]'); await hover.waitFor();
    await p.waitForFunction(() => { const r = document.querySelector('.sat-outline[data-kind=hover]').getBoundingClientRect(); return Math.abs(r.width - 800) < 12 && Math.abs(r.height - 400) < 12; });
    const looks = await p.evaluate(async () => {
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const was = window.__SAT_VISIBLE_TARGET__; let n = 0; window.__SAT_VISIBLE_TARGET__ = (...a) => { n++; return was(...a); };
      const send = (type, x) => live.dispatchEvent(new PointerEvent(type, { bubbles: true, composed: true, isPrimary: true, pointerId: 1, clientX: x, clientY: 200 }));
      const frame = () => new Promise((r) => requestAnimationFrame(r));
      for (let i = 0; i < 20; i++) send('pointermove', 450 + i);
      const during = n; await frame(); const after = n;
      send('pointermove', 480); send('pointerdown', 480); const pressed = n; await frame(); const late = n; send('pointercancel', 480);
      window.__SAT_VISIBLE_TARGET__ = was;
      return { during, after, late: late - pressed };
    });
    assert.deepEqual(looks, { during: 0, after: 1, late: 0 });
    await hover.waitFor({ state: 'hidden' });
  });

  assert.deepEqual(errors, []);
});
