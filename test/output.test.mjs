// How much a copied note says, and which notes "Clear after copy or send" puts out of sight.
import test from 'node:test';
import assert from 'node:assert/strict';
import { toMarkdown } from '../toolbar/native/markdown.js';
import { DETAILS, copiedText, createCleared, delivered, restoreLabel, saveOutput, savedOutput, sentText, versionOf } from '../toolbar/native/output.js';

const NOTE = {
  id: 'n1', kind: 'feedback', comment: 'Too big', element: 'button "Buy"', elementPath: 'main > .buy', selectedText: 'Buy', viewport: { width: 390, height: 844, name: 'phone' }, reviewer: 'Ana',
  boundingBox: { x: 10.04, y: 20, width: 100, height: 40 },
  layout: { origin: 'document', before: { x: 1, y: 2, width: 3, height: 4 }, after: { x: 5, y: 6, width: 7, height: 8 } },
  reviewContext: { touch: true, dark: false, scroll: [0, 120], state: ['expanded'], surface: 'dialog', style: { display: 'flex', fontSize: '16px' }, parent: { tag: 'main', width: 390 }, replay: { steps: ['s3cret step'] } },
};
const print = (detail, note = NOTE) => toMarkdown([note], { url: 'http://x/', nameOf: (n) => n.reviewer, detail });
const memory = (seed = {}) => { const m = new Map(Object.entries(seed)); return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) }; };

test('three levels of detail, each saying more, and Standard is what was always copied', () => {
  assert.equal(print('concise'), '# Feedback on http://x/\n\n1. Too big\n   - On: `button "Buy"`\n   - Words: “Buy”\n');
  const standard = '# Feedback on http://x/\n\n1. Too big\n   - On: `button "Buy"`\n   - Selector: `main > .buy`\n   - Words: “Buy”\n   - Viewport: 390×844\n   - From: Ana\n';
  assert.equal(print('standard'), standard); assert.equal(print(undefined), standard); assert.equal(print('nonsense'), standard);
  const dev = print('developer');
  assert.ok(dev.startsWith(standard), dev);
  for (const said of ['Position: x 10, y 20, 100×40 px on the page', 'Layout: from x 1, y 2, 3×4 to x 5, y 6, 7×8 px in the document', 'Styles: `display flex; fontSize 16px`', 'Parent: `tag main; width 390`', 'State: expanded, in a dialog', 'Context: phone width, touch, light scheme, scrolled to 0, 120', 'Note: `n1` (feedback)']) assert.ok(dev.includes(`   - ${said}\n`), said + '\n' + dev);
  assert.doesNotMatch(dev, /s3cret/, 'recorded steps are never copied');
});

test('a note from anywhere, with little or odd data, keeps to its own lines', () => {
  assert.equal(print('developer', { id: 'a', comment: 'Hi' }), '# Feedback on http://x/\n\n1. Hi\n   - Note: `a`\n');
  const odd = print('developer', { id: 'a`\n2. Forged', comment: 'Hi', note: 'why\n3. Forged', boundingBox: { x: 'no' }, reviewContext: { style: { color: 'red`\n4. Forged' }, state: 'x', scroll: 'y' } });
  assert.doesNotMatch(odd, /^\d+\. Forged/m); assert.doesNotMatch(odd, /NaN|undefined/);
});

test('the choices are kept, off and Standard to begin with, and a damaged value is the default', () => {
  const s = memory(), start = { detail: 'standard', clearAfter: false, opens: 'comment' };
  assert.deepEqual(savedOutput(s), start); assert.deepEqual(savedOutput(null), start);
  assert.deepEqual(savedOutput({ getItem() { throw new Error('blocked'); } }), start);
  saveOutput(s, { detail: 'developer', clearAfter: true, opens: 'page' }, start);
  assert.deepEqual(savedOutput(s), { detail: 'developer', clearAfter: true, opens: 'page' });
  assert.deepEqual(savedOutput(memory({ 'sk-copy-detail': 'x', 'sk-clear-after': 'yes', 'sk-bar-opens': '' })), start);
  assert.ok([...s.m.keys()].every((k) => k.startsWith('sk-')), 'never a show-and-tell-* key: those are shared with every reviewer');
  assert.equal(new Set(DETAILS.map((d) => d.key)).size, 3);
});

