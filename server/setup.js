// Read the entry point and package metadata only. Planning must never import
// application code, run package scripts or change a project.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { isPage } from './pages.js';
import { threeObserverScript } from './three-observe.js';
import { loaderGate } from './loader-tag.js';
import { keyGuardScript } from './key-guard.js';

export function planSetup(path, origin) {
  const target = resolve(path);
  if (!existsSync(target)) throw new Error('Project not found: ' + path);
  const file = statSync(target).isFile();
  const root = file ? dirname(target) : target;
  const entry = file ? target : join(root, 'index.html');
  const manifest = join(root, 'package.json');
  const pkg = existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')) : {};
  const deps = { ...pkg.devDependencies, ...pkg.dependencies };
  const framework = ['next', 'astro', '@sveltejs/kit', 'nuxt', 'react-scripts', 'vite'].find((k) => deps[k]);
  const libraries = ['three', '@react-three/fiber', 'gsap', 'lenis', 'pixi.js', 'phaser', '@babylonjs/core'].filter(
    (k) => deps[k],
  );
  if (!isPage(entry) && !origin) throw new Error('Choose a project directory or an HTML file.');
  const html = isPage(entry) && existsSync(entry) ? readFileSync(entry, 'utf8') : '';
  const mode = origin ? 'server' : !file && framework ? (framework === 'vite' && html ? 'vite' : 'server') : 'static';
  if (mode === 'static' && !html)
    throw new Error('No index.html here. Choose an HTML file or pass --origin for a running dev server.');
  if (mode !== 'server' && /<!-- show-and-tell:start|__SAT_THREE__|\/loader\.js\?name=/.test(html))
    throw new Error(
      'This page already has a loader. Use start with --origin to reuse it, or remove the loader before setup.',
    );
  const canvas = /<canvas[\s>]/i.test(html);
  return { root, entry, framework, mode, libraries, canvas };
}

// Parent owns the toolbar. Same-origin subframes still need early observers.
export function setupGate(options) {
  return (
    '(function(){var nested=false;try{nested=parent!==window&&parent.__SAT_SETUP__===true}catch(e){}' +
    'window.__SAT_SETUP__=true;if(nested){' +
    keyGuardScript() +
    threeObserverScript() +
    '}else{' +
    loaderGate(options) +
    '}})();'
  );
}
