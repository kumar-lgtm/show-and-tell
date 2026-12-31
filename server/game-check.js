// Did an edit do what a note on a running game asks?
//
// The game is loaded in headless Chromium, taken back to the note's moment when
// it can do that itself (`restore`, toolbar/game.js), stopped, and measured: the
// object pointed at, everything else that shows, the light, the picture there,
// and the game's own values. Without `restore` the object is still found and
// measured, but the picture is the game's opening, so anything about the
// picture goes to the reviewer.
//
// A game moves while it is looked at. Each look samples three moments, chance is
// the same in every load, and only a difference larger than the game makes by
// itself counts.
//
// Nothing here ever passes by itself. A pass closes a note without anybody
// looking, and half a second of a game can't show that an enemy no longer
// patrols or that a jump feels wrong. What was asked for is measured, what is
// clearly wrong fails, whatever else is seen to change is said, and the
// reviewer plays it. "Clean" below is the best a result can be.
import { loadPlaywright, NO_PLAYWRIGHT } from './shots.js';
import { threeTools } from './three-pick.js';
import { areaOf, cleanGame } from './spot.js';
import { isColor, colorNames } from './intent.js';
import { CELLS, FRAME, TINTS, cellsOf, middle, unexplained, vanished } from './film-compare.js';
import { THUMB } from './media.js';

export const CLEAN = 'Measured as asked, and nothing else was seen to change. Play it to confirm.';
const REST = 'Rest of the game', OPENING = 'The pictures show how the game opens.';
const labels = { size: 'Size', width: 'Width', height: 'Height', x: 'Position x', y: 'Position y', z: 'Position z', color: 'Colour', visible: 'Shown', brightness: 'Brightness', contrast: 'Contrast', saturation: 'Colour strength' };
const picture = ['brightness', 'contrast', 'saturation'], operators = ['smaller', 'larger', 'same', 'changed', 'equals', 'min', 'max'];
const isState = (m) => /^state\.[\w$ .-]{1,60}$/.test(m);
const removal = /\b(remov\w*|delet\w*|hid(?:e|den)|get(?:ting)? rid|drop|lose|without|no|take (?:this|it|that|them) (?:out|off|away))\b/i;
const said = (note) => [note.note || note.comment, ...(note.replies || []).filter((r) => r.from === 'reviewer' && r.message !== 'Reopened: not right yet.').map((r) => r.message)].filter(Boolean).join(' ');
const rule = (metric, op, value = '') => ({ metric, op, scope: 'recorded', value });
/** The game's numbers and flags, flattened: {"hero.speed": 4, "level": 2}. */
export function flat(state, at = '', out = {}) {
  for (const [k, v] of Object.entries(state || {})) { const key = at ? at + '.' + k : k; if (v && typeof v === 'object') flat(v, key, out); else if (['number', 'boolean', 'string'].includes(typeof v)) out[key] = v; }
  return out;
}

function valid(check, note) {
  if (!check || typeof check.metric !== 'string' || !operators.includes(check.op) || typeof check.value !== 'string' || check.value.length > 40) return false;
  const { metric, op, value } = check, text = said(note);
  if (!Object.hasOwn(labels, metric) && !(isState(metric) && metric.slice(6) in flat(cleanGame(note.game)?.state))) return false;
  if (metric === 'visible') return op === 'equals' && value === 'no' && removal.test(text);
  if (!['equals', 'min', 'max'].includes(op)) return !value;
  if (metric === 'color') return op === 'equals' && (colorNames.includes(value) || /^#[\da-f]{6}$/i.test(value)) && text.toLowerCase().includes(value.toLowerCase());
  return /^-?\d{1,6}(\.\d{1,3})?$/.test(value) && !!text.match(/-?\d+(?:\.\d+)?/g)?.includes(value);
}
export function readGoal(text) {
  const m = /^\s*(state\.[\w$.-]+|[a-z]+)\s+([a-z]+)(?:\s+(.+?))?\s*$/is.exec(String(text));
  if (!m) return { text: String(text) };
  const metric = m[1].startsWith('state.') ? m[1] : Object.keys(labels).find((k) => k.toLowerCase() === m[1].toLowerCase()) || m[1];
  return { ...rule(metric, m[2].toLowerCase(), (m[3] || '').toLowerCase()), text: String(text) };
}
export function goalProblem(goal, note) {
  const own = Object.keys(flat(cleanGame(note.game)?.state)).map((k) => 'state.' + k);
  if (!goal.metric || !(Object.hasOwn(labels, goal.metric) || own.includes(goal.metric))) return `"${goal.text}" isn't a goal for this game. Write <measurement> <${operators.join('|')}> [value]. Measurements: ${[...Object.keys(labels), ...own].join(', ')}.${own.length ? '' : ' The game’s own values can be measured too, once it offers state (see the skill, Games).'}`;
  if (!operators.includes(goal.op)) return `"${goal.text}": use one of ${operators.join(', ')}.`;
  if (valid(goal, note)) return;
  const takes = ['equals', 'min', 'max'].includes(goal.op);
  return `"${goal.text}": ${goal.value && !takes ? `${goal.op} takes no value.` : takes && !goal.value ? `${goal.op} needs a value from the note.` : 'the note doesn’t ask for that. A value has to come from the reviewer’s words; otherwise use larger or smaller.'}`;
}

function fast(note) {
  const t = said(note).toLowerCase().trim().replace(/[.!]+$/, '').replace(/^please /, ''), thing = cleanGame(note.game)?.object;
  if (!thing) return;
  const it = '(this|it|him|her|them|the \\w+)', words = new Set([thing.kind, thing.names.at(-1) || ''].flatMap((n) => n.toLowerCase().split(/[^a-z0-9]+/)));
  // "The lamps" while pointing at the ground is not about the ground, nor "the hero" about his head.
  const mine = (who) => !who || !who.startsWith('the ') || words.has(who.slice(4)) || words.has(who.slice(4).replace(/s$/, ''));
  const about = (re) => { const m = re.exec(t); return m && mine(m[1]) ? m : null; };
  if (about(new RegExp(`^(?:make ${it} )?bigger$`)) || about(new RegExp(`^(?:${it}(?: is|.s)? )?too small$`))) return rule('size', 'larger');
  if (about(new RegExp(`^(?:make ${it} )?smaller$`)) || about(new RegExp(`^(?:${it}(?: is|.s)? )?too big$`))) return rule('size', 'smaller');
  if (about(new RegExp(`^(?:remove|delete|get rid of|hide) ${it}$`))) return rule('visible', 'equals', 'no');
  const c = about(new RegExp(`^(?:make )?${it}(?: should be)? (\\w+)$`)); if (c && colorNames.includes(c[2])) return rule('color', 'equals', c[2]);
}
export async function plan(note, planner, signal) {
  const last = note.replies?.at(-1);
  if (note.proof?.intent?.plan?.checks?.length && last?.reopen && last.message === 'Reopened: not right yet.' && !(note.revisedAt > note.reopenedAt)) return note.proof.intent.plan;
  const direct = fast(note); if (direct) return { checks: [direct], human: false };
  const own = Object.entries(flat(cleanGame(note.game)?.state)).filter(([, v]) => typeof v === 'number').slice(0, 60), metrics = [...Object.keys(labels), ...own.map(([k]) => 'state.' + k)], thing = cleanGame(note.game)?.object;
  const choice = (values) => ({ type: 'string', enum: values });
  const schema = { type: 'object', additionalProperties: false, required: ['checks', 'human'], properties: { human: { type: 'boolean' }, checks: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['metric', 'op', 'value'], properties: { metric: choice(metrics), op: choice(operators), value: { type: 'string' } } } } } };
  let out; try { out = await planner({ request: said(note).slice(0, 4000), target: thing ? [thing.names.at(-1), thing.kind].filter(Boolean).join(', ') : '', medium: 'game', schema, signal }); } catch {}
  if (!out || !Array.isArray(out.checks) || out.checks.length > 5 || typeof out.human !== 'boolean' || !out.checks.every((c) => valid(c, note))) return { checks: [], human: true };
  const checks = out.checks.map((c) => rule(c.metric, c.op, c.value));
  // Named what this is a part of: the part alone can't stand for it.
  const whole = new Set((thing?.names.slice(0, -1) || []).flatMap((n) => n.toLowerCase().split(/[^a-z0-9]+/)).filter((w) => w.length > 2 && !(thing.names.at(-1) || '').toLowerCase().includes(w)));
  const more = said(note).toLowerCase().split(/[^a-z0-9]+/).some((w) => whole.has(w) || whole.has(w.replace(/s$/, '')));
  return { checks, human: out.human || more || !checks.length || checks.every((c) => c.op === 'same') };
}
const name = (m) => labels[m] || m.slice(6);
export const goalsText = (p) => p.checks.map((c) => name(c.metric) + ' ' + c.op + (c.value ? ' ' + c.value : '')).join(', ') + (p.human ? ' (human review needed)' : '');

