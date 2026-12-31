/** Hold a page and same-origin previews, leaving the toolbar responsive. */
import { holdClocks, releaseClocks, holdTarget } from '../motion.js';
import { CHROME } from './hooks.js';

export function createPause(doc = document) {
  const rates = new Map(), clips = new Set(), clocks = new Set(), surfaces = new Set();
  let timer = 0;
  const ours = el => !!el?.closest?.(CHROME) || !!el?.getRootNode?.().host?.closest?.(CHROME);
  function hold(root) {
    if (root.defaultView?.__SAT_GAME__) return;
    holdClocks(clocks, root.defaultView);
    for (const el of root.querySelectorAll('canvas,[data-review-motion]')) {
      if (!ours(el) && !surfaces.has(el)) {
        surfaces.add(el);
        holdTarget(el, true, 'pause');
      }
    }
    for (const a of root.getAnimations?.() || []) {
      if (rates.has(a) || a.playState !== 'running' || !a.playbackRate || ours(a.effect?.target)) continue;
      try { const rate = a.playbackRate; a.playbackRate = 0; rates.set(a, rate); } catch {}
    }
    for (const v of root.querySelectorAll('video,audio')) if (!v.paused && !ours(v)) { clips.add(v); v.pause(); }
    for (const frame of root.querySelectorAll('iframe,frame')) {
      if (!ours(frame) && frame.contentDocument) hold(frame.contentDocument);
    }
  }
  function release() {
    for (const [a, rate] of rates) { try { if (a.playbackRate === 0) a.playbackRate = rate; } catch {} }
    for (const v of clips) if (v.isConnected && v.paused) Promise.resolve(v.play()).catch(() => {});
    for (const el of surfaces) holdTarget(el, false, 'pause');
    releaseClocks(clocks);
    surfaces.clear(); rates.clear(); clips.clear();
  }
  return (on) => { clearInterval(timer); if (on) { hold(doc); timer = setInterval(() => hold(doc), 250); } else release(); };
}
