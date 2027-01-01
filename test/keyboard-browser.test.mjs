// Opt in after building: SHOW_AND_TELL_BROWSER_TESTS=1 node --test test/keyboard-browser.test.mjs
// One key, one action. A deck that listens every way a page can (window and
// document, capture and bubble, a handler property, an object, press and
// release) must not hear a review command or a key typed in a note, and must
// hear everything else. In real Chromium, with real key presses.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { once } from 'node:events';

const skip = !process.env.SHOW_AND_TELL_BROWSER_TESTS, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const SHELL = '[data-sat-toolbar] .sat-shell', FIELD = '[data-annotation-popup] textarea';
let browser, server, origin, seed, pages, app, apps = {};

const BODY = `<main style="margin:60px"><h1>Slide 1</h1><p id="lede">What brings people back?</p>
  <button id="cta">Start free</button><input id="search" aria-label="Search"><select id="pick" aria-label="Pick"><option>One</option><option>Two</option></select>
  <div id="plain" contenteditable="plaintext-only">Plain</div><div id="rich" contenteditable>Rich</div><div id="box" role="textbox" tabindex="0">Box</div>
  <x-field id="shadow"></x-field><input id="vol" type="range" min="0" max="10" value="5" aria-label="Volume">
  <div id="mine" data-show-and-tell-keys tabindex="0">Player</div><div id="some" data-show-and-tell-keys="Space,i" tabindex="0">Player, some keys</div></main>`;
// Everything the page hears, by listener. \`slide\` moves on T, the arrows, Space, Enter and \`.
const HOST = `
  customElements.define('x-field', class extends HTMLElement { constructor() { super(); this.attachShadow({ mode: 'open' }).innerHTML = '<input id="in">'; } });
  window.heard = []; window.slide = 1; window.guarded = 0;
  const say = (who) => function (e) { heard.push(who + ' ' + e.type + ' ' + e.code); };
  for (const type of ['keydown', 'keypress', 'keyup']) {
    window.addEventListener(type, say('window-capture'), true); window.addEventListener(type, say('window'));
    document.addEventListener(type, say('document-capture'), { capture: true }); document.addEventListener(type, { handleEvent: say('object') });
    document.querySelector('main').addEventListener(type, say('main'));
    for (const root of [document.documentElement, document.body]) {
      root.addEventListener(type, say(root.localName + '-capture'), true);
      root.addEventListener(type, say(root.localName + '-bubble'));
    }
    window['on' + type] = say('window-property'); document.body['on' + type] = say('body-property');
  }
  window.addEventListener('keydown', (e) => { if (['KeyT', 'KeyF', 'ArrowRight', 'Space', 'Enter', 'Backquote'].includes(e.code)) slide++; }, true);`;
const page = (head, body = BODY) => `<!doctype html><html><head><meta charset="utf-8">${head}</head><body>${body}`;
const LOADER = (at) => `<script src="${at}/loader.js"></script>`;

