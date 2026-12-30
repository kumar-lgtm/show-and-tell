/**
 * Pointing at the page.
 *
 * While the reviewer may pick (flow.js canPick), a press on the page belongs to
 * the review: it does not follow a link, press a button or close a menu. It is
 * heard on `document` in the capture phase and stopped there, so our own layers
 * on window and document (the film's clock, open panels) still hear it and the
 * page's components do not. The rest of the time nothing here touches an event.
 *
 *   a click or a tap        the element under it
 *   a drag that starts      on a letter: those words
 *                           anywhere else, or with Shift: a box
 *   Enter on a focused link or button: that element, for a keyboard
 *
 * A finger's drag scrolls, as it always does. A click made by a script is the
 * page's own business and is let through.
 */
import { inChrome, isElement } from './hooks.js';
import { onLetter } from './target.js';
import { pagePoint, pageRect, watchFrames } from '../selector.js';

const FAR = 6;
const REST = ['mousedown', 'mouseup', 'dblclick', 'touchstart', 'touchend'];

export function createPicker({ active, yields, onElement, onWords, onBox, onDraw, onHover }) {
  let press = null, refused = false, trailing = 0, hover = null, frame = 0, last = null;
  const mine = (e) => (active() || performance.now() < trailing) && !inChrome(e);
  const hit = (e) => {
    const first = e.composedPath().find(isElement);
    return window.__SAT_VISIBLE_TARGET__?.(first, e.clientX, e.clientY) || first;
  };
  const dragging = (on) => { window.__SAT_POINTER_DRAG__ = on; };
  const rectOf = (p, at) => ({ left: Math.min(p.x, at.x), top: Math.min(p.y, at.y), right: Math.max(p.x, at.x), bottom: Math.max(p.y, at.y) });

  function down(e) {
    refused = false;
    if (!active() || inChrome(e) || !e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    // A note with words in it is on screen: this press may not throw it away.
    if (!yields()) { refused = true; press = null; return; }
    const at = pagePoint(e), touch = e.pointerType === 'touch';
    press = { id: e.pointerId, x: at.x, y: at.y, el: hit(e), touch, words: !touch && !e.shiftKey && onLetter(e), moved: false, doc: e.view?.document || document };
    setHover(null);
  }
  function move(e) {
    if (press && e.pointerId === press.id) {
      const at = pagePoint(e);
      if (!press.moved && Math.hypot(at.x - press.x, at.y - press.y) <= FAR) return;
      press.moved = true;
      if (press.touch || press.words) return;
      e.stopPropagation(); dragging(true);
      onDraw(rectOf(press, at));
      return;
    }
    if (e.pointerType === 'touch') return;
    last = active() && !inChrome(e) ? hit(e) : null;
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; setHover(last); });
  }
  function setHover(el) { if (el === hover) return; hover = el; onHover(el); }
  function up(e) {
    if (refused) { trailing = performance.now() + 400; e.stopPropagation(); return; }
    if (!press || e.pointerId !== press.id) return;
    const p = press, at = pagePoint(e);
    cancel(); e.stopPropagation();
    trailing = performance.now() + 400; // the click that follows this press is part of it
    if (!p.moved) { if (p.el) onElement(p.el, at); return; }
    if (p.touch) return;
    if (!p.words) { const r = rectOf(p, at); if (r.right - r.left > FAR && r.bottom - r.top > FAR) onBox(r); return; }
    const picked = p.doc.getSelection();
    if (picked?.rangeCount && !picked.isCollapsed) onWords(picked.getRangeAt(0).cloneRange(), picked.toString(), p.doc);
  }
  /** Forget a press that is under way. Returns whether there was one. */
  function cancel() {
    const was = !!press;
    press = null; dragging(false); onDraw(null);
    return was;
  }
  function rest(e) {
    if (!mine(e) || (e.button > 0)) return;
    e.stopPropagation();
    // Keeps focus where it is, and starts no selection unless words were meant.
    if (e.type === 'mousedown' && !press?.words) e.preventDefault();
  }
  function click(e) {
    if (!e.isTrusted || !mine(e) || e.button > 0) return;
    e.preventDefault(); e.stopPropagation();
    if (e.detail !== 0 || e.pointerType === 'touch' || performance.now() < trailing || !active()) return;
    // No press before it: Enter or Space on what has focus.
    const el = e.composedPath().find(isElement), r = pageRect(el);
    if (yields()) onElement(el, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
  }
  const still = (e) => { if (active() && !inChrome(e) && !press?.words) e.preventDefault(); };
  const gone = (e) => { if (!e.relatedTarget) setHover(null); };

  function listen(doc) {
    const on = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel], ['click', click], ['dragstart', still], ['selectstart', still], ['mouseout', gone], ...REST.map((t) => [t, rest])];
    for (const [t, fn] of on) doc.addEventListener(t, fn, { capture: true, passive: t.startsWith('touch') });
    return () => { for (const [t, fn] of on) doc.removeEventListener(t, fn, true); };
  }
  const stop = [listen(document), watchFrames(listen)];
  return { cancel, clear: () => { last = null; setHover(null); }, get drawing() { return !!press; }, destroy: () => { cancel(); for (const s of stop) s(); } };
}
