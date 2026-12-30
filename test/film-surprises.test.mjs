// Edits that do what the note asks and quietly cost something else in the same
// shot. In a film without cuts, a sound or a picture, that shot is the whole
// file. Found by an independent review: every one of these used to pass.
import { test, after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, rmSync, statSync, utimesSync, existsSync } from 'node:fs';
import { extname, join } from 'node:path';
import { STORE, cleanup, uniqueName, seedNote } from './_seed.mjs';
import { openProject } from '../server/agent.js';
import { createChecker } from '../server/check.js';
import { setMediaRoot } from '../server/media-root.js';
import { analyse, keptVersion, look, playable, probe, versionOf } from '../server/media.js';
import { findMoment } from '../server/moment.js';
import { filmPictures, picturesOf } from '../server/pictures.js';
import { plan } from '../server/film-check.js';
import { createBuild } from '../server/build.js';

const skip = !!spawnSync('ffmpeg', ['-version']).error && 'needs ffmpeg';
after(() => cleanup());
const dir = join(STORE, 'surprises'); mkdirSync(dir, { recursive: true });
const ff = (out, ...args) => { const file = join(dir, out), r = spawnSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args, file], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return file; };
const X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p'];
/** One long take: a ground, a block that crosses it, a title at the bottom right. */
const take = (out, { s = 6, ground = '0x203040', title = 'white', box = '0xd0a040', hold = 0, still } = {}) => ff(out, '-f', 'lavfi', '-i', `color=c=${ground}:s=640x360:r=24:d=${s}`, '-f', 'lavfi', '-i', `color=c=${box}:s=100x80:r=24:d=${s}`,
  '-filter_complex', `[0][1]overlay=x='${still ? 200 : '40+60*t'}':y=140${title ? `,drawbox=x=420:y=290:w=180:h=36:color=${title}:t=fill` : ''}${hold ? `,tpad=stop_mode=clone:stop_duration=${hold}` : ''}`, ...X264);
const SHOTS = [['0x20304a', '0xd0c8b0'], ['0xb8c4a0', '0x203020'], ['0x5a2a30', '0xe0b060'], ['0xd8d0c4', '0x303848']];
/** Shots in any order and length: [ground, box, seconds, extra filter]. */
function cut(out, list, { tones } = {}) {
  const inputs = list.flatMap(([g, b, s = 3], i) => ['-f', 'lavfi', '-i', `color=c=${g}:s=640x360:r=24:d=${s}`, '-f', 'lavfi', '-i', `color=c=${b}:s=120x110:r=24:d=${s}`, ...(tones ? ['-f', 'lavfi', '-i', `sine=f=${220 + i * 60}:d=${s}`] : [])]), n = tones ? 3 : 2;
  const graph = list.map(([, , s = 3, extra], i) => `[${i * n}][${i * n + 1}]overlay=x='(W-w)*(t/${s})':y=H/3${extra ? ',' + extra : ''},setsar=1,format=yuv420p[v${i}]` + (tones ? `;[${i * n + 2}]volume=${tones[i] ?? 1}[a${i}]` : '')).join(';') + ';' + list.map((_, i) => `[v${i}]${tones ? `[a${i}]` : ''}`).join('') + `concat=n=${list.length}:v=1:a=${tones ? 1 : 0}[v]${tones ? '[a]' : ''}`;
  return ff(out, ...inputs, '-filter_complex', graph, '-map', '[v]', ...(tones ? ['-map', '[a]', '-c:a', 'aac'] : []), ...X264);
}
const wav = (out, volume) => ff(out, '-f', 'lavfi', '-i', 'sine=f=300:d=40', '-af', `volume='${volume}':eval=frame`);

