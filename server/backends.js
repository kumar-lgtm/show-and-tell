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
const isLocal = (url) => { try { const { hostname } = new URL(url); return local.includes(hostname) || hostname.endsWith('.localhost'); } catch { return false; } };
/** The path of `url` on `origin`. Set piece by piece: as a relative address, a path that starts `//host` names another host. */
function moveTo(origin, url) {
  const to = new URL(origin);
  to.pathname = url.pathname; to.search = url.search; to.hash = url.hash;
  return to.href;
}

function pageOrigin(note) {
  if (isLocal(note.page)) return new URL(note.page).origin;
  throw new Error(`${note.id} came over a share link, and no review server for this project is running to check it on. Start one first.`);
}

/** The note with its page on the dev server that is running now, which can be on another port than when it was left. */
export function onServer(note, name) {
  const url = new URL(note.url || note.page);
  if (!isLocal(url)) throw new Error(`${note.id} was left on ${url.host}. A check loads the page here, so it needs a note from the local dev server.`);
  const running = listServers().find((s) => s.name === name && s.kind !== 'share' && isLocal(s.origin))?.origin;
  // Its own url, as its page can be from before the dev server changed ports. A share
  // visitor's never says where to go: only its page does, which the server checked.
  const origin = running || (note.viaShare ? pageOrigin(note) : url.origin), here = moveTo(origin, url);
  return { origin, note: { ...note, url: here, page: here } };
}

/**
 * The page `--shot` photographs: the note's path on this project's own server,
 * whatever address it was left at. A note from `share` has the public address,
 * and a remote reviewer wrote it, so it never decides which host is opened.
 */
export function shotPage(note, name) {
  let url;
  try { url = new URL(note.page); } catch { throw new Error(`${note.id} has no page URL to load (${note.page || 'none'})`); }
  const mine = listServers().filter((s) => s.name === name && s.origin);
  const origin = (mine.find((s) => s.origin === url.origin) || mine.find((s) => s.kind !== 'share') || mine[0])?.origin;
  if (!origin && !isLocal(url)) throw new Error(`${note.id} was left on ${url.host}, and no review server for "${name}" is running to load it from. Start one, or pass --shot-file with your own picture.`);
  return moveTo(origin || url.origin, url);
}

// A note on one object in a canvas. The page has one element there, the canvas,
// so a page measurement answers for the whole scene: a taller mug in the same
// 800 px canvas read as "expected an increase".
const inCanvas = (note) => !!(note.three || (note.surface && note.point?.of === 'canvas'));
const CANVAS = 'This note is about one object in a canvas. The page check can only measure the whole canvas, so the reviewer decides';

export function webBackend(project) {
  return {
    ready() { if (!loadPlaywright(project.root)) throw new Error(NO_PLAYWRIGHT); },
    capture({ note, ...rest }) { return snapshot({ ...onServer(note, project.name), src: project.root, ...rest }); },
    readGoal, goalsText: intentText,
    plan: (note, planner, signal) => (inCanvas(note) ? Promise.resolve({ checks: [], human: true }) : planIntent(note, planner, signal)),
    goalProblem: (goal, note) => (inCanvas(note) ? `"${goal.text}": ${CANVAS}. Record it with --before and no goal.` : goalProblem(goal, note)),
    byEye: (note) => (inCanvas(note) ? CANVAS : ''),
    judge(plan, note, ...rest) {
      const proof = judge(plan, note, ...rest);
      if (inCanvas(note) && proof.status === 'unavailable' && !proof.intent.checks.length)
        proof.summary = `Page checks passed. Jump to the note and compare the ${note.three ? '3D object' : 'part'} before approving.`;
      return proof;
    },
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
