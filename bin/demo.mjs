#!/usr/bin/env node
// Try it with nothing set up:
//
//   show-and-tell demo [--port 8123] [--critique] [--agent codex|claude|local]
//
// Serves the sample pricing page that ships with the tool, with the toolbar on
// it, and starts a review server for it under the name "demo". Nothing is
// written to any project: the loader line is added as the page is served.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, realpathSync } from 'node:fs';
import { join, normalize, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kit, quoted, parseArgs, ROOT, STORE, UsageError, DEFAULT_PORT, portArg, exitOnUsage } from './lib.mjs';
import { loaderGate } from '../server/loader-tag.js';
import { listServers } from '../server/registry.js';
import { freePort, withLoader } from '../server/start.js';
import { provider } from '../server/providers.js';
import { readPlainFile, realPathInside } from '../server/plain-file.js';

if (process.argv.slice(2).some((a) => a === '--help' || a === '-h')) {
  console.log('usage: show-and-tell demo [--port 8123] [--critique] [--agent codex|claude|local]\n\n  A sample page with the toolbar on it, to try a review round. Ctrl+C stops it.');
  process.exit(0);
}
const NAME = 'demo';
let dir = join(ROOT, 'example');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.woff2': 'font/woff2' };

let args, pagePort, reviewPort;
try {
  args = parseArgs(process.argv.slice(2), { boolean: ['critique'], value: ['agent', 'port'] });
  if (args.agent !== undefined) provider(args.agent);
  pagePort = args.port !== undefined ? portArg(args.port, 8123) : await freePort(8123);
  const running = listServers().find((s) => s.name === NAME && s.kind !== 'share');
  if (running && args.agent) throw new UsageError('Stop the current demo before starting a live demo.');
  if (running) { console.log(`The demo is already running: open ${running.origin || `the page for port ${running.port}`}`); process.exit(0); }
  reviewPort = await freePort(DEFAULT_PORT + 20);
  if (args.agent) {
    const copy = join(STORE, 'demo-workspace');
    if (!existsSync(copy)) cpSync(dir, copy, { recursive: true });
    dir = copy;
  }
  dir = realpathSync(dir);
} catch (e) { exitOnUsage(e); }
const origin = `http://localhost:${pagePort}`;
const gate = loaderGate({ port: reviewPort, name: NAME });

const pages = createServer((req, res) => {
  const no = (status) => { res.writeHead(status, { 'Content-Type': 'text/plain' }); res.end(status === 400 ? 'Bad request' : 'Not found'); };
  let file, body;
  // A path that won't parse (`/%`, `//`) or names a folder (`/%2F`) is that request's problem, not the server's.
  try {
    const path = decodeURIComponent(new URL(req.url, origin).pathname);
    const rel = normalize(path === '/' ? '/fieldnote.html' : path).replace(/^([/\\]|\.\.)+/, '');
    file = realPathInside(dir, rel);
    if (!file) return no(404);
    body = readPlainFile(file);
  } catch (e) { return no(e instanceof URIError || e.code === 'ERR_INVALID_URL' ? 400 : 404); }
  const type = TYPES[extname(file).toLowerCase()] || 'application/octet-stream';
  if (type.startsWith('text/html')) body = Buffer.from(withLoader(body.toString('utf8'), gate));
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(body);
});
pages.on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${pagePort} is taken. Pass another: --port <n>` : e.message); process.exit(1); });
pages.listen(pagePort, '127.0.0.1', () => {
  const child = spawn(process.execPath, [fileURLToPath(new URL('./serve.mjs', import.meta.url)), '--origin', origin, '--name', NAME, '--port', String(reviewPort), '--src', dir, ...(args.agent ? ['--agent', args.agent] : []), ...(args.critique ? ['--critique'] : [])],
    { stdio: ['ignore', 'pipe', 'inherit'] });
  let live = false;
  child.stdout.on('data', (d) => {
    // Whose plan or key this uses.
    const connected = /^\S+ connected \(uses .+?\)/m.exec(String(d));
    if (connected) console.log(connected[0] + '.');
    if (live || !/^show-and-tell "/m.test(String(d))) return;
    live = true;
    console.log([
      'Show and tell demo',
      '',
      `  1. Open        ${origin}`,
      '  2. Review      Click the toolbar (bottom right), point at anything on the page and say what should change.',
      '                 E edits text in place, T tweaks spacing and colour, V takes it by voice. Open Inbox to send.',
      ...(args.agent ? [
        '  3. Follow      Open Inbox → Activity for progress. Answer questions in the inbox.',
        `                 ${provider(args.agent).label} edits a sample copy in ${dir}.`,
      ] : [
        `  3. Read notes  ${kit()} feedback ${NAME} list        (in another terminal; a coding agent runs \`wait\`)`,
        `  4. Answer      ${kit()} feedback ${NAME} resolve <id> "what changed"`,
      ]),
      '',
      `  Ctrl+C stops the demo. To use it on your own app: ${kit()} start`,
      '',
    ].join('\n'));
  });
  const stop = () => { if (child.exitCode == null) child.kill('SIGTERM'); pages.close(); process.exit(0); };
  // However this process ends, the review server it started ends with it: a
  // leftover one would make the next `demo` say "already running" for a dead page.
  process.on('exit', () => { if (child.exitCode == null) child.kill('SIGTERM'); });
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, stop);
  child.on('exit', (code) => { pages.close(); process.exit(code ?? 1); });
});
