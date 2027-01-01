// Opt in after building: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/target-scope-browser.test.mjs
// Which element a note is about, when a plain selector can't say: utility
// classes, repeated components with open shadow roots, and frames. The page has
// a look-alike outside every scope, so a wrong answer is another element.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const PAGE = (other) => `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><script src="/__review/loader.js"></script>
<style>body{margin:0;font:16px system-ui}main{padding:30px}button{padding:10px;font-size:15px;color:rgb(1,2,3)}iframe{display:block;border:6px solid #ccc;margin:12px 0}</style></head><body><main>
<article><button class="md:text-lg">Open item</button></article>
<article><button class="lg:px-4 w-[calc(100%-2rem)]">Open item</button></article>
<section data-item="A"><button class="buy">Buy</button></section><section data-item="B"><button class="buy">Buy</button></section>
<p><button id="outside">Learn more</button></p>
<div id="cards"><x-card></x-card><x-card></x-card><x-card></x-card></div>
<div id="custom"></div>
<iframe id="preview" src="/frame" width="500" height="260"></iframe>
<iframe id="foreign" src="${other}/frame" width="300" height="60"></iframe>
</main><script>
document.querySelectorAll('x-card').forEach((c,i)=>{c.attachShadow({mode:'open'}).innerHTML='<style>button{font-size:19px;padding:6px}</style><h3>Card '+(i+1)+'</h3><button>Learn more</button>'});
const root=custom.attachShadow({mode:'open'});root.innerHTML='<x-inner></x-inner><button>Learn more</button>';
root.querySelector('x-inner').attachShadow({mode:'open'}).innerHTML='<button class="hover:underline">Learn more</button>';
</script></body></html>`;
const FRAME = '<!doctype html><style>body{margin:0;font:16px system-ui}button{font-size:21px;padding:8px}</style><h2>In the frame</h2><p><button>Learn more</button></p><iframe name="nested" src="/nested" width="300" height="110"></iframe>';
const NESTED = '<!doctype html><style>body{margin:0}</style><div id="deep"></div><button id="outside">Learn more</button><script>deep.attachShadow({mode:"open"}).innerHTML="<button>Learn more</button>"</script>';

test('a target is found in its own component or frame, or not at all', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 180000,
}, async (t) => {
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  let app, other = '';
  const serve = async (handler) => {
    const s = createServer(handler);
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    return { s, origin: `http://127.0.0.1:${s.address().port}` };
  };
  const html = (res, body) => { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(body); };
  const far = await serve((req, res) => html(res, FRAME));
  other = far.origin;
  const main = await serve((req, res) => {
    if (req.url.startsWith('/__review/')) return app.handler(req, res, new URL(req.url, 'http://x').pathname.slice('/__review'.length));
    if (['/toolbar/selector.js', '/toolbar/private.js', '/server/target.js'].includes(req.url)) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(readFileSync(new URL('..' + req.url, import.meta.url))); }
    html(res, req.url === '/frame' ? FRAME : req.url === '/nested' ? NESTED : PAGE(other));
  });
  const { origin } = main, name = uniqueName('target-scope');
  app = createReviewApp({ name, base: '/__review', origins: [origin], voiceBudget: null, voiceTranscriber: { id: 'qa', disclosure: 'QA', async transcribe() { return { text: 'Make this larger.' }; } } });
  const project = openProject(name), browser = await chromium.launch(), errors = [];
  t.after(async () => { await browser.close(); for (const { s } of [main, far]) { s.closeAllConnections(); await new Promise((r) => s.close(r)); } cleanup(); });
  const visit = async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 1100 } });
    await context.addInitScript(() => {
      localStorage.setItem('feedback-toolbar-reviewer', 'Ana');
      if (navigator.mediaDevices) navigator.mediaDevices.getUserMedia = async () => ({ getTracks: () => [{ stop() {} }] });
      window.MediaRecorder = class { static isTypeSupported() { return true; } constructor() { this.mimeType = 'audio/webm'; this.state = 'inactive'; } start() { this.state = 'recording'; } stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['x']) }); this.onstop?.(); } };
    });
    const page = await context.newPage(); page.setDefaultTimeout(8000); page.on('pageerror', (e) => errors.push(e.message));
    await page.goto(origin);
    await page.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_TWEAK__ && window.__SAT_VOICE__ && window.__SAT_CHECK__ && window.__SAT_HEALTH__?.ok);
    await page.evaluate(async () => {
      window.S = await import('/toolbar/selector.js'); window.T = await import('/server/target.js');
      const frame = preview.contentDocument, nested = frame.querySelector('iframe').contentDocument, card = (i) => document.querySelectorAll('x-card')[i].shadowRoot.querySelector('button');
      window.targets = {
        utility: document.querySelectorAll('article button')[1], anchored: document.querySelector('[data-item=B] button'), card: card(1),
        component: custom.shadowRoot.querySelector('button'), inner: custom.shadowRoot.querySelector('x-inner').shadowRoot.querySelector('button'),
        frame: frame.querySelector('button'), nested: nested.querySelector('button'), deep: nested.querySelector('#deep').shadowRoot.querySelector('button'),
      };
      // What an agent's note would find; `standalone` is how shots.js sends it.
      window.find = (sel, hints = { texts: ['Learn more'] }) => { const out = {}, n = T.pickTarget([sel], hints, out); return { n, review: out.review || null, place: out.place }; };
    });
    return page;
  };

  await t.test('every kind of target comes back from its own path, words or none', async () => {
    const p = await visit();
    const got = await p.evaluate(() => Object.fromEntries(Object.entries(targets).map(([k, el]) => {
      const path = S.selectorOf(el), exact = S.exactSelectorOf(el), alone = new Function(`return (${T.pickTarget.toString()})(${JSON.stringify([exact])}, {texts: []})`);
      return [k, { path, exact, same: find(path, T.noteHints({ edit: { from: el.textContent, to: 'New' } })).n === el, bare: find(exact, null).n === el, standalone: alone() === el }];
    })));
    for (const [k, v] of Object.entries(got)) assert.deepEqual([k, v.same, v.bare, v.standalone], [k, true, true, true], JSON.stringify(v));
    assert.equal(got.utility.path, 'main > article > button.lg\\:px-4');
    assert.equal(got.anchored.path, 'section[data-item=B] > button.buy');
    assert.equal(got.component.path, '#custom >>> button');
    assert.equal(got.inner.path, '#custom >>> x-inner >>> button.hover\\:underline');
    assert.equal(got.frame.path, '#preview >>> p > button');
    assert.equal(got.deep.path, '#preview >>> iframe[name=nested] >>> #deep >>> button');
    assert.equal(got.card.path, '#cards > x-card:nth-of-type(2):nth-last-of-type(2) >>> button');
    await p.context().close();
  });

  await t.test('a host that is gone, doubled or replaced finds nothing, never the look-alike outside', async () => {
    const p = await visit();
    const got = await p.evaluate(() => {
      const path = Object.fromEntries(Object.entries(targets).map(([k, el]) => [k, S.selectorOf(el)])), said = (r) => [r.n === null, r.review], out = {};
      // Two cards of three left: the third is in the second's place now.
      document.querySelector('x-card').remove(); out.removed = said(find(path.card));
      // As many as before, but another card is in that place.
      const card = document.createElement('x-card'); card.attachShadow({ mode: 'open' }).innerHTML = '<button>Something else</button>';
      document.querySelector('x-card').replaceWith(card, document.createElement('x-card')); out.replaced = said(find(path.card));
      const twin = document.createElement('div'); twin.id = 'custom'; twin.attachShadow({ mode: 'open' }).innerHTML = '<button>Learn more</button>';
      document.querySelector('main').prepend(twin); out.doubled = said(find(path.component)); twin.remove();
      out.again = find(path.component).n === targets.component;
      custom.shadowRoot.querySelector('x-inner').remove(); out.inner = said(find(path.inner));
      custom.remove(); out.host = said(find(path.component));
      // The comment tool's own way of writing it, and one cut off before its host.
      out.upstream = said(find('#custom > ⟨shadow⟩ button')); out.cut = said(find('⟨shadow⟩ button'));
      return out;
    });
    assert.deepEqual(got, { removed: [true, 'missing'], replaced: [true, 'missing'], doubled: [true, 'ambiguous'], again: true, inner: [true, 'missing'], host: [true, 'missing'], upstream: [true, 'missing'], cut: [true, 'ambiguous'] });
    await p.context().close();
  });

  await t.test('a removed card never falls back to its neighbour with the same button', async () => {
    const p = await visit();
    assert.deepEqual(await p.evaluate(() => {
      const sel = S.selectorOf(targets.anchored), card = targets.anchored.parentElement;
      targets.anchored.className = 'different';
      const before = find(sel, { texts: ['Buy'] }).n === targets.anchored;
      card.remove();
      const after = find(sel, { texts: ['Buy'] });
      return [before, after.n, after.review];
    }), [true, null, 'missing']);
    await p.context().close();
  });

  await t.test('in a component whose markup changed, only its own words count, and only once', async () => {
    const p = await visit();
    const got = await p.evaluate(() => {
      const root = custom.shadowRoot, out = {};
      root.querySelector('button').replaceWith(Object.assign(document.createElement('a'), { textContent: 'Learn more' })); out.once = find('#custom >>> button').n === root.querySelector('a');
      root.append(Object.assign(document.createElement('a'), { textContent: 'Learn more' })); const r = find('#custom >>> button'); out.twice = [r.n, r.review];
      for (const a of root.querySelectorAll('a')) a.remove(); out.none = find('#custom >>> button').n;
      out.scope = T.scopeOnly({ elementPath: '#preview >>> iframe >>> p > a' });
      return out;
    });
    assert.deepEqual(got, { once: true, twice: [null, 'ambiguous'], none: null, scope: ['#preview >>> iframe >>> :not(*)'] });
    await p.context().close();
  });

  await t.test('frames: measured in the page, gone when removed, a person\'s call when unreadable', async () => {
    const p = await visit();
    const nested = p.frameLocator('#preview').frameLocator('[name=nested]').locator('#outside');
    const box = await nested.boundingBox();
    const at = await p.evaluate(() => { const r = S.pageRect(targets.nested); return [r.left, r.top, r.width, r.height]; });
    [box.x, box.y, box.width, box.height].forEach((v, i) => assert.ok(Math.abs(v - at[i]) < 1, JSON.stringify([box, at])));
    assert.deepEqual(await p.evaluate(() => { const r = find('#foreign'); return [r.n === foreign, r.review]; }), [true, 'frame'], 'the frame itself, by eye');
    assert.deepEqual(await p.evaluate(() => { const r = find('#foreign >>> button'); return [r.n, r.review]; }), [null, 'frame']);
    assert.deepEqual(await p.evaluate(() => {
      const path = S.selectorOf(targets.deep), n = targets.deep; preview.remove(); const r = find(path);
      return [n.isConnected, S.onPage(n), S.pageRect(n).width, r.n, r.review];
    }), [true, false, 0, null, 'missing']);
    await p.context().close();
  });

  await t.test('look-alikes are counted inside their own component', async () => {
    const p = await visit();
    const got = await p.evaluate(() => {
      custom.shadowRoot.innerHTML = '<div><h4>One</h4><button>Go</button></div><div><h4>Two</h4><button>Go</button></div>';
      const el = custom.shadowRoot.querySelectorAll('button')[1];
      return [S.selectorOf(el), S.nthOf(el), S.nthOf(targets.frame)];
    });
    assert.deepEqual(got, ['#custom >>> div > button', { nth: { index: 2, of: 2, near: 'Two' } }, {}]);
    await p.context().close();
  });

  const near = (a, b, slack) => ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= slack);
  let paths;
  await t.test('Tweak: click in a component and in a nested frame, and the note says where', async () => {
    const p = await visit();
    await p.evaluate(() => window.__SAT_TWEAK__.toggle(true));
    const click = async (loc, size) => {
      await loc.click({ force: true }); await p.waitForTimeout(120);
      const ring = await p.locator('.hl.sel').boundingBox(), box = await loc.boundingBox();
      assert.ok(near(ring, { x: box.x - 2, y: box.y - 2, width: box.width + 4, height: box.height + 4 }, 3), JSON.stringify([ring, box]));
      const field = p.locator('.prop[data-prop="font-size"] .field'); await field.click();
      await p.locator('.pick input').fill(size); await p.keyboard.press('Enter');
      await p.waitForFunction((n) => window.__SAT_TWEAK__.count === n, size === '30' ? 1 : 2);
      await p.evaluate(() => window.__SAT_TWEAK__.close()); // the panel may sit over the next one
    };
    const card = p.locator('x-card').nth(1).locator('button'), deep = p.frameLocator('#preview').frameLocator('[name=nested]').locator('#outside');
    await click(card, '30'); await click(deep, '31');
    assert.equal(await deep.evaluate((n) => getComputedStyle(n).fontSize), '31px');
    assert.equal(await p.locator('#outside').first().evaluate((n) => getComputedStyle(n).fontSize), '15px');
    const drafts = await p.evaluate(() => window.__SAT_TWEAK__.drafts());
    assert.equal(drafts[0].from, '19px'); assert.equal(drafts[0].ruleSource.selector, 'button', 'the component\'s own rule');
    assert.equal(drafts[1].ruleSource, null, 'the page\'s button rule does not reach into a frame');
    assert.equal((await p.evaluate(() => window.__SAT_TWEAK__.save())).count, 2);
    paths = project.items().filter((a) => a.kind === 'tweak').map((a) => a.elementPath).sort();
    assert.deepEqual(paths, ['#cards > x-card:nth-of-type(2):nth-last-of-type(2) >>> button', '#preview >>> iframe[name=nested] >>> #outside']);
    // Off again: the frame is the page's own.
    await p.evaluate(() => window.__SAT_TWEAK__.toggle(false));
    await deep.click(); assert.equal(await p.locator('.hl.sel').isVisible(), false);
    await p.context().close();
  });

  await t.test('Talk: a pointed element in a component or frame keeps its scope and its outline', async () => {
    const p = await visit();
    await p.evaluate(() => window.__SAT_VOICE__.open());
    await p.getByRole('button', { name: 'Start recording', exact: true }).click();
    await p.waitForFunction(() => window.__SAT_VOICE__.state === 'recording');
    const anchor = () => p.evaluate(() => { const s = window.__SAT_VOICE__.draft; return s?.anchors?.find((a) => a.id === s.activeAnchorId); });
    for (const [loc, selector] of [
      [p.locator('#custom').locator('x-inner button'), '#custom >>> x-inner >>> button.hover\\:underline'],
      [p.frameLocator('#preview').frameLocator('[name=nested]').locator('#outside'), '#preview >>> iframe[name=nested] >>> #outside'],
      [p.locator('article button').nth(1), 'main > article > button.lg\\:px-4'],
    ]) {
      await loc.click({ force: true });
      const a = await anchor(), box = await loc.boundingBox();
      assert.equal(a?.selector, selector);
      assert.ok(near(a.rect, box, 2), JSON.stringify([a.rect, box]));
      assert.equal(await p.evaluate((s) => { const n = find(s, null).n; return n?.textContent; }, a.selector), await loc.textContent());
    }
    await p.context().close();
  });

  await t.test('Check: the ring is on the element in its frame; with the host gone it says to look', async () => {
    const p = await visit();
    const session = await (await fetch(`${origin}/__review/__ag/sessions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: `${origin}/` }) })).json();
    const add = async (elementPath) => (await fetch(`${origin}/__review/__ag/sessions/${session.id}/annotations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: crypto.randomUUID(), reviewer: 'Ana', comment: 'Make this larger.', element: 'button "Learn more"', elementPath, url: `${origin}/` }) })).json();
    const note = await add('#preview >>> iframe[name=nested] >>> #outside');
    await p.evaluate(async () => { await window.__SAT_REVIEW__.refresh(); window.__SAT_REVIEW__.open('inbox'); });
    await p.getByRole('button', { name: /^Send( \d+| to agent)$/ }).click();
    for (let i = 0; i < 40 && !project.round()?.ts; i++) await p.waitForTimeout(50);
    await p.evaluate(() => window.__SAT_REVIEW__.open(null));
    await p.waitForTimeout(1100); // resolved later than the Send, in whole seconds
    await project.act('resolve', note.id, 'Made it larger.');
    await p.evaluate(async (id) => { await window.__SAT_CHECK__.refresh(); window.__SAT_CHECK__.start(id); }, note.id);
    const card = p.locator('[data-check-ui] .card'); await card.waitFor({ state: 'visible' });
    await p.waitForTimeout(700);
    const ring = p.locator('[data-check-ring]'), box = await p.frameLocator('#preview').frameLocator('[name=nested]').locator('#outside').boundingBox();
    const r = await ring.boundingBox();
    assert.ok(near(r, { x: box.x - 4, y: box.y - 4, width: box.width + 8, height: box.height + 8 }, 3), JSON.stringify([r, box]));
    assert.equal(await p.locator('[data-check-manual]').count(), 0);
    await p.evaluate(() => preview.remove());
    await p.waitForTimeout(600);
    assert.equal(await ring.isVisible(), false, 'no ring left behind, and none on the look-alike');
    await p.evaluate(async (id) => { window.__SAT_CHECK__.stop(); window.__SAT_CHECK__.start(id); }, note.id);
    assert.match(await p.locator('[data-check-manual]').innerText(), /isn’t on the page right now.*by eye/);
    assert.equal(await ring.isVisible(), false);
    await p.context().close();
  });

  assert.deepEqual(errors, []);
});
