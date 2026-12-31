// A game's pause goes in before the game's own scripts, whichever way it is
// loaded, and comes out without a trace.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { holdGame, holdGameScript } from '../server/game-hold.js';
import { showAndTell } from '../integrations/vite.js';
import { cleanGame, cleanState, spotRows } from '../server/spot.js';
import { browserNoise, compare, goalProblem, judge, readGoal } from '../server/game-check.js';
import { createPages } from '../server/pages.js';

const INSTALL = fileURLToPath(new URL('../bin/install.mjs', import.meta.url));

test('install --game goes first in <head> and comes out byte for byte', () => {
  for (const html of ['<!doctype html><html><head><script src="game.js"></script></head><body></body></html>', '<html>\n  <head lang="en">\n    <script src="game.js"></script>\n  </head>\n</html>\n']) {
    const dir = mkdtempSync(join(tmpdir(), 'game-install-')), file = join(dir, 'index.html'); writeFileSync(file, html);
    execFileSync(process.execPath, [INSTALL, file, '--name', 'g', '--game'], { stdio: 'pipe' });
    const page = readFileSync(file, 'utf8');
    assert.ok(page.includes('__SAT_GAME__') && page.indexOf('__SAT_GAME__') < page.indexOf('game.js'));
    execFileSync(process.execPath, [INSTALL, file, '--remove'], { stdio: 'pipe' });
    assert.equal(readFileSync(file, 'utf8'), html);
  }
});

test('Vite always loads first, and only games install the clock override', () => {
  const tag = (opts) => { const p = showAndTell({ name: 'g', start: false, ...opts }); p.configResolved({ root: '/tmp', plugins: [] }); return p.transformIndexHtml()[0]; };
  assert.equal(tag({ game: true }).injectTo, 'head-prepend'); assert.match(tag({ game: true }).children, /__SAT_GAME__/);
  assert.equal(tag({}).injectTo, 'head-prepend'); assert.doesNotMatch(tag({}).children, /__SAT_GAME__\s*=[^=]/);
});

test('the pause script stands alone: it parses, and names nothing from outside itself', () => {
  const text = holdGameScript(); new Function(text);
  assert.doesNotMatch(text, /<\/script/i); assert.doesNotMatch(holdGame.toString(), /\bimport\b/);
});

test('what a page says about a game is cleaned before it is kept', () => {
  const g = cleanGame({ moment: 'abcd1234', played: 3.21987, object: { names: ['hero', 'x'.repeat(200), 7], kind: 'box', position: [1, 2, 'x'], size: [1, 2, 3], color: 'red', way: [1, -2] }, state: { ok: 1, __proto__: { a: 1 }, fn: () => 1, deep: { a: { b: { c: { d: 1 } } } }, text: 'line\nbreak' }, restores: 'yes' });
  assert.equal(g.played, 3.22); assert.equal(g.object.names[1].length, 60); assert.equal(g.object.position, undefined); assert.equal(g.object.color, undefined); assert.equal(g.object.way, undefined);
  assert.equal(g.restores, false); assert.equal('fn' in g.state, false); assert.doesNotMatch(g.state.text, /\n/);
  assert.equal(cleanGame({ moment: '../../x' }), undefined); assert.equal(cleanState({ 'a\nb': 1, good: NaN }).good, undefined);
  assert.equal(cleanGame({ moment: 'abcd1234', state: Object.fromEntries(Array.from({ length: 60 }, (_, i) => ['k' + i, 'v'.repeat(119)])) }).state, undefined, 'too big to print');
  assert.ok(spotRows({ game: g }).every(([, v]) => !/\n/.test(v)));
});

