// A jump is a request to find this target again. Never run a selector, key
// sequence or navigation supplied by a note. Only use the page's own view
// contract and independently recognized, unambiguous presentation controls.
import { objectSample, compareObjects } from './object-check.js';
import { groupMatches } from './reference.js';
import { cleanView, viewTools } from '../server/view.js';
import { cleanReplay, replayControls } from '../server/replay.js';
import { cleanBox, noteHints, pickTarget } from '../server/target.js';
import { cleanGame } from '../server/spot.js';
import { partOf, partPlace } from './surface.js';
import { pageRect } from './selector.js';
import { placeOf, seekMoment } from './playhead.js';
import { belongsToStop, restoreStop } from './game.js';

const controls = replayControls(), tools = viewTools(controls);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const equal = (x,y) => JSON.stringify(x) === JSON.stringify(y);
const visible = el => el?.isConnected && el.getClientRects().length &&
  el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false;
const lookup = a => a.node || pickTarget([a.elementPath, a.selector, a.fullPath], noteHints(a));
async function waitFor(read, active, timeout = 1700) {
  const end = performance.now() + timeout;
  while (active()) {
    const result = read();
    if (result || performance.now() >= end) return result;
    await sleep(60);
  }
}

// Slide controllers are optional. A plain deck with hidden siblings still
// needs an identity so a reused canvas never passes as another slide.
function deck(doc) {
  const win = doc.defaultView;
  const reveal = win.Reveal;
  if (typeof reveal?.getIndices === 'function' && typeof reveal.slide === 'function') {
    const { h, v, f } = reveal.getIndices();
    return { kind: 'reveal', at: [h, v ?? 0, f ?? -1], go: ([x,y,z]) => reveal.slide(x,y,z) };
  }
  const swipers = doc.querySelectorAll('.swiper-initialized');
  const swiper = swipers.length === 1 && swipers[0].swiper;
  if (swiper && typeof swiper.slideTo === 'function' && !swiper.params?.loop)
    return { kind: 'swiper', at: [swiper.activeIndex], go: ([index]) => swiper.slideTo(index,0,false) };
  const slides = [...doc.querySelectorAll('[aria-roledescription=slide],section.slide,section.shot,[data-slide-id]')];
  if (slides.length < 2 || slides.length > 200 || !slides.every(s => s.parentNode === slides[0].parentNode)) return;
  const current = slides.filter(s => s.matches('.on,.active,.is-active,.present,[aria-current=true],[aria-hidden=false]'));
  if (current.length !== 1) return;
  return { kind: 'slides', at: [slides.indexOf(current[0]), slides.length] };
}
function face(el) {
  // Only a hash. Reusing the same <img> or page for a different illustration
  // must not make a book note jump to the wrong page.
  if (!el || el.closest('[data-private],[data-show-and-tell-private]')) return;
  const src = el.currentSrc || el.ownerDocument.defaultView.getComputedStyle(el).backgroundImage;
  if (src && src !== 'none' && !src.startsWith('blob:'))
    return tools.words(src.replace(/https?:\/\/(localhost|127\.0\.0\.1):\d+/g,'').split(/[?#]/)[0]);
}
function slideTitle(el) {
  const deck = el?.closest('[aria-roledescription="slideshow" i]');
  const labels = deck?.querySelectorAll('[aria-live=polite],[aria-live=assertive]');
  const text = labels?.length === 1 && !labels[0].closest('[data-private],[data-show-and-tell-private]') && labels[0].textContent.trim();
  return text ? tools.words(text) : undefined;
}
export function reviewSurface(){
  if (window.__SAT_GAME__) return {name:'Game',hint:typeof window.__SHOW_AND_TELL__?.game?.restore==='function'?'Game state and saved frame':'Saved frame only. Close to play.'};
  if (window.__player?.getTime) return {name:'Timeline',hint:'Save the current time and clip.'};
  try{
    const c=tools.controller();
    if (c?.restore && tools.cleanStep(c.state?.())) return {name:c===window.__SHOW_AND_TELL__?.view?'Project view':c.kind,hint:'Jump can reopen a saved view.'};
  }catch{}
  if(window.__SAT_VIEW_CONTROLLER__)return {name:'Controller unavailable',hint:'Check the name and slide index.'};
  if(document.querySelector('#storybook-root, #storybook-docs'))return {name:'Storybook',hint:'Check this story and its active controls.'};
  if(document.querySelector('main [contenteditable=true],.ProseMirror[contenteditable=true],[role=textbox][contenteditable=true]'))return {name:'Editor',hint:'Use Comment for feedback. Hold Space to type in the editor.'};
  if(document.querySelector('canvas'))return {name:'Canvas',hint:'Select a named object or a point.'};
  if(document.querySelector('video,audio'))return {name:'Media',hint:'Save the current playback time.'};
  return {name:'Page',hint:'Hold a target to see its layers.'};
}
function frameStep(win) {
  try { return tools.cleanStep(tools.controller(win)?.state?.()); } catch {}
}
export function returnPoint(el) {
  const doc = el.ownerDocument, view = deck(doc);
  const slide = view && { kind: view.kind, at: view.at };
  const step = doc !== document ? frameStep(doc.defaultView) : undefined;
  const image = face(el), title = slideTitle(el);
  if (slide || step || image || title) return { slide, step, image, title };
}
async function restoreControls(raw, active) {
  const replay = cleanReplay(raw);
  for (const step of replay?.steps || []) {
    // Switches, toggles, radio buttons and arbitrary openers may change
    // persisted data. Never replay those in the reviewer's live tab.
    if (!active() || !['tab','details'].includes(step.kind)) break;
    const matches = controls.matches(step);
    if (matches.length !== 1) break;
    const c = matches[0];
    if (c.state() === step.on) continue;
    if (step.kind === 'tab') {
      const id = c.el.getAttribute('aria-controls');
      if (!id || document.getElementById(id)?.getAttribute('role') !== 'tabpanel') break;
    }
    c.el.click();
    if (!await waitFor(() => c.state() === step.on, active, 500)) break;
  }
}
async function restoreStep(win, raw, active) {
  const step = tools.cleanStep(raw);
  if (!step || !active()) return false;
  const matches = () => equal(step, frameStep(win));
  if (matches()) return true;
  // Restoring the host can start a lazy iframe's asset and GPU warm-up.
  // Wait for a camera deck to finish that work before starting the actual
  // navigation deadline. A second jump or closing the Inbox cancels both.
  const camera = Number.isInteger(step.slide) && Number.isInteger(step.x) && Number.isInteger(step.y);
  const view = await waitFor(() => {
    const current=tools.controller(win);
    if(current!==win.__SHOW_AND_TELL__?.view && current?.kind==='Camera deck' && !current.ready())return;
    return current;
  },active,camera?7000:1000);
  if (typeof view?.restore !== 'function') return false;
  let running=true;
  try {
    const restore=view===win.__SHOW_AND_TELL__?.view ? view.restore({...step}) : view.restore({...step},()=>running && active());
    await Promise.race([Promise.resolve(restore),sleep(2700)]);
  } finally {running=false;}
  return waitFor(matches, active, 700);
}
export async function restoreCamera(note, active) {
  const win=note.targetElement?.ownerDocument?.defaultView;
  const step=note.reviewContext?.returnPoint?.step||note.reviewContext?.view?.step;
  if(!win||!Number.isInteger(step?.slide)||!Number.isInteger(step.x)||!Number.isInteger(step.y))return;
  try{return await restoreStep(win,step,active);}catch{return false;}
}
const validSlide = s => Array.isArray(s?.at) && s.at.length <= 3 && s.at.every(x => Number.isInteger(x) && x >= -1 && x <= 10000);
let release = () => {};
function holdMotion(el, motion) {
  const effects = [];
  for (let n = el; n; n = n.parentElement || n.getRootNode()?.host)
    for (const a of n.getAnimations?.() || []) effects.push([a,a.playbackRate]);
  const ok = tools.position(el, motion, true);
  release = () => {
    for (const [a,rate] of effects) if (a.playbackRate === 0) a.playbackRate = rate;
    release = () => {};
  };
  if (!ok) release();
  else setTimeout(release, 2500);
  return ok;
}

export async function returnToNote(a, active, local) {
  release();
  const context = local && a.reviewContext;
  const view = cleanView(context?.view), wanted = context?.returnPoint;
  const game = cleanGame(a.game);
  if (game && !belongsToStop(a) && (!local || !await restoreStop(game)))
    return { issue: 'The game can’t restore this stop. The original note is safe.' };
  if (view?.step && !await restoreStep(window, view.step, active)) return { issue: 'The saved view is unavailable.' };
  if (!active()) return {};
  if (context?.replay && !view?.step && (!visible(lookup(a)) || view?.on && !view.on.includes(tools.read(lookup(a)).on)))
    await restoreControls(context.replay, active);
  if (!active()) return {};
  if (a.playhead) {
    const at = placeOf(a);
    const result = at && await seekMoment(at.time, { playhead: at, wait: 1800 });
    if (!result?.ok || result.unsettled) return { issue: 'Couldn’t confirm the saved frame. Check the time or choose a new target.' };
  }
  if (!active()) return {};
  if (view?.scroll) tools.scrollTo(view.scroll, false);
  const region = cleanBox(a.box);
  if (region && !region.of && /^region [0-9]+×[0-9]+$/.test(a.elementPath)) {
    if (region.y < scrollY || region.y + region.height > scrollY + innerHeight)
      window.scrollTo({top:Math.max(0, region.y + (region.height - innerHeight) / 2), behavior:'instant'});
    return { el:document.documentElement, hint:'Saved page coordinates only. Check the layout.' };
  }
  const initial = await waitFor(() => lookup(a), active);
  if (!initial) return { issue: 'The original target is missing. Your feedback is still in the inbox.' };
  if (initial && wanted?.step && (initial.ownerDocument === document ||
    !await restoreStep(initial.ownerDocument.defaultView, wanted.step, active))) return { issue: 'Reopen the embedded view and try again.' };
  if (initial && active() && wanted?.slide) {
    const s = wanted.slide, doc = initial.ownerDocument;
    const here = deck(doc);
    if (!validSlide(s) || here?.kind !== s.kind) return { issue: 'The presentation has changed. Check the saved slide.' };
    if (!equal(here.at,s.at)) {
      if (here.go && here.at.length === s.at.length) here.go(s.at);
      if (!here.go || !await waitFor(() => equal(deck(doc)?.at,s.at),active))
        return { issue: 'Open the original slide to find this note.' };
    }
  }
  const el = await waitFor(() => {
    const n = lookup(a);
    if (wanted?.title && wanted.title !== slideTitle(n)) return;
    if (!visible(n) || wanted?.image && wanted.image !== face(n)) return;
    if (view?.target && !a.edit && !a.copy && !view.target.includes(tools.read(n).target)) return;
    return n;
  }, active);
  if (!el) {
    if (visible(initial) && view?.target && !view.target.includes(tools.read(initial).target))
      return {issue:'Possible match. The content has changed. Check the saved location before reattaching.'};
    return { issue: 'The original target isn’t visible here. Your feedback is still in the inbox.' };
  }
  if (!groupMatches(a,el)) return {issue:'Several records may match, or the original changed. Check the saved location and reattach to confirm.'};
  const r = pageRect(el);
  if (r.bottom <= 0 || r.right <= 0 || r.top >= innerHeight || r.left >= innerWidth || !view?.scroll)
    el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
  if (partOf(a) && !await waitFor(() => partPlace(el,partOf(a)), active, 2300))
    return { issue: 'The object isn’t visible from this view. Try the original camera angle.' };
  if (!active()) return {};
  const held = view?.motion && holdMotion(el,view.motion);
  const confirmed=!!(view?.target && (partOf(a) || wanted?.image || wanted?.title || view.step || a.playhead || context?.group));
  const comparison=a.three && compareObjects(a.three,objectSample(el,a.three));
  return { el, confirmed, hint:comparison || (held ? 'Animation held briefly at your note.' : held === false ? 'Target found. Check the animation timing.' :
    !partOf(a) && el.localName === 'canvas' ? 'Canvas position only. Drag a region for more detail.' : '') };
}
