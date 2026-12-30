// What differs between two versions of a film, frame by small frame.
//
// `changes` compares them moment by moment, at the same place in each shot.
// `surprises` then looks inside the note's own shot and says what the request
// does not explain: a shot that was held longer must still show the same
// pictures, a sound that was turned down must not change the picture, and a
// place that was brightened must not cost the title in the other corner.
//
// Nothing here fails an edit. What can't be explained goes to the reviewer.
import { shotsOf, THUMB } from './media.js';

// One small frame: light for 64×36 cells, then two colour planes at half that.
export const CELLS = THUMB.width * THUMB.height, TINTS = CELLS / 4, FRAME = CELLS + TINTS * 2;
export const framesIn = (info) => Math.floor((info.thumbs?.length || 0) / FRAME);
export const frame = (info, i) => info.thumbs.subarray(i * FRAME, (i + 1) * FRAME);
const tint = (cell) => (Math.floor(cell / THUMB.width) >> 1) * (THUMB.width / 2) + ((cell % THUMB.width) >> 1);
const index = (list, t) => list.reduce((found, s, i) => (t >= s.start - 0.001 ? i : found), 0);

/**
 * Has the picture clearly changed? `around` are the pictures just before and
 * after `a`: once a shot has been retimed, the two versions are read a fraction
 * of a frame apart, and whatever moves is somewhere between them.
 */
export function differs(a, b, around = []) {
  if (a.length !== FRAME || b.length !== FRAME) return false;
  const near = around.filter((c) => c.length === FRAME);
  let light = 0, strong = 0, colour = 0, tinted = 0;
  for (let i = 0; i < FRAME; i++) {
    let lo = a[i], hi = a[i];
    for (const c of near) { if (c[i] < lo) lo = c[i]; if (c[i] > hi) hi = c[i]; }
    const d = b[i] < lo ? lo - b[i] : b[i] > hi ? b[i] - hi : 0;
    if (i < CELLS) { light += d; if (d > 22) strong++; } else { colour += d; if (d > 16) tinted++; }
    if (strong >= 5 || tinted >= 3 || light > 4 * CELLS || colour > 3 * TINTS * 2) return true;
  }
  return false;
}

/**
 * The frames of a stretch that surely belong to it: a cut can fall a frame
 * either side, and a small frame stands for an eighth of a second. A stretch
 * too short for that has its middle.
 */
function inner(info, { start, end }, { whole, edge = 0.3 } = {}) {
  const n = THUMB.perSecond, out = [], gap = whole ? 0 : edge;
  if (whole || end - start >= edge * 2 + 0.3) for (let i = Math.ceil((start + gap) * n); i <= Math.floor((end - gap) * n) && i < framesIn(info); i++) out.push(i);
  if (!out.length && framesIn(info)) out.push(Math.max(0, Math.min(framesIn(info) - 1, Math.round(((start + end) / 2) * n))));
  return out;
}

/** What changed in the picture and the sound, inside and outside the note's own part. */
export function changes(a, b, part, line) {
  const result = { inside: [], outside: [], quiet: 0, gaps: [], heard: { inside: [], outside: [] } };
  if (!line) return null;
  const own = (t, spill = 0.26) => t >= part.start - spill && t <= part.end + spill; // sound spills over a cut, pictures don't
  for (const i of line.from.flatMap((shot) => inner(a, shot, { whole: line.from.length === 1 }))) {
    const t = i / THUMB.perSecond;
    const j = line.map(t) * THUMB.perSecond, exact = Math.abs(j - Math.round(j)) < 0.02;
    if (differs(frame(a, i), frame(b, Math.round(j)), exact ? [] : [i ? frame(a, i - 1) : [], frame(a, i + 1)])) (own(t, 0.03) ? result.inside : result.outside).push(t);
  }
  if (a.audio && b.audio) {
    const gaps = result.gaps = a.audio.levels.map((db, i) => { if (line.past?.(i / 10)) return 0; const other = b.audio.levels[Math.round(line.map(i / 10) * 10)]; return other === undefined || (db < -55 && other < -55) ? 0 : other - db; });
    const sorted = gaps.filter((g) => g).sort((x, y) => x - y), middle = sorted.length > gaps.length / 2 ? sorted[Math.floor(sorted.length / 2)] : 0;
    result.quiet = Math.abs(middle) > 0.8 ? Math.round(middle * 10) / 10 : 0;
    gaps.forEach((g, i) => { if (g && Math.abs(g - result.quiet) > 3) (own(i / 10) ? result.heard.inside : result.heard.outside).push(i / 10); });
    // One loud reading is a click in the measuring, half a second is a change.
    for (const key of ['inside', 'outside']) if (result.heard[key].length < 5) result.heard[key] = [];
  }
  return result;
}

