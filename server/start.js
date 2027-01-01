// What `show-and-tell start` and `show-and-tell demo` need to work out for
// themselves, so nobody has to pass it: which dev server is running, and which
// port is free for the review server. Kept apart from the commands (bin/) so it
// can be tested without opening a port.
import { UsageError } from '../bin/lib.mjs';
import { createServer } from 'node:net';

// Where dev servers usually listen: Vite, Next/CRA/Remix, Astro, webpack and
// friends, Django/python, Angular, Storybook, Hugo, Gatsby/Netlify, Ghost,
// Jekyll/Phoenix. Not 5000 or 7000: macOS answers on both (AirPlay).
export const DEV_PORTS = [5173, 5174, 3000, 3001, 4321, 8080, 8000, 4200, 6006, 1313, 8888, 2368, 4000, 8081];

/**
 * The origin that answers on `port` (any HTTP answer counts), or null.
 *
 * A server that took the connection and has not answered yet counts too: a dev
 * server compiles `/` on its first request (Next.js, Astro), which takes
 * seconds, and `start` said "No dev server found" while one was running. On
 * this machine a closed port refuses at once, so a timeout means something is
 * listening.
 */
export async function probePort(port, opts) {
  return (await probePortDetail(port, opts))?.origin ?? null;
}

/** As probePort, and whether the answer was only a connection (`slow`), not HTTP yet. */
export async function probePortDetail(port, { timeoutMs = 700, fetchImpl = fetch } = {}) {
  // A dev server may listen on ::1 only (Vite on a recent Node) or 127.0.0.1 only.
  for (const host of ['localhost', '127.0.0.1']) {
    try {
      await fetchImpl(`http://${host}:${port}/`, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) });
      return { origin: `http://${host}:${port}`, slow: false };
    } catch (e) {
      if (e?.name === 'TimeoutError' || e?.name === 'AbortError') return { origin: `http://${host}:${port}`, slow: true };
      /* otherwise nothing there, or not HTTP */
    }
  }
  return null;
}

/**
 * Dev servers answering right now, in the order of `ports`. One that answered
 * over HTTP is believed before one that only took the connection: a hung
 * process on another port must not turn one running app into "several".
 * @param {object} [o]
 * @param {number[]} [o.ports]
 * @param {(port: number) => Promise<string|{origin: string, slow?: boolean}|null>} [o.probe]
 * @param {(port: number) => boolean} [o.skip]   ports that are review servers, not apps
 */
export async function findDevServers({ ports = DEV_PORTS, probe = probePortDetail, skip = () => false } = {}) {
  const found = (await Promise.all(ports.map((p) => (skip(p) ? null : probe(p))))).filter(Boolean)
    .map((f) => (typeof f === 'string' ? { origin: f, slow: false } : f));
  const answered = found.filter((f) => !f.slow);
  return (answered.length ? answered : found).map((f) => f.origin);
}

/** One answer or a message saying what to do. */
export function chooseOrigin(found) {
  if (found.length === 1) return { origin: found[0] };
  if (!found.length) return { error: 'No dev server found on the usual ports. Start your app\'s dev server first, or say where it is: --origin http://localhost:<port>' };
  return { error: `Several dev servers are running: ${found.join(', ')}. Say which one to review: --origin ${found[0]}` };
}

/** Can this process listen on 127.0.0.1:<port>? */
export function portFree(port) {
  return new Promise((resolve, reject) => {
    const s = createServer();
    // Taken is an answer. Not being allowed to listen at all is another problem, and no port fixes it.
    s.once('error', (e) => (/^(?:EPERM|EACCES)$/.test(e.code) ? reject(new UsageError(`This shell isn't allowed to open a local port (${e.code}). Run the command outside the sandbox, or allow local ports in its settings.`)) : resolve(false)));
    s.listen(port, '127.0.0.1', () => s.close(() => resolve(true)));
  });
}

/**
 * The first free port at or after `from`. Another project's review server is
 * never stopped to make room: the next port is taken instead.
 */
export async function freePort(from, { tries = 30, isFree = portFree } = {}) {
  for (let p = from; p < from + tries; p++) if (await isFree(p)) return p;
  throw new UsageError(`No free port between ${from} and ${from + tries - 1}. Pass --port.`);
}

/** A demo page with the loader line added at serve time (the file on disk is not touched). */
export function withLoader(html, gate) {
  const tag = `<script>${gate}</script>`;
  const at = html.search(/<\/head\s*>/i);
  return at < 0 ? tag + html : html.slice(0, at) + tag + html.slice(at);
}
