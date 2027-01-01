import { externalAt, externalFrames } from './frames.js';
import { listenOn } from '../listen.js';
import { hull } from './outline.js';
import { hasParts, partsAt, partPlace } from '../surface.js';
import { holdTarget } from '../motion.js';
import { pointIn } from '../picture.js';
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
 *   Tab, Shift+Tab, or Alt and the wheel: the next thing under a resting pointer,
 *                           and a click there is about that one
 *
 * A finger's drag scrolls, as it always does. A click made by a script is the
 * page's own business and is let through.
 */
import { CHROME, inChrome, isElement } from './hooks.js';
import { onLetter } from './target.js';
import { pictureUnder } from '../picture.js';
import { spotAt } from '../point.js';
import { pagePoint, pageRect, watchFrames } from '../selector.js';

const FAR = 6, NOTCH = 30, REPEAT = 90;
const REST = ['mousedown', 'mouseup', 'dblclick', 'touchstart', 'touchend'];

export function createPicker({ active, yields, onElement, onWords, onBox, onDraw, onHover, layersFor = () => null }) {
  let lens, timer;
  function dismissLens(){clearTimeout(timer);lens?.remove();lens=null;}
  function magnify(p){
    if(press!==p||p.moved||!active()||!p.el||p.el.closest('input,textarea,select,[contenteditable],[data-private],[data-show-and-tell-private]'))return;
    const el=p.el, target=p.spot.objects[0]?.label||el.getAttribute('aria-label')||el.localName;
    lens=document.createElement('div');lens.dataset.satChrome='';
    lens.style.cssText='pointer-events:none;position:fixed;z-index:2147483646;width:136px;overflow:hidden;background:#1d1a2f;color:#fff4e1;box-shadow:0 3px 14px #0004;font:500 13px/1.4 system-ui;border-radius:16px;text-align:center;padding:6px';
    lens.style.left=Math.max(6,Math.min(innerWidth-154,p.x-74))+'px';
    lens.style.top=(p.y>155?p.y-148:p.y+35)+'px';
    const src=p.spot.points.get(el);
    const part=p.spot.objects[0]?.three;
    if(part){
      // WebGL may discard its pixels at the end of every frame. Show the
      // projected outline and press together without redrawing the scene.
      const box=partPlace(el,part,true);
      if(box?.points?.length){
        const svg=name=>document.createElementNS('http://www.w3.org/2000/svg',name);
        const plot=svg('svg'),shape=svg('polygon'),dot=svg('circle');
        const scale=Math.min(122/box.width,56/box.height);
        const dx=68-scale*(box.left+box.width/2),dy=34-scale*(box.top+box.height/2);
        plot.style.cssText='display:block;position:static;width:136px;height:68px;background:#332c47;border-radius:10px';
        plot.setAttribute('viewBox','0 0 136 68');
        shape.setAttribute('points',hull(box.points.map(q=>({x:q.x*scale+dx,y:q.y*scale+dy}))));
        shape.setAttribute('fill','#634b5b');shape.setAttribute('stroke','#ff956e');shape.setAttribute('stroke-width','2');
        dot.setAttribute('cx',p.x*scale+dx);dot.setAttribute('cy',p.y*scale+dy);
        dot.setAttribute('r','4');dot.setAttribute('fill','white');
        plot.append(shape,dot);lens.append(plot);
      }
    }else if(['img','canvas','video'].includes(el.localName)&&src?.source&&src.x>=0&&src.x<=100&&src.y>=0&&src.y<=100){
      const c=document.createElement('canvas');c.width=272;c.height=144;
      c.style.cssText='position:static;display:block;width:136px;height:72px;border-radius:10px';
      const g=c.getContext('2d'),{width,height}=src.source;
      const rect=el.getBoundingClientRect();
      const x=rect.left+src.display.x*rect.width/100,y=rect.top+src.display.y*rect.height/100;
      const across=pointIn(el,x+1,y),down=pointIn(el,x,y+1);
      if(across&&down)try{
        const sx=Math.hypot((across.x-src.x)*width,(across.y-src.y)*height)/100;
        const sy=Math.hypot((down.x-src.x)*width,(down.y-src.y)*height)/100;
        g.drawImage(el,src.x*width/100-34*sx,src.y*height/100-18*sy,68*sx,36*sy,0,0,272,144);
        if(el.localName==='canvas' && !g.getImageData(0,0,272,144).data.some((value,i)=>i%4!==3&&value>0))throw Error();
        g.strokeStyle='#ff592e';g.lineWidth=3;g.strokeRect(129,65,14,14);lens.append(c);
      }catch{}
    }
    const label=document.createElement('div');
    label.textContent=target.slice(0,42);label.style.cssText='white-space:nowrap;text-overflow:ellipsis;overflow:hidden;font-size:16px';
    lens.append(label,'Release for layers');
    document.querySelector('#sat-root')?.append(lens);
  }
  let cycle = null, wheel = { sum: 0, at: 0, turned: -Infinity };
  let press = null, refused = false, trailing = 0, hover = null, frame = 0, last = null;
  const mine = (e) => (active() || performance.now() < trailing) && !inChrome(e);
  // A path is empty once its event is over, so what `hit` needs is read first.
  const under = (e) => ({ first: e.composedPath().find(isElement), x: e.clientX, y: e.clientY, view: e.view });
  const hit = ({ first, x, y }) => externalAt(first,x,y) || pictureUnder(window.__SAT_VISIBLE_TARGET__?.(first, x, y) || first, x, y);
  const dragging = (on) => { window.__SAT_POINTER_DRAG__ = on; };
  const rectOf = (p, at) => ({ left: Math.min(p.x, at.x), top: Math.min(p.y, at.y), right: Math.max(p.x, at.x), bottom: Math.max(p.y, at.y) });

  // ---- the layers under a resting pointer ----
  /** Is the pointer still where the reviewer chose a layer? A hand moves a little as it clicks. */
  const kept = (e) => !!cycle && cycle.view === e.view && Math.hypot(e.clientX - cycle.x, e.clientY - cycle.y) <= FAR;
  /** What is there now: the page may have scrolled since the pointer moved. */
  function deepest(view, x, y) {
    let el = view?.document.elementFromPoint(x, y);
    for (let next; el?.shadowRoot && (next = el.shadowRoot.elementFromPoint(x, y)) && next !== el;) el = next;
    return isElement(el) && !el.closest(CHROME) ? el : null;
  }
  /** One layer on (1) or back (-1), round and round. False when there is nothing to choose between. */
  function turn(by) {
    if (!last || press || !active()) return false;
    if (!cycle) {
      const { x, y, view } = last, first = deepest(view, x, y), el = first && hit({ first, x, y });
      if (!isElement(el)) return false;
      const found = layersFor(el, spotAt(el, x, y), pagePoint({ view, clientX: x, clientY: y }));
      if (!found || found.list.length < 2) return false;
      cycle = { ...found, el, x, y, view };
    }
    const n = cycle.list.length;
    let at = cycle.at;
    do at = (at + by + n) % n; while (at !== cycle.at && !(cycle.list[at].canvas || cycle.list[at]).isConnected);
    cycle.at = at; hover = cycle.el;
    onHover(cycle.el, last, { rung: cycle.list[at], at, of: n });
    return true;
  }
  /** Only with Alt held, and only when there is a choice: every other turn of the wheel scrolls. */
  function wheeled(e) {
    if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || !e.deltaY || !active() || inChrome(e)) return;
    const now = performance.now(), way = Math.sign(e.deltaY);
    if (!kept(e)) { cycle = null; last = under(e); }
    if (now - wheel.at > 250 || Math.sign(wheel.sum) !== way) wheel.sum = 0;
    wheel.at = now; wheel.sum += e.deltaY * (e.deltaMode ? NOTCH : 1);
    // A trackpad sends many small turns for one movement, and more as it slows.
    if (Math.abs(wheel.sum) < NOTCH || now - wheel.turned < REPEAT) { if (cycle) e.preventDefault(); return; }
    wheel.sum = 0;
    if (turn(way)) { wheel.turned = now; e.preventDefault(); e.stopPropagation(); }
  }
  /** The page moved under the pointer, so the outline is gone and so is the choice. */
  const scrolled = () => { if (cycle) { cycle = null; setHover(null); } };

  function down(e) {
    if (press) cancel();
    refused = false;
    if (!active() || inChrome(e) || !e.isPrimary || e.button !== 0) return;
    e.stopPropagation();
    // A note with words in it is on screen: this press may not throw it away.
    if (!yields()) { refused = true; press = null; return; }
    const at = pagePoint(e), touch = e.pointerType === 'touch', el = hit(under(e));
    const choice = touch || !kept(e) || cycle.el !== el ? null : { rung: cycle.list[cycle.at], list: cycle.list, objects: cycle.objects, behind: cycle.behind };
    press = { choice, started: performance.now(), id: e.pointerId, x: at.x, y: at.y, el, spot: spotAt(el, e.clientX, e.clientY), touch, words: !touch && !e.shiftKey && onLetter(e), moved: false, doc: e.view?.document || document };
    press.spot.objects = choice ? choice.objects : partsAt(el, press.spot.points.get(el) || (hasParts(el) && pointIn(el,e.clientX,e.clientY)));
    if(touch){const p=press;timer=setTimeout(()=>magnify(p),400);}
    holdTarget(el, true, 'pointer');
    leave();
  }
  function move(e) {
    if (press && e.pointerId === press.id) {
      const at = pagePoint(e);
      if (!press.moved && Math.hypot(at.x - press.x, at.y - press.y) <= FAR) return;
      if (!press.moved) holdTarget(press.el, false, 'pointer');
      dismissLens();press.moved = true;
      if (press.touch || press.words) return;
      e.stopPropagation(); dragging(true);
      onDraw(rectOf(press, at));
      return;
    }
    if (e.pointerType === 'touch') return;
    last = active() && !inChrome(e) ? under(e) : null;
    if (last && kept(e)) return;
    if (cycle) { cycle = null; setHover(null); }
    // Many moves a frame, and each look can cost a layout: once a frame, at the newest place.
    if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (!cycle) setHover(last && active() ? hit(last) : null); });
  }
  function setHover(el) { if (el === hover && !hasParts(el)) return; hover = el; onHover(el, last); }
  /** Nothing is hovered, nor will be by a look still to come. */
  function leave() { last = cycle = null; setHover(null); }
  function up(e) {
    if (refused) { trailing = performance.now() + 400; e.stopPropagation(); return; }
    if (!press || e.pointerId !== press.id) return;
    const p = press, at = pagePoint(e);
    dismissLens();press = null; dragging(false); onDraw(null); e.stopPropagation();
    trailing = performance.now() + 400; // the click that follows this press is part of it
    if (!p.moved) {
      if (p.touch && performance.now() - p.started >= 420) p.choice = { showLayers: true };
      try { if (p.el) onElement(p.el, p.spot.objects.length ? { x: p.x, y: p.y } : at, p.spot, p.choice); }
      finally { holdTarget(p.el, false, 'pointer'); }
      return;
    }
    if (p.touch) return;
    if (!p.words) { const r = rectOf(p, at); if (r.right - r.left > FAR && r.bottom - r.top > FAR) onBox(r, p.spot); return; }
    const picked = p.doc.getSelection();
    if (picked?.rangeCount && !picked.isCollapsed) onWords(picked.getRangeAt(0).cloneRange(), picked.toString(), p.doc);
  }
  /** Forget a press that is under way. Returns whether there was one. */
  function cancel() {
    const was = !!press;
    if (press) holdTarget(press.el, false, 'pointer');
    dismissLens();press = null; dragging(false); onDraw(null);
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
    if (e.detail !== 0 || e.pointerType || !active()) return;
    // Enter or Space on what has focus. An earlier mouse press must not delay a keyboard click.
    const el = e.composedPath().find(isElement), r = pageRect(el);
    if (yields()) onElement(el, { x: r.left + r.width / 2, y: r.top + r.height / 2 });
  }
  const still = (e) => { if (active() && !inChrome(e) && !press?.words) e.preventDefault(); };
  const gone = (e) => { if (!e.relatedTarget) leave(); };

  function preventTouchMenu(e) { if (press?.touch && !press.moved && active()) e.preventDefault(); }
  function listenTo(doc) {
    const on = [['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', cancel], ['contextmenu', preventTouchMenu], ['click', click], ['dragstart', still], ['selectstart', still], ['mouseout', gone], ...REST.map((t) => [t, rest])];
    for (const [t, fn] of on) listenOn(doc, t, fn, { capture: true, passive: t.startsWith('touch') });
    return () => { for (const [t, fn] of on) doc.removeEventListener(t, fn, true); };
  }
  let releaseFrames;
  function frames(on) {
    if (!!releaseFrames === on) return;
    if (!on) { releaseFrames(); releaseFrames = null; return; }
    const turns = (doc) => {
      doc.addEventListener('wheel', wheeled, { capture: true, passive: false });
      doc.addEventListener('scroll', scrolled, { capture: true, passive: true });
      return () => { doc.removeEventListener('wheel', wheeled, true); doc.removeEventListener('scroll', scrolled, true); };
    };
    const undo = [externalFrames(document), watchFrames(externalFrames), turns(document), watchFrames(turns)];
    releaseFrames = () => { for (const u of undo) u(); };
  }
  // Moving focus into an embedded document blurs its parent during
  // pointerdown. Only cancel when the page itself leaves the foreground.
  const hidden = () => { if (document.hidden) cancel(); };
  document.addEventListener('visibilitychange', hidden);
  const stop = [listenTo(document), watchFrames(listenTo), () => document.removeEventListener('visibilitychange', hidden)];
  return { frames, cancel, turn, clear: leave, get drawing() { return !!press; }, destroy: () => { frames(false); cancel(); for (const s of stop) s(); } };
}
