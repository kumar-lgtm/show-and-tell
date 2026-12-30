// A new render against its note: right and wrong versions of a small film made
// here with ffmpeg, compressed like a real one. Skipped where there is no ffmpeg.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { STORE, cleanup, uniqueName, seedNote } from './_seed.mjs';
import { openProject } from '../server/agent.js';
import { createChecker } from '../server/check.js';
import { setMediaRoot } from '../server/media-root.js';
import { analyse, probe, shotsOf, still } from '../server/media.js';
import { alignment, goalProblem, plan, readGoal } from '../server/film-check.js';
import { cleanMedia, cleanPoint } from '../server/spot.js';
import { imageSize } from '../server/shots.js';

const skip = !!spawnSync('ffmpeg', ['-version']).error && 'needs ffmpeg';
after(() => cleanup());
const dir = join(STORE, 'film'); mkdirSync(dir, { recursive: true });

// Four shots: a background, a block that slides across it, and a tone.
const SHOTS = [{ bg: '0x20304a', box: '0xd0c8b0', s: 3, hz: 220, vol: .2 }, { bg: '0xb8c4a0', box: '0x203020', s: 2.5, hz: 330, vol: .2 }, { bg: '0x5a2a30', box: '0xe0b060', s: 3, hz: 262, vol: .2 }, { bg: '0xd8d0c4', box: '0x303848', s: 2.5, hz: 392, vol: .2 }];
function render(name, { change = {}, all = {}, size = '640x360', fps = 24, crf = 23, sound = true } = {}) {
  const out = join(dir, name), list = SHOTS.map((s, i) => ({ ...s, ...all, ...change[i] })), [w, h] = size.split('x');
  const inputs = list.flatMap((s) => ['-f', 'lavfi', '-i', `color=c=${s.bg}:s=${size}:r=${fps}:d=${s.s}`, '-f', 'lavfi', '-i', `color=c=${s.box}:s=${Math.round(w / 5)}x${Math.round(h / 3)}:r=${fps}:d=${s.s}`, '-f', 'lavfi', '-i', `sine=f=${s.hz}:d=${s.s}:r=44100`]);
  const graph = list.map((s, i) => `[${i * 3}][${i * 3 + 1}]overlay=x='(W-w)*${s.still ? .5 : `(t/${s.s})`}':y=H/3${s.filter ? ',' + s.filter : ''},format=yuv420p,setsar=1[v${i}];[${i * 3 + 2}]volume=${s.vol / .125}[a${i}]`).join(';') + ';' + list.map((_, i) => `[v${i}][a${i}]`).join('') + `concat=n=${list.length}:v=1:a=1[v][a]` + (sound ? '' : ';[a]anullsink');
  const r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...inputs, '-filter_complex', graph, '-map', '[v]', ...(sound ? ['-map', '[a]', '-c:a', 'aac'] : []), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', String(crf), out], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  return out;
}
before(() => { if (!skip) render('base.mp4'); });

let n = 0;
async function round(say, { at = 4, goals = [], human, extra = {} } = {}, version) {
  const name = uniqueName('film'), root = join(dir, 'r' + ++n), file = join(root, 'film.mp4');
  mkdirSync(root); copyFileSync(join(dir, 'base.mp4'), file); setMediaRoot(name, root);
  const note = await seedNote(name, { comment: say, extra: { media: { file: 'film.mp4', kind: 'video', width: 640, height: 360 }, playhead: { time: at, fps: 24, duration: 11 }, point: { x: 90, y: 10, of: 'video' }, ...extra } });
  const checker = createChecker(openProject(name));
  const recorded = await checker.before(note.id, { goals, human });
  if (version) copyFileSync(render('v' + n + '.mp4', version), file);
  return { ...(await checker.after(note.id)), recorded, checker, note, name, file };
}
const said = (r) => r.summary + ' ' + JSON.stringify(r.checks);

test('a film is read as shots, sound and frames', { skip }, async () => {
  const info = await analyse(join(dir, 'base.mp4'));
  assert.equal(info.kind, 'video'); assert.equal(info.fps, 24); assert.equal(info.frames, 264); assert.ok(info.plays && info.sound);
  assert.deepEqual(shotsOf(info).map((s) => Math.round(s.start * 100) / 100), [0, 3, 5.5, 8.5]);
  const frame = await still(join(dir, 'base.mp4'), 4, { fps: 24, mark: { x: 50, y: 50 }, width: 320 });
  assert.deepEqual(imageSize(frame), { width: 320, height: 180 });
});