// ---- one look at the game ----------------------------------------------------
/** Runs in the page, once the game draws: three samples, the last one stopped at the moment. */
async function observe(tools, { state, restores, wanted, was, W, H }) {
  const g = window.__SAT_GAME__, t = tools(g), hook = () => window.__SHOW_AND_TELL__?.game, wait = (ms) => new Promise((r) => g.native.timeout(r, ms));
  const until = async (test, ms) => { for (const end = g.native.now() + ms; g.native.now() < end; await wait(40)) if (test()) return true; return false; };
  const values = () => { try { return JSON.parse(JSON.stringify(hook()?.state?.() ?? null)); } catch { return null; } };
  const canvases = () => [...document.querySelectorAll('canvas')].map((c) => ({ c, r: c.getBoundingClientRect() })).filter(({ r, c }) => r.width > 40 && r.height > 40 && c.width > 1);
  const small = () => {
    const list = canvases(), top = list.slice().sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height)[0]; if (!top) return null;
    const c = document.createElement('canvas'); c.width = W * 4; c.height = H * 4; const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, c.width, c.height); x.imageSmoothingQuality = 'high';
    const kx = c.width / top.r.width, ky = c.height / top.r.height; for (const { c: from, r } of list) { try { x.drawImage(from, (r.left - top.r.left) * kx, (r.top - top.r.top) * ky, r.width * kx, r.height * ky); } catch {} }
    const o = document.createElement('canvas'); o.width = W; o.height = H; const y = o.getContext('2d', { willReadFrequently: true }); y.imageSmoothingQuality = 'high'; y.drawImage(c, 0, 0, W, H);
    try { return [...y.getImageData(0, 0, W, H).data].filter((_, i) => i % 4 !== 3); } catch { return null; }
  };
  /** Words and pictures lying over the game: a score, a button. Numbers change by themselves. */
  const page = () => {
    const out = []; for (const n of document.body.querySelectorAll('*')) {
      if (out.length > 400 || n.localName === 'canvas' || n.closest('script,style,noscript,template')) continue;
      const text = [...n.childNodes].filter((c) => c.nodeType === 3).map((c) => c.data).join(' ').replace(/\s+/g, ' ').trim().replace(/\d+/g, '#').slice(0, 60);
      if ((text || n.matches('img,svg,video')) && n.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && n.getBoundingClientRect().width > 1) out.push(text || n.localName + ' ' + (n.getAttribute('src') || n.id || '').slice(-40));
    }
    return out;
  };
  let sure = true, lost = false, watched = null;
  const sample = () => {
    const all = t.survey(), out = { picture: small(), all, page: page(), values: values() };
    if (all && wanted) { const f = t.find(wanted, was); lost = !f; if (f) { sure &&= f.sure; watched = f.hit.object; try { out.me = t.measure(f.hit); } catch {} } }
    return out;
  };
  /** After every loop has drawn, before the frame is shown. */
  const frameEnd = (fn, ms = 1500) => new Promise((r) => { let done = false; const go = () => { if (done) return; done = true; g.onframe = null; r(fn()); }; g.onframe = go; g.native.timeout(go, ms); });
  const frames = async (n) => { const from = g.frames; await until(() => g.frames >= from + n, 2500); };

  // The game's own numbers before anything is put back: what a fresh start has, tuning included.
  const first = values(); await wait(350); const second = values();
  let back = false, broke = ''; const go = async () => { try { await hook().restore(state); } catch (e) { broke = String(e?.message || e).slice(0, 200); } };
  if (restores && state && await until(() => typeof hook()?.restore === 'function', 15000)) { back = true; await go(); await frames(3); } else await wait(700);
  const a = await frameEnd(sample), start = g.frames, clock = g.native.now();
  // A blinking object can be visible in all three surveys. Follow only the
  // selected node and its parents between them, without rescanning the scene.
  let blinked = false;
  if (a.me?.shown) g.onframe = () => {
    for (let n = watched; n; n = n.parent) {
      if (n.visible === false) { blinked = true; g.onframe = null; break; }
    }
  };
  await wait(600);
  const fps = Math.round(((g.frames - start) / (g.native.now() - clock)) * 1000), b = await frameEnd(sample);
  if (back) { await go(); await frames(3); }
  const c = await frameEnd(() => { const s = sample(); g.freeze(); return s; }); g.freeze();
  back &&= !broke;

  // One list from three: where a thing is, how far it wanders, what about it changes by itself.
  // A level that is built again is made of new objects: those are paired by what they are and where.
  const dist = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]), lists = [a, b, c].map((s) => (s.all?.objects || []).slice()), kindOf = (o) => o.shape + '|' + o.name;
  const pools = lists.slice(0, 2).map((list) => { const ids = new Map(list.map((o) => [o.id, o])), kinds = new Map(); for (const o of list) kinds.set(kindOf(o), [...(kinds.get(kindOf(o)) || []), o]); return { ids, kinds, used: new Set() }; });
  const partner = (o, { ids, kinds, used }) => { let p = ids.get(o.id); if (!p) p = (kinds.get(kindOf(o)) || []).filter((x) => !used.has(x)).reduce((m, x) => (!m || dist(x.at, o.at) < dist(m.at, o.at) ? x : m), null); if (p) used.add(p); return p; };
  const mine = new Set([a.me?.id, b.me?.id, c.me?.id].filter(Boolean));
  const merged = (seen) => {
    const o = seen.at(-1), range = (read) => { const v = seen.map(read); return [Math.min(...v), Math.max(...v)]; }, steady = (read) => (seen.every((x) => read(x) === read(o)) ? read(o) : null);
    let wander = 0; for (const p of seen) for (const q of seen) wander = Math.max(wander, dist(p.at, q.at));
    const lively = [wander > 0.1 * Math.max(...o.dims) && 'moves', o.turn && seen.some((x) => x.turn && x.turn.some((v, k) => Math.abs(v - o.turn[k]) > 0.004)) && 'turns', seen.some((x) => x.look.pose !== o.look.pose) && 'gestures'].filter(Boolean);
    const turns = !o.turn || seen.some((x) => !x.turn || x.turn.some((v, k) => Math.abs(v - o.turn[k]) > 0.004));
    return { shape: o.shape, name: o.name, at: o.at, size: o.size, wander, range: o.at.map((_, k) => range((x) => x.at[k])), lively, dims: o.dims.map((_, k) => range((x) => x.dims[k])), turn: turns ? null : o.turn,
      look: Object.fromEntries(Object.keys(o.look).map((k) => [k, steady((x) => x.look[k])])), ...(seen.length < 3 ? { comes: true } : {}), ...(seen.some((x) => mine.has(x.id)) ? { me: true } : {}) };
  };
  const objects = lists[2].map((o) => merged([partner(o, pools[0]), partner(o, pools[1]), o].filter(Boolean)));
  if (blinked) for (const o of objects) if (o.me) o.comes = true;
  // Seen before, not at the end: it blinks, or was on its way out.
  for (const o of lists[1].filter((x) => !pools[1].used.has(x))) objects.push({ ...merged([partner(o, pools[0]), o].filter(Boolean)), comes: true });
  for (const o of lists[0].filter((x) => !pools[0].used.has(x))) objects.push({ ...merged([o]), comes: true });
  const pages = [a, b, c].map((s) => s.page), over = pages[2].filter((x) => pages[0].includes(x) && pages[1].includes(x));
  const three = [a.me, b.me, c.me], spread = {};
  if (c.me) for (const [k, read] of Object.entries({ size: (m) => m.size, width: (m) => m.width, height: (m) => m.height, x: (m) => m.at[0], y: (m) => m.at[1], z: (m) => m.at[2] })) { const v = three.filter(Boolean).map(read); spread[k] = Math.max(...v) - Math.min(...v); }
  const top = canvases().sort((p, q) => q.r.width * q.r.height - p.r.width * p.r.height)[0];
  return { back, broke, fps, first, second, state: values(), moments: [a.values, b.values, c.values], measured: objects.length > 1, objects, over, limited: !!c.all?.limited, world: c.all && a.all?.world === c.all.world && b.all?.world === c.all.world ? c.all.world : null,
    me: c.me || null, lost, sure, spread, pictures: [a.picture, b.picture, c.picture],
    clip: top && { x: Math.max(0, top.r.left), y: Math.max(0, top.r.top), width: Math.min(innerWidth, top.r.right) - Math.max(0, top.r.left), height: Math.min(innerHeight, top.r.bottom) - Math.max(0, top.r.top) } };
}
/** Runs in the page: the look of one area of a picture. */
async function lookAt({ data, area, W, H }) {
  const img = new Image(); img.src = 'data:image/jpeg;base64,' + data; await img.decode();
  const c = document.createElement('canvas'), N = 48; c.width = c.height = N; const x = c.getContext('2d'), a = area || { x0: 0, x1: 100, y0: 0, y1: 100 };
  const read = (r) => { x.drawImage(img, (r.x0 / 100) * img.width, (r.y0 / 100) * img.height, Math.max(1, ((r.x1 - r.x0) / 100) * img.width), Math.max(1, ((r.y1 - r.y0) / 100) * img.height), 0, 0, N, N); return x.getImageData(0, 0, N, N).data; };
  const sum = [0, 0, 0], light = []; let sat = 0; const d = read(a);
  for (let i = 0; i < d.length; i += 4) { sum[0] += d[i]; sum[1] += d[i + 1]; sum[2] += d[i + 2]; light.push((0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 2.55); const hi = Math.max(d[i], d[i + 1], d[i + 2]); sat += hi ? (hi - Math.min(d[i], d[i + 1], d[i + 2])) / hi : 0; }
  const n = light.length, mean = light.reduce((p, q) => p + q, 0) / n, one = (v) => Math.round(v * 10) / 10, all = read({ x0: 0, x1: 100, y0: 0, y1: 100 });
  let lo = 255, hi = 0; for (let i = 0; i < all.length; i += 4) { const v = (all[i] + all[i + 1] + all[i + 2]) / 3; lo = Math.min(lo, v); hi = Math.max(hi, v); }
  const o = document.createElement('canvas'); o.width = W; o.height = H; const y = o.getContext('2d', { willReadFrequently: true }); y.imageSmoothingQuality = 'high'; y.drawImage(img, 0, 0, W, H);
  return { small: [...y.getImageData(0, 0, W, H).data].filter((_, i) => i % 4 !== 3), blank: hi - lo < 4, brightness: one(mean), contrast: one(Math.sqrt(light.reduce((p, v) => p + (v - mean) ** 2, 0) / n)), saturation: one((sat / n) * 100), paint: '#' + sum.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('') };
}
/** Red, green and blue per cell → the small frame film-compare.js reads: light, then two colour planes at half size. */
function frameOf(rgb) {
  if (!rgb) return null;
  const out = Buffer.alloc(FRAME), { width: w, height: h } = THUMB, byte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  for (let i = 0; i < CELLS; i++) out[i] = byte(0.299 * rgb[i * 3] + 0.587 * rgb[i * 3 + 1] + 0.114 * rgb[i * 3 + 2]);
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const c = [0, 0, 0]; for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) for (let k = 0; k < 3; k++) c[k] += rgb[((y + dy) * w + x + dx) * 3 + k] / 4;
    const at = CELLS + (y / 2) * (w / 2) + x / 2; out[at] = byte(128 - 0.169 * c[0] - 0.331 * c[1] + 0.5 * c[2]); out[at + TINTS] = byte(128 + 0.5 * c[0] - 0.419 * c[1] - 0.081 * c[2]);
  }
  return out;
}
const tint = (c) => CELLS + (Math.floor(c / THUMB.width) >> 1) * (THUMB.width / 2) + ((c % THUMB.width) >> 1);
/** How much one cell differs, in light or in colour. */
const light = (f, g, c) => Math.max(Math.abs(f[c] - g[c]), 1.3 * Math.abs(f[tint(c)] - g[tint(c)]), 1.3 * Math.abs(f[tint(c) + TINTS] - g[tint(c) + TINTS]));
/** Cells that change while nobody edits anything: water, sparks, somebody walking. */
function restless(frames) {
  const out = []; const [a, b, c] = frames; if (!a || !b || !c) return out;
  for (let i = 0; i < CELLS; i++) if (light(a, b, i) > 8 || light(b, c, i) > 8 || light(a, c, i) > 8) out.push(i);
  return out;
}