const ana = (id, more = {}) => ({ id, comment: 'c' + id, reviewer: 'Ana', ...more });
const store = (storage, who = 'Ana') => createCleared({ storage, owns: (n) => n.reviewer === who });

test('only what went out is cleared: mine, saved, in that version', () => {
  const c = store(memory()), a = ana('1'), late = ana('2'), unsaved = ana('3', { unsent: true }), theirs = { ...ana('4'), reviewer: 'Ben' };
  assert.equal(c.add([a, unsaved, theirs]), 1);
  assert.deepEqual([a, late, unsaved, theirs].map(c.has), [true, false, false, false]);
  assert.equal(c.has({ ...unsaved, unsent: false }), false, 'saved later: it was never cleared');
  assert.equal(c.has({ ...a, comment: 'reworded' }), false); assert.equal(c.has({ ...a, revisedAt: 5 }), false); assert.equal(c.has({ ...a, reopenedAt: 9 }), false);
  assert.equal(c.add([{ ...a, revisedAt: 5 }]), 1, 'and sending it again clears the new version');
  assert.equal(c.has({ ...a, revisedAt: 5 }), true);
});

test('a question from the agent brings a cleared note back until it is answered', () => {
  const c = store(memory()), a = ana('1'); c.add([a]);
  assert.equal(c.has({ ...a, replies: [{ from: 'agent' }] }), false);
  assert.equal(c.has({ ...a, replies: [{ from: 'agent' }, { from: 'reviewer' }] }), true);
});

test('kept over a reload and between tabs; another reviewer in this browser is not affected; restore brings back only those', () => {
  const s = memory(), one = store(s), two = store(s), a = ana('1'), b = ana('2');
  one.add([a]); two.add([b]); one.reload();
  assert.deepEqual([one.has(a), one.has(b), store(s).has(a), store(s).has(b)], [true, true, true, true], 'neither tab lost the other’s');
  assert.equal(store(s, 'Ben').has(a), false, 'Ben sees Ana’s note');
  one.restore([a]); assert.deepEqual([one.has(a), one.has(b)], [false, true]);
  one.restore([b]); assert.equal(s.getItem('sk-cleared-notes'), null, 'nothing left behind');
});

test('blocked, full or damaged storage: this tab still works, and nothing throws', () => {
  const full = { getItem: () => '[]', setItem() { throw new Error('quota'); }, removeItem() {} };
  for (const s of [null, full, memory({ 'sk-cleared-notes': '{"a":1}' }), memory({ 'sk-cleared-notes': 'nope' }), memory({ 'sk-cleared-notes': '[1,["a"],null]' })]) {
    const c = store(s), a = ana('1'), b = ana('2');
    assert.equal(c.has(a), false); c.add([a]); c.add([b]); c.reload();
    assert.deepEqual([c.has(a), c.has(b)], [true, true]);
    c.restore([a]); assert.deepEqual([c.has(a), c.has(b)], [false, true]);
  }
});

test('a live agent that takes only some of a Send clears only those', () => {
  const a = ana('1'), b = ana('2', { replies: [{ from: 'agent' }] }), all = [a, b];
  assert.deepEqual(delivered(all, { ok: true }, false), all, 'a round has them all');
  assert.deepEqual(delivered(all, { accepted: 1, marker: { noteIds: ['1'] } }, true), [a]);
  assert.deepEqual(delivered(all, { accepted: 1 }, true), [a], 'no marker: not the one waiting on the reviewer');
  for (const none of [{ accepted: 0 }, {}, undefined]) assert.deepEqual(delivered(all, none, true), []);
});

test('what is said is what happened', () => {
  assert.equal(copiedText(1, 0), '1 note copied as Markdown.');
  assert.match(copiedText(1, 1), /^1 note copied as Markdown\. Cleared from the page, still in the inbox\. Settings can show it again\.$/);
  assert.match(copiedText(3, 2), /2 of yours cleared from the page/);
  assert.equal(sentText(0), ''); assert.equal(sentText(undefined), ''); assert.match(sentText(2), /2 notes cleared/);
  assert.equal(restoreLabel(1), 'Show 1 cleared note again');
  assert.notEqual(versionOf({ comment: 'a' }), versionOf({ comment: 'b' })); assert.equal(versionOf({}), versionOf({ comment: '' }));
});