before(async () => {
  if (skip) return;
  const require = createRequire(import.meta.url);
  const { chromium } = require(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  seed = await import('./_seed.mjs');
  const { createReviewApp } = await import('../server/app.js');
  const { loaderGate } = await import('../server/loader-tag.js');
  server = createServer((req, res) => {
    const path = new URL(req.url, 'http://x').pathname, at = Object.keys(apps).find((p) => path.startsWith(p + '/'));
    if (at) return apps[at].handler(req, res, path.slice(at.length));
    if (/^\/(loader|show-and-tell)\.js$|^\/__(ag|kv)/.test(path)) return app.handler(req, res, path);
    if (!pages[path]) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(pages[path]);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = server.address().port; origin = `http://127.0.0.1:${port}`;
  const make = (base, config) => createReviewApp({ name: seed.uniqueName('keyboard'), base: origin + base, origins: [origin], config });
  app = make('', {}); apps = { '/__quick': make('/__quick', {}), '/__review': make('/__review', {}), '/__off': make('/__off', { keys: { launcher: false } }) };
  pages = {
    '/quick': page(LOADER('/__quick'), BODY+'<script>'+HOST+'</script>'),
    '/': page(LOADER('/__review'), `${BODY}<script>${HOST}</script>`),
    // The page's scripts first, the toolbar after: nothing can go back in time.
    '/late': page('', `${BODY}<script>${HOST}
      window.told = []; window.__SHOW_AND_TELL__ = { keyboard: { pause: () => told.push('pause'), resume: () => told.push('resume') } };
      document.addEventListener('show-and-tell:keys', (e) => told.push(e.detail.owner));
      window.addEventListener('keydown', (e) => { if (!window.__SHOW_AND_TELL__?.keys?.owns(e)) guarded++; }, true);
      window.addEventListener('keydown', (e) => { if (e.code === 'KeyV') e.preventDefault(); }, true);</script>${LOADER('/__review')}`),
    // As the page of a project has it: the guard inline, the loader fetched when it can be.
    '/gate': page(`<script>${loaderGate({ port })}</script>`, `${BODY}<script>${HOST}</script>`),
    '/off': page(LOADER('/__off'), `${BODY}<script>${HOST}</script>`),
  };
  browser = await chromium.launch();
});
after(async () => { if (skip) return; await browser?.close(); server?.closeAllConnections(); server?.close(); seed?.cleanup(); });

async function visit(path = '/', { store = {} } = {}) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 800 } });
  await context.addInitScript((s) => { for (const [k, v] of Object.entries(s)) if (localStorage.getItem(k) === null) localStorage.setItem(k, v); }, store);
  const p = await context.newPage(); p.setDefaultTimeout(8000);
  p.errors = []; p.on('pageerror', (e) => p.errors.push(e.message)); p.tabs = []; p.on('popup', (t) => p.tabs.push(t.url()));
  await p.goto(origin + path);
  await p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_VOICE__ && window.__SAT_HEALTH__?.ok);
  return p;
}
const isOpen = (p) => p.evaluate((s) => /expanded/.test(document.querySelector(s).className), SHELL);
const until = (p, open) => p.waitForFunction(([s, want]) => /expanded/.test(document.querySelector(s).className) === want, [SHELL, open]);
/** What the page heard while `act` ran, and how far its deck moved. */
async function heard(p, act) {
  await p.evaluate(() => { heard.length = 0; slide = 1; });
  await act(); await wait(120);
  return p.evaluate(() => ({ heard: [...heard], slide }));
}
const SILENT = { heard: [], slide: 1 };
const press = (p, key) => heard(p, () => p.keyboard.press(key));
const review = async (p) => { if (!await isOpen(p)) { await p.keyboard.press('Backquote'); await until(p, true); await wait(350); } };
const note = async (p, at = '#lede') => { await p.locator(at).click(); await p.locator(FIELD).waitFor(); await p.waitForFunction((f) => document.activeElement === document.querySelector(f), FIELD); await wait(200); };
const mode = (p) => p.evaluate(() => document.querySelector('[data-mode][aria-pressed=true]')?.dataset.mode);
const title = (p) => p.evaluate(() => [...document.querySelectorAll('.sk-edit-ui')].map((h) => h.shadowRoot.querySelector('section[aria-label="Review tools"]')).find(Boolean)).then(() => p.locator('section[aria-label="Review tools"]').evaluate((n) => (n.hidden ? '' : n.querySelector('#title').textContent)));
const done = async (p) => { assert.deepEqual(p.errors, []); await p.context().close(); };

test('the closed toolbar leaves non-tool keys with the project', { skip, timeout: 60000 }, async () => {
  const p = await visit();
  for (const key of ['t', 'v', 'i', 'n', 'd', 'x', 's', 'Shift+T', 'Shift+C', 'Shift+E', 'ArrowRight', 'Escape', 'Enter']) {
    const h = await press(p, key), code = { ArrowRight: 'ArrowRight', Escape: 'Escape', Enter: 'Enter' }[key] || 'Key' + key.at(-1).toUpperCase();
    for (const who of ['window-capture', 'window', 'document-capture', 'object', 'window-property', 'body-property'])
      for (const type of ['keydown', 'keyup']) assert.equal(h.heard.filter((x) => x === `${who} ${type} ${code}`).length, 1, `${key}: ${who} ${type}`);
    assert.equal(await isOpen(p), false, key);
  }
  assert.deepEqual(p.tabs, [], 'Shift T opens nothing');
  // Focus on the closed toolbar takes Enter and Space, and leaves the rest alone.
  await p.locator(SHELL).focus();
  assert.equal((await press(p, 'ArrowRight')).slide, 2);
  assert.deepEqual(await press(p, 'Enter'), SILENT); await until(p, true);
  await done(p);
});

test('hold Comment to write one note and give the page its controls back',{skip,timeout:15000},async()=>{
  const p=await visit('/quick');
  await p.keyboard.down('c');
  await p.locator('#sat-root[data-single]').waitFor({state:'attached'});
  await p.locator('#lede').click();
  await p.keyboard.up('c');
  await p.locator(FIELD).fill('One quick note');
  await p.keyboard.press('Enter');
  await until(p,false);
  assert.equal((await press(p,'ArrowRight')).slide,2);
  await p.keyboard.down('c');
  await p.locator('#sat-root[data-single]').waitFor({state:'attached'});
  await p.locator('h1').click();await p.keyboard.up('c');
  await p.locator(FIELD).fill('One quick note');
  await p.getByRole('button',{name:'Cancel',exact:true}).last().click();
  await until(p,false);
  await p.getByRole('button',{name:'Undo',exact:true}).last().click();
  assert.equal(await p.locator(FIELD).inputValue(),'One quick note');
  await p.keyboard.press('Enter');
  await p.locator(FIELD).waitFor({state:'detached'});
  if(await isOpen(p))await p.keyboard.press('Backquote');
  await until(p,false);
  assert.equal((await press(p,'ArrowRight')).slide,2);
  await done(p);
});

