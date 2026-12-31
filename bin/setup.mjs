#!/usr/bin/env node
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { parseArgs, DEFAULT_PORT, portArg, assertSlug } from './lib.mjs';
import { planSetup, setupGate } from '../server/setup.js';
import { projectName } from '../server/project-name.js';
import { freePort, portFree } from '../server/start.js';
import { acquireReviewServer } from '../server/dev-server.js';
import { createPages } from '../server/pages.js';
import { listServers } from '../server/registry.js';

const usage = `usage: show-and-tell setup [project or HTML file] [--name project] [--port review-port] [--origin http://localhost:5173] [--check]
  Serves static HTML or starts the project's installed Vite with a dev-only loader.
  Use only with trusted projects. --origin uses start with a running server.
  --check reports the plan without importing project code or starting a server.`;

let app, review;
async function stop() {
  await app?.close();
  await review?.release();
}
async function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['check', 'help'] });
  if (args.help || args._.includes('-h')) return console.log(usage);
  if (
    args._.length > 1 ||
    Object.keys(args).some((k) => !['_', 'name', 'port', 'origin', 'check'].includes(k)) ||
    ['name', 'port', 'origin'].some((k) => args[k] === true)
  )
    throw new Error(usage);
  const target = args._[0] || '.';
  const { root, entry, mode, framework, libraries, canvas } = planSetup(target, args.origin);
  const name = assertSlug(args.name ?? projectName('', root));
  const requested = args.port === undefined ? DEFAULT_PORT : portArg(args.port, DEFAULT_PORT);
  const route = { server: 'existing dev server', vite: 'Vite dev server', static: 'read-only HTML preview' }[mode];
  console.log(`Show and tell · ${name} · ${route}`);
  const signals = [framework, ...libraries, canvas && 'canvas'].filter(Boolean);
  if (signals.length) console.log('  Detected    ' + signals.join(', '));
  if (mode === 'server') {
    if (args.check)
      return console.log('  Start your dev server first. Pass --origin to select it. The local loader is temporary.');
    if (!args.origin) throw new Error('Start the project’s dev server and run setup again with --origin and its local URL.');
    return import('./start.mjs');
  }
  console.log('  Project     In-memory loader. Same-origin frames share one toolbar.');
  if (args.check) return;
  // The in-process server resolves All text, agent source pointers and
  // freshness against cwd. Vite config files also expect the project root.
  process.chdir(root);
  const existing = listServers().find((s) => s.name === name && s.kind !== 'share');
  if (existing)
    throw new Error(`A review named "${name}" is running on port ${existing.port}. Reuse it or pass a different --name.`);
  const port = args.port ? requested : await freePort(requested);
  const gate = setupGate({ port, name });
  let url,
    provided = false;
  if (mode === 'vite') {
    let vite;
    try {
      const path = createRequire(join(root, 'package.json')).resolve('vite');
      vite = await import(pathToFileURL(path).href);
    } catch (e) {
      throw new Error('Could not load project Vite. Install its dependencies or pass --origin. ' + e.message);
    }
    const plugin = {
      name: 'show-and-tell-setup',
      configResolved(config) {
        provided = config.plugins.some((p) => p.name === 'show-and-tell');
        if (config.server.https || config.server.middlewareMode) throw new Error('Use --origin for this Vite configuration.');
      },
      transformIndexHtml() {
        if (!provided) return [{ tag: 'script', children: gate, injectTo: 'head-prepend' }];
      },
    };
    app = await vite.createServer({
      root,
      plugins: [plugin],
      server: {
        host: '127.0.0.1',
        open: false,
        port: await freePort(5173, { isFree: async (p) => p !== port && portFree(p) }),
        strictPort: true,
      },
    });
    await app.listen();
    url = app.resolvedUrls.local[0];
  } else {
    const page = createPages({ target: entry, gate });
    const server = createServer(page.handler);
    await new Promise((ok, no) => server.once('error', no).listen(0, '127.0.0.1', ok));
    app = {
      close: () => {
        server.close();
        server.closeAllConnections();
      },
    };
    url = 'http://127.0.0.1:' + server.address().port + page.first;
  }
  if (!provided) review = await acquireReviewServer({ name, port, origins: [new URL(url).origin] });
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok || !(await response.text()).includes('__SAT_THREE__'))
    throw new Error('No early observer at ' + url + '. Check the app’s HTML entry or use --origin.');
  console.log('  Review at   ' + url);
  console.log('  Shortcuts   C to comment, E to edit text, backquote (`) to toggle the toolbar');
  console.log(
    provided
      ? '  Reusing the project’s Vite integration.'
      : '  Read notes  show-and-tell feedback ' + name + ' wait --src ' + JSON.stringify(root),
  );
  console.log('  Stop        Ctrl+C');
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => stop().finally(() => process.exit(0)));
}
main().catch(async (e) => {
  console.error(e.message);
  await stop();
  process.exit(2);
});
