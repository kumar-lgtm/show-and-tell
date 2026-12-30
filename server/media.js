// What a finished video, sound or picture is made of, read with ffmpeg: its
// size and frame rate, where the shots change, how loud it is, and small
// pictures of it over time that two versions can be compared by.
// Nothing here writes to the reviewer's file.
import { spawn, spawnSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { STORE, UsageError } from '../bin/lib.mjs';

export const MEDIA_TYPES = {
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.aac': 'audio/aac', '.flac': 'audio/flac', '.ogg': 'audio/ogg',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif', '.svg': 'image/svg+xml',
};
export const isMedia = (file) => extname(file).toLowerCase() in MEDIA_TYPES;
const isImage = (file) => (MEDIA_TYPES[extname(file).toLowerCase()] || '').startsWith('image/');

const tool = (name) => process.env['SHOW_AND_TELL_' + name.toUpperCase()] || name;
export function needFfmpeg() {
  for (const name of ['ffmpeg', 'ffprobe']) {
    if (spawnSync(tool(name), ['-version'], { stdio: 'ignore' }).error) throw new UsageError(`Reviewing video and sound needs ${name}. Install it (macOS: brew install ffmpeg), then run this again.`);
  }
}

/** Run ffmpeg or ffprobe. The file is always one argument, never part of a shell line. */
export function run(name, args, { signal, max = 512 * 1024 * 1024, timeout = 10 * 60_000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(tool(name), name === 'ffmpeg' ? ['-hide_banner', '-nostdin', ...args] : args, { stdio: ['ignore', 'pipe', 'pipe'], signal, timeout });
    const out = []; let size = 0, err = '';
    child.stdout.on('data', (d) => { size += d.length; if (size > max) child.kill('SIGKILL'); else out.push(d); });
    child.stderr.on('data', (d) => { err = (err + d).slice(-200000); });
    child.once('error', reject);
    child.once('close', (code) => (code === 0 ? resolve({ out: Buffer.concat(out), err }) : reject(new Error(`${name} could not read this file: ${err.trim().split('\n').at(-1) || 'stopped'}`))));
  });
}
// `file:` keeps a name such as "-y.mp4" or "concat:x" from meaning anything else.
const input = (file) => 'file:' + file;
const rate = (text) => { const [a, b = 1] = String(text || '').split('/').map(Number); return a > 0 && b > 0 ? a / b : undefined; };
const round = (n, p = 1000) => Math.round(n * p) / p;

const PLAYS = new Set(['h264', 'hevc', 'vp8', 'vp9', 'av1', 'mjpeg', 'png', 'gif', 'webp']);
/** @returns {Promise<{kind: 'video'|'audio'|'image', width?, height?, fps?, frames?, duration?, sound: boolean, codec?, plays: boolean}>} */
export async function probe(file) {
  if (extname(file).toLowerCase() === '.svg') return { kind: 'image', sound: false, plays: true };
  const { out } = await run('ffprobe', ['-v', 'error', '-show_streams', '-show_format', '-of', 'json', input(file)], { max: 4 << 20, timeout: 30000 });
  const info = JSON.parse(out);
  const picture = info.streams?.find((s) => s.codec_type === 'video' && !s.disposition?.attached_pic);
  const sound = info.streams?.find((s) => s.codec_type === 'audio');
  const duration = round(Number(picture?.duration) || Number(info.format?.duration) || 0);
  if (!picture && !sound) throw new Error('There is no picture or sound in this file.');
  if (!picture) return { kind: 'audio', duration, sound: true, codec: sound.codec_name, plays: true };
  const turned = Math.abs(Number(picture.side_data_list?.find((d) => 'rotation' in d)?.rotation) || 0) % 180 === 90;
  const size = turned ? { width: picture.height, height: picture.width } : { width: picture.width, height: picture.height };
  if (isImage(file)) return { kind: 'image', ...size, sound: false, codec: picture.codec_name, plays: true, ...(await moves(file) ? { animated: true } : {}) };
  const fps = rate(picture.avg_frame_rate) || rate(picture.r_frame_rate) || 30, declared = rate(picture.r_frame_rate);
  // A screen recorder writes a frame when something moves, and a browser may not write how long it recorded.
  if (!duration) {
    const times = await frameTimes(file); if (!times.length) throw new Error('It does not say how long it is.');
    const length = round(times.at(-1) + (times.length > 1 ? (times.at(-1) - times[0]) / (times.length - 1) : 1 / fps)), pace = round(times.length / length);
    return { kind: 'video', ...size, fps: pace, frames: times.length, duration: length, sound: !!sound, codec: picture.codec_name, uneven: true, plays: false };
  }
  return { kind: 'video', ...size, fps: round(fps), frames: Math.round(duration * fps), duration, sound: !!sound, codec: picture.codec_name, ...(declared && Math.abs(declared - fps) / fps > 0.02 ? { uneven: true } : {}),
    // What a browser can show. 4:2:2 and 10-bit H.264, ProRes and DNxHD need a copy that plays.
    plays: PLAYS.has(picture.codec_name) && (picture.codec_name !== 'h264' || /^yuvj?420p$/.test(picture.pix_fmt || '')) };
}