/** The game's own values that change while nobody edits anything, and by how much. */
function restive(list) {
  const out = {}; for (const k of Object.keys(list.at(-1) || {})) { const v = list.map((s) => s[k]).filter((x) => x !== undefined); if (v.some((x) => x !== v[0])) out[k] = v.every((x) => typeof x === 'number') ? Math.max(...v) - Math.min(...v) : true; }
  return out;
}

/** What the browser itself logs when a request or socket is refused, as a check does on purpose. Not an error of the game's. */
export const browserNoise = (text) => /^(?:Failed to load resource|WebSocket)/.test(text);

export function gameBackend(project, { where }) {
  async function capture({ note, before, signal }) {
    const game = cleanGame(note.game), at = where(note), playwright = loadPlaywright(project.root);
    let browser, timer; const close = () => browser?.close().catch(() => {}), errors = [], blocked = new Set();
    try {
      browser = await playwright.chromium.launch({ timeout: 15000, args: process.platform === 'darwin' ? ['--use-angle=metal'] : [] });
      signal?.addEventListener('abort', close, { once: true }); timer = setTimeout(close, 110000);
      const size = note.viewport?.width ? { width: note.viewport.width, height: note.viewport.height } : { width: 1280, height: 760 };
      const context = await browser.newContext({ viewport: size, deviceScaleFactor: 1, acceptDownloads: false, serviceWorkers: 'block' }), page = await context.newPage();
      // The same luck every time: what is placed at random must not look like an edit, or like a fix.
      await page.addInitScript(() => {
        window.name = 'show-and-tell-measure'; let seed = 20260101; const next = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
        // Many games seed their own from the clock: it stands still until the first frame.
        const real = Date.now.bind(Date), day = 1767225600000; let from = null; Date.now = () => { if (!window.__SAT_GAME__?.frames) return day; from ??= real(); return day + real() - from; };
        Math.random = next; crypto.getRandomValues = (list) => { const bytes = new Uint8Array(list.buffer, list.byteOffset, list.byteLength); for (let i = 0; i < bytes.length; i++) bytes[i] = next() * 256; return list; };
      });
      const add = (text) => { if (errors.length < 60) errors.push(text.replace(/\d+/g, '#').slice(0, 200)); };
      page.on('pageerror', (e) => add(e.message));
      page.on('console', (m) => { if (m.type() === 'error' && !browserNoise(m.text())) add(m.text()); });
      // Same bounds as a page check: this dev server only, and nothing sent. A game
      // that plays online must not join its server each time it is checked.
      await context.routeWebSocket?.('**/*', (socket) => socket.close());
      await context.route('**/*', async (route) => {
        const request = route.request(), url = new URL(request.url());
        if (url.protocol === 'data:' || url.protocol === 'blob:') return route.continue();
        if (url.origin !== at.origin || !['GET', 'HEAD'].includes(request.method()) || url.pathname.includes('/__ag')) { if (url.origin !== at.origin && request.resourceType() === 'script' && !/\/loader\.js$/.test(url.pathname)) blocked.add(url.host); return route.abort(); }
        try { const response = await route.fetch({ maxRedirects: 0, timeout: 60000 }); if (response.status() >= 300 && response.status() < 400 && new URL(response.headers().location || '/', url).origin !== at.origin) return await route.abort(); if (response.status() >= 400 && !/favicon/.test(url.pathname)) add(`Missing file: ${url.pathname}`); await route.fulfill({ response }); } catch { await route.abort().catch(() => {}); }
      });
      const answer = await page.goto(at.url, { waitUntil: 'commit', timeout: 60000 });
      if ((answer?.status() ?? 0) >= 400) return { problem: `${at.url} answered HTTP ${answer.status()}.` };
      await page.waitForFunction('document.readyState !== "loading"', null, { timeout: 60000, polling: 200 }).catch(() => {});
      if (!await page.evaluate(() => !!window.__SAT_GAME__)) return { problem: 'The game was not opened as a game, so it can’t be stopped for a check. Start the review with --game.' };
      for (const from = Date.now(); !await page.evaluate(() => window.__SAT_GAME__.frames > 5); await new Promise((r) => setTimeout(r, 120))) {
        const waited = Date.now() - from;
        if (blocked.size && waited > 6000) return { problem: `The game loads code from ${[...blocked].slice(0, 2).join(' and ')}, which a check doesn’t allow. Serve that code yourself, or judge this one by playing.` };
        if (waited > 40000) return { problem: 'The game never drew a frame.' };
      }
      const wanted = game?.object || null, seen = await page.evaluate(`(${observe.toString()})(${threeTools.toString()}, ${JSON.stringify({ state: game?.state, restores: game?.restores, wanted, was: before?.target || null, W: THUMB.width, H: THUMB.height })})`);
      if (seen.broke) errors.push('Going back to the moment: ' + seen.broke);
      const buf = await page.screenshot({ type: 'jpeg', quality: 88, clip: seen.clip, timeout: 15000, animations: 'allow' });
      const spot = await page.evaluate(lookAt, { data: buf.toString('base64'), area: areaOf(note), W: THUMB.width, H: THUMB.height }), me = seen.me, frames = seen.pictures.map(frameOf).map((f) => (f && !spot.blank && f.subarray(0, CELLS).every((v) => v < 6) ? null : f)), it = seen.objects.find((o) => o.me); // black where the screen isn't: it was not drawn yet
      const one = flat(seen.first), two = flat(seen.second), tuning = Object.fromEntries(Object.entries(one).filter(([k, v]) => two[k] === v));
      return { buf, viewport: seen.clip && { width: Math.round(seen.clip.width), height: Math.round(seen.clip.height) }, back: seen.back, broke: seen.broke, fps: seen.fps, errors, blank: spot.blank, found: !wanted || !!me, shown: wanted ? (me ? me.shown : null) : null, sure: seen.sure,
        target: me && { ...(it || { shape: me.shape, name: me.name, at: me.at, size: me.size, wander: 0, dims: me.dims.map((d) => [d, d]), turn: me.turn, look: me.look }), box: me.box, screen: me.screen, inView: me.inView }, measured: seen.measured, objects: seen.objects, over: seen.over, limited: seen.limited, world: seen.world,
        restive: restive(seen.moments.map((v) => flat(v))), screen: frameOf(spot.small), tuning, state: flat(seen.state), spread: seen.spread, frame: frames[2], restless: restless(frames), painted: !!me && !me.color,
        values: { ...(seen.back ? { brightness: spot.brightness, contrast: spot.contrast, saturation: spot.saturation } : {}), color: me?.color || (seen.back ? spot.paint : undefined), ...(me ? { size: me.size, width: me.width, height: me.height, x: me.at[0], y: me.at[1], z: me.at[2] } : {}) } };
    } catch (e) { return { problem: signal?.aborted ? 'Stopped.' : `The game could not be checked: ${String(e.message).split('\n')[0].slice(0, 160)}` }; }
    finally { clearTimeout(timer); signal?.removeEventListener('abort', close); close(); } // the graphics process takes seconds to end, and nothing here needs it to
  }
  const context = (note, shot) => [shot.problem || 'Measured in this version: ' + Object.entries(shot.values).filter(([, v]) => v !== undefined).map(([k, v]) => `${labels[k].toLowerCase()} ${v}`).join(', ') + '.',
    note.game?.restores ? '' : 'The game has no way back to a moment. If it is a small change, offer one: window.__SHOW_AND_TELL__ = { ...window.__SHOW_AND_TELL__, game: { state: () => ({…}), restore: (state) => {…} } }.',
    note.reopenedFrom && 'Previous attempt: ' + String(note.reopenedFrom.resolution || '').slice(0, 1200), note.reopenedFrom && note.proof && 'Previous check: ' + note.proof.summary].filter(Boolean).join('\n');
  return { medium: 'game', context, capture, plan, readGoal, goalProblem, goalsText, judge, ready() { if (!loadPlaywright(project.root)) throw new Error(NO_PLAYWRIGHT); },
    found: (s) => s.found, same: (a, b) => JSON.stringify([a?.values, a?.objects, a?.tuning]) === JSON.stringify([b?.values, b?.objects, b?.tuning]), pictures: (s) => (s.buf ? { buf: s.buf, viewport: s.viewport } : undefined) };
}

