// Did a seek land (server/arrival.js), which clip is it (server/media-moment.js),
// and what a page may store about both (server/playhead.js, server/spot.js).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { seedNote, readNote, cleanup, uniqueName } from './_seed.mjs';
const { judgeArrival } = await import('../server/arrival.js');
const { embeddedMedia, mediaTimeline } = await import('../server/media-moment.js');
const { cleanPlayhead, playheadRows, resolveTimeline } = await import('../server/playhead.js');
const { cleanPoint, areaOf, displayAreaOf, spotRows } = await import('../server/spot.js');
const { describeAnnotation } = await import('../server/format.js');
const { captureShot } = await import('../server/shots.js');
after(() => cleanup());

const scene = (id, start, end) => ({ id, kind: 'scene', start, end });
const CUT = [scene('a', 0, 5), scene('b', 5, 10)];
const clips = (t) => [...CUT.filter((c) => t >= c.start && t < c.end), { id: 'music', kind: 'audio' }];

test('a frame is the limit when the frame rate is known', () => {
  assert.equal(judgeArrival({ asked: 2, landed: 2 + 1 / 60, fps: 60 }).ok, true);
  assert.deepEqual(judgeArrival({ asked: 2, landed: 2.1, fps: 60 }), { ok: false, why: 'stopped at 2.10 s instead, 6 frames away' });
  assert.equal(judgeArrival({ asked: 2, landed: 1.96, fps: 60 }).ok, false, 'two frames early is as wrong as two late');
  // 14.493 s lands on 14.467 s in a HyperFrames preview, which does not say its rate.
  assert.equal(judgeArrival({ asked: 14.493, landed: 14.467 }).ok, true);
  assert.equal(judgeArrival({ asked: 14, landed: 14.2 }).ok, false);
  for (const landed of [undefined, NaN, null, '2']) assert.match(judgeArrival({ asked: 2, landed }).why, /unknown time/);
});

test('one frame is still another scene at a cut', () => {
  const at = (asked, landed) => judgeArrival({ asked, landed, fps: 30, clips });
  assert.equal(at(5, 5).ok, true);
  assert.equal(at(5, 5 + 1 / 30).ok, true, 'a frame into the same scene');
  assert.equal(at(5, 5 - 1 / 30).why, 'stopped on the other side of a cut (a, not b)');
  assert.equal(at(4.99, 5).why, 'stopped on the other side of a cut (b, not a)');
  assert.equal(at(5, 4.9999).ok, true, 'rounding is not a cut');
});

test('the right time in another scene is not the moment', () => {
  const recorded = { clips: [scene('a', 0, 5), { id: 'stamp', kind: 'clip' }, { id: 'music', kind: 'audio' }], within: [scene('a', 0, 5)] };
  const at = (list, over = {}) => judgeArrival({ asked: 2, landed: 2, clips: () => list, recorded: { ...recorded, ...over } });
  assert.equal(at([scene('a'), { id: 'new caption', kind: 'caption' }]).ok, true, 'adding to the scene, or taking the stamp out, leaves the scene');
  assert.equal(at([scene('intro')]).why, 'shows intro then, not a');
  assert.equal(at([]).why, 'shows nothing then, not a');
  assert.equal(at(undefined).why, 'no longer says what is on screen');
  assert.equal(at([scene('a')], { within: undefined }).ok, true);
  assert.equal(at([{ id: 'stamp' }], { within: undefined }).ok, false, 'a layer over the whole film does not stand for the scene');
  assert.equal(judgeArrival({ asked: 2, landed: 2, clips: () => { throw new Error('x'); } }).ok, true, 'nothing recorded, nothing to compare');
});

/** Enough of a page for embeddedMedia. */
function pageOf(...els) {
  const doc = { baseURI: 'https://app.test/work/', querySelectorAll: (kind) => els.filter((e) => e.localName === kind) };
  return doc;
}
const clip = (o = {}) => ({ localName: 'video', id: '', currentSrc: '', sources: [], closest: () => null, getAttribute() { return this.src ?? null; }, querySelectorAll() { return this.sources.map((s) => ({ getAttribute: () => s })); }, ...o });

test('a clip is named by its file alone, never by its address', () => {
  const secret = 'https://user:pw@cdn.test/t0ken-in-path/intro.mp4?X-Amz-Signature=abc#frag';
  const a = clip({ id: 'intro', currentSrc: secret });
  assert.deepEqual(embeddedMedia(pageOf(a)).describe(a), { kind: 'video', id: 'intro', file: 'intro.mp4', index: 1, of: 1 });
  for (const src of ['blob:https://app.test/5f1c', 'data:video/mp4;base64,AAAA', 'https://cdn.test/v/eyJhbGciOiJIUzI1NiJ9', 'https://cdn.test/' + 'x'.repeat(120) + '.mp4', 'https://cdn.test/a%2Fb%3Ftoken.mp4', '%'])
    assert.equal(embeddedMedia(pageOf()).describe(clip({ currentSrc: src })).file, undefined, src);
});

