// Builds dist/show-and-tell.js: one minified browser script made only from this
// repo's own source. Nothing is patched, and nothing comes from node_modules.
//
//   node toolbar/build.mjs                                  writes dist/show-and-tell.js
//   SHOW_AND_TELL_BUILD_OUT=/tmp/x.js node toolbar/build.mjs   writes there instead
import { build } from 'esbuild';
import { mkdir, writeFile } from 'node:fs/promises';
import { realpathSync } from 'node:fs';
import { dirname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { KEY_GUARD_BODY } from '../server/key-guard.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const ENTRY = 'toolbar/entry.jsx';
export const outFile = () => resolve(process.env.SHOW_AND_TELL_BUILD_OUT || resolve(ROOT, 'dist/show-and-tell.js'));

// The toolbar keeps running while the game under it is stopped (server/game-hold.js),
// so it uses the browser's own clock and timers, never the page's held ones.
const CLOCK = {
  'requestAnimationFrame': '__skRaf', 'window.requestAnimationFrame': '__skRaf', 'cancelAnimationFrame': '__skCaf',
  'performance.now': '__skNow', 'Date.now': '__skDate', 'Date': '__skClock',
  'setTimeout': '__skTimeout', 'window.setTimeout': '__skTimeout', 'clearTimeout': '__skClear',
  'setInterval': '__skEvery', 'window.setInterval': '__skEvery', 'clearInterval': '__skStop',
};
const NATIVE = 'var __skN=(window.__SAT_GAME__||{}).native||{raf:window.requestAnimationFrame.bind(window),caf:window.cancelAnimationFrame.bind(window),now:performance.now.bind(performance),date:Date.now.bind(Date),Date:Date,timeout:window.setTimeout.bind(window),clear:window.clearTimeout.bind(window),every:window.setInterval.bind(window),stop:window.clearInterval.bind(window)},__skRaf=__skN.raf,__skCaf=__skN.caf,__skNow=__skN.now,__skDate=__skN.date,__skClock=__skN.Date||Date,__skTimeout=__skN.timeout,__skClear=__skN.clear,__skEvery=__skN.every,__skStop=__skN.stop;';

// Our global key handlers need to see the original event inside the toolbar.
// Use the native registration captured by the loader. A stack trace cannot
// reliably distinguish an application handler from a bundled one. The guard
// wraps window, document, <html> and <body>, so all four go through here; the
// last two are looked up on use, because <body> may not exist yet.
const LISTEN = {
  'addEventListener': '__skWindow', 'window.addEventListener': '__skWindow', 'document.addEventListener': '__skDocument',
  'document.documentElement.addEventListener': '__skHtml', 'document.body.addEventListener': '__skBody',
};
const KEYS = `var __skListen=function(target){return function(t,f,o){
  var guard=window.__SAT_KEYS__;
  if(guard?.listen && /^(keydown|keyup|keypress|focusin|focusout|pointerdown|mousedown|click|touchstart)$/.test(t)) return guard.listen.call(target,t,f,o);
  return target.addEventListener(t,f,o);
}},__skWindow=__skListen(window),__skDocument=__skListen(document),__skHtml=function(t,f,o){return __skListen(document.documentElement)(t,f,o)},__skBody=function(t,f,o){return __skListen(document.body)(t,f,o)};`;

/** Why a file (relative to the repo, with /) may not be in the bundle, or null when it may. */
export function refusal(path) {
  if (/(^|\/)node_modules\//.test(path)) return `third-party code must not be in the bundle: ${path}`;
  if (path !== ENTRY && !/^(toolbar|server)(\/[\w-][\w.-]*)+\.js$/.test(path)) return `only toolbar/ and server/ .js files may be in the bundle: ${path}`;
  return null;
}

const firstParty = (root) => ({
  name: 'first-party-only',
  setup(b) {
    // Refused by name, before anything is looked up. A package, a URL and a
    // node: builtin all fail here, whether or not they are installed.
    b.onResolve({ filter: /.*/ }, ({ kind, path }) => {
      if (kind === 'entry-point' || /^\.\.?\//.test(path)) return;
      return { errors: [{ text: `only this repo's own files may be bundled, by relative path: ${path}` }] };
    });
    // The resolved file (symlinks followed), before it is read.
    b.onLoad({ filter: /.*/ }, ({ path }) => {
      const file = relative(root, path).split(sep).join('/'), text = refusal(file);
      if (text) return { errors: [{ text }] };
      // The guard is text (server/key-guard.js), and a page may forbid running text: a plain function here.
      if (file === 'server/key-guard.js') return { contents: `export function installKeyGuard(w){${KEY_GUARD_BODY}}`, loader: 'js' };
    });
  },
});

/**
 * Build in memory. Same source, same bytes, wherever the checkout is.
 * @returns {Promise<{ code: string, inputs: Record<string, number> }>} the script,
 *   and every source file with the bytes it kept in it (0: all of it was dropped).
 */
export async function bundle({ root = ROOT, logLevel = 'warning' } = {}) {
  root = realpathSync(root);
  const result = await build({
    absWorkingDir: root, entryPoints: [ENTRY], outfile: 'show-and-tell.js', write: false, metafile: true, logLevel,
    bundle: true, minify: true, platform: 'browser', format: 'iife', target: 'es2020',
    // Plain JavaScript, whatever the entry is called: JSX is a syntax error, not a React call.
    loader: { '.jsx': 'js' }, tsconfigRaw: {},
    banner: { js: NATIVE + KEYS }, define: { ...LISTEN, ...CLOCK }, plugins: [firstParty(root)],
  });
  const kept = Object.values(result.metafile.outputs)[0].inputs;
  const inputs = Object.fromEntries(Object.keys(result.metafile.inputs).sort().map((path) => [path, kept[path]?.bytesInOutput ?? 0]));
  for (const path of Object.keys(inputs)) { const text = refusal(path); if (text) throw new Error(text); }
  // An import left for the page to resolve would load code nobody checked here.
  for (const [from, { imports }] of Object.entries(result.metafile.inputs))
    for (const { path, external } of imports) if (external) throw new Error(`${from} leaves an import outside the bundle: ${path}`);
  return { code: result.outputFiles[0].text, inputs };
}

if (process.argv[1] && process.argv[1] !== '-' && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const { code, inputs } = await bundle(), out = outFile();
    await mkdir(dirname(out), { recursive: true });
    await writeFile(out, code);
    console.log(`→ ${out}  ${Buffer.byteLength(code)} bytes from ${Object.keys(inputs).length} files`);
  } catch (e) {
    if (!e.errors) console.error('✗ ' + e.message); // esbuild has already printed its own
    process.exit(1);
  }
}
