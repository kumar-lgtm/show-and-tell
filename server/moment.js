// Where a note's moment is after the film has been rendered again.
//
// A note keeps its time and which version it was left on. Hold one shot longer
// and everything after it moves: a note at 7.0 s is then about 8.5 s. Looking
// at 7.0 s would show, measure and mark another picture. So the shot the note
// was in is found again in the new version by its pictures. Its place in the
// order counts only when its neighbours, or every cut, are where they were.
// When that can't settle it, the answer is "not found", never a guess.
import { shotsOf, THUMB } from './media.js';
import { CELLS, FRAME, frame, framesIn } from './film-compare.js';

const SAME = 7, CLEAR = 6, STEP = 1 / THUMB.perSecond;
const index = (list, t) => list.reduce((found, s, i) => (t >= s.start - 0.001 ? i : found), 0);
const within = (s, t) => Math.max(s.start, Math.min(t, Math.max(s.start, s.end - 0.05)));

/** How two versions' shots line up, in order. Null when a cut came or went. */
export function alignment(a, b) {
  const from = shotsOf(a), to = shotsOf(b);
  if (from.length !== to.length) return Math.abs(a.duration - b.duration) < 0.05 ? { map: (t) => t, from, to: from, moved: true } : null;
  return { from, to, map: (t) => { const i = index(from, t), s = from[i], e = to[i]; return within(e, e.start + (t - s.start)); },
    /** Is this moment past the new end of its shot? */
    past: (t) => { const i = index(from, t); return t - from[i].start > to[i].end - to[i].start; } };
}

/** How far apart two moments look: the mean difference. `fine` adds a little for each cell that is clearly another, such as a line of text on a white page. */
function apart(a, at, b, bt, fine) {
  const pick = (info, t) => frame(info, Math.max(0, Math.min(framesIn(info) - 1, Math.round(t * THUMB.perSecond)))), p = pick(a, at), q = pick(b, bt);
  let light = 0, colour = 0, clear = 0;
  for (let i = 0; i < FRAME; i++) { const d = Math.abs(p[i] - q[i]); if (i < CELLS) { light += d; if (d > 12) clear++; } else colour += d; }
  return light / CELLS + colour / (FRAME - CELLS) + (fine ? Math.min(6, clear * 0.25) : 0);
}

/** The time in `now` that is `time` in `was`, or null when it can't be told. */
export function findMoment(was, now, time) {
  if (was.version === now.version) return time;
  const sameLength = Math.abs(was.duration - now.duration) < 0.05;
  if (!framesIn(was) || !framesIn(now)) return sameLength ? time : null; // sound alone
  const from = shotsOf(was), to = shotsOf(now);
  /** The second around the moment, slid along part of the new version. */
  const slide = (s, e) => {
    const around = [-0.5, -0.25, 0, 0.25, 0.5].filter((d) => time + d >= s.start && time + d < s.end), off = (t) => around.reduce((sum, d) => sum + apart(was, time + d, now, within(e, t + d), true), 0) / around.length, all = [];
    for (let t = e.start; t < e.end; t += STEP) all.push({ t, o: off(t) });
    return { off, all, best: all.reduce((m, x) => (x.o < m.o ? x : m), all[0]) };
  };

  if (from.length > 1 || to.length > 1) {
    const i = index(from, time), s = from[i], samples = [0.15, 0.4, 0.65, 0.9];
    const off = (x, y) => { const length = Math.min(x.end - x.start, y.end - y.start); return samples.reduce((sum, k) => sum + apart(was, x.start + k * length, now, y.start + k * length), 0) / samples.length; };
    const [best, next] = to.map((e) => ({ e, off: off(s, e) })).sort((x, y) => x.off - y.off);
    let e = best.off < SAME && (!next || next.off - best.off > CLEAR) ? best.e : null;
    if (!e && from.length === to.length) {
      const inPlace = sameLength && from.every((x, k) => Math.abs(x.start - to[k].start) < 0.1), beside = [i - 1, i + 1].filter((k) => from[k]);
      const others = off(s, to[i]) >= SAME && from.some((x, k) => k !== i && off(x, to[i]) < SAME); // that place holds another shot now
      if (!others && (inPlace || beside.every((k) => off(from[k], to[k]) < SAME))) e = to[i];
    }
    if (!e) return null;
    const guess = within(e, e.start + (time - s.start));
    if (Math.abs((s.end - s.start) - (e.end - e.start)) < 0.05) return guess;
    // The shot itself was retimed: the same picture may come sooner or later in it.
    const seen = slide(s, e);
    if (seen.best.o < SAME / 2) return seen.off(guess) > seen.best.o + 1.5 ? seen.best.t : guess;
    return time - s.start > e.end - e.start ? null : guess; // its part of the shot was trimmed away
  }

  /** Does the new picture at that time belong to another moment of the old film? Then this one is gone, not recoloured. */
  const elsewhere = () => { const around = [-0.25, 0, 0.25]; for (let t = 0; t < was.duration; t += STEP) if (Math.abs(t - time) > 0.5 && around.reduce((sum, d) => sum + apart(was, within({ start: 0, end: was.duration }, t + d), now, within({ start: 0, end: now.duration }, time + d), true), 0) / 3 < SAME / 2) return true; return false; };
  const whole = { start: 0, end: was.duration }, seen = slide(whole, { start: 0, end: now.duration });
  if (sameLength) {
    const here = seen.off(time); if (here < seen.best.o + 3) return here < SAME || !elsewhere() ? time : null;
    return seen.best.o < SAME / 2 ? seen.best.t : elsewhere() ? null : time;
  }
  if (seen.best.o >= SAME) return null;
  // Every moment that looks the same. One stretch is one held picture, and anywhere in it is right; two are two different moments.
  const alike = seen.all.filter((x) => x.o <= seen.best.o + 0.3).map((x) => x.t);
  if (alike.some((t, k) => k && t - alike[k - 1] > STEP * 2.5)) return null;
  return alike.reduce((m, t) => (Math.abs(t - time) < Math.abs(m - time) ? t : m), alike[0]);
}
