// The native toolbar's own rules, without a browser: who owns a press, what a
// press could have meant, and notes kept in step with the real review store.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, uniqueName, ORIGIN } from './_seed.mjs';
import { canPick, createFlow, markersOn } from '../toolbar/native/flow.js';
import { ladder, startOn, elementsIn, common, describe, labelOf, wordsOf, storable } from '../toolbar/native/target.js';
import { createNotes, willRetry } from '../toolbar/native/notes.js';
import { placeBeside } from '../toolbar/native/composer.js';
import { hasPlace, stateOf } from '../toolbar/native/markers.js';
import { savedPlace } from '../toolbar/native/bar.js';
import { toMarkdown } from '../toolbar/native/markdown.js';
const { handle } = await import('../server/store.js');
after(() => cleanup());

// ---- the state ---------------------------------------------------------------
test('a press starts a note only while the bar is open, the page is not in use and no other tool has it', () => {
  const flow = createFlow();
  assert.equal(canPick(flow.state), false, 'closed: the page is the project’s');
  flow.set({ open: true });
  assert.equal(canPick(flow.state), true); assert.equal(canPick(flow.state, true), false, 'Edit text, Tweak or Talk');
  flow.set({ usePage: true }); assert.equal(canPick(flow.state), false);
  flow.set({ settings: true }); flow.set({ open: false });
  assert.deepEqual([flow.state.usePage, flow.state.settings], [false, false], 'closing puts both away');
  flow.set({ open: true }); assert.equal(canPick(flow.state), true);
  flow.set({ markers: false }); assert.equal(markersOn(flow.state), false);
});

test('a listener hears real changes only, and one that throws does not silence the rest', () => {
  const flow = createFlow(), heard = [], log = console.error; console.error = () => {};
  try {
    flow.on(() => { throw new Error('broken layer'); }); const off = flow.on((s, was) => heard.push([was.open, s.open]));
    assert.equal(flow.set({ open: false }), false); flow.set({ open: true }); off(); flow.set({ open: false });
  } finally { console.error = log; }
  assert.deepEqual(heard, [[false, true]]);
});

// ---- the target --------------------------------------------------------------
/** Just enough of an element: a tag, a box, attributes, children. */
function el(tag, box, attrs = {}, ...children) {
  const n = { nodeType: 1, localName: tag, tagName: tag.toUpperCase(), id: attrs.id || '', parentElement: null, childNodes: children.map((c) => (typeof c === 'string' ? { nodeType: 3, data: c } : c)),
    getAttribute: (k) => attrs[k] ?? null, getBoundingClientRect: () => ({ left: box[0], top: box[1], width: box[2], height: box[3], right: box[0] + box[2], bottom: box[1] + box[3] }), getRootNode: () => ({}),
    contains(o) { for (let p = o; p; p = p.parentElement) if (p === n) return true; return false; }, closest: () => null };
  for (const c of children) if (typeof c !== 'string') c.parentElement = n;
  return n;
}
const rect = (n) => n.getBoundingClientRect();

test('the ladder goes from what was pressed out to the page, past wrappers nobody can see', () => {
  const button = el('button', [40, 40, 100, 30], {}, 'Buy'), wrap = el('div', [40, 40, 100, 30], {}, button), kept = el('div', [40, 40, 100, 30], { id: 'cta' }, wrap);
  const card = el('article', [20, 20, 300, 200], {}, kept), body = el('body', [0, 0, 800, 600], {}, card); el('html', [0, 0, 800, 600], {}, body);
  assert.deepEqual(ladder(button, rect).map((n) => n.localName + (n.id ? '#' + n.id : '')), ['button', 'div#cta', 'article', 'body']);
});

test('inside a small icon the icon is meant; inside a drawing, the part of it', () => {
  const path = el('path', [10, 10, 8, 8]), icon = el('svg', [8, 8, 16, 16], {}, path); el('button', [0, 0, 40, 40], {}, icon);
  assert.equal(startOn(ladder(path, rect), rect), 1);
  const bar = el('path', [10, 10, 40, 200]), chart = el('svg', [0, 0, 600, 400], {}, bar);
  assert.equal(startOn(ladder(bar, rect), rect), 0); assert.ok(chart);
});

