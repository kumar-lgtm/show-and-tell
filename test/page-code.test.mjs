// Code that goes into a page is fixed text; what a note, a page or an option
// says goes beside it as a value, or into it as one whole string literal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { captureShot } from '../server/shots.js';
import { loaderGate, loaderUrl } from '../server/loader-tag.js';
import { holdGameScript } from '../server/game-hold.js';
import { keyGuardScript } from '../server/key-guard.js';

const HOSTILE = ['"});globalThis.pwned=1;({"', "'+(globalThis.pwned=1)+'", '`${globalThis.pwned=1}`', '</script><script>globalThis.pwned=1</script>', '<!--<script>', '\\";globalThis.pwned=1;//', '\u2028globalThis.pwned=1\u2029'];

/** Playwright, as far as captureShot can tell: a real JavaScript realm that refuses eval, as a strict page does. */
function realm({ timeline, onShot = () => {}, player } = {}) {
  const world = vm.createContext({ performance, setTimeout, clearTimeout, requestAnimationFrame: (f) => setTimeout(f, 0) }, { codeGeneration: { strings: false, wasm: false } });
  Object.assign(world, { window: world, __SHOW_AND_TELL__: timeline && { timeline }, __player: player,
    document: { baseURI: 'http://localhost/', querySelector: () => null, querySelectorAll: () => [] } });
  const seen = { sources: [], steps: [], sent: [], open: 0 };
  // A value crosses as a copy, never as text.
  const run = async (step, args) => vm.runInContext(`(${step})`, world)(...args);
  const page = {
    goto: async () => ({ status: () => 200 }), waitForTimeout: async () => {},
    evaluate: async (step, data) => { assert.equal(typeof step, 'function', 'no step is put together as text'); return run(step, [structuredClone(data)]); },
    evaluateHandle: async (source) => {
      seen.sources.push(source); seen.open++;
      const tools = vm.runInContext(source, world);
      return { dispose: async () => { seen.open--; }, evaluate: async (step, data) => { seen.steps.push(String(step)); seen.sent.push(data); return run(step, [tools, structuredClone(data)]); } };
    },
    screenshot: async () => { onShot(); return Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]); },
  };
  return { world, seen, chromium: { launch: async () => ({ newContext: async () => ({ addInitScript: async () => {}, newPage: async () => page }), close: async () => {} }) } };
}
const film = (id) => { const at = { time: 0 }; return { at, timeline: { time: () => at.time, duration: () => 60, playing: () => false, pause() {}, seek: (t) => { at.time = t; }, clips: () => [{ id, kind: 'scene', start: 0, end: 60 }] } }; };

test('what a note says reaches the page as a value: the code sent is the same for every note', async () => {
  const sources = new Set(), steps = new Set();
  for (const text of HOSTILE) {
    const { timeline } = film(text), pw = realm({ timeline });
    const playhead = { time: 5, source: 'host', clips: [{ id: text, kind: 'scene', start: 0, end: 60, src: text }], within: [{ id: text }] };
    const shot = await captureShot({ url: 'http://localhost/film', playhead, selectors: [text], hints: { texts: [text] }, playwright: pw, settleMs: 0 });
    assert.deepEqual([shot.time, shot.requested, shot.found], [5, 5, false], 'moved there, and judged by the same scene name');
    assert.equal(pw.world.pwned, undefined);
    assert.equal(pw.seen.open, 0, 'every handle is let go of');
    pw.seen.sources.forEach((s) => sources.add(s)); pw.seen.steps.forEach((s) => steps.add(s));
    assert.deepEqual(pw.seen.sent.find((d) => d?.selectors).selectors, [text]);
  }
  assert.equal(sources.size, 1, 'one fixed text');
  assert.equal(steps.size, 3, 'seek, find the target, still there');
  assert.doesNotMatch([...sources, ...steps].join('\n'), /pwned|\beval\(|new Function/);
});

test('a clip is named by value too, and one that is not there is a reason', async () => {
  for (const text of HOSTILE) {
    const pw = realm();
    await assert.rejects(captureShot({ url: 'http://localhost/', playhead: { time: 1, source: 'media', media: { kind: 'video', id: text, index: 1, of: 1 } }, playwright: pw, settleMs: 0, timelineWaitMs: 20 }), /no longer has the video this note is on/);
    assert.equal(pw.world.pwned, undefined);
    assert.equal(typeof pw.seen.sent[0].media.id, 'string');
    assert.doesNotMatch(pw.seen.sources.join('') + pw.seen.steps.join(''), /pwned/);
  }
});

test('the moment is still checked: another scene, too far away, or moved on before the picture', async () => {
  const go = (pw, playhead) => captureShot({ url: 'http://localhost/film', playhead, playwright: pw, settleMs: 0 });
  await assert.rejects(go(realm({ timeline: film('two').timeline }), { time: 5, clips: [{ id: 'one', kind: 'scene' }] }), /shows two then, not one/);
  const stuck = film('one'); stuck.timeline.seek = () => { stuck.at.time = 9; };
  await assert.rejects(go(realm({ timeline: stuck.timeline }), { time: 5 }), /stopped at 9\.00 s instead/);
  const off = film('one');
  await assert.rejects(go(realm({ timeline: off.timeline, onShot: () => { off.at.time = 8; } }), { time: 5 }), /did not stay still/);
  const rests = film('one'); rests.at.time = 2;
  const untimed = await captureShot({ url: 'http://localhost/film', playwright: realm({ timeline: rests.timeline }), settleMs: 0 });
  assert.deepEqual([untimed.time, untimed.untimed], [2, true]);
});

/** Run a loader in a page whose review server is down: its script address, and what the pill says. */
function load(code) {
  const made = [], node = (tag) => { const n = { tag, style: {}, remove() {} }; made.push(n); return n; };
  class EventTarget { addEventListener() {} removeEventListener() {} }
  const world = vm.createContext({ location: { hostname: 'localhost', search: '' }, navigator: {}, EventTarget, setTimeout });
  world.window = world;
  world.document = { createElement: node, scripts: [], readyState: 'loading', currentScript: null, documentElement: new EventTarget(), body: Object.assign(new EventTarget(), { appendChild() {} }), head: { appendChild: (s) => s.onerror() } };
  vm.runInContext(code, world);
  return { src: made[0].src, pill: made[1].textContent, pwned: world.pwned };
}

test('a hint, a name and a port are string literals in the loader, whatever they hold', () => {
  for (const text of HOSTILE) {
    const gate = loaderGate({ port: 41234, hint: text, name: text }), ran = load(gate);
    assert.deepEqual(ran, { src: loaderUrl(41234, text), pill: `Review toolbar offline: ${text} \u00d7`, pwned: undefined });
    assert.doesNotMatch(gate, /<\/script|<!--|[^\x20-\x7e]/i, 'nothing an inline script or a charset would change');
    assert.equal(load(loaderGate({ port: text })).pwned, undefined);
  }
});

test('the loader takes no code: a game is a yes or no', () => {
  const plain = loaderGate({ port: 41234 }), game = loaderGate({ port: 41234, game: true });
  assert.equal(game, plain.replace(keyGuardScript(), () => holdGameScript() + keyGuardScript()), 'the pause, then the keyboard guard, then the loader');
  for (const text of HOSTILE) assert.equal(loaderGate({ port: 41234, first: text, game: text }), plain);
  // What it was handed as text before is what it writes now.
  assert.ok(game.startsWith('if(["localhost","127.0.0.1"].indexOf(location.hostname)>=0){(function holdGame(w)'));
});
