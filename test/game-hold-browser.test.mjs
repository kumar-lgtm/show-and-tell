// Stopping a game must not change the game: not its timers, its listeners, its
// keys, its clocks or its sound. And what a reviewer points at must be what they
// see: not the thing behind a score, in a mirror, or in a small map.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { startPreview, stopPreview } from './_preview.mjs';
import { freePort } from '../server/start.js';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const skip = !process.env.SHOW_AND_TELL_BROWSER_TESTS, fixture = fileURLToPath(new URL('./fixtures/game/', import.meta.url)), wait = (ms) => new Promise((r) => setTimeout(r, ms));
let seed, browser, createPages, holdGameScript, loaderGate;
before(async () => {
  if (skip) return;
  seed = await import('./_seed.mjs'); ({ createPages } = await import('../server/pages.js')); ({ holdGameScript } = await import('../server/game-hold.js')); ({ loaderGate } = await import('../server/loader-tag.js'));
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] });
});
after(async () => { if (skip) return; await browser?.close(); seed.cleanup(); });
async function serve(t, files, gate = holdGameScript()) {
  const dir = mkdtempSync(join(seed.STORE, 'hold-')); for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
  const site = createServer(createPages({ target: join(dir, 'index.html'), gate }).handler).listen(0, '127.0.0.1'); await once(site, 'listening');
  t.after(() => { site.closeAllConnections(); site.close(); }); return 'http://localhost:' + site.address().port + '/';
}
const until = async (p, fn, ms = 15000) => { for (const end = Date.now() + ms; Date.now() < end; await wait(40)) if (await p.evaluate(fn)) return; throw new Error('never: ' + fn); };

test('timers, keys, listeners and clocks after a stop are as if it never happened', { skip, timeout: 60000 }, async (t) => {
  const url = await serve(t, { 'index.html': `<!doctype html><html><head></head><body><canvas width=600 height=400></canvas><script>
    window.log = { started: 0, twice: 0, removed: 0, keys: {}, menu: 0, sizes: 0, wave: null, ticks: 0, cancelled: 0, stamp: null };
    addEventListener('keydown', () => log.started++, { once: true });
    const twice = () => log.twice++; addEventListener('keydown', twice, { once: true }); addEventListener('keydown', twice, { once: true });
    const gone = () => log.removed++; addEventListener('keydown', gone, { once: true }); removeEventListener('keydown', gone);
    addEventListener('keydown', (e) => { log.keys[e.keyCode] = true; log.stamp = Math.abs(e.timeStamp - performance.now()); }); addEventListener('keyup', (e) => { log.keys[e.keyCode] = false; });
    document.onpointerlockchange = () => log.menu++; onresize = () => log.sizes++;
    const from = performance.now(); setTimeout((x) => { log.wave = [Math.round(performance.now() - from), x]; }, 1500, 'args');
    const never = setTimeout(() => log.cancelled++, 1500); setInterval(() => log.ticks++, 50); log.text = 0; const id = setInterval(() => { log.text++; clearInterval(String(id)); }, 20); window.cancel = () => clearTimeout(never);
    let ticks = 0; setInterval(() => { ticks++; log.slow = log.slow || Math.round(performance.now() - from); }, 1500);
    const t = new EventTarget(), f = () => log.both++; log.both = 0; t.addEventListener('click', f); t.addEventListener('click', f, { once: true }); t.dispatchEvent(new Event('click')); t.dispatchEvent(new Event('click'));
    log.order = ''; const a = () => { log.order += 'a'; }, c = () => { log.order += 'c'; }; t.addEventListener('keyup', a, { once: true }); t.addEventListener('keyup', c); t.addEventListener('keyup', a, { once: true }); t.dispatchEvent(new Event('keyup'));
    try { requestAnimationFrame(1); log.threw = false; } catch { log.threw = true; }
    (function loop() { requestAnimationFrame(loop); })();
  </script></body></html>` });
  const p = await browser.newPage({ viewport: { width: 800, height: 500 } }); await p.goto(url);
  const hold = (what) => p.evaluate((w) => window.__SAT_GAME__[w](), what), log = () => p.evaluate(() => log);
  await wait(200); await p.keyboard.down('ArrowRight'); const early = await log(); assert.equal(early.started, 1);
  await p.reload(); await wait(200); await hold('freeze');
  const at = await p.evaluate(() => [performance.now(), Date.now(), +new Date(), log.ticks]);
  await p.keyboard.press('a'); await p.evaluate(() => { document.dispatchEvent(new Event('pointerlockchange')); cancel(); }); await p.setViewportSize({ width: 700, height: 480 }); await wait(1800);
  assert.deepEqual(await p.evaluate(() => [performance.now(), Date.now(), +new Date(), log.ticks]), at, 'every clock and timer stands still');
  assert.deepEqual([(await log()).started, (await log()).menu, (await log()).sizes, (await log()).wave], [0, 0, 0, null]);
  await hold('thaw'); assert.equal((await log()).sizes, 1, 'told once that the window changed');
  await p.keyboard.down('ArrowRight'); await hold('freeze'); await p.keyboard.up('ArrowRight'); await hold('thaw');
  await until(p, () => log.wave); const end = await log();
  assert.equal(end.started, 1, 'once, on the first key it heard'); assert.equal(end.twice, 1); assert.equal(end.removed, 0); assert.equal(end.keys[39], false, 'by keyCode too'); assert.ok(end.stamp < 60, `an event’s time agrees with the clock (${end.stamp})`);
  assert.ok(end.wave[0] >= 1450 && end.wave[0] < 2300 && end.wave[1] === 'args', `a wave due at 1500 ms of play came at ${end.wave}`); assert.equal(end.cancelled, 0);
  assert.ok(end.slow === undefined || end.slow >= 1450, `an interval keeps its beat too (${end.slow})`); assert.equal(end.both, 2, 'added plainly and once: heard once each time'); assert.equal(end.order, 'ac'); assert.equal(end.threw, true); assert.equal(end.text, 1, 'an id kept as text still stops it');
  assert.ok(await p.evaluate(() => Math.abs(Date.now() - +new Date()) < 5 && new Date() instanceof Date && new Date(0).getTime() === 0 && typeof Date() === 'string' && new Date().constructor === Date && Date.UTC(1970, 0) === 0));
  await p.close();
});

