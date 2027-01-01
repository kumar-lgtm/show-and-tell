#!/usr/bin/env node
// One command from a running dev server to a live toolbar:
//
//   show-and-tell start [project dir] [--origin http://localhost:5173] [--name my-app] [--port 55930]
//                       [--critique] [--layout-intent] [--storybook] [--route-key id] [--route-hash] [--keep] [--agent codex|claude|local]
//
// It does what `install` + `serve` do, and works out what they ask for:
//   - the dev server: the one answering on a usual port (--origin to choose);
//   - the project name: package.json's, else the folder's, numbered when another copy
//     of the project has it (--name to choose);
//   - the review port: 55930, or the next free one when another project has it.
// Ctrl+C stops the review server and takes the loader line out again (--keep leaves it).
import { spawn, execFileSync } from 'node:child_process';
import { resolve, basename, relative, join } from 'node:path';
import { existsSync, statSync, readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { kit, quoted, STORE, parseArgs, DEFAULT_PORT, portArg, originArg, UsageError, exitOnUsage } from './lib.mjs';
import { validateAgent } from '../server/live-agent.js';
import { provider } from '../server/providers.js';
import { projectRoot } from '../server/project-name.js';
import { reviewName, identityNote } from '../server/review-identity.js';
import { listServers } from '../server/registry.js';
import { twin } from '../server/app.js';
import { findDevServers, chooseOrigin, freePort } from '../server/start.js';
import { stripLoader } from '../server/loader-strip.js';

const USAGE = `usage: show-and-tell start [project dir] [--origin http://localhost:5173] [--name my-app] [--port ${DEFAULT_PORT}]
                           [--critique] [--layout-intent] [--storybook] [--route-key id] [--route-hash] [--keep] [--game] [--agent codex|claude|local] [--build "<command>"]

  Adds the dev-only loader line, starts the review server beside your dev server,
  and prints the page to open. Ctrl+C stops it and takes the line out again.`;
if (process.argv.slice(2).some((a) => a === '--help' || a === '-h')) { console.log(USAGE); process.exit(0); }
const here = (f) => fileURLToPath(new URL(f, import.meta.url));
// A path as you would type it from here: relative inside this folder, whole when it is somewhere else.
const shown = (p) => { const r = relative(process.cwd(), p); return !r ? '.' : r.startsWith('..') ? p : r; };

let args, dir, name, port, origin, note = '';
try {
  args = parseArgs(process.argv.slice(2), { boolean: ['route-hash', 'critique', 'layout-intent', 'storybook', 'keep', 'framed', 'game'], value: ['agent', 'build', 'name', 'origin', 'port', 'route-key', 'story'] });
  if (args.story && (!args.storybook || typeof args.story !== 'string' || !/^[\w-]+$/.test(args.story))) throw new UsageError('Use --story with a Storybook story id.');
  dir = resolve(args._[0] || '.');
  if (!existsSync(dir)) throw new UsageError(`${dir} does not exist`);
  const root = projectRoot(statSync(dir).isFile() ? resolve(dir, '..') : dir);
  const explicit = typeof args.name === 'string' ? args.name : '';
  name = reviewName(explicit, root);
  if (!explicit) note = identityNote(name, root);

  const servers = listServers();
  const mine = servers.find((s) => s.name === name && s.kind !== 'share');
  if (mine && args.agent !== undefined) throw new UsageError('Stop the existing review server for "' + name + '" before starting a live connection.');
  if (mine && args.port === undefined) {
    const asked = typeof args.origin === 'string' ? originArg(args.origin) : null;
    if (asked && mine.origin && asked !== mine.origin && asked !== twin(mine.origin)) throw new UsageError(`The review server for "${name}" is running on port ${mine.port} for ${mine.origin}, not ${asked}. Stop that one first (Ctrl+C where it runs), then start again.`);
    // The Vite and Next.js plugins, and setup, put the toolbar in the page as it is served: nothing is missing from the file.
    let loaded = true; if (mine.kind !== 'plugin') try { execFileSync(process.execPath, [here('./install.mjs'), dir, '--check'], { stdio: 'ignore' }); loaded = false; } catch { /* exit 1: present. 2: no page file to look in */ }
    console.log(`The review server for "${name}" is already running on port ${mine.port}${mine.origin ? ` for ${mine.origin}` : ''}.\n  Read notes  ${kit()} feedback ${name} wait --src ${quoted(shown(root))}`);
    if (!loaded) console.log(`  The page doesn't load the toolbar yet. Add it with: ${kit()} install ${quoted(shown(dir))} --name ${name} --port ${mine.port}`);
    process.exit(0);
  }
  if (typeof args.origin === 'string') origin = originArg(args.origin);
  else {
    const reviewPorts = new Set(servers.map((s) => s.port));
    const picked = chooseOrigin(await findDevServers({ skip: (p) => reviewPorts.has(p) }));
    if (picked.error) throw new UsageError(picked.error);
    origin = picked.origin;
  }
  validateAgent(args.agent, origin);
  port = args.port !== undefined ? portArg(args.port, DEFAULT_PORT) : await freePort(DEFAULT_PORT);
} catch (e) {
  if (e instanceof UsageError) exitOnUsage(e);
  console.error(e.message); process.exit(1);
}

// The loader line (bin/install.mjs: entry file detection, commit filter, CRLF and all).
const installArgs = [here('./install.mjs'), dir, '--name', name, '--port', String(port), ...(args.storybook ? ['--storybook'] : []), ...(args.game ? ['--game'] : [])];
// A loader line that is already there is the person's own (`install`, earlier):
// stopping puts the file back as it was, not as if `start` had added the line.
let before = null;
// Unless it is one of ours: a `start` that was killed outright could not take it out.
const mark = join(STORE, 'loaders', `${name}.json`);
const leftBehind = (file) => { try { return JSON.parse(readFileSync(mark, 'utf8')).file === file; } catch { return false; } };
const unmark = () => { try { rmSync(mark, { force: true }); } catch { /* read-only store */ } };
try { execFileSync(process.execPath, [...installArgs, '--check'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); }
catch (e) {
  const m = e.status === 1 && /^present in (.+)$/m.exec(String(e.stdout || ''));
  if (m && !leftBehind(m[1])) { try { before = { file: m[1], bytes: readFileSync(m[1]) }; } catch { /* unreadable: treated as not there */ } }
}
const undo = (target, flags = []) => {
  if (!before) { execFileSync(process.execPath, [here('./install.mjs'), target, '--remove', ...flags], { stdio: 'ignore' }); unmark(); return `The loader line is out of ${basename(target)}.`; }
  const now = readFileSync(before.file).toString('latin1'), was = before.bytes.toString('latin1');
  if (now === was) return `${basename(before.file)} has the loader line it had before.`;
  // Only the line differs: put the old bytes back. Anything else was edited while this ran, and is left alone.
  if (stripLoader(now, before.file) !== stripLoader(was, before.file)) return `${basename(before.file)} changed while this ran: its loader line now points at port ${port} ("${name}").`;
  writeFileSync(before.file, before.bytes);
  return `${basename(before.file)} has the loader line it had before.`;
};
let installed;
try {
  const out = execFileSync(process.execPath, installArgs, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  installed = JSON.parse(out.slice(out.indexOf('{'), out.indexOf('\n}') + 2));
  installed.warnings = out.split('\n').filter((l) => l.startsWith('⚠'));
  installed.filtered = /commits leave the loader out/.test(out);
} catch (e) {
  // Ctrl+C while the line was going in: there is no server to stop yet, only the line to undo.
  if (e.signal) { try { undo(before ? before.file : dir, args.storybook ? ['--storybook'] : []); } catch {} process.exit(130); }
  console.error(String(e.stderr || e.message).trim());
  process.exit(e.status || 1);
}
if (!before && !args.keep) { try { mkdirSync(join(STORE, 'loaders'), { recursive: true }); writeFileSync(mark, JSON.stringify({ file: installed.file })); } catch { /* read-only store */ } } else unmark();
const storybook = basename(installed.file) === 'preview-head.html';

const serveArgs = [here('./serve.mjs'), '--origin', origin, '--name', name, '--port', String(port), '--src', statSync(dir).isFile() ? resolve(dir, '..') : dir,
  ...(args.agent ? ['--agent', args.agent] : []), ...(typeof args.build === 'string' ? ['--build', args.build] : []),
  ...(args.game ? ['--game'] : []), ...(args.critique ? ['--critique'] : []), ...(args['layout-intent'] ? ['--layout-intent'] : []),
  ...(args['route-hash'] ? ['--route-hash'] : []),
  ...(storybook || args.framed ? ['--framed'] : []), ...(storybook ? ['--route-key', 'id'] : typeof args['route-key'] === 'string' ? ['--route-key', args['route-key']] : [])];
// The pipe to it is how the server hears that this process is gone, however it ended.
const child = spawn(process.execPath, serveArgs, { stdio: ['pipe', 'pipe', 'inherit'], env: { ...process.env, SHOW_AND_TELL_PARENT: '1' } });
child.stdin.on('error', () => {});

/** A project made with a game library, started without --game: worth a line, never a guess. */
function maybeGame() {
  if (args.game) return '';
  try { const { dependencies = {}, devDependencies = {} } = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8')); const lib = ['three', 'phaser', 'pixi.js', '@babylonjs/core', 'babylonjs', 'kaplay', 'excalibur', 'playcanvas', 'matter-js'].find((n) => n in dependencies || n in devDependencies); return lib ? `  A game?     Start with --game and opening the toolbar stops it where it is (this project uses ${lib}).` : ''; } catch { return ''; }
}

let live = false;
child.stdout.on('data', (d) => {
  // serve's own start-up lines say the same as the summary below; anything else it prints goes through.
  const rest = String(d).split('\n').filter((l) => l && !/^(show-and-tell "|bundle |feedback → )/.test(l));
  if (live) { if (rest.length) console.log(rest.join('\n')); return; }
  if (!/^show-and-tell "/m.test(String(d))) return;
  live = true;
  const src = shown(statSync(dir).isFile() ? resolve(dir, '..') : dir);
  console.log([
    `Show and tell is live for "${name}".`,
    ``,
    `  Review at   ${origin}${storybook ? (args.story ? '/iframe.html?viewMode=story&id=' + args.story : '  (open a story)') : ''}`,
    `              The toolbar is in the bottom-right corner. Point at something and say what should change, then open Inbox to send.`,
    args.agent ? `  ${provider(args.agent).label.padEnd(12)}Send allows edits in ${src}. Open Inbox → Activity for progress.` : `  Read notes  ${kit()} feedback ${name} wait --src ${quoted(src)}`,
    ...(note ? [`  Name        ${note}`] : []),
    `  Loader in   ${shown(installed.file)}${installed.filtered ? '  (left out of commits)' : ''}`,
    ...installed.warnings.map((w) => `  ${w}`),
    ...(maybeGame() ? [maybeGame()] : []),
    ...(rest.length ? [`  ${rest.join('\n  ')}`] : []),
    `  Stop        Ctrl+C${args.keep ? '' : before ? ' (puts the loader line back as it was)' : ' (takes the loader line out again)'}`,
    ``,
  ].join('\n'));
});

let stopping = false;
function stop(code = 0) {
  if (stopping) return; stopping = true;
  if (child.exitCode == null) child.kill('SIGTERM');
  if (!args.keep) {
    try { console.log(`\nStopped. ${undo(installed.file)}`); }
    catch { console.log(`\nStopped. Could not remove the loader line: run show-and-tell install ${installed.file} --remove`); }
  } else console.log('\nStopped. The loader line is still in place (--keep).');
  process.exit(code);
}
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(sig, () => stop(0));
child.on('exit', (code) => stop(code ?? 1));
