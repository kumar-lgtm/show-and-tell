// The agent's proof: a screenshot of a note's target, taken where the reviewer
// left the note, attached to the note and shown in Check the fix.
//
// WHY: "Updated the copy" reads the same whether the change landed or not, and
// in a real round (pollut.ai, 2026-11-07) notes were closed on passing tests
// while the visible page still said the old thing. A picture of the target at
// the reviewer's viewport is checkable at a glance, by both sides.
//
// Files live beside the store, never in it (`~/.show-and-tell/<name>.shots/<note id>/`),
// one per kind (before, after): a newer one replaces the older. The note's
// payload records {kind, file, at, width, height, found, viewport, by}.
import { mkdirSync, writeFileSync, readFileSync, statSync, readdirSync, rmSync, existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createRequire } from 'node:module';
import { STORE } from '../bin/lib.mjs';
import { pickTarget } from './target.js';
import { resolveTimeline, cleanPlayhead, clock } from './playhead.js';
import { judgeArrival } from './arrival.js';
import { embeddedMedia, mediaTimeline } from './media-moment.js';

export const SHOT_KINDS = ['before', 'after'];
/** What the reviewer saw, for the agent to open (pictures.js). Not part of Check. */
export const PICTURE_KINDS = ['moment', 'strip', 'sequence'];
export const MAX_SHOT_BYTES = 5 * 1024 * 1024;
const NOTE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const FILE = /^(before|after)-\d{10,16}\.(png|jpg)$/;

export const shotDir = (name, id) => join(STORE, `${name}.shots`, id);

/** The path and type of a stored shot, or null. Every part is validated: this is served over HTTP. */
export function shotFile(name, id, file, picture = false) {
  if (!/^[a-z0-9-]+$/.test(name || '') || !NOTE_ID.test(id || '') || !(picture ? /^(moment|strip|sequence)-\d{10,16}\.(png|jpg)$/ : FILE).test(file || '')) return null;
  const path = join(shotDir(name, id), file);
  try {
    // Exactly where storeShot writes, with no link anywhere below the store: a
    // symlinked file or note folder must not serve some other file over HTTP.
    const real = realpathSync(path);
    if (real !== join(realpathSync(STORE), `${name}.shots`, id, file)) return null;
    if (!statSync(real).isFile()) return null;
    return { path: real, type: file.endsWith('.png') ? 'image/png' : 'image/jpeg' };
  } catch { return null; }
}

