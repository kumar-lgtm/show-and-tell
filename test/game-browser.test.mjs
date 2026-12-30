// A running three.js game in Chromium: stopped without noticing, pointed at,
// typed over, let go again, and an edit checked at the same moment.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { startPreview, stopPreview } from './_preview.mjs';
import { once } from 'node:events';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const skip = !process.env.SHOW_AND_TELL_BROWSER_TESTS;
const fixture = fileURLToPath(new URL('./fixtures/game/', import.meta.url));
let CLI, STORE, cleanup, cli, seedNote, browser, dir, origin, child, source, note;

/** Put a version of the game in place: [find, replace] pairs over its source. */
async function build(into, ...edits) {
  const { build: bundle } = await import('esbuild');
  let text = source; for (const [from, to] of edits) { assert.ok(text.includes(from), from); text = text.replaceAll(from, to); }
  await bundle({ stdin: { contents: text, resolveDir: fixture }, bundle: true, outfile: join(into, 'game.js'), logLevel: 'error' }); // resolved from the fixture, where `three` is
}
const until = async (p, fn, what = String(fn), ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end;) { if (await p.evaluate(fn)) return; await new Promise((r) => setTimeout(r, 40)); } throw new Error('never: ' + what); };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

before(async () => {
  if (skip) return;
  ({ CLI, STORE, cleanup, cli, seedNote } = await import('./_seed.mjs'));
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  source = readFileSync(join(fixture, 'game.js'), 'utf8'); dir = mkdtempSync(join(STORE, 'game-')); mkdirSync(dir, { recursive: true });
  cpSync(join(fixture, 'index.html'), join(dir, 'index.html')); writeFileSync(join(dir, '.env'), 'SECRET=1'); await build(dir);
  ({child, origin} = await startPreview(CLI, 'open', join(dir, 'index.html'), '--name', 'game'));
  browser = await chromium.launch({ args: process.platform === 'darwin' ? ['--use-angle=metal'] : [] });
});
after(async () => {
  if (skip) return;
  try { await browser?.close(); } finally { await stopPreview(child); cleanup(); }
});