// ---- inside the note's own shot ----------------------------------------------
/** Times in `x` (within its part) whose picture is nowhere in `y`'s part. */
function strangers(x, xp, y, yp) {
  const n = THUMB.perSecond, ours = inner(x, xp), theirs = inner(y, yp, { edge: 0.13 }), skip = Math.max(1, Math.floor(ours.length / 80)), out = [];
  if (!ours.length || !theirs.length) return out;
  let last = 0; // neighbours in one are neighbours in the other: start looking where the last one was found
  for (let o = 0; o < ours.length; o += skip) {
    const f = frame(x, ours[o]); let found = false;
    for (let k = 0; k < theirs.length && !found; k++) { const at = (last + k) % theirs.length, i = theirs[at]; if (!differs(frame(y, i), f, [frame(y, i + 1), i ? frame(y, i - 1) : []])) { found = true; last = at; } }
    if (!found) out.push(ours[o] / n);
  }
  return out;
}

export const colourAt = (f, cell) => { const t = tint(cell); return [f[cell], f[CELLS + t], f[CELLS + TINTS + t]]; };
const minus = (p, q) => [p[0] - q[0], p[1] - q[1], p[2] - q[2]], size = (v) => Math.hypot(v[0], v[1], v[2]);
export function cellsOf(area) {
  if (!area) return null;
  const { width: w, height: h } = THUMB, x0 = Math.floor((area.x0 / 100) * w), x1 = Math.max(x0 + 1, Math.ceil((area.x1 / 100) * w)), y0 = Math.floor((area.y0 / 100) * h), y1 = Math.max(y0 + 1, Math.ceil((area.y1 / 100) * h)), out = [];
  for (let y = Math.max(0, y0); y < Math.min(h, y1); y++) for (let x = Math.max(0, x0); x < Math.min(w, x1); x++) out.push(y * w + x);
  return out;
}
export const middle = (f, cells) => { const list = cells.map((c) => colourAt(f, c)); return [0, 1, 2].map((k) => list.map((v) => v[k]).sort((p, q) => p - q)[list.length >> 1]); };

/** Edges that were clear and are gone: a title on a ground that took its colour, a thing that was deleted. */
export function vanished(f, g, skip) {
  const w = THUMB.width, lost = [], alive = new Set();
  const apart = (x, a, b) => { const p = colourAt(x, a), q = colourAt(x, b); return Math.max(Math.abs(p[0] - q[0]), Math.abs(p[1] - q[1]), Math.abs(p[2] - q[2])); };
  for (let c = 0; c < CELLS; c++) for (const to of [c % w < w - 2 ? c + 2 : -1, c + 2 * w < CELLS ? c + 2 * w : -1]) { // two apart: next to each other they can share one colour reading
    if (to < 0 || skip?.has(c) || skip?.has(to)) continue;
    const clear = apart(f, c, to); if (clear < 18) continue;
    if (apart(g, c, to) < Math.min(12, clear / 2)) lost.push(c); else { alive.add(c); alive.add(to); }
  }
  // The soft rim of something still plain to see is not a loss.
  return lost.filter((c) => { for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) if (alive.has(c + y * w + x)) return false; return true; }).length;
}