// ---- judging -----------------------------------------------------------------
const near = (a, b, slack = 0) => a === b || (typeof a === 'number' && typeof b === 'number' && Math.abs(a - b) <= Math.max(1e-3, Math.abs(a) * 0.01, slack));
const apart = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
const report = (c, pass, detail) => ({ label: name(c.metric), goal: { smaller: 'Expected less', larger: 'Expected more', same: 'Expected no change', changed: 'Expected a change' }[c.op], status: pass == null ? 'manual' : pass ? 'passed' : 'failed', detail });

function test(c, a, b, { slack = 0, soft = false } = {}) {
  if (a == null || b == null) return report(c, null, 'Can’t be measured here');
  const reads = near(a, b) ? String(b) : a + ' → ' + b, verdict = (pass, detail) => report(c, !pass && soft ? null : pass, detail);
  if (c.metric === 'color') {
    if (c.op === 'same' || c.op === 'changed') return verdict((a !== b) === (c.op === 'changed'), reads);
    const met = (v) => (colorNames.includes(c.value) ? isColor(v, c.value) : v.toLowerCase() === c.value.toLowerCase());
    return met(a) ? report(c, null, 'Already so before the edit') : verdict(met(b), reads + ' · goal ' + c.value);
  }
  if (typeof a !== 'number' || typeof b !== 'number') return report(c, c.op === 'same' ? a === b : c.op === 'changed' ? a !== b : null, reads);
  const changed = !near(a, b, slack), moved = changed ? Math.sign(b - a) : 0, want = Number(c.value), met = (v) => ({ equals: near(v, want, slack), min: v >= want - 1e-6, max: v <= want + 1e-6 }[c.op]);
  if (!changed && !near(a, b)) return report(c, null, reads + ', but it changes that much by itself');
  if (c.value) return !moved && met(a) ? report(c, null, 'Already so before the edit') : verdict(met(b), reads + ' · goal ' + { equals: '', min: '≥ ', max: '≤ ' }[c.op] + want);
  return verdict({ smaller: moved < 0, larger: moved > 0, same: !moved, changed: !!moved }[c.op], reads);
}

