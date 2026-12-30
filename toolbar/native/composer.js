/**
 * The comment box: a new note, one of mine to reword, or somebody else's to read.
 *
 * A press lands on the smallest thing under it, and the reviewer often meant
 * the card around it. Select parent and Select child (Alt with the up and down
 * arrows) move the note out and back in without leaving the text: the outline
 * follows, a screen reader hears the new target, and coming back in returns to
 * the very element that was pressed, not the parent's first child.
 *
 * Words are never dropped. Esc puts them by (note-draft.js), a save the server
 * refuses leaves them in the field with the reason, and a press elsewhere on
 * the page is refused while there are any.
 */
import { h, ICON } from './dom.js';
import { HOOK, POPUP } from './hooks.js';
import { elementTarget, ladder, startOn } from './target.js';
import { failMessage } from '../ui.js';
import { onPage, pageRect } from '../selector.js';

const GAP = 10, EDGE = 12;
/** Beside the target, clear of it when there is room, and always whole on screen. */
export function placeBeside(r, size, view) {
  const x = (v) => Math.max(EDGE, Math.min(v, view.width - size.width - EDGE)), y = (v) => Math.max(EDGE, Math.min(v, view.height - size.height - EDGE));
  if (r.bottom + GAP + size.height <= view.height - EDGE) return { left: x(r.left), top: Math.max(EDGE, r.bottom + GAP) };
  if (r.top - GAP - size.height >= EDGE) return { left: x(r.left), top: r.top - GAP - size.height };
  if (r.right + GAP + size.width <= view.width - EDGE) return { left: r.right + GAP, top: y(r.top) };
  if (r.left - GAP - size.width >= EDGE) return { left: r.left - GAP - size.width, top: y(r.top) };
  return null;
}

