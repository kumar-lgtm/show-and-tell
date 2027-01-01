// The review server as a request handler, so it can run on its own port beside a
// dev server (`serve`) or be mounted inside another server under a prefix (the
// hosted `share` proxy). Everything it serves:
//
//   /            status JSON          /loader.js   config + bridge + bundle loader
//   /show-and-tell.js  toolbar bundle    /__ag/*      sessions + notes API, SSE
//   /__kv        localStorage mirror           /__ag/copy-map  the page's copy, joined with the source's
//   /__ag/freshness  which loaded files changed /__ag/shots/<id>/<file>  the agent's proof screenshots
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { bundlePath, STORE } from '../bin/lib.mjs';
import { handle, pipeWebResponse, openDb, sharedField } from './store.js';
import { kvList, kvSet, kvDelete, kvGet } from './kv-store.js';
import { kvBridge, KV_PREFIX, reviewConfig } from './client.js';
import { createVoiceHandler, VOICE_LIMITS } from './voice.js';
import { voiceTranscriberFromEnv } from './voice-providers.js';
import { createVoiceBudget } from './voice-budget.js';
import { publicAgentWork, AGENT_CURSOR_KEY } from './agent-work.js';
import { extractCopy } from './copy-map.js';
import { editTarget } from './apply.js';
import { placeCopy } from './copy-place.js';
import { checkCopyEdits, relativeParts } from './copy-edit.js';
import { createFreshness } from './freshness.js';
import { hasPreviewPage } from './pages.js';
import { cleanInteraction } from './interaction.js';
import { picturesOf } from './pictures.js';
import { basename as pictureName } from 'node:path';
import { shotFile, storeShot } from './shots.js';
import { openProject } from './agent.js';
import { bundleResponse } from './bundle.js';
import { threeObserverScript } from './three-observe.js';
import { keyGuardScript } from './key-guard.js';
import { managedLocalTranscriber } from './voice-local.js';

/**
 * A text-edit draft saved over `share`. The drafts are one shared set, and any page
 * of the project can send them, so the draft itself has to say where it came from.
 */
function fromShare(key, value) {
  if (!String(key).startsWith('show-and-tell-edit_')) return value;
  try { const draft = JSON.parse(value); return draft && typeof draft === 'object' && !Array.isArray(draft) ? JSON.stringify({ ...draft, viaShare: true }) : value; } catch { return value; }
}

/** Built-in local transcription is on unless SHOW_AND_TELL_VOICE says off. */
const builtInVoice = (env = process.env) => !/^(off|0|false|no)$/i.test(String(env.SHOW_AND_TELL_VOICE ?? ''));

/**
 * The Host values a loopback server on `port` answers to.
 *
 * WHY: a page on any website can make the browser send requests to
 * 127.0.0.1:<port>, and with DNS rebinding (attacker.example resolving to
 * 127.0.0.1 after the page loads) those requests are same-origin to the attacker
 * and can READ the answers — every note, every KV key. The one thing the
 * attacker cannot change is the Host header, which still says attacker.example.
 * So a server that only answers to its own loopback names is out of reach.
 */
export function loopbackHosts(port) {
  return new Set(['127.0.0.1', 'localhost', '[::1]'].map((h) => `${h}:${port}`));
}

/** The loopback Host set for an absolute base on a loopback host, else null (no check). */
function hostsFor(base) {
  try {
    const u = new URL(base);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname)) return null;
    return loopbackHosts(u.port || (u.protocol === 'https:' ? '443' : '80'));
  } catch { return null; } // a root path (`/__show-and-tell`): mounted inside another server
}

// localhost and 127.0.0.1 are different origins to the browser; accept both.
export const twin = (o) => o.includes('//localhost') ? o.replace('//localhost', '//127.0.0.1') : o.replace('//127.0.0.1', '//localhost');

