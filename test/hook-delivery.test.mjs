// The webhook sender: what is posted, where it may go, and what is said about it. No network: `request` is a stand-in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { checkHookUrl, createHookDelivery, dummyDelivery } from '../toolbar/native/hook-delivery.js';

const PAGE = 'https://app.example.test/pricing?plan=team';
const at = { base: PAGE, origin: new URL(PAGE).origin };
globalThis.location = new URL(PAGE);

const setup = (webhookUrl, answer = () => ({ ok: true, status: 204, type: 'cors' })) => {
  const sent = [], said = [];
  const hook = createHookDelivery({ webhookUrl, say: (t) => said.push(t), request: async (url, init) => { sent.push({ url, init, body: JSON.parse(init.body) }); return answer(url, init); } });
  return { hook, sent, said };
};

test('https anywhere; plain http only on this computer or this site; nothing else', () => {
  for (const ok of ['https://hooks.example.test/a?b=c', 'http://localhost:4100/x', 'http://127.0.0.1/x', 'http://127.9.0.1/x', 'http://[::1]:9/x', 'http://app.localhost/x', '/hook']) assert.ok(checkHookUrl(ok, { ...at, typed: true }).url, ok);
  assert.equal(checkHookUrl('http://site.test/hook', { base: 'http://site.test/a', origin: 'http://site.test' }).url, 'http://site.test/hook');
  for (const bad of ['', '  ', 'http://hooks.example.test/s3cret', 'http://127.0.0.1.example.test/s3cret', 'http://localhost.example.test/s3cret', 'http://app.example.test/s3cret', 'ftp://example.test/s3cret', 'javascript:s3cret', 'data:text/plain,s3cret', 'https://me:s3cret@example.test/', 'https://[s3cret', 'example.test/s3cret', '//example.test/s3cret', '/\\example.test/s3cret']) {
    const got = checkHookUrl(bad, { ...at, typed: true });
    assert.ok(got.error && !got.url, bad);
    assert.doesNotMatch(got.error, /s3cret/);
  }
});

test('a note goes to the project’s address in the shape it always had', async () => {
  const { hook, sent, said } = setup('https://hooks.example.test/s3cret');
  const note = { id: 'note-1', kind: 'feedback', comment: 'Shorter', reviewer: 'Ana' };
  assert.equal(await hook.tell('note.added', note), true);
  assert.equal(await hook.tell('notes.cleared', [note, note]), true);
  const [{ url, init, body }, cleared] = sent;
  assert.equal(url, 'https://hooks.example.test/s3cret');
  assert.deepEqual(Object.keys(body), ['event', 'url', 'at', 'notes']);
  assert.deepEqual([body.event, body.url, typeof body.at, body.notes], ['note.added', PAGE, 'number', [note]]);
  assert.deepEqual(cleared.body.notes, [note, note]);
  assert.deepEqual([init.method, init.headers, init.keepalive, init.credentials, init.redirect], ['POST', { 'Content-Type': 'application/json' }, true, 'omit', 'manual']);
  assert.deepEqual(said, []);
  assert.deepEqual(hook.state(), { on: true, source: 'project', address: 'https://….example.test/…' });
});

test('the body is what the note was when it was told, and a large one goes without keepalive', async () => {
  const { hook, sent } = setup('/hook');
  const note = { comment: 'before' }, going = hook.tell('note.changed', note); note.comment = 'after'; await going;
  assert.equal(sent[0].body.notes[0].comment, 'before');
  assert.equal(sent[0].url, 'https://app.example.test/hook');
  await hook.tell('note.added', { comment: 'é'.repeat(40000) });
  assert.equal(sent[1].init.keepalive, false);
});

test('with no address, or one that may not be used, nothing is posted', async () => {
  const none = setup(undefined);
  assert.equal(await none.hook.tell('note.added', {}), false);
  assert.deepEqual([none.sent, none.said, none.hook.state().on], [[], [], false]);
  const plain = setup('http://hooks.example.test/s3cret');
  assert.equal(await plain.hook.tell('note.added', {}), false);
  assert.equal(await plain.hook.tell('note.added', {}), false);
  assert.deepEqual([plain.sent.length, plain.said.length, plain.hook.state().on], [0, 1, false]);
  assert.doesNotMatch(plain.said.join(), /s3cret/);
});

test('tell never throws or rejects, says so once per run of failures, and logs nothing', async (t) => {
  const logs = ['log', 'warn', 'error', 'info', 'debug'].map((m) => t.mock.method(console, m, () => {}));
  let mode = 'throw';
  const { hook, said } = setup('https://hooks.example.test/s3cret', (url) => { if (mode === 'throw') throw new TypeError('Failed: ' + url); return { ok: mode === 'ok', status: mode === 'ok' ? 200 : 500 }; });
  const loop = {}; loop.self = loop;
  for (const note of [{}, {}, loop]) assert.equal(await hook.tell('note.added', note), false);
  mode = 'refuse'; await hook.tell('note.added', {});
  assert.equal(said.length, 1);
  mode = 'ok'; assert.equal(await hook.tell('note.added', {}), true);
  mode = 'refuse'; await hook.tell('note.added', {});
  assert.equal(said.length, 2);
  assert.doesNotMatch(said.join(), /s3cret|hooks\.example/);
  for (const l of logs) assert.equal(l.mock.callCount(), 0);
});

test('a test post holds nothing of the page, its notes or the reviewer', async () => {
  const { hook, sent } = setup('https://hooks.example.test/s3cret');
  await hook.test();
  assert.deepEqual(sent[0].body, dummyDelivery(sent[0].body.at));
  assert.equal(sent[0].body.event, 'webhook.test');
  assert.doesNotMatch(sent[0].init.body, /app\.example|pricing/);
});