const gap = ([a, b], [c, d]) => Math.max(0, c - b, a - d);
/** Where a thing was seen, as a stretch along each axis: something that walks has no one place. */
const reach = (o) => o.range || o.at.map((v) => [v, v]);
const between = (o, p) => { const [r, q] = [reach(o), reach(p)]; return Math.hypot(...r.map((x, k) => gap(x, q[k]))); };
// The gap already excludes the sampled ranges. Allow measurement noise or
// another partial stride. A gap as wide as the entire stride is a new place.
const samePlace = (o, p, distance = between(o, p)) =>
  distance <= Math.max(1e-4, 0.05 * Math.max(o.size || 0, p.size || 0)) ||
  distance < Math.max(o.wander || 0, p.wander || 0);
/** One of its measures, more than it changes by itself. */
const resized = (o, p, k) => gap(o.dims[k], p.dims[k]) > Math.max(0.02 * Math.max(o.dims[k][1], p.dims[k][1]), 1e-6) + (o.dims[k][1] - o.dims[k][0]) + (p.dims[k][1] - p.dims[k][0]);
const restyled = (o, p) => Object.keys(o.look).filter((k) => k !== 'pose' && o.look[k] !== null && p.look[k] !== null && p.look[k] !== undefined && o.look[k] !== p.look[k]);
const turned = (o, p) => !!o.turn && !!p.turn && [0, 3].some((i) => o.turn[i] * p.turn[i] + o.turn[i + 1] * p.turn[i + 1] + o.turn[i + 2] * p.turn[i + 2] < 0.998);
/** Did it stop moving, turning or gesturing, or start to? A sample is short, so only a clear difference. */
const settled = (o, p) => { if (o.comes || p.comes || !o.lively || !p.lively) return false; const still = (x) => !x.lively.length && x.wander < 0.02 * (x.size || 1); return (o.lively.length > 0 && still(p)) || (p.lively.length > 0 && still(o)); };
const alike = (o, p) => o.shape === p.shape && o.dims.every((_, k) => !resized(o, p, k)) && !restyled(o, p).length;