test('a new name is no difference; a new look, size or place, a missing or an extra object is', () => {
  const o = (shape, colour, x = 0, extra = {}) => ({ shape, name: '', at: [x, 0, 0], size: 1, wander: 0, dims: [[1, 1], [1, 1], [1, 1]], turn: [1, 0, 0, 0, 1, 0], look: { colour, opacity: 1 }, ...extra }), counts = (a, b) => Object.values(compare(a, b)).slice(0, 4).map((l) => l.length); // changed, moved, gone, added
  const scene = [o('box', 'red', 0), o('box', 'red', 2), o('ball', 'blue', 4, { name: 'sun' })];
  assert.deepEqual(counts(scene, [o('box', 'red', 0, { name: 'crate' }), o('box', 'red', 2, { name: 'barrel' }), o('ball', 'blue', 4, { name: 'moon' })]), [0, 0, 0, 0]);
  assert.deepEqual(counts(scene, [scene[0], o('box', 'green', 2), scene[2]]), [1, 0, 0, 0]); assert.deepEqual(counts(scene, [scene[1], scene[2]]), [0, 0, 1, 0], 'its neighbours did not move');
  assert.deepEqual(counts(scene, [...scene, o('cone', 'red', 9)]), [0, 0, 0, 1]); assert.deepEqual(counts(scene, [scene[0], o('box', 'red', 30), scene[2]]), [0, 1, 0, 0]);
  assert.deepEqual(counts(scene, [scene[0], o('box', 'red', 2, { turn: [0, 1, 0, -1, 0, 0] }), scene[2]]), [0, 1, 0, 0], 'turned');
  // What moves or pulses by itself is judged against its own range, not let off.
  const bob = (x) => o('coin', 'gold', x, { wander: 0.3, range: [[x - 0.15, x + 0.15], [0, 0], [0, 0]] }), pulse = (lo, hi) => o('orb', 'red', 0, { dims: [[lo, hi], [lo, hi], [lo, hi]] });
  assert.deepEqual(counts([bob(0)], [bob(0.4)]), [0, 0, 0, 0]); assert.deepEqual(counts([bob(0)], [bob(30)]), [0, 1, 0, 0]);
  assert.deepEqual(counts([pulse(0.95, 1.05)], [pulse(0.97, 1.06)]), [0, 0, 0, 0]); assert.deepEqual(counts([pulse(0.95, 1.05)], [pulse(1.9, 2.1)]), [1, 0, 0, 0]);
  // The game fixture patrols x = 3 ± 1.5 before the edit and x = 9 ± 1.5 after.
  // Catching both extremes must not turn two disjoint patrols into the same route.
  const patrol = (x, radius) => o('foe', 'red', x, { wander: 2 * radius, range: [[x - radius, x + radius], [0, 0], [0, 0]] });
  for (const radius of [1.42, 1.49, 1.5]) {
    assert.deepEqual(counts([patrol(3, radius)], [patrol(9, radius)]), [0, 1, 0, 0]);
    assert.deepEqual(counts([patrol(3, radius)], [patrol(3, 1.5)]), [0, 0, 0, 0]);
  }
  assert.deepEqual(counts([o('box', 'red', 0)], [o('box', 'red', 0.04)]), [0, 0, 0, 0], 'ignore small jitter');
  const live = (x, lively) => o('foe', 'red', x, { wander: lively.length ? 1 : 0, lively }); assert.equal(compare([live(0, ['moves'])], [live(0, [])]).stopped.length, 1); assert.equal(compare([live(0, ['moves'])], [live(0, ['moves'])]).stopped.length, 0);
  const spark = (x) => o('spark', 'white', x, { comes: true }); assert.deepEqual(counts([spark(0), spark(1)], [spark(5)]), [0, 0, 0, 0]); assert.deepEqual(counts([spark(0)], []), [0, 0, 1, 0]);
});