test('Comment works as soon as the toolbar appears, even while the session is loading', { skip, timeout: 30000 }, async () => {
  const p = await visit('/', { store: { 'sk-bar-opens': 'page' } });
  const session = Promise.withResolvers();
  try {
    await p.route('**/sessions', async route => { await session.promise; await route.continue(); });
    await p.reload({ waitUntil: 'domcontentloaded' });
    await p.locator(SHELL).waitFor();
    assert.equal(await p.evaluate(() => !!window.__SAT_REVIEW__), false);
    assert.deepEqual(await press(p, 'c'), SILENT);
    assert.equal(await isOpen(p), true);
    assert.equal(await p.evaluate(() => document.documentElement.hasAttribute('data-sat-picking')), true);
    await note(p);
    session.resolve();
    await p.waitForFunction(() => window.__SAT_REVIEW__);
    assert.equal(await isOpen(p), true);
    assert.equal(await mode(p), 'comment');
    assert.deepEqual(p.errors, []);
  } finally {
    session.resolve();
    await p.context().close();
  }
});

test('start directly in Comment or Edit, then toggle out without an active tool intercepting the page', { skip, timeout: 45000 }, async () => {
  const p = await visit();
  for (const [key, tool] of [['c', 'comment'], ['e', 'edit']]) {
    assert.deepEqual(await press(p, key), SILENT);
    await until(p, true); assert.equal(await mode(p), tool);
    assert.deepEqual(await press(p, 'Backquote'), SILENT);
    await until(p, false);
    assert.equal(await p.evaluate(() => window.__SAT_EDIT__.active), false);
    assert.equal((await press(p, 'ArrowRight')).slide, 2);
  }
  await review(p); await p.keyboard.press('Shift+Slash');
  await p.locator('[data-focus=keys-quick]').uncheck();
  await p.keyboard.press('Backquote'); await until(p, false);
  await p.reload(); await p.waitForFunction(() => window.__SAT_REVIEW__);
  for (const key of ['c', 'e']) {
    assert.ok((await press(p, key)).heard.includes('window keydown Key' + key.toUpperCase()));
    assert.equal(await isOpen(p), false);
  }
  await done(p);
});

test('one key opens Review and gives it back; the page hears neither the press nor the release', { skip, timeout: 60000 }, async () => {
  const p = await visit();
  for (const key of ['Backquote', 'Backquote']) { const was = await isOpen(p); assert.deepEqual(await press(p, key), SILENT); await until(p, !was); }
  for (const chord of ['Control+Shift+f', 'Meta+Shift+F']) for (let i = 0; i < 2; i++) {
    const was = await isOpen(p), h = await press(p, chord); await until(p, !was);
    assert.equal(h.slide, 1); assert.deepEqual(h.heard.filter((x) => /KeyF/.test(x)), [], chord);
    // The modifiers went down in the project's hands, and come up there.
    if (!was) for (const m of [chord.split('+')[0] + 'Left', 'ShiftLeft']) assert.equal(h.heard.filter((x) => x === 'window keyup ' + m).length, 1, m);
  }
  // Held down: once.
  await p.keyboard.down('Backquote'); for (let i = 0; i < 4; i++) await p.keyboard.down('Backquote');
  await p.keyboard.up('Backquote'); await wait(200); assert.equal(await isOpen(p), true);
  await p.keyboard.press('Backquote'); await until(p, false);
  // Focus was on a control of the page: it is again.
  await p.locator('#cta').focus(); await p.keyboard.press('Backquote'); await until(p, true); await p.keyboard.press('i'); await wait(150);
  assert.notEqual(await p.evaluate(() => document.activeElement.id), 'cta');
  await p.keyboard.press('Escape'); await wait(150); assert.equal(await isOpen(p), true); await p.keyboard.press('Escape'); await until(p, false); await wait(100);
  assert.equal(await p.evaluate(() => document.activeElement.id), 'cta', 'back on the button');
  // It was on the page: Space is the deck's, and does not press the toolbar.
  await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Backquote'); await until(p, true); await p.keyboard.press('Backquote'); await until(p, false); await wait(100);
  assert.equal((await press(p, 'Space')).slide, 2); assert.equal(await isOpen(p), false);
  await done(p);
});

test('C E T V I and ? each do one thing, and the deck stays put', { skip, timeout: 60000 }, async () => {
  const p = await visit(); await review(p);
  for (const [key, want] of [['t', 'tweak'], ['e', 'edit'], ['c', 'comment'], ['v', 'voice'], ['v', 'comment'], ['t', 'tweak'], ['c', 'comment']]) {
    assert.deepEqual(await press(p, key), SILENT, key); assert.equal(await mode(p), want, key);
  }
  assert.deepEqual(await press(p, 'i'), SILENT); assert.match(await title(p), /inbox/i);
  assert.deepEqual(await press(p, 'i'), SILENT); assert.equal(await title(p), '');
  assert.deepEqual((await press(p, 'Shift+Slash')).heard.filter((x) => /Slash/.test(x)), []); assert.equal(await title(p), 'Keyboard');
  assert.deepEqual((await press(p, 'Escape')), SILENT); assert.equal(await title(p), ''); assert.equal(await isOpen(p), true);
  // The page holds its place: its arrows, Space and the old letters do nothing. Nor do Shift and a letter.
  for (const key of ['ArrowRight', 'Space', 'x', 's', 'n', 'd', 'h', 'p', 'l']) { assert.deepEqual(await press(p, key), SILENT, key); assert.equal(await mode(p), 'comment', key); }
  await press(p, 'Shift+T'); assert.equal(await mode(p), 'comment'); assert.deepEqual(p.tabs, []);
  // A page shortcut with Cmd or Ctrl is not ours to take.
  for (const at of ['body', '[data-review=inbox]']) { await p.evaluate((s) => { document.activeElement.blur(); document.querySelector(s).focus(); }, at); assert.ok((await press(p, 'Control+k')).heard.includes('window keydown KeyK'), at); }
  // Held down, T is one press.
  await heard(p, async () => { for (let i = 0; i < 4; i++) await p.keyboard.down('t'); await p.keyboard.up('t'); }).then((h) => assert.deepEqual(h, SILENT));
  assert.equal(await mode(p), 'tweak');
  await done(p);
});

