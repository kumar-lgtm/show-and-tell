// The pictures an agent opens to see what the reviewer saw: `moment`, the frame
// with the place they pointed at marked, and `strip`, eight frames that show
// the movement around it. Files beside the note's screenshots, found by name,
// so making one never touches the note itself.
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { shotDir, storeShot, PICTURE_KINDS } from './shots.js';
import { analyse, keptVersion, shotAt, still, strip, versionOf } from './media.js';
import { findMoment } from './moment.js';
import { cleanMedia, cleanPoint } from './spot.js';

/** {moment?: path, strip?: path} */
export function picturesOf(name, id) {
  const out = {};
  if (!/^[\w:.-]{1,128}$/.test(id || '')) return out;
  try {
    const dir = shotDir(name, id), files = readdirSync(dir).sort();
    for (const kind of PICTURE_KINDS) { const file = files.filter((f) => f.startsWith(kind + '-')).at(-1); if (file) out[kind] = join(dir, file); }
  } catch { /* none yet */ }
  return out;
}

/** Take the pictures for a note on a media file, from the version it was left on. */
export async function filmPictures(name, note, root) {
  const media = cleanMedia(note.media), path = media && join(root, media.file);
  if (!media || media.kind === 'audio' || !existsSync(path)) return;
  let { time = 0, fps, range } = note.playhead || {};
  // A newer render can land while the note is being typed. The page still showed
  // the old one, so find the same picture in this one, or take none.
  if (media.version && media.version !== versionOf(path)) {
    const was = keptVersion(media.version), now = was && await analyse(path), place = (t) => (was ? findMoment(was, now, t) : null);
    time = place(time); if (time === null) return;
    if (range) { const start = place(range.start), end = place(range.end); range = start !== null && end > start ? { start, end } : undefined; }
  }
  if (!media.width) return; // an SVG: the agent reads the file itself
  const uneven = media.kind === 'video' && (await analyse(path)).uneven;
  storeShot(name, note.id, 'moment', await still(path, time, { fps: media.kind === 'video' ? fps || 30 : undefined, uneven, mark: note.box ? undefined : cleanPoint(note.point) }));
  if (media.kind !== 'video') return;
  // The part they chose, else a second and a half either side, kept inside the shot when it has room.
  const shot = shotAt(await analyse(path), time);
  const from = range?.start ?? Math.max(shot?.start ?? 0, time - 1.5), to = range?.end ?? Math.min(shot?.end ?? time + 1.5, time + 1.5);
  if (to - from > 0.2) storeShot(name, note.id, 'strip', await strip(path, from, to, { fps }));
}
