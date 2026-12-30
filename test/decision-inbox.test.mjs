// The offline decision inbox (server/decision-inbox.js) on made-up rows.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Script } from 'node:vm';
import { offlinePage } from './_offline-page.mjs';

// Never the real notes: the module is loaded with an empty store of its own.
const store = mkdtempSync(join(tmpdir(), 'decision-inbox-'));
process.env.SHOW_AND_TELL_STORE = process.env.SHOW_AND_TELL_STORE = store;
after(() => rmSync(store, { recursive: true, force: true }));
const { decisionInbox } = await import('../server/decision-inbox.js');

const LIMIT = 512 * 1024;
const png = (size = 64) => { const b = Buffer.alloc(size); Buffer.from('89504e470d0a1a0a', 'hex').copy(b); return b; };
const jpg = (size = 64) => { const b = Buffer.alloc(size); Buffer.from('ffd8ffe0', 'hex').copy(b); return b; };
const check = (more = {}) => ({ project: 'acme-site', action: 'check', id: 'n1', page: '/pricing', title: 'Make the price larger',
  detail: 'The price grew', summary: 'The price grew from 16px to 24px', updatedAt: Date.UTC(2026, 11, 20, 9, 30), attempt: 2, before: png(), after: jpg(), ...more });
const count = (html, part) => html.split(part).length - 1;
const script = (html) => offlinePage(html).script;
const style = (html) => offlinePage(html).style;
const sha = (s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;

test('a full row shows the request, the evidence, both pictures and a reference', () => {
  const html = decisionInbox([check()]);
  for (const part of ['Make the price larger', 'The price grew from 16px to 24px', '/pricing', 'datetime="2026-12-20T09:30:00.000Z"',
    `src="data:image/png;base64,${png().toString('base64')}"`, `src="data:image/jpeg;base64,${jpg().toString('base64')}"`,
    '<code>acme-site/n1</code>', 'Read-only snapshot', 'Live feedback', 'Looks right']) assert.ok(html.includes(part), part);
  assert.match(html, /<dt>Attempt<\/dt><dd[^>]*>2<\/dd>/);
  assert.equal(count(html, 'The price grew'), 1, 'a cut-short detail is not repeated beside the full summary');
});

test('each action has its own words, filter and count', () => {
  const html = decisionInbox([check(), check({ id: 'n2' }), { project: 'blog', action: 'approve plan', id: 'p1', detail: 'Use one column' },
    { project: 'blog', action: 'answer', id: 'q1', detail: 'Monthly or annual?' }, { project: 'shop', action: 'check local store' }]);
  for (const part of ['All <b>5</b>', 'Check <b>2</b>', 'Approve plan <b>1</b>', 'Answer <b>1</b>', 'Check local store <b>1</b>',
    'The agent’s plan', 'The agent asks', 'could not be read', '5 items in 3 projects']) assert.ok(html.includes(part), part);
  for (const name of ['acme-site', 'blog', 'shop']) assert.equal(count(html, `<option value="${name}">`), 1, name);
});

test('newest first, undated last', () => {
  const html = decisionInbox([check({ title: 'undated', updatedAt: undefined }), check({ title: 'older', updatedAt: 1000 }),
    check({ title: 'newer', updatedAt: 2000 }), check({ title: 'bad date', updatedAt: Number.MAX_VALUE })]);
  assert.ok(html.indexOf('>newer<') < html.indexOf('>older<') && html.indexOf('>older<') < html.indexOf('>undated<'));
  assert.equal(count(html, 'Time not recorded'), 2);
});

test('markup in any field stays text, and never reaches the script or the policy', () => {
  const evil = `</script><script>alert(1)</script><img src=x onerror="alert(1)"><a href='javascript:alert(1)'>x</a>&lt;`;
  const row = Object.fromEntries(['project', 'action', 'id', 'page', 'detail', 'title', 'summary', 'attempt', 'updatedAt', 'before', 'after'].map((key) => [key, evil]));
  const plain = decisionInbox([check()]), html = decisionInbox([row, check({ ...row, action: 'check' })]);
  assert.equal(count(html, '<script'), 1);
  assert.equal(count(html, '</script'), 1);
  for (const part of ['<img', '<a ', "href='", 'onerror="']) assert.ok(!html.includes(part), part);
  assert.ok(html.includes('&lt;/script&gt;') && html.includes('&amp;lt;'), 'shown as written');
  assert.equal(script(html), script(plain));
  assert.equal(style(html), style(plain));
  const policy = (page) => page.match(/Content-Security-Policy" content="([^"]*)"/)[1];
  assert.equal(policy(html), policy(plain));
});

test('the policy allows only this script, this style and inline pictures', () => {
  const html = decisionInbox([check({ page: 'https://example.test/pricing' })]);
  const policy = html.match(/Content-Security-Policy" content="([^"]*)"/)[1];
  assert.equal(policy, `default-src 'none'; img-src data:; style-src ${sha(style(html))}; script-src ${sha(script(html))}; base-uri 'none'; form-action 'none'`);
  new Script(script(html)); // parses
  assert.doesNotMatch(html, /<(a|link|iframe|form|object|embed|base)\b|\shref=|\sstyle=|\son\w+=|@import|url\(/i);
  assert.ok([...html.matchAll(/\ssrc="([^"]*)"/g)].every(([, src]) => src.startsWith('data:image/')));
  assert.doesNotMatch(script(html), /fetch|XMLHttpRequest|WebSocket|sendBeacon|innerHTML|localStorage/);
});

test('a picture is inlined up to 512 KiB, each on its own', () => {
  const html = decisionInbox([check({ before: png(LIMIT + 1), after: jpg(LIMIT) })]);
  assert.equal(count(html, 'src="data:'), 1);
  assert.ok(html.includes('src="data:image/jpeg;base64,'));
  assert.ok(html.includes('Left out: larger than 512 KiB'));
});

test('only real PNG and JPEG bytes are inlined; a plain Uint8Array counts', () => {
  const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>');
  const html = decisionInbox([check({ before: svg, after: 'data:image/png;base64,AAAA' })]);
  assert.equal(count(html, 'src="data:'), 0);
  assert.equal(count(html, 'Left out: not a PNG or JPEG'), 2);
  assert.ok(decisionInbox([check({ before: new Uint8Array(png()) })]).includes('src="data:image/png;base64,'));
});

test('missing evidence is said, not left blank', () => {
  const one = decisionInbox([check({ before: undefined })]);
  assert.equal(count(one, 'No picture saved'), 1);
  assert.equal(count(one, 'src="data:'), 1);
  const none = decisionInbox([{ project: 'acme-site', action: 'check' }]);
  for (const part of ['No before or after picture was saved', 'No evidence summary was saved', 'Not included in this snapshot', 'Not recorded', 'Time not recorded']) assert.ok(none.includes(part), part);
  assert.doesNotMatch(none, /undefined|null|NaN|\[object/);
  const question = decisionInbox([{ project: 'acme-site', action: 'answer', detail: 'Which one?' }]);
  assert.ok(!question.includes('picture was saved'), 'a question has no pictures to miss');
});

test('a reference is offered only when it is safe to paste in a terminal', () => {
  for (const row of [{ id: undefined }, { id: 'n1; rm -rf ~' }, { id: 'n1\nwhoami' }, { id: '$(whoami)' }, { project: 'Acme Site' }, { project: undefined }]) {
    assert.ok(!decisionInbox([check(row)]).includes('Copy reference '), JSON.stringify(row));
  }
});

test('nothing waiting is a page of its own, without filters', () => {
  const html = decisionInbox([]);
  assert.ok(html.includes('Nothing was waiting for you') && html.includes('Read-only snapshot'));
  assert.ok(!html.includes('id="filters"') && !html.includes('<ol'));
});

test('making the page leaves the rows and the store alone', () => {
  const rows = Object.freeze([Object.freeze(check({ updatedAt: 1 })), Object.freeze(check({ updatedAt: 2 }))]);
  decisionInbox(rows);
  assert.deepEqual(rows.map((r) => r.updatedAt), [1, 2]);
  assert.deepEqual(readdirSync(store), []);
});

test('an empty or missing project filter cannot export every project', async t => {
  const { cli, cleanup } = await import('./_seed.mjs');
  t.after(() => cleanup());
  for (const args of [[], [''], ['../other']]) {
    const result=cli(['direction','inbox','--project',...args,'--html']);
    assert.equal(result.code,2);
    assert.equal(result.out,'');
  }
});
