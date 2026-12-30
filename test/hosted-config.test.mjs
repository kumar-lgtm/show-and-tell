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
