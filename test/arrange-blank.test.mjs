// Blank canvas and kept drafts (toolbar/arrange-blank.js, arrange-drafts.js):
// what a sketched page says to the inbox and the CLI once it has been through
// the real store, and what may come back from storage. Driven for real in
// test/arrange-blank-browser.test.mjs.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { STORE, ORIGIN, uniqueName, readNote, cleanup } from './_seed.mjs';
import { isProposal, saveNote } from '../toolbar/arrange.js';
import { blankNote, describeBlocks, fitBlock, isBlank, pageSize, readBlank, MAX_BLOCKS } from '../toolbar/arrange-blank.js';
import { createDrafts, doubts, packMove, readMove } from '../toolbar/arrange-drafts.js';
import { describeAnnotation, readingKey } from '../server/format.js';

const { handle } = await import('../server/store.js');
after(() => cleanup());
assert.ok(STORE);
const R = (x, y, width, height) => ({ x, y, width, height });
const block = (type, label, ...r) => ({ id: `${type}-${label}`, type, label, ...R(...r) });
const sketch = (extra = {}) => ({
  id: crypto.randomUUID(), page: '/', who: 'Ana', device: 'desktop', name: 'Pricing', why: '', intent: 'change', past: [], future: [],
  blocks: [block('card', 'Team', 480, 304, 320, 220), block('section', 'Hero', 0, 0, 1280, 280), block('card', 'Solo\nplan', 40, 304, 320, 220)], ...extra,
});
const memory = () => { const m = new Map(); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

test('a sketched page is one note whose words alone say what goes where', async () => {
  const name = uniqueName('blank');
  const post = async (rest, body, method = 'POST') => { const r = await handle(new Request(`http://127.0.0.1:55930/__ag/${rest}`, { method, headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify(body) }), name, rest); assert.ok(r.ok, String(r.status)); return r; };
  const session = await (await post('sessions', { url: `${ORIGIN}/` })).json();
  const note = blankNote({ d: sketch({ why: 'People ask for prices' }), view: { width: 1000, height: 800, name: 'tablet' }, url: `${ORIGIN}/` });
  const saved = await saveNote({ note, endpoint: '/__ag', submit: async (n) => (await post(`sessions/${session.id}/annotations`, n)).json(), request: (url, init) => post(url.replace('/__ag/', ''), JSON.parse(init.body), init.method) });
  const stored = await readNote(name, saved.id), { headline, rows } = describeAnnotation(stored), said = Object.fromEntries(rows);
  assert.equal(headline, 'NEW PAGE — sketch for a separate page');
  assert.equal(said.canvas, '1280×800');
  assert.equal(said.size, undefined);
  assert.ok(readingKey([{ ...stored, status: 'pending' }]).some(row => row.includes('Confirm its route')));
  assert.match(said.label, /“Pricing”\. A new page, not a change to this one\. desktop 1280×800, measured from its top left, 3 blocks: 1\. Section “Hero”, 1280×280 at x 0, y 0, full width; 2\. Card “Solo plan”, 320×220 at x 40, y 304, below 1; 3\. Card “Team”, 320×220 at x 480, y 304, right of 2$/);
  assert.equal(said.said, 'People ask for prices');
  assert.equal(said['dropped at'], undefined, 'it is not a place on this page');
  assert.match(stored.comment, /^New page “Pricing”, desktop 1280×800, 3 blocks: 1\. Section “Hero”/);
  // The numbers, in the layout fields every other move uses.
  assert.deepEqual([stored.layout.version, stored.layout.units, stored.layout.before, stored.layout.after], [1, 'css-px', null, R(0, 0, 1280, 800)]);
  assert.deepEqual(stored.layout.blocks.map((b) => [b.type, b.label, b.x, b.y]), [['section', 'Hero', 0, 0], ['card', 'Solo plan', 40, 304], ['card', 'Team', 480, 304]]);
  assert.ok(isBlank(stored)); assert.ok(isProposal(stored), 'nobody is asked to explain it again');
});

test('the fullest sketch still fits a note, uncut', () => {
  const blocks = Array.from({ length: MAX_BLOCKS }, (_, i) => block('section', `${i} `.padEnd(80, 'x'), 0, i * 190, 1280, 180));
  const note = blankNote({ d: sketch({ blocks }), url: ORIGIN });
  assert.ok(note.comment.length < 8 * 1024, String(note.comment.length)); assert.ok(JSON.stringify(note).length < 64 * 1024);
});

test('blocks stay on their page, and pulling one side leaves the other', () => {
  assert.deepEqual(fitBlock(R(-50, -20, 300, 100), 390), R(0, 0, 300, 100));
  assert.deepEqual(fitBlock(R(300, 10, 300, 100), 390), R(90, 10, 300, 100));
  assert.deepEqual(fitBlock(R(300, 10, 300, 100), 390, 'e'), R(300, 10, 90, 100));
  assert.deepEqual(fitBlock(R(-40, 10, 140, 100), 390, 'w'), R(0, 10, 100, 100));
  assert.equal(pageSize(sketch({ device: 'phone', blocks: [block('card', '', 0, 1000, 300, 200)] })).height, 1200);
  assert.deepEqual(describeBlocks(sketch({ blocks: [] })), []);
});

test('drafts are kept apart by project, page and reviewer, and a full browser says so', () => {
  const s = memory(), a = createDrafts({ project: '/one', storage: () => s }), b = createDrafts({ project: '/two', storage: () => s });
  assert.equal(a.write('move', '/', 'Ana', { n: 1 }), true);
  assert.deepEqual(a.read('move', '/', 'ana'), { n: 1 });
  for (const got of [b.read('move', '/', 'Ana'), a.read('move', '/x', 'Ana'), a.read('move', '/', 'Ben'), a.read('blank', '/', 'Ana')]) assert.equal(got, null);
  assert.ok([...s.m.keys()].every((k) => k.startsWith('sk-')), 'the loader sets these aside per project');
  s.m.set(a.keyFor('move', '/', 'Ana'), '{"v":99,"data":{}}'); assert.equal(a.read('move', '/', 'Ana'), null);
  s.m.set(a.keyFor('move', '/', 'Ana'), '{nope'); assert.equal(a.read('move', '/', 'Ana'), null);
  const full = createDrafts({ storage: () => { throw new Error('blocked'); } });
  assert.equal(full.write('move', '/', 'Ana', {}), false); assert.equal(full.read('move', '/', 'Ana'), null); full.drop('move', '/', 'Ana');
});

test('what storage holds is checked before it is a draft', () => {
  const move = { id: 'm', kind: 'rearrange', base: R(0, 0, 10, 10), offset: R(5, 0, 0, 0), selector: '#a', tag: 'section', label: 'A', words: 'A', why: 'w', intent: 'fix', past: [R(0, 0, 0, 0), 'bad'], future: null };
  const read = (m) => readMove(m, ['card'], ['change', 'fix']);
  const round = read(JSON.parse(JSON.stringify(packMove({ ...move, future: [], el: {} }, 1280))));
  assert.deepEqual([round.offset, round.intent, round.past, round.future, round.width, 'el' in round], [R(5, 0, 0, 0), 'fix', [R(0, 0, 0, 0)], [], 1280, false]);
  for (const bad of [null, {}, { ...move, base: { x: 'a' } }, { ...move, kind: 'edit' }, { ...move, selector: undefined }, { ...move, kind: 'placement', piece: 'rocket' }]) assert.equal(read(bad), null);
  const good = readBlank(JSON.parse(JSON.stringify(sketch({ why: 'w' }))));
  assert.equal(good.blocks.length, 3); assert.equal(good.why, 'w');
  for (const bad of [null, {}, sketch({ device: 'watch' }), sketch({ blocks: [{ type: 'card' }] }), sketch({ blocks: [block('rocket', '', 0, 0, 9, 9)] })]) assert.equal(readBlank(bad), null);
});

test('a kept move is only put back when it still means the same element', () => {
  const saved = { kind: 'rearrange', tag: 'section', words: 'FAQ', fixed: false, width: 1280 }, same = { tag: 'section', words: 'FAQ', fixed: false };
  assert.equal(doubts(saved, same, 1280), ''); assert.equal(doubts(saved, same, 1265), '');
  assert.match(doubts(saved, null, 1280), /not on this page/);
  for (const other of [{ ...same, words: 'Terms' }, { ...same, tag: 'div' }, { ...same, fixed: true }, { ...same, nth: { index: 2, of: 3 } }]) assert.match(doubts(saved, other, 1280), /looks different/);
  assert.match(doubts(saved, same, 390), /1280px wide, and this one is 390px/);
  assert.match(doubts({ kind: 'placement', width: 1280 }, null, 390), /1280px/);
});
