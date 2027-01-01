// Shared plumbing for the show-and-tell commands. Everything is local to this
// repo: the session API (server/sessions.js), the stores, the formatter and the
// toolbar bundle (dist/show-and-tell.js).
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
// Notes, screenshots and the voice model live here.
export const STORE = process.env.SHOW_AND_TELL_STORE || join(homedir(), '.show-and-tell');
export { DEFAULT_PORT } from '../server/loader-tag.js';

/** The toolbar build. `pnpm build` writes it; the repo ships a prebuilt copy. */
export function bundlePath() {
  const p = join(ROOT, 'dist', 'show-and-tell.js');
  if (!existsSync(p)) throw new Error(`No toolbar bundle at ${p}. Build one: pnpm install && pnpm build`);
  return p;
}

/** A bad command line: the command prints the message (no stack trace) and exits 2. */
export class UsageError extends Error {}

/** Print a UsageError's message and exit 2; anything else is rethrown. */
export function exitOnUsage(e) {
  if (!(e instanceof UsageError)) throw e;
  console.error(e.message);
  process.exit(2);
}

/** `--flag` as a positive number (seconds, …), or `fallback` when absent. */
export function positiveNumber(raw, flag, fallback) {
  if (raw === undefined) return fallback;
  const n = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : NaN;
  if (!Number.isFinite(n) || n <= 0) throw new UsageError(`--${flag} must be a positive number, got "${raw === true ? '' : raw}"`);
  return n;
}

/** `--port` as a TCP port, or `fallback` when absent. */
export function portArg(raw, fallback) {
  if (raw === undefined) return fallback;
  const n = typeof raw === 'string' && /^\d+$/.test(raw.trim()) ? Number(raw) : NaN;
  if (!Number.isInteger(n) || n < 1 || n > 65535) throw new UsageError(`--port must be a number from 1 to 65535, got "${raw === true ? '' : raw}"`);
  return n;
}

/** `--origin` as an http(s) origin (`http://localhost:5173`). */
export function originArg(raw) {
  let u = null;
  try { u = new URL(String(raw)); } catch {}
  if (!u || !/^https?:$/.test(u.protocol)) throw new UsageError(`--origin must be the dev server's http(s) address, e.g. http://localhost:5173, got "${raw === true ? '' : raw}"`);
  return u.origin;
}

export function assertSlug(name) {
  if (!/^[a-z0-9-]+$/.test(name || '')) throw new UsageError(`name must be lowercase letters, digits and dashes ([a-z0-9-]), got "${name ?? ''}"`);
  return name;
}

/**
 * Flag parser: --key value, --key=value, --flag, positionals. Keys in `boolean`
 * never take a value. With `value` given too, those are all the flags there are:
 * a mistyped one is refused, rather than ignored along with the word after it.
 */
export function parseArgs(argv, { boolean = [], repeat = [], value } = {}) {
  const out = { _: [] }, known = value && new Set([...boolean, ...repeat, ...value, 'help']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) { out._.push(a); continue; }
    const eq = a.indexOf('='), key = a.slice(2, eq < 0 ? undefined : eq), given = eq < 0 ? undefined : a.slice(eq + 1);
    if (known && !known.has(key)) throw new UsageError(`unknown flag --${key}${near(key, known)}`);
    if (given !== undefined && boolean.includes(key)) throw new UsageError(`--${key} takes no value`);
    const next = given ?? argv[i + 1];
    if (boolean.includes(key) || next === undefined || (given === undefined && next.startsWith('--'))) out[key] = true;
    else { out[key] = repeat.includes(key) && out[key] !== undefined ? [].concat(out[key], next) : next; if (given === undefined) i++; }
  }
  return out;
}
/** parseArgs for a command with nothing else to clean up first: a wrong flag is said and ends it. */
export function flags(opts, argv = process.argv.slice(2)) { try { return parseArgs(argv, opts); } catch (e) { return exitOnUsage(e); } }
/** ". Did you mean --x?" when one flag is a letter or two away. */
function near(key, known) {
  const distance = (a, b) => { let row = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); row = next; } return row[b.length]; };
  const best = [...known].map((k) => [distance(key, k), k]).sort((a, b) => a[0] - b[0])[0];
  return best && best[0] <= 2 ? `. Did you mean --${best[1]}?` : '';
}

/** A word for a shell command somebody copies: quoted when it needs it. */
export const quoted = (word) => (/^[\w@%+=:,./-]+$/.test(word) ? word : `'${String(word).replace(/'/g, `'\\''`)}'`);
/** How this tool was started, for the commands it prints: nobody following the README has `show-and-tell` on their PATH. */
export function kit() {
  const entry = process.env.SHOW_AND_TELL_ENTRY || '';
  if (!/show-and-tell\.mjs$/.test(entry)) return 'show-and-tell';
  if (/[\\/]node_modules[\\/]/.test(entry)) return 'pnpm exec show-and-tell';
  return `node ${quoted(resolve(entry))}`; // whole: it gets pasted into another terminal
}
/** `--src` as a folder that is there, or the current one. */
export function srcArg(raw) {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || !statSync(raw, { throwIfNoEntry: false })?.isDirectory()) throw new UsageError(`--src needs a folder${typeof raw === 'string' ? `; there is none at ${raw} (quote a path with spaces)` : ''}.`);
  return raw;
}
