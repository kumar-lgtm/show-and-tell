// Where in a picture a note points, and which file that picture is.
//
// A film, a game or a photo is one element, so "canvas" or "video" says
// nothing. The note keeps the place as a share of the picture, which survives a
// resize, and the name of the file when the page is the player (player.js).
//
// Imported by the toolbar bundle and the server. What a page sends is cleaned
// here before it is stored or printed to an agent.
const short = (v, n) => (typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, n) : '');
const percent = (v) => { const n = Number(v); return Number.isFinite(n) && n >= -1 && n <= 101 ? Math.round(Math.max(0, Math.min(100, n)) * 10) / 10 : undefined; };
const pixels = (v) => (Number.isInteger(v) && v > 0 && v <= 65536 ? v : undefined);
const OF = new Set(['video', 'canvas', 'img', 'svg']);
const KINDS = new Set(['video', 'audio', 'image']);

export function cleanPoint(p) {
  const x = percent(p?.x), y = percent(p?.y);
  if (x === undefined || y === undefined || !OF.has(p.of)) return undefined;
  // x and y are a share of the picture itself. `display` is the same place as a share of its element, which a crop or
  // bars make another number; `source` the picture's own size; `region` the part of the picture a box was drawn over.
  const dx = percent(p.display?.x), dy = percent(p.display?.y), width = pixels(p.source?.width), height = pixels(p.source?.height), region = cleanRegion(p.region);
  return { x, y, of: p.of, ...(dx !== undefined && dy !== undefined ? { display: { x: dx, y: dy } } : {}), ...(width && height ? { source: { width, height } } : {}), ...(region ? { region } : {}) };
}
function cleanRegion(r) {
  const [x0, x1, y0, y1] = [r?.x0, r?.x1, r?.y0, r?.y1].map(percent);
  return x1 > x0 && y1 > y0 ? { x0, x1, y0, y1 } : undefined;
}
/** The file as its name under the reviewed folder: relative, no way up or out. */
export function cleanMedia(m) {
  const file = short(m?.file, 400);
  if (!file || !KINDS.has(m.kind) || /^[/\\]|^[a-z]:|\\|(^|\/)\.\.(\/|$)/i.test(file)) return undefined;
  const width = pixels(m.width), height = pixels(m.height);
  // Which render of the file the note was left on (media.js versionOf): its moment is found again in a later one.
  return { file, kind: m.kind, ...(width && height ? { width, height } : {}), ...(/^[a-f0-9]{20}$/.test(m.version) ? { version: m.version } : {}) };
}

