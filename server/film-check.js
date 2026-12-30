// Did a new render do what the note asks, and is the rest of the film as it was?
//
// Two versions of one file are compared by what ffmpeg reads from them
// (media.js): the frame at the note, how long its shot runs, how loud and how
// bright it is there, and a small picture and a sound level several times a
// second for everything else. When a shot gets longer, what follows is
// compared at its new time, so a retimed shot doesn't read as a changed film.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { analyse, look, needFfmpeg, shotsOf, still, THUMB, keptVersion } from './media.js';
import { alignment, findMoment } from './moment.js';
import { CELLS, changes, frame, framesIn, surprises } from './film-compare.js';
import { mediaRoot } from './media-root.js';
import { areaOf, cleanMedia } from './spot.js';
import { isColor, colorNames } from './intent.js';

const REST = 'Rest of the film';

const labels = { length: 'Length', shotLength: 'Shot length', shotStart: 'Shot start', loudness: 'Loudness overall', level: 'Sound here', brightness: 'Brightness',
  contrast: 'Contrast', saturation: 'Colour strength', color: 'Colour', motion: 'Movement' };
const units = { length: ' s', shotLength: ' s', shotStart: ' s', loudness: ' LUFS', level: ' dB', brightness: '%', contrast: '%', saturation: '%', motion: '' };
// A change smaller than this is the encoder, not the edit.
const least = { length: 0.03, shotLength: 0.03, shotStart: 0.03, loudness: 0.3, level: 0.8, brightness: 0.8, contrast: 0.8, saturation: 0.8, motion: 0.1 };
const operators = ['smaller', 'larger', 'same', 'changed', 'equals', 'min', 'max'];
const picture = ['brightness', 'contrast', 'saturation', 'color'], sounds = ['loudness', 'level'], timing = ['length', 'shotLength', 'shotStart'];
const choice = (values) => ({ type: 'string', enum: values });
export const schema = { type: 'object', additionalProperties: false, required: ['checks', 'human'], properties: { human: { type: 'boolean' },
  checks: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['metric', 'op', 'value'], properties: { metric: choice(Object.keys(labels)), op: choice(operators), value: { type: 'string' } } } } } };
const removal = /\b(remov\w*|delet\w*|mut(?:e|ed)|silen\w*|cut the (?:sound|music|audio)|no (?:sound|music|audio)|without)\b/i;
const rule = (metric, op, value = '') => ({ metric, op, scope: 'recorded', value });
const said = (note) => [note.note || note.comment, ...(note.replies || []).filter((r) => r.from === 'reviewer' && r.message !== 'Reopened: not right yet.').map((r) => r.message)].filter(Boolean).join(' ');

