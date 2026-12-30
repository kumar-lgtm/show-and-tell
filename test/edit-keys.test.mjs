// Edit text, in place: what Enter and Space do in a line of copy
// (toolbar/edit-keys.js), and which of several look-alikes a note is about
// (toolbar/selector.js nthOf, server/target.js describeNth).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { editKey, pressable } from '../toolbar/edit-keys.js';
import { nthOf } from '../toolbar/selector.js';
import { cleanNth, describeNth, noteHints, pickTarget } from '../server/target.js';
import { describeAnnotation } from '../server/format.js';

const inButton = { closest: (sel) => (/button/.test(sel) ? {} : null) };
const inHeading = { closest: () => null };
const key = (o) => ({ key: '', code: '', shiftKey: false, ctrlKey: false, metaKey: false, altKey: false, isComposing: false, ...o });

test('Enter is done; Shift+Enter is still a line break; an IME\'s Enter is left alone', () => {
  assert.equal(editKey(key({ key: 'Enter' }), inHeading), 'commit');
  assert.equal(editKey(key({ key: 'Enter', shiftKey: true }), inHeading), null);
  assert.equal(editKey(key({ key: 'Enter', isComposing: true }), inHeading), null);
  assert.equal(editKey(key({ key: 'Enter', metaKey: true }), inHeading), null);
});

test('Space types a space inside a button; elsewhere the browser already does', () => {
  assert.equal(editKey(key({ key: ' ', code: 'Space' }), inButton), 'space');
  assert.equal(editKey(key({ key: ' ', code: 'Space' }), inHeading), null);
  assert.equal(editKey(key({ key: 'a' }), inButton), null);
  assert.equal(pressable(inButton), true);
  assert.equal(pressable(null), false);
});

// Two plan cards, a "Start free trial" button in each.
function cards() {
  const body = { tagName: 'BODY' };
  const main = { tagName: 'MAIN', parentElement: body, contains: () => true, closest: () => null };
  const mk = (title) => {
    const card = { tagName: 'SECTION', parentElement: main, closest: () => null, getAttribute: () => null, textContent: `${title} Start free trial` };
    const btn = { tagName: 'BUTTON', parentElement: card, closest: () => null, textContent: 'Start free trial' };
    card.contains = (n) => n === card || n === btn;
    card.querySelector = () => ({ textContent: `  ${title}\n` });
    btn.contains = (n) => n === btn;
    return btn;
  };
  const list = [mk('Starter'), mk('Team')];
  return { list, doc: { body, querySelectorAll: () => list } };
}

test('nthOf: one of several with the same path says which, and the words that set it apart', () => {
  const { list, doc } = cards();
  assert.deepEqual(nthOf(list[1], '.plan > button.cta', doc), { nth: { index: 2, of: 2, near: 'Team' } });
  assert.deepEqual(nthOf(list[0], '.plan > button.cta', doc), { nth: { index: 1, of: 2, near: 'Starter' } });
  // Alone on the page, or a path the page can't run: nothing to add.
  assert.deepEqual(nthOf(list[0], 'h1', { body: {}, querySelectorAll: () => [list[0]] }), {});
  assert.deepEqual(nthOf(list[0], '!!', { body: {}, querySelectorAll: () => { throw new Error('bad'); } }), {});
});

test('the agent reads which one; a page\'s nth is cleaned on the way in', () => {
  assert.equal(describeNth({ index: 2, of: 3, near: 'Team' }), '2nd of 3 that match this selector, in “Team”');
  assert.equal(describeNth({ index: 11, of: 12 }), '11th of 12 that match this selector');
  assert.equal(describeNth({ index: 3, of: 2 }), '');
  assert.deepEqual(cleanNth({ index: '2', of: 2.2, near: ' Team\n plan ', extra: 1 }), { index: 2, of: 2, near: 'Team plan' });
  assert.equal(cleanNth({ index: 1, of: 1 }), undefined);
  assert.equal(cleanNth('2 of 3'), undefined);
  const d = describeAnnotation({ kind: 'tweak', comment: 'Tweak: padding', element: 'button', elementPath: '.plan > button.cta', nth: { index: 2, of: 2, near: 'Team' } });
  assert.deepEqual(d.rows.find(([k]) => k === 'which'), ['which', '2nd of 2 that match this selector, in “Team”']);
});

test('a note with no selector on this page is found by its words: the innermost element that says them', () => {
  // body > section > span.badge "Most popular"; an All text edit names only the source line.
  const badge = { tagName: 'SPAN', textContent: 'Most popular', closest: () => null, getBoundingClientRect: () => ({ width: 90, height: 20 }) };
  const section = { tagName: 'SECTION', textContent: 'Team Most popular $24', closest: () => null, getBoundingClientRect: () => ({ width: 300, height: 300 }), contains: (n) => n === badge };
  const wrapper = { tagName: 'DIV', textContent: 'Most popular', closest: () => null, getBoundingClientRect: () => ({ width: 90, height: 20 }), contains: (n) => n === badge };
  const order = [section, wrapper, badge];
  const g = globalThis, was = [g.document, g.window];
  g.window = { scrollY: 0 };
  g.document = { body: {}, querySelectorAll: () => { throw new Error('not a selector'); }, createTreeWalker: () => { let i = -1; return { nextNode: () => order[++i] || null }; } };
  try {
    const hints = noteHints({ kind: 'copy', elementPath: 'PLAN.badge', copy: { from: 'Most popular', to: 'Best value' } });
    assert.deepEqual(hints.texts, ['Best value', 'Most popular']);
    assert.equal(pickTarget(['PLAN.badge'], hints), badge, 'the new words are not there; the old ones are, innermost');
    assert.equal(pickTarget([], { texts: ['Best value'] }), null);
  } finally { [g.document, g.window] = was; }
});