/** Did the thing pointed at go, and only that one? By where it was: a list closes up behind what is taken out. */
function removed(c, before, after) {
  const it = before.target, say = (pass, detail) => report(c, pass, detail);
  if (before.shown == null || !before.measured || !after.measured) return say(null, 'Not found in the scene');
  if (before.shown !== true) return say(null, 'Not showing before the edit');
  if (it.comes || after.target?.comes) return say(null, 'It comes and goes by itself');
  // The survey only lists visible meshes. A direct lookup can still find
  // the selected object when every frame happened to catch it hidden.
  if (after.shown === false) return say(null, 'Hidden in the scene. Play it to check whether it returns.');
  const was = before.objects.filter((o) => alike(o, it) && !o.me).length + 1, now = after.objects.filter((o) => alike(o, it)), here = now.some((o) => samePlace(o, it)), roams = it.wander > 0.25 * (it.size || 0);
  if (now.length >= was) return here || roams ? say(false, 'Still in the scene') : say(null, 'Not there now, but there are as many like it as before');
  if (was - now.length > 1) return say(null, `${was - now.length} like it went, not one`);
  if (was > 1 && here) return say(false, 'One like it went, but not this one');
  if (was > 1 && (roams || !before.sure)) return say(null, 'One like it went. Whether it was this one can’t be told');
  // Shrunk to a dot or made see-through is not gone: something like that stands there now and didn't before.
  const room = Math.max(1e-4, 0.1 * it.size) + 2 * it.wander, altered = after.objects.some((o) => o.shape === it.shape && apart(o.at, it.at) <= room && !before.objects.some((x) => !x.me && alike(x, o) && samePlace(x, o)));
  return altered ? say(null, 'It is still there, but it looks different') : say(true, 'Gone');
}

