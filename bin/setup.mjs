#!/usr/bin/env node
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { join, resolve } from 'node:path';
import { kit, quoted, parseArgs, DEFAULT_PORT, portArg, assertSlug } from './lib.mjs';
import { readPlainFile } from '../server/plain-file.js';
import { planSetup, setupGate, previewPolicy, controllerBinding } from '../server/setup.js';
import { reviewIdentity, identityNote } from '../server/review-identity.js';
import { previousLaunch, rememberLaunch, previewOrigin } from '../server/launch.js';
import { freePort, portFree } from '../server/start.js';
import { acquireReviewServer, toolbarConfig } from '../server/dev-server.js';
import { createPages } from '../server/pages.js';
import { listServers } from '../server/registry.js';

const usage = `usage: show-and-tell setup [project or HTML file] [--name project] [--port review-port] [--origin http://localhost:5173] [--check] [--entry relative.html] [--story id] [--game | --no-game] [--fresh] [--view adapter.js | --view-controller name] [--preview-policy]
  Serves static HTML or starts the project's installed Vite with a dev-only loader.
  Use only with trusted projects. --origin uses start with a running server.
  --check reports the plan without importing project code or starting a server.`;

let app, review;
async function stop() {
  await app?.close();
  await review?.release();
}
async function main() {
  const args = parseArgs(process.argv.slice(2), { boolean: ['check', 'help', 'game', 'no-game', 'fresh', 'preview-policy'] });
  if (args.help || args._.includes('-h')) return console.log(usage);
  if (
    args._.length > 1 ||
    Object.keys(args).some((k) => !['_', 'name', 'port', 'origin', 'check', 'entry', 'story', 'game', 'no-game', 'fresh', 'view', 'view-controller', 'preview-policy'].includes(k)) ||
    (args.game && args['no-game']) || ['name', 'port', 'origin', 'entry', 'story', 'view', 'view-controller'].some((k) => args[k] === true)
  )
    throw new Error(usage);
  // Remember the same project after changing into its working directory.
  const target = resolve(args._[0] || '.');
  if (args.origin && !/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(args.origin))
    throw new Error('Use a local preview origin, e.g. http://localhost:2368');
  const saved = args.fresh ? {} : previousLaunch(target);
  const options = {
    entry: args.entry || (!args.origin && !args.story && saved.entry),
    story: args.story || (!args.entry && !args.origin && saved.story),
    game: args.game ? true : args['no-game'] ? false : saved.game,
  };
  const plan = planSetup(target, args.origin, options);
  const { root, entry, mode, framework, libraries, canvas, kind, game, storybook } = plan;
  if (args.view && (mode === 'server' || !/\.js$/i.test(args.view))) throw new Error('Use --view with a trusted local .js file and a static or Vite preview.');
  if (args['preview-policy'] && mode !== 'static') throw new Error('--preview-policy is only for local static exports.');
  // Explicit, local browser code only. Never discover or remember a script.
  if (args['view-controller'] && (args.view || mode==='server' || game))
    throw new Error('Use --view-controller alone in a static or Vite presentation.');
  const controller = args.view || mode==='server' || game ? undefined :
    args['view-controller'] || (args.entry || args.story ? undefined : saved.controller);
  const binding=controllerBinding(controller);
  const view = args.view ? readPlainFile(args.view, {max:65536}).toString('utf8') : '';
  if (/<\/script/i.test(view)) throw new Error('A view adapter must not include script tags.');
  const name = assertSlug(args.name ?? reviewIdentity(root, { check: !!args.check || ['choose','build'].includes(mode) }));
  const requested = args.port === undefined ? DEFAULT_PORT : portArg(args.port, DEFAULT_PORT);
  const route = { server: 'existing dev server', vite: 'Vite dev server', static: 'read-only HTML preview',
    choose: 'choose a preview', build: 'custom build' }[mode];
  console.log(`Show and tell · ${name} · ${route}`);
  if (!args.name && identityNote(name, root)) console.log("  " + identityNote(name, root));
  const signals = [kind, framework, ...libraries, canvas && 'canvas', game && 'game controls'].filter(Boolean);
  if (signals.length) console.log('  Detected    ' + signals.join(', '));
  if (binding) console.log('  Slides      Checking '+controller+' in the preview. Open More to see whether the controller is available.');
  else if (game) console.log('  Target      Saved game frame. A game state hook also allows return to a stop.');
  else if (kind==='HyperFrames') console.log('  Target      Timeline and clips when the player is present, otherwise video frames or elements.');
  else if (storybook) console.log('  Target      Notes follow the selected story.');
  else if (canvas || libraries.includes('three') || libraries.includes('@react-three/fiber'))
    console.log('  Target      Detect 3D objects, slide controls and camera at runtime. Otherwise save a canvas point. For a custom deck try --view-controller deck.');
  else if(mode==='static' || mode==='vite') console.log('  Target      Elements, controls and media. Check More in the preview for detected views.');
  if (mode === 'choose' || mode === 'build') {
    console.log(mode === 'build' ? '  Run the project build first, then use setup on the output HTML file or --origin on its preview.'
      : '  Select one with --entry. Your choice is remembered.\n' + plan.choices.map(p => '    --entry ' + JSON.stringify(p)).join('\n'));
    if (!args.check) process.exitCode = 2;
    return;
  }
  if (mode === 'server') {
    const tip = 'Start ' + (kind || 'your dev server') + ' first. Pass --origin to select it. The local loader is temporary.';
    if (args.check) return console.log('  ' + tip);
    const origin = args.origin || await previewOrigin(kind, saved.origin);
    if (!origin) throw new Error(tip);

    process.argv = [...process.argv.slice(0,2), target, '--origin', origin, '--name', name,
      ...(args.port ? ['--port', args.port] : []), ...(storybook ? ['--storybook'] : []), ...(options.story ? ['--story',options.story] : []), ...(game ? ['--game'] : [])];
    rememberLaunch(target, { origin: new URL(origin).origin, story: options.story, game: options.game });
    return import('./start.mjs');
  }
  console.log('  Entry       ' + plan.selected + (plan.storyId ? ' · ' + plan.storyId + ' (change with --story)' : ''));
  if (kind === 'HyperFrames') console.log('  Film        Use --entry review.html for renders, --entry index.html for the composition, or --origin for a running preview.');
  if (game) console.log('  Game        Close the toolbar to play. Use --no-game to keep the page running.');
  console.log('  Project     In-memory loader. Same-origin frames share one toolbar.');
  if (plan.policy && !args['preview-policy']) {
    console.log('  Policy      This page may block the toolbar. For a trusted offline export use --preview-policy to allow this local review origin.');

  }
  if (args.check) return;
  // The in-process server resolves All text, agent source pointers and
  // freshness against cwd. Vite config files also expect the project root.
  process.chdir(root);
  const existing = listServers().find((s) => s.name === name && s.kind !== 'share');
  if (existing)
    throw new Error(`A review named "${name}" is running on port ${existing.port}. Reuse it or pass a different --name.`);
  const port = args.port ? requested : await freePort(requested);
  const controls = game || options.game === false ? game : undefined;
  const adapter = binding + (view ? '\n;(()=>{\n' + view + '\n})();' : '');
  const gate = setupGate({port,name,game:controls}) + adapter;
  let url, previewRoot,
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
        if (!provided || adapter) return [{ tag: 'script', children: provided ? adapter : gate, injectTo: 'head-prepend' }];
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
    if (options.entry) url = new URL(options.entry.split('/').map(encodeURIComponent).join('/'), url).href;
  } else {
    const page = createPages({ target: entry, gate, directory: plan.exported ? undefined : root, transform: args['preview-policy'] ? html => previewPolicy(html, port) : undefined });
    previewRoot = page.root;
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
  if (plan.storyId) url += '?viewMode=story&id=' + encodeURIComponent(plan.storyId);
  const config = toolbarConfig({ game: controls, framed: storybook, routeKey: storybook ? 'id' : null });
  if (!provided) review = await acquireReviewServer({ name, port, config, previewRoot, origins: [new URL(url).origin] });
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok || !(await response.text()).includes('__SAT_THREE__'))
    throw new Error('No early observer at ' + url + '. Check the app’s HTML entry or use --origin.');
  rememberLaunch(target, { entry: options.entry, story: options.story, game: options.game, controller });
  console.log('  Review at   ' + url);
  console.log('  Shortcuts   C to comment, E to edit text, backquote (`) to toggle the toolbar');
  console.log(
    provided
      ? '  Reusing the project’s Vite integration.'
      : '  Read notes  ' + kit() + ' feedback ' + name + ' wait --src ' + quoted(root),
  );
  console.log('  Stop        Ctrl+C');
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(sig, () => stop().finally(() => process.exit(0)));
}
main().catch(async (e) => {
  console.error(e.message);
  await stop();
  process.exit(2);
});
