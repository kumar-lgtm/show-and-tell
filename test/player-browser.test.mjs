// The player in Chromium with a film made here: whole frames, cuts, a marked
// part, notes that belong to their moment, and a new render swapped in place.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
import { startPreview, stopPreview } from './_preview.mjs';
import { mkdtempSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const skip = !process.env.SHOW_AND_TELL_BROWSER_TESTS || (!!spawnSync('ffmpeg', ['-version']).error && 'needs ffmpeg');
test('open a film: step by frame, leave notes on moments, see a new render', { skip, timeout: 90000 }, async (t) => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { CLI, STORE, cleanup, cli } = await import('./_seed.mjs');
  const { picturesOf } = await import('../server/pictures.js');
  const dir = mkdtempSync(join(STORE, 'film-')), file = join(dir, 'a film.mp4');
  const make = (out, second, first = 2) => { const r = spawnSync('ffmpeg', ['-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x20304a:s=640x360:r=25:d=' + first, '-f', 'lavfi', '-i', `color=c=0xb8c4a0:s=640x360:r=25:d=${second}`, '-f', 'lavfi', '-i', `sine=d=${first + second}`,
    '-filter_complex', '[0][1]concat=n=2:v=1:a=0,format=yuv420p[v]', '-map', '[v]', '-map', '2:a', '-c:v', 'libx264', '-c:a', 'aac', out], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  make(file, 2);
  writeFileSync(join(dir, 'secret.txt'), 'private');
  let child, origin, browser;
  t.after(async () => {
    try { await browser?.close(); } finally { await stopPreview(child); cleanup(); }
  });
  ({child, origin} = await startPreview(CLI, 'open', dir, '--name', 'film'));
  browser = await chromium.launch();

  // Only the listed media can be asked for.
  for (const path of ['/view/secret.txt', '/__player/media?file=secret.txt', '/__player/media?file=../film.sqlite', '/view/%2e%2e%2f%2e%2e%2fetc%2fpasswd', '/__player/info?file=/etc/passwd'])
    assert.equal((await fetch(origin + path)).status, 404, path);
  const part = await fetch(origin + '/__player/media?file=a%20film.mp4', { headers: { Range: 'bytes=0-99' } });
  assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 100);

  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(15000);
  const errors = []; p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(origin);
  const film = (fn, arg) => p.evaluate(`(${fn})(window.__SHOW_AND_TELL__.timeline, ${JSON.stringify(arg)})`);
  await p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SHOW_AND_TELL__?.timeline?.duration() > 0);
  assert.equal(await film((f) => f.fps()), 25);
  await film((f, at) => f.seek(at), 1.0);
  await p.keyboard.press('ArrowRight'); await p.waitForFunction(() => Math.abs(window.__SHOW_AND_TELL__.timeline.time() - 1.04) < 1e-6);
  await p.keyboard.press('Shift+ArrowRight'); await p.waitForFunction(() => Math.abs(window.__SHOW_AND_TELL__.timeline.time() - 2.04) < 1e-6);
  await p.locator('#cutback').waitFor(); // the cuts have been found
  await p.keyboard.press('['); await p.waitForFunction(() => window.__SHOW_AND_TELL__.timeline.time() === 2);
  assert.deepEqual((await film((f) => f.clips(2.5))).map((c) => [c.id, c.start, c.end]), [['shot 2', 2, 4]]);

  const inbox = p.locator('[data-review=inbox]');
  await p.keyboard.press('Control+Shift+f'); await inbox.waitFor();
  const note = async (time, x, text) => {
    await film((f, at) => f.seek(at), time); await p.waitForTimeout(450);
    const box = await p.locator('#media').boundingBox();
    await p.mouse.click(box.x + box.width * x, box.y + box.height / 2);
    const field = p.locator('[data-annotation-popup] textarea');
    await field.fill(text); await p.waitForTimeout(200);
    assert.match(await p.locator('[data-annotation-popup]').innerText(), /frame \d+/);
    await field.press('Enter'); await field.waitFor({ state: 'hidden' });
  };
  // Review has the keys: I is Inbox and the arrows hold still, until the player's own controls have focus.
  const still = await film((f) => f.time());
  await p.keyboard.press('i'); await p.waitForTimeout(200); assert.equal(await inbox.getAttribute('aria-pressed'), 'true');
  await p.keyboard.press('i'); await p.evaluate(() => document.activeElement.blur()); await p.keyboard.press('ArrowRight'); await p.keyboard.press('Space'); await p.waitForTimeout(150);
  assert.equal(await film((f) => f.time()), still); assert.equal(await film((f) => f.playing()), false); assert.equal(await film((f) => f.range()), undefined);
  await p.locator('#track').focus(); await p.keyboard.press('ArrowRight'); await p.waitForFunction((t) => Math.abs(window.__SHOW_AND_TELL__.timeline.time() - t - .04) < 1e-6, still);
  await p.keyboard.press('i'); await p.keyboard.press('Shift+ArrowRight'); await p.waitForTimeout(150); await p.keyboard.press('o');
  assert.ok((await film((f) => f.range())).end > still); assert.equal(await inbox.getAttribute('aria-pressed'), 'false'); await p.locator('#clear').click();
  // A finished film has no editable CSS. Voice remains available while the track has focus.
  await p.locator('#track').focus(); await p.keyboard.press('v');
  await p.locator('[data-mode=voice][aria-pressed=true]').waitFor();
  await p.keyboard.press('c');
  await p.locator('[data-mode=comment][aria-pressed=true]').waitFor();
  // The volume keeps a slider's own arrows.
  await p.locator('#volume').focus(); const at = await film((f) => f.time()); await p.keyboard.press('ArrowLeft'); assert.equal(await p.locator('#volume').inputValue(), '0.95'); assert.equal(await film((f) => f.time()), at);
  await note(1, .25, 'First');
  await note(3, .25, 'Second, at the same place in another shot');
  await p.locator('.pin').nth(1).waitFor();
  const notes = JSON.parse(cli(['feedback', 'film', 'json']).out).sort((a, b) => a.playhead.time - b.playhead.time);
  assert.deepEqual(notes.map((n) => [n.comment, n.playhead.time, n.playhead.frame, n.media.file]), [['First', 1, 25, 'a film.mp4'], ['Second, at the same place in another shot', 3, 75, 'a film.mp4']]);
  assert.ok(notes.every((n) => Math.abs(n.point.x - 25) < .5 && Math.abs(n.point.y - 50) < .5 && n.point.of === 'video'));
  const markers = p.locator('[data-annotation-marker]');
  await p.waitForFunction(() => document.querySelectorAll('[data-annotation-marker]').length === 1);
  await film((f) => f.seek(0)); await p.waitForFunction(() => document.querySelectorAll('[data-annotation-marker]').length === 0);
  await film((f) => f.seek(1)); await markers.first().waitFor();
  for (let i = 0; i < 40 && !picturesOf('film', notes[0].id).strip; i++) await p.waitForTimeout(100);
  const list = cli(['feedback', 'film', 'list']).out;
  assert.match(list, /picture: .*moment-\d+\.jpg/); assert.match(list, /strip: .*strip-\d+\.jpg/); assert.match(list, /point: 25% across, 50% down the video \(160, 180 px\)/);

  // A part, then a longer render under the same name, at the same moment.
  await p.keyboard.press('Control+Shift+f');
  await film((f) => f.seek(.4)); await p.keyboard.press('i'); await film((f) => f.seek(1.2)); await p.keyboard.press('o');
  assert.deepEqual(await film((f) => f.range()), { start: .4, end: 1.2 });
  await film((f) => f.seek(3));
  make(join(dir, '.next.mp4'), 3); renameSync(join(dir, '.next.mp4'), file);
  await p.waitForFunction(() => Math.abs(window.__SHOW_AND_TELL__.timeline.duration() - 5) < .1);
  await p.waitForFunction(() => window.__SHOW_AND_TELL__.timeline.time() === 3);

  // Hold the first shot a second longer: the note in the second shot goes with its picture.
  make(join(dir, '.next.mp4'), 3, 3); renameSync(join(dir, '.next.mp4'), file);
  await p.waitForFunction(() => Math.abs(window.__SHOW_AND_TELL__.timeline.duration() - 6) < .1);
  await p.waitForFunction(() => /0:04\.00/.test(document.querySelectorAll('.pin')[1]?.title || ''));
  assert.match(await p.locator('.pin').nth(0).getAttribute('title'), /^0:01\.00/);
  await p.keyboard.press('Control+Shift+f'); await inbox.waitFor();
  await film((f) => f.seek(3)); await p.waitForFunction(() => document.querySelectorAll('[data-annotation-marker]').length === 0);
  await film((f) => f.seek(4)); await p.waitForFunction(() => document.querySelectorAll('[data-annotation-marker]').length === 1);
  await p.keyboard.press('Control+Shift+f');
  if (process.env.SHOW_AND_TELL_SCREENSHOTS) { await p.screenshot({ path: join(process.env.SHOW_AND_TELL_SCREENSHOTS, 'player.png') }); }
  await p.setViewportSize({ width: 390, height: 844 }); await p.waitForTimeout(400);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  const small = await p.evaluate(() => [...document.querySelectorAll('.row button')].filter((b) => b.offsetParent).map((b) => b.getBoundingClientRect()).filter((r) => r.height < 44 || r.right > innerWidth).length);
  assert.equal(small, 0, 'every control fits a phone and a thumb');
  if (process.env.SHOW_AND_TELL_SCREENSHOTS) await p.screenshot({ path: join(process.env.SHOW_AND_TELL_SCREENSHOTS, 'player-phone.png') });
  assert.deepEqual(errors, []);
});
