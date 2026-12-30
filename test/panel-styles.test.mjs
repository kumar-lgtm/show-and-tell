// Panel, thread and agent-marker styles (toolbar/native/panel-styles.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as brand from '../toolbar/brand.js';
import { baseCSS, threadCSS, markerStyle } from '../toolbar/native/panel-styles.js';

const css = baseCSS();
const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };
const tokens = (block) => Object.fromEntries([...block.matchAll(/(--sk-[\w-]+): ([^;]+);/g)].map((m) => [m[1].slice(5), m[2]]));
const dark = tokens(css.match(/:host \{([^}]*)\}/)[1]);
const light = { ...dark, ...tokens(css.match(/:host\(\[data-sk-theme=light\]\) \{([^}]*)\}/)[1]) };

test('every expected token is defined, and every token used exists', () => {
  for (const n of 'accent accent-text display focus font hairline hover mono on-accent r-control r-panel raised ring surface text text-2 text-3'.split(' ')) assert.ok(dark[n], n);
  for (const [, n] of (css + threadCSS()).matchAll(/var\(--sk-([\w-]+)\)/g)) assert.ok(dark[n], n);
  assert.equal(dark.surface, brand.INK); assert.equal(light.surface, brand.PAPER);
  assert.equal(dark.focus, brand.FOCUS); assert.equal(light.focus, brand.INK);
});

test('text is 4.5:1 on every surface, edges and focus are 3:1, in both themes', () => {
  for (const [name, t] of [['dark', dark], ['light', light]]) {
    const check = (fg, bg, min) => assert.ok(ratio(t[fg], t[bg]) >= min, `${name} ${fg} on ${bg}: ${ratio(t[fg], t[bg]).toFixed(2)}:1`);
    for (const bg of ['surface', 'raised', 'hover']) for (const fg of ['text', 'text-2', 'text-3']) check(fg, bg, 4.5);
    for (const bg of ['surface', 'raised']) { check('accent-text', bg, 4.5); check('control-edge', bg, 3); check('focus', bg, 3); }
    check('text', 'selected', 4.5); check('on-accent', 'accent', 4.5); check('on-accent', 'accent-hover', 4.5);
  }
});

test('states, touch and motion rules are present and the CSS is balanced', () => {
  for (const s of [css, threadCSS()]) {
    assert.equal(s.split('{').length, s.split('}').length);
    assert.doesNotMatch(s, /undefined|NaN|\[object/);
  }
  assert.match(css, /\[hidden\] \{ display: none !important; \}/);
  assert.match(css, /focus-visible \{ outline: 2px solid var\(--sk-focus\)/);
  assert.match(css, /prefers-reduced-motion: reduce/);
  const touch = css.slice(css.indexOf('(pointer: coarse)'));
  assert.match(touch, /min-height: 44px/); assert.match(touch, /textarea \{[^}]*font-size: 16px/);
});

test('the agent marker is a centred 22px ink square that can grow and can be hidden', () => {
  const s = markerStyle();
  assert.equal(s.height, '22px'); assert.equal(s.minWidth, '22px'); assert.equal(s.width, 'auto');
  assert.equal(s.borderRadius, '6px'); assert.equal(s.fontSize, '12px');
  assert.equal(s.position, 'absolute'); assert.match(s.transform, /translate\(-50%, -50%\)/);
  assert.ok(ratio(s.color, s.background) >= 7);
  for (const k of ['left', 'top', 'display', 'outline']) assert.ok(!(k in s), k);
  for (const [k, v] of Object.entries(s)) { assert.equal(typeof v, 'string', k); assert.doesNotMatch(v, /!important/, k); }
  assert.notEqual(markerStyle(), s, 'each marker gets its own object');
});
