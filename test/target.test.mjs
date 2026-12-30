// Repeated components (server/target.js): a note's path matches every card in a
// list; its words and its box pick the one the reviewer pointed at. The page
// here is a small stand-in for the DOM calls pickTarget makes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noteHints, pickTarget } from '../server/target.js';

function page(elements, { scrollY = 0 } = {}) {
  const nodes = elements.map((e) => ({
    ...e,
    textContent: e.text ?? '',
    closest: (sel) => (e.toolbar && /data-feedback-toolbar/.test(sel) ? {} : null),
    getAttribute: (n) => e[n] ?? null,
    getBoundingClientRect: () => ({ left: e.x ?? 0, top: (e.y ?? 0) - scrollY, width: e.w ?? 100, height: e.h ?? 20 }),
  }));
  return { document: { querySelectorAll: (sel) => { if (sel === '!!') throw new Error('bad selector'); return nodes.filter((n) => n.sel === sel); } }, window: { scrollY } };
}
const pick = (dom, ...args) => {
  const g = globalThis; const was = [g.document, g.window];
  g.document = dom.document; g.window = dom.window;
  try { return pickTarget(...args); } finally { [g.document, g.window] = was; }
};
const CARDS = [
  { sel: '.plan > p', text: 'For one person getting started.', x: 0, y: 300 },
  { sel: '.plan > p', text: 'For teams that ship every week.', x: 320, y: 300 },
  { sel: '.plan > p', text: 'For companies with compliance needs.', x: 640, y: 300 },
];

test('noteHints: the element words, an edit\'s TO and FROM, nearby text without its before/after', () => {
  const h = noteHints({ element: 'p "For teams that ship every…"', nearbyText: '[before: "$24 per seat"] Start free trial', edit: { from: 'Old words', to: 'New words' }, boundingBox: { x: 1, y: 2, width: 3, height: 4 } });
  assert.deepEqual(h.texts, ['New words', 'Old words', 'For teams that ship every', 'Start free trial']);
  assert.deepEqual(h.box, { x: 1, y: 2, width: 3, height: 4 });
  assert.deepEqual(noteHints({}), { texts: [], box: null });
  assert.deepEqual(noteHints(null), { texts: [], box: null });
});

test('the match with the note\'s words wins, not the first', () => {
  const n = pick(page(CARDS), ['.plan > p'], noteHints({ element: 'p "For teams that ship every week."' }));
  assert.equal(n.text, 'For teams that ship every week.');
  // A cut-short label still finds it.
  assert.equal(pick(page(CARDS), ['.plan > p'], noteHints({ element: 'p "For companies with…"' })).text, 'For companies with compliance needs.');
});

test('an applied edit is found by its new words', () => {
  const after = CARDS.map((c, i) => (i === 1 ? { ...c, text: 'For teams that ship weekly.' } : c));
  const n = pick(page(after), ['.plan > p'], noteHints({ edit: { from: 'For teams that ship every week.', to: 'For teams that ship weekly.' } }));
  assert.equal(n.text, 'For teams that ship weekly.');
});

test('same words on every card (a repeated button): the box decides, with the page scrolled', () => {
  const buttons = [0, 1, 2].map((i) => ({ sel: '.cta', text: 'Start free trial', x: i * 320, y: 900, w: 300, h: 44 }));
  const note = { element: 'button "Start free trial"', boundingBox: { x: 640, y: 900, width: 300, height: 44 } };
  assert.equal(pick(page(buttons, { scrollY: 700 }), ['.cta'], noteHints(note)).x, 640);
  // Stacked, one per screen: a box is in page pixels, an element's rect in window pixels.
  const stacked = [0, 1, 2].map((i) => ({ sel: '.cta', text: 'Start free trial', x: 0, y: 900 + i * 600, w: 300, h: 44 }));
  assert.equal(pick(page(stacked, { scrollY: 700 }), ['.cta'], noteHints({ ...note, boundingBox: { x: 0, y: 1500, width: 300, height: 44 } })).y, 1500);
});

test('rewritten words: the box still finds it; no hints: the first, as before', () => {
  const rewritten = CARDS.map((c, i) => (i === 2 ? { ...c, text: 'Something else entirely.' } : c));
  const note = { element: 'p "For companies with compliance needs."', boundingBox: { x: 640, y: 300, width: 100, height: 20 } };
  assert.equal(pick(page(rewritten), ['.plan > p'], noteHints(note)).text, 'Something else entirely.');
  assert.equal(pick(page(CARDS), ['.plan > p'], noteHints({})).text, 'For one person getting started.');
  assert.equal(pick(page(CARDS), ['.plan > p']).text, 'For one person getting started.');
});

test('a bad or empty selector falls through to the next; the toolbar\'s own nodes and hidden ones never match', () => {
  const dom = page([{ sel: '.x', text: 'toolbar', toolbar: true }, { sel: '.x', text: 'hidden', w: 0, h: 0 }, { sel: '.x', text: 'page' }, { sel: '#only', text: 'one' }]);
  assert.equal(pick(dom, ['!!', '', null, '.x'], { texts: [] }).text, 'page');
  assert.equal(pick(dom, ['.none', '#only'], null).text, 'one');
  assert.equal(pick(dom, ['.none'], null), null);
});