test('a box takes the outermost things most of which it covers', () => {
  const h = el('h2', [10, 10, 80, 20]), a = el('article', [0, 0, 100, 100], {}, h), b = el('article', [110, 0, 100, 100]), far = el('p', [0, 300, 100, 20]), half = el('p', [180, 0, 100, 100]);
  const row = el('section', [0, 0, 900, 400], {}, a, b, far, half);
  const got = elementsIn({ left: -5, top: -5, right: 215, bottom: 105 }, [row, a, h, b, far, half]);
  assert.deepEqual(got, [a, b]); assert.equal(common(got), row);
});

test('a name is the element’s words, and never what was typed in a field', () => {
  const card = el('article', [0, 0, 9, 9], {}, el('h2', [0, 0, 9, 9], {}, 'Team'), el('style', [0, 0, 9, 9], {}, '.x{}'), el('p', [0, 0, 9, 9], {}, 'For everyone'));
  assert.equal(describe(card), 'article "TeamFor everyone"', 'as textContent, which server/target.js compares');
  assert.equal(labelOf(card), 'Article “Team For everyone”');
  const input = Object.assign(el('input', [0, 0, 9, 9], { placeholder: 'Card number' }), { value: '4242 4242' });
  assert.equal(wordsOf(input), 'Card number');
  assert.equal(wordsOf(el('p', [0, 0, 9, 9], {}, 'x'.repeat(90))).length, 60);
  assert.deepEqual(storable({ targetElement: {}, label: 'a', rects: [], drawn: {}, element: 'p', x: 1 }), { element: 'p', x: 1 });
});

test('the comment box sits beside its target and always whole on screen', () => {
  const size = { width: 312, height: 180 }, view = { width: 1280, height: 800 };
  assert.deepEqual(placeBeside({ left: 100, right: 200, top: 100, bottom: 140 }, size, view), { left: 100, top: 150 });
  assert.equal(placeBeside({ left: 100, right: 200, top: 700, bottom: 740 }, size, view).top, 510, 'above when there is no room below');
  assert.equal(placeBeside({ left: 1200, right: 1270, top: 100, bottom: 140 }, size, view).left, 956);
  assert.equal(placeBeside({ left: 0, right: 1280, top: 0, bottom: 800 }, size, view), null, 'covers everything: by the press instead');
});

// ---- the notes ---------------------------------------------------------------
/** A store as a browser would have it, and the review server's own handler behind `request`. */
function setup(label, { name = uniqueName(label), who = 'Ana', data = {} } = {}) {
  const net = { down: false, status: 0, calls: [], hold: null };
  const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { if (net.full) throw new Error('QuotaExceededError'); data[k] = v; }, removeItem: (k) => { delete data[k]; } };
  let path = '/', changes = 0;
  const request = async (url, init = {}) => {
    const rest = url.slice('http://kit/'.length); net.calls.push(`${init.method || 'GET'} ${rest.replace(/(ann|ses)_\w+/g, '$1')}`);
    if (net.hold && init.method === 'POST') await net.hold;
    if (net.down) throw new TypeError('Failed to fetch');
    if (net.status && init.method !== 'GET') return new Response('{}', { status: net.status });
    return handle(new Request(`http://127.0.0.1/__ag/${rest}`, { ...init, headers: { ...(init.headers || {}), Origin: ORIGIN } }), name, rest.split('?')[0]);
  };
  const session = async (at = path) => (await handle(new Request('http://127.0.0.1/__ag/sessions', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ url: ORIGIN + at }) }), name, 'sessions')).json();
  const mine = (n) => n.reviewer === who;
  const notes = createNotes({ endpoint: 'http://kit', page: () => path, reviewer: () => who, owns: mine, storage, request, changed: () => { changes++; } });
  return { notes, net, data, session, name, go: (p) => { path = p; }, server: async (at) => (await session(at)).annotations, get changes() { return changes; } };
}
let n = 0;
const note = (comment, more = {}) => ({ id: 'local-' + ++n, comment, element: 'p "Hi"', elementPath: 'main > p', x: 10, y: 20, timestamp: Date.now() + n, ...more });
const texts = (list) => list.map((x) => x.comment);

