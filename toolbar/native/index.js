import { createHookDelivery } from './hook-delivery.js';
/**
 * The native review toolbar: pointing, commenting, markers and the bar.
 *
 *   const native = createNative({ endpoint, contextFor, onAdd, … });
 *   native.setSession(session)   // the review server's answer to POST /sessions
 *   native.ingest(payload)       // a frame from the one event stream (entry.jsx)
 *   native.turn()                // a client-side route change
 *
 * It opens no connection of its own beyond the notes API and holds one state
 * (flow.js). Edit text, Tweak, Talk, the inbox and Check are the same modules
 * as before; while one of them owns the page, picking stands aside.
 */
import { h } from './dom.js';
import { createFlow, canPick } from './flow.js';
import { CHROME, ROOT, isElement } from './hooks.js';
import { css } from './style.js';
import { newId } from './dom.js';
import { createNotes, failed, isOpen } from './notes.js';
import { createOutline } from './outline.js';
import { createPicker } from './picker.js';
import { boxRegion, cleanBox } from '../../server/target.js';
import { hoverPart, partOf } from '../surface.js';
import { addPicturePoint } from '../point.js';
import { createComposer } from './composer.js';
import { createMarkers } from './markers.js';
import { createBar } from './bar.js';
import { createSettings, savedTheme } from './settings.js';
import { createPause } from './pause.js';
import { createHold } from './hold.js';
import { toMarkdown, copyText } from './markdown.js';
import { copiedText, createCleared, savedOutput } from './output.js';
import { hoverLayers } from './layers.js';
import { hoverTitle, pointOnly } from './title.js';
import { boxTarget, storable, textTarget } from './target.js';
import { createArrange } from '../arrange.js';
import { closeNote } from '../note-draft.js';
import { isTheirs } from '../keyboard.js';
import { keyOf, pageKey } from '../page-key.js';
import { ownsNote, reviewerLabel, reviewerName, syncNew } from '../reviewer.js';
import { pagePoint, pageRect } from '../selector.js';
import { focusFirst, focusMode, noteElement, slotFront, Z } from '../ui.js';

const EDITABLE = new Set(['feedback', 'voice']);

/** Is another of our tools using the page right now? */
export const elsewhere = () => !!(window.__SAT_EDIT__?.active || window.__SAT_TWEAK__?.active || window.__SAT_VOICE_RECORDING__
  || slotFront() === 'voice' || document.documentElement.classList.contains('sk-simulating'));