test('a note keeps what is typed in it', { skip, timeout: 60000 }, async () => {
  const p = await visit(); await review(p); await note(p);
  const field = p.locator(FIELD);
  assert.deepEqual(await heard(p, () => p.keyboard.type('Take it to `Tweak`? c e v i', { delay: 5 })), SILENT);
  assert.equal(await field.inputValue(), 'Take it to `Tweak`? c e v i');
  for (const key of ['Home', 'ArrowRight', 'ArrowRight', 'Delete', 'End', 'Backspace', 'ArrowLeft']) assert.deepEqual(await press(p, key), SILENT, key);
  assert.equal(await field.inputValue(), 'Tae it to `Tweak`? c e v '); assert.equal(await field.evaluate((f) => f.selectionStart), 24);
  assert.deepEqual((await press(p, 'ControlOrMeta+a')).heard.filter((x) => /KeyA/.test(x)), []);
  await p.keyboard.type('One'); assert.deepEqual(await press(p, 'Shift+Enter'), SILENT); await p.keyboard.type('two');
  assert.equal(await field.inputValue(), 'One\ntwo');
  await press(p, 'ControlOrMeta+z'); assert.notEqual(await field.inputValue(), 'One\ntwo', 'undo is the field’s'); await field.fill('One line');
  // Enter saves it, and focus moves before the key comes up.
  assert.deepEqual(await press(p, 'Enter'), SILENT); await field.waitFor({ state: 'detached' });
  await p.locator('[data-review=inbox][data-unsent="1"]').waitFor();
  // Text edited in place is a field too, inside the page's own elements.
  await wait(300); await p.keyboard.press('e'); await p.locator('#lede').click(); await p.keyboard.press('End');
  assert.deepEqual(await heard(p, () => p.keyboard.type(' t c')), SILENT); assert.deepEqual(await press(p, 'ArrowRight'), SILENT);
  assert.equal(await p.locator('#lede').innerText(), 'What brings people back? t c');
  await done(p);
});

test('the page’s editors and controls keep their keys, open or closed', { skip, timeout: 60000 }, async () => {
  const p = await visit();
  const text = () => p.evaluate(() => ({ search: search.value, plain: plain.innerText, rich: rich.innerText, shadow: shadow.shadowRoot.getElementById('in').value }));
  for (const open of [false, true]) {
    if (open) { await p.evaluate(() => document.activeElement.blur()); await review(p); }
    const was = await mode(p);
    for (const at of ['#search', '#plain', '#rich', '#shadow input', '#box']) {
      await p.locator(at).focus();
      const h = await heard(p, () => p.keyboard.type('t`ce'));
      for (const code of ['KeyT', 'Backquote', 'KeyC', 'KeyE']) for (const type of ['keydown', 'keyup']) assert.ok(h.heard.includes(`window-capture ${type} ${code}`), `${at} ${open} ${type} ${code}`);
      assert.equal(await isOpen(p), open, at); assert.equal(await mode(p), was, at);
    }
    for (const v of Object.values(await text())) assert.equal(v.split('t`ce').length - 1, open ? 2 : 1, v);
  }
  // A select's type-to-find, a slider's arrows.
  await p.locator('#pick').focus(); await p.keyboard.press('t'); assert.equal(await p.locator('#pick').inputValue(), 'Two'); assert.equal(await mode(p), 'comment');
  await p.locator('#vol').focus(); assert.equal((await press(p, 'ArrowRight')).slide, 1); assert.equal(await p.locator('#vol').inputValue(), '6', 'the slider moves, the deck doesn’t');
  // A part of the page that asked for its keys, all or some.
  await p.locator('#mine').focus(); assert.ok((await press(p, 't')).heard.includes('window keyup KeyT')); assert.equal(await mode(p), 'comment');
  await p.locator('#some').focus(); assert.ok((await press(p, 'i')).heard.includes('window keydown KeyI')); assert.equal(await title(p), '');
  assert.deepEqual(await press(p, 't'), SILENT); assert.equal(await mode(p), 'tweak');
  await done(p);
});