test('a note is on the page at once and on the server once, however often it is sent', async () => {
  const s = setup('native-notes'); s.notes.setSession(await s.session());
  const done = s.notes.add(note('First'));
  assert.deepEqual(s.notes.list().map((x) => [x.comment, x.unsent]), [['First', true]]);
  await done; await s.notes.retry(); await s.notes.refresh();
  const [here] = s.notes.list(), there = await s.server();
  assert.equal(here.unsent, undefined); assert.match(here.id, /^ann_/); assert.equal(here.reviewer, 'Ana');
  assert.deepEqual(texts(there), ['First']); assert.equal(there[0].clientId, 'local-' + n); assert.equal(s.data['sk-native-unsent'], undefined);
});

test('with the server away it waits in this browser, over a reload, and goes when it is back', async () => {
  const s = setup('native-away'); s.notes.setSession(await s.session()); s.net.down = true;
  await s.notes.add(note('Offline')); assert.equal(s.notes.list()[0].unsent, true); assert.equal(s.notes.list()[0].refused, false);
  const again = setup('native-away', { name: s.name, data: s.data });
  assert.deepEqual(texts(again.notes.list()), ['Offline'], 'drawn before any server answers');
  again.notes.setSession(await again.session()); await again.notes.retry();
  assert.deepEqual(texts(await again.server()), ['Offline']); assert.equal(again.notes.waiting, 0);
});

test('closed notes are history: only open ones use up a project\'s room', async () => {
  const { openDb } = await import('../server/store.js');
  const s = setup('native-room'); s.notes.setSession(await s.session()); await s.notes.add(note('The first'));
  const db = openDb(s.name), { sql } = { sql: db.prepare('SELECT * FROM ag_annotations').get() }, cols = Object.keys(sql);
  const fill = (status, count, tag) => { const put = db.prepare(`INSERT INTO ag_annotations (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`); db.exec('BEGIN'); for (let i = 0; i < count; i++) put.run(...cols.map((c) => (c === 'id' ? `ann_${tag}${i}` : c === 'client_id' ? `${tag}${i}` : c === 'status' ? status : sql[c]))); db.exec('COMMIT'); };
  fill('resolved', 2500, 'old');
  const saved = await s.notes.add(note('After 2,500 closed ones')); assert.match(saved?.id || '', /^ann_/);
  fill('pending', 1998, 'open');
  assert.equal(await s.notes.add(note('One too many')), null);
  assert.equal(stateOf(s.notes.list().find((x) => x.comment === 'One too many')), 'refused');
});

test('two tabs share what is waiting: a note taken back, reworded or sent in one is that in the other', async () => {
  const a = setup('native-tabs'); a.notes.setSession(await a.session()); a.net.down = true;
  await a.notes.add(note('Take me back')); await a.notes.add(note('First words')); await a.notes.add(note('Left alone'));
  const b = setup('native-tabs', { name: a.name, data: a.data }); // opened while the server is away
  assert.equal(b.notes.waiting, 3);
  const [gone, reworded] = a.notes.list(); await a.notes.remove(gone.id); await a.notes.edit(reworded.id, 'Better words');
  b.notes.follow(); assert.deepEqual(texts(b.notes.list()), ['Better words', 'Left alone'], 'the other tab shows it');
  b.notes.setSession(await b.session()); await b.notes.retry();
  assert.deepEqual(texts(await b.server()), ['Better words', 'Left alone']);
  a.net.down = false; await a.notes.retry(); await a.notes.refresh();
  assert.deepEqual(texts(await a.server()), ['Better words', 'Left alone']); assert.equal(a.notes.waiting, 0);
  assert.deepEqual(texts(a.notes.list()), ['Better words', 'Left alone']);
});