export function createNative({ endpoint, belongs = () => true, contextFor, copy = true, webhookUrl, onAdd = () => {}, onArrange = () => {}, onArranged = () => {}, onUpdate = () => {}, onDelete = () => {}, onClear = () => {}, into = document.body }) {
  let storage = null; try { storage = localStorage; } catch { /* blocked: this tab only */ }
  const flow = createFlow({ theme: savedTheme(), ...savedOutput(storage) });
  // Settings can have the bar open with clicks going to the page. Part of the
  // same change, so nothing sees it open for comments first.
  const set = flow.set;
  flow.set = (patch) => set(patch.open && !flow.state.open && flow.state.opens === 'page' ? { usePage: true, ...patch } : patch);
  const root = h('div', { ...ROOT, id: 'sat-root' });
  const style = h('style', { 'data-feedback-toolbar': '' }); style.textContent = css; document.head.append(style);
  into.append(root);

  const spoken = h('p', { class: 'sat-sr', role: 'status' }); root.append(spoken);
  /** Beside the bar when the review tools are up; to a screen reader either way until then. */
  const say = (text) => { const review = window.__SAT_REVIEW__; if (review?.say) review.say(text); else spoken.textContent = text; };
  const nameOf = (n) => (ownsNote(n) ? 'You' : reviewerLabel(n.reviewer) || 'A reviewer');
  const hook = createHookDelivery({ webhookUrl, say });
  const { tell } = hook;


  let markers = null, settings = null;
  const cleared = createCleared({ storage, owns: ownsNote });
  const notes = createNotes({ endpoint, page: pageKey, reviewer: reviewerName, owns: ownsNote, sync: syncNew, storage, changed: () => redraw() });
  function redraw() { markers?.render(notes.list()); if (flow.state.settings) settings?.paint(); }
  /** This page's notes that are out of sight after a copy or a send (output.js). They are still open. */
  const away = () => notes.list().filter(cleared.has);
  const here = () => notes.list().filter((n) => !cleared.has(n));
  const outline = createOutline(root);

  let moving = null;
  const cancelMove = () => { moving = null; root.querySelector('.sat-moving')?.remove(); };
  flow.on(s => { if (!s.open || s.usePage || s.arranging) cancelMove(); });
  document.addEventListener('show-and-tell:route', cancelMove);
  let spot = null; // the press the open comment began with (point.js)
  const compose = (what, from = null) => { spot = from;
    const move = moving;
    cancelMove();
    return composer.open({ ...what, move }); };
  const composer = createComposer({
    root, flow, outline, contextFor, page: pageKey, say,
    rememberPress: () => { const original=spot; return () => { spot=original; }; },
    onTarget: (el, at) => addPicturePoint(spot, el, at),
    async onMove(about, move) {
      const { page: on, ...fields } = storable(about);
      if (on !== pageKey()) throw new Error('Page changed');
      onAdd(fields, { el: about.targetElement, spot, moving: true });
      await move.save(fields);
      await notes.refresh().catch(() => {});

    },
    onAdd(about, comment) {
      const { page: on, ...fields } = storable(about);
      const note = { ...fields, id: newId(), kind: 'feedback', comment, timestamp: Date.now(), reviewer: reviewerName() || undefined };
      onAdd(note, { el: about.targetElement, spot }); // the film, the game and the viewport add theirs to the same object before it is sent
      notes.add(note, on).then((saved) => { if (!saved && notes.loose(note.id)) say('Keep this tab open. The server does not have this note yet, and the browser has no room to keep it.'); });
      tell('note.added', note);
    },
    async onSave(note, comment) { const saved = await notes.edit(note.id, comment, null, note); onUpdate(saved); tell('note.changed', saved); },
    async onDelete(note) { await notes.remove(note.id); onDelete(note); tell('note.deleted', note); },
    onInbox: () => window.__SAT_REVIEW__?.open('inbox'),
  });

  function openNote(n, el) {
    const mine = ownsNote(n), plain = EDITABLE.has(n.kind || 'feedback'), r = el.getBoundingClientRect(), target = partOf(n) ? markers.canvas(n.id) : n.isFixed || n.isMultiSelect ? null : noteElement(n);
    if (!composer.yields()) return;
    stopArrange();
    composer.open({
      about: n, over: target ? { targetElement: target } : n.boundingBox && !n.isFixed ? { drawn: n.boundingBox } : {},
      place: { x: r.right, y: r.bottom }, as: mine && plain ? 'edit' : 'read', by: mine ? '' : 'From ' + nameOf(n),
      reason: !mine ? 'Only the reviewer who left it can change it.' : plain ? '' : 'Change this one from the inbox.',
    });
  }
  markers = createMarkers({ root, flow, outline, belongs: (n) => belongs(n) && !cleared.has(n), isMine: ownsNote, nameOf, onOpen: openNote });

  const picking = () => canPick(flow.state, elsewhere());
  const inWindow = (doc) => (r) => {
    if (doc === document) return r;
    const view = doc.defaultView, a = pagePoint({ view, clientX: r.left, clientY: r.top }), b = pagePoint({ view, clientX: r.right, clientY: r.bottom });
    return { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y };
  };
  const picker = createPicker({
    active: picking, yields: composer.yields,
    layersFor: (el, from, place) => (flow.state.composing ? null : hoverLayers(el, from, place)),
    onHover: (el, at, turned) => {
      if (!isElement(el) || !picking() || flow.state.composing) return outline.clear('hover');
      const rung = turned?.rung || at && hoverPart(el, at.x, at.y) || el, title = hoverTitle(rung);
      const hint = turned ? `${turned.at + 1} of ${turned.of}` : pointOnly(rung) ? 'Drag to mark a region' : 'Tab for layers';
      if (partOf(rung)) outline.object('hover', rung.canvas, partOf(rung), title, hint);
      else outline.element('hover', turned ? 'target' : 'hover', rung, title, hint);
      if (turned) spoken.textContent = `${title}. ${hint}.`;
    },
    onElement: (element, place, from, choice) => compose({ element, place, choice, objects: from?.objects, points: from?.points }, from),
    onWords: (range, words, doc) => { const about = textTarget(range, words, inWindow(doc)); if (about) compose({ about }); },
    onDraw: (r) => { if (r) outline.show('draw', 'box', () => [r]); else outline.clear('draw'); },
    onBox: (r, from) => compose({ about: boxTarget(r), place: { x: r.left, y: r.bottom } }, from),
  });

  // ---- layout moves (arrange.js) ----
  const sessions = new Map(); // page key → session id: a move goes to the page it was made on
  const arrange = createArrange({
    endpoint, newId, getSession: () => sessions.get(pageKey()),
    // Not through notes.add: arrange keeps an unsaved move itself and sends it
    // again with the same id, so the unsent notes must not send it too.
    async submit(move) {
      const session = sessions.get(keyOf(move.url)), note = { ...move, reviewer: reviewerName() || undefined };
      onArrange(note);
      try {
        const saved = await syncNew(async () => {
          let r;
          try { r = await fetch(`${endpoint}/sessions/${session}/annotations`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(note) }); } catch { r = { ok: false, status: 0 }; }
          if (!r.ok) throw Object.assign(failed('save the note', r.status), { shown: true });
          return r.json();
        }, note);
        onArranged(saved); notes.refresh().catch(() => {}); tell('note.added', saved);
        return saved;
      } catch (e) {
        if (!arrange.active()) say('Your layout change was not added. It is kept in Layout moves.');
        throw e;
      }
    },
    onClose({ by }) {
      flow.set({ arranging: false });
      if (by === 'reviewer') focusFirst('[data-sat-toolbar] [data-review=more]') || focusMode();
      if (arrange.pending()) say('Your layout change is kept in Layout moves, not added yet.');
    },
  });
  const stopArrange = () => { flow.set({ arranging: false }); };
  function startArrange() {
    if (!composer.yields()) return;
    const { __SAT_EDIT__: edit, __SAT_TWEAK__: tweak, __SAT_VOICE__: voice } = window;
    if (!window.__SAT_VOICE_RECORDING__) voice?.close?.();
    if (edit?.active) edit.toggle(false);
    if (tweak?.active) tweak.toggle(false);
    if (elsewhere()) { say('Finish what is open first, then open Layout moves.'); return; }
    window.__SAT_REVIEW__?.open(null, { keepFocus: true });
    flow.set({ arranging: true, usePage: false, settings: false });
    if (!arrange.open()) stopArrange();
  }

  // ---- the tools ----
  const pause = createPause();
  async function clear() {
    // Only what is on the page: a cleared note may be with the agent now, and nobody can see it to mean it.
    const open = here(), mine = open.filter(ownsNote), ask = window.__SAT_CONFIRM_CLEAR__;
    if (!(ask ? ask(mine.length, open.length - mine.length) : mine.length && confirm(`Clear your ${mine.length === 1 ? 'note' : mine.length + ' notes'} on this page?`))) return;
    const gone = (await Promise.all(mine.map((n) => notes.remove(n.id, mine.length === 1).then(() => n, () => null)))).filter(Boolean);
    if (gone.length < mine.length) say(`${mine.length - gone.length} of your notes could not be cleared. They are still on the page.`);
    onClear(gone); if (gone.length) tell('notes.cleared', gone);
  }
  async function copyNotes() {
    const list = here().filter(belongs), hidden = away().length;
    if (!list.length) { say(`No notes ${notes.list().length > hidden ? 'at this screen size' : 'on this page'} to copy.${hidden ? ` Settings can show ${hidden === 1 ? '1 cleared note' : hidden + ' cleared notes'} again.` : ''}`); return; }
    if (!await copyText(toMarkdown(list, { url: location.href, nameOf: (n) => reviewerLabel(n.reviewer) || '', detail: flow.state.detail }))) { say('The browser did not allow copying.'); return; }
    say(copiedText(list.length, wentOut(list)));
  }
  /** These left with a copy or a confirmed Send. Returns how many that put out of sight: none unless the reviewer asked for it. */
  function wentOut(list) {
    const n = flow.state.clearAfter ? cleared.add(list) : 0;
    if (n) redraw();
    return n;
  }
  function restore() { const list = away(); cleared.restore(list); redraw(); return list.length; }
  addEventListener('storage', () => { cleared.reload(); notes.follow(); redraw(); }); // cleared, restored, sent or taken back in another tab
  const bar = createBar({ root, flow, tools: [
    { id: 'page', label: 'Use the page', key: 'Hold Space', icon: 'hand', on: (s) => s.usePage, press: () => flow.set({ usePage: !flow.state.usePage }) },
    { id: 'layout', label: 'Layout mode', icon: 'layout', on: (s) => s.arranging, press: () => (flow.state.arranging ? stopArrange() : startArrange()) },
    { id: 'pause', label: 'Pause animations', icon: 'pause', on: (s) => s.paused, press: () => flow.set({ paused: !flow.state.paused }) },
    { id: 'markers', label: 'Hide markers', icon: 'eye', names: (s) => (s.markers ? 'Hide markers' : 'Show markers'), press: () => flow.set({ markers: !flow.state.markers }) },
    ...(copy ? [{ id: 'copy', label: 'Copy feedback', icon: 'copy', press: copyNotes }] : []),
    { id: 'clear', label: 'Clear all', icon: 'bin', press: clear },
    { id: 'settings', label: 'Settings', icon: 'sliders', on: (s) => s.settings, press: () => flow.set({ settings: !flow.state.settings }) },
    { id: 'exit', label: 'Exit', key: 'Esc', icon: 'close', press: () => { if (composer.yields()) flow.set({ open: false }); } },
  ] });
  const hold = createHold({ root, flow, drawing: () => picker.drawing });
  settings = createSettings({ root, bar: bar.bar, flow, hook, storage, copy, hidden: () => away().length, restore });

  // Next hydrates <html> as soon as its bundles arrive. Keep the review
  // cursor flag on our own root if the user opens the toolbar during startup.
  const cursorHost = document.querySelector('script[src*="/_next/"],script#__NEXT_DATA__') ? root : document.documentElement;

  const crosshair = document.createElement('style');
  crosshair.textContent = ':where(body) * { cursor: crosshair; }';

  // ---- keeping it all in step ----
  function sync() {
    if (flow.state.arranging && elsewhere()) stopArrange(); // Edit text, Tweak or Talk has the page now
    const on = picking();
    cursorHost.toggleAttribute('data-sat-picking', on);
    // Only while picking: a rule that looks for the flag from <body> (`:has`) had the
    // browser restyle the whole page on each change to it, with the toolbar closed.
    if (cursorHost === root) { if (on) root.append(crosshair); else crosshair.remove(); }
    picker.frames(on);
    if (!on) { picker.cancel(); picker.clear(); }
  }
  flow.on((s, was) => {
    if (was.open && !s.open) {
      if (window.__SAT_EDIT__?.active) window.__SAT_EDIT__.toggle(false);
      if (window.__SAT_TWEAK__?.active) window.__SAT_TWEAK__.toggle(false);
    }
    if ((s.paused && s.open) !== (was.paused && was.open)) pause(s.paused && s.open);
    if (s.composing && !was.composing) picker.clear();
    if (s.arranging !== was.arranging) {
      bar.bar.style.zIndex = s.arranging ? Z.panel : ''; // above the layer that covers the page, so every other mode is one press away
      if (!s.arranging) arrange.close();
    }
    sync();
    if (s.usePage !== was.usePage || s.peek !== was.peek || s.arranging !== was.arranging) document.dispatchEvent(new CustomEvent('show-and-tell:slot', { detail: { panel: slotFront() } })); // the mode buttons redraw on this
  });
  for (const e of ['show-and-tell:edit-change', 'show-and-tell:tweak-change', 'show-and-tell:slot', 'show-and-tell:voice-capture']) document.addEventListener(e, sync);
  document.addEventListener('show-and-tell:annotations-refresh', () => notes.refresh().catch(() => {}));
  document.addEventListener('show-and-tell:health', (e) => { if (e.detail?.ok) { notes.retry(); notes.refresh().catch(() => {}); } });
  document.addEventListener('show-and-tell:alive', () => { if (notes.waiting) notes.retry(); });
  document.addEventListener('show-and-tell:note-reopen', (e) => {
    const { targetElement: element, selectedText, drawn, ...rest } = e.detail || {};
    if (!composer.yields()) return;
    stopArrange();
    // On an element, start from it again: its place may have changed since.
    if (element?.isConnected && !selectedText && !drawn) { const r = element.getBoundingClientRect(); compose({ about: { ...e.detail }, place: { x: r.left, y: r.bottom } }); }
    else compose({ about: { ...rest, targetElement: element, selectedText, drawn, rects: undefined } });
  });

  // Tab goes through what is under a resting pointer. It stays the browser's own
  // in a panel, a menu or a field, and for a reviewer already moving focus with
  // it: from the first Tab that moved focus until the next press of the pointer.
  let tabbing = false;
  addEventListener('pointerdown', () => { tabbing = false; }, true);
  function layerKey(e) {
    if (e.key !== 'Tab' || e.altKey || e.ctrlKey || e.metaKey || e.defaultPrevented || e.isComposing) return;
    const from = e.composedPath().find(isElement), body = !from || from === document.body || from === document.documentElement;
    const free = body || (!tabbing && (!from.closest(CHROME) || !!from.closest('.sat-shell')));
    if (free && !isTheirs(e) && !flow.state.settings && !slotFront() && picker.turn(e.shiftKey ? -1 : 1)) { e.preventDefault(); e.stopPropagation(); return; }
    tabbing = true;
  }

  // Last in line: whatever is in front (a menu, a panel, Tweak) takes Esc first
  // and stops it. `listen` is the guard's own (server/key-guard.js), so a key
  // hidden from the page's listeners is not hidden from this one.
  const listen = window.__SAT_KEYS__?.listen || EventTarget.prototype.addEventListener;
  listen.call(document, 'keydown', layerKey, true);
  listen.call(document, 'keydown', (e) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.isComposing || isTheirs(e)) return;
    if (moving) { cancelMove(); return; }
    if (picker.drawing) { picker.cancel(); return; }
    if (flow.state.composing) { if (!closeNote()) composer.close(); return; }
    if (flow.state.settings) { flow.set({ settings: false }); return; }
    // Back to commenting, as from Edit text. Tweaks not saved yet are kept.
    if (window.__SAT_TWEAK__?.active && !flow.state.peek && [null, 'tweak'].includes(slotFront())) { window.__SAT_TWEAK__.toggle(false); focusMode(); return; }
    if (flow.state.open && !elsewhere() && !slotFront()) bar.button('exit').click();
  }, false);

  markers.render(notes.list());
  return {
    flow, root, notes,
    reattach(note, save) {
      if (!composer.yields() || elsewhere()) return false;
      flow.set({open:true,usePage:false,arranging:false,settings:false});
      cancelMove();
      moving = { note, save };
      const line = h('button',{ type:'button', class:'sat-moving sat-primary', onclick:cancelMove },'Choose a new target or drag a region · Cancel');
      Object.assign(line.style,{position:'fixed',top:'12px',left:'50%',transform:'translateX(-50%)',maxWidth:'90vw',pointerEvents:'auto'});
      root.append(line);
      return true;
    },
    highlight(note, el) {
      const key = 'jump', region = boxRegion(note), box = cleanBox(note.box);
      if (region) {
        outline.show(key,'target',()=>{
          const r=pageRect(el);
          return [{left:r.left+r.width*region.x0/100,top:r.top+r.height*region.y0/100,
            width:r.width*(region.x1-region.x0)/100,height:r.height*(region.y1-region.y0)/100}];
        });
      } else if (el===document.documentElement && box && !box.of && /^region /.test(note.elementPath)) {
        outline.show(key,'target',()=>[{left:box.x,top:box.y-scrollY,width:box.width,height:box.height}]);
      } else if (partOf(note)) outline.object(key,el,partOf(note),note.element);
      else if (note.point?.display) {
        const {x,y} = note.point.display;
        outline.show(key,'target',()=>{const r=pageRect(el);return [{left:r.left+r.width*x/100-12,top:r.top+r.height*y/100-12,width:24,height:24}];});
      } else outline.element(key,'target',el);
      clearTimeout(this.clearJump);
      this.clearJump = setTimeout(()=>outline.clear(key),2600);
    },
    setSession(session, on = pageKey()) { if (session?.id) sessions.set(on, session.id); notes.setSession(session, on); },
    ingest(payload) { notes.ingest(payload); arrange.ingest(payload); },
    turn() { stopArrange(); if (!composer.dirty) composer.close(); picker.cancel(); notes.turn(); },
    /** Give clicks back to the page, or take them again. */
    usePage: (on = true) => flow.set({ usePage: on, peek: false }),
    /** The page for as long as Space is held (keyboard.js). */
    canHold: hold.can, hold: hold.set,
    get holding() { return flow.state.peek; },
    /** A Send the server confirmed, with exactly the notes in it (review-tools.js). */
    sent: wentOut,
    stopArrange,
    get arranging() { return flow.state.arranging; },
    get usingPage() { return flow.state.usePage || flow.state.peek; },
    count: () => notes.list().filter(isOpen).length,
    /** Ids of the notes put out of sight after a copy or a send. */
    cleared: () => away().flatMap((n) => [n.id, n.clientId].filter(Boolean)),
  };
}
