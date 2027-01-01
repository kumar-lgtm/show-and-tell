#!/usr/bin/env node
// Review something that is already finished: a film, a sound, a picture, or a
// game or page exported to an .html file.
//
//   show-and-tell open <file or folder> [--src <where it is made>] [--name my-film] [--port 8130]
//                      [--agent codex|claude] [--build "<command that renders it>"]
//
// Opens a player that steps by frame, with the toolbar on it. Notes carry the
// frame, the shot and the place pointed at. Rendering again to the same name
// shows the new version at the same moment. The file itself is only read.
// A game runs as it is; opening the toolbar stops it where it stands.
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { kit, quoted, parseArgs, UsageError, DEFAULT_PORT, portArg, exitOnUsage, assertSlug } from './lib.mjs';
import { loaderGate, sanitizeName } from '../server/loader-tag.js';
import { listServers } from '../server/registry.js';
import { freePort, portFree } from '../server/start.js';
import { provider } from '../server/providers.js';
import { needFfmpeg, isMedia } from '../server/media.js';
import { mediaRoot, setMediaRoot } from '../server/media-root.js';
import { createPlayer, mediaIn } from '../server/player.js';
import { createPages, isPage } from '../server/pages.js';

const USAGE = `usage: show-and-tell open <file or folder> [--src <folder it is made from>] [--name my-film] [--port 8130]
                           [--agent codex|claude] [--build "<command that renders it>"]

  A finished film, sound or picture opens in a player; an .html game or page opens as it is.
  Render again to the same file name and the player shows the new version.`;
if (process.argv.slice(2).some((a) => a === '--help' || a === '-h')) { console.log(USAGE); process.exit(0); }

let args, target, game, player, playerOn, name, src, pagePort, reviewPort;
try {
  args = parseArgs(process.argv.slice(2), { value: ['agent', 'build', 'name', 'port', 'src'] });
  if (!args._[0]) throw new UsageError(USAGE);
  target = resolve(args._[0]);
  if (!existsSync(target)) throw new UsageError(`${target} does not exist.`);
  const folder = statSync(target).isDirectory();
  game = !folder && isPage(target);
  if (!folder && !game && !isMedia(target)) throw new UsageError(`${basename(target)} is not a film, sound, picture or .html file. For a project with a dev server, run that and use show-and-tell start${' '}(with --game for a game).`);
  if (!game && !mediaIn(target).files.length) throw new UsageError(`There are no films, sounds or pictures in ${target}.`);
  if (!game) needFfmpeg();
  src = resolve(typeof args.src === 'string' ? args.src : folder ? target : dirname(target));
  if (!existsSync(src) || !statSync(src).isDirectory()) throw new UsageError(`${src} is not a folder.`);
  if (args.agent !== undefined) provider(args.agent);
  if (args.build === true) throw new UsageError('--build needs the command that renders it, in quotes.');
  // Notes are kept by name. Two films called final.mp4 are two reviews, and index.html says nothing: use its folder.
  const root = folder ? target : dirname(target), plain = basename(target, extname(target));
  name = assertSlug(typeof args.name === 'string' ? args.name : sanitizeName(folder ? basename(target) : /^index$/i.test(plain) ? basename(root) : plain) || 'media');
  const other = mediaRoot(name);
  if (typeof args.name !== 'string' && other && other !== realpathSync(root)) { name = assertSlug(`${name.slice(0, 50)}-${createHash('sha1').update(realpathSync(root)).digest('hex').slice(0, 5)}`); console.log(`"${other}" already has notes under that name, so these are kept as "${name}".`); }
  const mine = listServers().find((s) => s.name === name && s.kind !== 'share');
  if (mine) throw new UsageError(`A review named "${name}" is already running${mine.origin ? ` at ${mine.origin}` : ''}. Use that one, or pass another --name.`);
  pagePort = args.port !== undefined ? portArg(args.port, 8130) : await freePort(8130);
  reviewPort = await freePort(DEFAULT_PORT);
  playerOn = (port) => (game ? createPages({ target, gate: loaderGate({ port, name, game: true }) }) : createPlayer({ target, gate: loaderGate({ port, name }) }));
  player = playerOn(reviewPort);
} catch (e) { exitOnUsage(e); }

let origin;
const shown = (p) => { const r = relative(process.cwd(), p); return !r ? '.' : r.startsWith('..') ? p : r; };
const pages = createServer((req, res) => player.handler(req, res));
// Two of these started together both find the same port free. The later one takes the next.
let child, tries = 0;
pages.on('error', async (e) => {
  if (e.code === 'EADDRINUSE' && args.port === undefined && tries++ < 10) { pagePort = await freePort(pagePort + 1); return pages.listen(pagePort, '127.0.0.1'); }
  console.error(e.code === 'EADDRINUSE' ? `Port ${pagePort} is taken. Pass another: --port <n>` : e.message); process.exit(1);
});
pages.on('listening', () => { origin = `http://localhost:${pagePort}`; review(); });
pages.listen(pagePort, '127.0.0.1');

function review() {
  const run = child = spawn(process.execPath, ['--no-warnings', fileURLToPath(new URL('./serve.mjs', import.meta.url)), '--origin', origin, '--name', name, '--port', String(reviewPort), '--src', src, ...(game ? ['--game', '--preview-root', player.root] : ['--media', player.root]),
    ...(args.agent ? ['--agent', args.agent] : []), ...(typeof args.build === 'string' ? ['--build', args.build] : [])], { stdio: ['ignore', 'pipe', 'pipe'] });
  let live = false, held = '';
  run.stderr.on('data', (d) => { if (live) process.stderr.write(d); else held += d; });
  child.stdout.on('data', (d) => {
    const connected = /^\S+ connected \(uses .+?\)/m.exec(String(d));
    if (connected) console.log('  ' + connected[0] + '.');
    if (live || !/^show-and-tell "/m.test(String(d))) return;
    live = true; if (game) setMediaRoot(name, player.root); if (held) process.stderr.write(held);
    console.log([
      `Reviewing ${player.files.length > 1 ? `${player.files.length} files in ${shown(player.root)}` : player.files[0]}`,
      '',
      `  Open        ${origin}${player.files.length > 1 ? '' : player.first}`,
      ...(game ? ['  Review      Play. When something is off, press ` (left of 1) or click the toolbar: the game stops there.', '              Point at it and say what should change. Press ` again to play on.']
        : ['  Review      Space plays, the arrows step a frame, [ and ] jump between cuts, I and O mark a part.', '              Click the toolbar, point at the picture and say what should change. Open Inbox to send.']),
      args.agent ? `  ${provider(args.agent).label.padEnd(12)}Send allows edits in ${shown(src)}.${typeof args.build === 'string' ? ` Then it runs: ${args.build}` : ' It can’t render: pass --build "<command>" to see its changes.'}`
        : `  Read notes  ${kit()} feedback ${name} wait --src ${quoted(shown(src))}`,
      '  Stop        Ctrl+C',
      '',
    ].join('\n'));
  });
  run.on('exit', async (code) => {
    if (!live && tries++ < 10 && !await portFree(reviewPort)) { reviewPort = await freePort(reviewPort + 1); player = playerOn(reviewPort); return review(); }
    if (!live && held) process.stderr.write(held);
    pages.close(); process.exit(code ?? 1);
  });
}
process.on('exit', () => { if (child?.exitCode === null) child.kill('SIGTERM'); });
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => process.exit(0));
