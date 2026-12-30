// The toolbar bundle goes out compressed and revalidated (server/bundle.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, renameSync, rmSync, symlinkSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, brotliDecompressSync } from 'node:zlib';
import { bundleResponse, pickEncoding } from '../server/bundle.js';

const dir = mkdtempSync(join(tmpdir(), 'sat-bundle-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const file = join(dir, 'show-and-tell.js');
const SOURCE = `(()=>{${'console.log("show and tell");'.repeat(4000)}})();`;
writeFileSync(file, SOURCE);

test('pickEncoding: brotli first, then gzip, never one refused with q=0', () => {
  assert.equal(pickEncoding('gzip, deflate, br, zstd'), 'br');
  assert.equal(pickEncoding('gzip, deflate'), 'gzip');
  assert.equal(pickEncoding('br;q=0, gzip;q=0.5'), 'gzip');
  assert.equal(pickEncoding('identity'), null);
  assert.equal(pickEncoding(undefined), null);
});

test('compressed as asked, and it is the same script', () => {
  const plain = bundleResponse(file, {});
  assert.equal(plain.status, 200);
  assert.equal(plain.body.toString(), SOURCE);
  assert.equal(plain.headers['Content-Encoding'], undefined);
  const br = bundleResponse(file, { 'accept-encoding': 'gzip, br' });
  assert.equal(br.headers['Content-Encoding'], 'br');
  assert.equal(brotliDecompressSync(br.body).toString(), SOURCE);
  assert.ok(br.body.length < SOURCE.length / 5);
  assert.equal(br.headers['Content-Length'], String(br.body.length));
  const gz = bundleResponse(file, { 'accept-encoding': 'gzip' });
  assert.equal(gunzipSync(gz.body).toString(), SOURCE);
  // Made once per build.
  assert.equal(bundleResponse(file, { 'accept-encoding': 'br' }).body, br.body);
  for (const r of [plain, br, gz]) { assert.equal(r.headers['Cache-Control'], 'no-cache'); assert.match(r.headers.Vary, /Accept-Encoding/); }
});

test('an unchanged bundle is a 304; a rebuild is live on the next request', () => {
  const first = bundleResponse(file, {});
  const again = bundleResponse(file, { 'if-none-match': first.headers.ETag });
  assert.equal(again.status, 304);
  assert.equal(again.body, null);
  assert.equal(bundleResponse(file, { 'if-none-match': `W/${first.headers.ETag}, "other"` }).status, 304);
  writeFileSync(file, SOURCE + '\n// rebuilt');
  utimesSync(file, new Date(), new Date(Date.now() + 5000));
  const rebuilt = bundleResponse(file, { 'if-none-match': first.headers.ETag, 'accept-encoding': 'br' });
  assert.equal(rebuilt.status, 200);
  assert.notEqual(rebuilt.headers.ETag, first.headers.ETag);
  assert.match(brotliDecompressSync(rebuilt.body).toString(), /\/\/ rebuilt$/);
});

test('a build swapped in by rename is live; a link, a folder or a missing file is refused, and nothing is left open', { skip: process.platform === 'win32' }, async () => {
  const { openFiles } = await import('./_open-files.mjs');
  const built = join(dir, 'swap.js'), next = join(dir, 'next.js');
  writeFileSync(built, 'one'); assert.equal(bundleResponse(built).body.toString(), 'one');
  writeFileSync(next, 'second'); renameSync(next, built);
  assert.equal(bundleResponse(built).body.toString(), 'second');
  const link = join(dir, 'link.js'), folder = join(dir, 'folder.js');
  symlinkSync(built, link); mkdirSync(folder);
  const before = openFiles();
  for (let i = 0; i < 20; i++) {
    bundleResponse(built);
    assert.throws(() => bundleResponse(link)); assert.throws(() => bundleResponse(folder));
    assert.throws(() => bundleResponse(join(dir, 'gone.js')), { code: 'ENOENT' });
  }
  assert.equal(openFiles(), before);
});

test('the real build compresses to well under a third', () => {
  const real = new URL('../dist/show-and-tell.js', import.meta.url).pathname.replace(/%20/g, ' ');
  const raw = bundleResponse(real, {}), br = bundleResponse(real, { 'accept-encoding': 'br' });
  assert.ok(br.body.length < raw.body.length / 3, `${br.body.length} of ${raw.body.length}`);
});