test('edits that do what the note asks pass, and only what was asked changed', { skip, timeout: 120000 }, async (t) => {
  const cases = [
    ['Hold this longer', {}, { change: { 1: { s: 3.5 } } }],
    ['Trim this shot', {}, { change: { 1: { s: 1.8 } } }],
    ['This is too dark', { at: 6 }, { change: { 2: { bg: '0x9a5a60' } } }],
    ['Too loud here', {}, { change: { 1: { vol: .08 } } }],
    ['The background should be blue', { goals: ['color equals blue'] }, { change: { 1: { bg: '0x3060c0' } } }],
    ['It needs to move less', { goals: ['motion smaller'] }, { change: { 1: { still: true } } }],
    ['Mute this part', { goals: ['level equals none'] }, { change: { 1: { vol: 0 } } }],
  ];
  for (const [say, how, version] of cases) await t.test(say, async () => { const r = await round(say, how, { crf: 26, ...version }); assert.equal(r.status, 'passed', said(r)); });
});

test('edits that miss, or reach past the note, never pass', { skip, timeout: 180000 }, async (t) => {
  const cases = [
    ['Hold this longer', 'failed', {}, { change: { 1: { s: 2 } } }, 'shorter instead'],
    ['Hold this longer', 'failed', {}, { change: { 2: { s: 4 } } }, 'the wrong shot'],
    ['Hold this longer', 'unavailable', {}, { change: { 1: { s: 3.5 }, 3: { bg: '0xc04040' } } }, 'and another shot recoloured'],
    ['Hold this longer', 'unavailable', {}, { change: { 1: { s: 3.5 }, 3: { s: 1.5 } } }, 'and another shot trimmed'],
    ['This is too dark', 'failed', { at: 6 }, { change: { 2: { bg: '0x300a10' } } }, 'darker'],
    ['Too loud here', 'failed', {}, { change: { 1: { bg: '0xa0b088' } } }, 'the picture changed instead'],
    ['Too loud here', 'unavailable', {}, { all: { vol: .08 } }, 'everything turned down'],
    ['Too loud here', 'unavailable', {}, { change: { 1: { vol: .08 }, 3: { vol: .02 } } }, 'and another shot too'],
    ['The background should be blue', 'failed', { goals: ['color equals blue'] }, { change: { 1: { bg: '0xc04030' } } }, 'red'],
    ['Hold this longer', 'failed', {}, { change: { 1: { s: 3.5 } }, size: '320x180' }, 'rendered small'],
    ['Hold this longer', 'failed', {}, { change: { 1: { s: 3.5 } }, fps: 12 }, 'rendered at half the frame rate'],
    ['Hold this longer', 'failed', {}, { change: { 1: { s: 3.5 } }, sound: false }, 'lost its sound'],
    ['Hold this longer', 'failed', {}, { change: { 1: { s: 3.5 }, 3: { bg: '0x000000', box: '0x000000' } } }, 'one shot went black'],
    ['Make her smile', 'unavailable', {}, { change: { 1: { box: '0x406040' } } }, 'a matter for the eye'],
    ['Hold this longer', 'failed', {}, { crf: 30 }, 'only encoded again'],
  ];
  for (const [say, want, how, version, why] of cases) await t.test(`${say}: ${why}`, async () => { const r = await round(say, how, version); assert.equal(r.status, want, said(r)); });
});

