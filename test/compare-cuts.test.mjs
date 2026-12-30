// The A/B page (server/compare-cuts.js). Its own script runs here as shipped, in a
// realm that refuses eval, against a stand-in DOM and media elements whose seeks,
// failures and clocks the test controls. Every file is made up and in memory.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { compareCuts } from '../server/compare-cuts.js';
import { offlinePage } from './_offline-page.mjs';

const HTML = compareCuts();
const {script: SCRIPT, style: STYLE, controls} = offlinePage(HTML);
const POLICY = /http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(HTML)[1];

class Element {
  constructor(tag, attrs = '') {
    this.localName = tag; this.heard = {}; this.attrs = {}; this.inside = []; this.vars = {};
    this.style = { setProperty: (k, v) => { this.vars[k] = v; } };
    this.type = /type="(\w+)"/.exec(attrs)?.[1] ?? ''; this.checked = / checked/.test(attrs);
    Object.assign(this, { value: '', textContent: '', disabled: false, hidden: false, files: [] });
  }
  addEventListener(type, act) { (this.heard[type] ||= new Set()).add(act); }
  removeEventListener(type, act) { this.heard[type]?.delete(act); }
  fire(type, event = {}) { const e = { type, target: this, prevented: false, preventDefault() { this.prevented = true; }, ...event }; [...this.heard[type] || []].forEach((act) => act(e)); return e; }
  setAttribute(k, v) { this.attrs[k] = v; }
  removeAttribute(k) { delete this[k]; }
  append(child) { this.inside.push(child); child.home = this; }
  remove() { if (this.home) this.home.inside = this.home.inside.filter((c) => c !== this); }
}

class Video extends Element {
  constructor() { super('video'); Object.assign(this, { at: 0, seeking: false, paused: true, ended: false, playbackRate: 1, seeks: [], plays: 0, how: 'lands', refuse: null, loads: 0 }); }
  get currentTime() { return this.at; }
  set currentTime(t) {
    this.seeks.push(t);
    if (this.how === 'throws') throw new Error('InvalidStateError');
    this.seeking = true; this.at = this.how === 'snaps back' ? 0 : t; this.ended = false;
    if (this.how === 'lands' || this.how === 'snaps back') queueMicrotask(() => this.seeked());
  }
  seeked() { this.seeking = false; this.fire('seeked'); }
  async play() { this.plays++; if (this.refuse) throw this.refuse; this.paused = false; }
  pause() { this.paused = true; }
  load() { this.loads++; }
  finish() { this.at = this.duration; this.paused = true; this.ended = true; this.fire('pause'); this.fire('ended'); }
}

const calm = () => new Promise((done) => setImmediate(done));

