import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { cli, uniqueName, seedNote, seedVoice, seedEdit, tree, cleanup, ORIGIN } from './_seed.mjs';
import { openProject } from '../server/agent.js';
import { kvSet } from '../server/kv-store.js';
import { handle, openDb } from '../server/store.js';
import { inRound, roundSnapshot } from '../server/round.js';
import { agentPrompt } from '../toolbar/handoff.js';

const dirs = [];
after(() => cleanup(...dirs));
const send = (name, notes) => kvSet(name, 'show-and-tell-round', JSON.stringify({
  ts: Date.now(), open: notes.length, ...roundSnapshot(notes),
}));

test('a snapshot uses ids and revisions, with a timestamp fallback for older rounds', () => {
  const note = { id: 'one', timestamp: 100, revisedAt: 201 };
  const has = inRound({ ts: 180, ...roundSnapshot([note]) });
  assert.ok(has(note), 'revision clock can be ahead of browser');
  assert.ok(!has({ ...note, revisedAt: 202 }));
  assert.ok(!has({ ...note, reopenedAt: 205 }));
  assert.ok(!has({ ...note, id: 'another' }));
  assert.ok(!inRound(null)(note));
  assert.ok(!inRound({ ts: 120 })(note));
  assert.ok(inRound({ ts: 202 })(note));
  assert.ok(!inRound({ ts: 202, noteIds: [] })(note));
});

test('wait skips additions and changes after Send, filtered reads do not consume a round', async () => {
  const name = uniqueName('late'), project = openProject(name);
  const first = await seedNote(name, { comment: 'Adjust the heading' });
  const edited = await seedNote(name, { comment: 'Update the plan' });
  send(name, [first, edited]);
  await seedNote(name, { comment: 'Draft on another page', path: '/next' });
  const path = 'annotations/' + edited.id;
  const response = await handle(new Request(ORIGIN + '/__ag/' + path, { method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN }, body: JSON.stringify({ comment: 'Still thinking' }) }), name, path);
  assert.ok(response.ok);
  project.critique();
  project.read({ reviewer: 'Ana' });
  const result = await project.wait({ timeout: .1, poll: 10 });
  assert.equal(result.reason, 'round');
  assert.deepEqual(result.list.map(n => n.id), [first.id]);
  assert.equal((await project.wait({ timeout: .05, poll: 10 })).reason, 'timeout');
  assert.equal(project.items().length, 3);
  const json = cli(['feedback', name, 'json', '--sent']);
  assert.equal(json.code, 0, json.err);
  assert.deepEqual(JSON.parse(json.out).map(n => n.id), [first.id]);
  send(name, project.items());
  assert.equal((await project.wait({ timeout: .1, poll: 10 })).list.length, 3);
});

async function change(name, id, body, suffix = '') {
  const path = 'annotations/' + id + suffix;
  const result = await handle(new Request(ORIGIN + '/__ag/' + path, {
    method: suffix ? 'POST' : 'PATCH', headers: { 'Content-Type': 'application/json', Origin: ORIGIN },
    body: JSON.stringify(body),
  }), name, path);
  assert.ok(result.ok, await result.text());
}

test('a reply cannot deliver a revision made afterwards while the agent was busy', async () => {
  const name = uniqueName('reply-edit'), p = openProject(name);
  const note = await seedNote(name, { comment: 'Change this title' });
  send(name, [note]);
  p.read({ sent: true });
  await p.act('reply', note.id, 'Which title?');
  await new Promise(r => setTimeout(r, 10));
  await change(name, note.id, { message: 'The hero' }, '/reply');
  await new Promise(r => setTimeout(r, 10));
  await change(name, note.id, { comment: 'A draft for next time' });
  assert.equal((await p.wait({ timeout: .05, poll: 5 })).reason, 'timeout');
  send(name, p.items());
  const next = await p.wait({ timeout: .05, poll: 5 });
  assert.equal(next.reason, 'round');
  assert.equal(next.list[0].comment, 'A draft for next time');
  assert.equal(next.list[0].replies.at(-1).message, 'The hero');
});

test('same-target resolution skips voice passages added or revised after Send', async () => {
  const name = uniqueName('spoken'), p = openProject(name);
  const sessionId = crypto.randomUUID();
  const passage = (id) => seedVoice(name, { sessionId, passage: id, targetId: 'hero', comment: id });
  const first = await passage('p1.0'), second = await passage('p2.0'), revised = await passage('p3.0');
  send(name, [first, second, revised]);
  await change(name, revised.id, { comment: 'Hold this revision' });
  const draft = await passage('p4.0');
  const result = cli(['feedback', name, 'resolve', first.id, 'Adjusted spacing', '--same-target']);
  assert.equal(result.code, 0, result.err);
  assert.equal(p.get(second.id).status, 'resolved');
  assert.deepEqual(p.items().map(n => n.id).sort(), [revised.id, draft.id].sort());
});

test('the Send snapshot includes old open feedback beyond 200 recent sessions', async () => {
  const name = uniqueName('history');
  const first = await seedNote(name, { comment: 'Check this older page' });
  const insert = openDb(name).prepare('INSERT INTO ag_sessions (id,site_id,url,created_at,updated_at) VALUES (?,?,?,?,?)');
  const now = Date.now() / 1000 + 1;
  for (let i = 0; i < 201; i++) insert.run('new-' + i, name, ORIGIN + '/' + i, now, now);
  const response = await handle(new Request(ORIGIN + '/__ag/sessions?author=all'), name, 'sessions');
  assert.ok(response.ok);
  const notes = (await response.json()).sessions.flatMap(s => s.annotations);
  assert.deepEqual(notes.map(n => n.id), [first.id]);
});

test('apply --sent writes only submitted edits and leaves the next round untouched', async () => {
  const name = uniqueName('sent-edits');
  const dir = tree({ 'index.html': '<h1>First heading</h1><p>Second paragraph</p>' });
  dirs.push(dir);
  const a = await seedEdit(name, { from: 'First heading', to: 'Submitted heading' });
  assert.match(cli(['feedback', name, 'list', '--sent']).out, /No round sent/);
  send(name, [a]);
  const b = await seedEdit(name, { from: 'Second paragraph', to: 'Unsent paragraph' });
  const written = cli(['feedback', name, 'apply', '--sent', '--src', dir, '--yes']);
  assert.equal(written.code, 0, written.err);
  assert.equal(readFileSync(join(dir, 'index.html'), 'utf8'), '<h1>Submitted heading</h1><p>Second paragraph</p>');
  assert.deepEqual(openProject(name).items().map(n => n.id), [b.id]);
});

test('a copied prompt references only a valid project and a sent-only read', () => {
  assert.match(agentPrompt('app-2'), /feedback app-2 list --sent --src/);
  assert.equal(agentPrompt('app-2; echo bad'), '');
  assert.equal(agentPrompt('--help'), '');
});
