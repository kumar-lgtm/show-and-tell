#!/usr/bin/env node
// Review server for a project's OWN dev server (Vite, Next, Astro, Storybook, plain HTML…).
//
//   show-and-tell serve --origin http://localhost:5173 --name my-app [--port 55930]
//                        [--framed] [--route-key id] [--route-hash] [--critique] [--layout-intent] [--src <dir>] [--agent codex|claude|local] [--build "<command>"]
//
// --build is run in --src after each live edit, before the change is checked.
//
// --src is the project's source folder (default: the current directory). Copy edit
// mode reads the copy in it, so strings that never sit in the DOM can be edited too.
// It runs beside the dev server: the page loads /loader.js from here (`show-and-tell
// install` adds that one gated line), and every write lands in a per-project
// SQLite store (notes and the shared keys) that `show-and-tell feedback` reads.
import { realpathSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { kit, srcArg, flags, UsageError, bundlePath, assertSlug, DEFAULT_PORT, portArg, originArg, exitOnUsage } from './lib.mjs';
import { createLiveAgent, validateAgent } from '../server/live-agent.js';
import { provider } from '../server/providers.js';
import { createReviewApp } from '../server/app.js';
import { registerServer, serverOn } from '../server/registry.js';
import { filmPictures } from '../server/pictures.js';
import { setMediaRoot } from '../server/media-root.js';
import { createBuild } from '../server/build.js';

const args = flags({ boolean: ['route-hash', 'framed', 'critique', 'layout-intent', 'game'], value: ['agent', 'build', 'media', 'name', 'origin', 'port', 'preview-root', 'route-key', 'src'] });
const wantsHelp = args.help || args.h || process.argv.includes('-h');
if (wantsHelp || !args.origin || !args.name) {
  (wantsHelp ? console.log : console.error)('usage: show-and-tell serve --origin http://localhost:5173 --name <slug> [--port 55930] [--framed] [--route-key id] [--route-hash] [--critique] [--layout-intent] [--game] [--src <dir>] [--agent codex|claude|local] [--build "<command>"]');
  process.exit(wantsHelp ? 0 : 2);
}
let name, port, origin, payer;
try {
  name = assertSlug(args.name);
  port = portArg(args.port, DEFAULT_PORT);
  origin = originArg(args.origin);
  validateAgent(args.agent, origin);
  if (args.agent) {
    if (typeof args.src !== 'string' || !args.src.trim() || !statSync(args.src, { throwIfNoEntry: false })?.isDirectory())
      throw new UsageError('Live edits require --src <project folder>.');
    args.src = realpathSync(args.src);
    payer = provider(args.agent).check();
  }
} catch (e) { exitOnUsage(e); }
const base = `http://127.0.0.1:${port}`;
// A host that shows its pages inside its own frame and routes by query (Storybook: every story is
// /iframe.html?id=…): --framed lets the toolbar mount in the frame, --route-key id files notes per
// story instead of per pathname (toolbar/page-key.js). Both off by default.
const routeKey = typeof args['route-key'] === 'string' ? (args['route-key'] === 'search' ? 'search' : args['route-key'].split(',').map((s) => s.trim()).filter(Boolean)) : null;
// --critique shows the agent's own notes (`feedback annotate`, the MCP `annotate` tool) as
// amber markers and a panel; --layout-intent asks the reviewer what a drag in layout mode
// meant. Both are in the bundle and off by default (server/app.js).
const config = {
  ...(args.framed === true ? { framed: true } : {}),
  ...(routeKey ? { routeKey } : {}), ...(args['route-hash'] === true ? { routeHash: true } : {}),
  ...(args.critique === true ? { critique: true } : {}),
  ...(args['layout-intent'] === true ? { layoutIntent: true } : {}),
  ...(args.game === true ? { game: true } : {}),
  // The player (`show-and-tell open`): a finished film has no text or styles to change in place, and shows a new version by itself.
  ...(typeof args.media === 'string' ? { media: true, edit: false, tweak: false, copyView: false, fresh: false } : {}),
};

// Started by `start`: when that is killed outright, don't stay behind holding the port.
if (process.env.SHOW_AND_TELL_PARENT === '1') {
  const gone = () => process.kill(process.pid, 'SIGTERM');
  process.stdin.on('end', gone).on('error', gone).resume();
}

let src; try { src = srcArg(args.src) ?? process.cwd(); } catch (e) { exitOnUsage(e); }
let liveAgent;
if (args.agent) {
  try { liveAgent = createLiveAgent({ name, src, origin, agent: args.agent, plannerPath: process.env.SHOW_AND_TELL_LOCAL_PLANNER, ...(typeof args.build === 'string' && args.build.trim() ? { build: createBuild({ command: args.build, src }) } : {}) }); }
  catch (e) { exitOnUsage(e); }
  process.once('exit', liveAgent.close);
}
let app;
try { app = createReviewApp({ name, base, origins: [origin, base], config, src, voiceLocal: true, liveAgent,
  previewRoot: args.game && typeof args['preview-root'] === 'string' ? realpathSync(args['preview-root']) : undefined,
  ...(typeof args.media === 'string' ? { onNote: (note) => { filmPictures(name, note, args.media).catch(() => {}); } } : {}) }); }
catch (e) { console.error(e.message); process.exit(1); }
setMediaRoot(name, typeof args.media === 'string' ? args.media : null);
const server = createServer((req, res) => { app.handler(req, res).catch((e) => { console.error(e); if (!res.headersSent) res.writeHead(500); res.end(); }); });
server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    const owner = serverOn(port);
    console.error(owner
      ? `Port ${port} is taken by the review server for "${owner.name}" (pid ${owner.pid}, origin ${owner.origin}).${owner.name === name ? ' It is this project: use it.' : ' Leave it running and pass a free --port to both serve and install.'}`
      : `Port ${port} is taken by something else. Pass a free --port to both serve and install. (\`show-and-tell servers\` lists the review servers.)`);
  } else console.error(e.message);
  process.exit(1);
});
server.listen(port, '127.0.0.1', () => {
  registerServer({ port, name, origin });
  console.log(`show-and-tell "${name}" on ${base}  ·  accepts ${[...app.allowed].join(', ')}`);
  console.log(`bundle ${bundlePath()}`);
  const modes = [config.critique && 'critique', config.layoutIntent && 'layout intent'].filter(Boolean);
  if (modes.length) console.log(`modes: ${modes.join(', ')}`);
  console.log(liveAgent ? `${liveAgent.label} connected${payer ? ` (uses ${payer})` : ''}. Send allows edits in ${src}.` : `feedback → ${kit()} feedback ${name} list`);
});
