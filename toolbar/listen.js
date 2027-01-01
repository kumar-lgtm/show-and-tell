/**
 * addEventListener for a window or document held in a variable. The build sends
 * `window.addEventListener` and `document.addEventListener` past the key guard by
 * their names (build.mjs LISTEN); through any other name ours would count as the
 * page's, and the page doesn't hear presses on our own controls.
 */
export const listenOn = (target, ...args) => (window.__SAT_KEYS__?.listen || target.addEventListener).apply(target, args);

/**
 * Keys a layer of ours takes wherever they bubble to. In a page's own dialog our hosts keep
 * their keys from it (chrome-availability.js), so they are handed to these from there.
 */
export const keyTakers = new Set();
export function takeKeys(target, fn) { listenOn(target, 'keydown', fn); keyTakers.add(fn); }
