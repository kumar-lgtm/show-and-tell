// The keyboard's rules without a browser: the maps, what may open the toolbar,
// settings from anywhere, and the guard as text (server/key-guard.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { MAPS, DEFAULTS, cleanKeys, canLaunch, actionFor, letterOf, keyName } from '../toolbar/keyboard.js';
import { keyGuardScript } from '../server/key-guard.js';
import { loaderGate } from '../server/loader-tag.js';

const key = (k, code = 'Key' + k.toUpperCase(), more = {}) => ({ key: k, code, shiftKey: false, ...more });

test('the maps: one letter each, and nothing that clears or sends', () => {
  assert.deepEqual(MAPS.review, { comment: 'C', edit: 'E', tweak: 'T', voice: 'V', inbox: 'I', help: '?' });
  assert.deepEqual([MAPS.classic.comment, MAPS.classic.edit, MAPS.classic.tweak, MAPS.classic.voice], ['N', 'T', 'D', 'V']);
  for (const map of Object.values(MAPS)) {
    assert.equal(new Set(Object.values(map)).size, Object.keys(map).length, 'no letter twice');
    for (const gone of ['clear', 'send', 'allText']) assert.ok(!(gone in map), gone);
    assert.ok(!Object.values(map).includes('X') && !Object.values(map).includes('S'));
  }
});

test('a press is an action by its letter, in any alphabet, and never with Shift', () => {
  assert.equal(actionFor(key('t'), 'review'), 'tweak');
  assert.equal(actionFor(key('T'), 'review'), 'tweak', 'Caps Lock');
  assert.equal(actionFor(key('t'), 'classic'), 'edit');
  assert.equal(actionFor(key('T', 'KeyT', { shiftKey: true }), 'review'), '');
  assert.equal(actionFor(key('?', 'Slash', { shiftKey: true }), 'review'), 'help');
  assert.equal(actionFor(key('с', 'KeyC'), 'review'), 'comment', 'a Cyrillic layout');
  assert.equal(actionFor(key('c', 'KeyI'), 'review'), 'comment', 'Dvorak: what it types, not where it is');
  for (const k of ['x', 's', 'n', 'd']) assert.equal(actionFor(key(k), 'review'), '', k);
  assert.equal(letterOf(key('Dead', 'Backquote')), 'Dead');
});

test('what may open the toolbar, and settings that make no sense', () => {
  for (const ok of ['Backquote', 'KeyR', 'F8', 'Backslash', 'IntlBackslash']) assert.ok(canLaunch(ok), ok);
  for (const no of ['Escape', 'Enter', 'Space', 'Tab', 'ArrowRight', 'ShiftLeft', 'MetaLeft', 'KeyT', 'KeyC', 'KeyN', 'KeyH', '', 'a"b']) assert.ok(!canLaunch(no), no);
  assert.deepEqual(cleanKeys(), DEFAULTS);
  assert.deepEqual(cleanKeys({ launcher: false }), { ...DEFAULTS, launcher: '' }, 'a project can turn it off');
  assert.deepEqual(cleanKeys({ launcher: false }, { launcher: 'KeyR' }).launcher, 'KeyR', 'the reviewer has the last word');
  assert.deepEqual(cleanKeys({ map: 'toString', launcher: 'KeyT', alias: 'no' }, null, 'x'), DEFAULTS);
  assert.equal(keyName('Backquote'), '`'); assert.equal(keyName('KeyR'), 'R'); assert.equal(keyName('F8'), 'F8'); assert.equal(keyName(''), '');
});

test('the guard is small, runs as an inline script, and comes first in the loader', () => {
  const text = keyGuardScript();
  new Function(text);
  assert.ok(text.length < 2500, `${text.length} bytes`);
  assert.ok(!/[\\`\n]|<\/script/i.test(text), 'nothing an inline script or a template would change');
  for (const game of [false, true]) {
    const gate = loaderGate({ port: 41234, game });
    new Function(gate);
    assert.equal(gate.split(text).length, 2, 'once, on a game page too');
    assert.ok(gate.indexOf(text) < gate.indexOf('createElement("script")'));
  }
  // The bundle has it as a function: a page may forbid making one from text.
  const bundle = readFileSync(new URL('../dist/show-and-tell.js', import.meta.url), 'utf8');
  assert.ok(bundle.includes('__SAT_KEYS__') && !bundle.includes('new Function'));
});
