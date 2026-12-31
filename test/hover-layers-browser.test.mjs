// Pointing: what a target is called, and Tab or Alt and the wheel through what
// lies under the pointer. The layer outlined is the layer the note is about.
// The page has no charset on purpose: names must not depend on it.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/hover-layers-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const PAGE = `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script><style>
body{margin:0;font:16px/1.5 system-ui;height:2400px}h1{margin:20px}#stage{position:relative;width:600px;height:300px;margin:20px}#stage>*{position:absolute;inset:0;width:600px;height:300px}
.veil{background:rgba(0,0,0,.08)}#parts,#plain,video{display:block;margin:20px;width:200px;height:80px}x-card{display:block;margin:20px;width:200px;height:40px}
@media(max-width:400px){#stage{width:340px;overflow:hidden}}</style></head><body><main><h1 id="heading">Plans for every team</h1><div id="stage"><canvas id="gl" width="600" height="300"></canvas><div class="veil"></div></div>
<canvas id="parts" width="200" height="80"></canvas><video id="film"></video><x-card></x-card><input id="email" placeholder="Your email"><button id="go">Go</button></main>
<script>gl.getContext('2d').fillRect(0,0,600,300);
parts.showAndTellTargets=()=>[{id:'back',label:'Back wheel',x:0,y:0,width:120,height:80},{id:'front',label:'Front wheel',x:0,y:0,width:100,height:80}];
document.querySelector('x-card').attachShadow({mode:'open'}).innerHTML='';</script></body></html>`;

test('layers while pointing', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 60000 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const { code } = await bundle(), name = uniqueName('hover-layers'), errors = [];
  let app;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(code); }
    if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGE);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });
  const origin = `http://127.0.0.1:${server.address().port}`;
  app = createReviewApp({ name, base: '/__review', origins: [origin] });
  const project = openProject(name), browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});
  t.after(() => browser.close());

  const visit = async (options = {}, earlyClock = false) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, ...options });
    if (earlyClock) await context.addInitScript(() => {
      const now=performance.now.bind(performance);
      Object.defineProperty(performance,'now',{value:()=>window.firstWheel ? 25 : now(),configurable:true});
    });
    await context.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
    const p = await context.newPage(); p.setDefaultTimeout(5000); p.on('pageerror', (e) => errors.push(e.stack || e.message));
    await p.goto(origin);
    await p.waitForFunction(() => window.__SAT_NATIVE__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
    const shell = p.locator('.sat-shell'); await (options.hasTouch ? shell.tap() : shell.click()); await p.locator('.sat-shell.expanded').waitFor();
    return p;
  };
  const tag = (p) => p.locator('.sat-name'), hint = (p) => tag(p).getAttribute('data-hint');
  const over = async (p, selector, x = 50, y = 20) => { const b = await p.locator(selector).boundingBox(); await p.mouse.move(b.x + x - 2, b.y + y); await p.mouse.move(b.x + x, b.y + y); };
  const reads = async (p, text) => { await p.waitForFunction((t) => document.querySelector('.sat-name')?.textContent === t, text).catch(async () => assert.equal(await tag(p).allTextContents().then(String), text)); };
  const what = (p) => p.locator('.sat-what').textContent();
  const save = async (p, comment) => {
    await p.locator('textarea.sat-field').fill(comment); await p.getByRole('button', { name: 'Add', exact: true }).click();
    for (let i = 0; i < 80; i++) { const n = project.items().find((x) => x.comment === comment); if (n) return n; await new Promise((r) => setTimeout(r, 50)); }
    assert.fail('not saved: ' + comment);
  };
  const press = async (p) => { await p.mouse.down(); await p.mouse.up(); await p.locator('textarea.sat-field').waitFor(); };

  await t.test('stacked click-through canvases and illustrated pages identify the visible layer', async () => {
    const p=await visit();
    await p.locator('#stage').evaluate(stage=>{
      stage.innerHTML='<canvas id="scene"></canvas><canvas id="paper"></canvas>';
      for(const c of stage.children) c.style.pointerEvents='none';
    });
    await over(p,'#stage'); await reads(p,'Canvas · #paper · Point only');
    await press(p);
    assert.equal(await what(p),'Canvas · #paper');
    const note=await save(p,'Mark the front canvas');
    assert.equal(note.point.of,'canvas');
    assert.match(note.elementPath,/paper/);
    await p.locator('#stage').evaluate(stage=>{
      stage.innerHTML='<div id="illustration" style="background-image:url(data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==)"></div>';
    });
    await over(p,'#stage',100,80); await reads(p,'Image · #illustration');
    await p.close();
  });

  await t.test('names say the type, then the name', async () => {
    const p = await visit();
    await over(p, '#heading'); await reads(p, 'Text · Plans for every team');
    assert.equal(await hint(p), 'Tab for layers');
    await over(p, '#parts'); await reads(p, 'Part · Front wheel');
    await over(p, '#parts', 180); await reads(p, 'Canvas · Point only');
    assert.equal(await hint(p), 'Drag to mark a region');
    await over(p, '#film'); await reads(p, 'Video · 0:00');
    await over(p, 'x-card'); await reads(p, 'Component · x-card');
    await over(p, '#go', 5, 5); await reads(p, 'Button · Go');
    await over(p, '#stage', 300, 150); await reads(p, 'Block · .veil');
    await p.context().close();
  });

  await t.test('Tab goes back a layer, Shift+Tab comes forward, and the note is about the one outlined', async () => {
    const p = await visit();
    await over(p, '#stage', 300, 150); await reads(p, 'Block · .veil');
    await p.keyboard.press('Tab'); await reads(p, 'Canvas · Point only');
    const of = Number((await hint(p)).match(/^2 of (\d+)$/)[1]);
    assert.match(await p.locator('.sat-sr[role=status]').first().textContent(), /Canvas · Point only\. 2 of/);
    await p.keyboard.press('Shift+Tab'); await reads(p, 'Block · .veil');
    await p.keyboard.press('Shift+Tab'); await reads(p, 'Whole page'); assert.equal(await hint(p), `${of} of ${of}`);
    await p.keyboard.press('Tab'); await p.keyboard.press('Tab'); await reads(p, 'Canvas · Point only');
    const b = await p.locator('#stage').boundingBox(); await p.mouse.move(b.x + 303, b.y + 151); // a hand is not still
    await press(p);
    assert.equal(await what(p), 'Canvas');
    await p.getByRole('button', { name: /^Choose target/ }).click();
    assert.equal(await p.getByRole('option').count(), of, 'the note offers the same layers');
    assert.equal(await p.getByRole('option', { selected: true }).locator('span').textContent(), 'Canvas · Point only');
    await p.keyboard.press('Escape');
    const n = await save(p, 'Slower'); assert.equal(n.elementPath, '#gl'); assert.equal(n.point.of, 'canvas');
    assert.ok(Math.abs(n.point.x - 50.5) < 1, JSON.stringify(n.point));
    await p.context().close();
  });

  await t.test('a part behind another part, and moving away starts again at the front', async () => {
    const p = await visit();
    await over(p, '#parts'); await reads(p, 'Part · Front wheel');
    await p.keyboard.press('Tab'); await reads(p, 'Part · Back wheel');
    await over(p, '#parts', 80); await reads(p, 'Part · Front wheel');
    await p.keyboard.press('Tab'); await reads(p, 'Part · Back wheel');
    await press(p); assert.equal(await what(p), 'Part · Back wheel');
    const n = await save(p, 'Rounder'); assert.equal(n.surface.id, 'back');
    await p.context().close();
  });

  await t.test('the first wheel notch works immediately, even before the repeat delay', async () => {
    const p=await visit({},true);
    await over(p,'#stage',300,150); await reads(p,'Block · .veil');
    const claimed=await p.locator('.veil').evaluate(el=>{
      const r=el.getBoundingClientRect();
      const event = new WheelEvent('wheel',{view:window,altKey:true,deltaY:100,clientX:r.x+300,clientY:r.y+150,bubbles:true,cancelable:true});
      // Emulate the first few milliseconds of a fast local page.
      window.firstWheel=true;
      try { return !el.dispatchEvent(event); } finally { window.firstWheel=false; }
    });
    assert.equal(claimed,true);
    await reads(p,'Canvas · Point only');
    await p.context().close();
  });

  await t.test('Alt and the wheel choose; a plain wheel scrolls', async () => {
    const p = await visit();
    await over(p, '#stage', 300, 150); await reads(p, 'Block · .veil');
    await p.keyboard.down('Alt'); await p.mouse.wheel(0, 100); await reads(p, 'Canvas · Point only');
    await p.waitForTimeout(120); await p.mouse.wheel(0, -100); await reads(p, 'Block · .veil');
    await p.waitForTimeout(120); await p.mouse.wheel(0, 100); await reads(p, 'Canvas · Point only');
    // A delayed toolbar measurement can arrive while the pointer is still.
    await p.evaluate(async () => {
      document.dispatchEvent(new CustomEvent('show-and-tell:insets', { detail: window.__SAT_INSETS__ }));
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    });
    assert.deepEqual(await tag(p).allTextContents(), ['Canvas · Point only']);
    await p.keyboard.up('Alt'); assert.equal(await p.evaluate(() => scrollY), 0);
    await press(p); assert.equal(await what(p), 'Canvas'); await p.keyboard.press('Escape');
    await over(p, '#stage', 300, 150); await p.keyboard.press('Tab');
    await p.mouse.wheel(0, 200); await p.waitForFunction(() => scrollY === 200);
    assert.equal(await tag(p).count(), 0, 'the choice went with the outline');
    await p.context().close();
  });

  await t.test('Tab still moves focus in a note, a field, the bar and with nothing pointed at', async () => {
    const p = await visit(), active = () => p.evaluate(() => document.activeElement.id || document.activeElement.className || document.activeElement.localName);
    await over(p, '#heading'); await press(p);
    await p.locator('textarea.sat-field').fill('x'); await p.keyboard.press('Tab');
    assert.doesNotMatch(await active(), /sat-field/); await p.getByRole('button', { name: 'Cancel' }).click();
    await p.evaluate(() => email.focus()); await over(p, '#heading'); await p.keyboard.press('Tab'); assert.equal(await active(), 'go');
    await over(p, '#stage', 300, 150); await p.keyboard.press('Shift+Tab'); assert.equal(await active(), 'email', 'focus already moving by Tab keeps moving');
    await p.context().close();
  });

  await t.test('by touch the list has the same names, with room for a finger', async () => {
    const p = await visit({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    await p.touchscreen.tap(200, 200); await p.getByRole('button', { name: /^Choose target/ }).tap();
    const row = p.getByRole('option', { name: /Canvas · Point only/ });
    assert.ok((await row.boundingBox()).height >= 44);
    await row.tap(); assert.equal(await what(p), 'Canvas');
    await p.context().close();
  });
  assert.deepEqual(errors, []);
});