/** When each frame is shown, in order, between two times. */
async function frameTimes(file, from, to) {
  const { out } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', ...(from === undefined ? [] : ['-read_intervals', `${from}%${to}`]), '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', input(file)], { max: 32 << 20, timeout: 60000 });
  return String(out).split(/[\s,]+/).filter(Boolean).map(Number).filter(Number.isFinite).sort((a, b) => a - b);
}
/** Is this "picture" an animation? */
async function moves(file) {
  const type = extname(file).toLowerCase();
  if (type === '.gif') { try { return (await frameTimes(file)).length > 1; } catch { return true; } }
  if (!['.webp', '.png', '.avif'].includes(type)) return false;
  const head = readFileSync(file).subarray(0, 4096).toString('latin1');
  return type === '.webp' ? /ANIM/.test(head) : type === '.png' ? /acTL/.test(head) : /avis/.test(head.slice(0, 64));
}

export const THUMB = { width: 64, height: 36, perSecond: 8 };
const HZ = 10; // sound readings a second

/** Where one shot becomes the next, in seconds. A dissolve or a single long take has none. */
async function cutsIn(file, signal) {
  const { err } = await run('ffmpeg', ['-i', input(file), '-an', '-vf', "scale=320:-2,select='gt(scene,0.3)',showinfo", '-f', 'null', '-'], { signal });
  const cuts = [...err.matchAll(/pts_time:([\d.]+)/g)].map((m) => round(Number(m[1])));
  // Two changes within a moment are a flash, not two shots: a blank frame at a join, usually.
  const quick = (t, i) => i > 0 && t - cuts[i - 1] <= 0.2;
  return { cuts: cuts.filter((t, i) => t > 0.2 && !quick(t, i)), flashes: cuts.filter(quick) };
}

async function soundIn(file, signal) {
  const PCM = 8000, [pcm, loud] = await Promise.all([
    run('ffmpeg', ['-i', input(file), '-vn', '-ac', '1', '-ar', String(PCM), '-f', 's16le', '-'], { signal }),
    run('ffmpeg', ['-i', input(file), '-vn', '-af', 'ebur128', '-f', 'null', '-'], { signal }),
  ]);
  const step = PCM / HZ, levels = [], peaks = [];
  for (let at = 0; at + 2 <= pcm.out.length; at += step * 2) {
    let sum = 0, peak = 0, n = 0;
    for (let i = at; i + 1 < Math.min(pcm.out.length, at + step * 2); i += 2) { const v = pcm.out.readInt16LE(i) / 32768; sum += v * v; peak = Math.max(peak, Math.abs(v)); n++; }
    levels.push(round(Math.max(-90, 10 * Math.log10(sum / Math.max(1, n) + 1e-12)), 10)); peaks.push(round(peak, 100));
  }
  const loudness = Number([...loud.err.matchAll(/\bI:\s+(-?[\d.]+) LUFS/g)].at(-1)?.[1]);
  return { levels, peaks, perSecond: HZ, ...(Number.isFinite(loudness) && loudness > -70 ? { loudness } : {}) };
}

