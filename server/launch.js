// Remember choices locally, never in the project or a public review link.
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { STORE } from '../bin/lib.mjs';

function fileFor(target) {
  const id = createHash('sha256').update(realpathSync(resolve(target))).digest('hex');
  return join(STORE, 'launch', id + '.json');
}
export function previousLaunch(target) {
  try {
    const pref = JSON.parse(readFileSync(fileFor(target), 'utf8'));
    return typeof pref === 'object' && pref ? pref : {};
  } catch { return {}; }
}
export function rememberLaunch(target, choices) {
  mkdirSync(join(STORE, 'launch'), { recursive: true, mode: 0o700 });
  const file = fileFor(target), tmp = file + '.' + randomUUID();
  writeFileSync(tmp, JSON.stringify(choices), { mode: 0o600, flag: 'wx' });
  renameSync(tmp, file);
}

// Only the framework's conventional local port or the user's previous
// selection. Never hand a review server to an unrelated project on that port.
export async function previewOrigin(kind, previous, request = fetch) {
  const port = { Ghost: 2368, Storybook: 6006 }[kind];
  if (!port) return;
  const urls = new Set([previous, 'http://localhost:' + port].filter(Boolean));
  for (const origin of urls) {
    if (!/^https?:\/\/(localhost|127\.0\.0\.1):\d+$/.test(origin)) continue;
    try {
      const r = await request(origin + (kind === 'Ghost' ? '/' : '/index.json'),
        { signal: AbortSignal.timeout(1400), redirect: 'error' });
      if (!r.ok) continue;
      if (kind === 'Ghost' ? /<meta[^>]+name=["']generator["'][^>]+content=["']Ghost\b/i.test(await r.text())
        : Object.values((await r.json()).entries || {}).some(s => s.type === 'story')) return origin;
    } catch { /* Without a matching preview give instructions. */ }
  }
}
