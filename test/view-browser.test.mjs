// One address, several screens. Each case leaves a note through the real toolbar
// on a screen a fresh load doesn't open, then edits the page: the wrong screen
// must never pass, and the right one must where the view can be reopened.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';

const tall = 'height:3000px', off = 'aria-checked="false"';
const title = (size, words = 'Acquisition', more = '') => `<h1 id="cue" style="font-size:${size}px;${more}">${words}</h1>`;
const goal = 'Set the heading font size to 42px';

test('a note is only checked on the view it was left on', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 150000, concurrency: 3,
}, async t => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { STORE, cleanup, uniqueName } = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { openProject } = await import('../server/agent.js');
  const { snapshot } = await import('../server/live-check.js');
  const { planIntent } = await import('../server/intent.js');
  const { judge } = await import('../server/verdict.js');
  const name = uniqueName('view'), pages = new Map(), viewport = { width: 1100, height: 740 };
  let app;
  const server = createServer((req, res) => {
    if (/^\/(?:__|loader\.js|show-and-tell\.js)/.test(req.url)) return app.handler(req, res);
    const page = pages.get(new URL(req.url, 'http://x').pathname);
    res.writeHead(page ? 200 : 404, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end(page ? `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{margin:40px;font:18px system-ui}button{padding:14px}main{margin-top:80px}</style>
      <script src="/loader.js"></script><main>${page()}</main>` : '');
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  app = createReviewApp({ name, base: origin, origins: [origin], src: STORE, config: { agentWork: { connection: 'fixture', agent: 'fixture', since: Date.now() } } });
  const project = openProject(name, { src: STORE }), browser = await chromium.launch();
  t.after(async () => { await browser.close(); server.closeAllConnections(); server.close(); cleanup(); });

  let n = 0;
  /** Open a page, get to a screen, leave a note on `at`. `html(edit)` is the page as an agent could have changed it. */
  async function leave(html, { go = async () => {}, at = '#cue', say = goal, hash = '' } = {}) {
    const state = { edit: '' }, path = '/p' + ++n;
    pages.set(path, () => html(state.edit));
    const context = await browser.newContext({ viewport }), p = await context.newPage();
    p.setDefaultTimeout(15000);
    await p.goto(origin + path + hash);
    await p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_EDIT__);
    await go(p);
    await p.keyboard.press('Control+Shift+f');
    await p.locator('[data-review=inbox]').waitFor();
    await p.waitForTimeout(350);
    const r = await p.locator(at).boundingBox();
    await p.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await p.waitForTimeout(100);
    await p.mouse.click(r.x + r.width / 2, r.y + r.height / 2);
    const field = p.locator('[data-annotation-popup] textarea');
    await field.fill(say); await field.press('Enter');
    let note;
    for (let i = 0; i < 100 && !note; i++) { note = project.items().find(x => (x.url || x.page).includes(path + hash) && x.comment === say); await p.waitForTimeout(60); }
    assert.ok(note, 'the note was saved');
    await context.close();
    return { note, state };
  }
  const look = async ({ note, state }, edit, before) => {
    const signal = new AbortController().signal, plan = await planIntent(note, async () => ({ checks: [], human: true }), signal);
    state.edit = edit;
    const shot = await snapshot({ note, src: STORE, origin, signal, plan, before });
    assert.equal(shot.problem, undefined);
    return { shot, plan };
  };
  /** The verdict per edit, all from one capture of the untouched page. */
  async function verdicts(left, ...edits) {
    const { shot: before, plan } = await look(left, '');
    const out = [];
    for (const edit of edits) out.push(judge(plan, left.note, before, (await look(left, edit, before)).shot));
    return out;
  }
  const px = (edit, name) => (edit === name ? 42 : 28);

  await Promise.all([
    t.test('a slide nothing can reopen', async () => {
      const left = await leave(edit => `<button onclick="cue.textContent='Retention';cue.style.fontSize='${px(edit, 'right')}px'">Next slide</button>` + title(px(edit, 'wrong')), { go: p => p.getByText('Next slide').click() });
      for (const proof of await verdicts(left, 'wrong', 'right')) {
        assert.equal(proof.status, 'unavailable', proof.summary);
        assert.match(proof.summary, /Couldn’t reopen “Retention”: the text there is different/);
      }
      assert.doesNotMatch(JSON.stringify(left.note.reviewContext.view), /Retention|title/);
    }),

    t.test('a slide the page can name, and one whose restore needs the network', async () => {
      const deck = edit => `<button onclick="show(3)">Next slide</button>` + title(28) + `<script>
        let at = 1; const size = { 1: ${px(edit, 'wrong')}, 3: ${px(edit, 'right')} };
        function show(s) { at = s; cue.textContent = s === 3 ? 'Retention' : 'Acquisition'; cue.style.fontSize = size[s] + 'px'; } show(1);
        window.__SHOW_AND_TELL__ = { ...window.__SHOW_AND_TELL__, view: { state: () => ({ slide: at }),
          restore: async s => { ${edit === 'fetches' ? "await fetch('/save', { method: 'POST' }).catch(() => {});" : ''} ${edit === 'stuck' ? '' : 'show(s.slide);'} } } };</script>`;
      const left = await leave(deck, { go: p => p.getByText('Next slide').click() });
      assert.deepEqual(left.note.reviewContext.view.step, { slide: 3 });
      const [wrong, right, fetches, stuck] = await verdicts(left, 'wrong', 'right', 'fetches', 'stuck');
      assert.equal(wrong.status, 'failed', wrong.summary);
      assert.equal(right.status, 'passed', right.summary);
      assert.match(fetches.summary, /request that is blocked/);
      assert.equal(stuck.status, 'unavailable');
      assert.match(stuck.summary, /After · .*(first view|different step)/);
    }),

    t.test('the same words under another heading, or in a panel that is closed', async () => {
      const go = p => p.getByText('Next slide').click();
      const heading = await leave(edit => `<button onclick="sec.textContent='Retention'">Next slide</button><h2 id="sec">Acquisition</h2>` + title(px(edit, 'wrong'), 'Overview'), { go });
      assert.match((await verdicts(heading, 'wrong'))[0].summary, /under a different heading/);
      const panel = await leave(edit => `<button onclick="box.setAttribute('role','dialog')">Next slide</button><div id="box">` + title(px(edit, 'wrong'), 'Overview') + '</div>', { go });
      const [proof] = await verdicts(panel, 'wrong');
      assert.equal(proof.status, 'unavailable');
      assert.match(proof.summary, /different panel is open/);
    }),

    t.test('a switch, replayed on and off', async () => {
      const page = start => edit => `<button role="switch" aria-checked="${start}" onclick="this.setAttribute('aria-checked', !(this.getAttribute('aria-checked') === 'true')); draw()">Annual</button>` + title(28) + `<script>
        function draw() { const other = document.querySelector('[role=switch]').getAttribute('aria-checked') !== '${start}'; cue.textContent = other ? 'Marked price' : 'First price'; cue.style.fontSize = (other ? ${px(edit, 'right')} : ${px(edit, 'wrong')}) + 'px'; } draw();</script>`;
      for (const start of ['false', 'true']) {
        const left = await leave(page(start), { go: p => p.locator('[role=switch]').click() });
        assert.deepEqual(left.note.reviewContext.replay.steps.map(s => [s.kind, s.on]), [['switch', start === 'false']]);
        assert.doesNotMatch(JSON.stringify(left.note.reviewContext.replay), /annual/i);
        const [wrong, right] = await verdicts(left, 'wrong', 'right');
        assert.equal(wrong.status, 'failed', wrong.summary);
        assert.equal(right.status, 'passed', right.summary);
      }
    }),

    t.test('a switch replay won’t press still says which view it was', async () => {
      const left = await leave(edit => `<button role="switch" ${off} onclick="this.setAttribute('aria-checked','true')">Enable annual</button>` + title(px(edit, 'wrong'), 'Price'), { go: p => p.locator('[role=switch]').click() });
      assert.equal(left.note.reviewContext.replay, undefined);
      assert.match((await verdicts(left, 'wrong'))[0].summary, /different tabs or switches/);
    }),

    t.test('a section that swaps as the page, or a pane in it, scrolls', async () => {
      const swap = (edit, from) => `<script>${from}.addEventListener('scroll', () => { const y = ${from === 'window' ? 'scrollY' : from + '.scrollTop'}; if (${edit === 'stuck'}) return;
        cue.textContent = y > 500 ? 'Closing' : 'Opening'; cue.style.fontSize = (y > 500 ? ${px(edit, 'right')} : ${px(edit, 'wrong')}) + 'px'; });</script>`;
      const page = await leave(edit => `<div style="${tall}">` + title(px(edit, 'wrong'), 'Opening', 'position:sticky;top:80px') + '</div>' + swap(edit, 'window'), { go: async p => { await p.evaluate(() => scrollTo(0, 950)); await p.getByText('Closing').waitFor(); } });
      const pane = await leave(edit => `<div ${edit === 'gone' ? '' : 'id="pane"'} style="height:400px;overflow:auto"><div style="${tall}">` + title(px(edit, 'wrong'), 'Opening', 'position:sticky;top:20px') + '</div></div>' + (edit === 'gone' ? '' : swap(edit, 'pane')),
        { go: async p => { await p.evaluate(() => { pane.scrollTop = 900; }); await p.getByText('Closing').waitFor(); } });
      for (const left of [page, pane]) {
        const [wrong, right] = await verdicts(left, 'wrong', 'right');
        assert.equal(wrong.status, 'failed', wrong.summary);
        assert.equal(right.status, 'passed', right.summary);
      }
      assert.match((await verdicts(page, 'stuck'))[0].summary, /After · .*first view/);
      assert.equal((await verdicts(pane, 'gone'))[0].status, 'unavailable');
    }),

    t.test('a hash route, and a note that lost its fragment', async () => {
      const left = await leave(edit => title(28) + `<script>const plans = location.hash === '#/plans'; cue.textContent = plans ? 'Plans' : 'Home'; cue.style.fontSize = (plans ? ${px(edit, 'right')} : ${px(edit, 'wrong')}) + 'px';</script>`, { hash: '#/plans' });
      const [wrong, right] = await verdicts(left, 'wrong', 'right');
      assert.equal(wrong.status, 'failed', wrong.summary);
      assert.equal(right.status, 'passed', right.summary);
      const url = left.note.url.split('#')[0];
      assert.match((await verdicts({ ...left, note: { ...left.note, url, page: url } }, 'wrong'))[0].summary, /different address/);
    }),

    t.test('a panel that arrives late, and one that never does', async () => {
      const page = edit => `<button role="tab" aria-selected="false" onclick="this.setAttribute('aria-selected','true'); ${edit === 'never' ? '' : `setTimeout(() => { cue.outerHTML = document.querySelector('template').innerHTML; }, 700)`}">Annual</button>` + title(px(edit, 'wrong'), 'Monthly') + '<template>' + title(px(edit, 'right'), 'Yearly') + '</template>';
      const left = await leave(page, { go: async p => { await p.getByText('Annual').click(); await p.getByText('Yearly').waitFor(); } });
      const [wrong, right, never] = await verdicts(left, 'wrong', 'right', 'never');
      assert.equal(wrong.status, 'failed', wrong.summary);
      assert.equal(right.status, 'passed', right.summary);
      assert.match(never.summary, /After · .*first view/);
    }),

    t.test('put CSS and Web Animations back where they were and decline a different animation', async () => {
      const left = await leave(edit => `<style>@keyframes sway { to { transform: translateX(40px) } }
        #cue { animation: sway ${edit === 'different' ? 5 : 4}s linear infinite }</style>` +
        title(edit ? 42 : 28) + `<script>cue.animate([{opacity:1},{opacity:.9}], {duration:3000,iterations:Infinity})</script>`);
      const times = left.note.reviewContext.view.motion;
      assert.equal(times.length, 2);
      assert.ok(times.every(t => t.at > 0 && /^[a-f0-9]{8}$/.test(t.id)));
      const [right, wrong] = await verdicts(left, 'right', 'different');
      assert.equal(right.status, 'passed', right.summary);
      assert.notEqual(wrong.status, 'passed');
      assert.match(wrong.summary, /animation/);
    }),

    t.test('a page that keeps turning', async () => {
      const left = await leave(edit => title(px(edit, 'wrong')) + `<script>let i = 0; setInterval(() => { cue.textContent = i++ % 2 ? 'Acquisition' : 'Retention'; }, 90);</script>`);
      assert.notEqual((await verdicts(left, 'wrong'))[0].status, 'passed');
    }),

    t.test('an ordinary scrolled page still passes when the edit pushes the target out of sight', async () => {
      const left = await leave(edit => `<div style="height:${edit ? 2600 : 1500}px"></div>` + title(px(edit, 'right'), 'Pricing') + `<div style="${tall}"></div>`, { go: p => p.evaluate(() => scrollTo(0, 1300)) });
      const [right] = await verdicts(left, 'right');
      assert.equal(right.status, 'passed', right.summary);
    }),

    t.test('a retry finds the words its last attempt wrote, and nothing else', async () => {
      const left = await leave(edit => title(edit === 'both' ? 42 : 28, edit ? 'Renamed' : 'Acquisition'));
      const [first] = await verdicts(left, 'renamed');
      assert.equal(first.status, 'failed', first.summary);
      const again = async proof => { const note = { ...left.note, proof }, { shot, plan } = await look({ ...left, note }, 'renamed'); return judge(plan, note, shot, (await look({ ...left, note }, 'both', shot)).shot); };
      assert.equal((await again(first)).status, 'passed');
      assert.match((await again(undefined)).summary, /text there is different/);
    }),

    t.test('notes from before views were recorded', async () => {
      const left = await leave(edit => title(px(edit, 'right'), 'Pricing') + '<img id="pic" alt="" width="80" height="80" src="data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=">');
      const old = more => { const { reviewContext, ...note } = left.note; return { ...left, note: { ...note, ...more } }; };
      assert.equal((await verdicts(old(), 'right'))[0].status, 'passed');
      assert.match((await verdicts(old({ element: 'h1 "Retention"' }), 'right'))[0].summary, /Couldn’t reopen “Retention”/);
      const unsure = (await verdicts(old({ element: 'container', boundingBox: { x: 40, y: 900, width: 300, height: 90 } }), 'right'))[0];
      assert.equal(unsure.status, 'unavailable');
      assert.match(unsure.summary, /Check it is the one you marked/);
      assert.match((await verdicts({ ...left, note: { ...left.note, reviewContext: { ...left.note.reviewContext, view: { target: 'Pricing' } } } }, 'right'))[0].summary, /could not be read/);
    }),
  ]);
});
