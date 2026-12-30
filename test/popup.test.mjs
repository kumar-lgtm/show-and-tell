// The comment popup stays inside the window (toolbar/popup-style.js clampPopup).
// A box note drawn low on an image taller than the window opened its popup past
// the bottom edge: position fixed, so it could not be scrolled to or cancelled.
import { test } from 'node:test';
import assert from 'node:assert/strict';

globalThis.innerWidth = 1440; globalThis.innerHeight = 805;
const { clampPopup } = await import('../toolbar/popup-style.js');

// A popup at `r` whose box follows its CSS translate, as a browser's does.
const popup = (r) => ({
  style: { translate: '' },
  getBoundingClientRect() {
    const [x, y] = [0, 1].map((i) => parseFloat(String(this.style.translate || '').split(' ')[i]) || 0);
    return { left: r.left + x, right: r.right + x, top: r.top + y, bottom: r.bottom + y, width: r.right - r.left };
  },
});

test('past the bottom edge: brought back whole, and it stays put on the next pass', () => {
  const p = popup({ left: 900, right: 1212, top: 904, bottom: 1044 });
  clampPopup(p, 1440, 805);
  assert.equal(p.getBoundingClientRect().bottom, 793);
  const once = p.style.translate;
  clampPopup(p, 1440, 805);
  assert.equal(p.style.translate, once);
});

test('above the top edge: brought down; taller than the window: its top wins', () => {
  const high = popup({ left: 10, right: 322, top: -40, bottom: 100 });
  clampPopup(high, 1440, 805);
  assert.equal(high.getBoundingClientRect().top, 12);
  const tall = popup({ left: 10, right: 322, top: 100, bottom: 1000 });
  clampPopup(tall, 1440, 805);
  assert.equal(tall.getBoundingClientRect().top, 12);
});

test('already inside: untouched, and an old correction is cleared', () => {
  const p = popup({ left: 900, right: 1212, top: 300, bottom: 440 });
  clampPopup(p, 1440, 805);
  assert.equal(p.style.translate, '');
  const moved = popup({ left: 900, right: 1212, top: 300, bottom: 440 });
  moved.style.translate = '0px -200px';
  clampPopup(moved, 1440, 805);
  assert.equal(moved.style.translate, '');
});

test('phone: the 20px side margins as before, and the bottom edge too', () => {
  const p = popup({ left: 4, right: 316, top: 700, bottom: 880 });
  assert.equal(clampPopup(p, 390, 844), 16);
  const r = p.getBoundingClientRect();
  assert.equal(r.left, 20);
  assert.equal(r.bottom, 832);
  // Desktop never moves a popup sideways.
  const wide = popup({ left: 4, right: 316, top: 300, bottom: 440 });
  assert.equal(clampPopup(wide, 1440, 805), 0);
  assert.equal(wide.style.translate, '');
});
