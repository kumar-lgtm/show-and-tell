// The one marker system (toolbar/ui.js, critique.js, chrome.css.js): where a
// marker goes, how the agent's notes are numbered, and the light-DOM rules
// that pin the toolbar to one accent.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const { markerSpot, MARKER } = await import('../toolbar/ui.js');
const { numberNotes } = await import('../toolbar/critique.js');
const { css: native } = await import('../toolbar/native/style.js');
const { placeSettings } = await import('../toolbar/native/settings.js');
const { readFileSync } = await import('node:fs');
const layout = readFileSync(new URL('../toolbar/arrange.js', import.meta.url), 'utf8');
const { chromeCSS, ACCENT } = await import('../toolbar/chrome.css.js');
const { popupCSS } = await import('../toolbar/popup-style.js');

test('a marker sits just outside its element’s top-left corner', () => {
  const s = markerSpot({ left: 300, top: 200 });
  // Centre coordinates: the 22px box ends 3px into the element, inside the line's leading.
  assert.equal(s.x + MARKER / 2, 303);
  assert.equal(s.y + MARKER / 2, 203);
});

test('markers that share a corner step right instead of stacking', () => {
  const a = markerSpot({ left: 300, top: 200 });
  const b = markerSpot({ left: 300, top: 200 }, 26, [a]);
  assert.ok(b.x - a.x >= (MARKER + 26) / 2, `apart: ${a.x} ${b.x}`);
  assert.equal(b.y, a.y);
  const c = markerSpot({ left: 300, top: 200 }, MARKER, [a, b]);
  assert.ok(c.x > b.x, 'a third one steps past both');
  // A different row does not collide.
  assert.equal(markerSpot({ left: 300, top: 400 }, MARKER, [a, b]).x, a.x);
});

test('a marker never leaves the page on the left or the top', () => {
  const s = markerSpot({ left: 0, top: 0 });
  assert.ok(s.x - MARKER / 2 >= 0 && s.y - MARKER / 2 >= 0, JSON.stringify(s));
  const scrolled = markerSpot({ left: 500, top: 900 }, MARKER, [], 495);
  assert.ok(scrolled.x - MARKER / 2 >= 495, 'clamped to the visible left edge');
});

test('the agent’s notes are numbered A1, A2… by creation, decided ones included', () => {
  const notes = [
    { id: 'c', createdAt: 3000, severity: 'blocking', status: 'pending' },
    { id: 'a', createdAt: 1000, severity: 'suggestion', status: 'resolved' },
    { id: 'b', createdAt: 1000, severity: 'important', status: 'dismissed' },
  ];
  const n = numberNotes(notes);
  // Same second: the server's order stands (a stable sort), so a reload never renumbers.
  assert.deepEqual([...n], [['a', 'A1'], ['b', 'A2'], ['c', 'A3']]);
  assert.deepEqual([...numberNotes([...notes].reverse().reverse())], [...n]);
  // Severity has no say in the number: the blocking note is still A3.
  assert.equal(n.get('c'), 'A3');
});

