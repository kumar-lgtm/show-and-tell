// How a note is checked depends on what it was left on. Each kind captures
// before and after, and judges the two by the same rules: fixed goals, a
// verdict of passed, failed or unavailable, and what else changed.
//
//   web    a page in headless Chromium (live-check.js, intent.js)
//   film   a finished file, read with ffmpeg (film-check.js)
//   game   a running game, stopped at the note's moment (game-check.js)
import { loadPlaywright, NO_PLAYWRIGHT } from './shots.js';
import { snapshot } from './live-check.js';
import { planIntent, intentText, readGoal, goalProblem } from './intent.js';
import { judge } from './verdict.js';
import { listServers } from './registry.js';
import { filmBackend } from './film-check.js';
import { gameBackend } from './game-check.js';

const local = ['localhost', '127.0.0.1', '[::1]'];
const isLocal = (url) => { try { return local.includes(new URL(url).hostname); } catch { return false; } };

/** The note with its page on the dev server that is running now, which can be on another port than when it was left. */
function onServer(note, name) {
  const url = new URL(note.url || note.page);
  if (!isLocal(url)) throw new Error(`${note.id} was left on ${url.host}. A check loads the page here, so it needs a note from the local dev server.`);
  const running = listServers().find((s) => s.name === name && s.kind !== 'share' && isLocal(s.origin))?.origin;
  const origin = running || url.origin, here = new URL(url.pathname + url.search + url.hash, origin).href;
  return { origin, note: { ...note, url: here, page: here } };
}

export function webBackend(project) {
  return {
    ready() { if (!loadPlaywright(project.root)) throw new Error(NO_PLAYWRIGHT); },
    capture({ note, ...rest }) { return snapshot({ ...onServer(note, project.name), src: project.root, ...rest }); },
    plan: planIntent, readGoal, goalProblem, goalsText: intentText, judge,
    found: (shot) => !!shot.frames?.[0]?.found,
    same: (a, b) => !!a?.frames?.[0]?.buf && !!b?.frames?.[0]?.buf && a.frames[0].buf.equals(b.frames[0].buf),
  };
}

export function backendFor(note, project) {
  if (note.media) return filmBackend(project);
  // A note on something in the page around the game (a menu, a score) is a note on a page.
  if (note.game && (note.point?.of === 'canvas' || note.box?.of?.tag === 'canvas')) return gameBackend(project, { where: (n) => { const { origin, note: here } = onServer(n, project.name); return { origin, url: here.url }; } });
  return webBackend(project);
}