test('goals: the game’s own values count, and numbers come from the reviewer', () => {
  const note = { comment: 'He is too slow, speed 5', game: { moment: 'abcd1234', state: { hero: { speed: 3 } }, restores: true } };
  assert.equal(goalProblem(readGoal('state.hero.speed larger'), note), undefined); assert.equal(goalProblem(readGoal('state.hero.speed equals 5'), note), undefined);
  assert.match(goalProblem(readGoal('state.hero.speed equals 6'), note), /reviewer’s words/); assert.match(goalProblem(readGoal('state.hero.luck larger'), note), /isn't a goal for this game/);
});

test('without a way back to the moment, a picture is never judged', () => {
  const shot = (values) => ({ values, objects: [], measured: true, world: '', tuning: {}, restless: [], state: {}, errors: [], fps: 60, back: false, found: true, shown: true });
  const r = judge({ checks: [{ metric: 'brightness', op: 'larger', value: '' }], human: false }, { game: {} }, shot({ size: 1 }), shot({ size: 1 }));
  assert.equal(r.status, 'unavailable'); assert.match(r.summary, /can’t be put back/);
  // Spread of light can back a pass up; missing it proves nothing about what stands out.
  const back = (contrast) => ({ ...shot({ contrast }), back: true });
  assert.equal(judge({ checks: [{ metric: 'contrast', op: 'larger', value: '' }], human: false }, { game: {} }, back(19), back(6.9)).status, 'unavailable');
});

test('only the browser’s own lines about refused requests are left out of a game’s errors', () => {
  for (const line of ['Failed to load resource: net::ERR_FAILED', "WebSocket connection to 'ws://localhost:1/' failed: closed", 'WebSocket is already in CLOSING or CLOSED state.']) assert.ok(browserNoise(line), line);
  for (const line of ['Uncaught: my WebSocket wrapper broke', 'Level 2: Failed to load resource', 'TypeError: x is undefined', '']) assert.ok(!browserNoise(line), line);
});

test('an exported game’s files: ranges, HEAD, empty and missing files, nothing outside, nothing left open', { skip: process.platform === 'win32' }, async (t) => {
  const { openFiles } = await import('./_open-files.mjs');
  const base = mkdtempSync(join(tmpdir(), 'game-pages-')), dir = join(base, 'game'); mkdirSync(join(dir, 'folder.png'), { recursive: true });
  writeFileSync(join(base, 'outside.txt'), 'private'); writeFileSync(join(dir, 'index.html'), '<html><head></head><body>game</body></html>');
  writeFileSync(join(dir, 'a.bin'), '0123456789'); writeFileSync(join(dir, 'empty.bin'), ''); writeFileSync(join(dir, 'big.bin'), ''); truncateSync(join(dir, 'big.bin'), 64 * 1024 * 1024);
  symlinkSync(join(base, 'outside.txt'), join(dir, 'out.txt')); symlinkSync(base, join(dir, 'up')); symlinkSync(join(dir, 'a.bin'), join(dir, 'same.bin'));
  execFileSync('mkfifo', [join(dir, 'pipe.bin')]);
  const site = createServer(createPages({ target: join(dir, 'index.html'), gate: 'GATE' }).handler); await new Promise((r) => site.listen(0, '127.0.0.1', r));
  t.after(() => { site.closeAllConnections(); site.close(); rmSync(base, { recursive: true, force: true }); });
  // One connection per request, so a socket is never counted as an open file.
  const ask = (path, { method = 'GET', headers = {}, drop } = {}) => new Promise((done, fail) => {
    const req = request({ host: '127.0.0.1', port: site.address().port, path, method, headers, agent: false }, (res) => {
      let body = ''; if (drop) { res.once('data', () => { res.destroy(); done(); }); return; }
      res.setEncoding('latin1').on('data', (d) => { body += d; }).on('end', () => done({ status: res.statusCode, headers: res.headers, body }));
    }); req.on('error', fail); req.end();
  });
  const settled = async (n) => { for (let i = 0; i < 100 && openFiles() > n; i++) await new Promise((r) => setTimeout(r, 20)); return openFiles(); };
  await ask('/a.bin'); await new Promise((r) => setTimeout(r, 50)); const before = openFiles();
  for (let i = 0; i < 3; i++) {
    assert.match((await ask('/index.html')).body, /<head><script>GATE<\/script>/);
    const page = await ask('/index.html', { method: 'HEAD' }); assert.equal(page.status, 200); assert.equal(page.body, '');
    const whole = await ask('/a.bin'); assert.equal(whole.body, '0123456789'); assert.equal(whole.headers['content-length'], '10');
    assert.equal((await ask('/same.bin')).body, '0123456789', 'a link that stays inside');
    const head = await ask('/a.bin', { method: 'HEAD' }); assert.deepEqual([head.status, head.headers['content-length'], head.body], [200, '10', '']);
    for (const [range, body, said] of [['bytes=2-4', '234', 'bytes 2-4/10'], ['bytes=7-', '789', 'bytes 7-9/10'], ['bytes=8-99', '89', 'bytes 8-9/10']]) {
      const part = await ask('/a.bin', { headers: { range } }); assert.deepEqual([part.status, part.body, part.headers['content-range']], [206, body, said]);
    }
    const past = await ask('/a.bin', { headers: { range: 'bytes=10-' } }); assert.deepEqual([past.status, past.headers['content-range']], [416, 'bytes */10']);
    const empty = await ask('/empty.bin'); assert.deepEqual([empty.status, empty.headers['content-length'], empty.body], [200, '0', '']);
    assert.equal((await ask('/empty.bin', { headers: { range: 'bytes=0-' } })).status, 416);
    for (const path of ['/gone.bin', '/out.txt', '/up/outside.txt', '/folder.png', '/pipe.bin', '/a%00.bin']) assert.equal((await ask(path)).status, 404, path);
    assert.equal((await ask('/%')).status, 400);
    await ask('/big.bin', { drop: true }); // the player closes the tab half way
  }
  assert.ok(await settled(before) <= before, `${openFiles()} open, ${before} before`);
  // A rebuild can replace a directory. A link to another folder must
  // never change the root we agreed to serve at startup.
  renameSync(dir, join(base, 'previous'));
  symlinkSync(base, dir);
  assert.equal((await ask('/outside.txt')).status, 404);
});
