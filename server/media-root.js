// The folder the files of a media review are in. Kept in the store because
// `feedback check` is a separate command from the server that knows it.
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STORE, assertSlug } from '../bin/lib.mjs';

const file = (name) => join(STORE, assertSlug(name) + '.media.json');
export function setMediaRoot(name, root) {
  try { if (root) writeFileSync(file(name), JSON.stringify({ root }), { mode: 0o600 }); else rmSync(file(name), { force: true }); } catch {}
}
export function mediaRoot(name) { try { const { root } = JSON.parse(readFileSync(file(name), 'utf8')); return typeof root === 'string' ? root : null; } catch { return null; } }