test('stop, point, type, and play on as if nothing happened', { skip, timeout: 60000 }, async () => {
  assert.equal((await fetch(origin + '/.env')).status, 404); assert.equal((await fetch(origin + '/..%2f..%2fetc%2fpasswd')).status, 404);
  const p = await browser.newPage({ viewport: { width: 1200, height: 700 } }), errors = [];
  p.on('pageerror', (e) => errors.push(e.message)); p.setDefaultTimeout(10000);
  await p.goto(origin); await until(p, () => window.__SAT_REVIEW__ && window.game?.steps > 10);
  await p.mouse.click(600, 300); await wait(200); // the game takes the mouse
  await p.keyboard.down('KeyD'); await wait(900);
  const toggle = () => p.keyboard.press('Control+Shift+f');
  await toggle(); await until(p, () => window.__SAT_GAME__.frozen);
  const look = () => p.evaluate(() => ({ steps: game.steps, x: game.h.x, menus: game.menus, typed: game.typed, now: performance.now(), date: Date.now(), lock: !!document.pointerLockElement }));
  const one = await look(); await wait(700); const two = await look();
  assert.deepEqual(two, one, 'frames, the safety timer and both clocks stand still'); assert.equal(one.lock, false);
  await p.keyboard.up('KeyD');

  // Under the pointer: the head, by name, outlined.
  const at = await p.evaluate(() => { const c = document.querySelector('canvas').getBoundingClientRect(); return { x: c.left + c.width / 2, y: c.top + c.height * 0.44 }; });
  await p.mouse.move(at.x - 2, at.y); await p.mouse.move(at.x, at.y); await wait(250);
  await p.mouse.click(at.x, at.y);
  const field = p.locator('[data-annotation-popup] textarea'); await field.waitFor();
  assert.match(await p.locator('[data-annotation-popup]').innerText(), /hero › head/, 'named, and not in the capitals the page gives its buttons');
  await field.pressSequentially('Make it bigger, was dad'); assert.equal(await field.inputValue(), 'Make it bigger, was dad');
  if (process.env.SHOW_AND_TELL_SCREENSHOTS) await p.screenshot({ path: join(process.env.SHOW_AND_TELL_SCREENSHOTS, 'game.png') });
  await field.press('Enter'); await wait(1200);
  [note] = JSON.parse(cli(['feedback', 'game', 'json']).out);
  assert.deepEqual(note.game.object.names, ['hero', 'head']); assert.deepEqual(note.game.object.size, [0.5, 0.5, 0.5]); assert.equal(note.game.object.color, '#e8c9a0');
  assert.ok(note.game.restores && note.game.state.hero.x > 1 && note.game.state.hero.speed === 3, JSON.stringify(note.game.state));
  const list = cli(['feedback', 'game', 'list']).out;
  assert.match(list, /object: hero › head/); assert.match(list, /picture: .*moment/); assert.match(list, /strip: .*strip/); assert.match(list, /state: \{"hero"/);

  const resume = performance.now();
  await toggle(); await until(p, () => !window.__SAT_GAME__.frozen);
  // Software rendering can be slow. On a fast GPU still allow enough
  // simulated time for a stuck D key to move the hero past the limit.
  await p.waitForFunction((before) => game.steps > before.steps + 5 && performance.now() - before.now >= 500, two, { timeout: 5000 });
  const three = await look();
  assert.ok(three.steps > two.steps + 5, 'it runs again'); assert.equal(three.menus, two.menus, 'no pause menu'); assert.equal(three.typed, two.typed, 'nothing typed in the note reached the game');
  assert.ok(Math.abs(three.x - two.x) < 0.7, `the key let go while stopped is let go (${two.x} → ${three.x})`);
  assert.ok(three.now - two.now <= performance.now() - resume + 100, 'no jump over the time spent in Review');
  assert.equal(await p.locator('[data-annotation-marker]').count(), 0, 'its marker belonged to that moment');
  assert.deepEqual(errors, []); await p.close();
});

test('one key stops the game and plays on, and the game never hears it', { skip, timeout: 60000 }, async () => {
  const p = await browser.newPage({ viewport: { width: 1200, height: 700 } }); p.setDefaultTimeout(10000);
  await p.goto(origin); await until(p, () => window.__SAT_REVIEW__ && window.game?.steps > 10); await wait(300);
  const tabs = []; p.on('popup', (x) => tabs.push(x.url())); await p.keyboard.press('Shift+T'); await wait(500);
  const typed = await p.evaluate(() => game.typed); assert.match(typed, /T$/, 'a key of the game is not a shortcut of the toolbar'); assert.deepEqual(tabs, []);
  await p.keyboard.press('Backquote'); await until(p, () => window.__SAT_GAME__.frozen); await wait(300);
  await p.mouse.move(500, 300); await p.mouse.click(504, 304); const field = p.locator('[data-annotation-popup] textarea'); await field.waitFor();
  await field.pressSequentially('call it `hero`'); assert.equal(await field.inputValue(), 'call it `hero`', 'in a note it is a character'); assert.equal(await p.evaluate(() => window.__SAT_GAME__.frozen), true);
  await field.press('Escape'); await field.waitFor({ state: 'detached' }); await p.keyboard.press('Backquote'); await until(p, () => !window.__SAT_GAME__.frozen);
  assert.equal(await p.evaluate(() => game.typed), typed);
  // Fire held into the stop and let go of there is not pointing at something. The next click is.
  await p.mouse.move(500, 300); await p.mouse.down(); await wait(150); await p.keyboard.press('Backquote'); await until(p, () => window.__SAT_GAME__.frozen); await wait(200); await p.mouse.up(); await wait(500);
  assert.equal(await p.locator('[data-annotation-popup]').count(), 0, 'no note box'); await p.mouse.click(504, 304); await field.waitFor(); await field.press('Escape'); await field.waitFor({ state: 'detached' });
  await p.keyboard.press('Backquote'); await until(p, () => !window.__SAT_GAME__.frozen); await p.close();
});

test('a machine too busy to draw: it still stops on a drawn frame', { skip, timeout: 60000 }, async () => {
  // Frames come 400 ms apart, as with a local model on the same graphics chip. The game's own timer moves things in between.
  const p = await browser.newPage({ viewport: { width: 1200, height: 700 } }); p.setDefaultTimeout(15000);
  await p.addInitScript(() => { const raf = requestAnimationFrame.bind(window), later = setTimeout.bind(window); window.requestAnimationFrame = (cb) => later(() => raf(cb), 400); });
  await p.goto(origin); await until(p, () => window.__SAT_REVIEW__ && window.game?.steps > 6); await p.keyboard.down('KeyD');
  for (let i = 0; i < 3; i++) {
    await wait(700 + i * 130); await p.keyboard.press('Backquote'); await until(p, () => window.__SAT_GAME__.frozen);
    await p.mouse.move(598, 308); await p.mouse.move(600, 308); await wait(700); await p.mouse.click(600, 308); const popup = p.locator('[data-annotation-popup]'); await popup.locator('textarea').waitFor();
    assert.match(await popup.innerText(), /hero › head/, 'stop ' + (i + 1));
    await popup.locator('textarea').press('Escape'); await popup.waitFor({ state: 'detached' }); await p.keyboard.press('Backquote'); await until(p, () => !window.__SAT_GAME__.frozen); await p.keyboard.up('KeyD'); await p.keyboard.down('KeyD');
  }
  // A game that asks for no more frames has none to wait for.
  await p.close(); const q = await browser.newPage({ viewport: { width: 1200, height: 700 } }); await q.goto(origin); await until(q, () => window.__SAT_REVIEW__ && window.game?.steps > 10);
  await q.evaluate(() => { window.requestAnimationFrame = () => 0; }); await wait(300); const from = Date.now(); await q.keyboard.press('Backquote'); await until(q, () => window.__SAT_GAME__.frozen); assert.ok(Date.now() - from < 1500, 'stopped at once: ' + (Date.now() - from)); await q.close();
});

const STATE = { hero: { x: 1.5, y: 0, vy: 0, speed: 3, jump: 6 }, lamps: 5 };
const ON = { head: { names: ['hero', 'head'], kind: 'box', way: [2, 1] }, coat: { names: ['hero', 'coat'], kind: 'box', way: [2, 0] }, lamp: { names: ['lamp'], kind: 'one of many copies', way: [4], instance: 1 }, wall: { names: [], kind: 'box', way: [3], position: [-3, 0.8, -1], size: [1.6, 1.6, 0.6] } };
const BIG = ["'head', 0.5, 0.5, 0.5", "'head', 0.8, 0.8, 0.8"], SLOW = ['He walks too slowly', ON.coat, ['state.hero.speed larger']];
const crates = [['scene.add(wall);', "scene.add(wall); for (const x of [-1, 0.2, 1.4]) { const c = box('', 0.7, 0.7, 0.7, '#aa7744'); c.position.set(x, 0.35, 1); scene.add(c); }"], ['scene.add(lamps);', ';']], crate = (i) => ({ names: [], kind: 'box', way: [4 + i], position: [[-1, 0.2, 1.4][i], 0.35, 1], size: [0.7, 0.7, 0.7] });
const spinning = [['steps++; if (!playing) return;', 'steps++; head.rotation.y = performance.now() / 700; if (!playing) return;']];
const NONE = ['jump: 6', 'jump: 6 '], tick = (code) => ['steps++; if (!playing) return;', `steps++; ${code} if (!playing) return;`], more = (code) => ['scene.add(wall);', 'scene.add(wall); ' + code], top = (code) => ['export const TUNING', code + ' export const TUNING'];
// Goes back to a moment by building the level again, as many games do: every object is a new one.
const LEVEL = `import * as THREE from 'three';
const r = new THREE.WebGLRenderer({ antialias: true }); r.setSize(innerWidth, innerHeight); document.body.prepend(r.domElement); const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 100); cam.position.set(0, 2.2, 8); cam.lookAt(0, 1, 0); scene.background = new THREE.Color('#26364a');
const box = (name, w, h, d, color, x, y, z) => { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshStandardMaterial({ color })); m.name = name; m.position.set(x, y, z); scene.add(m); return m; };
let hero; function level() { scene.clear(); scene.add(new THREE.HemisphereLight('#ffffff', '#445566', 3)); box('ground', 40, 0.4, 8, '#8fa3b0', 0, -0.2, 0); hero = box('hero', 0.6, 1.6, 0.6, '#3a7d44', 0, 0.8, 0); box('chest', 1, 0.7, 0.7, '#9c3d2c', -2, 0.35, 0); box('door', 1, 2, 0.2, '#aa7744', 12, 1, 0); }
level(); (function loop() { requestAnimationFrame(loop); r.render(scene, cam); })();
window.__SHOW_AND_TELL__ = { game: { state: () => ({ x: hero.position.x, level: 1 }), restore: (s) => { level(); hero.position.x = s.x; } } };`, CHEST = { names: ['chest'], kind: 'box', way: [3] }, AGAIN = { whole: LEVEL, state: { x: 0, level: 1 } };
const flat = (body) => `const c = document.createElement('canvas'); c.width = innerWidth; c.height = innerHeight; document.body.prepend(c); const x = c.getContext('2d'); const T = { sky: '#202830', enemies: 6, foe: '#cc3333', speed: 3 }; let t = 0;
(function loop() { requestAnimationFrame(loop); t++; x.fillStyle = T.sky; x.fillRect(0, 0, c.width, c.height); ${body} })();
window.__SHOW_AND_TELL__ = { game: { state: () => ({ speed: T.speed }), restore() {} } };`, FASTER = ['He walks too slowly', undefined, ['state.speed larger']], foes = 'x.fillStyle = T.foe; for (let i = 0; i < T.enemies; i++) x.fillRect(100 + i * 150, 100, 90, 90);';
// Plain WebGL, held to 30 frames a second by a timer.
const GL30 = `const c = document.createElement('canvas'); c.width = innerWidth; c.height = innerHeight; document.body.prepend(c); const g = c.getContext('webgl'); g.enable(g.SCISSOR_TEST); const T = { sky: [0.12, 0.15, 0.18], enemies: 6 };
const rect = (x, y, w, h, k) => { g.scissor(x, y, w, h); g.clearColor(k[0], k[1], k[2], 1); g.clear(g.COLOR_BUFFER_BIT); };
function loop() { rect(0, 0, c.width, c.height, T.sky); for (let i = 0; i < T.enemies; i++) rect(100 + i * 150, 500, 80, 80, [0.8, 0.2, 0.2]); setTimeout(() => requestAnimationFrame(loop), 1000 / 30); }
loop(); window.__SHOW_AND_TELL__ = { game: { state: () => ({ level: 1 }), restore() {} } };`;
const FLAT = `
const c = document.createElement('canvas'); c.width = innerWidth; c.height = innerHeight; document.body.prepend(c); const x = c.getContext('2d');
const T = { sky: '#202830', enemies: 6 }; let t = 0;
(function loop() { requestAnimationFrame(loop); t++; x.fillStyle = T.sky; x.fillRect(0, 0, c.width, c.height); x.fillStyle = '#cc3333'; for (let i = 0; i < T.enemies; i++) x.fillRect(100 + i * 150, 100, 60, 60); x.fillStyle = '#33cc66'; x.fillRect(560, 500, 60, 90); })();
window.__SHOW_AND_TELL__ = { game: { state: () => ({ level: 1 }), restore() {} } };`;
// [outcome, [what they said, on what, goals], the edit, why, {base: what the game was, whole: another game, state, restores}]
// A game is never passed: a person plays it. `clean` is the best it gets, `measured` the same without a way back to the
// moment, `look` says what else is different or can't be told, and `failed` is clearly wrong.
const CASES = [
  ['clean', ['Make this bigger', ON.head], [BIG], 'a bigger head'],
  ['clean', ['This should be red', ON.coat], [['#3a7d44', '#b03030']], 'a red coat'],
  ['clean', SLOW, [['speed: 3', 'speed: 5']], 'faster'],
  ['clean', ['Remove this', ON.wall], [['scene.add(wall);', '']], 'something without a name, gone'],
  ['clean', ['Make this bigger', ON.head], [BIG, ["box('', 1.6", "box('chimney', 1.6"]], 'and something else given a name'],
  ['clean', ['Remove this', crate(0)], [['[-1, 0.2, 1.4]', '[0.2, 1.4]']], 'the first of three alike, and that one', { base: crates }],
  ['clean', ['Make this bigger', ON.head], [["'head', 0.5, 0.5, 0.5", "'head', 0.6, 0.6, 0.6"]], 'bigger while it spins', { base: spinning }],
  ['clean', SLOW, [['vy: 0, speed: 3 }', 'vy: 0, speed: 5 }']], 'faster, though restore() puts the old speed back', { base: [['speed: TUNING.speed, jump: TUNING.jump', 'speed: h.speed'], ['const h = { x: 0, y: 0, vy: 0 }', 'const h = { x: 0, y: 0, vy: 0, speed: 3 }'], ['* TUNING.speed * dt', '* h.speed * dt'], ['restore: (s) => { Object.assign(h, { x: s.hero.x, y: s.hero.y, vy: 0 }); step(0); }', 'restore: (s) => { Object.assign(h, s.hero); step(0); }']] }],
  ['clean', ['This is too dark', undefined, ['brightness larger']], [["sky: '#202830'", "sky: '#506070'"]], 'a 2D game with a lighter sky', { whole: FLAT, state: { level: 1 } }],
  ['clean', ['Make this bigger', CHEST], [["'chest', 1, 0.7, 0.7", "'chest', 1.3, 0.9, 0.9"]], 'in a level that is built again', AGAIN],
  ['clean', FASTER, [['speed: 3', 'speed: 5']], 'faster in a 2D game', { whole: flat(foes), state: { speed: 3 } }],

  ['failed', ['Make this bigger', ON.head], [["'coat', 0.8, 1.2, 0.5", "'coat', 1.2, 1.8, 0.8"]], 'the wrong part'],
  ['failed', ['Make this bigger', ON.head], [["'head', 0.5, 0.5, 0.5", "'head', 0.3, 0.3, 0.3"]], 'smaller instead'],
  ['failed', ['This should be red', ON.coat], [['#3a7d44', '#3030b0']], 'blue'],
  ['failed', SLOW, [['speed: 3', 'speed: 5'], ['h.y = Math.max(0, h.y + h.vy * dt);', 'h.y = Math.max(0, h.y + h.vy * dt); if (h.x > 0.5) nothere();']], 'and it throws'],
  ['failed', ['Remove this', ON.wall], [['scene.add(lamps);', '']], 'the lamps gone instead'],
  ['failed', ['Make this bigger', ON.head], [BIG, ['hero.add(head);', 'hero.add(head); head.visible = false;']], 'bigger, and hidden'],
  ['failed', ['Make this bigger', ON.head], [BIG, ['wall.position.set(', "wall.material.onBeforeCompile = (s) => { s.fragmentShader = 'broken' + s.fragmentShader; }; wall.position.set("]], 'and a shader broken, which three.js only prints'],
  ['failed', ['Remove this', crate(2)], [['[-1, 0.2, 1.4]', '[0.2, 1.4]']], 'pointed at the third, the first went', { base: crates }],
  ['failed', ['Make this bigger', ON.head], [['jump: 6', 'jump: 6 ']], 'nothing changed, it only spins', { base: spinning }],
  ['failed', ['Remove this', CHEST], [["'#aa7744'", "'#aa7744' "]], 'nothing changed, the level is only built again', AGAIN],
  ['failed', ['There are too many foes', ON.head, ['state.foes smaller']], [NONE], 'nothing changed, their number is only chance', { base: [top('let foes = 3 + Math.floor(Math.random() * 6);'), ['lamps: TUNING.lamps }', 'foes }'], ['vy: 0 }); step(0);', 'vy: 0 }); foes = s.foes; step(0);']], state: { ...STATE, foes: 5 } }],
  ['failed', ['Make this bigger', ON.head], [NONE], 'nothing changed, its size is only chance', { base: [["'head', 0.5, 0.5, 0.5", "'head', HEAD, HEAD, HEAD"], top('const HEAD = 0.4 + Math.random() * 0.3;')] }],
  ['failed', ['Remove this', { ...crate(0), way: [4] }], [['[0.2, 1.4, -1]', '[1.4, -1]']], 'the one at -1 meant, and in this load they come in another order', { base: [['scene.add(wall);', "scene.add(wall); for (const x of [0.2, 1.4, -1]) { const c = box('', 0.7, 0.7, 0.7, '#aa7744'); c.position.set(x, 0.35, 1); scene.add(c); }"], ['scene.add(lamps);', ';']] }],
  ['failed', ['Make this bigger', ON.head], [BIG, ['let playing = true', "fetch('gone.json').catch(() => {}); let playing = true"]], 'and it asks for a file that isn’t there'],

  ['look', ['Make this bigger', ON.head], [BIG, ["'#9c3d2c'", "'#2c3d9c'"]], 'and the wall repainted'],
  ['look', SLOW, [['speed: 3', 'speed: 5'], ['jump: 6', 'jump: 12']], 'and he jumps higher'],
  ['look', SLOW, [['speed: 3', 'speed: 5'], ['jump: 6', 'jump: 12']], 'and he jumps higher, in a game with no way back', { base: [['restore:', 'forget:']], restores: false }],
  ['look', ['This is too dark', ON.coat, ['brightness larger']], [['#3a7d44', '#7dcc88'], ['restore:', 'forget:']], 'with no way back to the moment any more'],
  ['look', ['His run feels stiff', ON.coat], [['speed: 3', 'speed: 5']], 'a matter of feel'],
  ['look', ['Make this bigger', ON.head], [BIG, ['scene.add(wall);', 'scene.add(wall); wall.visible = false; ground.visible = false;']], 'and the ground hidden'],
  ['look', ['Make this bigger', ON.head], [BIG, ['wall.position.set(-3, 0.8, -1)', 'wall.position.set(-3, -40, -1)'], ['makeTranslation(2 + i * 1.5, 1, 0)', 'makeTranslation(200 + i * 1.5, 1, 0)']], 'and the lamps moved away'],
  ['failed', ['Make this bigger', ON.head], [BIG, ['head.position.y = 1.45', 'head.position.y = 14.5']], 'and out of the picture'],
  ['look', ['Make this bigger', ON.head], [BIG, ['head.position.y = 1.45', 'head.position.y = 2.6']], 'and floating above the body'],
  ['look', ['Make this bigger', ON.head], [BIG, ["scene.add(new THREE.HemisphereLight('#ffffff', '#445566', 3));", '']], 'and all light gone'],
  ['look', ['Remove this', ON.lamp], [['scene.add(lamps);', '']], 'one lamp meant, all five gone'],
  ['look', ['Remove this', { names: ['boss'], kind: 'box', way: [3] }], [['jump: 6', 'jump: 6 ']], 'hidden until later, and nothing done', { base: [['restore:', 'forget:'], ['scene.add(wall);', 'scene.add(wall); wall.name = "boss"; wall.visible = false;']], restores: false }],
  ['look', ['This is too dark', undefined, ['brightness larger']], [["sky: '#202830'", "sky: '#506070'"], ['enemies: 6', 'enemies: 0']], 'a 2D game, lighter and with nobody in it', { whole: FLAT, state: { level: 1 } }],
  ['measured', ['Make this bigger', ON.head], [BIG], 'right, in a game that can’t show the moment', { base: [['restore:', 'forget:']], restores: false }],
  ['look', ['Make this bigger', CHEST], [["'chest', 1, 0.7, 0.7", "'chest', 1.3, 0.9, 0.9"], ["box('door', 1, 2, 0.2, '#aa7744', 12, 1, 0);", '']], 'and a door out of sight gone, in a level that is built again', AGAIN],
  ['look', ['Remove this', ON.head], [NONE], 'it blinks, and nothing done', { base: [tick('head.visible = Math.floor(performance.now() / 250) % 2 === 0;')] }],
  ['look', ['Remove this', ON.head], [['hero.add(head);', 'hero.add(head); head.visible = false;']], 'still attached but hidden for every sample'],
  ['look', ['Make this bigger', ON.head], [BIG, ['COINS = 2', 'COINS = -30']], 'and the bobbing coins under the ground', { base: [more("const coins = [0, 1, 2].map((i) => { const m = box('coin', 0.4, 0.4, 0.1, '#ffcc00'); m.position.set(-1 + i * 1.5, 2, -1); scene.add(m); return m; });"), tick('coins.forEach((m) => { m.position.y = COINS + Math.sin(performance.now() / 300) * 0.15; });'), top('const COINS = 2;')] }],
  ['look', ['Make this bigger', ON.head], [BIG, ['PULSE = 0.4', 'PULSE = 0.8']], 'and the pulsing wall doubled', { base: [tick('wall.scale.setScalar(PULSE * (1 + Math.sin(performance.now() / 300) * 0.05));'), top('const PULSE = 0.4;')] }],
  ['look', ['Make this bigger', ON.head], [BIG, ['pole.position.set(3, 1.6, -1);', 'pole.position.set(3, 1.6, -1); pole.rotation.z = Math.PI / 2;']], 'and a pole laid on its side', { base: [more("const pole = box('pole', 0.3, 1.6, 0.3, '#dddddd'); pole.position.set(3, 1.6, -1); scene.add(pole);")] }],
  ['look', ['Make this bigger', ON.head], [BIG, ["SIGN = '#33aa55'", "SIGN = '#cc2288'"]], 'and a sign painted over', { base: [more("{ const k = document.createElement('canvas'); k.width = k.height = 64; const q = k.getContext('2d'); q.fillStyle = SIGN; q.fillRect(0, 0, 64, 64); const m = box('sign', 0.9, 0.9, 0.1, '#ffffff'); m.material.map = new THREE.CanvasTexture(k); m.position.set(4, 1.6, -1); scene.add(m); }"), top("const SIGN = '#33aa55';")] }],
  ['look', ['Make this bigger', ON.head], [["'head', 0.5, 0.5, 0.5", "'head', 0.6, 0.04, 0.04"]], 'a thin stick now'],
  ['look', ['Make this bigger', ON.head], [BIG, ['head.position.y = 1.45;', 'head.position.y = 1.45; head.material.transparent = true; head.material.opacity = 0.05;']], 'and all but invisible'],
  ['look', ['Make this wider', ON.wall, ['width larger']], [["box('', 1.6, 1.6, 0.6", "box('', 2, 3, 0.6"]], 'and twice as tall'],
  ['look', ['Make the hero bigger', ON.head], [BIG], 'all of him was meant, only his head grew'],
  ['look', ['Make this bigger', ON.head], [BIG, ['let playing = true', "document.getElementById('hud').remove(); let playing = true"]], 'and the score gone from the page'],
  ['look', FASTER, [['speed: 3', 'speed: 5'], ["foe: '#cc3333'", "foe: '#00964e'"]], 'and red enemies turned green, as light as before', { whole: flat(foes), state: { speed: 3 } }],
  ['look', FASTER, [['speed: 3', 'speed: 5'], ['enemies: 6', 'enemies: 0']], 'and nobody left, over a background that never rests', { whole: flat("for (let i = -1; i < 30; i++) { x.fillStyle = i % 2 ? '#2c3a48' : '#141a20'; x.fillRect(i * 60 - (t * 4) % 120, 0, 60, c.height); } " + foes), state: { speed: 3 } }],
  ['look', ['This is too dark', undefined, ['brightness larger']], [['sky: [0.12, 0.15, 0.18]', 'sky: [0.32, 0.36, 0.4]'], ['enemies: 6', 'enemies: 0']], 'lighter and with nobody in it, at 30 frames a second', { whole: GL30, state: { level: 1 } }],
  ['look', ['This is too dark', ON.head, ['brightness larger']], [["background = new THREE.Color('#26364a')", "background = new THREE.Color('#96a6ba')"]], 'the way back throws, so it was never at the moment', { base: [['restore: (s) => {', "restore: (s) => { if (s) throw new Error('old save');"]] }],
  ['clean', ['Make this bigger', { names: ['foe'], kind: 'box', way: [4] }], [["'foe', 0.6, 1, 0.6", "'foe', 0.9, 1.5, 0.9"]], 'while it walks', { base: [more("const foe = box('foe', 0.6, 1, 0.6, '#cc2222'); foe.position.set(3, 0.5, -1); scene.add(foe);"), tick('foe.position.x = 3 + Math.sin(performance.now() / 350) * 0.5;')] }],
  ['clean', ['Make this bigger', ON.head], [BIG], 'while a score counts up and a torch flickers', { base: [more("const torch = new THREE.PointLight('#ffaa55', 60); torch.position.set(0, 4, 3); scene.add(torch);"), tick("torch.intensity = 60 + Math.sin(performance.now() / 70) * 50; document.getElementById('hud').textContent = 'Score ' + Math.floor(performance.now() / 50);")] }],
  ['failed', ['Make this bigger', ON.head], [NONE], 'nothing changed, its size comes from the date', { base: [["'head', 0.5, 0.5, 0.5", "'head', HEAD, HEAD, HEAD"], top('const HEAD = 0.4 + (Date.now() % 997) / 997 * 0.3;')] }],
  ['look', ['The wind is too weak', ON.head, ['state.wind larger']], [NONE], 'nothing changed, the wind goes up and down', { base: [['lamps: TUNING.lamps }', 'wind: 5 + Math.sin(performance.now() / 90) * 2 }']], state: { ...STATE, wind: 5 } }],
  ['look', FASTER, [['speed: 3', 'speed: 5'], ['enemies: 6', 'enemies: 0']], 'and the falling rocks gone', { whole: flat('x.fillStyle = T.foe; for (let i = 0; i < T.enemies; i++) x.fillRect(100 + i * 180, (t * 9 + i * 133) % 760 - 40, 40, 40);'), state: { speed: 3 } }],
  ['look', ['Make this bigger', ON.head], [BIG, ['coins.forEach((m, i) =>', '[].forEach((m, i) =>']], 'and the coins stopped spinning', { base: [more("const coins = [0, 1, 2].map((i) => { const m = box('coin', 0.4, 0.4, 0.1, '#ffcc00'); m.position.set(-1 + i * 1.5, 2.6, -1); scene.add(m); return m; });"), tick('coins.forEach((m, i) => { m.rotation.y = performance.now() / 300; m.position.y = 2.6 + Math.sin(performance.now() / 300 + i) * 0.3; });')] }],
  ['look', ['Make this bigger', ON.head], [BIG, ['FOE = 3;', 'FOE = 9;']], 'and somebody patrols elsewhere', { base: [more("const foe = box('foe', 0.6, 1, 0.6, '#cc2222'); foe.position.set(3, 0.5, -1); scene.add(foe);"), tick('foe.position.x = FOE + Math.sin(performance.now() / 350) * 1.5;'), top('const FOE = 3;')] }],
  ['look', ['Make this bigger', ON.head], [BIG, ['hero.add(head);', 'hero.add(head); head.material.wireframe = true;']], 'and only its wires drawn'],
  ['look', ['This should be red', ON.coat], [['hero.add(coat);', "hero.add(coat); coat.material.color.set('#b03030'); coat.material.emissive.set('#00ff00');"]], 'red under a green glow'],
  ['look', ['Make this bigger', ON.head], [BIG, ['let playing = true', "document.body.insertAdjacentHTML('beforeend', '<div style=\"position:fixed;inset:0;background:rgba(0,0,0,.93)\"></div>'); let playing = true"]], 'and a dark layer over everything'],
];
const change = (text, edits = []) => { for (const [from, to] of edits) { assert.ok(text.includes(from), from); text = text.replaceAll(from, to); } return text; };

// Each case launches a before and an after browser. Budget for the number of
// cases (the 'look' batch is twice as large), including software WebGL on CI.
const batch = (want) => CASES.filter(([w]) => w === want || (want === 'clean' && w === 'measured'));
for (const want of ['clean', 'failed', 'look']) test(`the same moment after an edit: ${want}`, { skip, timeout: Math.max(170000, batch(want).length * 10000) }, async () => {
  const { openProject } = await import('../server/agent.js'), { createChecker } = await import('../server/check.js'), { uniqueName } = await import('./_seed.mjs');
  const { createPages } = await import('../server/pages.js'), { holdGameScript } = await import('../server/game-hold.js'), { createServer } = await import('node:http'), { build: bundle } = await import('esbuild'), { CLEAN } = await import('../server/game-check.js');
  const put = (into, contents) => bundle({ stdin: { contents, resolveDir: fixture }, bundle: true, outfile: join(into, 'game.js'), logLevel: 'error' });
  // Each on its own copy of the game, a few at a time.
  const queue = batch(want), failures = [];
  await Promise.all(Array.from({ length: Math.min(4, availableParallelism()) }, async () => {
    for (let c; (c = queue.shift());) {
      const [expected, [say, on, goals = []], edits, why, { base, whole, state, restores = true } = {}] = c, own = mkdtempSync(join(STORE, 'case-')), name = uniqueName('game'), start = whole || change(source, base);
      cpSync(join(fixture, 'index.html'), join(own, 'index.html')); await put(own, start);
      const site = createServer(createPages({ target: join(own, 'index.html'), gate: holdGameScript() }).handler).listen(0, '127.0.0.1'); await once(site, 'listening');
      const n = await seedNote(name, { comment: say, extra: { url: `http://localhost:${site.address().port}/index.html`, viewport: { width: 1200, height: 700 }, point: { x: 50, y: 45, of: 'canvas' }, game: { moment: 'abcd1234', played: 3, state: state || STATE, restores, ...(on ? { object: on } : {}) } } });
      const checker = createChecker(openProject(name, { src: own }));
      try { await checker.before(n.id, { goals }); await put(own, change(start, edits)); const r = await checker.after(n.id); const got = r.status !== 'unavailable' ? r.status : r.summary === CLEAN ? 'clean' : /^Measured as asked/.test(r.summary) ? 'measured' : 'look'; if (got !== expected) failures.push(`${say}: ${why} → ${got}. ${r.summary} ${JSON.stringify(r.checks)}`); }
      catch (e) { failures.push(`${say}: ${why} → ${e.message}`); }
      site.closeAllConnections(); site.close();
    }
  }));
  assert.deepEqual(failures, []);
});

test('Studio holds a replayed game and identifies objects through the inspection camera', {skip,timeout:30000}, async()=>{
  const {stage,playStep}=await import('../server/stage.js');
  const {freezeScene,objectAt}=await import('../server/studio-game.js');
  await build(dir);
  const view=await stage(browser,{root:dir,game:true});
  try {
    const page=view.page;
    await until(page,()=>window.game?.steps>4);
    await playStep(page,{key:'d',hold:400});
    const scene=await freezeScene(page,1.5);
    assert.match(scene.camera,/1.5×/);
    assert.ok(scene.objects.includes('hero › head'));
    const at=await page.evaluate(()=>window.game.steps);
    const picked=await objectAt(page,[.50,.41]);
    assert.match(picked.label,/hero › head/);
    assert.equal(await page.evaluate(()=>window.game.steps),at);
    assert.ok((await page.screenshot()).length);
  } finally { await view.close(); }
});
