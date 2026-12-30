// The view a note was left on: what may be stored, and what a mismatch does to a verdict.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanView, quotedWords, viewIssue, viewTools, wordsKey } from '../server/view.js';
import { cleanReplay, stepLabel } from '../server/replay.js';
import { judge } from '../server/verdict.js';
import { contextText } from '../server/live-check.js';

const h = wordsKey('Retention'), view = { route: [h], target: [h], heading: [h, wordsKey('Plans')], aria: 'checked', step: { slide: 3 }, scroll: [{ key: 'page', nth: 0, at: [0, 950], of: [0, 2400] }] };

test('a stored view is hashes, whole numbers and a plain step, or it is refused', () => {
  assert.deepEqual(cleanView({ ...view, html: '<b>private</b>', url: 'https://private.test' }), view);
  assert.equal(cleanView(undefined), undefined);
  for (const bad of ['text', [], {}, { ...view, target: ['Retention'] }, { ...view, target: h }, { ...view, heading: [h, h, h] }, { ...view, aria: 'checked,hacked' },
    { ...view, step: { slide: 'a b' } }, { ...view, scroll: [{ key: '#main', nth: 0, at: [0, 1], of: [0, 1] }] }, { ...view, scroll: Array(7).fill(view.scroll[0]) }, { ...view, scroll: [{ ...view.scroll[0], at: [0, '9'] }] }])
    assert.deepEqual(cleanView(bad), { invalid: true }, JSON.stringify(bad));
});

test('a page may name its step with small values only', () => {
  const { cleanStep } = viewTools({});
  assert.deepEqual(cleanStep({ slide: 3, build: 0, open: false, id: 'intro-2' }), { build: 0, id: 'intro-2', open: false, slide: 3 });
  for (const bad of [null, [], {}, { slide: 1.5 }, { note: 'Ana Smith' }, { user: 'ana@mail.test' }, { sessionToken: 'abc' }, { slide: { n: 1 } }, JSON.parse('{"__proto__": 1}'), Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['k' + i, i]))])
    assert.equal(cleanStep(bad), undefined, JSON.stringify(bad));
});

test('a switch is one of the bounded steps, on and off', () => {
  const steps = [{ kind: 'switch', key: '01234abc', on: true }, { kind: 'switch', key: '01234abc', on: false }];
  assert.deepEqual(cleanReplay({ steps }), { steps });
  assert.deepEqual(steps.map(stepLabel), ['Switch on', 'Switch off']);
});

test('the label of an old note gives its words, and an input’s placeholder is not one', () => {
  assert.equal(quotedWords({ element: 'paragraph: "Everything a small..."' }), 'Everything a small');
  assert.equal(quotedWords({ element: '"Annual"' }), 'Annual');
  for (const element of ['container', 'img ""', 'input "Your email"', 'icon in "Save" button', '', undefined]) assert.equal(quotedWords({ element }), '', element);
  assert.match(viewIssue('step', { element: 'h1 "Retention"' }), /^Couldn’t reopen “Retention”: the page is on a different step\./);
});

const frame = (fontSize, v, more = {}) => ({ viewport: { width: 1280, height: 800 }, recorded: true, found: true, errors: [], overflow: 0, twins: ['a'], self: 'h1|T', own: 'h1|T', spot: 'a', peers: [], label: 'T', content: 'T',
  box: [0, 0, fontSize, 9], buf: Buffer.from('b' + fontSize), target: Buffer.from('t' + fontSize), boxes: [], others: [], metrics: { fontSize, layout: 'x' }, view: { target: h, route: h, heading: h, on: h, surface: h, slide: h, ...v }, ...more });
const plan = { human: false, checks: [{ metric: 'fontSize', op: 'larger', scope: 'recorded', value: '' }] };
const run = (before, after, p = plan, prior) => judge(p, { element: 'h1 "T"' }, { frames: [].concat(before) }, { frames: [].concat(after) }, prior);

test('a measurement from another view is neither met nor missed, and leaves nothing for the next attempt', () => {
  assert.equal(run(frame(28), frame(42)).status, 'passed');
  for (const [a, b, when] of [[frame(28, { why: 'target' }), frame(42), 'Before'], [frame(28), frame(42, { why: 'start' }), 'After'], [frame(28), frame(28, { why: 'step' }), 'After']]) {
    const proof = run(a, b);
    assert.equal(proof.status, 'unavailable');
    assert.match(proof.summary, new RegExp('^' + when + ' · Couldn’t reopen “T”'));
    assert.deepEqual(proof.intent.checks.map(c => [c.label, c.status]), [['View', 'manual']]);
    assert.deepEqual([proof.intent.reference, proof.baseline, proof.view, proof.stray], [{}, {}, undefined, undefined]);
  }
  const prior = run(frame(28), frame(30));
  assert.deepEqual(cleanView(prior.view).target, [h], 'a sound attempt says where it left the page');
  const beside = paint => ({ others: [{ key: 'p|Hello|0', tag: 'p', paint, shape: 's' }] });
  const damaged = run(frame(28, {}, beside('ink')), frame(30, {}, beside('red'))), lost = run(frame(30, { why: 'on' }), frame(42), plan, damaged);
  assert.deepEqual([lost.baseline, lost.view, lost.intent.reference], [damaged.baseline, damaged.view, damaged.intent.reference]);
  assert.match(lost.intent.checks[1].detail, /^Last attempt: Also 1 paragraph restyled/, 'and what it disturbed is still said');
});

test('the other screen size has to match only when something is measured there', () => {
  const phone = v => frame(28, v, { viewport: { width: 390, height: 844 }, recorded: false });
  assert.equal(run([frame(28), phone({ why: 'target' })], [frame(42), phone()]).status, 'passed');
  const both = { human: false, checks: [{ ...plan.checks[0], scope: 'both' }] };
  assert.match(run([frame(28), phone({ why: 'target' })], [frame(42), phone()], both).summary, /390 px/);
});

test('with no record of the view a pass is the reviewer’s to give, and a miss is still a miss', () => {
  assert.equal(run(frame(28, { unknown: true }), frame(42)).status, 'unavailable');
  assert.equal(run(frame(28, { unknown: true }), frame(28)).status, 'failed');
});

test('the agent is told the measurements are of another view, and never sees the hashes', () => {
  const said = contextText({ element: 'h1 "T"', reviewContext: { dark: true, view } }, { frames: [frame(28, { why: 'on' })] });
  assert.match(said, /not of the target.*different tabs or switches/);
  assert.doesNotMatch(said, new RegExp(h));
});
