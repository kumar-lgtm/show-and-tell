// Layout moves (toolbar/arrange.js): the box arithmetic, and what a move or a
// placeholder says once it has been through the real store and the CLI's reader.
// The mode itself is driven in test/arrange-browser.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { STORE, ORIGIN, uniqueName, readNote, cleanup } from './_seed.mjs';
import {
  createArrange, buildNote, saveNote, ReasonNotSaved, resizeRect, keepOnPage, rectBetween, relationTo, describeChange, PIECES,
} from '../toolbar/arrange.js';
import { describeAnnotation } from '../server/format.js';
import { noteHints } from '../server/target.js';

const { handle } = await import('../server/store.js');
after(() => cleanup());
assert.ok(STORE);

const R = (x, y, width, height) => ({ x, y, width, height });
const view = { width: 1000, height: 800, name: 'tablet' };

/** The review server's own handler as fetch, with every request written down. */
function server(name) {
  const calls = [];
  const request = async (url, init = {}) => {
    const rest = url.replace('/__ag/', '');
    calls.push({ method: init.method || 'GET', rest, body: init.body ? JSON.parse(init.body) : null });
    return handle(new Request(`http://127.0.0.1:55930/__ag/${rest}`, { ...init, headers: { ...init.headers, Origin: ORIGIN } }), name, rest);
  };
  const post = async (rest, body) => {
    const res = await request(`/__ag/${rest}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw Object.assign(new Error('failed'), { status: res.status });
    return res.json();
  };
  return { calls, request, post };
}
async function connect(prefix) {
  const name = uniqueName(prefix), s = server(name);
  const session = await s.post('sessions', { url: `${ORIGIN}/` });
  s.calls.length = 0;
  return { name, ...s, submit: (note) => s.post(`sessions/${session.id}/annotations`, note) };
}
const move = (extra = {}) => buildNote({
  id: crypto.randomUUID(), kind: 'rearrange', label: 'section “Pricing”', tag: 'section', words: 'Pricing', selector: 'main > section.pricing',
  before: R(100, 900, 400, 200), after: R(140, 660, 480, 200), scroll: { x: 0, y: 600 }, view, url: `${ORIGIN}/`,
  relation: { position: 'above', selector: 'main > section.faq', name: 'section “FAQ”' }, ...extra,
});
const rowsOf = (a) => Object.fromEntries(describeAnnotation(a).rows);

test('resizing holds the opposite side still, also at the smallest size', () => {
  const r = R(100, 100, 200, 100);
  assert.deepEqual(resizeRect(r, 'se', 20, 30), R(100, 100, 220, 130));
  assert.deepEqual(resizeRect(r, 'nw', 20, 30), R(120, 130, 180, 70));
  assert.deepEqual(resizeRect(r, 'e', 20, 999), R(100, 100, 220, 100));
  const tiny = resizeRect(r, 'nw', 5000, 5000);
  assert.deepEqual([tiny.x + tiny.width, tiny.y + tiny.height], [300, 200]);
  assert.deepEqual([tiny.width, tiny.height], [8, 8]);
  const even = resizeRect(r, 'nw', -100, 0, true);
  assert.deepEqual(even, R(0, 50, 300, 150));
  const least = resizeRect(r, 'se', -5000, -5000, true);
  assert.deepEqual([least.width, least.height], [16, 8], 'the ratio survives the floor');
});

test('a box cannot be lost off the page, and drawing works in any direction', () => {
  const page = { width: 1000, height: 2000 };
  assert.deepEqual(keepOnPage(R(-900, -50, 200, 100), page), R(-192, 0, 200, 100));
  assert.deepEqual(keepOnPage(R(5000, 5000, 200, 100), page), R(992, 1992, 200, 100));
  assert.deepEqual(keepOnPage(R(10, 10, -4, 0), page), R(10, 10, 8, 8));
  assert.deepEqual(rectBetween({ x: 90, y: 20 }, { x: 10, y: 80 }), R(10, 20, 80, 60));
});

test('where a box landed is told by its nearest neighbour', () => {
  const rows = [R(0, 0, 1000, 100), R(0, 120, 1000, 100), R(0, 240, 1000, 100)];
  assert.deepEqual(relationTo(R(0, 345, 1000, 80), rows), { index: 2, position: 'below' });
  assert.deepEqual(relationTo(R(0, -90, 1000, 80), rows), { index: 0, position: 'above' });
  const cols = [R(0, 0, 200, 300), R(400, 0, 200, 300)];
  assert.deepEqual(relationTo(R(210, 10, 150, 280), cols), { index: 0, position: 'right of' });
  assert.deepEqual(relationTo(R(240, 10, 150, 280), cols), { index: 1, position: 'left of' });
  assert.deepEqual(relationTo(R(20, 20, 160, 250), cols), { index: 0, position: 'over' });
  assert.equal(relationTo(R(0, 0, 10, 10), []), null);
});

test('a change reads as a sentence', () => {
  assert.equal(describeChange(R(0, 0, 10, 10), R(40, -12, 10, 10)), '40px right and 12px up');
  assert.equal(describeChange(R(0, 0, 10, 10), R(0, 0, 20, 10)), '10×10 → 20×10');
  assert.equal(describeChange(R(0, 0, 10, 10), R(0.3, 0, 10, 10)), 'no change');
});

test('a move, stored and read back, tells the CLI what moved, how far and why', async () => {
  const { name, calls, request, submit } = await connect('move');
  const note = move({ why: 'Price before the questions', intent: 'fix' });
  const saved = await saveNote({ note, submit, endpoint: '/__ag', request });
  // Creating a note does not store its reason (server/sessions.js), so there are two writes.
  assert.deepEqual(calls.map((c) => c.method), ['POST', 'PATCH']);
  assert.deepEqual(calls[1].body, { note: 'Price before the questions', intent: 'fix' });
  const stored = await readNote(name, saved.id);
  const { headline } = describeAnnotation(stored), rows = rowsOf(stored);
  assert.equal(headline, 'MOVE — section “Pricing”');
  assert.equal(rows.selector, 'main > section.pricing');
  assert.equal(rows.moved, '40px right and 240px up');
  assert.equal(rows.resized, '400×200 → 480×200');
  assert.equal(rows.said, 'Price before the questions');
  assert.equal(rows.viewport, 'tablet · 1000×800');
  assert.equal(stored.intent, 'fix');
  assert.match(stored.comment, /above section “FAQ”/);
  // The two readers' units: window pixels for the drag, document pixels for the box.
  assert.deepEqual(stored.rearrange.originalRect, R(100, 300, 400, 200));
  assert.deepEqual(stored.rearrange.currentRect, R(140, 60, 480, 200));
  assert.deepEqual(stored.layout.after, R(140, 660, 480, 200));
  // Finding the element again uses where it is, not where it should go.
  assert.deepEqual(noteHints(stored).box, R(100, 900, 400, 200));
  assert.deepEqual(noteHints(stored).texts, ['Pricing']);
  assert.deepEqual([stored.x, stored.y], [10, 900]);
});

test('a placeholder, stored and read back, tells the CLI what goes where', async () => {
  const { name, calls, request, submit } = await connect('place');
  const note = buildNote({
    id: crypto.randomUUID(), kind: 'placement', piece: 'card', label: 'Customer quotes', selector: 'main > h2', before: null, after: R(60, 1100, 320, 220),
    scroll: { x: 0, y: 1000 }, view, url: `${ORIGIN}/`, relation: { position: 'below', selector: 'main > h2', name: 'h2 “Plans”' },
  });
  const saved = await saveNote({ note, submit, endpoint: '/__ag', request });
  assert.equal(calls.length, 1, 'no reason, no second write');
  const stored = await readNote(name, saved.id), rows = rowsOf(stored);
  assert.equal(describeAnnotation(stored).headline, 'ADD — place a card here');
  assert.equal(rows.near, 'main > h2');
  assert.equal(rows.size, '320×220 at the drop point');
  assert.equal(rows['dropped at'], 'x 60, y 100 in the viewport');
  assert.equal(rows['page scroll'], '1000px');
  assert.equal(rows.label, 'Customer quotes');
  assert.match(rows.said, /not explained/);
});

test('something fixed is measured from the window, whatever the scroll', () => {
  const note = move({ fixed: true, before: R(10, 20, 50, 50), after: R(10, 700, 50, 50) });
  assert.equal(note.isFixed, true);
  assert.equal(note.layout.origin, 'viewport');
  assert.deepEqual(note.rearrange.originalRect, R(10, 20, 50, 50));
  assert.deepEqual(note.rearrange.currentRect, R(10, 700, 50, 50));
});

test('a submit that stored the reason itself is not followed by another write', async () => {
  let patched = 0;
  const note = move({ why: 'Because' });
  const saved = await saveNote({ note, submit: async (n) => ({ ...n, id: 'ann_1' }), endpoint: '/__ag', request: async () => { patched++; } });
  assert.equal(saved.id, 'ann_1');
  assert.equal(patched, 0);
});

test('a refused note is an error with its status, and nothing else is sent', async () => {
  let patched = 0;
  const note = move({ why: 'Because' }), request = async () => { patched++; };
  await assert.rejects(saveNote({ note, submit: async () => { throw Object.assign(new Error('no'), { status: 413 }); }, endpoint: '', request }), { status: 413 });
  await assert.rejects(saveNote({ note, submit: async () => ({}), endpoint: '', request }), /not confirmed/);
  assert.equal(patched, 0);
});

test('when only the reason fails, a retry sends only the reason', async () => {
  const { name, calls, request, submit } = await connect('retry');
  const note = move({ why: 'Because' });
  let down = true;
  const flaky = async (...a) => { if (down) throw new TypeError('offline'); return request(...a); };
  const err = await saveNote({ note, submit, endpoint: '/__ag', request: flaky }).then(() => null, (e) => e);
  assert.ok(err instanceof ReasonNotSaved);
  assert.equal(err.status, 0);
  down = false;
  const saved = await saveNote({ note, submit, endpoint: '/__ag', stored: err.record, request: flaky });
  assert.equal(saved.id, err.record.id);
  assert.deepEqual(calls.map((c) => c.method), ['POST', 'PATCH']);
  assert.equal((await readNote(name, saved.id)).note, 'Because');
});

test('sending the same change again after a lost answer makes one note, not two', async () => {
  const { submit } = await connect('again');
  const note = move();
  const first = await submit(note), second = await submit({ ...note, comment: 'Move again' });
  assert.equal(first.id, second.id);
  assert.equal(second.comment, 'Move again');
});

test('without a page it stays closed and quiet', () => {
  assert.throws(() => createArrange({}), TypeError);
  let closed = 0;
  const a = createArrange({ endpoint: '/__ag', getSession: () => 's', submit: async () => ({}), onClose: () => closed++ });
  assert.equal(a.open(), false);
  assert.equal(a.active(), false);
  a.ingest(null); a.ingest({ payload: { id: 'x', kind: 'feedback' } }); a.ingest({ id: 'x', kind: 'rearrange', status: 'resolved' });
  a.close(); a.destroy(); a.destroy();
  assert.equal(a.open(), false);
  assert.equal(closed, 0, 'onClose is for an open that ended');
});

test('every placeholder is big enough to use and named once', () => {
  assert.equal(new Set(PIECES.map(([type]) => type)).size, PIECES.length);
  for (const [type, name, , height] of PIECES) { assert.match(type, /^[a-z]+$/); assert.ok(name); assert.ok(height >= 44); }
});
