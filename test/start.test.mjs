// `show-and-tell start` and `demo` (server/start.js): find the dev server and a
// free port without being told, and add the loader to a served page only.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { findDevServers, chooseOrigin, freePort, probePort, probePortDetail, withLoader, DEV_PORTS } from '../server/start.js';
import { tree, cli, cleanup, CLI, STORE, uniqueName } from './_seed.mjs';

const dirs = [];
after(() => cleanup(...dirs));
/** Run `start` until it is live (or its server could not start), stop it, and return what it printed. */
function startThenStop(args, cwd) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [CLI, 'start', ...args], { cwd, env: { ...process.env, SHOW_AND_TELL_STORE: STORE }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const guard = setTimeout(() => child.kill('SIGKILL'), 20000);
    const on = (d) => { out += d; if (/is live for/.test(out) && !child.killed) child.kill('SIGINT'); };
    child.stdout.on('data', on); child.stderr.on('data', on);
    child.on('exit', () => { clearTimeout(guard); done(out); });
  });
}

test('findDevServers: the ports that answer, in order, never a review server\'s own port', async () => {
  const up = new Set([3000, 5173, 55930]);
  const probe = async (p) => (up.has(p) ? `http://localhost:${p}` : null);
  assert.deepEqual(await findDevServers({ ports: [5173, 3000, 4321, 55930], probe, skip: (p) => p === 55930 }), ['http://localhost:5173', 'http://localhost:3000']);
  assert.deepEqual(await findDevServers({ ports: [4321], probe }), []);
  assert.ok(DEV_PORTS.includes(5173) && DEV_PORTS.includes(3000) && DEV_PORTS.includes(4321) && DEV_PORTS.includes(6006));
  assert.ok(!DEV_PORTS.includes(5000) && !DEV_PORTS.includes(7000), 'macOS answers on these itself');
});

test('probePort: any HTTP answer counts; localhost first, then 127.0.0.1; nothing there is null', async () => {
  const asked = [];
  const only127 = async (url) => { asked.push(url); if (url.includes('localhost')) throw new Error('ECONNREFUSED'); return { status: 404 }; };
  assert.equal(await probePort(8080, { fetchImpl: only127 }), 'http://127.0.0.1:8080');
  assert.deepEqual(asked, ['http://localhost:8080/', 'http://127.0.0.1:8080/']);
  assert.equal(await probePort(8080, { fetchImpl: async () => { throw new Error('refused'); } }), null);
});

// A cold Next.js or Astro dev server compiles `/` on its first request: it has
// taken the connection and says nothing for seconds (code review, 2026-12-12).
test('probePort: a server that is listening but slow to answer still counts', async (t) => {
  const timeout = async () => { throw new DOMException('The operation was aborted due to timeout', 'TimeoutError'); };
  assert.equal(await probePort(3000, { fetchImpl: timeout }), 'http://localhost:3000');
  // For real: a listener that accepts and never answers, and a port nobody listens on.
  const { createServer } = await import('node:net');
  const held = [];
  const silent = createServer((socket) => { held.push(socket); });
  await new Promise((r) => silent.listen(0, '127.0.0.1', r));
  const port = silent.address().port;
  t.after(() => { for (const s of held) s.destroy(); silent.close(); });
  assert.match(await probePort(port, { timeoutMs: 200 }), new RegExp(`^http://(localhost|127\\.0\\.0\\.1):${port}$`));
  const gone = createServer(); await new Promise((r) => gone.listen(0, '127.0.0.1', r));
  const closed = gone.address().port; await new Promise((r) => gone.close(r));
  assert.equal(await probePort(closed, { timeoutMs: 200 }), null);
  assert.deepEqual(await probePortDetail(3000, { fetchImpl: timeout }), { origin: 'http://localhost:3000', slow: true });
});

test('findDevServers: one that answered is believed before one that only took the connection', async () => {
  const probe = async (p) => ({ 3000: { origin: 'http://localhost:3000', slow: true }, 5173: { origin: 'http://localhost:5173', slow: false } })[p] || null;
  assert.deepEqual(await findDevServers({ ports: [3000, 5173, 8080], probe }), ['http://localhost:5173'], 'a hung process does not make it "several"');
  const onlySlow = async (p) => (p === 3000 ? { origin: 'http://localhost:3000', slow: true } : null);
  assert.deepEqual(await findDevServers({ ports: [3000, 5173], probe: onlySlow }), ['http://localhost:3000'], 'a cold dev server alone is still found');
});