/**
 * Cells of one frame whose change a request about light or colour does not explain.
 * Explained: the thing pointed at taking its new colour (`was` → `is`, and the
 * blend along its edges), or, for light, one even grade over everything. A grade
 * that turns two different colours into one has lost something.
 */
export function unexplained(f, g, { area, was, is, colour, skip }) {
  const changed = [];
  for (let c = 0; c < CELLS; c++) { if (skip?.has(c)) continue; const p = colourAt(f, c), q = colourAt(g, c), d = minus(q, p); if (Math.abs(d[0]) > 12 || Math.max(Math.abs(d[1]), Math.abs(d[2])) > 10) changed.push({ c, p, q, d }); }
  if (changed.length < 4) return 0;
  const turn = minus(is, was), full = size(turn) ** 2, tone = turn[1] ** 2 + turn[2] ** 2, mine = new Set(area || []);
  // Light and colour each somewhere on the way from the old to the new: along an edge they blend by
  // different amounts, because colour is kept at half the size.
  const same = ({ d }) => {
    if (full < 60) return false;
    if (d[0] * Math.sign(turn[0]) < -16 || Math.abs(d[0]) > Math.abs(turn[0]) * 1.15 + 16) return false;
    const s = tone < 30 ? 0 : Math.max(0, Math.min(1.15, (d[1] * turn[1] + d[2] * turn[2]) / tone));
    return Math.hypot(d[1] - s * turn[1], d[2] - s * turn[2]) < 16;
  };
  let left = changed.filter((x) => !mine.has(x.c) && !same(x));
  if (!colour) {
    const n = changed.length, mx = changed.reduce((s, x) => s + x.p[0], 0) / n, my = changed.reduce((s, x) => s + x.q[0], 0) / n;
    const spread = changed.reduce((s, x) => s + (x.p[0] - mx) ** 2, 0), slope = spread / n > 30 ? changed.reduce((s, x) => s + (x.p[0] - mx) * (x.q[0] - my), 0) / spread : 1;
    if (slope > 0.35) left = left.filter((x) => Math.abs(x.q[0] - (my + slope * (x.p[0] - mx))) > 18 || Math.max(Math.abs(x.d[1]), Math.abs(x.d[2])) > 26);
    else return changed.filter((x) => Math.abs(x.p[0] - was[0]) > 25).length; // two lights became one
    return left.length;
  }
  // Something else that had the same colour and took the new one too, away from the thing itself.
  const free = new Set(changed.filter(same).map((x) => x.c)), parts = [];
  for (const start of free) {
    const todo = [start]; let count = 0; free.delete(start);
    while (todo.length) { const c = todo.pop(); count++; const x = c % THUMB.width; for (const to of [c - THUMB.width, c + THUMB.width, x ? c - 1 : -1, x < THUMB.width - 1 ? c + 1 : -1]) if (free.delete(to)) todo.push(to); }
    if (count >= 4) parts.push(count);
  }
  return left.length + (parts.length > 1 ? parts.sort((p, q) => q - p).slice(1).reduce((s, v) => s + v, 0) : 0);
}

/**
 * @param {object} o
 * @param {{timing: boolean, sound: boolean, level: boolean, picture: boolean, colour: boolean, motion: string}} o.goal  what kind of change was asked for
 * @returns {{text: string, times?: number[], step?: number}[]}
 */
