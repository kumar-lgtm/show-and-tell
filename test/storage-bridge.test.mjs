// The loader's storage bridge: its status reaches the notice, and a Send reaches its cache.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createConnection } from '../toolbar/connection.js';
import { createHandoff } from '../toolbar/handoff.js';

const ENDPOINT = 'https://review.test/p/demo/__ag';
const KEY = 'show-and-tell-round';
const tick = () => new Promise(r => setImmediate(r));

/** Just enough page for the notice to be built and painted. */
function page(t, globals = {}) {
  const element = () => {
    const ids = new Map();
    const node = Object.assign(new EventTarget(), {
      style: {}, dataset: {}, hidden: false, textContent: '', isConnected: true,
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
      append() {}, appendChild() {}, remove() {}, setAttribute() {}, removeAttribute() {}, getAttribute: () => null,
      querySelector: () => null, querySelectorAll: () => [], getBoundingClientRect: () => ({ width: 0, height: 0 }),
      attachShadow: () => element(),
      getElementById: id => ids.get(id) || (ids.set(id, element()), ids.get(id)),
    });
    return node;
  };
  const roots = [];
  const document = Object.assign(element(), {
    body: element(), head: element(), documentElement: element(), visibilityState: 'visible',
    createElement: () => {
      const node = element(), attach = node.attachShadow;
      node.attachShadow = () => { const root = attach(); roots.push({ host: node, root }); return root; };
      return node;
    },
  });
  const stored = new Map(), requests = [];
  const window = Object.assign(new EventTarget(), globals);
  const stubs = {
    window, document, innerWidth: 1200, innerHeight: 800, location: new URL('https://site.test/'),
    localStorage: { getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) },
    addEventListener() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0,
    getComputedStyle: () => ({ getPropertyValue: () => '' }), matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
    MutationObserver: class { observe() {} disconnect() {} },
    fetch: async (url, init) => { requests.push({ url, init }); return Response.json({ ok: true }); },
  };
  const before = Object.keys(stubs).map(k => [k, Object.getOwnPropertyDescriptor(globalThis, k)]);
  for (const [k, value] of Object.entries(stubs)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  t.after(() => { for (const [k, d] of before) d ? Object.defineProperty(globalThis, k, d) : delete globalThis[k]; });
  return {
    window, stored, requests,
    status: status => document.dispatchEvent(new CustomEvent('show-and-tell:kv-status', { detail: { status } })),
    warning: () => {
      const ui = roots.at(-1);
      return ui && ui.host.style.display !== 'none' && !ui.root.getElementById('notice').hidden ? ui.root.getElementById('why').textContent : '';
    },
  };
}

test('a loader that seeded offline (status 0) shows the local storage warning', async t => {
  const p = page(t, { __SAT_KV_STATUS__: 0 });
  createConnection({ endpoint: ENDPOINT });
  assert.equal(p.window.__SAT_HEALTH__.ok, false);
  assert.match(p.warning(), /note store did not answer.*this browser only/i);
  await tick();
});

test('status events raise and clear the warning', async t => {
  const p = page(t, { __SAT_KV_STATUS__: 200 });
  createConnection({ endpoint: ENDPOINT });
  await tick();
  assert.equal(p.warning(), '');
  p.status(403);
  assert.match(p.warning(), /refused this page \(403\)/);
  p.status(200);
  assert.equal(p.warning(), '');
  p.status(0);
  assert.match(p.warning(), /did not answer/);
});

test('a page without a bridge has no storage warning until one reports', async t => {
  const p = page(t);
  createConnection({ endpoint: ENDPOINT });
  await tick();
  assert.equal(p.warning(), '');
  p.status(500);
  assert.match(p.warning(), /refused this page \(500\)/);
});

test('the recheck after a failed write asks the store for the round key', async t => {
  const p = page(t, { __SAT_KV_STATUS__: 0 });
  createConnection({ endpoint: ENDPOINT });
  await tick(); await tick();
  assert.ok(p.requests.some(r => String(r.url).endsWith('/__kv?prefix=' + KEY)));
  assert.equal(p.warning(), '');
});

test('a confirmed Send gives Check a fresh round through the bridge cache, with one POST', async t => {
  const p = page(t);
  const old = { link: '/p/demo/__ag', ts: 1000 };
  p.stored.set(KEY, JSON.stringify(old));
  p.window.__SAT_CACHE_ROUND__ = value => p.stored.set(KEY, value);
  const handoff = createHandoff(ENDPOINT);
  await handoff.send({ reviewer: 'Dee' });
  const round = JSON.parse(p.stored.get(KEY));
  assert.equal(round.link, old.link);
  assert.equal(round.reviewer, 'Dee');
  assert.equal(round.ts, handoff.ts);
  assert.ok(round.ts > old.ts);
  const posts = p.requests.filter(r => r.init?.method === 'POST');
  assert.equal(posts.length, 1);
  assert.equal(JSON.parse(posts[0].init.body).key, KEY);
});

test('an unconfirmed Send leaves the cache alone', async t => {
  const p = page(t);
  let cached = 0;
  p.window.__SAT_CACHE_ROUND__ = () => cached++;
  globalThis.fetch = async () => Response.json({}, { status: 503 });
  await assert.rejects(createHandoff(ENDPOINT).send({}), /Couldn’t confirm delivery/);
  assert.equal(cached, 0);
});