test('opening the toolbar is not a move in the game', { skip, timeout: 30000 }, async (t) => {
  const url = await serve(t, { 'index.html': `<!doctype html><html><head></head><body><canvas width=600 height=300></canvas><div data-feedback-toolbar><button>Feedback</button></div><script>
    window.log = { f: 0, old: 0, first: '', shots: 0, oldShots: 0, ups: 0, let: 0, back: 0 }; addEventListener('keydown', (e) => { if (e.code === 'Backquote') log.back++; }); addEventListener('keydown', (e) => { log.first = e.code; }, { once: true });
    addEventListener('keydown', (e) => { if (e.code === 'KeyF') log.f++; }, true); document.onkeydown = (e) => { if (e.code === 'KeyF') log.old++; }; addEventListener('keyup', (e) => { if (e.code === 'KeyF') log.let++; });
    addEventListener('pointerdown', () => log.shots++); onmousedown = () => log.oldShots++; addEventListener('pointerup', () => log.ups++);
    (function loop() { requestAnimationFrame(loop); })();
  </script></body></html>` });
  const p = await browser.newPage({ viewport: { width: 800, height: 500 } }), log = () => p.evaluate(() => ({ ...log })); await p.goto(url); await wait(150);
  await p.evaluate(() => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true, bubbles: true })));
  assert.equal((await log()).first, '', 'a listener for the first key is still waiting for it');
  for (const key of ['Control+Shift+F', 'Meta+Shift+f']) await p.keyboard.press(key);
  await p.getByRole('button').click(); await wait(60);
  assert.deepEqual(await log(), { f: 0, old: 0, first: 'ControlLeft', shots: 0, oldShots: 0, ups: 0, let: 0, back: 0 }, 'neither the shortcut nor the button, pressed or let go of');
  await p.keyboard.press('Backquote'); assert.equal((await log()).back, 1, 'a game without the toolbar keeps the key'); await p.evaluate(() => { window.__SAT_GAME__.key = true; log.back = 0; }); await p.keyboard.press('Backquote'); await p.keyboard.press('Shift+Backquote'); assert.equal((await log()).back, 1); await p.evaluate(() => { log.back = 0; });
  await p.keyboard.press('f'); await p.keyboard.press('Shift+F'); await p.mouse.click(300, 150); await wait(60);
  assert.deepEqual(await log(), { f: 2, old: 2, first: 'ControlLeft', shots: 1, oldShots: 1, ups: 1, let: 2, back: 0 }, 'the same key and a click in the game still count');
  // Stopped in the same breath as the shortcut: nothing is lost, and nothing is let go of that was never pressed.
  await p.evaluate(() => { document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'F', code: 'KeyF', ctrlKey: true, shiftKey: true, bubbles: true })); window.__SAT_GAME__.freeze(); }); await wait(60);
  const before = await log(); await p.keyboard.press('f'); await wait(60); assert.deepEqual(await log(), before, 'stopped'); await p.evaluate(() => window.__SAT_GAME__.thaw()); await p.keyboard.press('f');
  assert.deepEqual(await log(), { ...before, f: before.f + 1, old: before.old + 1, let: before.let + 1 }); await p.close();
});

