// Comments an earlier toolbar could not send, taken over after an upgrade:
// the real notes and the real review store, with only the browser faked.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, uniqueName, ORIGIN } from './_seed.mjs';
import { createNotes } from '../toolbar/native/notes.js';
const { handle, database } = await import('../server/store.js');
const { agentUpdateAnnotation } = await import('../server/sessions.js');
after(() => cleanup());

const OLD = 'feedback-annotations-', QUEUE = 'sk-native-unsent';
const record = (more = {}) => ({ id: '1798660122778', x: 9.19, y: 210, comment: 'Keep this unsent note', element: 'button "Keep"', elementPath: '#early > button',
  timestamp: 1798660122778, boundingBox: { x: 75, y: 197, width: 57, height: 27 }, reviewContext: { touch: false }, ...more });
const texts = (list) => list.map((x) => x.comment);

/** Until nothing is on its way, twice over: an answer can start the next request. */
const idle = async (net) => { for (let quiet = 0; quiet < 2;) { await new Promise((r) => setTimeout(r, 2)); quiet = net.flying ? 0 : quiet + 1; } };

/** One tab. Pass the same `data` and `name` for a reload, `before` to act ahead of a storage write. */
function open({ data = {}, name = uniqueName('legacy'), who = 'Ana', path = '/', down = false, before = () => {} } = {}) {
  const net = { down, lose: false, posts: [], flying: 0 };
  const storage = { getItem: (k) => data[k] ?? null, setItem: (k, v) => { before(k, v); data[k] = v; }, removeItem: (k) => { before(k, null); delete data[k]; } };
  const send = (rest, init = {}) => handle(new Request(`http://127.0.0.1/__ag/${rest}`, { ...init, headers: { 'Content-Type': 'application/json', Origin: ORIGIN } }), name, rest.split('?')[0]);
  const request = async (url, init) => { net.flying++; try { return await reach(url, init); } finally { net.flying--; } };
  const reach = async (url, init) => {
    if (init.method === 'POST') net.posts.push(JSON.parse(init.body));
    if (net.down) throw new TypeError('Failed to fetch');
    const answer = await send(url.slice('http://kit/'.length), init);
    if (net.lose) throw new TypeError('Connection lost');
    return answer;
  };
  const session = async (at = path) => (await send('sessions', { method: 'POST', body: JSON.stringify({ url: ORIGIN + at }) })).json();
  const notes = createNotes({ endpoint: 'http://kit', page: () => path, reviewer: () => who, owns: (n) => n.reviewer === who, storage, request });
  return { notes, net, data, name, session, go: (p) => { path = p; }, connect: async () => { notes.setSession(await session(path), path); await notes.retry(); await idle(net); },
    server: async (at) => (await session(at)).annotations, old: (page = '/') => JSON.parse(data[OLD + page] || '[]') };
}

test('a stranded comment is shown on load, waits through a failed retry and a reload, and is sent once', async () => {
  const data = { [OLD + '/']: JSON.stringify([record()]) }, a = open({ data, down: true });
  assert.deepEqual(a.notes.list().map((n) => [n.id, n.comment, n.unsent]), [['1798660122778', 'Keep this unsent note', true]]);
  assert.equal(data[OLD + '/'], undefined, 'moved, not copied'); assert.equal(JSON.parse(data[QUEUE]).length, 1);
  await a.connect(); assert.equal(a.notes.waiting, 1); assert.ok(a.net.posts.length);
  const b = open({ data, name: a.name }); await b.connect(); await b.notes.retry();
  const rows = await b.server(); assert.equal(rows.length, 1);
  const { clientId, comment, element, elementPath, x, y, boundingBox, reviewer, kind } = rows[0], was = record();
  assert.deepEqual({ clientId, comment, element, elementPath, x, y, boundingBox, reviewer, kind },
    { clientId: was.id, comment: was.comment, element: was.element, elementPath: was.elementPath, x: was.x, y: was.y, boundingBox: was.boundingBox, reviewer: 'Ana', kind: 'feedback' });
  assert.deepEqual(b.net.posts[0].reviewContext, was.reviewContext); assert.equal(data[QUEUE], undefined);
  const c = open({ data, name: a.name }); await c.connect(); assert.equal(c.net.posts.length, 0); assert.equal(c.notes.list().length, 1);
});

