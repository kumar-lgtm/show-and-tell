// Serves the review player for a file, or a folder of them. Only the media
// under that folder that the list names is readable, by whole name: there is no
// path to join, so nothing else on the machine can be asked for.
import { createReadStream, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, relative, sep } from 'node:path';
import { MEDIA_TYPES, analyse, isMedia, playable, probe, versionOf, keptVersion } from './media.js';
import { findMoment } from './moment.js';
import { withLoader } from './start.js';

const asset = (name) => readFileSync(new URL('./player/' + name, import.meta.url));
const SKIP = new Set(['node_modules', '.git', 'dist', '.worktrees']);

export function mediaIn(target) {
  const path = realpathSync(target);
  if (statSync(path).isFile()) return { root: dirname(path), files: [basename(path)] };
  const files = [];
  (function walk(dir, deep) {
    for (const e of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))) {
      if (e.name.startsWith('.') || files.length >= 200) continue;
      if (e.isDirectory() && deep < 2 && !SKIP.has(e.name)) walk(join(dir, e.name), deep + 1);
      else if (e.isFile() && isMedia(e.name)) files.push(relative(path, join(dir, e.name)).split(sep).join('/'));
    }
  })(path, 0);
  return { root: path, files };
}

export function createPlayer({ target, gate }) {
  const { root, files } = mediaIn(target);
  const steady = new Map(); // file → {size, since, version}: a render still being written has no new version yet
  const last = new Map();   // file → the last info that read cleanly

  async function info(file) {
    const path = join(root, file), st = statSync(path), seen = steady.get(file);
    if (!seen || seen.size !== st.size || seen.mtime !== st.mtimeMs) {
      steady.set(file, { size: st.size, mtime: st.mtimeMs, since: Date.now() });
      if (last.has(file)) return last.get(file); // changing: keep showing the version we have
    } else if (last.has(file) && Date.now() - seen.since < 900) return last.get(file);
    const version = versionOf(path), known = last.get(file);
    if (known?.version === version && known.ready) return known;
    let base = known;
    if (known?.version !== version) {
      try { base = { ...(await probe(path)), version, files, ready: false }; }
      catch (e) { if (known) return known; throw e; } // half-written: try again on the next poll
      if (!base.plays) await playable(path);
      last.set(file, base);
    }
    analyse(path).then((a) => {
      if (last.get(file)?.version !== version) return;
      last.set(file, { ...base, cuts: a.cuts, ...(a.audio ? { peaks: a.audio.peaks, loudness: a.audio.loudness } : {}), ready: true });
    }).catch(() => { if (last.get(file)?.version === version) last.set(file, { ...base, ready: true }); });
    return last.get(file);
  }

  function stream(req, res, path, type) {
    const { size } = statSync(path);
    if (!size) { res.writeHead(503, { 'Retry-After': '1' }); return res.end(); } // a render has just opened it
    const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    let start = 0, end = size - 1;
    if (m && (m[1] || m[2])) {
      if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); } else start = Math.max(0, size - Number(m[2]));
      if (start > end || start >= size) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    }
    res.writeHead(m ? 206 : 200, { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, 'Cache-Control': 'no-store',
      ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}),
      // An SVG opened on its own must not run as a page of this origin.
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'HEAD') return res.end();
    const body = createReadStream(path, { start, end });
    body.on('error', () => res.destroy()); res.on('close', () => body.destroy());
    body.pipe(res);
  }

  const viewOf = (file) => '/view/' + file.split('/').map(encodeURIComponent).join('/');
  async function handler(req, res) {
    const say = (status, body, type = 'text/plain') => { res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }); res.end(body); };
    try {
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return say(403, 'This page is for this computer only.');
      if (!['GET', 'HEAD'].includes(req.method)) return say(405, 'Read only');
      const url = new URL(req.url, 'http://x');
      if (url.pathname === '/') { res.writeHead(302, { Location: viewOf(files[0]) }); return res.end(); }
      if (url.pathname === '/__player/player.js') return say(200, asset('player.js'), 'text/javascript; charset=utf-8');
      const file = url.pathname.startsWith('/view/') ? decodeURIComponent(url.pathname.slice(6)) : url.searchParams.get('file');
      if (!files.includes(file)) return say(404, 'Not one of the files being reviewed.');
      if (url.pathname.startsWith('/view/')) return say(200, withLoader(asset('index.html').toString(), gate), 'text/html; charset=utf-8');
      if (url.pathname === '/__player/info') return say(200, JSON.stringify(await info(file)), 'application/json');
      if (url.pathname === '/__player/place') { // where moments of an earlier version are now
        const was = keptVersion(url.searchParams.get('v')), path = join(root, file);
        // Only for the version the page is showing: a newer render may have landed meanwhile.
        if (url.searchParams.get('to') !== versionOf(path)) return say(409, 'That version is not the one on disk.');
        const now = was && await analyse(path);
        return say(200, JSON.stringify(url.searchParams.getAll('t').slice(0, 3).map((t) => (was && Number.isFinite(Number(t)) ? findMoment(was, now, Number(t)) : null))), 'application/json');
      }
      if (url.pathname === '/__player/media') {
        const path = join(root, file), type = MEDIA_TYPES[extname(file).toLowerCase()];
        const shown = last.get(file) || await info(file);
        return shown.plays ? stream(req, res, path, type === 'video/quicktime' ? 'video/mp4' : type) : stream(req, res, await playable(path), 'video/mp4');
      }
      return say(404, 'Not found');
    } catch (e) { if (res.headersSent) return res.destroy(); say(e.code === 'ENOENT' ? 404 : 500, JSON.stringify({ error: String(e.message).slice(0, 300) }), 'application/json'); }
  }
  return { root, files, handler, first: viewOf(files[0] || '') };
}