function valid(check, text) {
  if (!check || !Object.hasOwn(labels, check.metric) || !operators.includes(check.op) || typeof check.value !== 'string' || check.value.length > 20) return false;
  const { metric, op, value } = check;
  if (!['equals', 'min', 'max'].includes(op)) return !value;
  if (metric === 'color') return op === 'equals' && (colorNames.includes(value) || /^#[\da-f]{6}$/i.test(value)) && text.toLowerCase().includes(value.toLowerCase());
  if (metric === 'level' && value === 'none') return op === 'equals' && removal.test(text);
  return /^-?\d{1,4}(\.\d{1,3})?$/.test(value) && !!text.match(/-?\d+(?:\.\d+)?/g)?.some((n) => Math.abs(Number(n)) === Math.abs(Number(value)));
}
export function readGoal(text) {
  const m = /^\s*([a-z]+)\s+([a-z]+)(?:\s+(.+?))?\s*$/is.exec(String(text));
  if (!m) return { text: String(text) };
  const metric = Object.keys(labels).find((k) => k.toLowerCase() === m[1].toLowerCase());
  return { ...rule(metric || m[1], m[2].toLowerCase(), (m[3] || '').replace(/\s*(s|sec|seconds|dB|LUFS|%)$/i, '').toLowerCase()), text: String(text) };
}
export function goalProblem(goal, note) {
  if (!labels[goal.metric]) return `"${goal.text}" isn't a goal for a film. Write <measurement> <${operators.join('|')}> [value]. Measurements: ${Object.keys(labels).join(', ')}.`;
  if (!operators.includes(goal.op)) return `"${goal.text}": use one of ${operators.join(', ')}.`;
  if (valid(goal, said(note))) return;
  const takes = ['equals', 'min', 'max'].includes(goal.op);
  return `"${goal.text}": ${goal.value && !takes ? `${goal.op} takes no value.` : takes && !goal.value ? `${goal.op} needs a value from the note.` : `the note doesn't ask for "${goal.value}". A value has to come from the reviewer's words; otherwise use larger or smaller.`}`;
}

function fast(text) {
  const t = text.toLowerCase().trim().replace(/[.!]+$/, '').replace(/^please /, '');
  const plain = [
    [/^(?:hold (?:this|it|the shot|this shot|on this)(?: for)?(?: a (?:bit|little|beat))? longer|(?:this )?(?:shot|cut)? ?(?:is |goes by )?too (?:short|quick(?:ly)?))$/, 'shotLength', 'larger'],
    [/^(?:(?:this )?(?:shot )?(?:is |runs |goes on )?too long|trim (?:this|it|the shot|this shot)|cut (?:this|it|away) (?:shorter|sooner|earlier))$/, 'shotLength', 'smaller'],
    [/^(?:(?:this |the |it.?s )?(?:music |sound |audio |voice )?(?:is )?too loud(?: here)?|(?:make (?:this|it|the (?:music|sound|audio|voice|volume)) )?quieter(?: here)?|turn the (?:music|sound|audio|voice|volume) down)$/, 'level', 'smaller'],
    [/^(?:(?:this |the |it.?s )?(?:music |sound |audio |voice )?(?:is )?too quiet(?: here)?|(?:make (?:this|it|the (?:music|sound|audio|voice|volume)) )?louder(?: here)?|turn the (?:music|sound|audio|voice|volume) up)$/, 'level', 'larger'],
    [/^(?:(?:this |it.?s )?(?:is )?too dark(?: here)?|(?:make (?:this|it) )?brighter)$/, 'brightness', 'larger'],
    [/^(?:(?:this |it.?s )?(?:is )?too bright(?: here)?|(?:make (?:this|it) )?darker)$/, 'brightness', 'smaller'],
  ].find(([re]) => re.test(t));
  return plain && rule(plain[1], plain[2]);
}
export async function plan(note, planner, signal) {
  const retry = note.replies?.at(-1);
  if (note.proof?.intent?.plan?.checks?.length && retry?.reopen && retry.message === 'Reopened: not right yet.' && !(note.revisedAt > note.reopenedAt)) return note.proof.intent.plan;
  const text = said(note), direct = fast(text);
  if (direct) return { checks: [direct], human: false };
  let out; try { out = await planner({ request: text.slice(0, 4000), target: cleanMedia(note.media)?.kind || 'film', medium: 'film', schema, signal }); } catch {}
  if (!out || !Array.isArray(out.checks) || out.checks.length > 5 || typeof out.human !== 'boolean' || !out.checks.every((c) => valid(c, text))) return { checks: [], human: true };
  const checks = out.checks.map((c) => rule(c.metric, c.op, c.value));
  return { checks, human: out.human || !checks.length || checks.every((c) => c.op === 'same') };
}
export const goalsText = (p) => p.checks.map((c) => labels[c.metric] + ' ' + c.op + (c.value ? ' ' + c.value : '')).join(', ') + (p.human ? ' (human review needed)' : '');

// ---- the two versions -------------------------------------------------------
const stamp = (t) => Math.floor(t / 60) + ':' + (t % 60).toFixed(1).padStart(4, '0');
const round = (n, p = 100) => Math.round(n * p) / p;
const mean = (list) => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : 0);
const at = (list, t) => list.reduce((found, s, i) => (t >= s.start - 0.001 ? i : found), 0);

export { alignment };