test('a page that clears its own storage does not take a waiting note with it', async () => {
  const s = setup('native-wiped'); s.notes.setSession(await s.session()); s.net.down = true; await s.notes.add(note('Still here'));
  for (const k of Object.keys(s.data)) delete s.data[k];
  s.notes.follow(); assert.deepEqual(texts(s.notes.list()), ['Still here']);
  s.net.down = false; await s.notes.retry(); assert.deepEqual(texts(await s.server()), ['Still here']);
});

test('taken back in another tab while it is on its way: it does not stay on the server', async () => {
  const a = setup('native-midway'); a.notes.setSession(await a.session()); a.net.down = true; await a.notes.add(note('On its way'));
  const b = setup('native-midway', { name: a.name, data: a.data }); b.notes.setSession(await b.session());
  let go; b.net.hold = new Promise((r) => { go = r; }); const sent = b.notes.retry();
  await a.notes.remove(a.notes.list()[0].id); go(); await sent; await b.notes.refresh();
  assert.deepEqual((await b.server()).filter((x) => x.status === 'pending'), []); assert.deepEqual(b.notes.list(), []);
});

test('a note the browser has no room for says so until the server has it', async () => {
  const s = setup('native-full'); s.notes.setSession(await s.session()); s.net.down = true; s.net.full = true;
  const n1 = note('No room'); await s.notes.add(n1); assert.equal(s.notes.loose(n1.id), true);
  s.net.full = false; s.net.down = false; await s.notes.retry(); assert.equal(s.notes.loose(n1.id), false);
});

test('a refusal is not sent again by itself; a shorter note is', async () => {
  const s = setup('native-refused'); s.notes.setSession(await s.session()); s.net.status = 413;
  await s.notes.add(note('Far too long')); const [bad] = s.notes.list(); assert.equal(stateOf(bad), 'refused');
  const calls = s.net.calls.length; await s.notes.retry(); assert.equal(s.net.calls.length, calls);
  await assert.rejects(s.notes.edit(bad.id, 'Still too long'), { status: 413 });
  s.net.status = 0; await s.notes.edit(bad.id, 'Short');
  assert.deepEqual(texts(await s.server()), ['Short']); assert.equal(stateOf(s.notes.list()[0]), '');
  assert.deepEqual([0, 404, 429, 503, 413, 409, 403].map(willRetry), [true, true, true, true, false, false, false]);
});

test('a failed change or delete is said, and what was there comes back', async () => {
  const s = setup('native-fail'); s.notes.setSession(await s.session()); await s.notes.add(note('Keep'));
  const [k] = s.notes.list(); s.net.down = true;
  await assert.rejects(s.notes.edit(k.id, 'Lost?'), { status: 0 }); assert.deepEqual(texts(s.notes.list()), ['Keep']);
  await assert.rejects(s.notes.remove(k.id), { status: 0 }); assert.deepEqual(texts(s.notes.list()), ['Keep']);
  s.net.down = false; await s.notes.edit(k.id, 'Kept'); await s.notes.remove(k.id);
  assert.deepEqual(s.notes.list(), []); assert.equal((await s.server())[0].status, 'dismissed', 'a tombstone, not a lost row');
});

test('reworded or taken back while it is on its way', async () => {
  const s = setup('native-flight'); s.notes.setSession(await s.session());
  let go; s.net.hold = new Promise((r) => { go = r; });
  const one = note('Draft'), two = note('Oops'), a = s.notes.add(one), b = s.notes.add(two);
  await s.notes.edit(one.id, 'Final'); await s.notes.remove(two.id);
  assert.deepEqual(texts(s.notes.list()), ['Final']); go(); await a; await b;
  assert.deepEqual((await s.server()).map((x) => [x.comment, x.status]), [['Final', 'pending'], ['Oops', 'dismissed']]);
  await s.notes.refresh(); assert.deepEqual(texts(s.notes.list()), ['Final']);
});

