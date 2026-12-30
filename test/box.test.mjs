// A box drawn over one element says which part of it (toolbar/box.js), and the
// agent reads that in the note (server/format.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { describeAnnotation } from '../server/format.js';
import { seedNote, readNote, cleanup, uniqueName } from './_seed.mjs';

globalThis.window = { scrollY: 0 }; globalThis.location = { href: 'http://localhost:8123/poster.html' };
const { boxFor } = await import('../toolbar/box.js');

const img = (over = {}) => ({
  tagName: 'IMG', nodeType: 1, id: '', currentSrc: 'http://localhost:8123/assets/poster.png?v=3',
  getAttribute: (n) => (n === 'class' ? 'poster hero' : null),
  parentElement: { tagName: 'MAIN', nodeType: 1, id: '', getAttribute: () => null, parentElement: { tagName: 'BODY', nodeType: 1 } },
  getBoundingClientRect: () => ({ left: 324, top: 0, width: 792, height: 1056 }),
  ...over,
});

test('one image: the part it covers in percent, the image\'s selector and its path in the source', () => {
  const r = boxFor({ left: 887, top: 501, right: 1082, bottom: 621 }, [img()], 240);
  assert.deepEqual(r.box, { x: 887, y: 741, width: 195, height: 120, of: { selector: 'main > img.poster', tag: 'img', src: '/assets/poster.png', x0: 71, x1: 96, y0: 47, y1: 59 } });
  assert.equal(r.elementPath, 'main > img.poster');
});

test('several elements, or none: the box alone, and the note keeps the component\'s own path', () => {
  const two = boxFor({ left: 10, top: 10, right: 110, bottom: 60 }, [img(), img()], 0);
  assert.deepEqual(two, { box: { x: 10, y: 10, width: 100, height: 50 } });
  assert.deepEqual(boxFor({ left: 10, top: 10, right: 110, bottom: 60 }, [], 0), { box: { x: 10, y: 10, width: 100, height: 50 } });
});

test('a data: or blob: image has no path to name; a box past the edge is clamped', () => {
  const r = boxFor({ left: 300, top: -20, right: 1200, bottom: 400 }, [img({ currentSrc: 'data:image/png;base64,AAAA' })], 0);
  assert.equal(r.box.of.src, undefined);
  assert.deepEqual([r.box.of.x0, r.box.of.x1, r.box.of.y0], [0, 100, 0]);
});

test('the agent reads the box in the note', () => {
  const d = describeAnnotation({ kind: 'feedback', comment: 'Logo is too close to the edge', element: '1 element: image', elementPath: 'main > img.poster',
    box: { x: 887, y: 741, width: 195, height: 120, of: { selector: 'main > img.poster', src: '/assets/poster.png', x0: 71, x1: 96, y0: 47, y1: 59 } }, viewport: { width: 1440, height: 805, name: 'desktop' } });
  const row = d.rows.find(([k]) => k === 'box');
  assert.ok(row, JSON.stringify(d.rows));
  assert.match(row[1], /195×120 px, 71–96% across and 47–59% down of main > img\.poster \(\/assets\/poster\.png\)/);
});

after(() => cleanup());

test('a box sent by a page is cleaned on the way in: numbers and short strings, nothing else', async () => {
  const name = uniqueName('box');
  const made = await seedNote(name, { comment: 'Logo is too close to the edge', elementPath: 'main > img.poster', extra: {
    box: { x: 887.6, y: 741, width: 195, height: 120, html: '<img onerror=alert(1)>', of: { selector: 'main > img.poster', tag: 'img', src: '/assets/poster.png', x0: 71, x1: 960, y0: 47, y1: 59, extra: { deep: true } } },
  } });
  assert.deepEqual((await readNote(name, made.id)).box, { x: 888, y: 741, width: 195, height: 120, of: { selector: 'main > img.poster', tag: 'img', src: '/assets/poster.png', x0: 71, x1: 100, y0: 47, y1: 59 } });
  const junk = await seedNote(name, { comment: 'Another', extra: { box: 'everything' } });
  assert.equal((await readNote(name, junk.id)).box, undefined);
});

test('a drag that matched nothing inside a big picture is a box on that picture', () => {
  const poster = { ...img(), closest: (sel) => (/img/.test(sel) && !/data-feedback-toolbar/.test(sel) ? poster : null), getBoundingClientRect: () => ({ left: 0, top: 0, right: 390, bottom: 520, width: 390, height: 520 }) };
  const overlay = { closest: (sel) => (/data-feedback-toolbar/.test(sel) ? overlay : null) };
  const text = { closest: () => null };
  globalThis.document = { elementsFromPoint: () => [overlay, text, poster] };
  try {
    const r = boxFor({ left: 200, top: 100, right: 330, bottom: 180 }, null, 0);
    assert.equal(r.elementPath, 'main > img.poster');
    assert.deepEqual([r.box.of.x0, r.box.of.x1, r.box.of.y0, r.box.of.y1], [51, 85, 19, 35]);
    // A box that runs past the picture is not a part of it.
    assert.deepEqual(boxFor({ left: 200, top: 400, right: 330, bottom: 700 }, null, 0), { box: { x: 200, y: 400, width: 130, height: 300 } });
  } finally { delete globalThis.document; }
});