export function filmBackend(project) {
  async function capture({ note, before, signal }) {
    const media = cleanMedia(note.media), root = mediaRoot(project.name), path = media && root && join(root, media.file);
    if (!path || !existsSync(path)) return { problem: `${media?.file || 'The file'} isn't there now. Render it to the same name and folder it was reviewed in.` };
    let info; try { info = await analyse(path, { signal }); } catch (e) { return { problem: `${media.file} can't be read (${e.message}). Is it still rendering?` }; }
    // After an edit: the same moment as before it. Before one: the note's, which an earlier edit may have moved.
    // What went wrong with the "before" goes wrong again: there is no moment to return to.
    if (before?.problem) return { problem: before.problem, info };
    const old = !before && media.version && media.version !== info.version, was = old ? keptVersion(media.version) : null, place = (t) => (was ? findMoment(was, info, t) : old ? null : t);
    const time = before ? before.time : place(note.playhead?.time || 0), marked = note.playhead?.range;
    if (time === null) return { problem: `The film has been cut differently since this note, so its moment (${stamp(note.playhead.time)} then) can’t be found again. Its picture shows what was meant.`, info };
    const ends = marked && !before ? [place(marked.start), place(marked.end - 0.05)] : null;
    if (ends && (ends.includes(null) || ends[1] <= ends[0])) return { problem: 'The film has been cut differently since this note, so the part it marked can’t be found again. Its pictures show what was meant.', info };
    const range = before ? before.range : ends && { start: ends[0], end: ends[1] + 0.05 };
    const line = before && alignment(before.info, info);
    const here = before ? Math.min(line ? line.map(time) : time, Math.max(0, (info.duration || 0) - 0.05)) : time;
    const shot = shotsOf(info)[line && !line.moved ? at(line.from, time) : at(shotsOf(info), here)];
    const part = range ? { start: line ? line.map(range.start) : range.start, end: line ? line.map(range.end) : range.end } : shot;
    const fps = info.kind === 'video' ? info.fps : undefined, hasPicture = info.kind !== 'audio' && info.width > 0; // an SVG is shown, never measured
    const buf = hasPicture ? await still(path, here, { fps, uneven: info.uneven }) : undefined;
    const seen = hasPicture ? await look(path, here, { fps, uneven: info.uneven, area: areaOf(note) }) : {};
    // Sound is judged over the part they marked, else a second either side of the note.
    const [s, e] = range ? [part.start, part.end] : [here - 1, here + 1];
    const near = info.audio?.levels.slice(Math.max(0, Math.floor(s * info.audio.perSecond)), Math.max(1, Math.ceil(e * info.audio.perSecond))) || [];
    return { info, buf, time: here, ...(range ? { range: { start: part.start, end: part.end } } : {}), part, found: true, values: { ...seen, length: info.duration, shotLength: round(shot.end - shot.start, 1000), shotStart: round(shot.start, 1000),
      ...(info.audio ? { loudness: info.audio.loudness, level: round(10 * Math.log10(mean(near.map((db) => 10 ** (db / 10))) || 1e-9), 10) } : {}), ...(info.kind === 'video' ? { motion: motionIn(info, part) } : {}) } };
  }
  /** What the agent is told besides the note: how this version measures. */
  const context = (note, shot) => shot.problem || (Math.abs(shot.time - (note.playhead?.time || 0)) > 0.05 ? `The film was rendered again since this note: its moment is now at ${round(shot.time)} s.\n` : '') + 'Measured in this version: ' + Object.entries(shot.values).filter(([, v]) => v !== undefined).map(([k, v]) => `${labels[k].toLowerCase()} ${v}${units[k] || ''}`).join(', ')
    + `. The shot is ${shotsOf(shot.info).length > 1 ? `${stamp(shot.part.start)}–${stamp(shot.part.end)}` : 'one long take'}.`
    + (note.reopenedFrom ? '\nPrevious attempt: ' + String(note.reopenedFrom.resolution || '').slice(0, 1200) + (note.proof ? '\nPrevious check: ' + note.proof.summary : '') : '');
  return {
    medium: 'film', context, ready: needFfmpeg, capture, plan, readGoal, goalProblem, goalsText, judge,
    found: (shot) => shot.found, same: (a, b) => a?.info?.version === b?.info?.version,
    // Before an edit: is there anything to edit against? After one: has it been rendered?
    unready: (before, after) => (after ? (after.problem && !after.info ? after.problem : before.info && after.info && before.info.version === after.info.version ? 'The file is the same as before the edit. Render it again, to the same name.' : '') : before.problem && !before.info ? before.problem : ''),
    pictures: (shot) => (shot.buf ? { buf: shot.buf, time: shot.time, viewport: shot.info.width ? { width: shot.info.width, height: shot.info.height } : undefined } : undefined),
  };
}

function motionIn(info, { start, end }) {
  const n = THUMB.perSecond, moves = [];
  for (let i = Math.ceil(start * n) + 1; i < Math.floor(end * n) && i < framesIn(info); i++) {
    const a = frame(info, i - 1), b = frame(info, i); let sum = 0;
    for (let c = 0; c < CELLS; c++) sum += Math.abs(a[c] - b[c]);
    moves.push(sum / CELLS);
  }
  return moves.length ? round(mean(moves), 10) : undefined;
}
/** Times as `0:12.0–0:14.5, 0:31.0`. */
function spans(times, step) {
  const out = [];
  for (const t of times) { const last = out.at(-1); if (last && t - last[1] <= step * 2.1) last[1] = t; else out.push([t, t]); }
  return out.slice(0, 3).map(([a, b]) => (b - a < step ? stamp(a) : stamp(a) + '–' + stamp(b))).join(', ') + (out.length > 3 ? ` and ${out.length - 3} more places` : '');
}

