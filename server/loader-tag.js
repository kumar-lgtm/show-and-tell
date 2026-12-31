// The gated inline snippet that loads the review toolbar into a page. One
// builder for every way it gets there: `show-and-tell install` (a marked line
// in the entry file), the Vite and Astro integrations (injected at serve time)
// and the React component (rendered only in development).
//
// No Node imports here on purpose: the React component pulls this file into a
// Next.js bundle.

import { threeObserverScript } from './three-observe.js';
import { keyGuardScript } from './key-guard.js';
import { holdGameScript } from './game-hold.js';

export const DEFAULT_PORT = 55930;

// Register the keyboard listener before project scripts. Keep declarations
// such as the charset and CSP in front of the loader. Skip inert markup and
// quoted attributes so an example containing "<script>" stays intact.
export function beforeScripts(html, fallback) {
  const tags = /\x3c!--[\s\S]*?-->|<(style|title|textarea|noscript|template)\b[^>]*>[\s\S]*?<\/\1\s*>|<([a-z][\w:-]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>/gi;
  for (const match of html.matchAll(tags)) {
    if (match.index >= fallback) break;
    if (match[2]?.toLowerCase() === 'script') return match.index;
  }
  return fallback;
}

/** Any name as a project name, [a-z0-9-]: `@acme/Web App` → `acme-web-app`. */
export function sanitizeName(raw) {
  return String(raw || '').toLowerCase().replace(/^@/, '').replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

/**
 * Where the page fetches the loader from. With `name`, the URL carries the
 * project name (`/loader.js?name=my-app`) so the review server can refuse a
 * page that belongs to a different project instead of filing its notes under
 * the wrong one.
 */
export const loaderUrl = (port = DEFAULT_PORT, name) => {
  const n = sanitizeName(name);
  return `http://127.0.0.1:${port}/loader.js${n ? `?name=${n}` : ''}`;
};

// A value as one whole JS string literal. This code sits in an inline <script>,
// where `</script>` or `<!--` would end or change it, so angle brackets are escaped; so is
// everything outside plain ASCII, which a page's charset could change.
const literal = (value) => JSON.stringify(String(value))
  .replace(/[<>\u007f-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/**
 * The inline JS (no <script> wrapper). It only runs on a localhost /
 * 127.0.0.1 page, and when the review server is down it shows a dismissible
 * "offline" pill instead of failing silently.
 *
 * @param {object} [o]
 * @param {number} [o.port]       review server port
 * @param {boolean} [o.storybook] skip Playwright runs (navigator.webdriver) unless ?show-and-tell=1
 * @param {string} [o.hint]       what the offline pill tells the reviewer to do
 * @param {boolean} [o.game]      a game page: its pause runs before the page's own scripts (game-hold.js)
 * @param {string} [o.name]       project name, sent as ?name= (see loaderUrl)
 *
 * Options choose between built-in scripts or become string literals. None is
 * ever placed in the output as code.
 */
export function loaderGate({ port = DEFAULT_PORT, storybook = false, hint, name, game = false } = {}) {
  port = Number(port);
  const say = literal(`Review toolbar offline: ${hint ?? `run show-and-tell serve (port ${port})`} \u00d7`);
  // Sidecar down = no toolbar at all, which reads as "the review line is gone";
  // say so with a dismissible pill instead (it also flags a line left installed).
  const offline = `s.onerror=function(){var d=document.createElement("button");d.textContent=${say};d.title="Dismiss";d.style.cssText="position:fixed;right:12px;bottom:12px;z-index:2147483647;font:12px system-ui;padding:7px 11px;border:0;border-radius:6px;background:#1a1a1a;color:#fff;opacity:.9;cursor:pointer";d.onclick=function(){d.remove()};document.body.appendChild(d)};`;
  // Storybook's story tests drive the same iframe.html under Playwright: no toolbar (and no session
  // per story view) unless a check asks for it with ?show-and-tell=1.
  const notUnderTest = storybook ? '&&(!navigator.webdriver||location.search.indexOf("show-and-tell=1")>=0)' : '';
  // The sidecar script loads asynchronously. Reserve the capture position now.
  const guards = `${game === true ? holdGameScript() : ''}${keyGuardScript()}${threeObserverScript()}`;
  return `if(["localhost","127.0.0.1"].indexOf(location.hostname)>=0${notUnderTest}){${guards}var s=document.createElement("script");s.src=${literal(loaderUrl(port, name))};${offline}document.head.appendChild(s);}`;
}