test('a clip is found again only when it is certain which one it is', () => {
  const one = clip({ currentSrc: 'https://x.test/a.webm' }), two = clip({ currentSrc: 'https://x.test/a.webm' }), other = clip({ id: 'b', currentSrc: 'https://x.test/b.webm' });
  const there = embeddedMedia(pageOf(one, other, two)), media = there.describe(two);
  const elsewhere = embeddedMedia(pageOf(one, other));
  assert.equal(elsewhere.find(elsewhere.describe(two)), null);
  assert.deepEqual(media, { kind: 'video', file: 'a.webm', index: 2, of: 2 });
  assert.equal(there.find(media), two);
  assert.equal(embeddedMedia(pageOf(one)).find(media), null, 'one of the two has gone: this could be either');
  assert.equal(there.find({ kind: 'video', id: 'b', file: 'b.webm', index: 1, of: 1 }), other);
  assert.equal(there.find({ kind: 'video', id: 'was-b', file: 'b.webm', index: 1, of: 1 }), null, 'its id changed');
  assert.equal(there.find({ kind: 'video', id: 'b', file: 'c.webm', index: 1, of: 1 }), null, 'its file changed');
  // Another browser plays another <source> of the same clip.
  const both = clip({ currentSrc: 'https://x.test/a.mp4', sources: ['a.webm', 'a.mp4'] });
  assert.equal(embeddedMedia(pageOf(both)).find({ kind: 'video', file: 'a.webm', index: 1, of: 1 }), both);
});

test('what runs inside the page needs nothing from outside itself', () => {
  for (const fn of [judgeArrival, embeddedMedia, mediaTimeline, resolveTimeline]) assert.doesNotThrow(() => new Function(`return (${fn.toString()})`)());
  assert.equal(new Function(`return (${judgeArrival.toString()})`)()({ asked: 5, landed: 5.1, fps: 60 }).ok, false);
});

test('a clip\'s time is stored with which clip, and printed for the agent', async () => {
  const sent = { time: 1.23456, duration: 4, source: 'media', media: { kind: 'video', id: 'movie', file: 'demo.webm', index: 2, of: 3, url: 'https://x.test/?token=1' } };
  const name = uniqueName('media'), made = await seedNote(name, { comment: 'Cut earlier', extra: { playhead: sent } });
  const { playhead } = await readNote(name, made.id);
  assert.deepEqual(playhead, { time: 1.235, duration: 4, source: 'media', media: { kind: 'video', id: 'movie', file: 'demo.webm', index: 2, of: 3 } });
  assert.deepEqual(playheadRows(playhead), [['time', '1.24 s of 4.00 s'], ['clip', 'video #movie · demo.webm · 2 of 3 with that file on the page: the time is in this video, not in the page']]);
  assert.ok(describeAnnotation({ comment: 'x', playhead }).rows.some(([k]) => k === 'clip'));
  const of = (media, source = 'media') => cleanPlayhead({ time: 1, source, media }).media;
  assert.equal(of({ kind: 'script' }), undefined); assert.equal(of({ kind: 'video' }, 'host'), undefined);
  assert.deepEqual(of({ kind: 'audio', file: 'https://x.test/a.mp3?k=1', index: 3, of: 2 }), { kind: 'audio' });
});

test('a place in a picture keeps both its shares, and the old shape still reads', () => {
  const point = { x: 35.94, y: 50, of: 'video', display: { x: 25, y: 50 }, source: { width: 320, height: 180 } };
  assert.deepEqual(cleanPoint(point), { ...point, x: 35.9 });
  assert.deepEqual(cleanPoint({ x: 1, y: 2, of: 'img', display: { x: 'a' }, source: { width: -1, height: 9 }, region: { x0: 5, x1: 4, y0: 0, y1: 1 } }), { x: 1, y: 2, of: 'img' });
  assert.deepEqual(spotRows({ point }), [['point', '35.9% across, 50% down the video (115, 90 px) · on the page, 25% across and 50% down its element']]);
  assert.deepEqual([areaOf({ point }).x0, displayAreaOf({ point }).x0].map(Math.round), [32, 21], 'the file is searched in one place, the page is drawn on in the other');
  assert.deepEqual(displayAreaOf({ point: { x: 50, y: 50, of: 'img' } }), areaOf({ point: { x: 50, y: 50, of: 'img' } }));
  // A box: a share of the element, and of the picture.
  const box = { x: 0, y: 0, width: 100, height: 100, of: { selector: '#v', x0: 0, x1: 50, y0: 0, y1: 50 } }, region = { x0: 21.9, x1: 50, y0: 0, y1: 50 };
  assert.deepEqual(areaOf({ box, point: { ...point, region } }), region);
  assert.deepEqual(displayAreaOf({ box, point: { ...point, region } }), { x0: 0, x1: 50, y0: 0, y1: 50 });
  assert.deepEqual(spotRows({ box, point: { ...point, region } }), [['part', '21.9–50% across and 0–50% down the video itself, from (70, 0 px) to (160, 90 px)']]);
});

test('a picture says where the page landed, apart from what it was asked for', async () => {
  const page = (moved) => ({ goto: async () => ({ status: () => 200 }), waitForTimeout: async () => {}, screenshot: async () => Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0]),
    evaluate: async () => null,
    evaluateHandle: async () => ({ dispose: async () => {}, evaluate: async (step) => (/tools\.seekInPage\(/.test(step) ? moved : /tools\.pickTarget\(/.test(step) ? false : null) }) });
  const playwright = (moved) => ({ chromium: { launch: async () => ({ newContext: async () => ({ addInitScript: async () => {}, newPage: async () => page(moved) }), close: async () => {} }) } });
  const shot = await captureShot({ url: 'http://localhost/film', playhead: { time: 5 }, playwright: playwright({ ok: true, at: 5.0333333 }), settleMs: 0 });
  assert.deepEqual([shot.time, shot.requested], [5.033, 5]);
});
