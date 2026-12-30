// The page `show-and-tell open <file>` serves: one finished film, sound or
// picture, stepped by its own frames, with the review toolbar on it. It tells
// the toolbar what is playing through the same hook any page can use
// (server/playhead.js), so notes carry the frame, the shot and a chosen part.
const $ = (id) => document.getElementById(id);
const file = decodeURIComponent(location.pathname.replace(/^\/view\//, ''));
const api = (path) => '/__player/' + path + '?file=' + encodeURIComponent(file);
const icon = (d) => '<svg viewBox="0 0 24 24" aria-hidden="true">' + d + '</svg>';
const ICONS = { play: '<path d="M8 5v14l11-7z" fill="currentColor"/>', pause: '<path d="M8 5v14M16 5v14" stroke-width="3.4"/>', back: '<path d="m14 6-6 6 6 6M18 6v12"/>', next: '<path d="m10 6 6 6-6 6M6 6v12"/>',
  cutback: '<path d="m18 6-6 6 6 6M11 6l-6 6 6 6"/>', cutnext: '<path d="m6 6 6 6-6 6M13 6l6 6-6 6"/>', loop: '<path d="M5 11a6 6 0 0 1 6-6h7M15 2l3 3-3 3M19 13a6 6 0 0 1-6 6H6M9 22l-3-3 3-3"/>',
  sound: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11"/>', mute: '<path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5zM16 10l4 4M20 10l-4 4"/>' };
for (const id of ['back', 'next', 'cutback', 'cutnext', 'loop']) $(id).innerHTML = icon(ICONS[id]);

let info = await fetch(api('info')).then((r) => r.json());
let media = null, part = {}, notes = [];
const film = () => info.kind === 'video', timed = () => info.kind !== 'image';
document.title = file.split('/').at(-1);
$('name').textContent = document.title;
if (info.files?.length > 1) {
  $('name').hidden = true; $('files').hidden = false;
  for (const f of info.files) $('files').add(new Option(f, f, f === file, f === file));
  $('files').onchange = () => { location.href = '/view/' + $('files').value.split('/').map(encodeURIComponent).join('/'); };
}

// ---- time, in whole frames ---------------------------------------------------
// A film is asked for the middle of a frame, so rounding never lands on its
// neighbour, and reports the start of the frame that is showing.
const length = () => info.duration || media?.duration || 0;
const frameNow = () => Math.min((info.frames || 1) - 1, Math.floor(media.currentTime * info.fps + 0.01));
// While a file is loading it has no time yet: the place asked for last is where it will open.
let wanted = 0; const loading = () => !media || media.readyState < 1;
// Frames at any distance (a screen recording) can't be counted: those go by the clock.
const even = () => film() && !info.uneven;
const now = () => (loading() ? wanted : even() ? frameNow() / info.fps : media.currentTime);
function seek(t) {
  t = Math.max(0, Math.min(length(), Number(t) || 0));
  if (loading()) { wanted = t; return Promise.resolve(); }
  const to = even() ? (Math.min(info.frames - 1, Math.round(t * info.fps)) + 0.5) / info.fps : t;
  if (Math.abs(media.currentTime - to) < 1e-4) return Promise.resolve();
  return new Promise((done) => { media.addEventListener('seeked', done, { once: true }); media.currentTime = to; });
}
const step = (n) => { media.pause(); return seek(even() ? (frameNow() + n) / info.fps : media.currentTime + n / 20); };
const shots = () => { const edges = [0, ...(info.cuts || []), length()]; return edges.slice(1).map((end, i) => ({ id: 'shot ' + (i + 1), kind: 'scene', start: edges[i], end })); };
const jump = (way) => { const t = now(), list = info.cuts || []; media.pause(); return seek(way > 0 ? list.find((c) => c > t + 0.02) ?? length() : [...list].reverse().find((c) => c < t - 0.02) ?? 0); };
const clock = (t, places = 2) => Math.floor(t / 60) + ':' + (t % 60).toFixed(places).padStart(places ? 3 + places : 2, '0');

const hook = {
  time: now, duration: length, playing: () => !media.paused && !media.ended, pause: () => media.pause(), play: () => { media.play().catch(() => {}); }, seek,
  fps: () => (even() ? info.fps : undefined),
  clips: (t) => (film() ? shots().filter((s) => t >= s.start - 0.001 && t < s.end - 0.001) : []),
  within: () => [],
  stage: () => (film() ? { width: info.width, height: info.height } : undefined),
  settled: () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
  range: () => (part.in !== undefined && part.out !== undefined ? { start: part.in, end: part.out } : undefined),
};
window.__SHOW_AND_TELL__ = { ...(window.__SHOW_AND_TELL__ || {}), media: { file, kind: info.kind, version: info.version, ...(info.width ? { width: info.width, height: info.height } : {}) }, placed, ...(timed() ? { timeline: hook } : {}) };

// ---- a note's moment in this version -----------------------------------------
// A render that holds one shot longer moves every note after it (server/moment.js).
const places = new Map(); // note id @ version → {time, range?}, null when it can't be told
/** {time, range?} here, null when it can't be told, or undefined while that is being worked out. */
function placed(a) {
  if (!a.playhead) return undefined;
  if (!a.media?.version || a.media.version === info.version) return a.playhead;
  return places.get(a.id + '@' + info.version);
}
async function place(list) {
  const version = info.version;
  const waiting = list.filter((a) => placed(a) === undefined);
  await Promise.all(waiting.map(async (a) => {
    const { time, range } = a.playhead;
    let to; try { to = await fetch(api('place') + '&v=' + a.media.version + '&to=' + version + [time, range?.start, range?.end].filter((t) => t !== undefined).map((t) => '&t=' + t).join('')).then((r) => (r.ok ? r.json() : null)); } catch {}
    if (!to) return;
    places.set(a.id + '@' + version, to[0] === null ? null : { time: to[0], ...(to[2] > to[1] ? { range: { start: to[1], end: to[2] } } : {}) });
  }));
  if (waiting.length) document.dispatchEvent(new CustomEvent('show-and-tell:moment', { detail: { time: now() } })); // markers waited for this
}

// ---- the picture -------------------------------------------------------------
function load(at) {
  const src = api('media') + '&v=' + info.version;
  const fresh = document.createElement(info.kind === 'image' ? 'img' : info.kind === 'audio' ? 'audio' : 'video');
  fresh.src = src;
  fresh.id = 'media';
  if (info.kind === 'image') fresh.alt = file;
  else {
    fresh.preload = 'auto'; fresh.playsInline = true; fresh.disablePictureInPicture = true;
    fresh.volume = Number($('volume').value); fresh.muted = media?.muted || false; fresh.playbackRate = Number($('speed').value);
    fresh.addEventListener('timeupdate', paint); fresh.addEventListener('play', paint); fresh.addEventListener('pause', paint); fresh.addEventListener('seeked', paint);
    fresh.addEventListener('ended', () => { if ($('loop').getAttribute('aria-pressed') === 'true') seek(part.in ?? 0).then(() => fresh.play()); });
  }
  fresh.addEventListener('error', () => problem('This file can’t be played here', 'The browser could not read it. Export it as H.264 and open that copy.'));
  media = fresh;
  if (info.kind === 'audio') { const wide = document.createElement('canvas'); wide.id = 'wave'; wide.setAttribute('role', 'img'); wide.setAttribute('aria-label', 'Sound of ' + file); $('stage').replaceChildren(fresh, wide); }
  else $('stage').replaceChildren(fresh);
  wanted = at || 0;
  if (timed()) fresh.addEventListener('loadedmetadata', () => { if (media === fresh && wanted) seek(wanted); }, { once: true });
  size(); facts(); paint();
}
function problem(title, text) { const box = document.createElement('div'); box.className = 'problem'; const b = document.createElement('b'); b.textContent = title; box.append(b, text); $('stage').replaceChildren(box); }
// Sized outright, not letterboxed: a place pointed at is a place in the picture.
function size() {
  const room = $('stage').getBoundingClientRect(), w = info.width || media.naturalWidth || 1200, h = info.height || media.naturalHeight || 600;
  const pad = info.kind === 'image' ? 24 : 0, scale = Math.min((room.width - pad * 2) / w, (room.height - pad * 2) / h, info.kind === 'image' ? 1 : Infinity);
  if (info.kind !== 'audio') Object.assign(media.style, { width: Math.floor(w * scale) + 'px', height: Math.floor(h * scale) + 'px' });
  else { const c = $('wave'); c.style.width = Math.max(100, room.width - 48) + 'px'; c.style.height = Math.max(60, Math.min(260, room.height - 48)) + 'px'; wave(c, 0.9); }
  wave(document.querySelector('.track canvas'), info.kind === 'audio' ? 0.5 : 0.62, true);
}
function facts() {
  $('facts').textContent = [info.width && info.width + '×' + info.height, film() && info.fps + ' frames a second', timed() && clock(length(), 0), info.loudness && info.loudness + ' LUFS'].filter(Boolean).join(', ');
  $('deck').hidden = !timed();
  for (const el of document.querySelectorAll('.film')) el.hidden = !film();
  for (const el of document.querySelectorAll('.cuts')) el.hidden = !info.cuts?.length;
  for (const el of document.querySelectorAll('.sound')) el.hidden = !info.sound;
}

// ---- the track ---------------------------------------------------------------
function wave(canvas, tall, cuts) {
  const r = canvas.getBoundingClientRect(), d = devicePixelRatio || 1;
  if (!r.width) return;
  canvas.width = r.width * d; canvas.height = r.height * d;
  const c = canvas.getContext('2d'); c.scale(d, d);
  const peaks = info.peaks || [], mid = r.height / 2;
  c.fillStyle = '#8E84B0';
  if (peaks.length) for (let x = 0; x < r.width; x += 3) {
    const from = Math.floor((x / r.width) * peaks.length), to = Math.max(from + 1, Math.floor(((x + 3) / r.width) * peaks.length));
    const h = Math.max(1, Math.max(...peaks.slice(from, to)) * r.height * tall);
    c.fillRect(x, mid - h / 2, 2, h);
  }
  if (cuts) { c.fillStyle = 'rgba(255,244,224,.45)'; for (const t of info.cuts || []) c.fillRect((t / length()) * r.width, 0, 1, r.height); }
}
const track = $('track'), head = track.querySelector('.head'), range = track.querySelector('.range');
function paint() {
  if (!timed() || !media) return;
  const t = now(), live = hook.playing();
  if (live && part.out !== undefined && $('loop').getAttribute('aria-pressed') === 'true' && t >= part.out) seek(part.in ?? 0);
  head.style.left = (length() ? (t / length()) * 100 : 0) + '%';
  $('time').innerHTML = clock(t) + ' <span>of ' + clock(length()) + (even() ? '&ensp;frame ' + frameNow() : '') + '</span>';
  track.setAttribute('aria-valuemin', 0); track.setAttribute('aria-valuemax', length().toFixed(2)); track.setAttribute('aria-valuenow', t.toFixed(2)); track.setAttribute('aria-valuetext', clock(t) + ' of ' + clock(length()));
  const p = $('play'); if (p.dataset.is !== String(live)) { p.dataset.is = live; p.innerHTML = icon(live ? ICONS.pause : ICONS.play); p.setAttribute('aria-label', live ? 'Pause' : 'Play'); p.title = (live ? 'Pause' : 'Play') + ' (Space)'; }
  const m = $('mute'); if (m.dataset.is !== String(media.muted)) { m.dataset.is = media.muted; m.innerHTML = icon(media.muted ? ICONS.mute : ICONS.sound); m.setAttribute('aria-label', media.muted ? 'Unmute' : 'Mute'); }
  const has = part.in !== undefined || part.out !== undefined; range.hidden = !has; $('clear').hidden = !has;
  if (has) { const a = part.in ?? 0, b = part.out ?? length(); range.style.left = (a / length()) * 100 + '%'; range.style.width = Math.max(0, ((b - a) / length()) * 100) + '%'; }
}
(function tick() { if (media && timed() && !media.paused) paint(); requestAnimationFrame(tick); })();
const toTime = (e) => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * length(); };
track.addEventListener('pointerdown', (e) => {
  if (e.target.closest('.pin') || e.button) return;
  track.setPointerCapture(e.pointerId); seek(toTime(e));
  const move = (m) => seek(toTime(m)), end = () => { track.removeEventListener('pointermove', move); };
  track.addEventListener('pointermove', move); track.addEventListener('pointerup', end, { once: true }); track.addEventListener('pointercancel', end, { once: true });
});

// ---- the notes on this file, where they are on the track ---------------------
async function pins() {
  const id = window.__SAT_SESSION__, base = window.__SAT_CONFIG__?.endpoint;
  if (!id || !base || !timed()) return;
  let list; try { list = (await fetch(base + '/sessions/' + encodeURIComponent(id)).then((r) => r.json())).annotations || []; } catch { return; }
  list = list.filter((a) => a.playhead && a.status !== 'dismissed' && a.author !== 'agent');
  await place(list);
  list = list.filter(placed); // one whose shot is gone has no place on the track; it is still in the inbox
  const key = JSON.stringify(list.map((a) => [a.id, a.status, a.comment, placed(a).time]));
  if (key === notes.key) return;
  notes = Object.assign(list, { key });
  for (const old of track.querySelectorAll('.pin')) old.remove();
  list.forEach((a, i) => {
    const { time } = placed(a);
    const b = document.createElement('button'); b.className = 'pin'; b.type = 'button'; b.style.left = (time / length()) * 100 + '%';
    b.title = clock(time) + '  ' + (a.comment || '').slice(0, 140); b.setAttribute('aria-label', 'Go to note ' + (i + 1) + ' at ' + clock(time));
    if (a.status === 'resolved') b.dataset.done = '';
    b.onclick = () => { media.pause(); seek(time); };
    track.append(b);
  });
}
setInterval(pins, 2000);
document.addEventListener('show-and-tell:session', pins);

// ---- controls ----------------------------------------------------------------
const toggle = () => { if (hook.playing()) return media.pause(); if (part.in !== undefined && (now() < part.in || now() >= (part.out ?? Infinity))) return seek(part.in).then(() => media.play()); return media.play(); };
const mark = (end) => { part[end] = now(); if (part.in !== undefined && part.out !== undefined && part.out <= part.in) delete part[end === 'in' ? 'out' : 'in']; paint(); };
Object.assign($('play'), { onclick: toggle }); $('back').onclick = () => step(-1); $('next').onclick = () => step(1); $('cutback').onclick = () => jump(-1); $('cutnext').onclick = () => jump(1);
$('in').onclick = () => mark('in'); $('out').onclick = () => mark('out'); $('clear').onclick = () => { part = {}; paint(); };
$('loop').onclick = () => $('loop').setAttribute('aria-pressed', String($('loop').getAttribute('aria-pressed') !== 'true'));
$('speed').onchange = () => { media.playbackRate = Number($('speed').value); }; $('mute').onclick = () => { media.muted = !media.muted; paint(); }; $('volume').oninput = () => { media.volume = Number($('volume').value); media.muted = false; paint(); };
// While the toolbar is open, Review has the keyboard: I is Inbox and the arrows do
// nothing, until the player's own controls have focus (toolbar/keyboard.js).
$('deck').dataset.showAndTellKeys = 'Space,ArrowLeft,ArrowRight,[,],I,O,Home,End';
addEventListener('keydown', (e) => {
  if (!timed() || e.metaKey || e.ctrlKey || e.altKey || e.isComposing || e.defaultPrevented) return;
  const on = e.composedPath()[0];
  if (on.isContentEditable || e.composedPath().some((n) => n instanceof Element && (n.matches('input:not([type=range]),textarea,select,[role=dialog]')))) return;
  if (e.key === ' ' && on.closest?.('button')) return;
  if (on.matches?.('input[type=range]') && /^(Arrow|Home|End)/.test(e.key)) return; // the volume's own keys
  const far = even() ? Math.round(info.fps) : 20;
  const act = { ' ': toggle, ArrowLeft: () => step(e.shiftKey ? -far : -1), ArrowRight: () => step(e.shiftKey ? far : 1), '[': () => jump(-1), ']': () => jump(1), i: () => mark('in'), o: () => mark('out'), Home: () => seek(0), End: () => seek(length()) }[e.key.length === 1 ? e.key.toLowerCase() : e.key];
  if (act) { e.preventDefault(); act(); }
});
new ResizeObserver(size).observe($('stage'));

// ---- a new version of the file -----------------------------------------------
// A render replaces the file under the page. Show it at the same moment, once
// it is whole, and never while a note is being written.
const writing = () => document.querySelector('[data-annotation-popup]') || [...document.querySelectorAll('textarea,input[type=text]')].some((n) => n.value && n.offsetParent);
async function poll() {
  let next; try { next = await fetch(api('info')).then((r) => (r.ok ? r.json() : null)); } catch { return; }
  if (!next || next.error) return;
  if (next.version !== info.version) {
    if (writing()) { $('status').textContent = 'A new version is ready'; return; }
    const at = timed() ? now() : 0, sameLength = Math.abs((next.duration || 0) - (info.duration || 0)) < 0.05;
    info = next; if (!sameLength) part = {};
    window.__SHOW_AND_TELL__.media = { ...window.__SHOW_AND_TELL__.media, version: info.version, width: info.width, height: info.height };
    load(at); notes.key = ''; pins();
    $('status').textContent = 'Showing the new version'; setTimeout(() => { $('status').textContent = ''; }, 6000);
    document.dispatchEvent(new CustomEvent('show-and-tell:media-version', { detail: { version: info.version } }));
  } else if (next.ready && !info.ready) { info = next; facts(); size(); paint(); $('status').textContent = ''; }
  if (!info.ready && !$('status').textContent) $('status').textContent = 'Finding the cuts…';
}
load(); setInterval(poll, 1500); poll(); pins();
