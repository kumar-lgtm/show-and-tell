/**
 * The comment box: a new note, one of mine to reword, or somebody else's to read.
 *
 * A press lands on the smallest thing under it, and the reviewer often meant
 * the card around it. Select parent and Select child (Alt with the up and down
 * arrows) move the note out and back in without leaving the text: the outline
 * follows, a screen reader hears the new target, and coming back in returns to
 * the very element that was pressed, not the parent's first child.
 *
 * The target's name opens a list of everything under the press (layers.js), for
 * what is behind the front layer or several steps out. It opens inside the box,
 * so it is never cut off, and pointing at a row outlines it on the page.
 *
 * Words are never dropped. Esc puts them by (note-draft.js), a save the server
 * refuses leaves them in the field with the reason, and a press elsewhere on
 * the page is refused while there are any.
 */
import { finishSingle } from '../keyboard.js';
import { watchEditor } from './placement.js';
import { objectSample } from '../object-check.js';
import { restoreCamera } from '../return.js';
import { timeline,playhead,seekMoment,pointedPlayhead } from '../playhead.js';
import { describeView } from '../view-summary.js';
import { saveWriting } from '../note-draft.js';
import { h, ICON } from './dom.js';
import { HOOK, POPUP } from './hooks.js';
import { layersAt, withParts } from './layers.js';
import { titleOf } from './title.js';
import { elementTarget, hintOf, ladder, startOn } from './target.js';
import { failMessage } from '../ui.js';
import { onPage, pageRect } from '../selector.js';

import { fieldsOf, partOf, partsAt, partPlace, hasParts } from '../surface.js';
import { holdTarget } from '../motion.js';

// The DOM remains the element to inspect for selectors, frames and context.
const node = (rung) => partOf(rung) ? rung.canvas : rung;
const present = (rung) => onPage(node(rung));
const rectOf = (el, part) => (part && partPlace(el, part, true)) || pageRect(el);
function targetOf(rung, at) {
  const target = elementTarget(node(rung), at);
  if (!partOf(rung)) return target;
  return { ...target, label: rung.label, element: rung.label, ...fieldsOf(rung) };
}

const GAP = 10, EDGE = 12;
const CHEVRON = ICON.narrower.replace(/<path[^>]*>/, '<path d="M7 10l5 5 5-5"/>');
/** Beside the target, clear of it when there is room, and always whole on screen. */
export function placeBeside(r, size, view) {
  const x = (v) => Math.max(EDGE, Math.min(v, view.width - size.width - EDGE)), y = (v) => Math.max(EDGE, Math.min(v, view.height - size.height - EDGE));
  if (r.bottom + GAP + size.height <= view.height - EDGE) return { left: x(r.left), top: Math.max(EDGE, r.bottom + GAP) };
  if (r.top - GAP - size.height >= EDGE) return { left: x(r.left), top: r.top - GAP - size.height };
  if (r.right + GAP + size.width <= view.width - EDGE) return { left: r.right + GAP, top: y(r.top) };
  if (r.left - GAP - size.width >= EDGE) return { left: r.left - GAP - size.width, top: y(r.top) };
  return null;
}