let n = 0;
async function round(say, base, next, { at = 2, goals = [], point = { x: 10, y: 10 }, range, then } = {}) {
  const name = uniqueName('surprise'), root = join(dir, 'r' + ++n), ext = extname(base), file = join(root, 'work' + ext), kind = ext === '.wav' ? 'audio' : ['.png', '.gif'].includes(ext) ? 'image' : 'video';
  mkdirSync(root); copyFileSync(base, file); setMediaRoot(name, root); await analyse(file);
  const note = await seedNote(name, { comment: say, extra: { media: { file: 'work' + ext, kind, width: 640, height: 360, version: versionOf(file) }, ...(kind === 'image' ? {} : { playhead: { time: at, duration: 6, ...(range ? { range } : {}) } }), ...(kind === 'audio' ? {} : { point: { ...point, of: 'video' } }) } });
  const project = openProject(name), checker = createChecker(project);
  await checker.before(note.id, { goals }); copyFileSync(next, file); utimesSync(file, new Date(), new Date(Date.now() + 5000 + n));
  const result = await checker.after(note.id);
  return then ? then({ result, checker, note, project, file, name }) : result;
}
const said = (r) => r.summary + ' ' + JSON.stringify(r.checks);

test('something else lost in the same shot is never passed over', { skip, timeout: 170000 }, async (t) => {
  const one = take('one.mp4'), png = ff('one.png', '-i', one, '-frames:v', '1'), film = cut('film.mp4', SHOTS, { tones: [1, 1, 1, 1] });
  const quiet = wav('a.wav', '1'), short = cut('short.mp4', [SHOTS[0], SHOTS[1], [...SHOTS[2], .5], SHOTS[3]]);
  const swap = (i, shot) => SHOTS.map((s, k) => (k === i ? shot : s));
  const held = cut('held.mp4', swap(1, [...SHOTS[1], 4]), { tones: [1, 1, 1, 1] }), grain = ff('grain.mp4', '-i', one, '-vf', 'noise=alls=60:allf=t', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-crf', '16');
  // The added second (6–7 s) with another sound; two blank frames right after the next cut (7 s).
  const tail = (out, sound) => ff(out, '-i', held, '-f', 'lavfi', '-t', '1', '-i', sound, '-filter_complex', '[0:a]atrim=0:6,asetpts=PTS-STARTPTS[p];[1:a]aformat=sample_rates=44100:channel_layouts=mono,atrim=0:1,asetpts=PTS-STARTPTS[q];[0:a]atrim=7,asetpts=PTS-STARTPTS[r];[p][q][r]concat=n=3:v=0:a=1[a]', '-map', '0:v', '-map', '[a]', '-c:v', 'copy', '-c:a', 'aac');
  const flash = (out, colour) => ff(out, '-i', held, '-vf', `drawbox=color=${colour}:t=fill:enable='between(n,168,169)'`, ...X264, '-c:a', 'copy');
  const cases = [
    ['a brighter take without its title', 'This is too dark', one, take('b1.mp4', { ground: '0x506880', title: '' })],
    ['a brighter picture without its title', 'This is too dark', png, ff('b2.png', '-i', take('b2.mp4', { ground: '0x506880', title: '' }), '-frames:v', '1')],
    ['a brighter take whose title turned yellow', 'This is too dark', one, take('b3.mp4', { ground: '0x506880', title: '0xa0a000' })],
    ['a quieter moment, and half a minute muted', 'Too loud here', quiet, wav('b4.wav', 'if(between(t,3,7),0.3,if(between(t,15,30),0,1))'), { at: 5 }],
    ['the whole sound turned down', 'Too loud here', quiet, wav('b5.wav', '0.3'), { at: 5 }],
    ['the end cut off', 'Trim this', one, ff('b6.mp4', '-i', one, '-t', '3', ...X264), { goals: ['shotLength smaller'] }],
    ['two seconds added at the very end', 'Hold this longer', one, take('b7.mp4', { hold: 2 })],
    ['held longer, with another picture in it', 'Hold this longer', film, cut('b8.mp4', swap(1, ['0x8040a0', '0xf0f0f0', 4]), { tones: [1, 1, 1, 1] }), { at: 4 }],
    ['held longer, and its block gone', 'Hold this longer', film, cut('b9.mp4', swap(1, ['0xb8c4a0', '0xb8c4a0', 4]), { tones: [1, 1, 1, 1] }), { at: 4 }],
    ['brighter, and its block gone', 'This is too dark', film, cut('b10.mp4', swap(2, ['0x9a5a60', '0x9a5a60', 3]), { tones: [1, 1, 1, 1] }), { at: 7 }],
    ['held longer, and another shot in another colour as light as before', 'Hold this longer', film, cut('b11.mp4', [SHOTS[0], [...SHOTS[1], 4], ['0x10446a', SHOTS[2][1]], SHOTS[3]], { tones: [1, 1, 1, 1] }), { at: 4 }],
    ['silent, not quieter', 'Too loud here', film, cut('b12.mp4', SHOTS, { tones: [1, 0, 1, 1] }), { at: 4.5 }],
    ['quieter, and the picture changed', 'Too loud here', film, cut('b13.mp4', swap(1, ['0xb8c4a0', '0xa02020']), { tones: [1, .3, 1, 1] }), { at: 4.5 }],
    ['held longer, and muted', 'Hold this longer', film, cut('c1.mp4', swap(1, [...SHOTS[1], 4]), { tones: [1, 0, 1, 1] }), { at: 4 }],
    ['brighter, and muted', 'This is too dark', film, cut('c2.mp4', swap(2, ['0x9a5a60', SHOTS[2][1]]), { tones: [1, 1, 0, 1] }), { at: 7 }],
    ['the whole thing quieter, and one shot silent', 'The whole thing is too loud', film, cut('c3.mp4', SHOTS, { tones: [.5, .5, .5, 0] }), { at: 4, goals: ['loudness smaller'] }],
    ['held longer, and half a second elsewhere replaced', 'Hold this longer', short, cut('c4.mp4', [SHOTS[0], [...SHOTS[1], 4], ['0x8040a0', '0xf0f0f0', .5], SHOTS[3]]), { at: 4 }],
    ['half a second held, with another picture in it', 'Hold this longer', short, cut('c5.mp4', [SHOTS[0], SHOTS[1], ['0x8040a0', '0xf0f0f0', 1], SHOTS[3]]), { at: 6.2 }],
    ['a ground lifted to the colour of its title', 'This is too dark', take('g0.mp4', { title: '0x808080' }), take('c6.mp4', { ground: '0x808080', title: '0x808080' })],
    ['a ground lifted, and a darker title deleted', 'This is too dark', take('g00.mp4', { title: '0x101820' }), take('c7.mp4', { ground: '0x506880', title: '' })],
    ['the dark thing pointed at deleted', 'This is too dark', take('g01.mp4', { still: true, ground: '0xc0c8d0', box: '0x202830' }), take('c8.mp4', { still: true, ground: '0xc0c8d0', box: '0xc0c8d0' }), { point: { x: 39, y: 50 } }],
    ['the thing meant to be green deleted from a green ground', 'This should be green', take('g02.mp4', { still: true, ground: '0x30a040' }), take('c9.mp4', { still: true, ground: '0x30a040', box: '0x30a040' }), { goals: ['color equals green'], point: { x: 39, y: 50 } }],
    ['sound where there was none', 'Hold this longer', cut('mute.mp4', SHOTS), cut('c10.mp4', swap(1, [...SHOTS[1], 4]), { tones: [1, 1, 1, 1] }), { at: 4 }],
    ['held longer, and the added second silent', 'Hold this longer', film, tail('d1.mp4', 'anullsrc=r=44100:cl=mono'), { at: 4 }],
    ['held longer, and the added second blaring', 'Hold this longer', film, tail('d2.mp4', 'sine=f=280:r=44100,volume=7'), { at: 4 }],
    ['held longer, and white frames at the next cut', 'Hold this longer', film, flash('d3.mp4', 'white'), { at: 4 }],
    ['held longer, and black frames at the next cut', 'Hold this longer', film, flash('d4.mp4', 'black'), { at: 4 }],
    ['louder until it distorts', 'Too quiet here', film, cut('d5.mp4', SHOTS, { tones: [1, 40, 1, 1] }), { at: 4.5 }],
    ['a ground lifted to nearly the colour of its title', 'This is too dark', take('g03.mp4', { title: '0x90a0b0', ground: '0x203040' }), take('d6.mp4', { title: '0x90a0b0', ground: '0x8898a8' })],
    ['less contrast asked, a grainy film only encoded again', 'Too much contrast', grain, ff('d7.mp4', '-i', grain, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-crf', '32'), { goals: ['contrast smaller'] }],
    ['green, and so is the title', 'This should be green', take('t.mp4', { still: true, title: '0xd0a040' }), take('b14.mp4', { still: true, title: '0x30a040', box: '0x30a040' }), { goals: ['color equals green'], point: { x: 39, y: 50 } }],
  ];
  for (const [why, say, a, b, how] of cases) await t.test(why, async () => { const r = await round(say, a, b, how); assert.ok(why.includes('only encoded again') ? r.status !== 'passed' : r.status === 'unavailable', said(r)); });
});

test('and the honest edits still pass', { skip, timeout: 120000 }, async (t) => {
  const one = take('g.mp4'), film = cut('gf.mp4', SHOTS, { tones: [1, 1, 1, 1] }), png = ff('g.png', '-i', one, '-frames:v', '1');
  const swap = (i, shot) => SHOTS.map((s, k) => (k === i ? shot : s)), even = { tones: [1, 1, 1, 1] };
  const cases = [
    ['one ground lifted', 'This is too dark', one, take('g1.mp4', { ground: '0x506880' })],
    ['a whole picture lifted', 'This is too dark', png, ff('g2.png', '-i', png, '-vf', 'eq=brightness=0.12')],
    ['a whole take lifted', 'This is too dark', one, ff('g3.mp4', '-i', one, '-vf', 'eq=brightness=0.1', ...X264)],
    ['held longer', 'Hold this longer', film, cut('g4.mp4', swap(1, [...SHOTS[1], 4.5]), even), { at: 4 }],
    ['held longer, with a hair of a gap at the join', 'Hold this longer', film, ff('g9.mp4', '-i', cut('g90.mp4', swap(1, [...SHOTS[1], 4.5]), even), '-vf', "setpts='PTS+if(gte(N,180),0.03/TB,0)'", '-fps_mode', 'vfr', ...X264, '-c:a', 'copy'), { at: 4 }],
    ['trimmed', 'Trim this shot', film, cut('g5.mp4', swap(1, [...SHOTS[1], 2]), even), { at: 4 }],
    ['one shot quieter', 'Too loud here', film, cut('g6.mp4', SHOTS, { tones: [1, .3, 1, 1] }), { at: 4.5 }],
    ['a few seconds of a long sound quieter', 'Too loud here', wav('g.wav', '1'), wav('g7.wav', 'if(between(t,3,7),0.3,1)'), { at: 5 }],
    ['one moving block recoloured', 'This should be green', film, cut('g8.mp4', swap(2, [SHOTS[2][0], '0x30a040']), even), { at: 7.5, goals: ['color equals green'], point: { x: 50, y: 48 } }],
  ];
  for (const [why, say, a, b, how] of cases) await t.test(why, async () => { const r = await round(say, a, b, how); assert.equal(r.status, 'passed', said(r)); });
});

test('asking again needs another change, not the last one', { skip, timeout: 60000 }, async () => {
  const { handle } = await import('../server/store.js');
  const film = cut('again.mp4', SHOTS), longer = (s) => SHOTS.map((x, i) => (i === 1 ? [...x, s] : x)), held = cut('again-1.mp4', longer(3.5));
  const again = (version) => round('Hold this longer', film, held, { at: 4, then: async ({ checker, note, name, file, project }) => {
    assert.equal((await checker.finish(note.id, 'Held')).view.status, 'resolved');
    const r = await handle(new Request(`http://127.0.0.1:55930/__ag/annotations/${note.id}/verdict`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173' }, body: JSON.stringify({ verdict: 'not-yet', proofId: project.get(note.id).proof.id }) }), name, `annotations/${note.id}/verdict`);
    assert.equal(r.status, 200, await r.text()); assert.ok(project.get(note.id).reopenedFrom && project.get(note.id).proof);
    await checker.before(note.id, {}); copyFileSync(version, file); return checker.after(note.id);
  } });
  const same = await again(ff('again-2.mp4', '-i', held, ...X264, '-crf', '28')); assert.equal(same.status, 'unavailable', said(same)); assert.match(said(same), /no better than the last try/);
  const less = await again(cut('again-4.mp4', longer(3.2))); assert.notEqual(less.status, 'passed', 'longer than at first, shorter than the last try: ' + said(less));
  const more = await again(cut('again-3.mp4', longer(4.5))); assert.equal(more.status, 'passed', said(more));
});

test('a note is never moved to another picture without saying so', { skip, timeout: 120000 }, async () => {
  const [A, B, C, D] = SHOTS, E = ['0x803090', '0xffffff'], read = (out, list) => analyse(cut(out, list)), abcd = await read('m0.mp4', [A, B, C, D]);
  const near = (got, want, why) => assert.ok(got !== null && Math.abs(got - want) < 0.2, `${why}: ${got}, not ${want}`);
  near(findMoment(abcd, await read('m1.mp4', [A, D, C, B]), 4), 10, 'shots swapped');
  assert.equal(findMoment(abcd, await read('m2.mp4', [E, A, B, C]), 10), null, 'its shot is gone');
  near(findMoment(abcd, await read('m3.mp4', [A, [...B, 5], C, D]), 7), 9, 'an earlier shot held');
  near(findMoment(abcd, await analyse(ff('m4.mp4', '-i', join(dir, 'm0.mp4'), '-vf', 'eq=brightness=0.2', ...X264)), 7), 7, 'the whole film lifted');
  near(findMoment(abcd, await read('m5.mp4', [A, B, ['0x20a040', C[1]], D]), 7), 7, 'its own shot recoloured');
  // Slides that cross-fade: no cuts to go by.
  const slides = (out, list) => { const inputs = list.flatMap(([g]) => ['-f', 'lavfi', '-i', `color=c=${g}:s=640x360:r=24:d=4`]); let last = '[0]'; const graph = list.slice(1).map((_, i) => { const line = `${last}[${i + 1}]xfade=duration=1:offset=${(i + 1) * 3}[x${i}]`; last = `[x${i}]`; return line; }).join(';'); return analyse(ff(out, ...inputs, '-filter_complex', graph, '-map', last, ...X264)); };
  const [P, Q, S, U, V] = [['0x205080'], ['0xd0d0c0'], ['0x803030'], ['0x40a060'], ['0xe0a020']], deck = await slides('s0.mp4', [P, Q, S, U]);
  assert.equal(findMoment(deck, await slides('s1.mp4', [P, S, U, V]), 5), null, 'its slide was taken out, another is there now');
  near(findMoment(deck, await slides('s2.mp4', [P, Q, S, V]), 5), 5, 'only the last slide changed');
  // Lines of text appearing on a white page: a screen recording.
  const lines = Array.from({ length: 9 }, (_, i) => `drawbox=x=40:y=${20 + i * 34}:w=${200 + i * 30}:h=14:color=0x404040:t=fill:enable='gte(t,${1 + i * 2})'`).join(',');
  const page = ff('page.mp4', '-f', 'lavfi', '-i', 'color=c=white:s=640x360:r=24:d=20', '-vf', lines, ...X264), cutPage = ff('page-cut.mp4', '-i', page, '-vf', 'trim=start=4,setpts=PTS-STARTPTS', ...X264);
  const moved = findMoment(await analyse(page), await analyse(cutPage), 9);
  assert.ok(moved === null || Math.abs(moved - 5) < 1, `four seconds off the front: ${moved}`);
  assert.equal(findMoment({ version: 'a', kind: 'audio', duration: 9, thumbs: Buffer.alloc(0) }, { version: 'b', kind: 'audio', duration: 7, thumbs: Buffer.alloc(0) }, 5), null);
});

test('a version that was forgotten, a cut that softened and a part that is gone say so', { skip, timeout: 90000 }, async () => {
  const film = cut('f.mp4', SHOTS), name = uniqueName('lost'), root = join(dir, 'lost'), file = join(root, 'f.mp4'); mkdirSync(root); copyFileSync(film, file); setMediaRoot(name, root);
  await analyse(file); const version = versionOf(file), checker = createChecker(openProject(name));
  const leave = (time, range) => seedNote(name, { comment: 'Hold this longer', extra: { media: { file: 'f.mp4', kind: 'video', width: 640, height: 360, version }, playhead: { time, ...(range ? { range } : {}) } } });
  const lost = await leave(7), part = await leave(4, { start: 2, end: 8 });
  copyFileSync(cut('f2.mp4', SHOTS.slice(1)), file);
  await assert.rejects(checker.before(part.id), /part it marked can’t be found/);
  assert.ok(keptVersion(version)); rmSync(join(STORE, 'media-cache', version + '.json'));
  await assert.rejects(checker.before(lost.id), /can’t be found again/);
  // The last cut disappears at the same length: this used to throw.
  const r = await round('This is too dark', film, cut('f3.mp4', [SHOTS[0], SHOTS[1], [...SHOTS[2], 6]]), { at: 10 }); assert.notEqual(r.status, 'passed', said(r));
});

test('the agent’s picture is the one the reviewer saw, whatever has landed since', { skip, timeout: 60000 }, async () => {
  const name = uniqueName('pic'), root = join(dir, 'pic'), file = join(root, 'p.mp4'); mkdirSync(root); copyFileSync(cut('p.mp4', [['black', 'black'], ['white', 'white']]), file);
  await analyse(file); const note = { id: 'n1', media: { file: 'p.mp4', kind: 'video', width: 640, height: 360, version: versionOf(file) }, playhead: { time: 4, fps: 24 }, point: { x: 50, y: 50, of: 'video' } };
  copyFileSync(cut('p2.mp4', [['black', 'black', 6], ['white', 'white']]), file);
  await filmPictures(name, note, root); assert.ok((await look(picturesOf(name, 'n1').moment)).brightness > 80);
  copyFileSync(cut('p3.mp4', [['black', 'black', 6], ['black', '0x101010']]), file);
  await filmPictures(name, { ...note, id: 'n2' }, root); assert.equal(picturesOf(name, 'n2').moment, undefined, 'none rather than the wrong one');
});

test('odd files: frames at any distance, no length in the header, animations, SVG, one copy at a time', { skip, timeout: 90000 }, async () => {
  const gaps = ff('gaps.mp4', '-f', 'lavfi', '-i', 'color=c=black:s=320x180:r=24:d=1', '-f', 'lavfi', '-i', 'color=c=white:s=320x180:r=24:d=2', '-filter_complex', "[1]setpts=PTS+5/TB[w];[0][w]concat=n=2:v=1,setpts='if(lt(N,24),N/24,6+(N-24)/24)/TB'", '-fps_mode', 'vfr', ...X264);
  const g = await probe(gaps); assert.ok(g.uneven); assert.ok((await look(gaps, 3, g)).brightness < 20, 'the frame on screen, not the next one stored'); assert.ok((await look(gaps, 6.5, g)).brightness > 80);
  const trimmed = await round('Trim this shot', ff('u.mp4', '-i', gaps, '-i', gaps, '-filter_complex', '[0][1]concat=n=2:v=1', '-fps_mode', 'vfr', ...X264), ff('u1.mp4', '-i', gaps, '-fps_mode', 'vfr', ...X264), { at: 0.5 }); assert.doesNotMatch(said(trimmed), /Frame rate/);
  const live = join(dir, 'live.webm'), r = spawnSync('sh', ['-c', `ffmpeg -loglevel error -f lavfi -i testsrc2=s=320x180:r=15:d=3 -c:v libvpx -f webm -live 1 - > "${live}"`]); assert.equal(r.status, 0);
  const w = await probe(live); assert.ok(Math.abs(w.duration - 3) < 0.2, String(w.duration)); assert.equal(w.plays, false);
  assert.ok(Math.abs((await probe(await playable(live))).duration - 3) < 0.2);
  const gif = ff('a.gif', '-f', 'lavfi', '-i', 'testsrc2=s=160x90:r=5:d=1'); assert.equal((await probe(gif)).animated, true);
  const r2 = await round('This is too dark', gif, ff('b.gif', '-i', gif, '-vf', 'eq=brightness=0.2')); assert.equal(r2.status, 'unavailable', said(r2));
  const copies = await Promise.all([1, 2, 3, 4].map(() => playable(gaps))); assert.equal(new Set(copies).size, 1); assert.ok((await probe(copies[0])).duration > 7);
});

test('plain words about light and size are not about sound', async () => {
  const none = async () => ({ checks: [], human: true });
  for (const say of ['Turn the brightness down', 'Turn the lights down', 'Turn the contrast up', 'Make the text louder', 'Turn this down']) assert.deepEqual((await plan({ comment: say }, none)).checks, [], say);
  for (const say of ['Turn the music down', 'Make the voice quieter', 'Turn the volume up']) assert.equal((await plan({ comment: say }, none)).checks[0].metric, 'level', say);
});

test('closing before the render keeps the record; a build ends early only when the server does', { skip, timeout: 60000 }, async () => {
  const film = cut('c.mp4', SHOTS), held = cut('c1.mp4', SHOTS.map((s, i) => (i === 1 ? [...s, 4] : s))), name = uniqueName('early'), root = join(dir, 'early'), file = join(root, 'c.mp4'); mkdirSync(root); copyFileSync(film, file); setMediaRoot(name, root);
  const note = await seedNote(name, { comment: 'Hold this longer', extra: { media: { file: 'c.mp4', kind: 'video', width: 640, height: 360 }, playhead: { time: 4 } } }), checker = createChecker(openProject(name));
  await checker.before(note.id); await assert.rejects(checker.finish(note.id, 'Held'), /same as before the edit/);
  copyFileSync(held, file); assert.equal((await checker.finish(note.id, 'Held')).view.status, 'resolved');

  const logs = [], stop = new AbortController(), mark = join(root, 'ended'), build = createBuild({ command: `trap 'touch "${mark}"; exit 1' TERM; sleep 20 & wait`, src: root, log: (s) => logs.push(s) });
  const job = build({ stop: stop.signal }); await new Promise((r) => setTimeout(r, 400)); stop.abort();
  assert.equal((await job).stopped, true); assert.ok(existsSync(mark), 'asked to stop before being killed'); assert.match(logs.join(''), /may be incomplete/);
  assert.equal((await createBuild({ command: 'exit 0', src: root })({})).ok, true); assert.ok(statSync(root));
});

test('no film to start from: the agent never runs, and a changed note does not cut its render off', { skip, timeout: 60000 }, async (t) => {
  const { createLiveAgent } = await import('../server/live-agent.js'), { roundSnapshot } = await import('../server/round.js');
  const until = async (fn) => { for (let i = 0; i < 400; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error('never: ' + fn); };
  const name = uniqueName('livefilm'), root = join(dir, 'livefilm'), file = join(root, 'f.mp4'); mkdirSync(root); setMediaRoot(name, root);
  let edits = 0, built = 0; const release = Promise.withResolvers(), film = cut('lf.mp4', SHOTS), held = cut('lf1.mp4', SHOTS.map((s, i) => (i === 1 ? [...s, 4] : s)));
  const agent = createLiveAgent({ name, origin: 'http://localhost:5173', src: root, planner: async () => null, run: async () => { edits++; return { action: 'resolve', message: 'Held.', verification: 'Rendered.' }; },
    build: async ({ stop }) => { await release.promise; assert.equal(stop.aborted, false); copyFileSync(held, file); built++; return { ok: true }; } });
  t.after(agent.close);
  const project = openProject(name), leave = () => seedNote(name, { comment: 'Hold this longer', extra: { media: { file: 'f.mp4', kind: 'video', width: 640, height: 360 }, playhead: { time: 4 } } });
  const send = (note) => agent.submit({ ts: Date.now(), link: '/__ag', ...roundSnapshot([note]) }), job = (id) => agent.status().notes.find((x) => x.id === id);
  const none = await leave(); send(none); await until(() => job(none.id)?.status === 'failed');
  assert.equal(edits, 0); assert.match(job(none.id).detail, /isn't there now.*Nothing was changed/); assert.equal(project.get(none.id).status, 'pending');

  copyFileSync(film, file); const note = await leave(); send(note); await until(() => edits === 1 && /Building/.test(job(note.id)?.detail));
  await project.act('dismiss', note.id, 'Never mind'); agent.changed?.(); release.resolve(); await until(() => built === 1);
  assert.ok((await probe(file)).duration > 12, 'the film is whole'); assert.equal(project.get(note.id).status, 'dismissed');
});
