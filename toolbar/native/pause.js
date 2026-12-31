/**
 * Hold the page's animations and clips still, and give them back.
 *
 * Speed 0 rather than pause(), as page-hold.js does: a CSS animation paused
 * from script stops obeying the page's own play state for good. What starts
 * while it is on is held too. Movement a script draws frame by frame runs on.
 */
import { hasThree, holdThree } from '../three.js';
import { CHROME } from './hooks.js';

export function createPause(doc = document) {
  const rates = new Map(), clips = new Set();
  let timer = 0;
  const ours = (el) => !!el?.closest?.(CHROME) || !!el?.getRootNode?.().host?.closest?.(CHROME);
  const canvases = new Set();
  function scenes(root) {
    for (const canvas of root.querySelectorAll('canvas')) {
      if (!ours(canvas) && hasThree(canvas) && !canvases.has(canvas)) {
        canvases.add(canvas);
        holdThree(canvas, true, 'pause');
      }
    }
    for (const frame of root.querySelectorAll('iframe,frame')) {
      if (frame.contentDocument) scenes(frame.contentDocument);
    }
  }
  function hold() {
    scenes(doc);
    for (const a of doc.getAnimations()) {
      if (rates.has(a) || a.playState !== 'running' || !a.playbackRate || ours(a.effect?.target)) continue;
      rates.set(a, a.playbackRate); a.playbackRate = 0;
    }
    for (const v of doc.querySelectorAll('video,audio')) if (!v.paused && !ours(v)) { clips.add(v); v.pause(); }
  }
  function release() {
    for (const [a, rate] of rates) { try { if (a.playbackRate === 0) a.playbackRate = rate; } catch { /* gone */ } }
    for (const v of clips) if (v.isConnected && v.paused) Promise.resolve(v.play()).catch(() => {});
    for (const el of canvases) holdThree(el, false, 'pause');
    canvases.clear(); rates.clear(); clips.clear();
  }
  return (on) => { clearInterval(timer); if (on) { hold(); timer = setInterval(hold, 250); } else release(); };
}
