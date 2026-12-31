// Serves a folder of finished web files (a game exported to one .html, a build
// in dist/) with the review toolbar added as each page is sent. The files on
// disk are only read, and nothing outside the folder can be.
import { closeSync, createReadStream, readFileSync, realpathSync } from 'node:fs';
import { basename, dirname, extname, relative, sep } from 'node:path';
import { pipeline } from 'node:stream';
import { openPlainFile, realPathInside } from './plain-file.js';
import { withLoader } from './start.js';

const TYPES = { '.html': 'text/html; charset=utf-8', '.htm': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4', '.mp4': 'video/mp4', '.webm': 'video/webm', '.txt': 'text/plain; charset=utf-8', '.map': 'application/json', '.xml': 'application/xml', '.gltf': 'model/gltf+json', '.glb': 'model/gltf-binary', '.webmanifest': 'application/manifest+json' };
// What games are exported with. Sent as plain bytes: nothing here is run by the browser.
for (const type of 'bin,data,pck,hdr,exr,ktx,ktx2,basis,dds,tga,obj,mtl,fbx,stl,ply,drc,vox,atlas,skel,fnt,tmx,tsx,ldtk,tmj,tsj,tres,cur,otf,opus,flac,aac,mid,sf2,glsl,vert,frag,wgsl,csv,yaml,yml,br,gz,unityweb,symbols,mem,dat,pak,zip'.split(',')) TYPES['.' + type] ??= 'application/octet-stream';
export const isPage = (file) => /\.html?$/i.test(file);

/** `gate` goes at the very start of <head>: it has to run before the game's own scripts. */
const first = (html, gate) => { const at = /<head(?:\s[^>]*)?>/i.exec(html); return at ? html.slice(0, at.index + at[0].length) + `<script>${gate}</script>` + html.slice(at.index + at[0].length) : withLoader(html, gate); };

// Both the file server and Inbox must agree on which pages this preview serves.
function previewFile(root, path) {
  if (path.split('/').some(part => part.startsWith('.'))) return null;
  return realPathInside(root, path);
}

/** Only confirm a regular HTML page inside the active export. No network request. */
export function hasPreviewPage(root, saved) {
  try {
    const file = previewFile(root, decodeURIComponent(new URL(saved).pathname));
    if (!file || !isPage(file)) return false;
    closeSync(openPlainFile(file).fd);
    return true;
  } catch { return false; }
}

export function createPages({ target, gate, directory, transform = html => html }) {
  const refused = new Set();
  const path = realpathSync(target), root = directory ? realpathSync(directory) : dirname(path);
  const inside = relative(root, path);
  if (inside.startsWith('..') || inside.split(sep).some(p => p.startsWith('.'))) throw new Error('Choose a page inside the preview folder.');
  const page = '/' + inside.split(sep).map(encodeURIComponent).join('/');
  function handler(req, res) {
    const say = (status, text) => { res.writeHead(status, { 'Content-Type': 'text/plain' }); res.end(text); };
    let fd; // open until it is closed below, or a stream has taken it over
    try {
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) return say(403, 'This page is for this computer only.');
      if (!['GET', 'HEAD'].includes(req.method)) return say(405, 'Read only');
      const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (url === '/') { res.writeHead(302, { Location: page }); return res.end(); }
      const file = previewFile(root, url), type = file && TYPES[extname(file).toLowerCase()];
      if (!file) return say(404, 'Not found');
      if (!type && !refused.has(url)) { refused.add(url); console.log(`Not sent to the page: ${url} (a kind of file this doesn’t know).`); }
      if (!type) return say(404, 'Not found');
      const opened = openPlainFile(file), { size } = opened.stat; fd = opened.fd;
      if (isPage(file)) { const html = first(transform(readFileSync(fd, 'utf8')), gate); res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store' }); return res.end(html); }
      const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), start = m ? Number(m[1]) : 0, end = m && m[2] ? Math.min(size - 1, Number(m[2])) : size - 1;
      if (m && start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
      res.writeHead(m ? 206 : 200, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1, ...(m ? { 'Content-Range': `bytes ${start}-${end}/${size}` } : {}) });
      if (req.method === 'HEAD' || !size) return res.end();
      const body = createReadStream(null, { fd, start, end }); fd = undefined; // the stream closes it, however the response ends
      pipeline(body, res, () => {});
    } catch (e) { if (res.headersSent) return res.destroy(); say(e instanceof URIError || e.code === 'ERR_INVALID_URL' ? 400 : 404, 'Not found'); }
    finally { if (fd !== undefined) closeSync(fd); }
  }
  return { root, files: [basename(path)], handler, first: page };
}