const tinted = (x, y) => [1, 3, 5].some((i) => Math.abs(parseInt(x.slice(i, i + 2), 16) - parseInt(y.slice(i, i + 2), 16)) > 6);
function test(c, a, b) {
  const label = labels[c.metric], unit = units[c.metric], x = a[c.metric], y = b[c.metric];
  const goal = { smaller: 'Expected less', larger: 'Expected more', same: 'Expected no change', changed: 'Expected a change' }[c.op];
  const report = (pass, detail) => ({ label, goal, status: pass == null ? 'manual' : pass ? 'passed' : 'failed', detail });
  if (x == null || y == null) return report(null, 'Can’t be measured here');
  if (c.metric === 'color') {
    // One step in a channel is the encoder.
    if (c.op === 'same' || c.op === 'changed') return report(tinted(x, y) === (c.op === 'changed'), x === y ? x : x + ' → ' + y);
    const pass = colorNames.includes(c.value) ? isColor(y, c.value) : y.toLowerCase() === c.value.toLowerCase() || null;
    return report(isColor(x, c.value) && pass ? null : pass, x + ' → ' + y + ' · goal ' + c.value);
  }
  const moved = Math.abs(y - x) >= least[c.metric] ? Math.sign(y - x) : 0, reads = (moved ? x + ' → ' + y : String(y)) + unit;
  if (c.value === 'none') return report(y <= -50, y <= -50 ? 'Silent' : reads);
  const want = Number(c.value), near = least[c.metric] * 1.5;
  const met = (v) => ({ equals: Math.abs(v - want) <= near, min: v >= want - near, max: v <= want + near }[c.op]);
  if (c.value) return report(!moved && met(x) ? null : met(y), !moved && met(x) ? 'Already so before the edit' : reads + ' · goal ' + { equals: '', min: '≥ ', max: '≤ ' }[c.op] + want + unit);
  return report({ smaller: moved < 0, larger: moved > 0, same: !moved, changed: !!moved }[c.op], reads);
}