export function createComposer({ root, flow, outline, contextFor = () => null, page = () => '', onAdd, onSave, onDelete, onInbox, say = () => {} }) {
  let now = null; // what the box on screen is about

  const draftOf = (about, editing) => window.__SAT_NOTE_DRAFT__?.(about, editing) ?? (editing ? about.comment : '');
  /** What was on the page as the target was chosen: read then, not at Add. */
  const aim = (t) => { const reviewContext = t.targetElement && contextFor(t.targetElement); return { ...t, url: location.href, page: page(), ...(reviewContext ? { reviewContext } : {}) }; };

  function close() {
    if (!now) return false;
    now.box.remove(); outline.clear('target'); now = null;
    flow.set({ composing: false });
    return true;
  }
  const words = () => now?.field?.value.trim() || '';
  const changed = () => !!words() && !(now.editing && words() === String(now.about.comment || '').trim());
  /** May something else take the comment box's place? Closes it if so. */
  function yields() {
    if (!now) return true;
    if (changed()) { say('Finish or cancel the note first.'); requestAnimationFrame(() => now?.field.focus({ preventScroll: true })); return false; }
    return close();
  }

  function draw() {
    const { about, steps, scrolled } = now, { rects, drawn, targetElement } = now.over || about;
    if (rects) outline.show('target', 'words', () => rects.map((r) => ({ ...r, top: r.top - (scrollY - scrolled) })));
    else if (drawn) outline.show('target', 'box', () => [{ left: drawn.x, top: drawn.y - scrollY, width: drawn.width, height: drawn.height }]);
    else if (targetElement) outline.element('target', 'target', targetElement);
    else outline.clear('target');
    now.what.textContent = about.label || about.element || 'This page';
    now.what.title = now.what.textContent;
    if (!steps) return;
    const [out, back] = now.stepButtons, up = steps[now.at + 1], down = steps[now.at - 1];
    for (const [b, el, verb] of [[out, up, 'Select parent'], [back, down, 'Select child']]) {
      b.setAttribute('aria-disabled', String(!el));
      const to = el ? elementLabel(el) : '';
      b.setAttribute('aria-label', to ? `${verb}: ${to}` : verb);
      b.title = to ? `${verb}: ${to}` : verb;
    }
  }
  const elementLabel = (el) => elementTarget(el, now.place).label;

  function step(by) {
    if (!now?.steps) return;
    // The page may have drawn itself again under the box: only what is still there.
    let to = now.at + by;
    while (now.steps[to] && !onPage(now.steps[to])) to += by;
    const el = now.steps[to];
    if (!el) { now.status.textContent = by > 0 ? 'This is the whole page.' : 'This is the element you pressed.'; return; }
    now.at = to;
    now.about = aim(elementTarget(el, now.place));
    // The draft follows the target, so Esc and a click there find these words again.
    const had = draftOf(now.about, false);
    if (had && had !== now.field.value) now.field.value = [now.field.value.trim(), had].filter(Boolean).join('\n\n');
    draw(); ready();
    // A button can have room below it inside the card. When the reviewer
    // chooses that card, clear the whole target while keeping the caret.
    const target = pageRect(el), editor = now.box.getBoundingClientRect();
    if (target.right > editor.left && target.left < editor.right &&
        target.bottom > editor.top && target.top < editor.bottom) {
      const spot = placeBeside(target, editor, { width: innerWidth, height: innerHeight });
      if (spot) {
        now.box.style.left = spot.left + 'px';
        now.box.style.top = spot.top + 'px';
      }
    }
    now.status.textContent = `Now on ${now.about.label}. ${to + 1} of ${now.steps.length}.`;
  }

  function ready() { now?.primary?.setAttribute('aria-disabled', String(!words())); }
  function why(text) { now.why.textContent = text; now.why.hidden = !text; }

  async function submit() {
    if (!now || now.busy) return;
    const comment = now.field.value.trim(), it = now;
    if (!comment) { it.field.focus(); return; }
    // Our film, game and picture layers read the open box: hand over first, close after.
    if (!it.editing) { onAdd(it.about, comment); close(); return; }
    if (!changed() && !it.about.unsent) { close(); return; }
    await work(it, () => onSave(it.about, comment), 'save');
  }
  async function work(it, run, what) {
    it.busy = true; it.box.setAttribute('aria-busy', 'true'); why('');
    try { await run(); if (now === it) close(); }
    catch (e) { if (now === it) { why(failMessage(e.status || 0, what)); it.field?.focus({ preventScroll: true }); } else say(failMessage(e.status || 0, what)); }
    finally { it.busy = false; it.box.removeAttribute('aria-busy'); }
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
   * @param {{x, y}} [o.place]     where in the window
   * @param {object} [o.over]      what to outline for a stored note: {targetElement} or {drawn}
   * @param {'new'|'edit'|'read'} [o.as]
   * @param {string} [o.reason]    why it can only be read
   */
  function open({ about, element, place = { x: innerWidth / 2, y: innerHeight / 3 }, over = null, as = 'new', by = '', reason = '' }) {
    close();
    const steps = element && as === 'new' ? ladder(element) : null;
    if (steps && !steps.length) steps.push(document.body);
    const at = steps ? startOn(steps) : 0;
    if (steps) about = elementTarget(steps[at], place);
    if (as === 'new') about = aim(about);
    const editing = as === 'edit', reading = as === 'read';

    const what = h('span', { class: 'sat-what', id: 'sat-what' });
    const status = h('span', { class: 'sat-sr', role: 'status' });
    const whyLine = h('p', { class: 'sat-why', role: 'alert', hidden: true });
    const stepButtons = steps && [h('button', { type: 'button', class: 'sat-step', 'aria-keyshortcuts': 'Alt+ArrowUp', svg: ICON.wider, onclick: () => step(1) }), h('button', { type: 'button', class: 'sat-step', 'aria-keyshortcuts': 'Alt+ArrowDown', svg: ICON.narrower, onclick: () => step(-1) })];
    const field = reading ? null : h('textarea', { class: 'sat-field', placeholder: 'What should change?', 'aria-label': 'What should change?', 'aria-describedby': 'sat-what', rows: 3, oninput: ready });
    const primary = reading ? null : h('button', { type: 'button', class: 'sat-primary', onclick: submit }, editing ? 'Save' : 'Add');
    const asked = about.replies?.at?.(-1), question = asked?.from === 'agent' ? asked.message : '';
    const inbox = (reading || question) && onInbox ? h('button', { type: 'button', onclick: () => { if (yields()) onInbox(about); } }, question ? 'Answer in inbox' : 'Open inbox') : null;
    const box = h('div', { ...POPUP, class: 'sat-note' + (flow.state.theme === 'light' ? ' ' + HOOK.light : ''), role: 'dialog', 'aria-label': reading ? 'Note' : editing ? 'Edit comment' : 'Comment', onkeydown: keys },
      h('div', { class: 'sat-about' }, what, steps && h('span', { class: 'sat-steps', role: 'group', 'aria-label': 'What the note is about' }, stepButtons)),
      by && h('p', { class: 'sat-why' }, by),
      about.selectedText && h('blockquote', { class: 'sat-quote' }, about.selectedText),
      reading ? h('p', { class: 'sat-said' }, about.comment || '') : field,
      question && h('p', { class: 'sat-why' }, 'Question: ' + question),
      reason && h('p', { class: 'sat-why' }, reason),
      whyLine, status,
      h('div', { class: `sat-actions` },
        editing && h('button', { type: 'button', class: 'sat-delete', onclick: () => { const it = now; if (it && !it.busy) work(it, () => onDelete(about), 'delete'); } }, 'Delete'),
        inbox,
        h('button', { type: 'button', class: HOOK.cancel, onclick: close }, reading ? 'Close' : 'Cancel'),
        primary));
    now = { about, over, steps, at, place, editing, box, field, what, status, why: whyLine, primary, stepButtons, scrolled: scrollY };
    if (field) field.value = draftOf(about, editing);
    root.append(box);
    draw(); ready();
    const { rects, drawn, targetElement } = over || about;
    const r = rects ? rects.at(-1) : drawn ? { left: drawn.x, top: drawn.y - scrollY, right: drawn.x + drawn.width, bottom: drawn.y - scrollY + drawn.height } : targetElement && onPage(targetElement) ? pageRect(targetElement) : null;
    const size = { width: box.offsetWidth, height: box.offsetHeight }, view = { width: innerWidth, height: innerHeight };
    const spot = (r && placeBeside({ left: Math.max(r.left, 0), right: r.right ?? r.left + r.width, top: r.top, bottom: r.bottom ?? r.top + r.height }, size, view)) || placeBeside({ left: place.x, right: place.x, top: place.y, bottom: place.y }, size, view) || { left: EDGE, top: EDGE };
    box.style.left = spot.left + 'px'; box.style.top = spot.top + 'px';
    flow.set({ composing: true });
    (field || box.querySelector('.' + HOOK.cancel)).focus({ preventScroll: true });
    if (field) field.setSelectionRange(field.value.length, field.value.length);
    return true;
  }

  flow.on((s, was) => { if (now && s.theme !== was.theme) now.box.classList.toggle(HOOK.light, s.theme === 'light'); });
  return { open, close, yields, step, get about() { return now?.about || null; }, get dirty() { return !!now && changed(); } };
}
