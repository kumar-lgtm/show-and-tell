// Notes on clips and animations inside ordinary pages, in Chromium: what is held
// while a note is open and what is not, where in the picture it points, and
// whether a fresh load can be put back at that moment. The clips are silent and
// made here: two seconds of red, then two of blue.
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const skip = !process.env.SHOW_AND_TELL_BROWSER_TESTS || (!!spawnSync('ffmpeg', ['-version']).error && 'needs ffmpeg');
const SECRET = 'sig-3f9a71', ROOT = fileURLToPath(new URL('..', import.meta.url));
const VIDEO = 'muted loop playsinline width="320" height="180"';
const film = (seek) => `<!doctype html><h1 id="cue">Scene one</h1><script>
  let now = 0; const cut = 5, draw = () => { document.getElementById('cue').textContent = now >= cut ? 'Scene two' : 'Scene one'; };
  window.__SHOW_AND_TELL__ = { timeline: { fps: 60, time: () => now, duration: () => 30, playing: () => false, pause() {}, seek(t) { now = ${seek}; draw(); },
    clips: (t) => [t < cut ? { id: 'one', kind: 'scene', start: 0, end: cut } : { id: 'two', kind: 'scene', start: cut, end: 30 }] } };
</script>`;
const framed = (id, then) => `new MutationObserver(() => { ${then}; }).observe(document.getElementById('${id}'), { attributes: true, attributeFilter: ['data-show-and-tell-shot'] })`;
const PAGES = {
  two: `<video id="" class="a" ${VIDEO} autoplay src="/clip.webm?token=${SECRET}"></video><p id="ticks">0</p><video class="b" ${VIDEO} autoplay src="/clip.webm?token=${SECRET}"></video>
    <script>setInterval(() => { ticks.textContent = Number(ticks.textContent) + 1; }, 50)</script>`,
  controls: `<video id="movie" controls ${VIDEO} src="/clip.webm"></video><audio id="voice" style="display:block;padding:20px;background:#eee" controls loop src="/quiet.wav"></audio><h1 id="plain">Words</h1>`,
  crop: `<style>video{display:block;margin:0 0 30px}</style>
    <video id="cover" muted width="200" height="200" style="object-fit:cover" src="/clip.webm"></video>
    <div style="transform:scale(.5);transform-origin:0 0;height:130px"><video id="placed" muted style="box-sizing:border-box;width:240px;height:240px;padding:15px;border:5px solid;object-fit:cover;object-position:calc(100% - 10px) 0" src="/clip.webm"></video></div>
    <video id="bars" muted width="200" height="200" style="object-fit:contain;object-position:50% 100%;background:#ddd" src="/clip.webm"></video>
    <video id="turned" muted width="160" height="90" style="rotate:90deg;margin:60px" src="/clip.webm"></video>`,
  motion: `<style>@keyframes drift{to{transform:translateX(300px)}} @keyframes spin{to{transform:rotate(1turn)}} @keyframes glow{to{opacity:.4}}
      #ride{width:320px;animation:drift 8s linear infinite} #ride.off{animation-play-state:paused} #head::before{content:"• ";display:inline-block;animation:glow 5s linear infinite} #other{width:40px;height:40px;background:#a33;animation:spin 6s linear infinite}</style>
    <div id="ride"><h1 id="head">Moving title</h1></div><div id="other"></div><p id="ticks">0</p>
    <script>head.animate([{ letterSpacing: '0px' }, { letterSpacing: '4px' }], { duration: 7000, iterations: Infinity }); setInterval(() => { ticks.textContent = Number(ticks.textContent) + 1; }, 50)</script>`,
};
const RAW = {
  '/pair': () => `<!doctype html><video id="movie" muted width="280" height="160" src="/clip.webm"></video>
    <video id="hero" muted width="280" height="160" src="/clip.webm"></video>`,
  '/one': () => `<!doctype html><video id="movie" muted playsinline autoplay loop width="320" height="180" src="/clip.webm"></video>`,
  '/no-callback': () => RAW['/one']() + '<script>movie.requestVideoFrameCallback = undefined</script>',
  '/lazy': () => `<!doctype html><video id="movie" muted playsinline preload="none" width="320" height="180" src="/clip.webm"></video>`,
  '/renamed': () => `<!doctype html><video id="hero" muted playsinline width="320" height="180" src="/clip.webm"></video>`,
  '/restless': () => `<!doctype html><video id="movie" muted playsinline loop width="320" height="180" src="/clip.webm"></video><script>setInterval(() => movie.play(), 20)</script>`,
  // Still when the seek is checked, moving again once the target is being framed.
  '/wakes': () => `<!doctype html><video id="movie" muted playsinline loop width="320" height="180" src="/clip.webm"></video><script>${framed('movie', 'movie.play()')}</script>`,
  '/runs-on': () => film('t') + `<script>${framed('cue', 'now += 1')}</script>`,
  '/missing': () => `<!doctype html><video id="movie" muted width="320" height="180" src="/gone/clip.webm"></video>`,
  '/exact': () => film('t'), '/late': () => film('t + 0.10'), '/frame-late': () => film('t + 1 / 60'), '/frame-early': () => film('t - 1 / 60'),
};