test('only this page and this reviewer; sent, closed and agent notes stay where they are', async () => {
  const stay = [record({ id: '2', reviewer: 'Ben' }), record({ id: '3', _syncedTo: 'ses_1' }), record({ id: 'ann_4' }), record({ id: '5', status: 'resolved' }), record({ id: '6', status: 'dismissed' }),
    record({ id: '7', author: 'agent' }), record({ id: '8', url: ORIGIN + '/pricing' }), record({ id: '9', kind: 'placement' })];
  const other = JSON.stringify([record({ id: '10', comment: 'Pricing' })]), parked = JSON.stringify({ [OLD + '/']: JSON.stringify([record({ id: '11' })]) });
  const s = open({ data: { [OLD + '/']: JSON.stringify([stay[0], record({ url: ORIGIN + '/', reviewer: 'Ana', status: 'pending' }), ...stay.slice(1)]), [OLD + '/pricing']: other, 'sk-dev-stash:else': parked } });
  await s.connect();
  assert.deepEqual((await s.server()).map((n) => n.clientId), ['1798660122778']); assert.deepEqual(s.old(), stay);
  assert.equal(s.data[OLD + '/pricing'], other); assert.equal(s.data['sk-dev-stash:else'], parked);
});

test('a route change takes that page’s comments to that page, also on one seen before', async () => {
  const s = open({ data: { [OLD + '/pricing']: JSON.stringify([record({ comment: 'Pricing' })]) } }); await s.connect();
  assert.deepEqual(s.notes.list(), []);
  s.go('/pricing'); s.notes.turn(); assert.deepEqual(texts(s.notes.list()), ['Pricing']); await s.connect();
  assert.deepEqual(texts(await s.server('/pricing')), ['Pricing']); assert.deepEqual(await s.server('/'), []);
  s.data[OLD + '/'] = JSON.stringify([record({ id: '20', comment: 'Home' })]);
  s.go('/'); s.notes.turn(); await idle(s.net);
  assert.deepEqual(texts(await s.server('/')), ['Home']); assert.equal(s.notes.waiting, 0);
});

