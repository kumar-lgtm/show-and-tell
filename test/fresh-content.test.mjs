import { test } from 'node:test';
import assert from 'node:assert/strict';
import { contentCandidates, hasLiveReload, textHash } from '../toolbar/fresh.js';
import { createFreshness } from '../server/freshness.js';
import { tree, cleanup } from './_seed.mjs';

// A HyperFrames preview is served from an API route that maps to no file (QA, 2026-11-13).
test('freshness: paths that map to no file come back as unmapped, the document flagged', (t) => {
  const src = tree({ 'page.html': '<p>hi</p>' });
  t.after(() => cleanup(src));
  const at = Date.now();
  const r = createFreshness(src).check([
    { path: '/api/projects/demo/preview', at, doc: true },
    { path: '/api/projects/demo/preview/compositions/w3.html', at },
    { path: '/page.html', at },
  ]);
  assert.deepEqual(r.unmapped, [
    { path: '/api/projects/demo/preview', doc: true },
    { path: '/api/projects/demo/preview/compositions/w3.html' },
  ]);
  assert.equal(r.checked, 1);
});

test('content compare: the document first, then .html routes; never scripts, images or API routes', () => {
  const unmapped = [
    { path: '/api/x/assets/app.js' }, { path: '/api/x/preview/compositions/w3.html' },
    { path: '/api/x/preview', doc: true }, { path: '/api/x/thumb.png' }, { path: '/api/x/data' },
  ];
  assert.deepEqual(contentCandidates(unmapped).map((u) => u.path), ['/api/x/preview/compositions/w3.html', '/api/x/preview'], 'never an extension-less API route: a GET can have side effects');
  // A document that maps to index.html is still compared: the preview builds it from compositions too.
  assert.deepEqual(contentCandidates([], '/api/x/preview'), [{ path: '/api/x/preview', doc: true }]);
  assert.deepEqual(contentCandidates(unmapped, '/api/x/preview').map((u) => u.path), ['/api/x/preview', '/api/x/preview/compositions/w3.html']);
  assert.equal(contentCandidates(Array.from({ length: 30 }, (_, i) => ({ path: `/r/${i}.html` }))).length, 12, 'a few at a time');
});

test('content compare: off under a live-reload dev server', () => {
  const doc = (sel) => ({ querySelector: (q) => (sel && q.includes(sel) ? {} : null) });
  assert.equal(hasLiveReload({ doc: doc(), win: {}, entries: [] }), false);
  assert.equal(hasLiveReload({ doc: doc('@vite/client'), win: {}, entries: [] }), true);
  assert.equal(hasLiveReload({ doc: doc(), win: { __NEXT_DATA__: {} }, entries: [] }), true);
  assert.equal(hasLiveReload({ doc: doc(), win: {}, entries: [{ name: 'http://x/_next/webpack-hmr' }] }), true);
});

test('content compare: the hash tells same bytes from different bytes', () => {
  assert.equal(textHash('<p>a</p>'), textHash('<p>a</p>'));
  assert.notEqual(textHash('<p>a</p>'), textHash('<p>b</p>'));
});