/** What differs between two scenes besides the thing pointed at. A new name alone is no difference: agents are asked to give things names. */
export function compare(before, after) {
  const left = new Set(after), moved = [], rest = [], stopped = [];
  const take = (o, fits, met) => { let best = null, off = Infinity; for (const p of left) if (fits(p)) { const d = apart(o.at, p.at); if (d < off) { best = p; off = d; } } if (best) { left.delete(best); met?.(best); } return best; };
  // Things standing where they were first, so that one removed doesn't make its neighbours look moved.
  const second = before.filter((o) => !take(o, (p) => alike(o, p) && !turned(o, p) && samePlace(o, p), (p) => { if (settled(o, p)) stopped.push(o); }));
  for (const o of second) (take(o, (p) => alike(o, p)) ? moved : rest).push(o);
  const changed = [], gone = [];
  for (const o of rest) ((o.name && take(o, (p) => p.name === o.name)) || take(o, (p) => p.shape === o.shape) ? changed : gone).push(o);
  // Sparks and things that blink are only missed when none of their kind is left.
  const passing = (o, scene) => o.comes && scene.some((p) => p.shape === o.shape);
  return { changed: changed.filter((o) => !o.comes), moved: moved.filter((o) => !o.comes), gone: gone.filter((o) => !passing(o, after)), added: [...left].filter((o) => !passing(o, before)), stopped };
}

/** What else is different about the thing pointed at. */
function besides(asks, before, after) {
  const a = before.target, b = after.target, out = [], grew = Math.abs(b.size - a.size), pair = (k) => `${a.dims[k][1]} → ${b.dims[k][1]}`;
  const axes = ['x', 'y', 'z'], off = axes.map((_, k) => gap(reach(a)[k], reach(b)[k])), growth = asks('size', 'width', 'height') ? grew : 0;
  if (!asks(...axes) ? !samePlace(a, b, between(a, b) - growth) : axes.some((m, k) => !asks(m) && !samePlace(a, b, off[k] - growth))) out.push('it also moved' + (asks(...axes) ? ' another way' : ''));
  const sized = [0, 1, 2].filter((k) => resized(a, b, k));
  if (!asks('size', 'width', 'height') && sized.length) out.push(`its size changed too (${pair(sized[0])})`);
  if (asks('size')) { const way = Math.sign(b.size - a.size); if (sized.some((k) => Math.sign(b.dims[k][1] - a.dims[k][1]) === -way)) out.push('it didn’t change evenly: ' + [0, 1, 2].map(pair).join(', ')); }
  else if (asks('width', 'height')) { const slack = (before.spread?.size || 0) + (after.spread?.size || 0), other = [0, 1, 2].filter((k) => !(k === 0 && asks('width')) && !(k === 1 && asks('height')) && !near(a.box[k], b.box[k], a.box[k] * 0.03 + slack * 1.5)); if (other.length) out.push(`its ${['width', 'height', 'depth'][other[0]]} changed too (${a.box[other[0]]} → ${b.box[other[0]]})`); }
  // Asked for another colour or more light: its paint and its glow are how that is done.
  if (settled(a, b)) out.push('it moves differently');
  const paint = asks('color') ? ['colour'] : asks(...picture) ? ['colour', 'texture', 'glow', 'glowing'] : [], words = { glowing: 'glow strength', finish: 'surface' };
  const look = restyled(a, b).filter((k) => k !== 'pose' && !paint.includes(k)).map((k) => words[k] || k);
  if (look.length) out.push(`its ${look.join(' and ')} changed too`);
  if (turned(a, b)) out.push('it was turned');
  return out;
}

/** Did the picture change where it shouldn't have? In words, or nothing. */
function elsewhere(p, note, before, after) {
  const f = before.frame, g = after.frame; if (!before.back || !after.back) return '';
  if (!f || !g) return 'its picture could not be compared';
  // Restless in both: water, sparks. In one only: what moved there stopped, or is gone.
  const was = new Set(before.restless), is = new Set(after.restless), skip = new Set([...was].filter((c) => is.has(c))), odd = [...was, ...is].filter((c) => !skip.has(c));
  if (!before.measured && odd.length >= Math.max(4, 0.5 * Math.max(was.size, is.size))) return 'something moves differently in the picture';
  if (before.measured) for (const c of odd) skip.add(c); // the scene itself says what moves
  if (before.screen && after.screen) { let covered = 0; for (let c = 0; c < CELLS; c++) if (light(before.screen, after.screen, c) > 24 && light(f, g, c) < 8) covered++; if (covered > CELLS * 0.1) return 'something lies over the game, or no longer does'; }
  const look = p.checks.some((c) => picture.includes(c.metric)) || (!before.target && p.checks.some((c) => c.metric === 'color'));
  // In a 2D game the picture is all there is to compare.
  if (!before.measured && Math.max(was.size, is.size) > CELLS * 0.15) return 'too much of the picture moves by itself to compare the rest';
  if (look) {
    const area = cellsOf(areaOf(note)), all = area || Array.from({ length: CELLS }, (_, i) => i);
    if (unexplained(f, g, { area, was: middle(f, all), is: middle(g, all), colour: p.checks.some((c) => c.metric === 'color'), skip }) >= 4) return 'something else in the picture changed';
    return vanished(f, g, skip) >= 4 ? 'something can no longer be told from what is behind it' : '';
  }
  // Around the thing pointed at: where it was, where it is now, and the shade next to it.
  const mine = new Set([before.target?.screen, after.target?.screen].filter(Boolean).flatMap(([x0, y0, x1, y1]) => cellsOf({ x0: x0 - 4, y0: y0 - 5, x1: x1 + 4, y1: y1 + 7 })));
  let n = 0; for (let c = 0; c < CELLS; c++) if (!mine.has(c) && !skip.has(c) && light(f, g, c) > 18) n++;
  return n >= (before.measured ? 24 : 3) ? 'the picture around it changed' : '';
}

