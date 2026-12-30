// Bring a clean page back to the view a note was left on, and say when it isn't
// that view. The recorded steps run first (replay-browser.js). This adds the
// page's own step hook and the scroll positions, then compares.
import { replayControls } from './replay.js';
import { cleanPlayhead, resolveTimeline } from './playhead.js';
import { pickTarget } from './target.js';
import { cleanView, quotedWords, strayed, viewTools, wordsKey } from './view.js';

const MARK = 'data-show-and-tell-shot';
// Sent as one expression, like the other page functions, so a page's
// Content-Security-Policy doesn't stop it.
const inPage = (body, args) => `(${body})((${viewTools})((${replayControls})()), ${args})`;

function look(tools, a, pick, timeline) {
  const shot = window[Symbol.for('show-and-tell.shot')];
  let el = shot?.node?.isConnected ? shot.node : null;
  if (!el && a.pick) {
    const found = {};
    el = pick(a.selectors, a.hints, found);
    // A page that redrew while it scrolled lost the mark the measurements use.
    if (el && a.pick === 'mark') {
      el.setAttribute(a.mark, JSON.stringify(found.place || null));
      window[Symbol.for('show-and-tell.shot')] = { node: el, changed: shot?.changed };
    }
  }
  const now = tools.read(el);
  if (shot?.changed) now.moving = true;
  if (a.motion && !tools.position(el, a.motion, a.hold)) now.motionLost = true;
  if (el) {
    const r = el.getBoundingClientRect(), said = [tools.text(el), el.innerText].map(t => String(t ?? '').replace(/\s+/g, ' ').trim().toLowerCase());
    Object.assign(now, { found: true, scrolled: [scrollX, scrollY], rect: [r.left, r.top, r.width, r.height], pinned: tools.pinned(el), open: tools.uncovered(el),
      quoted: !a.quoted || said.some(t => t.startsWith(a.quoted)) || [el.getAttribute('alt'), el.getAttribute('aria-label')].some(t => (t || '').toLowerCase().startsWith(a.quoted)) });
  }
  if (a.time !== null) {
    const tl = timeline(window);
    try { now.film = { time: a.time, clips: tl?.clips(a.time) || [], within: el && tl?.within(el) || [] }; } catch { now.film = null; }
  }
  return JSON.parse(JSON.stringify(now));
}

const ids = (playhead, part) => cleanPlayhead(playhead)?.[part]?.filter(c => c.kind !== 'audio').map(c => c.id).join('|') || '';

/** Every value that counts as the same view: what the note recorded, and where the last attempt left it. */
function accepted(note) {
  const view = cleanView(note.reviewContext?.view), last = cleanView(note.proof?.view), typed = note.edit;
  if (view?.invalid) return { invalid: true };
  const wanted = {};
  for (const name of ['route', 'on', 'surface', 'slide', 'target', 'heading']) if (view?.[name]) wanted[name] = [...view[name], ...(last?.[name] || [])];
  if (view) wanted.step = [view.step, ...(last ? [last.step] : [])];
  // A typed edit was already showing in the tab it was sent from.
  if (typed?.from) wanted.target = [wordsKey(typed.from), ...(typeof typed.to === 'string' ? [wordsKey(typed.to)] : []), ...(last?.target || [])];
  return { view, wanted };
}

// Scrollbars and fonts shift a page a little between the two browsers.
function sameBox(box, now) {
  if (!box || !now.found) return false;
  const is = now.rect, was = [box.x, box.y, box.width, box.height].map(Number);
  const near = (y) => [is[0], y, is[2], is[3]].every((v, i) => Math.abs(v - was[i]) <= (i < 2 ? 24 : Math.max(8, was[i] * .04)));
  return near(is[1] + now.scrolled[1]) || near(is[1]);
}