test('the same file is not a new version, a missing one says so, and the result closes the note', { skip, timeout: 60000 }, async () => {
  const same = await round('Hold this longer');
  assert.match(same.summary, /same as before/);
  const { checker, note, name, file } = same;
  copyFileSync(render('good.mp4', { change: { 1: { s: 3.5 } } }), file);
  const { view } = await checker.finish(note.id, 'Holds a second longer');
  assert.equal(view.status, 'resolved');
  const saved = openProject(name).get(note.id);
  assert.equal(saved.proof.medium, 'film');
  assert.ok(saved.shots.before.file && saved.shots.after.file && saved.shots.after.time > 0);
  assert.doesNotMatch(JSON.stringify(saved.proof), /thumbs|"peaks"/);
  const other = await seedNote(name, { comment: 'Hold this longer', extra: { media: { file: 'gone.mp4', kind: 'video' }, playhead: { time: 1 } } });
  await assert.rejects(checker.before(other.id), /isn't there now/);
});

test('what a page sends is cleaned: files stay under the folder, places stay in the picture', () => {
  for (const file of ['/etc/passwd', '../x.mp4', 'a/../../x.mp4', 'c:\\x.mp4', 'a\\b.mp4', '']) assert.equal(cleanMedia({ file, kind: 'video' }), undefined, file);
  assert.deepEqual(cleanMedia({ file: 'cuts/a b.mp4', kind: 'video', width: 1920, height: 1080, run: 'x' }), { file: 'cuts/a b.mp4', kind: 'video', width: 1920, height: 1080 });
  assert.equal(cleanMedia({ file: 'a.exe', kind: 'program' }), undefined);
  assert.deepEqual(cleanPoint({ x: 50.04, y: 100.4, of: 'canvas' }), { x: 50, y: 100, of: 'canvas' });
  assert.equal(cleanPoint({ x: 500, y: 1, of: 'canvas' }), undefined); assert.equal(cleanPoint({ x: 1, y: 1, of: 'script' }), undefined);
});

test('film goals are measurable, come from the note, and plain requests need no other session', async () => {
  const note = { comment: 'Hold this for 4.5 seconds and make it red. Remove the music here.' };
  for (const good of ['shotLength equals 4.5s', 'color equals red', 'level equals none', 'brightness larger']) assert.equal(goalProblem(readGoal(good), note), undefined, good);
  assert.match(goalProblem(readGoal('shotLength equals 6'), note), /doesn't ask for "6"/);
  assert.match(goalProblem(readGoal('fontSize larger'), note), /Measurements: .*shotLength/);
  const none = async () => { throw new Error('not needed'); };
  for (const [say, metric, op] of [['Hold this longer', 'shotLength', 'larger'], ['too long', 'shotLength', 'smaller'], ['Too loud here', 'level', 'smaller'], ['Make the music louder', 'level', 'larger'], ['This is too dark.', 'brightness', 'larger']])
    assert.deepEqual((await plan({ comment: say }, none)).checks.map((c) => [c.metric, c.op]), [[metric, op]], say);
  assert.deepEqual(await plan({ comment: 'Move her left' }, none), { checks: [], human: true });
  assert.equal(alignment({ cuts: [1], duration: 3 }, { cuts: [1, 2], duration: 4 }), null);
});

test('a note is judged at its own moment after an earlier note moved the film', { skip, timeout: 120000 }, async () => {
  const { findMoment } = await import('../server/moment.js'), { versionOf } = await import('../server/media.js');
  const read = async (name, v) => analyse(v ? render(name, v) : join(dir, name));
  const base = await read('base.mp4'), longer = await read('m-longer.mp4', { change: { 1: { s: 4 } } });
  assert.ok(Math.abs(findMoment(base, longer, 7) - 8.5) < 0.05); assert.equal(findMoment(base, longer, 2), 2);
  assert.ok(Math.abs(findMoment(base, await read('m-out.mp4', { change: { 0: { s: 0.05 } } }), 7) - 4) < 0.2, 'a shot taken out');
  assert.equal(findMoment(base, await read('m-colour.mp4', { change: { 2: { bg: '0x20a040' } } }), 7), 7, 'recoloured, not moved');

  // The round that went wrong: hold shot 2, then a colour in shot 3, both left on the first version.
  const name = uniqueName('film'), root = join(dir, 'two'), file = join(root, 'film.mp4'); mkdirSync(root); copyFileSync(join(dir, 'base.mp4'), file); setMediaRoot(name, root);
  await analyse(file); const version = versionOf(file), checker = createChecker(openProject(name));
  const leave = (comment, time, extra) => seedNote(name, { comment, extra: { media: { file: 'film.mp4', kind: 'video', width: 640, height: 360, version }, playhead: { time, fps: 24, duration: 11 }, point: { x: 50, y: 45, of: 'video' }, ...extra } });
  const second = await leave('This should be green', 7), third = await leave('Too loud here', 9.5);
  copyFileSync(render('two-1.mp4', { change: { 1: { s: 4 } } }), file);
  const rec = await checker.before(second.id, { goals: ['color equals green'] });
  copyFileSync(render('two-2.mp4', { change: { 1: { s: 4 }, 2: { box: '0x30a040' } } }), file);
  const green = await checker.after(second.id); assert.equal(green.status, 'passed', said(green) + JSON.stringify(rec));
  await checker.before(third.id, {});
  copyFileSync(render('two-3.mp4', { change: { 1: { s: 4 }, 2: { box: '0x30a040' }, 3: { vol: .05 } } }), file);
  const quiet = await checker.after(third.id); assert.equal(quiet.status, 'passed', said(quiet));
});