export function judge(p, note, before, after, prior) {
  const saved = before.values ? { values: before.values, state: before.state, tuning: before.tuning } : undefined, reference = prior?.intent?.reference?.game || saved;
  const result = (status, summary, checks = []) => ({ status, summary, widths: [], medium: 'game', intent: { plan: p, checks, reference: { game: reference }, human: p.human || !checks.length } });
  if (before.problem || after.problem) return result('unavailable', before.problem || after.problem);
  const asked = p.checks.map((c) => c.metric), asks = (...list) => list.some((m) => asked.includes(m)), extra = [], broken = [];
  const both = before.back && after.back;

  /** The game's own number at the moment. Unchanged there, but changed in a fresh start: `restore` put the old one back over the edit. */
  const own = (key, from) => {
    const then = both ? [from?.state?.[key], after.state?.[key]] : [undefined, undefined], fresh = [from?.tuning?.[key], after.tuning?.[key]], known = (v) => v.every((x) => x !== undefined);
    return known(fresh) && !near(...fresh) && (!known(then) || near(...then)) ? fresh : then;
  };
  const measure = (c, from) => {
    if (c.metric === 'visible') return removed(c, before, after);
    if (isState(c.metric)) {
      const key = c.metric.slice(6), [a, b] = own(key, from);
      return before.restive?.[key] || after.restive?.[key] ? report(c, null, `${a} → ${b}, but it changes by itself`) : test(c, a, b);
    }
    const hidden = !after.found || !before.found, mine = !picture.includes(c.metric) && !(c.metric === 'color' && !before.target);
    if (mine && hidden) return report(c, null, 'It could not be found');
    if (mine && !(before.sure && after.sure)) return report(c, null, 'Several things look like it, so which one this is can’t be told');
    return test(c, from?.values?.[c.metric], after.values[c.metric], { slack: picture.includes(c.metric) ? 1.5 : ((before.spread?.[c.metric] || 0) + (after.spread?.[c.metric] || 0)) * 1.2, soft: c.metric === 'contrast' || (c.metric === 'color' && (before.painted || after.painted || !before.target)) });
  };
  const checks = p.checks.map((c) => {
    const r = measure(c, reference);
    // Asked again: the first try's gain is not this one's.
    if (r.status === 'passed' && reference !== saved && c.op !== 'same' && c.metric !== 'visible' && measure({ ...c, op: ['larger', 'smaller'].includes(c.op) ? c.op : 'changed', value: '' }, saved).status !== 'passed') return { ...r, status: 'manual', detail: r.detail + ', no better than the last try' };
    return r;
  });

  const fresh = after.errors.filter((e) => !before.errors.includes(e));
  if (fresh.length) broken.push(['Error', fresh[0].slice(0, 120)]);
  if (after.blank && !before.blank) broken.push(['Picture', 'The game draws nothing now']);
  if (before.fps >= 20 && after.fps < before.fps / 3) extra.push(`it runs slower (${before.fps} → ${after.fps} frames a second)`);
  if (!asks('visible') && before.target) {
    const a = before.target, b = after.target;
    if (before.shown && (!after.found || !after.shown)) broken.push(['The object', after.found ? 'It doesn’t show any more' : 'It is not in the scene any more']);
    else if (both && a.inView && b && !b.inView) broken.push(['The object', 'It is out of the picture now']);
    else if (b && after.sure) extra.push(...besides(asks, before, after));
  }
  const compared = before.measured && after.measured;
  if (compared) {
    // For a removal nothing in the new scene is "it", and one thing fewer is what was asked.
    const others = (s) => s.objects.filter((o) => !o.me), { changed, moved, gone, added, stopped } = compare(others(before), asks('visible') ? after.objects : others(after));
    const list = (objects, what) => { if (objects.length) { const names = [...new Set(objects.map((o) => o.name).filter(Boolean))].slice(0, 3); extra.push(`${objects.length} other object${objects.length > 1 ? 's' : ''} ${what}${names.length ? ` (${names.join(', ')})` : ''}`); } };
    list(changed, 'changed size or look'); list(moved, 'moved or turned'); list(stopped, 'moves differently'); list(gone, 'gone or hidden'); list(added, 'added');
    if (before.limited || after.limited) extra.push('there is too much in the scene to compare all of it');
    if (before.world !== null && after.world !== null && before.world !== after.world && !asks(...picture)) extra.push('the light or the background changed');
  }
  const around = elsewhere(p, note, before, after); if (around) extra.push(around);
  const words = (from, to) => from.filter((x) => !to.includes(x)).slice(0, 2).map((x) => `“${x}”`).join(', '), left = words(before.over || [], after.over || []), came = words(after.over || [], before.over || []);
  if (left) extra.push('gone from the page: ' + left); if (came) extra.push('new on the page: ' + came);
  if (!compared && !both) extra.push('nothing else in the game could be compared');
  // What a fresh start has, and what the moment had: a number that differs was changed by the edit.
  const differ = new Map(), against = (a, b) => { for (const k of Object.keys(a || {})) if (!asked.includes('state.' + k) && k in (b || {}) && !before.restive?.[k] && !after.restive?.[k] && !near(a[k], b[k])) differ.set(k, `${k} ${a[k]} → ${b[k]}`); };
  against(before.tuning, after.tuning); if (both) against(before.state, after.state);
  if (differ.size) extra.push(`its values differ: ${[...differ.values()].slice(0, 4).join(', ')}`);

  const earlier = prior?.intent?.checks?.find((c) => c.label === REST);
  if (!extra.length && earlier) extra.push('last attempt: ' + earlier.detail.replace(/^Last attempt: /, '').replace(/^./, (x) => x.toLowerCase()));
  for (const [label, detail] of broken) checks.push({ label, status: 'failed', detail });
  if (extra.length) checks.push({ label: REST, status: 'manual', detail: extra[0][0].toUpperCase() + extra[0].slice(1) + extra.slice(1).map((x) => ', ' + x).join('') });
  const miss = checks.find((c) => c.status === 'failed');
  if (miss) return result('failed', `${miss.label} · ${miss.goal || miss.detail}.`, checks);
  if (p.human || !p.checks.length || checks.some((c) => c.status === 'manual')) return result('unavailable', extra.length ? `${checks.at(-1).detail}. Check that you want that.` : both ? 'Play it and judge the rest.' : 'The game can’t be put back to that moment, so play it and judge. ' + OPENING, checks);
  return result('unavailable', both ? CLEAN : 'Measured as asked. The game can’t be put back to your moment, so play it to confirm. ' + OPENING, checks);
}
