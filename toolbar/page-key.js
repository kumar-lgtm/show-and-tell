import { routeOf } from "../server/page-route.js";

/**
 * Which page a note belongs to.
 *
 * By default a page is its pathname, as it always was: a published link or a
 * local preview is one file per page. Some hosts route by query instead — a
 * Storybook preview is `/iframe.html` for every story, and only `?id=<story>`
 * says which one — so the host can name the params that identify a page:
 *
 *   window.__SAT_CONFIG__ = { routeKey: ["id"] }   // pathname + ?id=
 *   window.__SAT_CONFIG__ = { routeKey: "search" } // pathname + the whole query
 *
 * Every place that keys storage, sessions, scopes or the inbox on a page uses
 * this, including the native picker and the review inbox. Other params (Storybook's `args`, `globals`, `viewMode`) change
 * without making another page, which is why the default isn't "search".
 */
/** The configuration the loader or the host page set. */
export function readConfig(win = globalThis.window || globalThis) {
  return win.__SAT_CONFIG__ || {};
}
const CONFIG = readConfig();

/** The page key of any URL (relative to this page). */
export function keyOf(raw) {
  let u;
  try { u = new URL(raw, typeof location !== "undefined" ? location.href : "https://review.invalid/"); } catch { return raw || "/"; }
  return routeOf(u, CONFIG);
}

export const pageKey = () => keyOf(location.href);

/** Only the current origin can receive a jump. A saved local session may
 * predate this preview's port. Never use the old port, even for a probe. */
export function jumpPage(raw, current, localProject, shared = false) {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const url = new URL(raw, current.href);
    if (url.username || url.password || !['http:', 'https:'].includes(url.protocol)) return null;
    if (url.origin === current.origin) return { url, checkPreview: false };
    // Over `share` a page on the loopback is this same share, which each reviewer
    // reaches at an address of their own (localhost, a forwarded port, a tunnel).
    if (shared && ['127.0.0.1', 'localhost'].includes(url.hostname)) {
      const here = new URL(current.origin);
      here.pathname = url.pathname; here.search = url.search; here.hash = url.hash;
      return here.origin === current.origin ? { url: here, checkPreview: false } : null;
    }
    if (!localProject || url.protocol !== 'http:' || !url.port || !current.port ||
        !['127.0.0.1', 'localhost'].includes(url.hostname) || url.hostname !== current.hostname ||
        !/\.html?$/i.test(url.pathname)) return null;
    // Change just the port. Re-parsing a pathname as a URL could change hosts.
    url.port = current.port;
    return url.origin === current.origin ? { url, checkPreview: true } : null;
  } catch { return null; }
}

export function sessionKeyOf(raw) {
  if (!CONFIG.routeKey && CONFIG.routeHash !== true) return null;
  try { return routeOf(new URL(raw, typeof location !== "undefined" ? location.href : "https://review.invalid/"), CONFIG, true); }
  catch { return null; }
}

if (typeof window !== "undefined") {
  window.__SAT_PAGE_KEY__ = pageKey;
  window.__SAT_SESSION_KEY_OF__ = sessionKeyOf;
}