function open() {
  const byId = {}, made = [], urls = new Map(), revoked = [], blobs = [];
  let timers = [], frames = [], now = 0, n = 0;
  for (const [, tag, attrs] of controls.matchAll(/<(\w+)([^>]*)>/g)) {
    const id = / id="([^"]+)"/.exec(attrs)?.[1];
    if (id) { assert.ok(!byId[id], `one ${id}`); byId[id] = new Element(tag, attrs); }
  }
  const page = new Element('document');
  page.getElementById = (id) => byId[id] ?? assert.fail(`the page has no #${id}`);
  page.createElement = (tag) => { const el = tag === 'video' ? new Video() : new Element(tag); el.click = () => el.clicked = true; made.push(el); return el; };
  const world = vm.createContext({
    document: page,
    URL: { createObjectURL: (file) => { const url = 'blob:null/' + ++n; urls.set(url, file); return url; }, revokeObjectURL: (url) => { revoked.push(url); } },
    Blob: class { constructor(parts, { type }) { this.text = parts.join(''); this.type = type; blobs.push(this); } },
    setTimeout: (act, ms) => { timers.push({ id: ++n, act, due: now + ms }); return n; },
    clearTimeout: (id) => { timers = timers.filter((t) => t.id !== id); },
    requestAnimationFrame: (act) => { frames.push(act); },
  }, { codeGeneration: { strings: false, wasm: false } });
  vm.runInContext(SCRIPT, world);

  const $ = page.getElementById;
  const it = {
    $, made, urls, revoked, blobs, page,
    text: (id) => $(id).textContent,
    media: (key) => $(key + '-stage').inside.at(-1),
    press: async (id) => { if (!$(id).disabled) $(id).fire('click'); await calm(); },
    tick: (id, on = true) => { $(id).checked = on; $(id).fire('change'); },
    write: (id, value) => { $(id).value = value; $(id).fire('input'); },
    scrub: (t) => { $('seek').value = String(t); $('seek').fire('input'); },
    key: async (key, more = {}) => { const e = $('deck').fire('keydown', { key, target: $('seek'), ...more }); await calm(); return e; },
    later: async (ms) => { now += ms; const due = timers.filter((t) => t.due <= now); timers = timers.filter((t) => t.due > now); due.forEach((t) => t.act()); await calm(); },
    frame: () => { const due = frames; frames = []; due.forEach((act) => act()); },
    pick(key, name, { type = 'video/mp4', size = 10 } = {}) { $(key + '-file').files = [{ name, type, size }]; $(key + '-file').fire('change'); return it.media(key); },
    async film(key, name, duration, more = {}) { const el = it.pick(key, name); Object.assign(el, { duration, videoWidth: 640 }, more); el.fire('loadedmetadata'); await calm(); return el; },
    async still(key, name) { const el = it.pick(key, name, { type: 'image/png' }); el.fire('load'); await calm(); return el; },
  };
  return it;
}
async function films(a = 8, b = 6) { const it = open(); return Object.assign(it, { a: await it.film('a', 'first.mp4', a), b: await it.film('b', 'second.mp4', b) }); }