export function openView(page, { note, selectors, hints, recorded, previous, leaves, guard = {} }) {
  const blocked = () => !!guard.blocked;
  const { view, wanted = {}, invalid } = accepted(note);
  const quoted = !view && !note.edit?.from && recorded ? quotedWords(note).toLowerCase() : '';
  const film = cleanPlayhead(note.playhead), time = film ? film.time : null;
  const box = note.reviewContext?.box, size = note.viewport;
  // Where they were scrolled matters only if that is where they saw it.
  const inSight = Array.isArray(box) && box.length === 4 && box.every(Number.isFinite) && size && box[0] < size.width && box[1] < size.height && box[0] + box[2] > 0 && box[1] + box[3] > 0;
  const places = recorded && !film && inSight ? view?.scroll : undefined;
  const scrolled = !!view?.scroll?.some(s => s.at.some(Boolean));
  let start, keep = false, arrived = true, moved = false;

  // Another screen size can lay out other headings and tabs. The words and the step are the same page.
  const fields = !recorded ? ['step', 'target'] : undefined;
  const before = previous?.view;
  const goal = before ? Object.fromEntries(['step', 'on', 'surface', 'slide', 'route'].map(name => [name, [before[name]]])) : wanted;
  function issue(now, settling) {
    if (invalid) return 'invalid';
    if (now.moving) return 'moving';
    if (now.motionLost) return 'motion';
    if (blocked()) return 'blocked';
    // Left where a fresh load starts, when the marked view is somewhere else.
    if (now.found && before?.start && before.start !== before.target && now.target === before.start) return 'start';
    // Once the target has gone, its path matches a neighbour in another section, or nothing.
    if (leaves) return strayed(goal, now, ['route', 'step', 'on']) || (scrolled && places && !arrived ? 'scroll' : undefined);
    if (!now.found) return;
    const why = strayed(goal, now, before && !recorded ? ['step'] : fields);
    if (why) return why;
    if (!before && !view && !now.quoted && !note.proof?.view?.target?.includes(now.target)) return 'target';
    if (!before && recorded && view?.aria !== undefined && view.aria !== now.aria) return 'aria';
    if (recorded && film) for (const part of ['within', 'clips']) {
      const was = before ? before[part] : ids(note.playhead, part);
      if (was && ids(now.film, part) !== was) return 'clip';
    }
    // The look of something pinned can follow the scroll, so near enough isn't.
    if (!settling && places && scrolled && now.pinned && !(keep && arrived)) return 'scroll';
  }
  const see = (pick, at = null, motion, hold) => page.evaluate(inPage(`(tools, a) => (${look})(tools, a, ${pickTarget}, ${resolveTimeline})`,
    JSON.stringify({ mark: MARK, pick, selectors, hints, quoted, time: at, motion, hold })));
  const scroll = (list, share) => page.evaluate(inPage('(tools, a) => tools.scrollTo(a.list, a.share)', JSON.stringify({ list, share: !!share })));
  // Late panels and transitions: give the right view a moment to appear.
  async function settle() {
    let now = await see(true);
    for (let i = 0; i < 9 && !blocked() && (!leaves && !now.found || issue(now, true)); i++) { await page.waitForTimeout(150); now = await see(true); }
    return now;
  }
  const slim = now => { const { rect, scrolled: s, pinned, open, quoted: q, film: f, found, ...rest } = now; return { ...rest, ...(f ? { within: ids(f, 'within'), clips: ids(f, 'clips') } : {}) }; };

  return {
    /** What a fresh load shows, before anything is restored. */
    async begin() { start = (await see(true)).target; },
    /** After the recorded steps. True when the page has to stay where it is scrolled. */
    async restore() {
      const step = (before ? before.step : view?.step);
      if (step && JSON.stringify((await see(false)).step) !== JSON.stringify(step)) {
        // The page's own code runs here, so it gets the limits a replayed click has.
        const was = guard.replaying;
        guard.replaying = true;
        await page.evaluate(inPage('(tools, step) => tools.setStep(step)', JSON.stringify(step)));
        await page.waitForTimeout(250);
        guard.replaying = was;
      }
      if (film) return false; // the player decides what shows; it is moved next
      if (places) {
        arrived = await scroll(places);
        moved = true;
        await page.waitForTimeout(200);
      } else if (!recorded && scrolled) {
        const now = await see(true);
        if (now.found && (before ? before.start !== before.target : strayed(goal, now, ['target']))) {
          await scroll(view.scroll, true);
          await page.waitForTimeout(200);
          const there = await see(true);
          moved = !!there.found && there.open && !(before ? there.target === before.start : strayed(goal, there, ['target']));
          if (!moved) await scroll([{ key: 'page', nth: 0, at: [0, 0], of: [0, 0] }]);
        }
      }
      // A pane can grow while its content arrives.
      if (places && !arrived) { await page.waitForTimeout(400); arrived = await scroll(places); }
      const now = moved || view || quoted ? await settle() : await see(true);
      // Out of sight or under a banner here: the capture centres it, as it always did.
      if (!film && view?.motion) await see(true, null, view.motion, true);
      keep = moved && !!now.found && now.open;
      return keep;
    },
    /** Just before measuring. Undoes the capture's own centring and moves its frame along. */
    async ready(focus) {
      let now = await see(keep && 'mark', time, film ? undefined : view?.motion);
      if (keep) {
        const from = now.rect;
        if (places) arrived = await scroll(places); else await scroll(view.scroll, true);
        await page.waitForTimeout(150);
        now = await see('mark', time, film ? undefined : view?.motion);
        if (now.found) focus = focus && from ? { ...focus, x: focus.x + now.rect[0] - from[0], y: focus.y + now.rect[1] - from[1] }
          : { x: now.rect[0], y: now.rect[1], width: now.rect[2], height: now.rect[3] };
      }
      const why = issue(now);
      // Nothing about the view was recorded and the note has no words. All that is
      // left to compare is the place and size of what they clicked.
      const unknown = recorded && !before && !view && !note.edit?.from && !quoted && !film?.clips?.length && !film?.within?.length && !sameBox(note.boundingBox, now);
      return { focus, view: { ...slim(now), ...(start ? { start } : {}), ...(why ? { why } : {}), ...(unknown ? { unknown } : {}) } };
    },
    /** After the pictures: the same view that was measured? */
    async still(was) {
      const now = slim(await see(false, time, film ? undefined : view?.motion));
      return !now.moving && !now.motionLost && ['target', 'heading', 'on', 'step', 'surface', 'slide', 'route'].every(name => JSON.stringify(now[name]) === JSON.stringify(was[name]));
    },
  };
}

/** What a retry may also find: where a sound attempt left the page. */
export function viewOf(frame) {
  const v = frame?.view;
  if (!v?.target || v.why) return;
  return { ...Object.fromEntries(['route', 'on', 'surface', 'slide', 'target', 'heading'].map(name => [name, [v[name]]])), ...(v.step ? { step: v.step } : {}) };
}