export function createComposer({ root, flow, outline, contextFor = () => null, page = () => '', onAdd, onMove, onSave, onDelete, onInbox, onTarget, rememberPress, say = () => {} }) {
  let now = null; // what the box on screen is about

  const draftOf = (about, editing) => window.__SAT_NOTE_DRAFT__?.(about, editing) ?? (editing ? about.comment : '');
  /** What was on the page as the target was chosen: read then, not at Add. */
  const aim = (t) => {
    if(t.three&&contextFor){
      const size=objectSample(t.targetElement,t.three);
      if(size)t={...t,three:{...t.three,...size}};
    }
    const reviewContext = t.targetElement && contextFor(t.targetElement); return { ...t, url: location.href, page: page(), ...(reviewContext ? { reviewContext } : {}) }; };

  function close() {
    if (!now) return false;
    if (now.orbiting) flow.set({usePage:false,paused:now.wasPaused});
    if (now.held) holdTarget(now.held, false);
    if (!now.move && now.field) saveWriting(now.about, now.editing, null);
    now.layout?.stop(); now.box.remove(); outline.clear('target'); outline.clear('preview'); now = null;
    flow.set({ composing: false });
    finishSingle();
    return true;
  }
  const words = () => now?.field?.value.trim() || '';
  const changed = () => !now?.move && !!words() && !(now.editing && words() === String(now.about.comment || '').trim());
  /** May something else take the comment box's place? Closes it if so. */
  function yields() {
    if (!now) return true;
    if (changed()) { say('Finish or cancel the note first.'); requestAnimationFrame(() => now?.field.focus({ preventScroll: true })); return false; }
    return close();
  }

  function visibleAt(el, snap) {
    if(!snap)return false;
    if(el && (!el.getClientRects().length || el.checkVisibility?.({opacityProperty:true,visibilityProperty:true}) === false))return false;
    return !(snap.within||[]).some(c=>c.start>snap.time || c.end<=snap.time);
  }
  function draw() {
    const { about, steps, scrolled } = now, { rects, drawn, targetElement } = now.over || about;
    if (targetElement && partOf(about)) outline.object('target', targetElement, partOf(about));
    else if (rects) outline.show('target', 'words', () => rects.map((r) => ({ ...r, top: r.top - (scrollY - scrolled) })));
    else if (drawn) outline.show('target', 'box', () => [{ left: drawn.x, top: drawn.y - scrollY, width: drawn.width, height: drawn.height }]);
    else if (targetElement) outline.element('target', 'target', targetElement);
    else outline.clear('target');
    now.box.toggleAttribute('data-surface',!!partOf(about) || targetElement?.localName === 'canvas');
    const orbit = now.box.querySelector('.sat-orbit');
    if (orbit) orbit.hidden = !about.three || !!window.__SAT_GAME__;
    now.what.textContent = about.label || about.element || 'This page';
    now.what.title = now.what.textContent;
    const summary=now.box.querySelector('.sat-context');
    summary.textContent=describeView(about);
    summary.hidden=!summary.textContent;
    const options=now.box.querySelector('.sat-focus');
    options.replaceChildren();
    if(about.three&&!now.editing&&now.field){
      const t=about.three;
      for(const focus of ['object','material','texture']){
        if(focus!=='object'&&!t[focus])continue;
        const button=h('button',{type:'button','aria-pressed':String((t.focus||'object')===focus),
          title:t[focus]||'Whole object',onclick:()=>{
            if(focus==='object')delete t.focus;else t.focus=focus;
            for(const b of options.children)b.setAttribute('aria-pressed',String(b===button));
            summary.textContent=describeView(about)+(t.focus?' · '+t[t.focus]:'');
            now.field.focus({preventScroll:true});
          }},focus[0].toUpperCase()+focus.slice(1));
        options.append(button);
      }
    }else if(now.field&&!now.editing&&!now.move&&!now.over){
      const clock=timeline(), fps=clock?.fps?.();
      const known=Number.isFinite(fps)&&fps>=1&&fps<=240;
      const rate=known?fps:10;
      if(clock&&Number.isFinite(clock.time())&&clock.source!=='media'){
        const when=t=>Number(t.toFixed(3))+' s';
        const out=h('span',{},when(clock.time()));
        const current=now;
        const shift=async direction=>{
          if(now!==current||current.busy)return;
          current.busy=true;
          try{
            const next=Math.max(0, known ? (Math.floor(clock.time()*rate+rate*.0005)+direction)/rate : clock.time()+direction/rate);
            const result=await seekMoment(next,{wait:0});
            if(current!==now)return;
            const snap=playhead(targetElement);
            if(!result.ok||result.unsettled||!snap||Math.abs(next-snap.time)>.51/rate||!visibleAt(targetElement,snap)){
              why('This frame or layer is unavailable. Choose another frame.');current.badFrame=true;ready();return;
            }
            why('');current.badFrame=false;ready();
            about.playhead=snap;
            if(contextFor&&targetElement)about.reviewContext=contextFor(targetElement);
            out.textContent=when(snap.time);
            summary.textContent=describeView(about);summary.hidden=!summary.textContent;
          }catch{if(current===now){why('Could not step this timeline.');current.badFrame=true;ready();}}
          finally{current.busy=false;}
        };
        options.append(h('button',{type:'button',onclick:()=>shift(-1)},known?'Previous frame':'−0.1 s'),out,h('button',{type:'button',onclick:()=>shift(1)},known?'Next frame':'+0.1 s'));
      }
    }
    options.hidden=!options.childElementCount;
    now.layout?.update();
    now.pick?.setAttribute('aria-label', `Choose target: ${now.what.textContent}`);
    if (!steps) return;
    const [out, back] = now.stepButtons, up = steps[now.at + 1], down = steps[now.at - 1];
    for (const [b, el, verb] of [[out, up, 'Select parent'], [back, down, 'Select child']]) {
      b.setAttribute('aria-disabled', String(!el));
      const to = el ? elementLabel(el) : '';
      b.setAttribute('aria-label', to ? `${verb}: ${to}` : verb);
      b.title = to ? `${verb}: ${to}` : verb;
    }
  }
  const elementLabel = (el) => partOf(el) ? el.label : elementTarget(el, now.place).label;

  function step(by) {
    if (!now?.steps) return;
    // The page may have drawn itself again under the box: only what is still there.
    let to = now.at + by;
    while (now.steps[to] && !present(now.steps[to])) to += by;
    const el = now.steps[to];
    if (!el) { now.status.textContent = by > 0 ? 'This is the whole page.' : 'This is the element you pressed.'; return; }
    aimAt(to);
  }
  /** The note is about this rung now, with the words so far. */
  function aimAt(to) {
    const el = now.steps[to];
    unlist();
    now.at = to;
    const at = placeNow();
    if (now.held !== node(el)) {
      holdTarget(node(el), true);
      holdTarget(now.held, false);
      now.held = node(el);
    }
    if (!now.move) saveWriting(now.about,false,null);
    const stepped = now.about.playhead || now.badFrame;
    now.about = aim(targetOf(el, at));
    if(stepped){
      const snap=playhead(node(el));
      now.badFrame=!visibleAt(node(el),snap);
      if(!now.badFrame)now.about.playhead=snap;
      why(now.badFrame?'This layer is unavailable here. Choose another frame.':'');
    }
    if (!now.move) saveWriting(now.about,false,now.field.value);
    onTarget?.(node(el), at);
    // The draft follows the target, so Esc and a click there find these words again.
    const had = !now.move && draftOf(now.about, false);
    if (had && had !== now.field.value) now.field.value = [now.field.value.trim(), had].filter(Boolean).join('\n\n');
    draw(); ready();
    now.status.textContent = `Now on ${now.about.label}. ${to + 1} of ${now.steps.length}.`;
  }

  // Stay over the original press when the page or a frame has scrolled.
  function placeNow() {
    const { pressed, first, anchor, place } = now;
    if (!anchor || !present(pressed[first])) return place;
    const r = pageRect(node(pressed[first]));
    return { x: place.x + r.left - anchor.left, y: place.y + r.top - anchor.top };
  }

  // ---- the list of targets ----
  function preview(el) {
    if (now.previewed === el) return;
    now.previewed = el;
    if (partOf(el)) outline.object('preview', el.canvas, partOf(el), titleOf(el));
    else if (el) outline.element('preview', 'box', el, titleOf(el)); else outline.clear('preview');
  }
  function unlist() {
    if (!now?.list) return;
    const { list: open, pick } = now, had = open.contains(document.activeElement);
    now.list = null; preview(null); open.remove();
    pick.setAttribute('aria-expanded', 'false');
    now.box.style.top = now.top;
    now.box.style.left = now.left;
    if (had) pick.focus({ preventScroll: true });
  }
  function choose(el) {
    const same = el === now.steps[now.at];
    if (same || !present(el)) unlist();
    if (same) { now.field.focus({ preventScroll: true }); return; }
    if (!present(el)) { now.status.textContent = 'That is no longer on the page.'; return; }
    // Something behind has its own way out; back on the one pressed, so does that.
    const canvas = node(el);
    now.steps = [now.steps, now.pressed].find((s) => s.includes(el)) ||
      [...(now.behind.get(canvas) || []), ...ladder(canvas)];
    aimAt(now.steps.indexOf(el));
    now.field.focus({ preventScroll: true });
  }
  function footprint(rung) {
    const r = rectOf(node(rung), partOf(rung));
    const pct = x => Math.min(100, Math.max(0,x*100)) + '%';
    const dot = h('i');
    Object.assign(dot.style, {left:pct(r.left/innerWidth), top:pct(r.top/innerHeight),
      width:pct(r.width/innerWidth), height:pct(r.height/innerHeight)});
    return h('b',{class:'sat-footprint','aria-hidden':'true'},dot);
  }
  function list() {
    if (now.list) { unlist(); return; }
    // Reuse the choices when moving back and forth on the same draft.
    now.layers ??= withParts(layersAt(now.pressed.slice(now.pressed[now.first]?.matches?.('button,a[href],[role=button],[role=tab],[role=option]') ? 0 : now.first).filter((rung) => !partOf(rung)), placeNow()), now.objects,
      (el) => {
        // A caption can sit over a model. Only inspect obscured canvases
        // when the reviewer actually asks for the other layers.
        if (!hasParts(el)) return [];
        if (!now.points?.has(el)) onTarget?.(el, placeNow());
        const inside = partsAt(el, now.points?.get(el));
        if (inside.length) now.behind.set(el, inside);
        return inside;
      });
    const current = now.steps[now.at], all = now.layers.filter(present);
    if (!all.includes(current)) all.unshift(current);
    const rows = all.map((el) => h('button', {
      type: 'button', class: 'sat-layer', role: 'option', tabindex: el === current ? 0 : -1, 'aria-selected': String(el === current),
      onclick: () => choose(el),
      // Pointing and the arrow keys share one place in the list: what has focus is what is outlined.
      onpointermove: (e) => { e.currentTarget.focus({ preventScroll: true }); preview(el); },
      onfocus: () => preview(el),
    }, footprint(el), h('span', {}, titleOf(el)), h('small', {}, partOf(el) ? partOf(el).kind : hintOf(el))));
    now.list = h('div', {
      class: 'sat-layers', id: 'sat-layers', role: 'listbox', 'aria-label': 'What is under your click, front to back',
      onpointerleave: () => preview(null),
      onfocusout: () => preview(null),
      onkeydown: (e) => {
        const at = rows.indexOf(document.activeElement), to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: rows.length - 1 }[e.key];
        if (to === undefined || e.altKey || e.metaKey || e.ctrlKey) return;
        e.preventDefault(); rows[(to + rows.length) % rows.length].focus();
      },
    }, rows);
    now.pick.parentElement.after(now.list);
    now.pick.setAttribute('aria-expanded', 'true');
    // The box grows down: lift it when that would take it off the screen.
    now.top = now.box.style.top;
    now.left = now.box.style.left;
    const r = now.box.getBoundingClientRect(), bar = root.querySelector('.sat-shell')?.getBoundingClientRect();
    let top = Math.max(EDGE, Math.min(r.top, innerHeight - EDGE - r.height));
    // Keep the mode switch reachable while the list is expanded on a phone.
    if (bar && r.right > bar.left && r.left < bar.right && top + r.height > bar.top && top < bar.bottom) {
      if (bar.top - GAP - r.height >= EDGE) top = bar.top - GAP - r.height;
      else if (bar.bottom + GAP + r.height <= innerHeight - EDGE) top = bar.bottom + GAP;
    }
    // Leave the whole object visible while previewing its other layers.
    const rect = partOf(now.about) && partPlace(now.held, partOf(now.about), true);
    const side = rect && placeBeside(rect, r, { width: innerWidth, height: innerHeight });
    if (side && !(bar && side.left+r.width>bar.left && side.left<bar.right &&
        side.top+r.height>bar.top-GAP && side.top<bar.bottom+GAP)) {
      now.box.style.left = side.left + 'px';
      top = side.top;
    }
    if (top !== r.top) now.box.style.top = (parseFloat(now.top) + top - r.top) + 'px';
    rows[all.indexOf(current)].focus();
  }

  function ready() { now?.primary?.setAttribute('aria-disabled', String(!words()||now.badFrame)); }
  function why(text) { now.why.textContent = text; now.why.hidden = !text; }

  async function submit() {
    if (!now || now.busy || now.orbiting || now.badFrame) return;
    const comment = now.field.value.trim(), it = now;
    if (!comment) { it.field.focus(); return; }
    // Our film, game and picture layers read the open box: hand over first, close after.
    if (it.move) return work(it, () => onMove(it.about, it.move), 'save');
    if (!it.editing) { onAdd(it.about, comment); close(); return; }
    if (!changed() && !it.about.unsent) { close(); return; }
    await work(it, () => onSave(it.about, comment), 'save');
  }
  /** Closed by the agent while it was being reworded: the words can still go, as a note of their own. */
  function asNew(it) {
    saveWriting(it.about, true, null);
    const { id, clientId, status, resolution, replies, proof, verdict, shots, updatedAt, createdAt, revisedAt, stamp, comment, ...about } = it.about;
    it.about = about; it.editing = false;
    it.box.querySelector('.sat-primary').textContent = 'Add as new note';
    it.box.querySelector('.sat-delete')?.remove();
    why('This note was closed while you were writing. Add your words as a new note, or cancel.');
    it.field.focus({ preventScroll: true });
  }
  async function work(it, run, what) {
    it.busy = true; it.box.setAttribute('aria-busy', 'true'); why('');
    try { await run(); if (now === it) close(); }
    catch (e) { if (now === it && it.editing && /closed|not found/.test(e.reason || '')) asNew(it);
      else if (now === it) { why(failMessage(e.status || 0, what)); it.field?.focus({ preventScroll: true }); } else say(failMessage(e.status || 0, what)); }
    finally { it.busy = false; it.box.removeAttribute('aria-busy'); }
  }

  function discard(){
    if(!now || now.busy)return;
    const {about,field,editing,place,over}=now;
    const draft=changed()&&!now.box.querySelector('[data-keep]')?field.value:'';
    const restore=rememberPress?.();
    const moment=draft&&!editing&&(about.playhead||pointedPlayhead(about));
    close();
    if(draft)window.__SAT_REVIEW__?.offerUndo('Draft discarded',async()=>{
      if(now || about.targetElement?.isConnected === false || (about.page && about.page !== page())) throw Error();
      if(moment){
        const result=await seekMoment(moment.time,{wait:0,playhead:moment});
        if(now || !result.ok || result.unsettled)throw Error();
        about.playhead=moment;
      }
      if(!editing&&about.three){
        const restored=await restoreCamera(about,()=>!now);
        if(now || restored===false)throw Error();
      }
      if(now || (about.page&&about.page!==page()))throw Error();
      flow.set({open:true,usePage:false,arranging:false,settings:false});
      restore?.();
      open({about,place,over,as:editing?'edit':'new',recovered:true});
      now.field.value=draft;
      saveWriting(about,editing,draft);
      ready();
    });
  }
  function keys(e) {
    if (e.isComposing || e.keyCode === 229) return;
    if (e.altKey && !e.metaKey && !e.ctrlKey && now?.steps && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); step(e.key === 'ArrowUp' ? 1 : -1); return; }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey && e.target === now?.field) { e.preventDefault(); submit(); }
  }

  /**
   * @param {object} o
   * @param {object} [o.about]     a ready target (words, a box, a draft reopened) or a stored note
   * @param {Element} [o.element]  or the element pressed, with its ladder worked out here
   * @param {object} [o.choice]    the layer chosen while pointing, with the list it came from (picker.js)
   * @param {{x, y}} [o.place]     where in the window
   * @param {object} [o.over]      what to outline for a stored note: {targetElement} or {drawn}
   * @param {'new'|'edit'|'read'} [o.as]
   * @param {string} [o.reason]    why it can only be read
   */
  function open({ recovered=false, about, move, element, objects = [], points, choice = null, place = { x: innerWidth / 2, y: innerHeight / 3 }, over = null, as = 'new', by = '', reason = '' }) {
    close();
    let steps = element && as === 'new' ? ladder(element) : null;
    if (steps && !steps.length) steps.push(document.body);
    const first = steps ? startOn(steps) : 0, pressed = steps, behind = choice?.behind || new Map();
    let at = first;
    if (steps) {
      steps.unshift(...objects);
      const chosen = choice?.rung && present(choice.rung) ? choice.rung : null;
      if (chosen) {
        const canvas = node(chosen);
        if (!steps.includes(chosen)) steps = [...(behind.get(canvas) || []), ...ladder(canvas)];
        at = steps.indexOf(chosen);
        onTarget?.(canvas, place);
      }
      about = targetOf(steps[at], place);
    }
    const held = about.targetElement || over?.targetElement;
    if (held) holdTarget(held, true);
    if (as === 'new' && !recovered) about = aim(about);
    const editing = as === 'edit', reading = as === 'read';

    const what = h('span', { class: 'sat-what', id: 'sat-what' });
    const pick = steps && steps.length > 1 ? h('button', { type: 'button', class: 'sat-pick', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-controls': 'sat-layers', onclick: list, onkeydown: (e) => { if (e.key === 'ArrowDown' && !e.altKey && !now.list) { e.preventDefault(); list(); } } }, what, h('span', { class: 'sat-chevron', svg: CHEVRON })) : null;
    const status = h('span', { class: 'sat-sr', role: 'status' });
    const whyLine = h('p', { class: 'sat-why', role: 'alert', hidden: true });
    const stepButtons = steps && [h('button', { type: 'button', class: 'sat-step', 'aria-keyshortcuts': 'Alt+ArrowUp', svg: ICON.wider, onclick: () => step(1) }), h('button', { type: 'button', class: 'sat-step', 'aria-keyshortcuts': 'Alt+ArrowDown', svg: ICON.narrower, onclick: () => step(-1) })];
    const field = reading ? null : h('textarea', { class: 'sat-field', placeholder: 'What should change?', 'aria-label': 'What should change?', 'aria-describedby': 'sat-what', rows: 3, oninput: () => {
      ready();
      if (now && !now.move) saveWriting(now.about,now.editing,now.field.value);
    } });
    const primary = reading ? null : h('button', { type: 'button', class: 'sat-primary', onclick: submit }, move ? 'Move note' : editing ? 'Save' : 'Add');
    const asked = about.replies?.at?.(-1), question = asked?.from === 'agent' ? asked.message : '';
    const inbox = (reading || question) && onInbox ? h('button', { type: 'button', onclick: () => { if (yields()) onInbox(about); } }, question ? 'Answer in inbox' : 'Open inbox') : null;
    const orbit = as === 'new' && !move && h('button',{type:'button', class:'sat-orbit', hidden:true,
      'aria-pressed':'false', onclick:()=>{
        if (!now) return;
        unlist();
        if(!now.orbiting)now.wasPaused=flow.state.paused;
        now.orbiting = !now.orbiting;
        holdTarget(now.held, !now.orbiting);
        flow.set({usePage:now.orbiting,paused:now.orbiting?false:now.wasPaused});
        box.toggleAttribute('data-orbiting',now.orbiting);
        orbit.textContent = now.orbiting ? 'Return to note' : 'Move view';
        orbit.setAttribute('aria-pressed',String(now.orbiting));
        if (!now.orbiting) {
          const it=now;
          restoreCamera(it.about,()=>now===it&&!it.orbiting).then(ok=>{
            if(now===it&&!it.orbiting){
              if(ok===false)why('View unavailable. The note still targets the original object.');
              it.layout?.update();
            }
          });
          draw();field.focus({preventScroll:true});
        }
      }},'Move view');
    const box = h('div', { ...POPUP, class: 'sat-note' + (flow.state.theme === 'light' ? ' ' + HOOK.light : ''), role: 'dialog', 'aria-label': reading ? 'Note' : editing ? 'Edit comment' : 'Comment', onkeydown: keys },
      h('div', { class: 'sat-about' }, pick || what, steps && h('span', { class: 'sat-steps', role: 'group', 'aria-label': 'What the note is about' }, stepButtons)),
      h('div',{class:'sat-context',hidden:true}), h('div',{class:'sat-focus',hidden:true}), orbit,
      by && h('p', { class: 'sat-why' }, by),
      about.selectedText && h('blockquote', { class: 'sat-quote' }, about.selectedText),
      reading ? h('p', { class: 'sat-said' }, about.comment || '') : field,
      question && h('p', { class: 'sat-why' }, 'Question: ' + question),
      reason && h('p', { class: 'sat-why' }, reason),
      whyLine, status,
      h('div', { class: `sat-actions` },
        editing && h('button', { type: 'button', class: 'sat-delete', onclick: () => { const it = now; if (it && !it.busy) work(it, () => onDelete(about), 'delete'); } }, 'Delete'),
        inbox,
        h('button', { type: 'button', class: HOOK.cancel, onclick: discard }, reading ? 'Close' : 'Cancel'),
        primary));
    now = { about, move, over, held, objects, points, behind, steps, pressed, first, layers: choice?.list || null, pick, list: null, previewed: null, at, place, editing, box, field, what, status, why: whyLine, primary, stepButtons, scrolled: scrollY };
    if (move) { field.value = move.note.comment; field.readOnly = true; field.dataset.move = ''; } else if (field) field.value = draftOf(about, editing);
    root.append(box);
    draw(); ready();
    if (steps) now.anchor = pageRect(node(pressed[first]));
    now.layout=watchEditor(box,()=>{
      const {rects,drawn,targetElement}=over||now.about;
      if(rects)return rects.at(-1);
      if(drawn)return {left:drawn.x,top:drawn.y-scrollY,width:drawn.width,height:drawn.height};
      if(targetElement && onPage(targetElement))return rectOf(targetElement,partOf(now.about));
    },place,root.querySelector('.sat-shell'));
    flow.set({ composing: true });
    if (choice?.showLayers && pick) { list(); return true; }
    (field || box.querySelector('.' + HOOK.cancel)).focus({ preventScroll: true });
    if (field) field.setSelectionRange(field.value.length, field.value.length);
    return true;
  }

  // One layer at a time: the first Esc closes the list, and the note stays. On
  // window, and before a11y.js is there, which closes the note from the same place.
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || !now?.list || !(now.box.contains(e.target) || e.target === document.body)) return;
    e.preventDefault(); e.stopImmediatePropagation(); unlist();
  }, true);
  flow.on((s, was) => { if (now && s.theme !== was.theme) now.box.classList.toggle(HOOK.light, s.theme === 'light'); });
  return { open, close, yields, step, get about() { return now?.about || null; }, get dirty() { return !!now && changed(); } };
}