test('pickTarget is self-contained: its text runs with nothing from this module', () => {
  const dom = page(CARDS);
  const fn = new Function('document', 'window', `return (${pickTarget.toString()})(['.plan > p'], { texts: ['for teams that ship every week.'] });`);
  assert.equal(fn(dom.document, dom.window).text, 'For teams that ship every week.');
});

// ---- a box drawn on one element ---------------------------------------------
const { cleanBox, boxRegion, describeBox } = await import('../server/target.js');

test('cleanBox: numbers and short strings only; a box with no size is not a box', () => {
  const b = cleanBox({ x: 887.4, y: 501.2, width: 195.3, height: 120, of: { selector: 'main > img.poster', tag: 'img', src: '/poster.png', x0: 62.2, x1: 75, y0: 47, y1: 58, extra: '<script>' }, more: 1 });
  assert.deepEqual(b, { x: 887, y: 501, width: 195, height: 120, of: { selector: 'main > img.poster', tag: 'img', src: '/poster.png', x0: 62, x1: 75, y0: 47, y1: 58 } });
  assert.equal(cleanBox({ x: 1, y: 2, width: 0, height: 5 }), undefined);
  assert.equal(cleanBox({ x: 'a', y: 2, width: 3, height: 5 }), undefined);
  assert.equal(cleanBox('box'), undefined);
  // Percentages stay in range; an `of` with no selector is dropped; long strings are cut.
  assert.deepEqual(cleanBox({ x: 0, y: 0, width: 10, height: 10, of: { selector: 'img', x0: -20, x1: 140, y0: 0, y1: 50 } }).of, { selector: 'img', x0: 0, x1: 100, y0: 0, y1: 50 });
  assert.equal(cleanBox({ x: 0, y: 0, width: 10, height: 10, of: { x0: 1, x1: 2, y0: 1, y1: 2 } }).of, undefined);
  assert.equal(cleanBox({ x: 0, y: 0, width: 10, height: 10, of: { selector: 'x'.repeat(900) } }).of.selector.length, 512);
});

test('describeBox: the part of the image, the whole of it, or a place on the page', () => {
  assert.equal(describeBox({ x: 887, y: 501, width: 195, height: 120, of: { selector: 'main > img.poster', src: '/poster.png', x0: 62, x1: 75, y0: 47, y1: 58 } }),
    '195×120 px, 62–75% across and 47–58% down of main > img.poster (/poster.png)');
  assert.equal(describeBox({ x: 0, y: 0, width: 790, height: 1050, of: { selector: 'img', x0: 1, x1: 99, y0: 0, y1: 100 } }), '790×1050 px, the whole of img');
  assert.equal(describeBox({ x: 40, y: 900, width: 300, height: 200 }), '300×200 px at x 40, y 900 on the page');
  assert.equal(describeBox(null), '');
});

test('boxRegion and noteHints: a part is carried to Check and the shot; a whole-element box is not a part', () => {
  const note = { elementPath: 'main > img.poster', box: { x: 887, y: 501, width: 195, height: 120, of: { selector: 'main > img.poster', x0: 62, x1: 75, y0: 47, y1: 58 } } };
  assert.deepEqual(boxRegion(note), { x0: 62, x1: 75, y0: 47, y1: 58 });
  assert.deepEqual(noteHints(note).region, { x0: 62, x1: 75, y0: 47, y1: 58 });
  assert.equal(boxRegion({ box: { x: 0, y: 0, width: 9, height: 9, of: { selector: 'img', x0: 0, x1: 100, y0: 2, y1: 98 } } }), null);
  assert.equal(boxRegion({ box: { x: 0, y: 0, width: 9, height: 9 } }), null);
  assert.equal(noteHints({}).region, undefined);
});

test('after a live edit, the place it had wins over a look-alike that kept the old words', () => {
  const at = (texts) => page(texts.map((text, i) => ({ sel: '.cta', text, x: i * 320, y: 900, w: 300, h: 44 })));
  const note = { element: 'button "Start free trial"', boundingBox: { x: 320, y: 900, width: 300, height: 44 } }, out = {};
  assert.equal(pick(at(['Start free trial', 'Start free trial']), ['.cta'], noteHints(note), out).x, 320);
  assert.deepEqual(out.place, { selector: '.cta', nth: 1, count: 2, only: false });
  const later = noteHints({ ...note, proof: { place: out.place } });
  assert.equal(pick(at(['Start free trial', 'Try it free']), ['.cta'], later).text, 'Try it free');
  assert.equal(pick(at(['Try it free', 'Start free trial']), ['.cta'], later).text, 'Start free trial', 'the wrong one was changed');
  // Three now: the place means nothing, so back to words and box.
  assert.equal(pick(at(['New', 'Other', 'Start free trial']), ['.cta'], later).text, 'Start free trial');
});

test('a re-ordered list is followed by words that were the target\'s alone', () => {
  const out = {}, hints = noteHints({ element: 'p "For teams that ship every week."' });
  pick(page(CARDS), ['.plan > p'], hints, out);
  assert.equal(out.place.only, true);
  assert.equal(pick(page([CARDS[1], CARDS[0], CARDS[2]]), ['.plan > p'], { ...hints, place: out.place }).text, 'For teams that ship every week.');
});
