// Read metadata only. Never import an app or run a build to plan a review.
import { existsSync, readFileSync, statSync, realpathSync, readdirSync } from 'node:fs';
import { join, resolve, dirname, basename, isAbsolute } from 'node:path';
import { isPage } from './pages.js';
import { realPathInside } from './plain-file.js';
import { threeObserverScript } from './three-observe.js';
import { loaderGate } from './loader-tag.js';
import { keyGuardScript } from './key-guard.js';

function exportsIn(root, folder) {
  try {
    const dir = realPathInside(root, folder);
    return dir ? readdirSync(dir, { withFileTypes: true })
      .filter(e => e.isFile() && isPage(e.name) && !e.name.startsWith('.'))
      .map(e => join(folder, e.name)).sort() : [];
  } catch { return []; }
}

export function planSetup(path, origin, { entry: requested, story, game } = {}) {
  const target = resolve(path);
  if (!existsSync(target)) throw new Error('Project not found: ' + path);
  const file = statSync(target).isFile();
  const root = realpathSync(file ? dirname(target) : target);
  const has = f => existsSync(join(root, f));
  const pkg = has('package.json') ? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) : {};
  const deps = { ...pkg.devDependencies, ...pkg.dependencies };
  const framework = ['next','astro','@sveltejs/kit','nuxt','react-scripts','vite'].find(k => deps[k]);
  const libraries = ['three','@react-three/fiber','gsap','lenis','pixi.js','phaser','@babylonjs/core','react','vue','svelte','swiper','reveal.js','@remotion/player','motion','framer-motion','konva','fabric','mapbox-gl','maplibre-gl'].filter(k => deps[k]);
  const film = has('hyperframes.json');
  const ghost = has('default.hbs') && (has('index.hbs') || !!pkg.engines?.ghost);
  const builtStory = has('storybook-static/iframe.html') && has('storybook-static/index.json');
  const stories = has('.storybook') || builtStory;
  const storybook = !file && !requested && stories && (!!story || !has('index.html'));
  if (story && !/^[\w-]+$/.test(story)) throw new Error('Choose a story by its id.');
  if (story && !storybook) throw new Error('Use --story with a Storybook project directory.');
  if (requested && (file || origin || typeof requested !== 'string' || isAbsolute(requested) || requested.split(/[\\/]/).some(p => p.startsWith('.'))))
    throw new Error('Use --entry with a relative HTML path inside a project directory.');
  const kind = storybook ? 'Storybook' : ghost ? 'Ghost' : film ? 'HyperFrames' : undefined;
  const choices = file ? [] : ['dist','build','out'].flatMap(d => exportsIn(root,d));
  const isGame = game ?? (!!deps.phaser || !!deps.kaplay || !!deps.excalibur ||
    (/(^|[-_ ])games?([-_ ]|$)/i.test(pkg.name || basename(root)) && !!(deps.three || deps['pixi.js'])));
  const built = !file && !has('index.html') && !storybook && !ghost &&
    (choices.find(c => basename(c) === 'index.html') || (choices.length === 1 && choices[0]));
  const selected = file ? basename(target) : requested || (storybook && builtStory ? 'storybook-static/iframe.html'
    : film && has('review.html') ? 'review.html' : built || 'index.html');
  const exported = choices.includes(selected) || storybook && builtStory;
  const server = origin || !requested && !file && (ghost || storybook && !builtStory ||
    framework && !exported && !film && !storybook && (framework !== 'vite' || !has('index.html')));
  const mode = server ? 'server' : !file && framework === 'vite' && !exported && !film ? 'vite' : 'static';
  const entry = join(root, selected);
  if (!isPage(entry) && !origin) throw new Error('Choose a project directory or an HTML file.');
  if (mode !== 'server' && !existsSync(entry)) {
    if (requested) throw new Error('Missing entry. Choose another --entry inside this project.');
    if (choices.length) return { root, mode: 'choose', kind, choices, libraries, framework, game: isGame };
    if (pkg.scripts?.build) return { root, mode: 'build', kind, libraries, framework, game: isGame };
    throw new Error('No index.html here. Choose an HTML file or pass --origin for a running dev server.');
  }
  if (mode !== 'server' && (!realPathInside(root, selected) || !statSync(entry).isFile()))
    throw new Error('Choose an HTML file inside the project.');
  const html = mode !== 'server' ? readFileSync(entry,'utf8') : '';
  if (html.includes('<!-- show-and-tell:start') || html.includes('__SAT_THREE__') || html.includes('/loader.js?name='))
    throw new Error('This page already has a loader. Use start with --origin to reuse it, or remove the loader before setup.');
  let storyId;
  if (storybook && mode === 'static') {
    const index = realPathInside(root, 'storybook-static/index.json');
    const entries = index && JSON.parse(readFileSync(index,'utf8')).entries;
    const ids = Object.values(entries || {}).filter(s => s.type === 'story' && /^[\w-]+$/.test(s.id)).map(s => s.id);
    storyId = story || ids.find(id => id.endsWith('--default')) || ids[0];
    if (!ids.includes(storyId)) throw new Error('Choose a built story with --story <id>. Available: ' + ids.slice(0,5).join(', '));
  }
  return { root, entry, framework, mode, libraries, canvas: /<canvas[\s>]/i.test(html), kind,
    selected, choices, policy: /<meta[^>]+http-equiv=["']Content-Security-Policy["']/i.test(html), storyId, game: isGame, exported, storybook };
}
// Generate a binding only for an explicitly named controller in a trusted
// local preview. No project file, dynamic function body or saved JS.
export function controllerBinding(name) {
  if (name===undefined) return '';
  if (typeof name!=='string' || !/^[A-Za-z_$][a-zA-Z0-9_$]{0,47}$/.test(name) ||
      /^(?:constructor|prototype|__proto__|window|self|top|location|history|parent|document|frames|opener)$/i.test(name))
    throw new Error('Specify one slide controller name, for example --view-controller deck.');
  return 'window.__SAT_VIEW_CONTROLLER__='+JSON.stringify(name)+';';
}

// Parent owns the toolbar. Same-origin subframes still need early observers.
export function setupGate(options) {
  return (
    '(function(){var nested=false;try{nested=parent!==window&&parent.__SAT_SETUP__===true&&!(parent.__SAT_SIMULATOR__?.frame?.contentWindow===window)}catch(e){}' +
    'window.__SAT_SETUP__=true;if(nested){' +
    keyGuardScript() +
    threeObserverScript() +
    '}else{' +
    loaderGate(options) +
    '}})();'
  );
}

// Some exported decks are designed to run completely offline. For a trusted
// preview only, add the exact loopback review origin to existing directives.
// Never remove the policy, allow arbitrary hosts or touch the file on disk.
export function previewPolicy(html, port) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid review port');
  const origin = 'http://127.0.0.1:' + port;
  return html.replace(/<meta\s+http-equiv=["']Content-Security-Policy["']\s+content="([^"]*)"(\s*\/?>)/ig,
    (tag,policy,end) => {
      const parts = policy.split(';').map(s => s.trim()).filter(Boolean);
      const fallback = parts.find(p => /^default-src\s/i.test(p));
      for (const key of ['script-src','script-src-elem','connect-src','font-src','img-src']) {
        const index = parts.findIndex(p => p.split(/\s/)[0].toLowerCase() === key);
        if (index === -1 && (!fallback || key === 'script-src-elem')) continue;
        const rule = index < 0 ? fallback.replace(/^default-src/i,key) : parts[index];
        parts[index < 0 ? parts.length : index] = rule.replace(/\s+'none'/gi,'') + ' ' + origin;
      }
      return '<meta http-equiv="Content-Security-Policy" content="' + parts.join('; ') + '"' + end;
    });
}