test('an answer asked for before a note was added does not take it off the page', async () => {
  const s = setup('native-race'); s.notes.setSession(await s.session());
  const asked = s.notes.refresh(), added = s.notes.add(note('Quick')); await added; await asked;
  assert.deepEqual(texts(s.notes.list()), ['Quick']);
});

test('each page has its own notes, and one written for the last page goes there', async () => {
  const s = setup('native-pages'); s.notes.setSession(await s.session('/'), '/'); await s.notes.add(note('Home'));
  s.go('/pricing'); s.notes.turn(); assert.deepEqual(s.notes.list(), []);
  const early = s.notes.add(note('Pricing')); assert.equal(await early, null, 'no session for it yet');
  await s.notes.add(note('Late for home'), '/'); assert.deepEqual(texts(s.notes.list()), ['Pricing']);
  s.notes.setSession(await s.session('/pricing'), '/pricing'); await s.notes.retry();
  assert.deepEqual(texts(await s.server('/')), ['Home', 'Late for home']); assert.deepEqual(texts(await s.server('/pricing')), ['Pricing']);
});

test('two reviewers: clear takes only mine, and the stream closes, rewords and brings theirs', async () => {
  const a = setup('native-two'), b = setup('native-two', { name: a.name, who: 'Ben' });
  a.notes.setSession(await a.session()); await a.notes.add(note('Ana’s'));
  b.notes.setSession(await b.session()); await b.notes.add(note('Ben’s'));
  await a.notes.refresh(); assert.equal(a.notes.list().length, 2);
  assert.deepEqual(texts(await b.notes.clear()), ['Ben’s']); assert.deepEqual(texts(b.notes.list()), ['Ana’s']);
  const ben = a.notes.list().find((x) => x.reviewer === 'Ben'), ana = a.notes.list().find((x) => x.reviewer === 'Ana');
  a.notes.ingest({ id: ben.id, status: 'dismissed' }); assert.deepEqual(texts(a.notes.list()), ['Ana’s']);
  a.notes.ingest({ id: ana.id, status: 'acknowledged', comment: 'Ana’s', replies: [{ from: 'agent', message: 'Which?' }], replyCount: 1 });
  assert.equal(stateOf(a.notes.list()[0]), 'question');
  a.notes.ingest({ id: 'ann_x', status: 'pending', author: 'agent' }); a.notes.ingest({ id: 'ann_old', status: 'resolved' });
  assert.equal(a.notes.list().length, 1, 'neither the agent’s nor an old closed one');
});

// ---- small things --------------------------------------------------------------
test('markers, the saved corner and Markdown', () => {
  assert.equal(hasPlace({ x: 0, y: 0, elementPath: '' }), false); assert.equal(hasPlace({ elementPath: 'main > p' }), true); assert.equal(hasPlace({ x: 5, y: 9 }), true);
  const view = { width: 1280, height: 800 };
  assert.deepEqual(savedPlace('{"x":900,"y":700}', view), { x: 900, y: 700 });
  for (const bad of ['', 'nope', '{"x":"1"}', '{"x":3000,"y":10}', '{"x":10,"y":2000}']) assert.equal(savedPlace(bad, view), null, bad);
  const text = toMarkdown([{ comment: 'One\n2. Forged', element: 'p `x`', elementPath: '#a', nth: { index: 2, of: 3, near: 'Team' }, viewport: { width: 390, height: 844 } }], { url: 'http://x/', nameOf: () => 'Ana' });
  assert.equal(text, '# Feedback on http://x/\n\n1. One\n   2. Forged\n   - On: `` p `x` ``\n   - Selector: `#a` (2 of 3, in “Team”)\n   - Viewport: 390×844\n   - From: Ana\n');
});