// ---- a game ------------------------------------------------------------------
const number = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) / 1000 : undefined);
const numbers = (list, n) => (Array.isArray(list) && list.length === n && list.every((v) => number(v) !== undefined) ? list.map(number) : undefined);
function cleanObject(o) {
  if (!o || typeof o !== 'object') return undefined;
  const names = (Array.isArray(o.names) ? o.names : []).slice(0, 6).map((n) => short(n, 60)).filter(Boolean), kind = short(o.kind, 30);
  if (!kind) return undefined;
  const way = Array.isArray(o.way) && o.way.every((n) => Number.isInteger(n) && n >= 0) ? o.way.slice(0, 24) : undefined, out = { names, kind };
  for (const [k, v] of Object.entries({ way, instance: Number.isInteger(o.instance) && o.instance >= 0 ? o.instance : undefined, position: numbers(o.position, 3), size: numbers(o.size, 3), screen: numbers(o.screen, 4),
    color: /^#[\da-f]{6}$/i.test(o.color) ? o.color : undefined, source: short(o.source, 160) || undefined })) if (v !== undefined) out[k] = v;
  return out;
}
// Only a short semantic id, label and normalized hit point travel with a part.
export function cleanSurface(value) {
  if (!value || !['2d', 'part', 'frame', 'component'].includes(value.kind)) return;
  const id = short(value.id, 120), label = short(value.label, 80);
  if (!label || !id || !Array.isArray(value.local) || value.local.length !== 2 ||
      !value.local.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) return;
  const source = short(value.source, 160);
  return { kind: value.kind, id, label, local: value.local.map((n) => +n.toPrecision(7)),
    ...(source ? { source } : {}), ...(/^#[a-f0-9]{6}$/i.test(value.color) ? { color: value.color } : {}) };
}

// A Three.js target on a regular page. Never persist the scene, object,
// material uniforms or arbitrary userData. Local coordinates need more than
// three decimals, particularly on a model drawn in metres at a small scale.
export function cleanThree(value) {
  const out = cleanObject(value);
  const vector = (v) => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x) && Math.abs(x) <= 1e12);
  if (!out?.way?.length || !vector(value.local) || !vector(value.position)) return;
  out.local = value.local.map((x) => +x.toPrecision(9));
  if (Array.isArray(value.view) && value.view.length === 2 && value.view.every((n) => Number.isFinite(n) && n >= 0 && n <= 1)) {
    out.view = value.view.map((n) => +n.toPrecision(9));
  }
  for (const [key, limit] of [['id', 120], ['scene', 80], ['material', 80], ['shape', 80], ['session', 80]]) {
    const v = short(value[key], limit);
    if (v) out[key] = v;
  }
  if(out.kind==='part' && typeof value.corner==='string' && /^[\w-]{1,50}$/.test(value.corner))out.corner=value.corner;
  if(typeof value.pass==='string'&&/^-?[\d.]+(?:\/[\d.]+){5}$/.test(value.pass)&&value.pass.length<=48)out.pass=value.pass;
  if(Number.isInteger(value.slot)&&value.slot>=0&&value.slot<10000)out.slot=value.slot;
  if(typeof value.texture==='string'&&/^[\w .-]{1,60}$/.test(value.texture))out.texture=value.texture;
  if(['material','texture'].includes(value.focus)&&out[value.focus])out.focus=value.focus;
  if(Array.isArray(value.pose)&&value.pose.length===32&&value.pose.every(n=>Number.isSafeInteger(n)&&Math.abs(n)<=1e10))
    out.pose=value.pose;
  if(Array.isArray(value.projection)&&value.projection.length===6&&value.projection.every(n=>Number.isInteger(n)&&Math.abs(n)<=100000))
    out.projection=value.projection;
  if (vector(value.triangle) && value.triangle.every((v) => Number.isInteger(v) && v >= 0) &&
      vector(value.weights) && value.weights.every((v) => v >= 0 && v <= 1) && Math.abs(value.weights.reduce((a, b) => a + b) - 1) < 1e-5) {
    out.triangle = value.triangle;
    out.weights = value.weights.map((x) => +x.toPrecision(9));
  }
  return out;
}

/** Plain values only, three levels deep and small: it is printed to an agent and handed back to the game. */
export function cleanState(value, deep = 0) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'boolean' || value === null) return value;
  if (typeof value === 'string') return short(value, 120);
  if (deep >= 3 || typeof value !== 'object') return undefined;
  if (Array.isArray(value)) return value.slice(0, 60).map((v) => cleanState(v, deep + 1) ?? null);
  return Object.fromEntries(Object.entries(value).slice(0, 60).filter(([k]) => /^[\w$ .-]{1,40}$/.test(k) && k !== '__proto__').map(([k, v]) => [k, cleanState(v, deep + 1)]).filter(([, v]) => v !== undefined));
}
export function cleanGame(g) {
  if (!g || typeof g !== 'object') return undefined;
  const moment = short(g.moment, 16), played = number(g.played);
  if (!/^[a-z0-9]{4,16}$/.test(moment)) return undefined;
  const object = cleanObject(g.object), state = g.state && typeof g.state === 'object' && !Array.isArray(g.state) ? cleanState(g.state) : undefined;
  return { moment, ...(played >= 0 ? { played } : {}), ...(object ? { object } : {}), ...(state && JSON.stringify(state).length <= 6000 ? { state } : {}), restores: g.restores === true };
}
const things = (g) => {
  const o = g.object; if (!o) return '';
  const name = o.names.length ? o.names.join(' › ') : 'unnamed';
  return [`${name} (${o.kind}${o.instance !== undefined ? ', number ' + (o.instance + 1) : ''})`, o.position && `at ${o.position.join(', ')}`, o.size && `${o.size.join(' × ')} in size`, o.color].filter(Boolean).join(' · ');
};

export function spotRows(a) {
  const game = cleanGame(a.game), three = cleanThree(a.three), surface = cleanSurface(a.surface);
  return [...placeRows(a), ...(surface ? [
    ['target', [surface.kind, surface.label, surface.id, surface.color].filter(Boolean).join(' · ')],
    ['local point', surface.local.map((n) => +(100*n).toFixed(2) + '%').join(', ')],
    ...(surface.source ? [['source', surface.source]] : [])] : []), ...(three ? [
    ['3D object', [three.scene, things({ object: three }), three.id && 'id ' + three.id, three.material,three.slot!=null?'Slot '+three.slot:null,three.texture,three.focus&&'Review '+three.focus].filter(Boolean).join(' · ')],
    ['local point', three.local.join(', ')],
    ...(three.projection ? [['projected box',three.projection.slice(2).join(', ')+' px (left, top, width, height on '+three.projection.slice(0,2).join(' × ')+')']] : []),
    ...(three.source ? [['source', three.source]] : [])] : []), ...(game ? [
    ['game', `stopped ${(game.played ?? 0).toFixed(1)} s into this run`],
    ...(game.object ? [['object', things(game)]] : []), ...(game.object?.source ? [['source', game.object.source]] : []),
    ...(game.state ? [['state', JSON.stringify(game.state)]] : [])] : [])];
}
function placeRows(a) {
  const media = cleanMedia(a.media), point = cleanPoint(a.point), rows = [];
  if (media) rows.push(['file', media.file + (media.width ? ` · ${media.width}×${media.height}` : '')]);
  const what = point && (point.of === 'img' || point.of === 'svg' ? 'picture' : point.of), size = media?.width ? media : point?.source;
  const at = (x, y) => (size ? ` (${Math.round((x / 100) * size.width)}, ${Math.round((y / 100) * size.height)} px)` : '');
  const apart = (p, q) => Math.abs(p - q) > 1;
  if (point && !a.box) {
    // Cropped or letterboxed: the same place is another share of the element, for whoever looks at the page.
    const d = point.display, shown = d && (apart(d.x, point.x) || apart(d.y, point.y)) ? ` · on the page, ${d.x}% across and ${d.y}% down its element` : '';
    rows.push(['point', `${point.x}% across, ${point.y}% down the ${what}${at(point.x, point.y)}${shown}`]);
  }
  const r = a.box && point?.region, of = a.box?.of;
  if (r && of && ['x0', 'x1', 'y0', 'y1'].some((k) => apart(r[k], of[k]))) rows.push(['part', `${r.x0}–${r.x1}% across and ${r.y0}–${r.y1}% down the ${what} itself${size ? `, from${at(r.x0, r.y0)} to${at(r.x1, r.y1)}` : ''}`]);
  return rows;
}

const boxed = (of) => (of && [of.x0, of.x1, of.y0, of.y1].every(Number.isFinite) && of.x1 - of.x0 >= 1 && of.y1 - of.y0 >= 1 ? { x0: of.x0, x1: of.x1, y0: of.y0, y1: of.y1 } : null);
/** The part of the picture's own pixels a note is about, in percent: its box, or a small square round its point. For looking in the file. */
export function areaOf(a) {
  const p = cleanPoint(a.point);
  return (a.box && boxed(p?.region)) || boxed(a.box?.of) || (p ? around(p) : null);
}
/** The same as a share of its element on the page. For drawing over it. */
export function displayAreaOf(a) {
  const p = cleanPoint(a.point);
  return boxed(a.box?.of) || (p ? around(p.display || p) : null);
}
function around(p) {
  const [x, y] = [Math.max(4, Math.min(96, p.x)), Math.max(6, Math.min(94, p.y))];
  return { x0: x - 4, x1: x + 4, y0: y - 6, y1: y + 6 };
}