describe('moments in ordinary pages', { skip, concurrency: 2, timeout: 60000 }, () => {
  let browser, server, origin, app, project, captureShot, playwright, clip, seed;
  before(async () => {
    playwright = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
    seed = await import('./_seed.mjs');
    const { createReviewApp } = await import('../server/app.js'), { openProject } = await import('../server/agent.js');
    ({ captureShot } = await import('../server/shots.js'));
    const made = spawnSync('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'color=red:s=320x180:r=30:d=2', '-f', 'lavfi', '-i', 'color=blue:s=320x180:r=30:d=2', '-filter_complex', '[0][1]concat=n=2:v=1:a=0', '-an', '-c:v', 'libvpx', '-g', '15', join(seed.STORE, 'clip.webm')]); // to a file: a piped one has no length
    assert.equal(made.status, 0, String(made.stderr)); clip = readFileSync(join(seed.STORE, 'clip.webm'));
    const wav = Buffer.alloc(44 + 32000); // two seconds of silence
    wav.write('RIFF', 0); wav.writeUInt32LE(36 + 32000, 4); wav.write('WAVEfmt ', 8); wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(8000, 24); wav.writeUInt32LE(16000, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34); wav.write('data', 36); wav.writeUInt32LE(32000, 40);
    server = createServer((req, res) => {
      const { pathname } = new URL(req.url, 'http://x');
      if (pathname.startsWith('/__review/')) return app.handler(req, res, pathname.slice(9));
      const file = { '/clip.webm': clip, '/quiet.wav': wav }[pathname];
      if (file) {
        const [, a, b] = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '') || [], from = Number(a || 0), to = b ? Math.min(Number(b), file.length - 1) : file.length - 1;
        res.writeHead(a ? 206 : 200, { 'Content-Type': pathname.endsWith('wav') ? 'audio/wav' : 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Length': to - from + 1, ...(a ? { 'Content-Range': `bytes ${from}-${to}/${file.length}` } : {}) });
        return res.end(file.subarray(from, to + 1));
      }
      if (/^\/(toolbar(?:\/native)?|server)\/[\w-]+\.js$/.test(pathname)) { res.writeHead(200, { 'Content-Type': 'text/javascript' }); return res.end(readFileSync(ROOT + pathname)); }
      const body = PAGES[pathname.slice(1)], html = body ? `<!doctype html><meta charset="utf-8"><script src="/__review/loader.js"></script><body style="margin:40px;font:16px system-ui">${body}` : RAW[pathname]?.();
      res.writeHead(html ? 200 : 404, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); res.end(html || '');
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    origin = `http://127.0.0.1:${server.address().port}`;
    const name = seed.uniqueName('moments'), src = seed.tree({ 'index.html': '' });
    app = createReviewApp({ name, base: '/__review', origins: [origin], src });
    project = openProject(name, { src });
    browser = await playwright.chromium.launch();
  });
  after(async () => { await browser?.close(); server?.closeAllConnections(); server?.close(); seed?.cleanup(); });

  async function visit(t, path) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 900 } });
    t.after(() => page.close());
    page.setDefaultTimeout(8000);
    page.errors = []; page.on('pageerror', (e) => page.errors.push(e.message));
    await page.addInitScript(() => localStorage.setItem('feedback-toolbar-reviewer', 'BK'));
    // Sample on both sides of the toolbar's capture listener. The video
    // clock can tick while Chromium dispatches a single pointerdown.
    if (path === '/two') await page.addInitScript(() => addEventListener('pointerdown', () => {
      window.beforePress = document.querySelector('.b').currentTime;
    }, { capture: true, once: true }));
    await page.goto(origin + path);
    await page.waitForFunction(() => window.__SAT_REVIEW__ && [...document.querySelectorAll('video,audio')].every((v) => v.readyState >= 2));
    await page.keyboard.press('ControlOrMeta+Shift+F');
    await page.locator('[data-review=inbox]').waitFor();
    await page.waitForTimeout(350);
    return page;
  }
  const field = (page) => page.locator('[data-annotation-popup] textarea');
  const closed = (page) => page.waitForFunction(() => !document.querySelector('[data-annotation-popup]'));
  async function press(page, selector, x, y) {
    const box = await page.locator(selector).boundingBox();
    await page.mouse.move(box.x + (x ?? box.width / 2), box.y + (y ?? box.height / 2));
    await page.waitForTimeout(80);
    await page.mouse.down(); await page.mouse.up();
    await field(page).waitFor();
  }
  async function add(page, text) {
    await field(page).fill(text); await field(page).press('Enter'); await closed(page);
    for (let i = 0; i < 60; i++) { const note = project.items().find((n) => n.comment === text); if (note) return note; await page.waitForTimeout(50); }
    assert.fail('the note did not reach the server: ' + text);
  }
  const state = (page, selector) => page.locator(selector).evaluate((v) => ({ t: v.currentTime, paused: v.paused }));

  test('two clips play: the one pressed stops at that moment, the other and the page run on', async (t) => {
    const page = await visit(t, '/two');
    await page.evaluate(() => addEventListener('pointerdown', () => { window.pressed = document.querySelector('.b').currentTime; }, { capture: true, once: true }));
    await press(page, '.b');
    const [b, a, ticks] = [await state(page, '.b'), await state(page, '.a'), Number(await page.locator('#ticks').innerText())];
    await page.waitForTimeout(400);
    const [b2, a2] = [await state(page, '.b'), await state(page, '.a')];
    const [start, end] = await page.evaluate(() => [window.beforePress, window.pressed]);
    assert.equal(b.paused, true); assert.equal(b2.t, b.t, 'it stays there');
    const afterStart = b.t >= start - 0.005, beforeEnd = b.t <= end + 0.005;
    assert.ok(start <= end ? afterStart && beforeEnd : afterStart || beforeEnd, `held at ${b.t}, press spanned ${start} to ${end} (looping)`);
    assert.equal(a2.paused, false); assert.notEqual(a2.t, a.t, 'the other clip is not theirs to stop');
    assert.ok(Number(await page.locator('#ticks').innerText()) > ticks + 3, 'the page\'s timers run on');
    const note = await add(page, 'Cut this earlier');
    assert.ok(note.playhead.presented <= note.playhead.time + 0.002 && note.playhead.presented > note.playhead.time - 0.035, JSON.stringify(note.playhead));
    assert.ok(Math.abs(note.playhead.time - b.t) < 0.002); assert.ok(Math.abs(note.playhead.duration - 4) < 0.1);
    assert.equal(note.playhead.playing, true);
    assert.deepEqual(note.playhead.media, { kind: 'video', file: 'clip.webm', index: 2, of: 2 });
    assert.ok(!JSON.stringify([note.playhead, note.point]).includes(SECRET), 'no part of a signed address');
    assert.match(project.describe(note), /\n {2}time: [\d.]+ s of 4\.\d\d s .*\n {2}clip: video · clip\.webm · 2 of 2 with that file/);
    await page.waitForFunction(() => !document.querySelector('.b').paused, null, { timeout: 2000 });
    // Cancel gives it back too.
    await press(page, '.a', 60, 60);
    assert.equal((await state(page, '.a')).paused, true); assert.equal((await state(page, '.b')).paused, false);
    await page.locator('[data-annotation-popup]').getByText('Cancel', { exact: true }).click(); await closed(page);
    await page.waitForFunction(() => !document.querySelector('.a').paused, null, { timeout: 2000 });
    assert.deepEqual(page.errors, []);
  });

  test('a clip the reviewer moved, played or had paused is left as they have it', async (t) => {
    const page = await visit(t, '/controls');
    const movie = (fn) => page.locator('#movie').evaluate(fn);
    // Paused before: it stays paused, though the press is on its own controls' area.
    await movie((v) => { v.pause(); v.currentTime = 1; }); await page.waitForTimeout(150);
    await press(page, '#movie', 40, 40);
    const note = await add(page, 'Paused already');
    assert.equal(note.playhead.time, 1); assert.equal(note.playhead.playing, undefined); assert.equal(note.playhead.media.id, 'movie');
    await page.waitForTimeout(150); assert.deepEqual(await state(page, '#movie'), { t: 1, paused: true });
    // Moved while the note is open, and back near where it was: still their doing.
    await movie((v) => v.play()); await press(page, '#movie', 100, 60);
    assert.equal((await state(page, '#movie')).paused, true);
    await page.waitForFunction(() => !document.getElementById('movie').seeking); // the hold's own step back has landed
    await movie(async (v) => { const at = v.currentTime; for (const to of [3.5, at]) { v.currentTime = to; await new Promise((r) => v.addEventListener('seeked', r, { once: true })); } });
    await add(page, 'Moved'); await page.waitForTimeout(150); assert.equal((await state(page, '#movie')).paused, true);
    // Played while it is open: it goes on playing, from where it is.
    await movie((v) => v.play()); await press(page, '#movie', 160, 60); await movie((v) => v.play()); await page.waitForTimeout(100);
    await add(page, 'Played'); assert.equal((await state(page, '#movie')).paused, false);
    // Words beside it: the clip is not what they mean.
    await press(page, '#plain'); assert.equal((await state(page, '#movie')).paused, false);
    assert.equal((await add(page, 'Words')).playhead, undefined);
    // A sound has a moment too. Chromium keeps a press on the control strip itself from the page, so this is beside it.
    await movie((v) => v.pause()); await page.locator('#voice').evaluate((a) => { a.muted = true; return a.play(); });
    await press(page, '#voice', 150, 9); assert.equal((await state(page, '#voice')).paused, true);
    const sound = await add(page, 'Too long a pause');
    assert.deepEqual(sound.playhead.media, { kind: 'audio', id: 'voice', file: 'quiet.wav', index: 1, of: 1 });
    await page.waitForFunction(() => !document.getElementById('voice').paused, null, { timeout: 2000 });
    assert.deepEqual(page.errors, []);
  });

  test('a cropped, padded, scaled or turned clip: the place in its picture, and on the page', async (t) => {
    const page = await visit(t, '/crop');
    const near = (got, want, what) => { for (const k of Object.keys(want)) assert.ok(Math.abs(got[k] - want[k]) < 0.4, `${what} ${k}: ${got[k]}, not ${want[k]}`); };
    const at = async (id, x, y) => { await press(page, '#' + id, x, y); return (await add(page, 'Here in ' + id)).point; };
    // 200 px high, 320×180 is 355.56 px wide: 77.78 px are trimmed on each side.
    const cover = await at('cover', 50, 100);
    near(cover, { x: (77.78 + 50) / 3.5556, y: 50 }, 'cover'); near(cover.display, { x: 25, y: 50 }, 'cover, on the page');
    assert.deepEqual(cover.source, { width: 320, height: 180 });
    // Drawn at half size: 200 px of content inside 20 px of edge, its picture 10 px in from the right.
    near(await at('placed', 60, 35), { x: (100 - (200 - 355.56 - 10)) / 3.5556, y: 25 }, 'placed');
    // Bars above: the picture is the bottom 112.5 px.
    const bars = await at('bars', 100, 87.5 + 28.125);
    near(bars, { x: 50, y: 25 }, 'bars'); near(bars.display, { y: 57.8 }, 'bars, on the page');
    // Turned a quarter: right along the picture is down the page.
    near(await at('turned', 67.5, 40), { x: 25, y: 25 }, 'turned');
    // A box over the left half of what shows.
    const r = await page.locator('#cover').boundingBox();
    await page.mouse.move(r.x + 4, r.y + 4); await page.mouse.down(); await page.mouse.move(r.x + 60, r.y + 60, { steps: 4 }); await page.mouse.move(r.x + 100, r.y + 196, { steps: 4 }); await page.mouse.up();
    await field(page).waitFor();
    const note = await add(page, 'This half');
    near(note.box.of, { x0: 2, x1: 50, y0: 2, y1: 98 }, 'box on the page'); near(note.point.region, { x0: (77.78 + 4) / 3.5556, x1: 50, y0: 2, y1: 98 }, 'box in the picture');
    assert.match(project.describe(note), /\n {2}part: 23–50% across/);
    assert.deepEqual(page.errors, []);
  });

  test('an animated title stands still while the note is open; everything else moves on', async (t) => {
    const page = await visit(t, '/motion');
    const look = () => page.evaluate(() => ({ x: head.getBoundingClientRect().x, spin: other.getAnimations()[0].currentTime, ticks: Number(ticks.textContent),
      rates: [...ride.getAnimations({ subtree: true })].map((a) => a.playbackRate), states: [...ride.getAnimations({ subtree: true })].map((a) => a.playState) }));
    const free = await look(); await page.waitForTimeout(150); assert.ok((await look()).x > free.x + 2, 'it moves by itself');
    await page.evaluate(() => addEventListener('pointerdown', () => { window.pressedX = head.getBoundingClientRect().x; }, { capture: true, once: true }));
    await press(page, '#head', 60);
    const first = await look(); await page.waitForTimeout(500); const last = await look();
    assert.equal(last.x, first.x); assert.ok(Math.abs(first.x - await page.evaluate(() => window.pressedX)) < 0.5, 'where it was pressed');
    assert.deepEqual(first.rates, [0, 0, 0], 'the box around it, the title and its ::before');
    assert.ok(last.spin > first.spin + 300, 'another animation runs on'); assert.ok(last.ticks > first.ticks + 3, 'so do timers');
    assert.equal((await add(page, 'Reduce the travel')).playhead, undefined);
    const back = await look(); assert.deepEqual(back.rates, [1, 1, 1]); assert.deepEqual(back.states, ['running', 'running', 'running']);
    await page.waitForTimeout(150); assert.ok((await look()).x > back.x + 2);
    // The page's own way of pausing it still works afterwards.
    assert.equal(await page.evaluate(() => { ride.classList.add('off'); return ride.getAnimations()[0].playState; }), 'paused');
    // And one the page paused under an open note stays paused.
    await page.evaluate(() => ride.classList.remove('off')); await press(page, '#head', 60);
    await page.evaluate(() => ride.classList.add('off')); await add(page, 'Paused under it');
    assert.deepEqual(await page.evaluate(() => { const [a] = ride.getAnimations(); return [a.playState, a.playbackRate]; }), ['paused', 1]);
    assert.deepEqual(page.errors, []);
  });

  test('many pointer moves in a frame are one look under the pointer', async (t) => {
    const page = await visit(t, '/controls');
    await page.keyboard.press('ControlOrMeta+Shift+F'); await page.waitForTimeout(350);
    const looks = await page.evaluate(async () => {
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))), own = document.elementsFromPoint; let n = 0;
      document.elementsFromPoint = function (...a) { n++; return own.apply(this, a); };
      try { await frame(); n = 0; for (let i = 0; i < 40; i++) document.body.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, clientX: 60 + i, clientY: 80 })); await frame(); return n; } finally { delete document.elementsFromPoint; }
    });
    assert.ok(looks >= 1 && looks <= 2, `${looks} looks for 40 moves`);
  });

  // ---- a fresh load, put back at the moment ----------------------------------
  const media = { kind: 'video', id: 'movie', file: 'clip.webm', index: 1, of: 1 }, moment = (time, over = {}) => ({ time, source: 'media', media: { ...media, ...over } });
  const shoot = (path, playhead) => captureShot({ url: origin + path, viewport: { width: 700, height: 500 }, selectors: ['#movie', '#hero', '#cue'], playwright, playhead, settleMs: 50, timelineWaitMs: 900, seekTimeoutMs: 1500,
    inspection: { browser, prepare: async () => {}, measure: async (page, size, focus, timing) => ({ ...timing, found: !!focus, ...await page.evaluate(() => {
      const v = document.querySelector('video'); if (!v) return { cue: document.querySelector('#cue').textContent };
      const c = document.createElement('canvas'); c.width = c.height = 1; const x = c.getContext('2d'); x.drawImage(v, 0, 0, 1, 1); const [r, , b] = x.getImageData(0, 0, 1, 1).data;
      return { colour: r > b ? 'red' : 'blue', at: v.currentTime, paused: v.paused };
    }) }) } });

  test('a clip is moved to the frame the note is about, either side of its cut', async () => {
    const [red, blue, lazy] = await Promise.all([shoot('/one', moment(1.95)), shoot('/one', moment(2.05)), shoot('/lazy', moment(3))]);
    assert.deepEqual([red.colour, red.paused, red.found, red.unsettled], ['red', true, true, false]); assert.equal(blue.colour, 'blue'); assert.equal(lazy.colour, 'blue');
    assert.ok(red.presented < 2 && blue.presented >= 2, `decoded frames straddle the cut: ${red.presented}, ${blue.presented}`);
    await assert.rejects(shoot('/one', { ...moment(2.05), presented: red.presented }), /displayed video frame/);
    assert.equal((await shoot('/one', { ...moment(2.05), presented: blue.presented })).presented, blue.presented);
    for (const [shot, time] of [[red, 1.95], [blue, 2.05], [lazy, 3]]) { assert.equal(shot.requested, time); assert.equal(shot.time, Math.round(shot.at * 1000) / 1000, 'the time is the clip\'s, read back'); assert.ok(Math.abs(shot.time - time) < 0.01); }
  });

  test('a paused seek with no compositor callback still verifies the decoded frame', async () => {
    const shot = await shoot('/no-callback', moment(2.05));
    assert.equal(shot.colour, 'blue');
    assert.equal(shot.presented, 2.033, 'frame 61 of the 30 fps fixture');
  });

  test('a clip that cannot be put back is a reason, never a picture', async () => {
    const no = (path, playhead, why) => assert.rejects(shoot(path, playhead), why);
    await no('/pair', moment(2, { id: 'hero', index: 2, of: 2 }), /different media element/);
    await Promise.all([
      no('/renamed', moment(1), /no longer has the video this note is on \(clip\.webm\).*cannot be photographed.*--shot-file/s),
      no('/one', moment(1, { file: 'other.webm' }), /no longer has the video this note is on \(other\.webm\)/),
      no('/one', moment(9), /is 4\.\d\d s long now/),
      no('/missing', moment(1), /did not load/),
      no('/restless', moment(1), /keeps playing its video/),
      no('/exact', moment(1), /no longer has the video/),
    ]);
  });

  test('a page that starts its clip or film again before the picture is taken is caught', async () => {
    const plain = (path, playhead) => captureShot({ url: origin + path, viewport: { width: 700, height: 500 }, selectors: ['#movie', '#cue'], playwright, playhead, settleMs: 50, timelineWaitMs: 900, seekTimeoutMs: 1500 });
    await Promise.all([
      assert.rejects(shoot('/wakes', moment(1)), /keeps playing its video/), assert.rejects(plain('/wakes', moment(1)), /keeps playing its video/),
      assert.rejects(plain('/runs-on', { time: 3, fps: 60 }), /did not stay still.*cannot be photographed/s),
    ]);
    const still = await plain('/one', moment(1)); assert.deepEqual([still.time, still.requested, still.found], [1, 1, true]);
  });

  test('a film: one frame off is accepted inside a scene, and refused across a cut', async () => {
    const at = (path, time, clips = [{ id: time < 5 ? 'one' : 'two', kind: 'scene' }]) => shoot(path, { time, fps: 60, clips });
    const exact = await at('/exact', 5); assert.deepEqual([exact.time, exact.requested, exact.cue], [5, 5, 'Scene two']);
    const inside = await at('/frame-late', 3); assert.deepEqual([inside.time, inside.requested, inside.cue], [3.017, 3, 'Scene one'], 'both times are kept');
    await Promise.all([
      assert.rejects(at('/late', 5), /stopped at 5\.10 s instead, 6 frames away.*cannot be photographed/s),
      assert.rejects(at('/frame-early', 5), /other side of a cut \(one, not two\)/),
      assert.rejects(at('/frame-late', 4.99), /other side of a cut \(two, not one\)/),
      assert.rejects(at('/exact', 3, [{ id: 'intro', kind: 'scene' }]), /shows one then, not intro/),
      assert.rejects(at('/one', 3), /has no timeline to move/),
    ]);
  });

  test('the live check measures a clip at its moment, and leaves one it cannot reach to a person', async () => {
    const { snapshot, compare } = await import('../server/live-check.js');
    const look = (path, playhead) => snapshot({ note: { id: 'n1', url: origin + path, elementPath: playhead.media ? '#movie' : '#cue', viewport: { width: 700, height: 500 }, playhead }, src: seed.STORE, origin, signal: new AbortController().signal });
    const [good, before, late, renamed] = await Promise.all([look('/one', moment(2.5)), look('/exact', { time: 5, fps: 60 }), look('/late', { time: 5, fps: 60 }), look('/late', { time: 3, clips: [{ id: 'intro', kind: 'scene' }] })]);
    assert.equal(good.problem, undefined); assert.deepEqual(good.frames.map((f) => [f.found, f.time, f.requested]), [[true, 2.5, 2.5], [true, 2.5, 2.5]]);
    assert.equal(before.problem, undefined);
    for (const after of [late, renamed]) { assert.ok(after.problem); assert.equal(compare(before, after).status, 'unavailable', 'not passed, not failed'); }
  });

  test('the toolbar goes back by the same rule, and says where it landed', async (t) => {
    const page = await browser.newPage(); t.after(() => page.close());
    const go = async (path, time, playhead) => { await page.goto(origin + path); return page.evaluate(async ([at, p]) => { const m = await import('/toolbar/playhead.js'); const r = await m.seekMoment(at, { playhead: p, wait: 500, seekMs: 1500 }); return { ...r, said: await m.showMoment(at, { playhead: p, wait: 500, seekMs: 1500 }) }; }, [time, playhead]); };
    const there = await go('/one', 2.5, moment(2.5)); assert.equal(there.ok && there.said, true); assert.ok(Math.abs(there.landed - 2.5) < 0.01);
    assert.equal(await page.evaluate(() => movie.paused), true);
    assert.deepEqual(await go('/renamed', 1, moment(1)), { ok: false, requested: 1, why: 'no longer has the video this note is on', said: false });
    const late = await go('/late', 5); assert.deepEqual([late.ok, late.requested, late.landed, late.said], [false, 5, 5.1, false]);
    assert.match((await go('/frame-early', 5)).why, /other side of a cut/);
    assert.equal((await go('/exact', 3, { time: 3, clips: [{ id: 'one', kind: 'scene' }] })).ok, true);
    assert.equal((await go('/exact', 3, { time: 3, clips: [{ id: 'intro', kind: 'scene' }] })).said, false);
  });
});