test('a key belongs to whoever heard it go down', { skip, timeout: 60000 }, async () => {
  const p = await visit();
  await p.keyboard.down('ArrowRight'); await p.keyboard.press('Backquote'); await until(p, true);
  assert.deepEqual(await heard(p, () => p.keyboard.down('ArrowRight')), SILENT, 'a repeat, with Review open');
  assert.ok((await heard(p, () => p.keyboard.up('ArrowRight'))).heard.includes('window keyup ArrowRight'), 'let go of in the project');
  await wait(300); await p.keyboard.down('t'); await p.keyboard.press('Backquote'); await until(p, false);
  assert.deepEqual(await heard(p, () => p.keyboard.up('t')), SILENT, 'the page never heard it pressed');
  assert.ok((await press(p, 't')).heard.includes('window keyup KeyT'), 'and hears the next one whole');
  // Another window took the release: the next press is nobody's leftover.
  await review(p); await p.keyboard.down('x'); await p.evaluate(() => window.dispatchEvent(new Event('blur'))); await p.keyboard.up('x');
  await p.keyboard.press('Backquote'); await until(p, false); assert.ok((await press(p, 'x')).heard.includes('window keyup KeyX'));
  await done(p);
});

test('composing a character and AltGr are typing, not commands', { skip, timeout: 60000 }, async () => {
  const p = await visit(); await review(p);
  const send = (at, init) => p.evaluate(([at, init]) => { const e = new KeyboardEvent('keydown', { bubbles: true, composed: true, cancelable: true, ...init }); if (init.old) Object.defineProperty(e, 'keyCode', { value: init.old }); (at ? document.querySelector(at) : document.body).dispatchEvent(e); return e.defaultPrevented; }, [at, init]);
  assert.equal(await send('', { key: 'e', code: 'KeyE', modifierAltGraph: true }), false); assert.equal(await mode(p), 'comment');
  assert.equal(await send('', { key: '€', code: 'KeyE', ctrlKey: true, altKey: true }), false); assert.equal(await mode(p), 'comment');
  assert.equal(await send('', { key: 'Process', code: 'KeyT', old: 229 }), false); assert.equal(await mode(p), 'comment');
  await note(p); await p.locator(FIELD).fill('かな');
  // Enter takes the candidate and Esc drops it: neither is about the note.
  for (const key of ['Enter', 'Escape', 'ArrowRight']) { const h = await heard(p, () => send(FIELD, { key, code: key, isComposing: true })); assert.deepEqual(h, SILENT, key); }
  await wait(250); assert.equal(await p.locator(FIELD).inputValue(), 'かな');
  // For real, through the browser's own input method.
  const cdp = await p.context().newCDPSession(p);
  assert.deepEqual(await heard(p, async () => { await cdp.send('Input.imeSetComposition', { text: 'に', selectionStart: 1, selectionEnd: 1 }); await cdp.send('Input.insertText', { text: '日' }); }), SILENT);
  assert.equal(await p.locator(FIELD).inputValue(), 'かな日');
  await done(p);
});

test('Esc goes back one step, and a note put by comes back', { skip, timeout: 60000 }, async () => {
  const p = await visit(); await p.locator('#cta').focus(); await review(p); await note(p);
  const field = p.locator(FIELD);
  await field.fill('Half a thought');
  await p.keyboard.down('Escape'); for (let i = 0; i < 5; i++) await p.keyboard.down('Escape'); await p.keyboard.up('Escape'); // held: one step
  await field.waitFor({ state: 'detached' }); await wait(200); assert.equal(await isOpen(p), true);
  await p.getByText('Draft kept. Press C to go on.', { exact: true }).waitFor();
  // Another element starts empty. The key goes back to the words.
  await note(p, 'h1'); assert.equal(await field.inputValue(), ''); assert.deepEqual(await press(p, 'Escape'), SILENT); await field.waitFor({ state: 'detached' }); await wait(200);
  await p.keyboard.press('c'); await field.waitFor(); await wait(250); assert.equal(await field.inputValue(), 'Half a thought');
  // With focus on the page instead of the field: the same.
  await field.evaluate((f) => f.blur()); assert.deepEqual(await press(p, 'Escape'), SILENT); await field.waitFor({ state: 'detached' }); await wait(200); assert.equal(await isOpen(p), true);
  await note(p); assert.equal(await field.inputValue(), 'Half a thought', 'and so does a click on the same element');
  // Cancel is no.
  await p.locator('[data-annotation-popup] .sat-cancel').click(); await field.waitFor({ state: 'detached' }); await wait(200);
  await p.keyboard.press('c'); await wait(250); assert.equal(await field.count(), 0);
  // Leaving with words in a note waits, whichever way.
  await note(p); await field.fill('Wait for me'); await p.keyboard.press('Control+Shift+f'); await wait(250); assert.equal(await isOpen(p), true); assert.equal(await field.inputValue(), 'Wait for me');
  await field.press('Enter'); await field.waitFor({ state: 'detached' }); await wait(300);
  // The list, then the bar, then the page and what had focus.
  await p.keyboard.press('i'); await wait(200); for (const open of [true, false]) { assert.deepEqual(await press(p, 'Escape'), SILENT); assert.equal(await isOpen(p), open); }
  assert.equal(await p.evaluate(() => document.activeElement.id), 'cta');
  assert.ok((await press(p, 'Escape')).heard.includes('window keydown Escape'), 'the next one is the page’s');
  await done(p);
});