test('a comment the server already has is not sent over what was done to it since', async () => {
  const a = open({ data: { [OLD + '/']: JSON.stringify([record()]) } }); a.net.lose = true;
  await a.connect(); assert.equal(a.notes.waiting, 1, 'saved, but the answer was lost');
  const row = (await a.server())[0];
  await handle(new Request(`http://127.0.0.1/__ag/annotations/${row.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ comment: 'Reworded since' }) }), a.name, `annotations/${row.id}`);
  const b = open({ data: { [OLD + '/']: JSON.stringify([record()]) }, name: a.name }); await b.connect();
  assert.equal(b.net.posts.length, 0); assert.deepEqual(texts(await b.server()), ['Reworded since']); assert.deepEqual(texts(b.notes.list()), ['Reworded since']); assert.equal(b.data[QUEUE], undefined);
});

test('an interrupted move is finished on the next load, without a second copy', async () => {
  const stop = (k) => { if (k.startsWith(OLD)) throw new Error('blocked'); };
  const a = open({ data: { [OLD + '/']: JSON.stringify([record()]) }, before: stop, down: true });
  assert.equal(a.old().length, 1); assert.equal(JSON.parse(a.data[QUEUE]).length, 1);
  const b = open({ data: a.data, name: a.name }); assert.deepEqual(b.old(), []); await b.connect();
  assert.equal((await b.server()).length, 1);
});

test('what another tab writes meanwhile is kept, in the old array and in the queue', () => {
  const data = { [OLD + '/']: JSON.stringify([record()]) }, late = record({ id: '30', comment: 'Late' }); let once = true;
  const a = open({ data, before: (k) => { if (k === QUEUE && once) { once = false; data[OLD + '/'] = JSON.stringify([record(), late]); } } });
  assert.deepEqual(a.old(), [late]);
  data[QUEUE] = JSON.stringify([...JSON.parse(data[QUEUE]), { page: '/', note: { id: 'other-tab', comment: 'Theirs' } }]);
  data[OLD + '/x'] = JSON.stringify([record({ id: '31' })]); a.go('/x'); a.notes.turn();
  assert.deepEqual(JSON.parse(data[QUEUE]).map((u) => u.note.id).sort(), ['1798660122778', '31', 'other-tab']);
});

test('a full queue or a full browser loses nothing: the rest waits in the old array', async () => {
  const waiting = Array.from({ length: 199 }, (_, i) => ({ page: '/else', note: { id: 'draft-' + i, comment: 'Draft' } }));
  const a = open({ data: { [QUEUE]: JSON.stringify(waiting), [OLD + '/']: JSON.stringify([record(), record({ id: '40' })]) } });
  const ids = JSON.parse(a.data[QUEUE]).map((u) => u.note.id);
  assert.equal(ids.length, 200); assert.equal(ids[0], 'draft-0'); assert.ok(ids.includes('1798660122778')); assert.deepEqual(a.old().map((r) => r.id), ['40']);
  await a.connect(); const b = open({ data: a.data, name: a.name }); await b.connect();
  assert.equal((await b.server()).length, 2, 'the second went once there was room');
  const kept = JSON.stringify([record()]), full = open({ data: { [OLD + '/']: kept }, before: (k) => { if (k === QUEUE) throw new Error('QuotaExceededError'); } });
  assert.equal(full.data[OLD + '/'], kept); assert.equal(full.notes.waiting, 0);
  const deaf = { [OLD + '/']: kept }, quiet = { getItem: (k) => deaf[k] ?? null, setItem() {}, removeItem() {} };
  assert.equal(createNotes({ endpoint: '', page: () => '/', reviewer: () => 'Ana', storage: quiet }).waiting, 0, 'a write that did not stick is not a write');
});

test('unreadable stores and records are left exactly as they are', async () => {
  for (const bad of ['{nope', '{"id":"1"}', 'null', '"text"', '7']) { const s = open({ data: { [OLD + '/']: bad } }); assert.equal(s.data[OLD + '/'], bad); assert.deepEqual(s.notes.list(), []); }
  const blocked = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); }, removeItem() { throw new Error('SecurityError'); } };
  for (const storage of [null, blocked]) assert.deepEqual(createNotes({ endpoint: '', page: () => '/', storage }).list(), []);
  const odd = [null, 7, 'x', [], {}, record({ id: '' }), record({ id: {} }), record({ id: { toString: null } }), record({ id: '50', comment: '  ' }), record({ id: '51', comment: 9 }), record({ id: '52', x: 'left' }), record({ id: '53', boundingBox: { x: 1 } }),
    record({ id: '54', url: 5 }), record({ id: '55', reviewer: {} }), record({ id: '56', reviewContext: 'x' }), record({ id: '57', comment: 'One' }), record({ id: '57', comment: 'Two' })];
  const s = open({ data: { [OLD + '/']: JSON.stringify([...odd, record()]) } }); await s.connect();
  assert.deepEqual(s.old(), odd); assert.deepEqual(texts(await s.server()), ['Keep this unsent note']);
});

/** A project whose page session is known, and a comment marked as sent to it although the post had failed. */
async function marked(more = {}) {
  const name = uniqueName('legacy'), { id: ses } = await open({ name }).session();
  return { name, ses, rec: record({ id: '1798660532439', comment: 'Marked, never saved', _syncedTo: ses, ...more }) };
}
const patch = (name, id, body) => handle(new Request(`http://127.0.0.1/__ag/annotations/${id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify(body) }), name, `annotations/${id}`);
/** The agent closes a note. */
const close = (name, id, status) => agentUpdateAnnotation(database(name), id, { status, ts: Math.floor(Date.now() / 1000) });

test('a comment marked as sent that the server never got is sent once, after its list shows so', async () => {
  const { name, rec } = await marked(), first = open({ name }); await first.connect(); await first.notes.add({ id: 'other', comment: 'The other note' });
  const s = open({ name, data: { [OLD + '/']: JSON.stringify([rec]) } });
  assert.deepEqual(s.notes.list(), []); assert.deepEqual(s.old(), [rec], 'nothing before the server has answered');
  await s.connect();
  assert.deepEqual(texts(await s.server()).sort(), ['Marked, never saved', 'The other note']); assert.equal(s.net.posts.length, 1);
  assert.equal('_syncedTo' in s.net.posts[0], false); assert.deepEqual(s.old(), []); assert.equal(s.data[QUEUE], undefined);
  s.data[OLD + '/'] = JSON.stringify([{ ...rec, id: '61', comment: 'On a refresh' }]);
  await s.notes.refresh(); await idle(s.net); assert.equal((await s.server()).length, 3); assert.deepEqual(s.old(), []);
});

test('a marked comment stays when it is known, closed, another session’s or reviewer’s, or no full list came', async () => {
  const { name, ses, rec } = await marked(), a = open({ name }); await a.connect();
  for (const id of ['70', '71', '72']) await a.notes.add({ id, comment: 'Saved ' + id });
  const rows = await a.server(), by = (id) => rows.find((r) => r.clientId === id).id;
  for (const [id, status] of [['71', 'resolved'], ['72', 'dismissed']]) await close(name, by(id), status);
  assert.deepEqual((await a.server()).map((r) => r.status), ['pending', 'resolved', 'dismissed']);
  const stay = [...['70', '71', '72', by('70')].map((id) => ({ ...rec, id })), { ...rec, id: '73', _syncedTo: 'ses_other' }, { ...rec, id: '74', _syncedTo: true }, { ...rec, id: '75', reviewer: 'Ben' }];
  const s = open({ name, data: { [OLD + '/']: JSON.stringify(stay) } }); await s.connect(); await s.notes.refresh(); await idle(s.net);
  assert.equal(s.net.posts.length, 0); assert.deepEqual(s.old(), stay);
  const t = open({ name, data: { [OLD + '/']: JSON.stringify([rec]) }, down: true });
  t.notes.setSession({ id: ses }); await t.notes.refresh().catch(() => {}); await idle(t.net);
  t.go('/pricing'); t.notes.setSession({ id: ses, annotations: [] }, '/'); await idle(t.net);
  assert.equal(t.net.posts.length, 0); assert.deepEqual(t.old(), [rec]);
});

test('a marked comment stays in the old array when the queue is full or cannot be written', async () => {
  const { name, rec } = await marked(), old = { [OLD + '/']: JSON.stringify([rec]) };
  const waiting = JSON.stringify(Array.from({ length: 200 }, (_, i) => ({ page: '/else', note: { id: 'draft-' + i, comment: 'Draft' } })));
  for (const s of [open({ name, data: { ...old, [QUEUE]: waiting } }), open({ name, data: { ...old }, before: (k) => { if (k === QUEUE) throw new Error('QuotaExceededError'); } })]) {
    await s.connect(); assert.deepEqual(s.old(), [rec]); assert.equal(s.net.posts.length, 0); assert.deepEqual(s.notes.list(), []);
  }
});

test('a restored comment whose answer was lost never overwrites an edit or reopens, by a retry or a reload', async () => {
  for (const [change, left] of [[{ comment: 'Reworded since' }, ['Reworded since']], [{ status: 'resolved' }, []]]) {
    const { name, rec } = await marked(), s = open({ name, data: { [OLD + '/']: JSON.stringify([rec]) } });
    s.net.lose = true; await s.connect(); assert.equal(s.notes.waiting, 1); assert.equal(JSON.parse(s.data[QUEUE])[0].status, 0);
    const row = (await s.server())[0]; if (change.status) await close(name, row.id, change.status); else assert.ok((await patch(name, row.id, change)).ok);
    const copy = { ...s.data }, sent = s.net.posts.length;
    s.net.lose = false; await s.notes.retry(); await idle(s.net);
    assert.equal(s.net.posts.length, sent, 'looked first'); assert.equal(s.notes.waiting, 0); assert.deepEqual(texts(s.notes.list()), left);
    const b = open({ name, data: copy }); await b.connect(); assert.equal(b.net.posts.length, 0); assert.deepEqual(texts(b.notes.list()), left);
    const now = (await b.server())[0]; assert.equal(now.comment, change.comment || rec.comment); assert.equal(now.status, change.status || 'pending');
  }
});

test('adding a note offline after a full import keeps every migrated draft across reload', async () => {
  const drafts = Array.from({ length: 200 }, (_, i) => record({ id: 'old-' + i, comment: 'Draft ' + i }));
  const data = { [OLD + '/']: JSON.stringify(drafts) };
  const first = open({ data, down: true });
  assert.equal(first.notes.waiting, drafts.length);
  assert.equal(data[OLD + '/'], undefined);
  await first.notes.add({ id: 'new', comment: 'One more' });
  const next = open({ data, down: true });
  assert.equal(next.notes.waiting, 201);
  assert.deepEqual(next.notes.list().map((n) => n.id).sort(), [...drafts.map((n) => n.id), 'new'].sort());
});