const CACHE = () => join(STORE, 'media-cache');
export const versionOf = (file) => { const s = statSync(file); return createHash('sha1').update(['4', file, s.size, s.mtimeMs].join('\0')).digest('hex').slice(0, 20); };
/** What was read from an earlier version of a file, while it is still kept. */
export function keptVersion(version) {
  if (!/^[a-f0-9]{20}$/.test(version || '')) return null;
  try { const path = join(CACHE(), version + '.json'), saved = JSON.parse(readFileSync(path, 'utf8')); utimesSync(path, new Date(), new Date()); return { ...saved, thumbs: Buffer.from(saved.thumbs, 'base64') }; } catch { return null; }
}
function trim() {
  try {
    const all = readdirSync(CACHE()).map((f) => join(CACHE(), f)).map((f) => { const s = statSync(f); return { f, at: s.mtimeMs, size: s.size }; }).sort((a, b) => b.at - a.at);
    // What was read from a version is small and lets an open note find its moment again: keep a lot of it.
    for (const [kind, most] of [['.json', 1500e6], ['.mp4', 12e9]]) { let size = 0; for (const x of all) if (x.f.endsWith(kind)) { size += x.size; if (size > most) rmSync(x.f, { force: true }); } }
  } catch {}
}

const working = new Map();
/**
 * Everything the player draws and `check` compares:
 * the probe, cuts, sound and a small grey picture eight times a second.
 * Read once per version of the file and kept in the notes store.
 */
export function analyse(file, { signal } = {}) {
  const version = versionOf(file), kept = join(CACHE(), version + '.json');
  if (existsSync(kept)) { try { const saved = JSON.parse(readFileSync(kept, 'utf8')); return Promise.resolve({ ...saved, thumbs: Buffer.from(saved.thumbs, 'base64') }); } catch {} }
  if (working.has(version)) return working.get(version);
  const job = (async () => {
    const info = await probe(file), video = info.kind === 'video';
    const [{ cuts, flashes }, sound, small] = await Promise.all([
      video ? cutsIn(file, signal) : { cuts: [], flashes: [] },
      info.sound ? soundIn(file, signal) : null,
      info.kind === 'audio' || extname(file).toLowerCase() === '.svg' ? { out: Buffer.alloc(0) }
        : run('ffmpeg', ['-i', input(file), '-an', '-vf', `${video ? `fps=${THUMB.perSecond},` : ''}scale=${THUMB.width}:${THUMB.height},format=yuvj420p`, ...(video ? [] : ['-frames:v', '1']), '-f', 'rawvideo', '-'], { signal }),
    ]);
    const result = { ...info, version, cuts, flashes, ...(sound ? { audio: sound } : {}), thumbs: small.out };
    try {
      mkdirSync(CACHE(), { recursive: true, mode: 0o700 });
      const tmp = kept + '.' + process.pid + '.tmp';
      writeFileSync(tmp, JSON.stringify({ ...result, thumbs: result.thumbs.toString('base64') }), { mode: 0o600 });
      renameSync(tmp, kept); trim();
    } catch { /* read-only store: read it again next time */ }
    return result;
  })().finally(() => working.delete(version));
  working.set(version, job);
  return job;
}

/** The shots of an analysed file: [{id, start, end}], one for a film with no cuts. */
export function shotsOf({ cuts = [], duration = 0 }) {
  const edges = [0, ...cuts.filter((t) => t < duration), duration];
  return edges.slice(1).map((end, i) => ({ id: 'shot ' + (i + 1), start: edges[i], end }));
}
export const shotAt = (media, time) => { const shots = shotsOf(media); return shots.find((s) => time >= s.start - 0.001 && time < s.end - 0.001) || shots.at(-1); };

// The frame on screen at `time`, however the seconds were rounded on the way here.
async function seekInto(file, time, { fps, uneven }) {
  if (!fps) return [];
  if (!uneven) return ['-ss', seekTo(time, fps).toFixed(4)];
  // Frames at any distance: the one on screen is the last that started before this.
  let shown = (await frameTimes(file, Math.max(0, time - 10), time + 0.5)).filter((t) => t <= time + 0.002).at(-1);
  if (shown === undefined) shown = (await frameTimes(file, 0, time + 0.5)).filter((t) => t <= time + 0.002).at(-1);
  return ['-ss', Math.max(0, (shown ?? time) - 0.002).toFixed(4)];
}
const seekTo = (time, fps) => (fps ? Math.max(0, (Math.floor(time * fps + 0.02) - 0.25) / fps) : Math.max(0, time));