test('one accent: the toolbar’s own colour tokens and our bar’s active and focus colours', () => {
  const css = chromeCSS();
  assert.equal(ACCENT, '#FF5436');
  assert.match(native, /\.sat-outline \{[^}]*border: 2px solid #FF5436/);
  assert.match(native, /\.sat-marker \{[^}]*background: #FF5436/);
  assert.match(native, /\.sat-marker\[data-kind=box\] \{ border-radius: 6px/);
  assert.match(css, /button\[aria-pressed=true\][^}]*background: #573227 !important; color: #FFF4E0 !important/);
  assert.match(css, /focus-visible[^}]*outline: 2px solid #FFC72C !important/);
  assert.doesNotMatch(css + native, /818cf8|9a9eff|6366f1/i);
  for (const rule of css.split('}').map((r) => r.trim()).filter((r) => r.includes('{'))) {
    const sel = rule.slice(0, rule.indexOf('{')).replace(/\/\*[\s\S]*?\*\//g, '').trim();
    if (sel.startsWith('@media')) continue;
    assert.match(sel, /data-sat-root|data-sat-toolbar|sk-crit-dot/, sel);
  }
});

test('hidden agent markers override their inline layout', () => {
  assert.match(chromeCSS(), /\.sk-crit-dot\[hidden\] \{ display: none !important; \}/);
});

test('the agent markers get a 44px hit area on touch only', () => {
  const css = chromeCSS();
  assert.match(css, /\.sk-crit-dot::before \{ content: ""; position: absolute; inset: -11px; \}/);
  assert.match(css, /@media \(pointer: fine\) \{ \.sk-crit-dot::before \{ display: none; \} \}/);
});

// UX review 2: N13, N14 and R13.
test('the reviewer markers get the same 44px hit area, on touch only', () => {
  const css = chromeCSS();
  const coarse = css.slice(css.indexOf('/* The reviewer\'s markers'));
  assert.match(coarse, /@media \(pointer: coarse\) \{\s*\[data-sat-root\] \[data-annotation-marker\]::before \{ content: ""; position: absolute; inset: var\(--sk-hit, -11px\);/);
});

test('the settings controls reach 44px on touch, and the hover label is 12px', () => {
  const settings = readFileSync(new URL('../toolbar/native/settings.js', import.meta.url), 'utf8');
  const touch = settings.slice(settings.indexOf('@media (pointer: coarse)'));
  assert.match(touch, /\.sat-choice label, .*\.sat-check, .*\.sat-go \{ min-height: 44px/);
  assert.match(touch, /\.sat-links input \{ height: 44px; font-size: 16px/);
  assert.match(native, /\.sat-name \{[^}]*font: 500 12px/);
});

test('the layout tools use plain frame icons and no dot patterns', () => {
  assert.match(layout, /\.wire \{[^}]*border: 1.5px solid currentColor/);
  assert.doesNotMatch(layout + native, /cycleDots___|canvasToggleIcon___|radial-gradient\(/);
  assert.doesNotMatch(chromeCSS(), /styles-module__|Built on /);
});

test('Settings and Layout use a 12px inset on phones even with a moved bar', () => {
  for (const left of [20, 56]) {
    const bar = { left, right: 370, top: 780, bottom: 824 };
    const box = placeSettings({ bar, shell: bar, width: 390, height: 844, touch: true });
    assert.equal(box.left + left, 12);
    assert.equal(box.width, 366);
    assert.ok(box.maxHeight <= 844 * 0.55);
  }
  assert.match(layout, /@media \(max-width: 640px\)[^{]*\{[^{}]*\.panel[^{}]*\{ left: 12px; right: 12px;/);
  assert.match(layout, /@media \(pointer: coarse\)[^{]*\{[^{}]*\.piece[^{}]*\{ min-height: 44px;/);
});

test('on touch the agent marker’s 44px target grows away from the text it points at', () => {
  const css = chromeCSS();
  // Placed, it grows where layoutMarkers measured room (--sk-hit, UX review 6,
  // N2); unplaced, up and left from the marker's bottom-right corner: centred,
  // it still reached 11px down into the first line (UX review 5, N15).
  assert.match(css, /@media \(pointer: coarse\) \{ \.sk-crit-dot::before \{ inset: var\(--sk-hit, calc\(100% - 44px\) 0 0 calc\(100% - 44px\)\); \} \}/);
  assert.match(css, /\[data-annotation-marker\]::before \{ content: ""; position: absolute; inset: var\(--sk-hit, -11px\); border-radius: 50%; \}/);
});

test('the comment popup is the desktop’s 312px on a phone, inside the bar’s 20px margins', () => {
  // UX review 5, N16: 350 at 390 was wider than on a desktop.
  assert.match(popupCSS, /@media \(pointer: coarse\) and \(max-width: 639px\) \{\s*html \[data-annotation-popup\] \{ width: min\(312px, calc\(100vw - 40px\)\) !important; max-width: calc\(100vw - 40px\) !important;/);
  assert.doesNotMatch(chromeCSS(), /popup___/, 'one place for the popup width');
});

// UX review 4, N8: Edit text's outlines and fill were indigo (#6366F1).
test('no indigo left in our layers: Edit text uses the one accent', async () => {
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../toolbar/', import.meta.url);
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.js'))) {
    assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /99,\s*102,\s*241|6366f1|818cf8/i, f);
  }
  assert.match(readFileSync(new URL('edit-mode.js', dir), 'utf8'), /box-shadow: 0 0 0 2px rgba\(255,84,54,\.9\)/);
});