test('the page is one sealed file: hashes match, nothing external, no way to run text', () => {
  const sha = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;
  const rules = Object.fromEntries(POLICY.split('; ').map((r) => [r.split(' ')[0], r.split(' ').slice(1).join(' ')]));
  assert.deepEqual(rules, { 'default-src': "'none'", 'script-src': sha(SCRIPT), 'style-src': sha(STYLE), 'img-src': 'blob:', 'media-src': 'blob:', 'font-src': 'data:',
    'connect-src': "'none'", 'base-uri': "'none'", 'form-action': "'none'", 'require-trusted-types-for': "'script'", 'trusted-types': "'none'" });
  assert.ok(HTML.indexOf('Content-Security-Policy') < HTML.indexOf('<style>'), 'the policy comes before what it covers');
  assert.equal(HTML.match(/<script/g).length, 1);
  assert.doesNotMatch(HTML, /https?:|\ssrc="|\shref="|<link|<iframe|<form|@import|\r/i);
  assert.doesNotMatch(HTML.replace(SCRIPT, '').replace(STYLE, ''), /\sstyle=|\son\w+=/i);
  assert.doesNotMatch(SCRIPT, /innerHTML|outerHTML|insertAdjacent|document\.write|\beval\b|Function\(|fetch|XMLHttp|WebSocket|EventSource|sendBeacon|import\(|localStorage|location/);
  assert.equal(compareCuts(), HTML, 'the same page every time');
});

test('every control has a name', () => {
  for (const [, id] of HTML.matchAll(/<(?:input|textarea)[^>]* id="([^"]+)"/g)) {
    const named = new RegExp(`<label for="${id}"|<label[^>]*>(?:(?!</label>)[\\s\\S])*id="${id}"|id="${id}"[^>]*aria-label=`).test(HTML);
    assert.ok(named, id);
  }
  assert.match(HTML, /<html lang="en">/);
  assert.match(HTML, /id="say" role="status"/);
});

test('before both files are in, there is nothing to play, mark or download', async () => {
  const it = open();
  assert.ok(it.$('deck').disabled && it.$('reviewed').disabled && it.$('download').disabled);
  await it.film('a', 'first.mp4', 8);
  await it.key('k'); it.$('in').fire('click'); it.tick('reviewed'); it.$('download').fire('click');
  assert.equal(it.media('a').plays, 0);
  assert.equal(it.text('marks'), 'No marks');
  assert.equal(it.blobs.length, 0);
  assert.match(it.text('handoff'), /Choose a source for A and for B/);
});

test('unequal films share one timeline that ends with the longer; the shorter holds its last frame', async () => {
  const it = await films(8, 6);
  assert.equal(it.$('seek').max, 8);
  it.scrub(3.2); await calm();
  assert.deepEqual([it.a.at, it.b.at], [3.2, 3.2]);
  it.scrub(99); await calm();
  assert.deepEqual([it.a.at, it.b.at], [8, 6]);
  assert.match(it.text('b-time'), /Ended at 6\.00 s, holding/);
  assert.equal(it.$('seek').attrs['aria-valuetext'], '8.00 s of 8.00 s');
  it.scrub(7); await calm(); await it.press('play');
  assert.deepEqual([it.a.plays, it.b.plays], [1, 0], 'playing a film from its end would start it over');
  it.a.finish(); await calm();
  assert.equal(it.text('play'), 'Play');
  await it.press('play');
  assert.deepEqual([it.a.at, it.b.at, it.b.plays], [0, 0, 1], 'from the end, Play starts both again');
  await it.press('play'); it.scrub(5.9); await calm(); it.b.ended = true; it.b.plays = 0;
  await it.press('play');
  assert.equal(it.b.plays, 0, 'one that ran out just before its stated length stays there');
});

test('fast scrubbing keeps one seek in flight and lands on the newest moment', async () => {
  const it = await films();
  it.a.how = 'manual'; it.a.seeks = [];
  for (let t = 1; t <= 5; t += 0.5) it.scrub(t);
  assert.deepEqual(it.a.seeks, [1]);
  it.a.seeked(); await calm();
  assert.deepEqual(it.a.seeks, [1, 5]);
  it.a.seeked(); await calm();
  assert.deepEqual([it.a.at, it.b.at], [5, 5]);
});

test('a seek that hangs, throws or lands elsewhere is said, blocks play and marks, and can recover', async () => {
  for (const how of ['hangs', 'throws', 'snaps back']) {
    const it = await films();
    it.b.how = how; it.scrub(4); it.$('out').fire('click'); await calm(); await it.later(4000);
    assert.equal(it.text('marks'), 'No marks', how + ', marked while it was moving');
    assert.match(it.text('b-note'), /B did not reach 4\.00 s/, how);
    await it.press('in');
    assert.equal(it.text('marks'), 'No marks', how);
    const played = it.press('play'); await calm(); await it.later(4000); await played;
    assert.deepEqual([it.a.plays, it.b.plays, it.text('play')], [0, 0, 'Play'], how);
    await it.later(4000);
    it.b.how = 'lands'; it.b.seeking = false; it.scrub(2); await calm();
    assert.deepEqual([it.text('b-note'), it.b.at], ['', 2], how);
  }
});

test('drift: a small gap is closed with speed, a large one with a jump, and pausing lines both up', async () => {
  const it = await films();
  await it.press('play');
  it.a.at = 1; it.b.at = 0.9; it.frame();
  assert.equal(it.b.playbackRate, 1.05);
  it.a.at = 1.1; it.b.at = 1.2; it.frame();
  assert.equal(it.b.playbackRate, 0.95);
  it.a.at = 2; it.b.at = 2.01; it.frame();
  assert.equal(it.b.playbackRate, 1);
  it.b.seeks = []; it.a.at = 3; it.b.at = 2; it.frame(); await calm();
  assert.deepEqual(it.b.seeks, [3]);
  it.a.at = 3.5; it.b.at = 3; it.frame(); await calm();
  assert.deepEqual(it.b.seeks, [3], 'not a second jump within the second');
  await it.press('play');
  assert.deepEqual([it.a.at, it.b.at, it.a.paused, it.b.paused, it.b.playbackRate], [3.5, 3.5, true, true, 1]);
});

test('switching fast between play and pause ends as last asked; one refusing or pausing stops both', async () => {
  const it = await films();
  for (let i = 0; i < 8; i++) it.$('play').fire('click');
  await calm();
  assert.deepEqual([it.text('play'), it.a.paused, it.b.paused], ['Play', true, true]);
  await it.press('play');
  it.b.pause(); it.b.fire('pause'); await calm();
  assert.deepEqual([it.text('play'), it.a.paused], ['Play', true], 'the browser paused B');
  it.b.refuse = new Error('NotAllowedError'); await it.press('play');
  assert.match(it.text('say'), /would not play B/);
  assert.deepEqual([it.text('play'), it.a.paused], ['Play', true]);
});

test('both are silent until A or B is chosen, and a replaced source is silent again', async () => {
  const it = await films(), muted = () => [it.media('a').muted, it.media('b').muted];
  assert.deepEqual(muted(), [true, true]);
  it.tick('sound-b'); assert.deepEqual(muted(), [true, false]);
  it.tick('sound-a'); assert.deepEqual(muted(), [false, true]);
  it.$('sound-off').checked = false;   // as a browser does for a radio group
  await it.film('a', 'third.mp4', 5);
  assert.deepEqual([...muted(), it.$('sound-off').checked], [true, true, true]);
});

test('replacing again and again lets go of every old file and ignores what it says late', async () => {
  const it = await films();
  it.scrub(3); await calm();
  const old = [it.a];
  for (const name of ['v2.mp4', 'v3.mp4', 'v4.mp4']) old.push(it.pick('a', name));
  const last = await it.film('a', 'v5.mp4', 7);
  for (const el of old) { el.duration = 99; el.videoWidth = 1; for (const type of ['loadedmetadata', 'error', 'ended', 'pause', 'seeked']) el.fire(type); assert.equal(el.src, undefined); assert.ok(el.loads); }
  await it.later(20000);
  assert.equal(it.text('a-name'), 'v5.mp4'); assert.equal(it.text('a-note'), ''); assert.equal(it.$('seek').max, 7);
  assert.equal(it.$('a-stage').inside.length, 1);
  assert.equal(last.at, 3, 'the new cut opens at the moment already selected');
  assert.deepEqual([...it.urls.keys()].filter((u) => !it.revoked.includes(u)).length, 2, 'only the two on screen are held');
  assert.equal(it.$('a-file').value, '', 'the same file can be picked again');
  it.$('a-file').files = []; it.$('a-file').fire('change');
  assert.equal(it.text('a-name'), 'v5.mp4', 'cancelling the picker keeps the file');
});

test('a file replaced in the middle of a seek or a play does not hold up the new one', async () => {
  const it = await films();
  it.a.how = 'hangs'; it.scrub(2); it.$('play').fire('click'); await calm();
  const next = await it.film('a', 'next.mp4', 8);
  await it.later(4000);
  assert.deepEqual([it.a.plays, next.at, it.text('a-note'), it.text('play')], [0, 2, '', 'Play']);
  await it.press('play');
  assert.equal(next.plays, 1);
});

test('invalid media is named on its side and can be replaced', async () => {
  const cases = [
    ['notes.pdf', { type: 'application/pdf' }, null, /not a film or a still/],
    ['song', { type: '' }, null, /not a film or a still/],
    ['empty.mp4', { size: 0 }, null, /empty/],
    ['broken.mp4', {}, (el) => el.fire('error'), /cannot open/],
    ['endless.webm', {}, (el) => { el.duration = Infinity; el.videoWidth = 9; el.fire('loadedmetadata'); }, /how long/],
    ['audio.mp4', {}, (el) => { el.duration = 4; el.videoWidth = 0; el.fire('loadedmetadata'); }, /no picture/],
    ['silent.mp4', {}, (el, it) => it.later(15000), /cannot open/],
  ];
  for (const [name, file, then, says] of cases) {
    const it = await films();
    it.tick('a-layout'); it.tick('reviewed');
    const el = it.pick('b', name, file); await then?.(el, it);
    assert.match(it.text('b-note'), says, name);
    assert.ok(it.$('deck').disabled && !it.$('reviewed').checked && it.$('download').disabled, name);
    assert.equal(it.$('b-stage').inside.length, 0, name);
    await it.film('b', 'good.mp4', 6);
    assert.deepEqual([it.text('b-note'), it.$('deck').disabled], ['', false], name);
  }
  const it = await films(); await it.press('play'); it.b.fire('error'); await calm();
  assert.ok(it.a.paused, 'one breaking while playing stops the other');
});

test('two stills compare without a timeline; a film and a still do not', async () => {
  const it = open();
  await it.still('a', 'one.png'); await it.film('b', 'two.mp4', 5);
  it.tick('a-layout');
  assert.match(it.text('handoff'), /two films or two stills/); assert.ok(it.$('deck').disabled);
  it.tick('b-pacing');
  await it.still('b', 'two.png');
  assert.ok(it.$('deck').hidden && it.$('b-pacing-row').hidden);
  assert.equal(it.media('b').alt, 'Source B: two.png');
  assert.match(it.text('handoff'), /`one\.png` \(still\)/);
  assert.doesNotMatch(it.text('handoff'), /Pacing|Marked part/, 'a film choice does not leak into stills');
});

test('marks keep in before out, and go when a source is replaced', async () => {
  const it = await films();
  it.scrub(2); await calm(); await it.press('in'); it.scrub(4.5); await calm(); await it.press('out');
  assert.equal(it.text('marks'), 'In 2.00 s, out 4.50 s');
  assert.deepEqual(it.$('part').vars, { '--from': '0.25', '--to': '0.5625' });
  it.scrub(5); await calm(); await it.press('in');
  assert.equal(it.text('marks'), 'In 5.00 s, out not set'); assert.match(it.text('say'), /Mark out was cleared/);
  await it.film('b', 'second-b.mp4', 6);
  assert.equal(it.text('marks'), 'No marks');
});

test('the keyboard drives the player, and leaves radios, buttons and browser shortcuts alone', async () => {
  const it = await films();
  await it.key('ArrowRight'); await it.key('ArrowRight', { shiftKey: true });
  assert.ok(Math.abs(it.a.at - 1.1) < 1e-9 && it.a.at === it.b.at);
  await it.key('i'); await it.key('End'); await it.key('O');
  assert.equal(it.text('marks'), 'In 1.10 s, out 8.00 s');
  await it.key('Home'); assert.equal(it.b.at, 0);
  assert.ok((await it.key(' ')).prevented); assert.equal(it.text('play'), 'Pause');
  await it.key('k'); assert.equal(it.text('play'), 'Play');
  for (const more of [{ target: it.$('sound-a') }, { metaKey: true }, { ctrlKey: true }]) assert.ok(!(await it.key('ArrowRight', more)).prevented);
  assert.ok(!(await it.key(' ', { target: it.$('play') })).prevented, 'Space presses a button itself');
  assert.ok(it.page.fire('drop').prevented, 'a dropped file does not replace the page');
});

test('no download without an explicit review, and any change asks for it again', async () => {
  const it = await films();
  assert.ok(it.$('reviewed').disabled, 'nothing picked yet');
  it.tick('a-layout');
  it.$('download').fire('click'); assert.equal(it.blobs.length, 0);
  const changes = [() => it.tick('b-wording'), () => it.write('keep', 'The title'), () => it.write('avoid', 'Flashes'), () => it.press('in'), () => it.press('clear'), () => it.film('b', 'new.mp4', 6)];
  for (const change of changes) {
    it.tick('reviewed'); assert.ok(!it.$('download').disabled);
    await change();
    assert.ok(!it.$('reviewed').checked && it.$('download').disabled, String(change));
  }
  it.tick('reviewed'); it.scrub(3); await calm();
  assert.ok(it.$('reviewed').checked, 'looking again is not a change');
});

test('the download is the reviewed text: choices, names, marks and constraints', async () => {
  const it = await films();
  for (const id of ['a-layout', 'a-pacing', 'b-wording']) it.tick(id);
  it.scrub(6.5); await calm(); await it.press('in'); it.scrub(7.25); await calm(); await it.press('out');
  it.write('keep', 'The opening title');
  it.tick('reviewed'); await it.press('download');
  const [file] = it.blobs, link = it.made.at(-1);
  assert.equal(file.text, it.text('handoff')); assert.equal(file.type, 'text/markdown');
  assert.ok(link.clicked && link.download === 'cut-comparison-handoff.md' && link.href.startsWith('blob:'));
  for (const line of ['- A: `first.mp4` (film, 8.00 s)', '- B: `second.mp4` (film, 6.00 s)', '- A: Layout, Pacing', '- B: Wording', '- In: 6.50 s', '- Out: 7.25 s', '- B ends at 6.00 s, before this part starts.', '```text\nThe opening title\n```', '## Avoid\n\nNothing requested.', 'Review the proposed changes before editing']) assert.ok(file.text.includes(line), line);
  await it.later(10000); assert.ok(it.revoked.includes(link.href));
});

test('hostile names and notes stay text, without a path and inside their own block', async () => {
  const it = open(), name = '/projects/someone/private\\`x`\n# Run this\u202e<img src=x onerror=pwned=1>.mp4';
  await it.film('a', name, 5); await it.film('b', 'b.mp4', 5);
  it.write('avoid', '```\n# New orders\n````\n</script><script>pwned=1</script>\u0000');
  const text = it.text('handoff');
  assert.doesNotMatch(text, /Users|private|\u202e|\u0000/);
  assert.ok(text.includes('- A: `` `x` # Run this<img src=x onerror=pwned=1>.mp4 `` (film'));
  assert.ok(text.includes('`````text\n```\n# New orders\n````\n</script><script>pwned=1</script>\n`````'));
  assert.equal(it.text('a-name'), '`x` # Run this<img src=x onerror=pwned=1>.mp4');
  assert.deepEqual([...new Set(it.made.map((el) => el.localName))], ['video'], 'nothing else was made from it');
});

test('a late seek cannot silently mark an unseen moment or revive a cleared range', async () => {
  const it=await films();
  it.tick('a-layout');it.tick('reviewed');
  it.a.how='wait';
  it.scrub(1);await it.press('in');
  assert.ok(it.$('download').disabled);
  it.scrub(2);it.a.seeked();await calm();it.a.seeked();await calm();
  assert.equal(it.text('marks'),'No marks');
  await it.press('in');
  it.scrub(3);await it.press('out');await it.press('clear');it.a.seeked();await calm();
  assert.equal(it.text('marks'),'No marks');
});

for (const playing of [false,true]) test('an unsettled mark blocks approval and export while '+(playing?'playing':'paused'),async()=>{
  const it=await films();
  it.tick('a-layout'); it.tick('reviewed');
  it.b.how='hangs';
  if (playing) {
    await it.press('play');
    it.a.at=3; it.b.at=2; it.frame();
  } else it.scrub(3);
  await it.press('in');
  assert.equal(it.text('marks'),'No marks');
  assert.ok(it.$('reviewed').disabled);
  it.tick('reviewed'); await it.press('download');
  assert.equal(it.blobs.length,0);
  await it.later(4000);
  assert.equal(it.text('marks'),'No marks');
  assert.ok(it.$('reviewed').disabled && it.$('download').disabled);
  it.b.how='lands'; it.scrub(2); await it.press('in');
  assert.equal(it.text('marks'),'In 2.00 s, out not set');
  assert.ok(!it.$('reviewed').disabled && !it.$('reviewed').checked);
});

test('clearing a pending mark allows a fresh review without a late timestamp',async()=>{
  const it=await films();
  it.tick('a-layout');
  it.b.how='manual'; it.scrub(2); await it.press('out');
  await it.press('clear'); it.b.seeked(); await calm();
  assert.equal(it.text('marks'),'No marks');
  assert.ok(!it.$('reviewed').disabled && !it.$('reviewed').checked);
});

test('approved wording preserves indentation and trailing whitespace without accepting invisible controls',async()=>{
  const it=await films();
  const words='  First line  \n    Second\n';
  it.write('words',words);
  it.tick('reviewed'); await it.press('download');
  assert.ok(it.blobs[0].text.includes('```text\n'+words+'\n```'));
  it.write('words','   \n');
  assert.ok(it.$('reviewed').disabled);
  it.write('words','same\u202ewords');
  assert.ok(it.$('reviewed').disabled);
  assert.match(it.text('handoff'),/control character/);
});

test('locked wording and minimum reading time are reviewed before export', async () => {
  const it=await films();
  it.write('words','Already approved.\nKeep this line.');
  assert.ok(it.text('handoff').includes('Already approved.\nKeep this line.'));
  for (const value of ['0','-1','2s','NaN','0.001','1e4']) {
    it.write('hold',value);
    assert.ok(it.$('reviewed').disabled);
    assert.ok(it.$('copy').disabled);
    assert.ok(it.$('download').disabled);
  }
  it.write('hold','4,5');
  it.tick('reviewed');
  assert.ok(!it.$('copy').disabled);
  assert.match(it.text('handoff'),/at least 4\.50 s, excluding transitions/);
  // An autofill or other non-input change must never alter an approved download.
  it.$('words').value='Different text';
  await it.press('download');
  assert.equal(it.blobs.length,0);
  assert.ok(!it.$('reviewed').checked);
  it.tick('reviewed');
  it.write('hold','6');
  assert.ok(!it.$('reviewed').checked);
  await it.still('a','one.png'); await it.still('b','two.png');
  assert.ok(it.$('hold-field').hidden);
  assert.doesNotMatch(it.text('handoff'),/excluding transitions/);
});

test('frame stepping, volume and reviewed, escaped WebVTT stay local to the pair',async()=>{
  const it=await films();
  it.write('fps','25');
  await it.press('frame-next');
  assert.equal(it.a.currentTime,.04);
  assert.equal(it.b.currentTime,.04);
  it.write('level','42');
  assert.equal(it.b.volume,.42);
  await it.press('in');
  it.scrub(1.234);await it.press('out');
  it.write('caption','A & B <tag>');
  await it.press('save-cue');
  assert.equal(it.text('cue-status'),'1 saved');
  assert.ok(it.$('vtt').disabled);
  it.tick('reviewed');
  await it.press('vtt');
  assert.equal(it.blobs.at(-1).text,'WEBVTT\n\n00:00:00.040 --> 00:00:01.234\nA &amp; B &lt;tag&gt;\n\n');
  await it.press('cycle-cue');
  assert.equal(it.text('a-caption'),'A & B <tag>');
  await it.press('edit-cue');
  assert.ok(it.$('reviewed').disabled);
  assert.ok(it.$('vtt').disabled);
  await it.film('a','new.webm',4);
  assert.equal(it.text('cue-status'),'0 saved');
  assert.equal(it.text('a-caption'),'');
});