/**
 * @param {object} o
 * @param {string} o.name      project name ([a-z0-9-])
 * @param {string} o.base      how the BROWSER reaches this app: an origin
 *                             (`http://127.0.0.1:55930`) or a root path on the page's own origin (`/__show-and-tell`)
 * @param {string[]} [o.origins] page origins allowed to call it cross-origin
 * @param {object} [o.config]  extra toolbar config (critique, layoutIntent, framed, routeKey, …)
 * @param {string} [o.previewRoot] static preview folder, server only
 * @param {string} [o.src]     the project's source root, read by copy edit mode (default: cwd).
 *                             Never sent to the page.
 * @param {Iterable<string>|false} [o.hosts]  Host header values to answer (DNS-rebinding guard).
 *                             Defaults to the loopback names on base's port when base is an
 *                             absolute loopback origin, and to no check when base is a path —
 *                             the `share` proxy mounts the app that way, and it has its own key
 *                             gate and a public (tunnel) host that is not known in advance.
 *                             `false` turns the check off.
 */
export function createReviewApp({ name, base, origins = [], config = {}, hosts, voiceTranscriber, voiceLocal = false, voiceLimits, voiceBudget, previewRoot, src = process.cwd(), remote = false, liveAgent, onNote }) {
  if (liveAgent && remote) throw new Error('Live agents require a local server.');
  if (liveAgent) config = { ...config, agentWork: { connection: liveAgent.id, agent: liveAgent.label, since: Date.now() } };
  const allowed = new Set(origins.flatMap((o) => [o, twin(o)]));
  const allowedHosts = hosts === false ? null : hosts ? new Set([...hosts].map((h) => String(h).toLowerCase())) : hostsFor(base);
  const routeKey = config.routeKey ?? null;
  const voice = createVoiceHandler({
    // An explicit provider wins, then a configured URL, then (where the caller
    // asks for it: serve, the plugins, share) the built-in local model.
    transcriber: voiceTranscriber === undefined ? (voiceTranscriberFromEnv() || (voiceLocal && builtInVoice() ? managedLocalTranscriber(typeof voiceLocal === 'object' ? voiceLocal : {}) : null)) : voiceTranscriber,
    limits: voiceLimits,
    budget: voiceBudget === undefined ? createVoiceBudget(name, process.env.SHOW_AND_TELL_VOICE_DAILY_SECONDS ?? 1800) : voiceBudget,
  });
  // Over `share` (remote: true) the page belongs to someone who isn't on this
  // machine. They get the copy the page shows and its source file names, never
  // the strings judged to be code (where a hard-coded token would sit), and no
  // absolute paths. Outline scope comes from the page, so it can't be trusted to narrow this.
  const shareable = (placed) => {
    if (!remote) return placed;
    const code = new Set((placed.code || []).flatMap((f) => f.groups.flatMap((g) => g.units)));
    // Only pieces `apply` could ever write: no server code, config or tooling files.
    const units = Object.fromEntries(Object.entries(placed.units || {}).filter(([id, u]) => u.copy !== 'no' && !code.has(id) && editTarget(u.file)));
    const keep = (ids) => (ids || []).filter((id) => id in units);
    const items = (placed.items || []).map((i) => (i.units ? { ...i, units: keep(i.units), ...(i.couldBe ? { couldBe: i.couldBe.filter((at) => editTarget(at.replace(/:\d+$/, ''))) } : {}) } : i));
    return { ...placed, root: undefined, code: [], items, units, stats: { ...placed.stats, code: 0 } };
  };
  const js = (tag) => tag.replace(/^\s*<script>/, '').replace(/<\/script>\s*$/, '');
  const isolate = `(function(){
    var NAME = ${JSON.stringify(name)}, MARK = "sk-dev-project", STASH = "sk-dev-stash:";
    var tool = function(k){ return k && k.indexOf("feedback-toolbar-") !== 0 && k.indexOf("sk-dev-") !== 0 &&
      (k.indexOf(${JSON.stringify(KV_PREFIX)}) === 0 || k.indexOf("feedback-") === 0 || k.indexOf("sk-") === 0); };
    try {
      var prev = localStorage.getItem(MARK);
      if (prev === NAME) return;
      var out = {}, keys = [];
      for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (tool(k)) keys.push(k); }
      keys.forEach(function(k){ out[k] = localStorage.getItem(k); localStorage.removeItem(k); });
      // Keys from before isolation existed have no owner; park them, never drop.
      if (keys.length) localStorage.setItem(STASH + (prev || "unlabelled"), JSON.stringify(out));
      var mine = localStorage.getItem(STASH + NAME);
      if (mine) { var o = JSON.parse(mine); for (var key in o) localStorage.setItem(key, o[key]); localStorage.removeItem(STASH + NAME); }
      localStorage.setItem(MARK, NAME);
    } catch (e) {}
  })();`;

  // Order is load-bearing: the keyboard guard (key-guard.js) ahead of the page's own
  // scripts, then config, bridge and the bundle.
  const loader = `${keyGuardScript()}${threeObserverScript()}
(function(){
if (window.__SAT_PROJECT__) return; window.__SAT_PROJECT__ = ${JSON.stringify(name)};
${isolate}
${js(reviewConfig({
  endpoint: `${base}/__ag`,
  // Local dev defaults: one reviewer and one agent. Critique markers and the
  // layout-intent prompt are opt-in (serve --critique / --layout-intent).
  critique: false,
  layoutIntent: false,
  ...Object.fromEntries(Object.entries(config).filter(([, v]) => v != null)),
  localHandoff: !remote,
  ...(!remote && previewRoot ? { staticPreview: true } : {}),
}))}
${js(kvBridge(`${base}/__kv`))}
var s = document.createElement("script"); s.src = ${JSON.stringify(`${base}/show-and-tell.js`)}; s.defer = true;
document.head.appendChild(s);
})();`;

  // `feedback` groups notes by the same page key the toolbar used. Written to a
  // temp file and renamed, so a reader never sees half of it.
  try {
    mkdirSync(STORE, { recursive: true });
    const file = join(STORE, `${name}.route.json`), tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ routeKey, routeHash: config.routeHash === true }));
    renameSync(tmp, file);
  } catch {}
  // The store exists from the moment a review server does, so `feedback` and the
  // MCP tools can tell a real project with no notes yet from a mistyped name.
  try { openDb(name); } catch {}

  // Copy view snapshots: the page's outline joined with the source at the moment
  // the reviewer opened the view, plus the session their notes go to. Memory only;
  // the view re-opens from the page if one expires.
  const snapshots = new Map();
  const SNAPSHOT_MS = 6 * 60 * 60 * 1000, SNAPSHOT_MAX = 24;
  /** A unit from a live snapshot, as the server built it (never the page's copy of it). */
  const issuedUnit = (id) => {
    if (typeof id !== 'string') return null;
    for (const v of snapshots.values()) { const u = v.placed?.units?.[id]; if (u && u.copy !== 'no') return u; }
    return null;
  };
  const keepSnapshot = (value) => {
    const now = Date.now();
    for (const [k, v] of snapshots) if (now - v.createdAt > SNAPSHOT_MS) snapshots.delete(k);
    while (snapshots.size >= SNAPSHOT_MAX) snapshots.delete(snapshots.keys().next().value);
    const id = randomBytes(12).toString('base64url');
    snapshots.set(id, { ...value, createdAt: now });
    return id;
  };
  const viewFile = (f) => readFileSync(new URL(`./copy-view/${f}`, import.meta.url));
  const FONT_FILES = new Map(['dm-sans.woff2', 'bricolage-grotesque.woff2', 'dm-mono.woff2'].map((f) => [f, () => readFileSync(new URL(`./fonts/${f}`, import.meta.url))]));
  // Is the reviewer's page older than its source? (freshness.js, toolbar/fresh.js)
  const freshness = createFreshness(src, { remote });

  const readBody = async (req, maxBytes = 262144) => {
    const chunks = []; let length = 0;
    for await (const c of req) { length += c.length; if (length > maxBytes) throw Object.assign(new Error('too large'), { status: 413 }); chunks.push(c); }
    return Buffer.concat(chunks);
  };
  const send = (res, status, body, type = 'application/json') => {
    res.writeHead(status, { 'Content-Type': type });
    res.end(type === 'application/json' ? JSON.stringify(body) : body);
  };

  /** Handle one request. `path` is the path relative to the app's mount point. */
  async function handler(req, res, path) {
    // Any page can send any address here. `//` is not one, and a throw out of
    // this function would end the process, with the dev server around it.
    try { path ??= new URL(req.url, 'http://x').pathname; } catch { return send(res, 400, { error: 'not an address' }); }
    if (allowedHosts && !allowedHosts.has(String(req.headers.host || '').toLowerCase())) {
      return send(res, 403, { error: `host ${req.headers.host || '(none)'} not served here; use ${[...allowedHosts][0]}` });
    }
    const origin = req.headers.origin;
    if (origin && allowed.size && !allowed.has(origin)) return send(res, 403, { error: `origin ${origin} not allowed; restart with --origin ${origin}` });
    if (origin && allowed.has(origin)) { res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin'); }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Last-Event-ID, X-Show-and-Tell-Reviewer');
    res.setHeader('Cache-Control', 'no-store');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    try {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (path === '/' || path === '') return send(res, 200, remote ? { ok: true, name } : { ok: true, name, origin: [...allowed], bundle: bundlePath(), store: STORE });
      if (path === '/three.js' || path === '/observe.js') return send(res, 200, threeObserverScript(), 'text/javascript');
      if (path === '/loader.js') {
        // The page names the project it was installed for (`/loader.js?name=…`).
        // Another project's server on this port must not take its notes. 200 with
        // a warning, not a 4xx: a failed script load shows the toolbar as offline,
        // which points the developer at the wrong problem. No name = old install.
        const wanted = url.searchParams.get('name');
        if (wanted && wanted !== name) {
          const port = String(req.headers.host || '').match(/:(\d+)$/)?.[1] || (() => { try { return new URL(base).port; } catch { return ''; } })() || '?';
          const msg = `show-and-tell: the review server on port ${port} is for project ${JSON.stringify(name)}, not ${JSON.stringify(wanted)}; use the same --name or another --port`;
          return send(res, 200, `console.warn(${JSON.stringify(msg)});\n`, 'text/javascript');
        }
        return send(res, 200, loader, 'text/javascript');
      }
      // Read per request so a rebuild is live on the next reload.
      if (path === '/show-and-tell.js') {
        // Compressed and revalidated (bundle.js): a megabyte once, then a 304.
        const r = bundleResponse(bundlePath(), req.headers);
        res.writeHead(r.status, r.headers);
        return res.end(req.method === 'HEAD' ? undefined : r.body ?? undefined);
      }
      // The project supplies the saved page and the preview supplies its root.
      // A restricted offline page can ask us even when it can't fetch itself.
      if (path === '/__ag/preview-page' && previewRoot && !remote) {
        if (req.method !== 'GET') return send(res, 405, { error: 'read only' });
        const note = openProject(name, { src }).get(url.searchParams.get('note'));
        return send(res, 200, { available: !!note && hasPreviewPage(previewRoot, note.page) });
      }
      if (path === '/__ag/agent-work' && config.agentWork) {
        if (req.method !== 'GET') return send(res, 405, { error: 'read only' });
        return send(res, 200, liveAgent ? liveAgent.status() : publicAgentWork(name));
      }

      // A share, a storage sync, an old tab or a cross-site form must never
      // be able to launch a coding agent. Only the configured dev page can.
      const trusted = liveAgent && (origin === liveAgent.origin || origin === twin(liveAgent.origin))
        && /^application\/json(?:;|$)/i.test(req.headers['content-type'] || '');
      if (liveAgent && (path === '/__ag/agent-work/send' || path === '/__ag/agent-work/control')) {
        if (req.method !== 'POST' || !trusted) return send(res, 403, { error: 'Use the connected local page.' });
        let body;
        try { body = JSON.parse(await readBody(req)); }
        catch { return send(res, 400, { error: 'Expected a JSON request.' }); }
        if (body?.connection !== liveAgent.id) return send(res, 409, { error: 'Connection changed. Reload the page.' });
        if (path.endsWith('/send') && !body.round?.preferences)
          return send(res, 409, { error: 'Review settings are missing. Reload the page before sending.' });
        return send(res, 200, path.endsWith('/send') ? liveAgent.submit(body.round) : liveAgent.control(body));
      }

      // Copy edit mode: every piece of copy, by where it sits on the page. The page
      // POSTs its outline (toolbar/copy-outline.js); a GET returns the source side only.
      // Reads text source files under `src`, which the dev server serves anyway.
      // The copy view: a full page served from here, so it has the room and none
      // of the host page's CSS or scripts. The toolbar opens it with a snapshot id.
      if (path === '/__ag/copy') return send(res, 200, viewFile('index.html'), 'text/html; charset=utf-8');
      if (path === '/__ag/copy-view.js') return send(res, 200, viewFile('view.js'), 'text/javascript; charset=utf-8');
      if (path === '/__ag/copy-map/snapshot') {
        if (req.method === 'GET') {
          const snap = snapshots.get(url.searchParams.get('id') || '');
          return snap ? send(res, 200, snap) : send(res, 404, { error: 'this copy view has expired; open it again from the page' });
        }
        if (req.method !== 'POST') return send(res, 405, { error: 'GET or POST' });
        let body;
        try { body = JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString() || '{}'); } catch (e) {
          if (e.status) throw e;
          return send(res, 400, { error: 'body must be JSON: {outline, sessionId, reviewer}' });
        }
        const outline = body?.outline;
        if (!outline || !Array.isArray(outline.items)) return send(res, 422, { error: 'outline.items must be an array' });
        const placed = shareable(placeCopy(outline, extractCopy(src)));
        const id = keepSnapshot({
          placed, url: String(outline.url || ''), title: String(outline.title || '').slice(0, 200),
          sessionId: typeof body.sessionId === 'string' ? body.sessionId.slice(0, 128) : null,
          reviewer: typeof body.reviewer === 'string' ? body.reviewer.slice(0, 80) : null,
          ...(!remote && body.reviewContext ? { reviewContext: {
            touch: !!body.reviewContext.touch, dark: !!body.reviewContext.dark, reducedMotion: !!body.reviewContext.reducedMotion,
          } } : {}),
          viewport: body.viewport && typeof body.viewport === 'object' ? { name: String(body.viewport.name || '').slice(0, 20), width: Number(body.viewport.width) || 0, height: Number(body.viewport.height) || 0 } : null,
        });
        return send(res, 200, { id, view: `copy?id=${id}`, stats: placed.stats });
      }
      // Before saving: can each edit still be placed? Reads the files, writes nothing.
      if (path === '/__ag/copy-map/check') {
        if (req.method !== 'POST') return send(res, 405, { error: 'POST' });
        let body;
        try { body = JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString() || '{}'); } catch (e) {
          if (e.status) throw e;
          return send(res, 400, { error: 'body must be JSON: {edits: [{unit, to}]}' });
        }
        if (!Array.isArray(body?.edits)) return send(res, 422, { error: 'edits must be an array' });
        if (!remote) return send(res, 200, { results: checkCopyEdits(src, body.edits.slice(0, 2000)) });
        // Over share, a unit the page made up would turn this into an oracle
        // ("is this text in that file?"). Only units the server put in a copy
        // view snapshot are checked, as the server has them, and a refusal says
        // nothing about the file.
        const edits = body.edits.slice(0, 2000).map((e) => {
          const u = issuedUnit(e?.unit?.id);
          return u && typeof e.to === 'string' ? { unit: { ...u, parts: relativeParts(u) }, to: e.to } : null;
        });
        const checked = checkCopyEdits(src, edits.filter(Boolean));
        let i = 0;
        const results = edits.map((e) => {
          const out = e ? checked[i++] : { status: 'cant' };
          return out.status === 'cant' ? { status: 'cant', reason: 'this piece can’t be placed any more; reopen the copy view' } : out;
        });
        return send(res, 200, { results });
      }
      if (path === '/__ag/copy-map') {
        if (req.method === 'GET') return remote ? send(res, 404, { error: 'not available over a share link' }) : send(res, 200, extractCopy(src));
        if (req.method !== 'POST') return send(res, 405, { error: 'GET or POST' });
        let outline;
        try { outline = JSON.parse((await readBody(req, 4 * 1024 * 1024)).toString() || '{}'); } catch (e) {
          if (e.status) throw e;
          return send(res, 400, { error: 'body must be JSON: {url, items, resources}' });
        }
        if (!outline || !Array.isArray(outline.items)) return send(res, 422, { error: 'items must be an array' });
        return send(res, 200, shareable(placeCopy(outline, extractCopy(src))));
      }

      // The page sends what it loaded and when; the answer is which of those files changed since.
      if (path === '/__ag/freshness') {
        if (req.method !== 'POST') return send(res, 405, { error: 'POST' });
        let body;
        try { body = JSON.parse((await readBody(req, 512 * 1024)).toString() || '{}'); } catch (e) {
          if (e.status) throw e;
          return send(res, 400, { error: 'body must be JSON: {loaded: [{path, at, doc?}]}' });
        }
        if (!Array.isArray(body?.loaded)) return send(res, 422, { error: 'loaded must be an array' });
        return send(res, 200, freshness.check(body.loaded));
      }
      // The brand's fonts (toolbar/brand.js installFonts). A fixed list of
      // files, never a path from the request.
      if (path.startsWith('/__ag/fonts/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'read only' });
        const file = FONT_FILES.get(path.slice('/__ag/fonts/'.length));
        if (!file) return send(res, 404, { error: 'no such font' });
        // Vary on every answer: a copy cached from a request with no Origin has
        // no CORS header, and must not be reused for a page's cross-origin fetch.
        res.setHeader('Vary', 'Origin');
        res.writeHead(200, { 'Content-Type': 'font/woff2', 'Cache-Control': 'public, max-age=86400' });
        return res.end(req.method === 'HEAD' ? undefined : file());
      }

      // The agent's screenshots of a note (feedback resolve --shot), shown in Check the fix.
      if (path.startsWith('/__ag/shots/')) {
        if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'read only' });
        const [noteId, file] = path.slice('/__ag/shots/'.length).split('/');
        const found = shotFile(name, noteId, file);
        if (!found) return send(res, 404, { error: 'no such screenshot' });
        if (remote) {
          // Only explicitly attached manual shots are shareable. Never expose
          // local automatic captures (including files between staging and save).
          const row = openDb(name).prepare('SELECT payload FROM ag_annotations WHERE id = ?').get(noteId);
          const shots = JSON.parse(row?.payload || '{}').shots;
          if (!Object.values(shots || {}).some(s => s?.file === file && s.by !== 'live'))
            return send(res, 404, { error: 'no such screenshot' });
        }
        res.writeHead(200, { 'Content-Type': found.type, 'Cache-Control': 'private, max-age=86400' });
        return res.end(req.method === 'HEAD' ? undefined : readFileSync(found.path));
      }

      // Binary audio has its own bounded route; never raise the annotation JSON cap.
      if (path.startsWith('/__ag/voice/')) {
        const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req, (voice.limits.maxBytes || VOICE_LIMITS.maxBytes) + 65536);
        const controller = new AbortController();
        const abort = () => controller.abort();
        req.once('aborted', abort);
        res.once('close', () => { if (!res.writableEnded) abort(); });
        try {
          const request = new Request(url, { method: req.method, headers: req.headers, body, signal: controller.signal });
          return await pipeWebResponse(await voice.handle(request, path.slice('/__ag/voice/'.length)), res);
        } finally { req.removeListener('aborted', abort); }
      }

      // What a stopped game looked like when a note was left (toolbar/game.js): pictures only the page can take.
      const picture = /^\/__ag\/pictures\/([\w.%-]{1,200})\/(moment|strip|sequence)$/.exec(path);
      if (picture) {
        if (req.method === 'GET' && !remote && /^[a-zA-Z0-9_-]{1,80}$/.test(picture[1])) {
          const path = picturesOf(name,picture[1])[picture[2]];
          const found = path && shotFile(name,picture[1],pictureName(path),true);
          if (!found) return send(res,404,{error:'No saved frame.'});
          res.writeHead(200, { 'Content-Type':found.type, 'Cache-Control':'no-store' });
          return res.end(readFileSync(found.path));
        }
        if (req.method !== 'POST' || remote || !origin) return send(res, 403, { error: 'Only from the page being reviewed.' });
        const id = decodeURIComponent(picture[1]), note = openProject(name, { src }).get(id);
        const allowed = picture[2] === 'sequence' ? cleanInteraction(note?.reviewContext?.interaction) : note?.game;
        if (!allowed || note.author === 'agent') return send(res, 404, { error: 'No such note.' });
        try { storeShot(name, id, picture[2], await readBody(req, 4 * 1024 * 1024)); } catch (e) { return send(res, e.status || 422, { error: e.message }); }
        return send(res, 200, { ok: true });
      }

      if (path.startsWith('/__ag/')) {
        const body = ['GET', 'HEAD'].includes(req.method) ? undefined : await readBody(req);
        const request = new Request(url, { method: req.method, headers: req.headers, body });
        const answer = liveAgent && req.method === 'POST' && /^\/__ag\/annotations\/[^/]+\/reply$/.test(path);
        let retry = false;
        if (req.method === 'POST' && /^\/__ag\/annotations\/[^/]+\/verdict$/.test(path)) {
          let input;
          try { input = JSON.parse(body); } catch {}
          retry = input?.retry === true;
          if (retry && (!trusted || input.connection !== liveAgent.id || !input.proofId || input.verdict !== 'not-yet'))
            return send(res, 409, { error: 'Reload the connected page to retry' });
        }
        if (answer) {
          let input;
          try { input = JSON.parse(body); } catch {}
          if (!trusted || input?.connection !== liveAgent.id || !Number.isFinite(input.questionTs)) return send(res, 409, { error: 'Reload the connected page to answer.' });
        }
        const response = await handle(request, name, path.slice(6), { remote, port: req.socket?.localPort });
        if (onNote && response.ok && req.method === 'POST' && /^\/__ag\/sessions\/[^/]+\/annotations$/.test(path)) onNote(await response.clone().json());
        if (liveAgent && response.ok && body) {
          if (retry) liveAgent.retry(await response.clone().json());
          if (answer) liveAgent.answered((await response.clone().json()).id);
          liveAgent.changed();
        }
        return await pipeWebResponse(response, res);
      }

      if (path === '/__kv') {
        if (req.method === 'GET') {
          // Only the toolbar's own keys, whatever prefix is asked for: the agent's
          // status record and read receipts aren't the page's.
          const asked = url.searchParams.get('prefix') || '';
          const prefix = asked.startsWith(KV_PREFIX) ? asked : KV_PREFIX;
          const result = kvList(name, prefix);
          if (remote) for (const item of result.items) {
            // The storage bridge carries JSON inside string values. Keep
            // ordinary text keys byte-for-byte intact.
            if (!/^[\s]*[\[{]/.test(item.value)) continue;
            try { item.value = JSON.stringify(JSON.parse(item.value), sharedField); } catch { /* plain string */ }
          }
          // Only tell the local toolbar whether this exact batch was read.
          // Never mirror the receipt, the agent's cursor or the store path.
          if (!remote && prefix === 'show-and-tell-round') {
            const entry = result.items.find(i => i.key === 'show-and-tell-round');
            let ts, read;
            try { ts = JSON.parse(entry?.value || 'null')?.ts; } catch {}
            try { read = JSON.parse(kvGet(name, 'agent-last-read').value || 'null')?.round; } catch {}
            result.pickedUp = Number.isFinite(ts) && ts > 0 &&
              (read === ts || (!!config.agentWork && Number(kvGet(name, AGENT_CURSOR_KEY).value) === ts));
          }
          return send(res, 200, result);
        }
        // Writes are limited to the toolbar's own keys: the agent's read receipt
        // and anything else in the store are not the page's to change.
        if (req.method === 'DELETE') {
          const key = url.searchParams.get('key') || '';
          if (!key.startsWith(KV_PREFIX)) return send(res, 422, { error: `only ${KV_PREFIX}* keys` });
          return send(res, 200, kvDelete(name, key));
        }
        if (req.method === 'POST') {
          let body;
          try { body = JSON.parse((await readBody(req)).toString() || '{}'); } catch { return send(res, 400, { error: 'body must be JSON: {"key", "value"}' }); }
          const { key, value } = body && typeof body === 'object' ? body : {};
          if (!String(key || '').startsWith(KV_PREFIX)) return send(res, 422, { error: `only ${KV_PREFIX}* keys` });
          const r = kvSet(name, key, remote ? fromShare(key, value) : value);
          return send(res, r.error ? r.status : 200, r);
        }
      }
      send(res, 404, { error: 'not found' });
    } catch (e) {
      if (!res.headersSent) send(res, e.status || 500, { error: e.status ? e.message : 'show-and-tell server failed' });
      else res.end();
      if (!e.status) console.error(e);
    }
  }

  return { handler, loader, allowed };
}