/** 'png' | 'jpg' from the bytes, never the file name. */
export function sniff(buf) {
  if (buf?.length > 24 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return 'png';
  if (buf?.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  return null;
}

/** Pixel size from the header: PNG's IHDR, JPEG's first frame marker. */
export function imageSize(buf, type = sniff(buf)) {
  if (type === 'png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
  if (type === 'jpg') {
    let i = 2;
    while (i + 9 < buf.length) {
      if (buf[i] !== 0xff) { i++; continue; }
      const m = buf[i + 1];
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      i += 2 + buf.readUInt16BE(i + 2);
    }
  }
  return { width: 0, height: 0 };
}

/**
 * Save a screenshot for a note. Replaces the note's earlier shot of the same kind.
 * @returns {{kind, file, at, width, height}}
 */
export function storeShot(name, id, kind, buf, { retainPrevious = false } = {}) {
  if (!SHOT_KINDS.includes(kind) && !PICTURE_KINDS.includes(kind)) throw new Error(`a shot is ${SHOT_KINDS.join(' or ')}, not "${kind}"`);
  if (!NOTE_ID.test(id || '')) throw new Error(`not a note id: ${id}`);
  const type = sniff(buf);
  if (!type) throw new Error('the screenshot must be a PNG or JPEG image');
  if (buf.length > MAX_SHOT_BYTES) throw new Error(`the screenshot is ${(buf.length / 1048576).toFixed(1)} MB; the limit is ${MAX_SHOT_BYTES / 1048576} MB`);
  const dir = shotDir(name, id);
  mkdirSync(dir, { recursive: true });
  // A new name every time, even twice in one millisecond: a cached image must never be a different picture.
  let at = Date.now();
  while (existsSync(join(dir, `${kind}-${at}.png`)) || existsSync(join(dir, `${kind}-${at}.jpg`))) at++;
  const file = `${kind}-${at}.${type}`;
  writeFileSync(join(dir, file), buf);
  if (!retainPrevious) for (const f of readdirSync(dir)) if (f !== file && f.startsWith(`${kind}-`)) { try { rmSync(join(dir, f)); } catch {} }
  return { kind, file, at, ...imageSize(buf, type) };
}

/** Read an image the agent took with its own tool (`--shot-file`). */
export function readShotFile(path) {
  const abs = resolve(path);
  let st;
  try { st = statSync(abs); } catch { throw new Error(`no file at ${abs}`); }
  if (!st.isFile()) throw new Error(`${abs} is not a file`);
  if (st.size > MAX_SHOT_BYTES) throw new Error(`${abs} is ${(st.size / 1048576).toFixed(1)} MB; the limit is ${MAX_SHOT_BYTES / 1048576} MB`);
  return readFileSync(abs);
}

export const NO_PLAYWRIGHT = 'Taking a screenshot needs Playwright with Chromium. Install it (`pnpm add -D playwright && pnpm exec playwright install chromium`), '
  + 'or set SHOW_AND_TELL_PLAYWRIGHT to an installed playwright module, or take the screenshot with your own browser tool and pass --shot-file <png|jpg>.';

/** Playwright from the env path, the kit, or the reviewed project. Null when none is installed. */
export function loadPlaywright(src) {
  const names = [process.env.SHOW_AND_TELL_PLAYWRIGHT, 'playwright', 'playwright-core'].filter(Boolean);
  const bases = [import.meta.url, src ? join(resolve(src), 'package.json') : null].filter(Boolean);
  for (const base of bases) {
    for (const n of names) {
      try { const pw = createRequire(base)(n); if (pw?.chromium) return pw; } catch { /* try the next */ }
    }
  }
  return null;
}

/**
 * Runs in the page: stop its timeline at `time` and wait until that frame has
 * painted. `resolve` finds that timeline (resolveTimeline, or mediaTimeline for
 * one clip). Self-contained: it is sent to the page as source (PAGE_TOOLS).
 * Every wait is bounded: a host's seek that never answers is a reason, never a
 * hang. `judge` is judgeArrival; `at` is where the page landed, never the time
 * it was asked for.
 */
async function seekInPage({ resolve, judge, recorded, lost, time, waitMs, seekMs }) {
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const soon = (promise, ms) => {
    let timer;
    return Promise.race([
      Promise.resolve(promise).then(() => 'done', (e) => 'failed: ' + String((e && e.message) || e).slice(0, 120)),
      new Promise((r) => { timer = setTimeout(() => r('late'), ms); }),
    ]).finally(() => clearTimeout(timer));
  };
  let tl = null;
  for (const until = performance.now() + waitMs; performance.now() < until; await sleep(100)) {
    tl = resolve(window);
    // A player that exists but has not measured its length yet is not ready to seek.
    if (tl && tl.time() !== undefined && (tl.source !== 'hyperframes' || window.__playerReady !== false)) break;
    tl = null;
  }
  if (!tl) return { ok: false, why: lost };
  const duration = tl.duration();
  if (duration !== undefined && time > duration + 0.05) return { ok: false, why: `is ${duration.toFixed(2)} s long now` };
  tl.pause();
  let seeking;
  try { seeking = tl.seek(time); } catch (e) { return { ok: false, why: `could not seek (${String((e && e.message) || e).slice(0, 120)})` }; }
  let how = await soon(seeking, seekMs);
  if (how === 'done') how = await soon(Promise.resolve().then(() => tl.settled()), seekMs);
  if (how === 'late') return { ok: false, why: `did not finish seeking within ${Math.round(seekMs / 1000)} s` };
  if (how !== 'done') return { ok: false, why: `could not seek (${how.slice(8)})` };
  // Videos on screen decode their frame after the seek returns.
  const busy = () => [...document.querySelectorAll('video')].some((v) => getComputedStyle(v).visibility !== 'hidden' && v.getClientRects().length && (v.seeking || v.readyState < 2) && !v.error);
  for (const until = performance.now() + 4000; busy() && performance.now() < until;) await sleep(60);
  let unsettled = busy();
  await soon(new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), 1000);
  // A seek can trigger a browser transition (for example a placeholder
  // fading in). Let it finish without advancing a paused animation or film.
  if (typeof CSSTransition !== 'undefined') {
    const transitions = document.getAnimations().filter(a => a instanceof CSSTransition && a.playState === 'running');
    if (transitions.length && await soon(Promise.allSettled(transitions.map(a => a.finished)), 1000) === 'late') unsettled = true;
  }
  // Something on the page started its clip again: the picture would be of whatever frame it has reached.
  if (tl.source === 'media' && tl.playing()) return { ok: false, why: 'keeps playing its ' + recorded.media.kind };
  if (tl.source === 'media') window[Symbol.for('show-and-tell.media')] = tl.el;
  const at = tl.time(), presented = tl.presented?.();
  const arrived = judge({ asked: time, landed: at, presented, fps: tl.fps() ?? recorded.fps, slack: tl.slack, clips: tl.clips, recorded });
  return arrived.ok ? { ok: true, at, presented, unsettled } : { ...arrived, at };
}

/**
 * The kit's own functions, as they run in the page. Fixed text: nothing from a
 * note, a page or an option is ever written into it. What a step is about goes
 * beside it, as an argument (`inPage`).
 */
const PAGE_TOOLS = `({
  seekInPage: ${seekInPage.toString()},
  resolveTimeline: ${resolveTimeline.toString()},
  mediaTimeline: ${mediaTimeline.toString()},
  embeddedMedia: ${embeddedMedia.toString()},
  judgeArrival: ${judgeArrival.toString()},
  pickTarget: ${pickTarget.toString()},
})`;

/**
 * Run `step(tools, data)` in the page, `tools` being PAGE_TOOLS. Playwright
 * hands `data` over as a value. Both go through the browser's debugger, which a
 * page's Content-Security-Policy does not stop (an eval or new Function in the
 * page would be). The tools are made again for every step, so one still works
 * after the page has loaded itself again.
 */
async function inPage(page, step, data) {
  const tools = await page.evaluateHandle(PAGE_TOOLS);
  try { return await tools.evaluate(step, data); }
  finally { tools.dispose().catch(() => {}); } // not waited for: the page may have stopped answering
}

/** The selectors a note can be found by, best first. */
export function noteSelectors(a) {
  return [...new Set([a?.elementPath, a?.selector, a?.voice?.target?.selector].filter((s) => typeof s === 'string' && s.trim()))];
}

/**
 * Load `url` at the note's viewport in headless Chromium and photograph its
 * target with some context, outlined. The toolbar stands down in a window named
 * `show-and-tell-measure` (toolbar/entry.jsx), so the picture is the page alone.
 * The whole viewport when no selector matches.
 *
 * A note with a `playhead` (a film, a HyperFrames preview: playhead.js) is
 * photographed at its moment: the page is stopped and moved to that time
 * first, at the size the piece is made at when it says one. A page that no
 * longer offers a timeline is an error, never a picture of frame 0. So is one
 * that stops more than a frame away, or on another scene (arrival.js): a person
 * has to look then. `time` is where it landed, `requested` what the note says.
 * A note on a clip in an ordinary page moves that clip alone (media-moment.js).
 * A note with no playhead on a page that has a timeline is photographed where
 * the fresh load rests, and the result says so (`untimed`), so a picture of
 * frame 0 is never mistaken for the note's moment.
 * @returns {Promise<{buf: Buffer, found: boolean, viewport: {width, height}, time?: number, requested?: number, untimed?: boolean, unsettled?: boolean}>}
 */
export async function captureShot({ url, viewport, selectors = [], hints = null, src, settleMs = 700, playwright, playhead, inspection, timelineWaitMs = 10000, seekTimeoutMs = 8000 }) {
  const moment = cleanPlayhead(playhead);
  // The film's own size shows the whole frame; the reviewer's window was only how they happened to be watching it.
  if (moment?.stage) viewport = moment.stage;
  const pw = playwright || loadPlaywright(src);
  if (!pw) throw new Error(NO_PLAYWRIGHT);
  let u;
  try { u = new URL(url); } catch { throw new Error(`the note has no page URL to load (${url || 'none'})`); }
  if (!/^https?:$/.test(u.protocol)) throw new Error(`can only load http(s) pages, not ${u.protocol}`);
  const clamp = (v, lo, hi, d) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? Math.min(hi, Math.max(lo, Math.round(n))) : d; };
  const width = clamp(viewport?.width, 280, 3840, 1440);
  // A small stage is a small film, not a phone.
  const phone = !moment?.stage && width < 600;
  const height = clamp(viewport?.height, inspection ? 200 : 320, 2400, phone ? 844 : 900);
  let browser;
  try { browser = inspection?.browser || await pw.chromium.launch(); } catch (e) { throw new Error(`${NO_PLAYWRIGHT}\n(${String(e.message).split('\n')[0]})`); }
  try {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: phone ? 2 : 1, isMobile: phone, hasTouch: phone, ...inspection?.options });
    await context.addInitScript(() => { window.name = 'show-and-tell-measure'; });
    const page = await context.newPage();
    if (inspection) await inspection.prepare(page);
    // Chrome can reject goto for an empty error page even after delivering
    // its response. Keep the status without repeating the request or using
    // an error from an asset or an embedded frame.
    let response;
    const remember = (r) => {
      if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) response = r;
    };
    page.on?.('response', remember);
    try {
      response = await page.goto(u.href, { waitUntil: 'load', timeout: inspection ? 8000 : 30000 });
    } catch (error) {
      if (!(response?.status() >= 400)) throw error;
    } finally {
      page.off?.('response', remember);
    }
    // An error page is not proof: a 404, a login wall or a crashed dev server
    // would otherwise be photographed and the note closed on it.
    const status = response?.status?.() ?? 0;
    if (status >= 400) throw new Error(`${u.href} answered HTTP ${status}, so there is nothing to photograph. Check the page loads, or pass --shot-file with your own picture.`);
    await page.waitForTimeout(settleMs);
    if (inspection?.restore) {
      const interrupted = await inspection.restore(page, { width, height });
      if (interrupted) return interrupted;
    }
    let unsettled = false, restsAt, landed, presented, stayed = async () => {};
    if (moment) {
      const media = moment.media;
      const lost = media ? `no longer has the ${media.kind} this note is on${media.file ? ` (${media.file})` : ''}, or it did not load` : 'has no timeline to move (no window.__SHOW_AND_TELL__.timeline and no HyperFrames player)';
      // The page bounds its own waits; this is the bound on the page itself answering.
      let timer;
      const moved = await Promise.race([
        inPage(page, (tools, { media, ...asked }) => tools.seekInPage({
          ...asked, judge: tools.judgeArrival,
          resolve: media ? (win) => tools.mediaTimeline(win, media, tools.embeddedMedia) : tools.resolveTimeline,
        }), { media: media ?? null, recorded: moment, lost, time: moment.time, waitMs: Number(timelineWaitMs) || 0, seekMs: Number(seekTimeoutMs) || 0 }),
        new Promise((r) => { timer = setTimeout(() => r({ ok: false, why: 'stopped answering while seeking' }), (Number(timelineWaitMs) || 0) + 2 * (Number(seekTimeoutMs) || 0) + 8000); }),
      ]).finally(() => clearTimeout(timer));
      if (!moved?.ok) throw new Error(`${u.href} ${moved?.why || 'could not be moved'}, so the note's moment (${clock(moment.time)}) cannot be photographed. Take the frame yourself and pass --shot-file.`);
      unsettled = !!moved.unsettled;
      landed = Number.isFinite(moved.at) ? Math.round(moved.at * 1000) / 1000 : moment.time;
      presented = moved.presented;
      // A page can start its film again between arriving and the picture. Asked once the picture is taken, so it is about that picture.
      stayed = async () => {
        const now = await inPage(page, (tools, { media }) => {
          const tl = media ? tools.mediaTimeline(window, media, tools.embeddedMedia) : tools.resolveTimeline(window);
          return { at: tl?.time(), playing: !!tl?.playing(), fps: tl?.fps() };
        }, { media: media ?? null });
        if (!now || typeof now !== 'object') return;
        const fps = now.fps ?? moment.fps, slack = media ? 0.002 : fps > 0 ? 1 / fps + 0.001 : 0.15;
        if (Number.isFinite(now.at) && Math.abs(now.at - landed) <= slack && !(media && now.playing)) return;
        throw new Error(`${u.href} ${media ? 'keeps playing its ' + media.kind : 'did not stay still'}, so the note's moment (${clock(moment.time)}) cannot be photographed. Take the frame yourself and pass --shot-file.`);
      };
    } else {
      // No time on the note. If the page has a timeline, say where the picture was taken.
      const at = await inPage(page, (tools) => {
        try { const t = tools.resolveTimeline(window)?.time(); return typeof t === 'number' ? t : null; } catch { return null; }
      }).catch(() => null);
      if (typeof at === 'number' && Number.isFinite(at)) restsAt = at;
    }
    // Among several matches (every card in a list shares a path), the one the
    // note's words and box point at (target.js), marked so the next step finds it again.
    const scrolled = await inPage(page, (tools, { selectors, hints, ...o }) => {
      const found = {}, n = tools.pickTarget(selectors, hints, found);
      if (!n || (o.verify && (found.review || n.ownerDocument !== document || /^(I?FRAME)$/.test(n.tagName)))) return false;
      const media = window[Symbol.for('show-and-tell.media')];
      if (media && /^(VIDEO|AUDIO)$/.test(n.tagName) && n !== media)
        throw new Error('The note points to a different media element than the clip that was paused.');
      // Keep the actual node through framing and measurement. Querying the top
      // document again loses shadow children and can select a page's own mark.
      const shot = window[Symbol.for('show-and-tell.shot')] = { node: n };
      n.setAttribute('data-show-and-tell-shot', JSON.stringify(found.place || null));
      // A carousel can change twice between the two screenshots and end on
      // the same words. Only watch the marked element, never an unrelated ticker.
      if (o.verify) {
        const initial = n.textContent;
        const watcher = new MutationObserver(() => {
          if (n.textContent !== initial) { shot.changed = true; watcher.disconnect(); }
        });
        watcher.observe(n, { characterData: true, childList: true, subtree: true });
      }
      // A film's stage is the frame: scrolling it into a nicer position would photograph something nobody saw.
      if (!o.still) n.scrollIntoView({ block: 'center', inline: 'nearest' });
      return true;
    }, { selectors, hints, verify: !!inspection, still: !!moment?.stage || !!inspection?.keepScroll });
    let box = null;
    if (scrolled) {
      await page.waitForTimeout(inspection ? 150 : 300); // scroll-linked motion settles
      box = await page.evaluate(({ region, still, clean }) => {
        const n = window[Symbol.for('show-and-tell.shot')]?.node;
        if (!n?.isConnected) return null;
        // The ink, not the box: a heading is as wide as the page, its words are
        // not, and a picture of 1200px of mostly nothing shrinks the words away.
        let r = n.getBoundingClientRect();
        try {
          const range = document.createRange(); range.selectNodeContents(n);
          const rects = [...range.getClientRects()].filter((x) => x.width && x.height);
          if (rects.length) {
            const left = Math.min(...rects.map((x) => x.left)), top = Math.min(...rects.map((x) => x.top));
            const right = Math.max(...rects.map((x) => x.right)), bottom = Math.max(...rects.map((x) => x.bottom));
            if (right - left < r.width - 1 || bottom - top < r.height - 1) r = { left, top, width: right - left, height: bottom - top };
          }
        } catch { /* the box it is */ }
        // A box drawn on part of it (a corner of a poster): that part, not the whole image.
        if (region) {
          const part = () => { const whole = n.getBoundingClientRect(); return { left: whole.left + whole.width * region.x0 / 100, top: whole.top + whole.height * region.y0 / 100, width: whole.width * (region.x1 - region.x0) / 100, height: whole.height * (region.y1 - region.y0) / 100 }; };
          r = part();
          // An image taller than the window was centred as a whole: bring the part itself into view.
          if (!still && (r.top < 0 || r.top + r.height > window.innerHeight)) { window.scrollBy(0, r.top + r.height / 2 - window.innerHeight / 2); r = part(); }
        }
        for (let win = n.ownerDocument.defaultView; win !== window; win = win.parent) {
          const frame = win.frameElement;
          if (!frame?.isConnected || clean) return null; // Embedded documents stay masked in automatic proof.
          const b = frame.getBoundingClientRect();
          const sx = b.width / (frame.offsetWidth || b.width), sy = b.height / (frame.offsetHeight || b.height);
          r = { left: b.left + (frame.clientLeft + r.left) * sx, top: b.top + (frame.clientTop + r.top) * sy,
            width: r.width * sx, height: r.height * sy };
        }
        if (clean) return { x: r.left, y: r.top, width: r.width, height: r.height };
        // The ring the Check card draws on the live page, here in the picture.
        const ring = document.createElement('div');
        Object.assign(ring.style, { position: 'fixed', left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px`,
          border: '2px solid #FF5436', borderRadius: '6px', pointerEvents: 'none', zIndex: '2147483647', boxSizing: 'border-box' });
        document.documentElement.append(ring);
        return { x: r.left, y: r.top, width: r.width, height: r.height };
      }, { region: hints?.region || null, still: !!moment?.stage || !!inspection?.keepScroll, ...(inspection ? { clean: true } : {}) });
    }
    // Live proof uses the same ink/region framing and film timing, but
    // needs a clean pair of images plus independent browser measurements.
    if (inspection) {
      const measured = await inspection.measure(page, { width, height }, box,
        { unsettled, time: landed, ...(presented != null ? { presented } : {}), ...(moment ? { requested: moment.time } : {}), untimed: restsAt != null });
      await stayed();
      return measured;
    }
    let clip = { x: 0, y: 0, width, height };
    if (box) {
      const pad = 40, minW = Math.min(width, 360), minH = Math.min(height, 200);
      let x0 = Math.max(0, box.x - pad), y0 = Math.max(0, box.y - pad);
      let x1 = Math.min(width, box.x + box.width + pad), y1 = Math.min(height, box.y + box.height + pad);
      // Too small to read in context: grow round its centre, within the viewport.
      const grow = (a, b, min, max) => { if (b - a >= min) return [a, b]; const c = (a + b) / 2; let lo = Math.max(0, c - min / 2); const hi = Math.min(max, lo + min); lo = Math.max(0, hi - min); return [lo, hi]; };
      [x0, x1] = grow(x0, x1, minW, width); [y0, y1] = grow(y0, y1, minH, height);
      clip = { x: Math.round(x0), y: Math.round(y0), width: Math.round(x1 - x0), height: Math.round(y1 - y0) };
    }
    const buf = await page.screenshot({ type: 'jpeg', quality: 82, clip });
    await stayed();
    return { buf, found: !!box, viewport: { width, height }, ...(presented != null ? { presented } : {}), ...(moment ? { time: landed, requested: moment.time } : restsAt !== undefined ? { time: restsAt, untimed: true } : {}), ...(unsettled ? { unsettled: true } : {}) };
  } finally {
    if (!inspection) await browser.close().catch(() => {});
  }
}

// The same bounded arrival check as a note on a film or hosted timeline.
export async function seekStage(page,time,fps) {
  const result=await inPage(page,({seekInPage,resolveTimeline,judgeArrival},{time,fps})=>
    seekInPage({resolve:resolveTimeline,judge:judgeArrival,recorded:{fps},time,waitMs:1500,
      seekMs:3000,lost:'No host or HyperFrames timeline here'}),{time,fps});
  if (!result.ok || result.unsettled) throw Error(result.why||'Timeline did not settle');
  return result.at;
}