export function surprises({ a, b, before, after, area, moved, line, goal }) {
  const out = [], n = THUMB.perSecond, single = shotsOf(a).length === 1, say = (text, times, step = 1 / n) => out.push({ text, times, step });
  if (a.kind !== 'audio' && (!framesIn(a) || !framesIn(b))) say('this kind of picture can’t be compared here');
  if (a.animated || b.animated) say('it is an animation, and only its first frame was compared');
  if (goal.timing && single && a.kind !== 'image') say('it is one long take, so where the time was added or taken out can’t be told');
  if (goal.timing && goal.picture) say('both its length and its look were meant to change');
  else if (goal.timing || goal.motion) {
    if (!single || goal.motion) {
      const added = strangers(b, after.part, a, before.part); if (added.length > 1) say('new pictures in this shot at', added);
      if (goal.timing !== 'smaller' && !goal.motion) { const lost = strangers(a, before.part, b, after.part); if (lost.length > 1) say('pictures gone from this shot, before at', lost); }
    }
    // What was added has to sound like the shot it was added to.
    if (goal.timing && !single && a.audio && b.audio) {
      const cut = (info, from, to) => info.audio.levels.slice(Math.ceil(from * 10) + 1, Math.floor(to * 10) - 1), had = cut(a, before.part.start, before.part.end), added = cut(b, after.part.start + (before.part.end - before.part.start), after.part.end);
      const loudest = Math.max(...had), silent = (list) => list.filter((db) => db < -55).length;
      if (had.length && silent(had) < had.length * 0.2 && silent(added) >= 4) say('the added part is silent');
      else if (had.length && added.filter((db) => db > Math.max(loudest, -50) + 6).length >= 3) say('the added part is much louder');
    }
    if (goal.motion === 'larger') say('whether the new movement is right is for you to see');
  } else if (goal.picture && moved && framesIn(a)) {
    const cells = cellsOf(area) || Array.from({ length: CELLS }, (_, i) => i), at = (info, t) => frame(info, Math.max(0, Math.min(framesIn(info) - 1, Math.round(t * n))));
    const was = middle(at(a, before.time || 0), cells), is = middle(at(b, after.time || 0), cells), times = [];
    const list = a.kind === 'image' ? [0] : inner(a, before.part, { whole: single && !before.range }), swallowed = [];
    for (const i of list) {
      const f = frame(a, i), g = frame(b, Math.round(line.map(i / n) * n)); if (g.length !== FRAME) continue;
      if (unexplained(f, g, { area: cellsOf(area), was, is, colour: goal.colour }) >= 4) times.push(i / n);
      if (vanished(f, g) >= 4) swallowed.push(i / n);
    }
    const enough = Math.min(2, list.length);
    if (swallowed.length >= enough) say('something can no longer be told from what is behind it' + (a.kind === 'image' ? '' : ', at'), a.kind === 'image' ? undefined : swallowed);
    if (times.length >= enough) say(a.kind === 'image' ? 'something else in the picture changed' : 'something else in this shot changed at', a.kind === 'image' ? undefined : times);
  } else if (goal.sound && moved?.inside.length) say('the picture changed in this shot at', moved.inside);

  if (!goal.level && moved?.heard.inside.length) say('the sound changed in this shot at', moved.heard.inside, 0.1);
  // Turned down here means here: one stretch around the note, by about as much as was measured.
  else if (moved?.heard.inside.length) {
    const by = (after.values.level ?? 0) - (before.values.level ?? 0), fits = (g) => g && Math.sign(g) === Math.sign(by) && Math.abs(g) > 1 && Math.abs(g) <= Math.abs(by) + 5;
    const from = before.range ? before.range.start : before.time - 1, to = before.range ? before.range.end : before.time + 1;
    let lo = Math.max(0, Math.round(from * 10)), hi = Math.min(moved.gaps.length - 1, Math.round(to * 10));
    while (lo > 0 && fits(moved.gaps[lo - 1])) lo--;
    while (hi < moved.gaps.length - 1 && fits(moved.gaps[hi + 1])) hi++;
    // In one long sound there is no shot to end it: a few seconds around the note is "here".
    if (single && !before.range) { lo = Math.max(lo, Math.round((from - 3) * 10)); hi = Math.min(hi, Math.round((to + 3) * 10)); }
    const others = moved.heard.inside.filter((t) => t * 10 < lo - 2 || t * 10 > hi + 2);
    if (others.length >= 5) say('the sound also changed at', others, 0.1);
  }
  return out;
}