test('Send is Cmd or Ctrl Enter in the inbox and nowhere else', { skip, timeout: 60000 }, async () => {
  const p = await visit(); await review(p); await note(p); await p.locator(FIELD).fill('First'); await p.keyboard.press('Enter');
  const inbox = p.locator('[data-review=inbox]'); await p.locator('[data-review=inbox][data-unsent]').waitFor(); await wait(300);
  await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('Control+Enter'); await wait(300); assert.equal(await inbox.getAttribute('data-state'), 'ready');
  await note(p, 'h1'); await p.locator(FIELD).fill('Second'); await p.keyboard.press('Control+Enter'); await wait(500); assert.equal(await inbox.getAttribute('data-state'), 'ready', 'in a note it saves the note at most');
  if (await p.locator(FIELD).count()) await p.keyboard.press('Escape'); await wait(300);
  await p.keyboard.press('i'); await wait(300); assert.deepEqual((await press(p, 'Control+Enter')).heard.filter((x) => /Enter/.test(x)), []);
  await p.locator('[data-review=inbox][data-state=sent]').waitFor();
  await done(p);
});

test('a remounted toggle has its name and launcher before the next paint', { skip, timeout: 30000 }, async () => {
  const p = await visit();
  const labels = await p.locator(SHELL).evaluate(async (old) => {
    const next = old.cloneNode(true);
    next.removeAttribute('aria-label'); next.removeAttribute('aria-keyshortcuts');
    old.replaceWith(next);
    await Promise.resolve(); // allow the mount observer to run without a timer or frame
    return [next.getAttribute('aria-label'), next.getAttribute('aria-keyshortcuts')];
  });
  assert.deepEqual(labels, ['Open review toolbar', '` Meta+Shift+F Control+Shift+F']);
  await done(p);
});

test('the keys can be changed, turned off and put back; every label follows', { skip, timeout: 90000 }, async () => {
  const p = await visit();
  const labels = () => p.evaluate((s) => ({ open: document.querySelector(s).getAttribute('aria-keyshortcuts'), tools: Object.fromEntries([...document.querySelectorAll('[data-mode],[data-review=inbox]')].map((b) => [b.dataset.mode || 'inbox', [b.getAttribute('aria-keyshortcuts'), b.dataset.key || null]])) }), SHELL);
  assert.equal((await labels()).open, '` Meta+Shift+F Control+Shift+F');
  await review(p); assert.deepEqual((await labels()).tools, { comment: ['C', 'C'], voice: ['V', 'V'], edit: ['E', 'E'], tweak: ['T', 'T'], inbox: ['I', 'I'] });
  await p.locator('[data-review=more]').click(); await p.getByRole('menuitem', { name: /^Keyboard/ }).click(); assert.equal(await title(p), 'Keyboard');
  const panel = p.locator('section[aria-label="Review tools"]'), list = () => panel.locator('dl').innerText();
  assert.match(await list(), /Tweak\s+T\b/);
  // Another key. One that is taken is refused; a modifier alone is not an answer.
  await panel.getByRole('button', { name: /^Change the key/ }).click(); await p.keyboard.press('Shift'); assert.deepEqual(await press(p, 't'), SILENT); assert.equal(await mode(p), 'comment');
  await p.getByText('That key already does something in Review.', { exact: false }).waitFor();
  await panel.getByRole('button', { name: /^Change the key/ }).click(); assert.deepEqual(await press(p, 'r'), SILENT); await panel.getByText('Opens with R', { exact: true }).waitFor();
  await panel.getByRole('button', { name: /^Classic/ }).click(); assert.match(await list(), /Tweak\s+D\b/); assert.match(await list(), /Edit text\s+T\b/);
  assert.equal(await panel.locator('button[data-focus=keys-classic]').evaluate((b) => b.getRootNode().activeElement === b), true, 'focus stays on the choice');
  assert.deepEqual((await labels()).tools, { comment: ['N', 'N'], voice: ['V', 'V'], edit: ['T', 'T'], tweak: ['D', 'D'], inbox: [null, null] });
  await panel.locator('[data-focus=keys-alias]').uncheck();
  await p.keyboard.press('Escape'); assert.deepEqual(await press(p, 'd'), SILENT); assert.equal(await mode(p), 'tweak'); await p.keyboard.press('n'); assert.equal(await mode(p), 'comment');
  for (const key of ['x', 's']) assert.deepEqual(await press(p, key), SILENT, key);
  assert.deepEqual(await press(p, 'r'), SILENT); await until(p, false); assert.equal((await labels()).open, 'R');
  // Kept over a reload, and the page has the old ones.
  await p.reload(); await p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_VOICE__);
  assert.equal((await press(p, 'Backquote')).slide, 2); assert.equal((await press(p, 'Control+Shift+f')).slide, 2); assert.equal(await isOpen(p), false);
  assert.deepEqual(await press(p, 'r'), SILENT); await until(p, true); await wait(350);
  await p.keyboard.press('Shift+Slash'); await panel.getByRole('button', { name: 'Turn off' }).click(); await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await until(p, false);
  assert.equal((await labels()).open, null); assert.ok((await press(p, 'r')).heard.includes('window keydown KeyR'));
  await p.locator(SHELL).click(); await until(p, true); // there is always the button
  await done(p);
  // A project whose own console opens with `.
  const off = await visit('/off'); assert.equal((await press(off, 'Backquote')).slide, 2); assert.equal(await isOpen(off), false);
  assert.equal((await press(off, 'Control+Shift+f')).slide, 1); await until(off, true); await done(off);
});

