import { test } from 'node:test';
import assert from 'node:assert/strict';

test('the host configuration keeps query-routed page context', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');
  try {
    globalThis.window = { __SAT_CONFIG__: { routeKey: ['id'] } };
    const { keyOf } = await import('../toolbar/page-key.js?hosted-config');
    assert.equal(keyOf('https://share.example/p/abc/iframe.html?id=pricing&args=monthly'), '/p/abc/iframe.html?id=pricing');
  } finally { if (descriptor) Object.defineProperty(globalThis, 'window', descriptor); else delete globalThis.window; }
});

test('the configuration is read as the host set it, and is empty without one', async () => {
  const { readConfig } = await import('../toolbar/page-key.js');
  const config = Object.freeze({ routeKey: ['product'] });
  assert.equal(readConfig(Object.freeze({ __SAT_CONFIG__: config })), config);
  assert.deepEqual(readConfig({}), {});
});

test('Settings names the project from the configuration, then from the loader', async () => {
  const { pageLinks } = await import('../toolbar/native/settings-links.js');
  assert.equal(pageLinks({ __SAT_CONFIG__: { name: 'shop' }, __SAT_PROJECT__: 'other' }).project, 'shop');
  assert.equal(pageLinks({ __SAT_PROJECT__: 'other' }).project, 'other');
  assert.equal(pageLinks({}).project, '');
});

test('a jump can change only the port of a local project HTML preview', async () => {
  const { jumpPage } = await import('../toolbar/page-key.js');
  const here = new URL('http://127.0.0.1:62002/index.html');
  const path = '/sub%20folder/iframe.html?viewMode=story&id=plans--annual#price';
  const saved = 'http://127.0.0.1:61001' + path;
  const result = jumpPage(saved, here, 'plans');
  assert.equal(result.url.href, here.origin + path);
  assert.equal(result.checkPreview, true);
  assert.equal(jumpPage(saved, here, ''), null);
  assert.equal(jumpPage('http://localhost:8130/test.htm', new URL('http://localhost:8131/'), 'game').url.href, 'http://localhost:8131/test.htm');
  for (const other of ['https://remote.example/a.html', 'https://127.0.0.1:61001/a.html',
    'http://localhost:61001/a.html', 'http://127.0.0.1:61001/movie.mp4', 'invalid://address/page.html']) {
    assert.equal(jumpPage(other, here, 'plans'), null, other);
  }
  const hosted = new URL('https://review.example/p/demo/home');
  assert.equal(jumpPage('https://review.example:444/plan.html', hosted, 'plans'), null);
  const normal = jumpPage('/p/demo/pricing?year=2026', hosted, '');
  assert.equal(normal.url.href, 'https://review.example/p/demo/pricing?year=2026');
  assert.equal(normal.checkPreview, false);
});

test('over a share, a loopback page is a path of the share each reviewer has open, never another host', async () => {
  const { jumpPage } = await import('../toolbar/page-key.js');
  for (const here of ['http://localhost:8080/a', 'http://localhost:55940/', 'https://quick-fox.trycloudflare.com/a']) {
    const at = new URL(here), jump = (raw) => jumpPage(raw, at, '', true)?.url.href ?? null;
    assert.equal(jump('http://127.0.0.1:55940/pricing?a=1#b'), `${at.origin}/pricing?a=1#b`);
    assert.equal(new URL(jump('http://127.0.0.1:55940//evil.example/p')).origin, at.origin);
    assert.equal(jump('https://evil.example/p'), null);
  }
});