test('a press the game did not hear has no release, and every press it heard has one', { skip, timeout: 40000 }, async (t) => {
  const url = await serve(t, { 'index.html': `<!doctype html><html><head><meta name=viewport content="width=device-width"></head><body style="margin:0"><canvas width=600 height=300 style="display:block"></canvas><div data-feedback-toolbar style="height:60px"><button style="width:200px;height:50px">Feedback</button></div><script>
    window.heard = []; const say = (e) => heard.push(e.type + (e.code ? ' ' + e.code : '')), all = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'touchstart', 'touchend', 'keydown', 'keyup'];
    for (const k of all) addEventListener(k, say); window.old = []; onmouseup = document.onkeyup = (e) => old.push(e.type); document.body.onmousedown = (e) => old.push(e.type);
    // A drag, as many games write it: a release with no press before it throws.
    window.threw = 0; onerror = () => { threw++; }; let from = null, finger = null; addEventListener('pointerdown', (e) => { from = { x: e.clientX }; }, true); addEventListener('pointerup', (e) => { const d = e.clientX - from.x; from = null; }); addEventListener('touchstart', (e) => { finger = { x: 0 }; }, true); addEventListener('touchend', () => { finger.x++; finger = null; });
    (function loop() { requestAnimationFrame(loop); })();
  </script></body></html>` });
  const context = await browser.newContext({ viewport: { width: 700, height: 420 }, hasTouch: true }), p = await context.newPage(); await p.goto(url); await wait(150);
  const take = () => p.evaluate(() => { const out = { heard: heard.join(', '), old: old.join(', '), threw }; heard.length = old.length = 0; return out; }), hold = (what) => p.evaluate((w) => window.__SAT_GAME__[w](), what);
  await p.mouse.click(80, 325); await p.touchscreen.tap(80, 325); await wait(80); assert.deepEqual(await take(), { heard: '', old: '', threw: 0 }, 'a click and a tap on the toolbar');
  await p.mouse.move(300, 100); await p.mouse.down(); await p.mouse.move(80, 325); await p.mouse.up(); await wait(50); let now = await take(); assert.match(now.heard, /^pointerdown, mousedown, pointerup, mouseup/, 'a drag that ends on the toolbar'); assert.equal(now.old, 'mousedown, mouseup');
  await p.mouse.move(80, 325); await p.mouse.down(); await p.mouse.move(300, 100); await p.mouse.up(); await wait(50); now = await take(); assert.doesNotMatch(now.heard, /pointer|mouse/, 'one that begins there');
  await p.mouse.click(300, 100); await p.touchscreen.tap(300, 100); await wait(80); now = await take(); assert.equal(now.threw, 0); assert.match(now.heard, /^pointerdown, mousedown, pointerup, mouseup, click, pointerdown, touchstart, pointerup, touchend/, 'the next press is a press again');

  // The key, held a moment as fingers do, on the way in and on the way out.
  await p.evaluate(() => { window.__SAT_GAME__.key = true; }); await p.keyboard.down('Backquote'); await wait(60); await p.keyboard.up('Backquote'); await hold('freeze'); await p.keyboard.down('Backquote'); await hold('thaw'); await wait(60); await p.keyboard.up('Backquote'); assert.deepEqual(await take(), { heard: '', old: '', threw: 0 });
  // Running with Shift, ducking with Control: still the toolbar's. Shift and ` as one stroke is a ~, and the game's.
  for (const [key, ms, ours] of [['Shift', 260, true], ['Control', 260, true], ['Shift', 0, false], ['Alt', 260, false], ['Meta', 260, false]]) {
    await p.evaluate(() => { heard.length = 0; }); await p.keyboard.down(key); await wait(ms); await p.keyboard.down('Backquote'); await p.keyboard.up('Backquote'); await p.keyboard.up(key);
    assert.equal(!(await take()).heard.includes('Backquote'), ours, `${key}, ${ms} ms before`);
  }
  // Held through a stop: let go of once, whether that was during it or after it.
  await p.keyboard.down('ArrowRight'); await hold('freeze'); await p.keyboard.up('ArrowRight'); await p.keyboard.down('ArrowRight'); await hold('thaw'); await p.keyboard.up('ArrowRight'); assert.equal((await take()).heard, 'keydown ArrowRight, keyup ArrowRight');
  await p.keyboard.down('ArrowRight'); await hold('freeze'); await p.keyboard.down('ArrowRight'); await hold('thaw'); await p.keyboard.down('ArrowRight'); await p.keyboard.up('ArrowRight'); assert.equal((await take()).heard, 'keydown ArrowRight, keyup ArrowRight, keydown ArrowRight, keyup ArrowRight', 'still held: it repeats, then ends');
  // Held right through: the game is told once.
  await p.keyboard.down('Space'); await hold('freeze'); await hold('thaw'); await p.keyboard.up('Space'); assert.equal((await take()).heard, 'keydown Space, keyup Space');
  // A button or a finger held into a stop: let go of during it, the game hears so when it plays on. Still down, it hears the real one.
  for (const button of ['left', 'right']) {
    await p.mouse.move(300, 100); await p.mouse.down({ button }); await hold('freeze'); await p.mouse.move(80, 325); await p.mouse.up({ button }); assert.doesNotMatch((await take()).heard, /up/); await hold('thaw'); assert.deepEqual(await take(), { heard: 'pointerup, mouseup', old: 'mouseup', threw: 0 }, button);
    await p.mouse.move(300, 100); await p.mouse.down({ button }); await hold('freeze'); await hold('thaw'); await p.mouse.up({ button }); await wait(30); assert.equal((await take()).heard.match(/up/g).length, 2, button + ', held right through');
  }
  const cdp = await context.newCDPSession(p), touch = (type, ...points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map(([id, x, y]) => ({ id, x, y })) });
  await touch('touchStart', [1, 200, 100]); await hold('freeze'); await touch('touchEnd'); await take(); await hold('thaw'); assert.deepEqual(await take(), { heard: 'pointerup, touchend', old: '', threw: 0 }, 'a finger');
  await hold('thaw'); await hold('freeze'); await hold('thaw'); assert.equal((await take()).heard, '', 'and only once');
  // Its click is not a click on the page either, but Enter on a button of the toolbar is.
  await p.evaluate(() => { window.clicks = []; }); await p.addScriptTag({ content: 'function show() { document.addEventListener("click", (e) => clicks.push(e.detail ? "pointer" : "Enter")); }\n//# sourceURL=show-and-tell.js' }); await p.evaluate(() => show());
  for (const [on, off] of [[() => p.mouse.down(), () => p.mouse.up()], [() => touch('touchStart', [1, 200, 100]), () => touch('touchEnd')]]) { await p.mouse.move(200, 100); await on(); await hold('freeze'); await off(); await wait(350); assert.deepEqual(await p.evaluate(() => clicks.splice(0)), []); await p.locator('button').focus(); await p.keyboard.press('Enter'); await p.mouse.click(300, 100); assert.deepEqual(await p.evaluate(() => clicks.splice(0)), ['Enter', 'pointer']); await hold('thaw'); await take(); await p.evaluate(() => { clicks.length = 0; }); }
  // The toolbar's key and one of the game's let go of in the same breath.
  await p.evaluate(() => { const send = (type, code) => document.body.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Backquote' ? '`' : 'w', bubbles: true })); send('keydown', 'KeyW'); send('keydown', 'Backquote'); send('keyup', 'Backquote'); send('keyup', 'KeyW'); });
  assert.deepEqual(await take(), { heard: 'keydown KeyW, keyup KeyW', old: 'keyup', threw: 0 });
  // A handler the game takes off or changes while it is stopped stays so.
  await hold('freeze'); await p.evaluate(() => { document.onkeyup = null; onmouseup = () => old.push('new'); }); await hold('thaw'); await p.keyboard.press('a'); await p.mouse.click(300, 100); assert.equal((await take()).old, 'mousedown, new');
  assert.equal(await p.evaluate(() => threw), 0); await context.close();
});

test('a page with a full-window canvas that is not a game is left alone', { skip, timeout: 60000 }, async (t) => {
  const port = await freePort(56100);
  const url = await serve(t, { 'index.html': `<!doctype html><html><head><style>*{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden}canvas{position:absolute;inset:0;width:100%;height:100%}aside{position:absolute;right:0;top:0;width:300px;height:100%;background:#fff}</style></head><body><canvas></canvas><aside><h2>Stores</h2><p id=clock></p></aside><script>
    const c = document.querySelector('canvas'), x = c.getContext('2d'); c.width = innerWidth; c.height = innerHeight; x.fillStyle = '#dde'; x.fillRect(0, 0, c.width, c.height); (function draw() { requestAnimationFrame(draw); x.fillRect(0, 0, 9, 9); })(); setInterval(() => { clock.textContent = Date.now(); }, 50);</script></body></html>` }, loaderGate({ port, name: 'map' }));
  const { child } = await startPreview(seed.CLI, 'serve', '--origin', new URL(url).origin, '--name', 'map', '--port', String(port), '--src', seed.STORE);
  t.after(() => stopPreview(child));
  const p = await browser.newPage({ viewport: { width: 1200, height: 700 } }); await p.goto(url); await until(p, () => window.__SAT_REVIEW__); await wait(1500);
  await p.keyboard.press('Control+Shift+f'); await p.locator('[data-review=inbox]').waitFor(); await wait(400);
  const one = await p.evaluate(() => clock.textContent); await wait(300); assert.notEqual(await p.evaluate(() => clock.textContent), one, 'its clock still runs'); assert.equal(await p.evaluate(() => !!window.__SAT_GAME__), false);
  // A heading over the canvas is a note on the heading.
  await p.mouse.move(960, 30); await p.mouse.click(963, 32); const field = p.locator('[data-annotation-popup] textarea'); await field.fill('Rename this to Shops'); await field.press('Enter'); await wait(900);
  const [note] = JSON.parse(seed.cli(['feedback', 'map', 'json']).out); assert.equal(note.point, undefined); assert.equal(note.game, undefined); assert.match(note.element, /Stores/);
  await p.close();
});

test('pointing: a score, a mirror, a small map, two loops', { skip, timeout: 100000 }, async (t) => {
  const { build } = await import('esbuild'), { backendFor } = await import('../server/backends.js'), source = readFileSync(join(fixture, 'game.js'), 'utf8'), html = readFileSync(join(fixture, 'index.html'), 'utf8');
  const change = (text, edits) => { for (const [a, b] of edits) { assert.ok(text.includes(a), a); text = text.replace(a, b); } return text; };
  const mirror = [["import * as THREE from 'three';", "import * as THREE from 'three'; import { Reflector } from 'three/examples/jsm/objects/Reflector.js';"], ['scene.add(ground);', "scene.add(ground); const water = new Reflector(new THREE.PlaneGeometry(40, 8), { textureWidth: 256, textureHeight: 256 }); water.name = 'water'; water.rotation.x = -Math.PI / 2; water.position.y = 0.01; scene.add(water);"]];
  const map = [['renderer.render(scene, camera); })();', 'renderer.setViewport(0, 0, innerWidth, innerHeight); renderer.render(scene, camera); renderer.autoClear = false; renderer.clearDepth(); renderer.setViewport(innerWidth - 220, 20, 200, 120); renderer.render(scene, top); renderer.autoClear = true; })();'], ['function step(dt) {', 'const top = new THREE.OrthographicCamera(-10, 10, 6, -6, 0.1, 100); top.position.set(0, 20, 0); top.lookAt(0, 0, 0); function step(dt) {']];
  const big = [['renderer.render(scene, camera); })();', 'renderer.render(scene, camera); renderer.setRenderTarget(sheet); renderer.render(scene, top); renderer.setRenderTarget(null); })();'], ['function step(dt) {', 'const sheet = new THREE.WebGLRenderTarget(1024, 1024), top = new THREE.OrthographicCamera(-10, 10, 6, -6, 0.1, 100); top.position.set(0, 20, 0); top.lookAt(0, 0, 0); function step(dt) {']];
  const held = [['(function loop() { requestAnimationFrame(loop);', '(function loop() { setTimeout(() => requestAnimationFrame(loop), 1000 / 30);']];
  const loops = [['let last = performance.now()', "(function ui() { requestAnimationFrame(ui); document.title = 'x'; })(); let last = performance.now()"]];
  async function round(name, edits, x, y, page = html) {
    const dir = mkdtempSync(join(seed.STORE, 'point-')); writeFileSync(join(dir, 'index.html'), page);
    await build({ stdin: { contents: change(source, edits), resolveDir: fixture }, bundle: true, outfile: join(dir, 'game.js'), logLevel: 'error' });
    const {child, origin} = await startPreview(seed.CLI, 'open', join(dir, 'index.html'), '--name', name);
    try { return await inspectPoint(name, origin, x, y); }
    finally { await stopPreview(child); }
  }
  async function inspectPoint(name, origin, x, y) {
    const p = await browser.newPage({ viewport: { width: 1200, height: 700 } }); await p.goto(origin); await until(p, () => window.__SAT_REVIEW__ && window.game?.steps > 10); await wait(900);
    await p.keyboard.press('Control+Shift+f'); await until(p, () => window.__SAT_GAME__.frozen); await p.mouse.move(x - 3, y); await p.mouse.move(x, y); await wait(300); await p.mouse.click(x, y);
    const field = p.locator('[data-annotation-popup] textarea'); await field.fill('Make this bigger'); await field.press('Enter');
    let note, shots, files = []; for (let i = 0; i < 100 && files.length < 2; i++) { await wait(150); [note] = JSON.parse(seed.cli(['feedback', name, 'json']).out); shots = note && join(seed.STORE, name + '.shots', note.id); files = shots && existsSync(shots) ? readdirSync(shots).filter((f) => /^(moment|strip)-/.test(f)) : []; }
    const lit = async (kind) => p.evaluate(async (d) => { const i = new Image(); i.src = 'data:image/jpeg;base64,' + d; await i.decode(); const c = document.createElement('canvas'); c.width = 60; c.height = 30; const x = c.getContext('2d'); x.drawImage(i, 0, 0, 60, 30); const q = x.getImageData(0, 0, 60, 30).data; let n = 0; for (let k = 0; k < q.length; k += 4) if (q[k] + q[k + 1] + q[k + 2] > 60) n++; return n / 1800; }, readFileSync(join(shots, files.find((f) => f.startsWith(kind)))).toString('base64'));
    const seen = { note, moment: await lit('moment'), strip: await lit('strip') }; await p.close(); return seen;
  }
  const [score, floor, corner, two] = await Promise.all([round('p-score', [], 590, 430, html.replace('left:16px;top:12px', 'left:560px;top:420px')), round('p-mirror', mirror, 600, 308), round('p-map', map, 600, 308), round('p-loops', loops, 600, 308)]), [through, texture, slow] = await Promise.all([round('p-through', [], 590, 430, html.replace('left:16px;top:12px', 'pointer-events:none;left:560px;top:420px')), round('p-texture', big, 600, 308), round('p-slow', held, 600, 308)]);
  assert.equal(through.note.game.object, undefined, 'a score that lets clicks through is still what they meant'); assert.match(through.note.element, /Lamps|container|hud/i);
  assert.equal(score.note.game.object, undefined, 'the score, not what is behind it'); assert.equal(score.note.point, undefined); assert.equal(backendFor(score.note, { name: 'p-score', root: fixture }).medium, undefined, 'judged as a page');
  for (const [r, why] of [[floor, 'a mirror'], [corner, 'a small map'], [two, 'two loops'], [texture, 'a map drawn into a large texture'], [slow, 'a game held to 30 frames']]) assert.deepEqual(r.note.game.object?.names, ['hero', 'head'], why);
  for (const r of [score, floor, corner, two, through, texture, slow]) assert.ok(r.moment > 0.9 && r.strip > 0.6, `pictures are not black: ${r.moment}, ${r.strip}`);
});

test('an exported game gets its files, whatever they are, and one empty file stops nothing', { skip, timeout: 30000 }, async (t) => {
  const url = await serve(t, { 'index.html': '<title>g</title><script src=game.js></script><header class=top></header>', 'game.js': '1', 'empty.css': '', 'hero.glb': 'glTF', 'index.pck': 'GDPC', 'level.xml': '<l/>', 'notes.secret': 'x', '.env': 'A=1' });
  const page = await (await fetch(url)).text(); assert.ok(page.indexOf('__SAT_GAME__') < page.indexOf('game.js'), 'before the first script, though there is no <head>');
  for (const [file, status] of [['empty.css', 200], ['hero.glb', 200], ['index.pck', 200], ['level.xml', 200], ['notes.secret', 404], ['.env', 404], ['empty.css', 200]]) assert.equal((await fetch(url + file)).status, status, file);
});