test('someone who knew the old keys is asked once', { skip, timeout: 60000 }, async () => {
  const p = await visit('/', { store: { 'feedback-toolbar-reviewer': 'Ana' } }); await review(p);
  await p.keyboard.press('t'); const ask = p.getByText('The keys have changed.', { exact: true }); await ask.waitFor();
  await p.getByRole('button', { name: 'Keep the old ones' }).click(); await ask.waitFor({ state: 'hidden' });
  await p.keyboard.press('t'); assert.equal(await mode(p), 'edit'); await done(p);
  const fresh = await visit(); await review(fresh); await fresh.keyboard.press('t'); await wait(200);
  assert.equal(await fresh.getByText('The keys have changed.', { exact: true }).isVisible(), false); await done(fresh);
});

test('a page that was there first: what can be silenced is, and it can ask about the rest', { skip, timeout: 60000 }, async () => {
  const p = await visit('/late');
  assert.equal(await p.evaluate(() => window.__SHOW_AND_TELL__.keys.early), false);
  const lower = (h) => h.heard.filter((x) => !x.startsWith('window-capture'));
  await p.evaluate(() => { guarded = 0; });
  assert.deepEqual(lower(await press(p, 'Backquote')), []); await until(p, true);
  assert.deepEqual(await p.evaluate(() => told), ['pause', 'review']); assert.equal(await p.evaluate(() => window.__SHOW_AND_TELL__.keys.owner), 'review');
  await wait(350);
  for (const key of ['t', 'c', 'ArrowRight']) assert.deepEqual(lower(await press(p, key)), [], key);
  // The host now gets its controls back while Space is down. The actual
  // Space press and release still must not reach the deck.
  assert.deepEqual(lower(await heard(p, () => p.keyboard.down('Space'))), []);
  assert.deepEqual(await p.evaluate(() => told), ['pause','review','resume','project']);
  assert.deepEqual(lower(await heard(p, () => p.keyboard.up('Space'))), []);
  assert.deepEqual(await p.evaluate(() => told), ['pause','review','resume','project','pause','review']);
  await note(p); assert.deepEqual(lower(await heard(p, () => p.keyboard.type('to be'))), []); assert.deepEqual(lower(await press(p, 'ArrowLeft')), []);
  assert.equal(await p.locator(FIELD).inputValue(), 'to be'); await p.keyboard.press('Enter'); await p.locator(FIELD).waitFor({ state: 'detached' }); await wait(300);
  assert.equal(await p.evaluate(() => guarded), 0, 'its first listener asked, and left every one of those alone');
  // V is a key the page has already used by the time it gets here.
  await p.keyboard.press('v'); await wait(150); assert.equal(await mode(p), 'comment');
  await p.keyboard.press('Shift+Slash'); await p.getByText('was running before the toolbar loaded', { exact: false }).waitFor();
  await p.keyboard.press('Escape'); await p.keyboard.press('Escape'); await until(p, false); await wait(50);
  assert.deepEqual(await p.evaluate(() => told), ['pause','review','resume','project','pause','review','resume','project']);
  assert.equal(await p.evaluate(() => { guarded = 0; return window.__SHOW_AND_TELL__.keys.owner; }), 'project'); await p.keyboard.press('t'); assert.equal(await p.evaluate(() => guarded), 1);
  await done(p);
});

test('the guard inline, ahead of the page, with the loader fetched later', { skip, timeout: 60000 }, async () => {
  const p = await visit('/gate');
  assert.equal(await p.evaluate(() => window.__SHOW_AND_TELL__.keys.early), true);
  assert.deepEqual(await press(p, 'Backquote'), SILENT); await until(p, true); await wait(350);
  assert.deepEqual(await press(p, 't'), SILENT); assert.equal(await mode(p), 'tweak'); await p.keyboard.press('c');
  await note(p); assert.deepEqual(await press(p, 'ArrowRight'), SILENT); await p.keyboard.type('ok'); assert.deepEqual(await press(p, 'Enter'), SILENT);
  await done(p);
});

