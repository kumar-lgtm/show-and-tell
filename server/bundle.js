// The toolbar bundle, ready to send.
//
// It is about 1 MB of script and every reviewed page loads it. It used to go
// out whole and uncompressed with `no-store` on every load: nothing to notice
// on loopback, but over `share --tunnel` each page view pulled the full
// megabyte again, and the browser could never reuse its compiled copy.
//
// Now: compressed (brotli or gzip, as the browser asks), and revalidated with
// an ETag. `no-cache` means "ask first", so a rebuild is still live on the next
// reload, and an unchanged bundle costs a 304 with no body. The file is
// opened and checked on each request and re-read only when it changed; each
// encoding is made once per build, the first time it is asked for.
import { closeSync, readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync, brotliCompressSync, constants as zlib } from 'node:zlib';
import { openPlainFile } from './plain-file.js';

const builds = new Map(); // path → { key, raw, etag, gzip?, br? }

function load(path) {
  const { fd, stat } = openPlainFile(path);
  try {
    const key = `${stat.mtimeMs}:${stat.size}`;
    let b = builds.get(path);
    if (!b || b.key !== key) {
      const raw = readFileSync(fd);
      b = { key, raw, etag: `"${createHash('sha256').update(raw).digest('base64url').slice(0, 22)}"` };
      builds.set(path, b);
    }
    return b;
  } finally { closeSync(fd); }
}

/** `br`, `gzip` or null, from an Accept-Encoding header (a `;q=0` entry is a refusal). */
export function pickEncoding(accept) {
  const offered = new Map(String(accept || '').toLowerCase().split(',').map((part) => {
    const [name, ...params] = part.trim().split(';');
    const q = params.map((p) => /^\s*q\s*=\s*([\d.]+)\s*$/.exec(p)?.[1]).find((v) => v != null);
    return [name.trim(), q == null ? 1 : Number(q)];
  }));
  for (const enc of ['br', 'gzip']) if ((offered.get(enc) ?? 0) > 0) return enc;
  return null;
}

/**
 * The response for a request for the bundle.
 * @param {string} path                      the bundle file
 * @param {import('node:http').IncomingHttpHeaders} [headers]  the request's
 * @returns {{status: number, headers: object, body: Buffer|null}}
 */
export function bundleResponse(path, headers = {}) {
  const b = load(path);
  const out = { 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache', ETag: b.etag, Vary: 'Origin, Accept-Encoding' };
  const asked = String(headers['if-none-match'] || '').split(',').map((t) => t.trim().replace(/^W\//, ''));
  if (asked.includes(b.etag) || asked.includes('*')) return { status: 304, headers: out, body: null };
  const enc = pickEncoding(headers['accept-encoding']);
  let body = b.raw;
  if (enc === 'br') body = b.br ||= brotliCompressSync(b.raw, { params: { [zlib.BROTLI_PARAM_QUALITY]: 5, [zlib.BROTLI_PARAM_SIZE_HINT]: b.raw.length } });
  else if (enc === 'gzip') body = b.gzip ||= gzipSync(b.raw, { level: 6 });
  if (enc) out['Content-Encoding'] = enc;
  out['Content-Length'] = String(body.length);
  return { status: 200, headers: out, body };
}
