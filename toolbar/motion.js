// Library clocks are shared. A comment and Pause animations can overlap.
// Restore only clocks this review stopped and only after their last owner leaves.
import { holdThree } from './three.js';
const leases = new WeakMap(), targets = new WeakMap();

function take(owner, clock, stopped, stop, start) {
  if (!clock || owner.has(clock)) return;
  let lease = leases.get(clock);
  if (!lease) {
    if (stopped()) return;
    stop();
    lease = { count: 0, restore: () => { if (stopped()) start(); } };
    leases.set(clock, lease);
  }
  lease.count++;
  owner.add(clock);
}
export function releaseClocks(owner) {
  for (const clock of owner) {
    const lease = leases.get(clock);
    if (lease && --lease.count === 0) {
      leases.delete(clock);
      try { lease.restore(); } catch { /* the project unmounted */ }
    }
  }
  owner.clear();
}
export function holdClocks(owner, w, target) {
  if (!w || w.__SAT_GAME__ || w.__SHOW_AND_TELL__?.timeline || w.__player) return;
  try {
    const api = w.__SHOW_AND_TELL__?.gsap || w.gsap;
    const root = api?.globalTimeline;
    if (root) {
      const hold = c => take(owner, c, () => c.paused(), () => c.paused(true), () => c.paused(false));
      if (!target) hold(root);
      else {
        const nodes = [];
        for (let n=target; n && n !== w.document.body; n=n.parentElement || n.getRootNode?.().host) nodes.push(n);
        for (const tween of api.getTweensOf(nodes)) {
          let top = tween;
          while (top.parent && top.parent !== root) top = top.parent;
          if (top.parent === root && (leases.has(top) || tween.isActive())) hold(top);
        }
      }
    }
  } catch { /* optional or disposed library */ }
  try {
    const lenis = w.__SHOW_AND_TELL__?.lenis || w.lenis;
    // Leave native scrolling available for ordinary comments. Stop a smooth
    // glide only while it is in flight or the user explicitly chose Pause.
    if (lenis && !lenis.isLocked && typeof lenis.isStopped === 'boolean' &&
        (!target || lenis.isScrolling === 'smooth' || leases.has(lenis))) {
      take(owner, lenis, () => lenis.isStopped, () => lenis.stop(), () => lenis.start());
    }
  } catch { /* optional or disposed library */ }
}

export function holdTarget(el, on, reason='comment') {
  if (!el) return;
  let item = targets.get(el);
  if (on) {
    if (!item) targets.set(el, item = { reasons:new Set(), clocks:new Set() });
    if (item.reasons.has(reason)) return;
    item.reasons.add(reason);
    if (reason !== 'pause') holdClocks(item.clocks, el.ownerDocument?.defaultView, el);
    if (item.reasons.size > 1) return;
  } else {
    if (!item?.reasons.delete(reason)) return;
    if (!item.reasons.size || (item.reasons.size===1 && item.reasons.has('pause'))) releaseClocks(item.clocks);
    if (item.reasons.size) return;
    targets.delete(el);
  }
  if (el.localName === 'canvas' || typeof el.showAndTellPause === 'function') {
    holdThree(el, on, 'review');
    // The project's explicit hook owns its clock if supplied.
    if (!el.showAndTellPause) el.ownerDocument?.defaultView?.__SAT_DRAW__?.hold(el,on);
  }
}