test('chooseOrigin: one is the answer; none or several say what to pass', () => {
  assert.deepEqual(chooseOrigin(['http://localhost:5173']), { origin: 'http://localhost:5173' });
  assert.match(chooseOrigin([]).error, /Start your app's dev server first.*--origin/);
  assert.match(chooseOrigin(['http://localhost:5173', 'http://localhost:3000']).error, /Several dev servers.*--origin http:\/\/localhost:5173/);
});

test('freePort: the next free one, never a taken one; gives up with what to pass', async () => {
  const taken = new Set([55930, 55931]);
  assert.equal(await freePort(55930, { isFree: async (p) => !taken.has(p) }), 55932);
  await assert.rejects(freePort(1, { tries: 3, isFree: async () => false }), /No free port between 1 and 3\. Pass --port/);
});

test('withLoader: before </head>, or first when there is none; the rest of the page is unchanged', () => {
  const page = '<!doctype html><html><head><title>x</title></head><body>hi</body></html>';
  const out = withLoader(page, 'GATE()');
  assert.equal(out, '<!doctype html><html><head><title>x</title><script>GATE()</script></head><body>hi</body></html>');
  assert.equal(withLoader('<p>bare</p>', 'G'), '<script>G</script><p>bare</p>');
});

test('start: stopping takes out the line it added, and leaves a line that was already there as it was', async () => {
  const html = '<html>\n<head>\n  <title>x</title>\n</head>\n<body>hi</body>\n</html>\n';
  const dir = tree({ 'index.html': html }); dirs.push(dir);
  const file = join(dir, 'index.html');
  const name = uniqueName('start');
  // Its own line: gone again afterwards, whether the server came up or could not bind a port.
  const first = await startThenStop([dir, '--origin', 'http://localhost:1', '--name', name, '--port', '55991'], dir);
  assert.match(first, /Stopped\. The loader line is out of index\.html\./, first);
  assert.equal(readFileSync(file, 'utf8'), html);
  // The person's own line, for another port: back exactly as it was.
  assert.equal(cli(['install', file, '--name', name, '--port', '55931']).code, 0);
  const theirs = readFileSync(file, 'utf8');
  assert.match(theirs, /55931/);
  const second = await startThenStop([dir, '--origin', 'http://localhost:1', '--name', name, '--port', '55991'], dir);
  assert.match(second, /Stopped\. index\.html has the loader line it had before\./, second);
  assert.equal(readFileSync(file, 'utf8'), theirs);
});

test('start killed outright: its server goes too, and the next start takes the old line out', { timeout: 60000 }, async (t) => {
  const { once } = await import('node:events'), { listServers } = await import('../server/registry.js');
  const html = '<!doctype html><html><head><title>t</title></head><body><p>Hi</p></body></html>\n';
  const dir = tree({ 'index.html': html }), file = join(dir, 'index.html'), name = uniqueName('killed'), port = await freePort(56050); dirs.push(dir);
  const args = [dir, '--origin', 'http://localhost:1', '--name', name, '--port', String(port)];
  const child = spawn(process.execPath, [CLI, 'start', ...args], { cwd: dir, env: { ...process.env, SHOW_AND_TELL_STORE: STORE }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { try { child.kill('SIGKILL'); } catch {} });
  await new Promise((ready) => { let out = ''; child.stdout.on('data', (d) => { out += d; if (/is live for/.test(out)) ready(); }); });
  const gone = once(child, 'exit'); child.kill('SIGKILL'); await gone;
  for (let i = 0; i < 100 && listServers().some((s) => s.name === name); i++) await new Promise((r) => setTimeout(r, 50));
  assert.deepEqual(listServers().filter((s) => s.name === name), []);
  assert.notEqual(readFileSync(file, 'utf8'), html, 'nobody was there to take the line out');
  const again = await startThenStop(args, dir);
  assert.match(again, /The loader line is out of index\.html/, again);
  assert.equal(readFileSync(file, 'utf8'), html);
});

test('demo: the page with its loader, HEAD, and what is not there', { timeout: 40000 }, async (t) => {
  const { once } = await import('node:events'), { request } = await import('node:http');
  const port = await freePort(8300);
  const child = spawn(process.execPath, [CLI, 'demo', '--port', String(port)], { env: { ...process.env, SHOW_AND_TELL_STORE: STORE }, stdio: ['ignore', 'pipe', 'pipe'] });
  t.after(async () => { if (child.exitCode == null && child.signalCode == null) { const gone = once(child, 'exit'); child.kill('SIGINT'); await gone; } });
  let out = '';
  await new Promise((ready, fail) => { const on = (d) => { out += d; if (/Ctrl\+C stops the demo/.test(out)) ready(); }; child.stdout.on('data', on); child.stderr.on('data', on); child.on('exit', () => fail(new Error(out))); });
  // The path exactly as written: fetch would tidy it first.
  const ask = (path, method = 'GET') => new Promise((done, fail) => request({ host: '127.0.0.1', port, path, method, agent: false }, (res) => { let body = ''; res.on('data', (d) => { body += d; }).on('end', () => done({ status: res.statusCode, type: res.headers['content-type'], body })); }).on('error', fail).end());
  const page = await ask('/');
  assert.equal(page.status, 200); assert.match(page.type, /^text\/html/); assert.match(page.body, /loader\.js/);
  const head = await ask('/', 'HEAD'); assert.deepEqual([head.status, head.body], [200, '']);
  for (const path of ['/gone.html', '/%2F', '/../package.json', '/%2e%2e/package.json', '/%00']) assert.equal((await ask(path)).status, 404, path);
  for (const path of ['/%', '//']) assert.equal((await ask(path)).status, 400, path);
});
