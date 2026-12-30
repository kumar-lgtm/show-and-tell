// Opt in: SHOW_AND_TELL_BROWSER_TESTS=1 SHOW_AND_TELL_PLAYWRIGHT=<module path> node --test test/arrange-browser.test.mjs
// Layout moves driven for real: the module is imported straight from toolbar/,
// with no bundle and no other toolbar on the page, over the real note store.
// SHOW_AND_TELL_SCREENSHOTS=<dir> keeps pictures of each state.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';

const HTML = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Shop</title><style>
  body{margin:0;font:16px/1.5 system-ui;background:#fff;color:#222} main{padding:20px 40px;width:800px;max-width:calc(100vw - 80px)}
  section{padding:20px;margin:0 0 20px;background:#eef1f6} #hero{height:140px} #pricing{height:160px} #faq{height:200px}
  #list{height:120px;overflow:auto;background:#f6efe6} #list p{height:300px;margin:0} footer{height:900px}
  #chat{position:fixed;right:20px;bottom:20px;width:80px;height:50px;background:#cde}
</style><main>
  <section id="hero"><h1>Shop <em>well</em></h1><a id="link" href="#gone">Read more</a></section>
  <section id="pricing"><h2>Pricing</h2><button id="buy">Buy</button><input id="field"></section>
  <section id="faq"><h2>FAQ</h2><p>Answers</p></section>
  <x-card id="card"></x-card>
  <div id="list"><p>One</p><p>Two</p></div>
</main><footer>End</footer><div id="chat">Chat</div>
<div data-feedback-toolbar id="bar" style="position:fixed;left:8px;bottom:8px;z-index:2147483647"><button id="opener">Layout</button></div>
<script>
  document.getElementById('card').attachShadow({mode:'open'}).innerHTML='<div class="in" style="height:80px;background:#dfe"><b>Inside</b></div>';
  window.heard=[];
  for (const type of ['pointerdown','pointermove','mousedown','click','keydown','keyup','input','submit'])
    for (const capture of [true,false]) document.addEventListener(type, e => heard.push(type), capture);
</script>`;

test('layout moves in a real page', { skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 120000 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { handle } = await import('../server/store.js');
  const { describeAnnotation } = await import('../server/format.js');
  const name = uniqueName('arrange'), writes = [];
  const server = createServer(async (req, res) => {
    const path = new URL(req.url, 'http://x').pathname;
    const file = /^\/(toolbar(?:\/native)?|server)\/[\w.-]+\.js$/.test(path);
    if (file) { try { res.writeHead(200, { 'Content-Type': 'text/javascript' }).end(readFileSync(new URL('..' + path, import.meta.url))); } catch { res.writeHead(404).end(); } return; }
    if (path.startsWith('/__ag/')) {
      let body = ''; for await (const part of req) body += part;
      const rest = path.slice(6);
      if (req.method !== 'GET') writes.push(`${req.method} ${rest.replace(/(ann|ses|sess)_\w+/g, ':id')}`);
      const out = await handle(new Request(`${origin}${req.url}`, { method: req.method, headers: { 'Content-Type': 'application/json', Origin: origin }, ...(body ? { body } : {}) }), name, rest);
      res.writeHead(out.status, { 'Content-Type': 'application/json' }).end(await out.text()); return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(HTML);
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const browser = await chromium.launch();
  const shots = process.env.SHOW_AND_TELL_SCREENSHOTS;
  if (shots) mkdirSync(shots, { recursive: true });
  t.after(async () => { await browser.close(); server.closeAllConnections(); await new Promise((r) => server.close(r)); cleanup(); });

  const errors = [];
  async function visit(options = {}) {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...options });
    const p = await context.newPage(); p.setDefaultTimeout(5000); p.on('pageerror', (e) => errors.push(e.message));
    await p.goto(origin);
    await p.evaluate(async () => {
      const { createArrange } = await import('/toolbar/arrange.js');
      const post = async (path, body) => { const r = await fetch('/__ag/' + path, { method: 'POST', body: JSON.stringify(body) }); if (!r.ok) throw Object.assign(new Error('no'), { status: r.status }); return r.json(); };
      window.session = (await post('sessions', { url: location.href })).id;
      window.ended = []; window.sent = []; window.refuse = 0;
      window.arrange = createArrange({
        endpoint: '/__ag', getSession: () => window.session, onClose: (e) => ended.push(e.by),
        submit: async (note) => { sent.push(note); if (window.refuse) throw Object.assign(new Error('no'), { status: window.refuse }); return post(`sessions/${session}/annotations`, note); },
      });
      document.getElementById('opener').onclick = () => arrange.open();
    });
    writes.length = 0;
    return p;
  }
  const ui = (p) => p.locator('[data-sk-arrange]');
  const open = async (p) => { await p.click('#opener'); await p.evaluate(() => { heard.length = 0; }); };
  const act = (p, name) => ui(p).locator(`[data-act="${name}"]`);
  const says = (p) => ui(p).locator('[role=status]').textContent();
  const boxOf = async (p, cls = 'after') => { const b = await ui(p).locator(`.${cls}`).first().boundingBox(); return b && [b.x, b.y, b.width, b.height].map(Math.round); };
  const pull = async (p, from, to, steps = 6) => { await p.mouse.move(...from); await p.mouse.down(); await p.mouse.move(...to, { steps }); await p.mouse.up(); };
  const notes = async (p) => (await (await p.request.get(`${origin}/__ag/sessions/${await p.evaluate(() => session)}`)).json()).annotations;
  const shot = async (p, file) => { if (shots) await p.screenshot({ caret: "initial", path: `${shots}/${file}.png` }); };

  await t.test('drag an element, compare, say why, add it, take it back', async () => {
    const p = await visit();
    const before = await p.evaluate(() => document.body.innerHTML);
    await open(p); await shot(p, 'idle');
    // Pressed and pulled in one go. Pricing is at 40,180 and 800 wide.
    const at = await p.locator('#pricing').boundingBox();
    await pull(p, [600, at.y + 100], [640, at.y + 280]);
    assert.deepEqual(await boxOf(p), [80, at.y + 180, at.width, at.height].map(Math.round));
    assert.deepEqual(await boxOf(p, 'before'), [at.x, at.y, at.width, at.height].map(Math.round));
    assert.deepEqual(await p.locator('#pricing').boundingBox(), at, 'the page has not moved');
    await act(p, 'view:after').click(); assert.equal(await boxOf(p, 'before'), null);
    await act(p, 'view:both').click();
    // The corner, then undo and redo each step.
    const [x, y, w, h] = await boxOf(p);
    await pull(p, [x + w, y + h], [x + w - 100, y + h + 40]);
    assert.deepEqual(await boxOf(p), [x, y, w - 100, h + 40]);
    await act(p, 'undo').click(); assert.deepEqual(await boxOf(p), [x, y, w, h]);
    await act(p, 'redo').click(); assert.deepEqual(await boxOf(p), [x, y, w - 100, h + 40]);
    await ui(p).locator('#why').fill('Price after the questions');
    await act(p, 'intent:question').click(); await shot(p, 'move');
    assert.deepEqual(writes, [], 'nothing is written before Add');
    await act(p, 'commit').click();
    await ui(p).locator('[data-act^="withdraw"]').waitFor();
    assert.deepEqual(writes, ['POST sessions/:id/annotations', 'PATCH annotations/:id']);
    const [note] = await notes(p), rows = Object.fromEntries(describeAnnotation(note).rows);
    assert.equal(rows.selector, '#pricing'); assert.equal(rows.moved, '40px right and 180px down');
    assert.equal(rows.resized, `800×200 → 700×240`.replace('800×200', `${w}×${h}`).replace('700×240', `${w - 100}×${h + 40}`));
    assert.equal(rows.said, 'Price after the questions'); assert.equal(note.intent, 'question');
    assert.equal(note.layout.relation.selector, '#faq');
    await shot(p, 'added');
    await ui(p).locator('[data-act^="withdraw"]').click();
    await ui(p).locator('ul').waitFor({ state: 'hidden' });
    assert.equal((await notes(p))[0].status, 'dismissed');
    await p.keyboard.press('Escape');
    assert.deepEqual(await p.evaluate(() => [ended, arrange.active(), document.activeElement.id]), [['reviewer'], false, 'opener']);
    const now = await p.evaluate(() => document.body.innerHTML);
    assert.equal(now, before, 'the page is as it was');
    await p.context().close();
  });

  await t.test('the page hears nothing while it is open, and everything after', async () => {
    const p = await visit(); await open(p);
    await p.click('#link', { force: true, position: { x: 5, y: 5 } }); await p.mouse.dblclick(120, 260);
    await p.evaluate(() => document.getElementById('field').focus()); await p.keyboard.type('abc'); await p.keyboard.press('Enter');
    assert.deepEqual(await p.evaluate(() => [heard, field.value, location.hash]), [[], '', '']);
    // Another part of the toolbar still works, and opening twice is once.
    await p.click('#opener'); assert.equal(await ui(p).count(), 1);
    await p.evaluate(() => { arrange.close(); arrange.close(); heard.length = 0; });
    assert.deepEqual(await p.evaluate(() => ended), ['host']);
    await p.click('#buy'); assert.ok((await p.evaluate(() => heard)).includes('click'));
    await p.evaluate(() => { arrange.open(); arrange.destroy(); });
    assert.deepEqual(await p.evaluate(() => [ended, arrange.open(), document.querySelectorAll('[data-sk-arrange]').length]), [['host', 'host'], false, 0]);
    await p.context().close();
  });

  await t.test('the keyboard alone: pick, walk, move, resize, add', async () => {
    const p = await visit();
    await p.focus('#opener'); await p.keyboard.press('Enter');
    await act(p, 'browse').focus(); await p.keyboard.press('Enter');
    assert.match(await says(p), /section “Shop well”/);
    await act(p, 'tree:next').focus(); await p.keyboard.press('Enter'); assert.match(await says(p), /section “Pricing”/);
    await act(p, 'tree:child').focus(); await p.keyboard.press('Enter'); assert.match(await says(p), /h2 “Pricing”/);
    await act(p, 'tree:parent').focus(); await p.keyboard.press('Enter'); assert.match(await says(p), /section “Pricing”/);
    const start = await boxOf(p);
    await ui(p).locator('.after').focus();
    await p.keyboard.press('ArrowRight'); await p.keyboard.press('Shift+ArrowDown');
    await ui(p).locator('.grip.se').focus(); await p.keyboard.press('Shift+ArrowLeft');
    assert.deepEqual(await boxOf(p), [start[0] + 1, start[1] + 10, start[2] - 10, start[3]]);
    // Exact numbers, and a number that is not one.
    await ui(p).locator('[data-rect=height]').fill('90'); await p.keyboard.press('Enter');
    assert.equal((await boxOf(p))[3], 90);
    await ui(p).locator('[data-rect=height]').fill(''); await p.keyboard.press('Tab');
    assert.equal((await boxOf(p))[3], 90);
    await ui(p).locator('.after').focus(); await p.keyboard.press('Enter'); await p.keyboard.type('Tighter');
    await p.keyboard.press('ControlOrMeta+Enter');
    await ui(p).locator('[data-act^="withdraw"]').waitFor();
    const note = (await notes(p)).at(-1);
    assert.equal(note.note, 'Tighter'); assert.equal(note.rearrange.currentRect.height, 90);
    await p.context().close();
  });

  await t.test('placeholders: draw one, click one, press one', async () => {
    const p = await visit(); await open(p);
    await act(p, 'piece:card').click(); await pull(p, [500, 600], [300, 450]);
    assert.deepEqual(await boxOf(p), [300, 450, 200, 150]);
    await ui(p).locator('#name').fill('Quotes'); await shot(p, 'placeholder');
    const fits = await ui(p).evaluate((n) => { const q = (s) => n.shadowRoot.querySelector(s).getBoundingClientRect(); return q('[data-act=commit]').right <= q('.panel').right - 8; });
    assert.ok(fits, 'the longest button fits its panel');
    await act(p, 'commit').click(); await ui(p).locator('[data-act^="withdraw"]').waitFor();
    const note = (await notes(p)).at(-1), rows = Object.fromEntries(describeAnnotation(note).rows);
    assert.equal(rows.size, '200×150 at the drop point'); assert.equal(rows['dropped at'], 'x 300, y 450 in the viewport'); assert.equal(rows.label, 'Quotes');
    assert.ok(note.elementPath);
    await act(p, 'piece:button').click(); await p.mouse.click(400, 300);
    assert.deepEqual(await boxOf(p), [328, 278, 144, 44]);
    await act(p, 'cancel').click();
    await act(p, 'piece:image').focus(); await p.keyboard.press('Enter');
    assert.deepEqual(await boxOf(p), [440, 270, 400, 260]);
    // A placeholder is work: one Esc asks, the second discards.
    await p.keyboard.press('Escape'); assert.match(await says(p), /again to discard/);
    await p.keyboard.press('Escape'); assert.equal(await boxOf(p), null);
    assert.equal(await p.evaluate(() => sent.length), 1);
    await p.context().close();
  });

  await t.test('a change is kept through a refusal, a close and a lost connection', async () => {
    const p = await visit(); await open(p);
    const at = await p.locator('#faq').boundingBox();
    await pull(p, [600, at.y + 150], [630, at.y + 150]);
    const moved = await boxOf(p);
    // Something else cannot be picked over it by accident.
    await p.mouse.click(600, 60); assert.match(await says(p), /Add or cancel/); assert.deepEqual(await boxOf(p), moved);
    await p.evaluate(() => { refuse = 413; }); await act(p, 'commit').click();
    await p.waitForFunction(() => /Too long/.test(document.querySelector('[data-sk-arrange]').shadowRoot.querySelector('[role=status]').textContent));
    await p.evaluate(() => { refuse = 0; window.was = session; session = ''; }); await act(p, 'commit').click(); assert.match(await says(p), /Not connected/);
    await p.evaluate(() => { session = was; arrange.close(); arrange.open(); });
    assert.deepEqual(await boxOf(p), moved); assert.match(await says(p), /not added yet/);
    // The page moves under it: the change keeps its distance.
    await p.evaluate(() => { document.getElementById('hero').style.height = '190px'; window.dispatchEvent(new Event('resize')); });
    assert.deepEqual(await boxOf(p), [moved[0], moved[1] + 50, moved[2], moved[3]]);
    await p.evaluate(() => history.pushState({}, '', '/other')); await act(p, 'commit').click(); assert.match(await says(p), /another page/);
    await p.evaluate(() => history.pushState({}, '', '/')); await act(p, 'commit').click();
    await ui(p).locator('[data-act^="withdraw"]').waitFor();
    assert.equal(await p.evaluate(() => new Set(sent.map((n) => n.id)).size), 1, 'a retry is the same note');
    // The agent finishes it: a stream frame takes the outline away.
    const note = (await notes(p)).at(-1);
    assert.equal(await ui(p).locator('.ghost').count(), 1);
    await p.evaluate((id) => arrange.ingest({ payload: { id, kind: 'rearrange', status: 'resolved' } }), note.id);
    assert.equal(await ui(p).locator('.ghost').count(), 0);
    await p.evaluate((n) => arrange.ingest(n), note); assert.equal(await ui(p).locator('.ghost').count(), 1);
    assert.equal(await ui(p).locator('[data-act^="withdraw"]').count(), 0, 'only what was added here can be taken back here');
    await p.context().close();
  });

  await t.test('a reason that did not save says so, and a picked element that goes is flagged', async () => {
    const p = await visit(); await open(p);
    const draw = async () => { const at = await p.locator('#faq').boundingBox(); await pull(p, [600, at.y + 150], [630, at.y + 150]); await ui(p).locator('#why').fill('Because'); };
    const failed = () => p.waitForFunction(() => /not your reason/.test(document.querySelector('[data-sk-arrange]').shadowRoot.querySelector('[role=status]').textContent));
    await p.route('**/__ag/annotations/*', (r) => (r.request().method() === 'PATCH' ? r.abort() : r.continue()));
    await draw(); await act(p, 'commit').click(); await failed();
    assert.equal(await act(p, 'commit').textContent(), 'Try again');
    await p.unroute('**/__ag/annotations/*'); await act(p, 'commit').click();
    await ui(p).locator('[data-act^="withdraw"]').waitFor();
    assert.equal(await p.evaluate(() => sent.length), 1, 'only the reason was sent again'); assert.equal((await notes(p)).at(-1).note, 'Because');
    await p.route('**/__ag/annotations/*', (r) => r.abort());
    await draw(); await act(p, 'commit').click(); await failed();
    await act(p, 'cancel').click(); assert.match(await says(p), /without a reason/); assert.equal(await ui(p).locator('[data-act^="withdraw"]').count(), 2);
    await p.unroute('**/__ag/annotations/*');
    await draw(); const kept = await boxOf(p);
    await p.evaluate(() => { document.getElementById('faq').remove(); window.dispatchEvent(new Event('resize')); });
    assert.deepEqual(await boxOf(p), kept);
    await act(p, 'commit').click(); await p.waitForFunction(() => sent.length === 3);
    assert.deepEqual(await p.evaluate(() => [sent[2].elementPath, sent[2].layout.targetMissing]), ['#faq', true]);
    await p.context().close();
  });

  await t.test('components, fixed things and scrollers', async () => {
    const p = await visit(); await open(p);
    const card = await p.locator('#card').evaluate((n) => n.shadowRoot.firstChild.getBoundingClientRect().toJSON());
    await p.mouse.click(700, card.y + 60); await pull(p, [700, card.y + 60], [720, card.y + 60]);
    await act(p, 'commit').click(); await ui(p).locator('[data-act^="withdraw"]').waitFor();
    assert.match(await p.evaluate(() => sent.at(-1).elementPath), /^#card >>> /);
    await p.evaluate(() => scrollTo(0, 300));
    const list = await p.locator('#list').boundingBox();
    await p.mouse.move(700, list.y + 60); await p.mouse.wheel(0, 100);
    await p.waitForFunction(() => document.getElementById('list').scrollTop === 100);
    await p.evaluate(() => scrollTo(0, 200));
    const chat = await p.locator('#chat').boundingBox();
    await pull(p, [chat.x + 40, chat.y + 25], [chat.x + 40, chat.y - 75]);
    await act(p, 'commit').click(); await p.waitForFunction(() => sent.length === 2);
    const fixed = await p.evaluate(() => sent[1]);
    assert.equal(fixed.isFixed, true); assert.equal(fixed.layout.delta.y, -100); assert.equal(fixed.rearrange.originalRect.y, Math.round(chat.y));
    await p.context().close();
  });

  await t.test('on a phone a tap picks, a drag on the box moves it, and nothing is off screen', async () => {
    const p = await visit({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
    await p.tap('#opener'); await p.touchscreen.tap(200, 200);
    await ui(p).locator('.after').waitFor();
    // A real finger: on the box it drags, on the page it scrolls and picks nothing.
    const cdp = await p.context().newCDPSession(p);
    const swipe = async (x, y, dy, { drop = false } = {}) => {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (let i = 1; i <= 5; i++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + (dy * i) / 5 }] });
      // Hold at the drop point before lifting. A fling makes Linux Chromium consume the next tap to stop it.
      if (drop) await p.waitForTimeout(150);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };
    const from = await boxOf(p);
    await swipe(from[0] + 60, from[1] + 60, 50, { drop: true });
    assert.deepEqual(await boxOf(p), [from[0], from[1] + 50, from[2], from[3]]); assert.equal(await p.evaluate(() => scrollY), 0);
    await shot(p, 'phone');
    await act(p, 'cancel').tap();
    await ui(p).locator('.after').waitFor({ state: 'hidden' });
    await swipe(200, 350, -120);
    await p.waitForFunction(() => scrollY > 50); assert.equal(await boxOf(p), null);
    const m = await p.evaluate(() => {
      const root = document.querySelector('[data-sk-arrange]').shadowRoot, r = root.querySelector('.panel').getBoundingClientRect();
      const small = [...root.querySelectorAll('.panel button')].filter((b) => b.getClientRects().length && b.getBoundingClientRect().height < 44).map((b) => b.textContent);
      return { left: r.left, right: innerWidth - r.right, bottom: innerHeight - r.bottom, small };
    });
    assert.ok(m.left >= 0 && m.right >= 0 && m.bottom >= 0, JSON.stringify(m)); assert.deepEqual(m.small, []);
    await p.context().close();
  });

  assert.deepEqual(errors, []);
});