/**
 * One frame as a JPEG. `mark` ({x, y} in percent) rings the place a reviewer pointed at.
 */
export async function still(file, time = 0, { fps, uneven, mark, width = 1280 } = {}) {
  const ring = mark ? `,drawbox=x=iw*${mark.x / 100}-iw*0.035:y=ih*${mark.y / 100}-iw*0.035:w=iw*0.07:h=iw*0.07:color=0xFF5436:t=max(3\\,iw/320)` : '';
  const { out } = await run('ffmpeg', [...await seekInto(file, time, { fps, uneven }), '-i', input(file), '-an', '-frames:v', '1',
    '-vf', `scale='min(${width},iw)':-2${ring}`, '-q:v', '3', '-c:v', 'mjpeg', '-f', 'image2pipe', '-'], { timeout: 30000, max: 20 << 20 });
  if (!out.length) throw new Error(`There is no frame at ${time.toFixed(2)} s.`);
  return out;
}

/** Eight frames over `from`–`to` in one picture, left to right, top row first, so an agent can see movement. */
export async function strip(file, from, to, { fps = 30 } = {}) {
  const length = Math.max(8 / fps, to - from);
  const { out } = await run('ffmpeg', ['-ss', seekTo(from, fps).toFixed(4), '-t', length.toFixed(4), '-i', input(file), '-an',
    '-vf', `fps=${(8 / length).toFixed(4)},scale=400:-2,tile=4x2:padding=4:color=0x1D1A2F`, '-frames:v', '1', '-q:v', '4', '-c:v', 'mjpeg', '-f', 'image2pipe', '-'], { timeout: 60000, max: 20 << 20 });
  return out;
}

/** Average look of one area at a moment: {brightness 0–100, contrast 0–100, saturation 0–100, color}. */
export async function look(file, time = 0, { fps, uneven, area } = {}) {
  const crop = area ? `crop=iw*${(area.x1 - area.x0) / 100}:ih*${(area.y1 - area.y0) / 100}:iw*${area.x0 / 100}:ih*${area.y0 / 100},` : '';
  const { out } = await run('ffmpeg', [...await seekInto(file, time, { fps, uneven }), '-i', input(file), '-an', '-frames:v', '1',
    '-vf', crop + 'scale=48:48:flags=area,format=rgb24', '-f', 'rawvideo', '-'], { timeout: 30000, max: 1 << 20 });
  if (out.length < 48 * 48 * 3) throw new Error(`There is no frame at ${time.toFixed(2)} s.`);
  const sum = [0, 0, 0], light = []; let sat = 0;
  for (let i = 0; i < 48 * 48 * 3; i += 3) {
    const [r, g, b] = [out[i], out[i + 1], out[i + 2]];
    sum[0] += r; sum[1] += g; sum[2] += b;
    light.push((0.2126 * r + 0.7152 * g + 0.0722 * b) / 2.55);
    const hi = Math.max(r, g, b); sat += hi ? (hi - Math.min(r, g, b)) / hi : 0;
  }
  const n = light.length, mean = light.reduce((a, b) => a + b, 0) / n;
  return { brightness: round(mean, 10), contrast: round(Math.sqrt(light.reduce((a, v) => a + (v - mean) ** 2, 0) / n), 10), saturation: round((sat / n) * 100, 10),
    color: '#' + sum.map((v) => Math.round(v / n).toString(16).padStart(2, '0')).join('') };
}

/** A copy a browser can play, for ProRes and the like. Same frames, made once per version. */
export async function playable(file) {
  const out = join(CACHE(), versionOf(file) + '.mp4');
  if (existsSync(out)) return out;
  mkdirSync(CACHE(), { recursive: true, mode: 0o700 });
  if (copying.has(out)) return copying.get(out);
  const job = copy(file, out).finally(() => copying.delete(out));
  copying.set(out, job); return job;
}
const copying = new Map(); // one copy at a time for each version, however often the page asks
async function copy(file, out) {
  const tmp = `${out}.${process.pid}-${randomBytes(4).toString('hex')}.mp4`;
  await run('ffmpeg', ['-y', '-i', input(file), '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '16', '-pix_fmt', 'yuv420p', '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', tmp], { timeout: 30 * 60_000 });
  renameSync(tmp, out);
  trim();
  return out;
}

export const mediaName = (file) => basename(file);
