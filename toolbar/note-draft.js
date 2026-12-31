/**
 * Esc closes a comment and keeps its words.
 *
 * The comment popup is the component's, and its Esc threw the text away. Here
 * Esc puts the text by for the element it was about: a click on that element
 * opens it again with the words in it, and so does the Comment key. Cancel is
 * the reviewer saying no, and lets the text go. Kept in this page only.
 *
 * The component asks `__SAT_NOTE_DRAFT__` what a popup opens with, and
 * opens one again on `show-and-tell:note-reopen` (build.mjs).
 */
import { pageKey } from './page-key.js';

const POPUP = '[data-annotation-popup]:not(.is-exiting)';
const kept = new Map();
let open = null; // {about, key, text}: the popup on screen and what it opened with

const box = (b) => (b ? [b.x, b.y, b.width, b.height].map(Math.round).join(',') : '');
const keyOf = (a, editing) => pageKey() + '|' + (editing ? 'note ' + a.id : a.targetElement ? a.elementPath + '|' + (a.surface ? JSON.stringify([a.surface.kind, a.surface.id]) : a.three ? JSON.stringify([a.three.scene, a.three.id || a.three.way, a.three.instance]) : a.selectedText || '') : box(a.boundingBox));

/** The words a popup opens with. Asked on every render, so the answer holds while it is the same popup. */
function opening(about, editing = false) {
  if (open?.about !== about) {
    const key = keyOf(about, editing), was = kept.get(key);
    // Two alike under one selector are told apart by the element itself.
    const same = was && (editing || !about.targetElement || was.about.targetElement === about.targetElement);
    open = { about, key, editing, text: same ? was.text : editing ? about.comment : '' };
    if (same) kept.delete(key);
  }
  return open.text;
}

/** Close the open comment, keeping what was typed. False when none is open. */
export function closeNote() {
  const pop = document.querySelector(POPUP), cancel = pop?.querySelector('.sat-cancel');
  if (!cancel) return false;
  const text = pop.querySelector('textarea')?.value || '';
  if (open && text.trim() && !(open.editing && text === open.about.comment)) {
    kept.delete(open.key); kept.set(open.key, { ...open, text });
    const say = window.__SAT_REVIEW__?.say;
    say?.(open.editing ? 'Draft kept. Open the note again to go on.' : canReopen(open.about) ? `Draft kept. ${backKey() ? `Press ${backKey()}` : 'Choose Comment'} to go on.` : 'Draft kept. Click the same place to go on.');
  }
  cancel.click();
  return true;
}
let backKey = () => '';
// On a film, a game or a picture, a note is about the place and the moment of its press. Only a new press has those.
const canReopen = (a) => (!a.targetElement || a.targetElement.isConnected && !a.targetElement.closest('video,canvas,img,svg')) && !window.__SHOW_AND_TELL__?.timeline && !window.__SAT_GAME__?.frozen;

/** Open the last comment put by on this page. False when there is none to go back to. */
export function reopenNote() {
  if (document.querySelector('[data-annotation-popup]')) return false;
  const here = pageKey() + '|', last = [...kept].filter(([key, d]) => !d.editing && key.startsWith(here) && canReopen(d.about)).pop();
  if (!last) return false;
  const { about } = last[1], r = about.targetElement?.getBoundingClientRect();
  if (r && (r.bottom < 0 || r.top > innerHeight)) about.targetElement.scrollIntoView({ block: 'center' });
  document.dispatchEvent(new CustomEvent('show-and-tell:note-reopen', { detail: { ...about } }));
  return true;
}

export function installNoteDraft(keyName) {
  backKey = keyName;
  window.__SAT_NOTE_DRAFT__ = opening;
}