export function judge(p, note, before, after, prior) {
  const report = (status, summary, checks = []) => ({ status, summary, widths: [], medium: 'film', at: after.time ?? before.time,
    intent: { plan: p, checks, reference: { film: reference }, human: p.human || !checks.length } });
  // A retry is still measured from where the first try began.
  const reference = prior?.intent?.reference?.film || before.values;
  if (before.problem || after.problem) return { ...report('unavailable', before.problem || after.problem) };
  const a = before.info, b = after.info, metrics = p.checks.map((c) => c.metric), wants = (list) => metrics.some((m) => list.includes(m));
  const checks = p.checks.map((c) => {
    const r = test(c, reference, after.values);
    // Asked again, and this render measures the same as the last one: the first try's gain is not this one's.
    if (r.status === 'passed' && reference !== before.values && c.op !== 'same' && test({ ...c, op: ['larger', 'smaller'].includes(c.op) ? c.op : 'changed', value: '' }, before.values, after.values).status !== 'passed') return { ...r, status: 'manual', detail: r.detail + ', no better than the last try' };
    if (r.status === 'passed' && c.metric === 'level' && c.value !== 'none' && reference.level > -50 && after.values.level <= -50) return { ...r, status: 'manual', detail: r.detail + ': gone, not just quieter' };
    if (r.status === 'passed' && wants(sounds) && c.metric !== 'motion' && reference.level < -6 && after.values.level > -6) return { ...r, status: 'manual', detail: r.detail + ': so loud that it probably distorts' };
    return r;
  });
  if (a.version === b.version) return report('unavailable', 'The file is the same as before the edit. Render it again.', checks.filter((c) => c.status !== 'passed'));

  const line = alignment(a, b), part = before.part, moved = changes(a, b, part, line), extra = [], broken = [];
  if (a.width !== b.width || a.height !== b.height) broken.push(['Size', `${a.width}×${a.height} → ${b.width}×${b.height}`]);
  if (a.kind === 'video' && !a.uneven && !b.uneven && Math.abs(a.fps - b.fps) / a.fps > 0.01) broken.push(['Frame rate', `${a.fps} → ${b.fps}`]);
  if (a.sound && !b.sound) broken.push(['Sound', 'The new file has none']);
  if (a.audio && b.audio && a.audio.levels.some((v) => v > -50) && !b.audio.levels.some((v) => v > -50)) broken.push(['Sound', 'The new file is silent']);
  const black = (info) => { const out = []; for (let i = 0; i < framesIn(info); i++) if (mean([...frame(info, i).subarray(0, CELLS)]) < 3) out.push(i / THUMB.perSecond); return out; };
  if (a.kind === 'video') { const old = black(a).length, now = black(b); if (now.length >= old + 2) broken.push(['Black picture', spans(now, 1 / THUMB.perSecond)]); }

  const longer = b.duration - a.duration, own = shotsOf(b).length === shotsOf(a).length ? after.values.shotLength - before.values.shotLength : 0;
  if (Math.abs(longer) > 0.05 && !(wants(timing) && Math.abs(longer - own) < 0.1) && !metrics.includes('length')) extra.push(`the whole thing is ${round(Math.abs(longer))} s ${longer > 0 ? 'longer' : 'shorter'}`);
  if (!moved) extra.push('the cuts moved, so the rest could not be compared');
  else {
    if (line.moved) extra.push('a cut was added or taken out');
    else for (const [i, s] of line.from.entries()) { const d = (line.to[i].end - line.to[i].start) - (s.end - s.start); if (Math.abs(d) > 0.1 && i !== at(line.from, before.time)) { extra.push(`${s.id} (${stamp(s.start)}) runs ${round(Math.abs(d))} s ${d > 0 ? 'longer' : 'shorter'}`); if (extra.length > 3) break; } }
    if (moved.outside.length) extra.push('the picture changed at ' + spans(moved.outside, 1 / THUMB.perSecond));
    if (moved.heard.outside.length) extra.push('the sound changed at ' + spans(moved.heard.outside, 0.1));
    if (moved.quiet && !metrics.includes('loudness')) extra.push(`everything is ${Math.abs(moved.quiet)} dB ${moved.quiet > 0 ? 'louder' : 'quieter'}`);
  }
  if (!a.sound && b.sound && a.kind === 'video') extra.push('it has sound now');
  if (moved) { const known = (a.flashes || []).map((t) => line.map(t)), flashes = (b.flashes || []).filter((t) => !known.some((k) => Math.abs(k - t) < 0.4)); if (flashes.length) extra.push('a flash at ' + spans(flashes, 0.1)); }
  // The note's own shot: what the request doesn't explain.
  if (p.checks.length) {
    const op = (list) => p.checks.find((c) => list.includes(c.metric) && c.op !== 'same')?.op;
    const goal = { timing: op(timing), sound: op(sounds), level: op(['level']), picture: op(picture), colour: !!op(['color']), motion: op(['motion']) };
    for (const { text, times, step } of surprises({ a, b, before, after, area: areaOf(note), moved, line, goal })) extra.push(text + (times ? ' ' + spans(times, step) : ''));
  }
  // A retry starts from the last render, so what that one disturbed looks original now.
  const earlier = prior?.intent?.checks?.find((c) => c.label === REST);
  if (!extra.length && earlier) extra.push('last attempt: ' + earlier.detail.replace(/^Last attempt: /, '').replace(/^./, (x) => x.toLowerCase()));
  for (const [label, detail] of broken) checks.push({ label, status: 'failed', detail, goal: 'Expected no change' });
  if (extra.length) checks.push({ label: REST, status: 'manual', detail: (extra[0][0].toUpperCase() + extra[0].slice(1)) + extra.slice(1).map((x) => ', ' + x).join('') });

  const miss = checks.find((c) => c.status === 'failed');
  if (miss) return report('failed', `${miss.label} · ${miss.goal || miss.detail}.`, checks);
  const heard = moved && (moved.heard.inside.length || moved.quiet), still = moved && !moved.inside.length && !heard;
  // Encoding a grainy film again smooths it, which reads as a little less contrast, colour and movement.
  if (still && !wants(timing) && !wants(sounds)) return report('unavailable', `Nothing clearly changed at ${stamp(before.time)}. Look at the two frames.`, checks);
  if (p.human || !p.checks.length || checks.some((c) => c.status === 'manual')) return report('unavailable', extra.length ? `${checks.at(-1).detail}. Check that you want that.` : p.checks.length ? 'Please judge the rest of this request.' : 'This request needs your judgment.', checks);
  return report('passed', 'The rest of the film is as it was.', checks);
}