test('the page’s own listeners still come and go as they should', { skip, timeout: 60000 }, async () => {
  const p = await visit();
  await p.evaluate(() => {
    window.n = { once: 0, twice: 0, gone: 0, signal: 0, self: null };
    const twice = () => n.twice++, gone = () => n.gone++, stop = new AbortController();
    addEventListener('keydown', () => n.once++, { once: true });
    addEventListener('keydown', twice); addEventListener('keydown', twice); // counts once
    addEventListener('keydown', gone, true); removeEventListener('keydown', gone, { capture: true });
    addEventListener('keydown', () => n.signal++, { signal: stop.signal }); window.stop = stop;
    document.querySelector('#cta').addEventListener('keydown', function () { n.self = this.id; });
    addEventListener('keydown', null);
  });
  // A \`once\` listener is not used up by a key it was spared.
  await p.keyboard.press('Backquote'); await until(p, true); await p.keyboard.press('t'); await p.keyboard.press('Backquote'); await until(p, false);
  assert.deepEqual(await p.evaluate(() => n), { once: 0, twice: 0, gone: 0, signal: 0, self: null });
  await p.locator('#cta').focus(); await p.keyboard.press('a'); await p.evaluate(() => stop.abort()); await p.keyboard.press('b');
  assert.deepEqual(await p.evaluate(() => n), { once: 1, twice: 2, gone: 0, signal: 1, self: 'cta' });
  await done(p);
});

test('numeric CSS previews A and B are local, reversible, and save a single unsent choice', {skip,timeout:40000},async()=>{
  const p=await visit();await review(p);
  await p.evaluate(()=>{
    document.documentElement.style.setProperty('--slide-hold','2s');
    window.__SHOW_AND_TELL__.parameters=[{property:'--slide-hold',label:'Reading time',min:1,max:6,step:.5}];
  });
  const read=()=>p.evaluate(()=>document.documentElement.style.getPropertyValue('--slide-hold'));
  const open=async()=>{
    await p.locator('[data-review=more]').click();
    await p.getByRole('menuitem',{name:/Try variations/}).click();
  };
  await open();
  const slider=p.getByRole('slider',{name:'Reading time'});
  await slider.press('End');
  assert.equal(await read(),'6s');
  await p.getByRole('button',{name:'Preview A',exact:true}).click();
  assert.equal(await read(),'2s');
  await p.getByRole('button',{name:'Preview B',exact:true}).click();
  assert.equal(await read(),'6s');
  await open();
  assert.equal(await read(),'6s');
  await p.keyboard.press('Escape');await wait(100);assert.equal(await read(),'2s');
  await open();
  await slider.press('End');
  const held=Promise.withResolvers();
  await p.route('**/sessions/*/annotations',async route=>{
    held.resolve(route);
  },{times:1});
  await p.getByRole('button',{name:'Save as note',exact:true}).click();
  const request=await held.promise;
  await p.keyboard.press('Escape');
  await slider.waitFor({state:'hidden'});
  await request.abort();
  await wait(200);
  assert.equal(await read(),'2s');
  await open();
  await slider.press('End');
  await p.getByRole('button',{name:'Save as note',exact:true}).click();
  await p.getByText(/Use preview B on this page/).first().waitFor();
  assert.equal(await read(),'2s');
  await done(p);
});

test('mix keeps layout A and timing B, preserves both versions, and saves only the chosen values', {skip,timeout:40000},async()=>{
  const p=await visit();await review(p);
  await p.evaluate(()=>{
    const style=document.documentElement.style;
    style.setProperty('--slide-hold','2s');
    style.setProperty('--card-gap','8px','important');
    style.setProperty('--fade','.5s');
    window.__SHOW_AND_TELL__.parameters=[
      {property:'--slide-hold',label:'Hold',min:1,max:6},
      {property:'--card-gap',label:'Gap',min:4,max:24},
      {property:'--fade',label:'Fade',min:0,max:1,step:0.5},
    ];
  });
  const read=()=>p.evaluate(()=>{
    const style=document.documentElement.style;
    return ['--slide-hold','--card-gap'].map(k=>style.getPropertyValue(k));
  });
  await p.locator('[data-review=more]').click();
  await p.getByRole('menuitem',{name:/Try variations/}).click();
  const choose=name=>p.getByRole('button',{name,exact:true}).click();
  await p.getByRole('slider',{name:'Hold'}).press('End');
  await choose('Preview A');
  const fade=p.getByRole('slider',{name:'Fade'});
  await fade.press('End');
  await fade.press('ArrowLeft');
  assert.ok(await p.getByRole('button',{name:'Save as note',exact:true}).isDisabled());
  assert.equal(await p.evaluate(()=>document.documentElement.style.getPropertyValue('--fade')),'.5s');
  await p.getByRole('slider',{name:'Gap'}).press('End');
  await choose('Mix');
  await p.getByRole('combobox',{name:'Hold source'}).selectOption('B');
  assert.deepEqual(await read(),['6s','24px']);
  await choose('Preview B');assert.deepEqual(await read(),['6s','8px']);
  await choose('Preview A');assert.deepEqual(await read(),['2s','24px']);
  await choose('Mix');assert.deepEqual(await read(),['6s','24px']);
  await choose('Save as note');
  await p.getByText(/--slide-hold from 2s to 6s, --card-gap from 8px to 24px\. Preserve/).first().waitFor();
  assert.deepEqual(await read(),['2s','8px']);
  assert.equal(await p.evaluate(()=>document.documentElement.style.getPropertyPriority('--card-gap')),'important');
  await done(p);
});
