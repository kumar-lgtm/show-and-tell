// Choosing what a note is about from everything under the press: a picture
// behind a tinted layer, a caption that lets clicks through, a parent several
// steps out, and the same inside a component and a scaled frame.
// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/layers-browser.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';

const SCENE = `<div id="stage"><div class="fit"><canvas id="gl" width="600" height="400"></canvas></div><div class="ghost">Not here yet</div><div class="spacer"></div><div class="veil"></div><p id="words">A caption over the picture</p><p id="through">Clicks go past this</p></div>`;
const CSS = `body{margin:0;font:16px/1.5 system-ui}#stage{position:relative;width:600px;height:400px;margin:20px;overflow:hidden}#stage>*{position:absolute;margin:0}.fit,canvas,.veil,.spacer,.ghost{inset:0;width:600px;height:400px;display:block}.veil{background:rgba(0,0,0,.08)}.ghost{opacity:0}#words{left:40px;top:40px;width:240px}#through{left:40px;top:300px;width:240px;pointer-events:none}@media(max-width:400px){#stage{width:280px}}`;
const DRAW = `const c=gl.getContext('2d');c.fillStyle='#246';c.fillRect(0,0,600,400)`;
const doc = (body, css = '') => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script><style>${CSS}${css}</style></head><body>${body}</body></html>`;
const PAGES = {
  '/': doc(`<main><section id="show"><article class="card">${SCENE}</article></section><input id="email" placeholder="Your email"><x-card></x-card></main><script>${DRAW};document.querySelector('x-card').attachShadow({mode:'open'}).innerHTML='<style>div{position:relative;width:200px;height:80px}i,b{position:absolute;inset:0}</style><div><b id="under">Under</b><i id="cover"></i></div>'</script>`),
  '/framed': doc(`<iframe id="player" src="/scene" width="700" height="500" style="border:4px solid;margin:30px;transform:scale(.5);transform-origin:0 0"></iframe>`),
  '/scene': `<!doctype html><style>${CSS}</style>${SCENE}<script>${DRAW}</script>`,
};

test('the target chooser', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 60000, concurrency: 3 }, async (t) => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { bundle } = await import('../toolbar/build.mjs');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const { code } = await bundle(), name = uniqueName('layers'), errors = [];
  let app;
  const server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    if (path === '/__review/show-and-tell.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(code); }
    if (path.startsWith('/__review/')) return app.handler(req, res, path.slice('/__review'.length));
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(PAGES[path] || '');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); }); // first, so a browser that will not start leaves nothing running
  const origin = `http://127.0.0.1:${server.address().port}`;
  app = createReviewApp({ name, base: '/__review', origins: [origin] });
  const project = openProject(name), browser = await chromium.launch(process.env.SHOW_AND_TELL_CHROMIUM ? { executablePath: process.env.SHOW_AND_TELL_CHROMIUM } : {});
  t.after(() => browser.close());

  // Each case has its own browser context and its own words, so they run side by side.
  const jobs = [], run = (title, fn) => { jobs.push(t.test(title, { timeout: 40000 }, fn)); };
  const visit = async (path = '/', options = {}) => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    await context.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'Ana'));
    const p = await context.newPage(); p.setDefaultTimeout(6000); p.on('pageerror', (e) => errors.push(e.stack || e.message));
    await p.goto(origin + path);
    await p.waitForFunction(() => window.__SAT_NATIVE__ && window.__SAT_REVIEW__ && window.__SAT_HEALTH__?.ok);
    const shell = p.locator('.sat-shell'); await (options.hasTouch ? shell.tap() : shell.click()); await p.locator('.sat-shell.expanded').waitFor();
    return p;
  };
  const box = (p) => p.locator('[data-annotation-popup]'), field = (p) => box(p).locator('textarea');
  const pick = (p) => box(p).getByRole('button', { name: /^Choose target: / }), rows = (p) => box(p).getByRole('option');
  const row = (p, hint) => rows(p).filter({ has: p.locator('small', { hasText: new RegExp(`^${hint}$`) }) });
  const hints = (p) => rows(p).locator('small').allTextContents(), what = (p) => box(p).locator('.sat-what').textContent();
  const add = (p) => box(p).getByRole('button', { name: 'Add', exact: true }).click();
  const saved = async (comment) => { for (let i = 0; i < 100; i++) { const n = project.items().filter((x) => x.comment === comment); if (n.length) return n; await new Promise((r) => setTimeout(r, 60)); } assert.fail('not saved: ' + comment); };
  const focused = (l) => l.evaluate((n) => n === document.activeElement);
  const near = (a, b) => ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 2);

  run('opening a normal comment skips unrelated layout reads', async () => {
    const p = await visit();
    await p.evaluate(() => {
      window.measured = 0;
      for (let i = 0; i < 200; i++) {
        const node = document.createElement('div');
        const rect = node.getBoundingClientRect.bind(node);
        node.getBoundingClientRect = () => { window.measured++; return rect(); };
        document.body.append(node);
      }
    });
    await p.locator('#words').click();
    await field(p).waitFor();
    assert.equal(await p.evaluate(() => window.measured), 0);
    await p.context().close();
  });

  run('one click reaches the picture behind a tinted layer, and the note is about it', async () => {
    const p = await visit();
    await p.mouse.click(400, 200);
    assert.match(await what(p), /^Block/);
    await field(p).fill('Slow the picture down');
    assert.equal(await pick(p).getAttribute('aria-expanded'), 'false');
    await pick(p).click();
    const seen = await hints(p);
    assert.deepEqual(seen.slice(0, 3), ['.veil', '#gl', '#stage'], 'front to back; not the hidden one, the empty one or the bare wrapper');
    assert.ok(seen.includes('.card') && seen.includes('#show'), seen.join());
    assert.equal(await rows(p).last().locator('span').textContent(), 'Whole page');
    assert.equal(await row(p, '\\.veil').getAttribute('aria-selected'), 'true');
    await row(p, '#gl').hover();
    const drawn = p.locator('.sat-outline[data-kind=box]');
    assert.ok(near(await drawn.boundingBox(), await p.locator('#gl').boundingBox()), 'pointing at a row outlines it');
    await row(p, '#gl').click();
    assert.equal(await what(p), 'Canvas'); assert.equal(await rows(p).count(), 0); assert.equal(await drawn.count(), 0);
    assert.equal(await field(p).inputValue(), 'Slow the picture down'); assert.ok(await focused(field(p)), 'ready to type on');
    await add(p);
    const [n, ...more] = await saved('Slow the picture down');
    assert.equal(more.length, 0); assert.equal(n.elementPath, '#gl'); assert.equal(n.element, 'canvas'); assert.equal(n.point.of, 'canvas');
    assert.deepEqual([n.boundingBox.width, n.boundingBox.height], [600, 400]);
    await p.context().close();
  });

  run('there and back keeps the words once, and the parent and child keys follow', async () => {
    const p = await visit();
    await p.locator('#words').click();
    assert.match(await what(p), /^Text “A caption/);
    await field(p).fill('Say less');
    for (const hint of ['#gl', '#show', '#words', '#gl', '#words']) { await pick(p).click(); await row(p, hint).click(); assert.equal(await field(p).inputValue(), 'Say less'); }
    await field(p).press('Alt+ArrowUp'); assert.match(await what(p), /^Block/);
    await field(p).press('Alt+ArrowDown'); assert.match(await what(p), /^Text “A caption/);
    // From the picture, the way out is the picture's own.
    await pick(p).click(); await row(p, '#gl').click();
    await field(p).press('Alt+ArrowUp'); await field(p).press('Alt+ArrowDown'); assert.equal(await what(p), 'Canvas');
    // Put by on the picture: found again there, whichever way the reviewer gets to it.
    await p.keyboard.press('Escape'); await box(p).waitFor({ state: 'detached' });
    await p.locator('#words').click(); assert.equal(await field(p).inputValue(), '');
    await pick(p).click(); await row(p, '#gl').click(); assert.equal(await field(p).inputValue(), 'Say less');
    await add(p);
    const list = await saved('Say less'); assert.equal(list.length, 1); assert.equal(list[0].elementPath, '#gl');
    await p.context().close();
  });

  run('from the keyboard: arrows preview, Esc closes only the list, Enter chooses', async () => {
    const p = await visit();
    await p.locator('#words').click(); await field(p).fill('Keep me');
    await pick(p).focus(); await p.keyboard.press('ArrowDown');
    assert.ok(await focused(row(p, '#words')), 'starts on the one it is about');
    const from = (await hints(p)).indexOf('#words');
    await p.keyboard.press('ArrowDown'); assert.ok(await focused(rows(p).nth(from + 1)));
    assert.equal(await p.locator('.sat-outline[data-kind=box]').count(), 1);
    await p.keyboard.press('End'); assert.ok(await focused(rows(p).last()));
    await p.keyboard.press('Escape');
    assert.equal(await rows(p).count(), 0); assert.equal(await box(p).count(), 1); assert.ok(await focused(pick(p)));
    assert.match(await what(p), /^Text/); assert.equal(await field(p).inputValue(), 'Keep me');
    await p.keyboard.press('Enter');
    for (let i = await rows(p).count(); i-- && !await focused(row(p, '#gl'));) await p.keyboard.press('ArrowDown');
    await p.keyboard.press('Enter');
    assert.equal(await what(p), 'Canvas'); assert.ok(await focused(field(p)));
    await box(p).getByRole('button', { name: 'Cancel' }).click();
    assert.equal(await p.locator('.sat-outline').count(), 0);
    assert.equal(project.items().some((n) => n.comment === 'Keep me'), false);
    await p.context().close();
  });

  run('a caption that lets clicks through, a field, and a component', async () => {
    const p = await visit(), at = await p.locator('#through').boundingBox();
    await p.mouse.click(at.x + 30, at.y + 10);
    await pick(p).click(); assert.ok((await hints(p)).includes('#through')); await row(p, '#through').click();
    assert.match(await what(p), /^Text “Clicks go past/); await p.keyboard.press('Escape');
    await p.locator('#email').click(); assert.equal(await what(p), 'Field “Your email”');
    await pick(p).click(); assert.equal((await hints(p))[0], '#email'); await p.keyboard.press('Escape'); await p.keyboard.press('Escape');
    const card = await p.locator('x-card').locator('#under').boundingBox();
    await p.mouse.click(card.x + 100, card.y + 40);
    await pick(p).click(); await row(p, '#under').click(); await field(p).fill('Bolder'); await add(p);
    assert.equal((await saved('Bolder'))[0].elementPath, 'main > x-card >>> #under');
    await p.context().close();
  });

  run('a scroll before choosing a click-through picture keeps the original point', async () => {
    const p = await visit();
    await p.evaluate(() => {
      document.body.style.height = '2000px';
      const canvas = document.createElement('canvas');
      canvas.id = 'float';
      canvas.style.cssText = 'left:340px;top:150px;width:100px;height:80px;pointer-events:none';
      document.querySelector('#stage').append(canvas);
    });
    await p.mouse.click(400, 200);
    await field(p).fill('Scroll and choose');
    await p.evaluate(() => window.scrollBy(0, 110));
    await pick(p).click(); await row(p, '#float').click(); await add(p);
    const [n] = await saved('Scroll and choose');
    assert.equal(n.elementPath, '#float');
    assert.deepEqual(n.point.display, { x: 40, y: 37.5 });
    assert.equal(n.y, 200);
    await p.context().close();
  });

  run('in a scaled frame, by where it is in this window', async () => {
    const p = await visit('/framed'), inside = p.frameLocator('#player');
    const at = await inside.locator('#words').boundingBox();
    await p.mouse.click(at.x + 20, at.y + at.height / 2);
    await pick(p).click();
    const seen = await hints(p);
    assert.ok(['#words', '#gl', '#stage', '#player'].every((h) => seen.includes(h)), seen.join());
    await row(p, '#words').hover();
    assert.ok(near(await p.locator('.sat-outline[data-kind=box]').boundingBox(), at), 'outlined where it is drawn');
    await row(p, '#gl').click(); await field(p).fill('Brighter'); await add(p);
    const [n] = await saved('Brighter');
    assert.equal(n.elementPath, '#player >>> #gl'); assert.ok(Math.abs(n.boundingBox.width - 300) <= 1, JSON.stringify(n.boundingBox));
    await p.context().close();
  });

  run('on a small phone the list and every row are whole on screen', async () => {
    const p = await visit('/', { viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
    await p.touchscreen.tap(200, 380);
    await pick(p).tap(); await p.waitForTimeout(300); // popup-style.js settles the box on its own clock
    const view = { width: 320, height: 568 };
    for (const part of [box(p), box(p).getByRole('listbox'), rows(p).first()]) {
      const r = await part.boundingBox();
      assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.width <= view.width && r.y + r.height <= view.height, JSON.stringify(r));
    }
    const note = await box(p).boundingBox(), bar = await p.locator('.sat-shell').boundingBox();
    assert.ok(note.y + note.height <= bar.y, 'the expanded note stays clear of the toolbar');
    assert.ok((await rows(p).first().boundingBox()).height >= 44); assert.ok((await pick(p).boundingBox()).height >= 44);
    if (process.env.SHOW_AND_TELL_SCREENSHOTS) await p.screenshot({ path: `${process.env.SHOW_AND_TELL_SCREENSHOTS}/layers-phone.png` });
    await row(p, '#gl').tap(); assert.equal(await what(p), 'Canvas');
    await p.context().close();
  });

  await Promise.all(jobs);
  assert.deepEqual(errors, []);
});
