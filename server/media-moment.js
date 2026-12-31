// A moment in a video or a sound that is part of an ordinary page.
//
// A page with its own timeline says when a note was left (playhead.js). Most
// pages have none, and still have a clip in them. A note left on one keeps the
// clip's own time, and enough to find the same clip again: its kind, its id, its
// file's name and which of several it is. Never its address: a signed link or a
// token in the path would end up in the note and in an agent's transcript.
//
// `embeddedMedia` and `mediaTimeline` are used by the toolbar and sent into the
// page as source by the proof screenshot (shots.js): each must stay self-contained.

/** Naming the clips in a page, and finding one again. */
export function embeddedMedia(doc) {
  const OURS = '[data-feedback-toolbar],[data-sat-root]';
  const FILE = /^[\p{L}\p{N}_ .()@+-]{1,80}\.(mp4|m4v|webm|mov|ogv|ogg|oga|opus|mp3|m4a|aac|wav|flac|m3u8|mpd)$/iu;
  const fileOf = (raw) => {
    try {
      const url = new URL(raw, doc.baseURI);
      if (!/^(https?|file):$/.test(url.protocol)) return ''; // data: and blob: have no name
      const last = decodeURIComponent(url.pathname.split('/').pop());
      return FILE.test(last) ? last : '';
    } catch { return ''; }
  };
  // Another browser may play another <source>: any of them is this clip.
  const files = (el) => [...new Set([el.currentSrc, el.getAttribute('src'), ...[...el.querySelectorAll('source')].map((s) => s.getAttribute('src'))].filter(Boolean).map(fileOf).filter(Boolean))];
  const list = (kind) => [...doc.querySelectorAll(kind)].filter((el) => !el.closest(OURS));
  const alike = (kind, file) => list(kind).filter((el) => (file ? files(el).includes(file) : !files(el).length));
  return {
    // A paused seek can finish without another compositor callback. Read
    // the decoded frame itself when available. Keep the callback fallback
    // for cross-origin clips and browsers without WebCodecs.
    frameTime(el) {
      if (el.localName !== 'video' || !el.paused || el.seeking || el.readyState < 2 || typeof VideoFrame !== 'function') return;
      let frame;
      try {
        frame = new VideoFrame(el);
        const time = frame.timestamp / 1e6;
        if (Number.isFinite(time) && time >= 0 && time <= el.currentTime + 0.002) return Math.round(time * 1000) / 1000;
      } catch { /* this clip cannot be read */ }
      finally { frame?.close(); }
    },
    describe(el) {
      const kind = el.localName, file = files(el)[0] || '', same = alike(kind, file), index = same.indexOf(el);
      // A shadow child isn't in this document's list. Do not seek a
      // look-alike outside it when playing the note back.
      if (index < 0) return { kind };
      return { kind, ...(el.id ? { id: el.id } : {}), ...(file ? { file } : {}), ...(index >= 0 ? { index: index + 1, of: same.length } : {}) };
    },
    /** The clip, or null when it is not certain which one it is. */
    find(media) {
      const same = alike(media.kind, media.file);
      if (media.id) { const own = same.filter((el) => el.id === media.id); return own.length === 1 ? own[0] : null; }
      return media.index && same.length === media.of ? same[media.index - 1] || null : null;
    },
  };
}

/** A clip as a timeline (the shape `resolveTimeline` gives), or null when it is not in the page. `embedded` is embeddedMedia. */
export function mediaTimeline(win, media, embedded) {
  const clips = embedded(win.document);
  const el = clips.find(media);
  if (!el) return null;
  if (el.preload === 'none' && el.readyState < 1) el.preload = 'auto';
  let frame, ready;
  return {
    source: 'media', el, slack: 0.05,
    time: () => (el.readyState >= 1 && !el.error ? el.currentTime : undefined),
    duration: () => (Number.isFinite(el.duration) ? el.duration : undefined),
    playing: () => !el.paused,
    fps: () => undefined, // a browser does not say
    pause: () => { el.pause(); },
    play: () => { Promise.resolve(el.play()).catch(() => {}); },
    /** Resolves when the frame has been decoded. A clip that cannot be moved never does: the caller bounds it. */
    seek: (t) => new Promise((done, fail) => {
      frame = ready = undefined;
      let finish;
      if (el.requestVideoFrameCallback) ready = new Promise(resolve => {
        let callback;
        finish = () => { clearTimeout(timer); el.cancelVideoFrameCallback?.(callback); resolve(); };
        const timer = setTimeout(finish, 600);
        const presented = (_, { mediaTime }) => {
          if (el.seeking || mediaTime > t + 0.002) { callback = el.requestVideoFrameCallback(presented); return; }
          clearTimeout(timer);
          if (Number.isFinite(mediaTime) && mediaTime >= 0) frame = Math.round(mediaTime * 1000) / 1000;
          resolve();
        };
        callback = el.requestVideoFrameCallback(presented);
      });
      const events = ['seeked', 'loadeddata', 'canplay', 'error'];
      const look = () => {
        if (!el.error && (el.seeking || el.readyState < 2)) return;
        events.forEach((e) => el.removeEventListener(e, look));
        if (el.error) { finish?.(); fail(new Error('the ' + el.localName + ' did not load')); return; }
        const decoded = clips.frameTime(el);
        if (decoded !== undefined) { frame = decoded; finish?.(); }
        done();
      };
      events.forEach((e) => el.addEventListener(e, look));
      el.currentTime = t;
      look();
    }),
    settled: () => ready,
    presented: () => clips.frameTime(el) ?? frame,
    clips: () => undefined,
    within: () => [],
    stage: () => undefined,
  };
}

const short = (v, n) => (typeof v === 'string' ? v.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, n) : '');
const count = (v) => (Number.isInteger(v) && v >= 1 && v <= 1000 ? v : undefined);

/** Which clip, as stored and printed. A page sends it: known fields, a bare file name, small numbers. */
export function cleanEmbedded(m) {
  if (!m || (m.kind !== 'video' && m.kind !== 'audio')) return undefined;
  const id = short(m.id, 80), file = short(m.file, 90), index = count(m.index), of = count(m.of);
  return { kind: m.kind, ...(id ? { id } : {}), ...(file && !/[/\\?#:]/.test(file) ? { file } : {}), ...(index && of >= index ? { index, of } : {}) };
}

/** "video #intro · demo.webm · 2 of 3 with that file" */
export const embeddedText = (m) => [m.kind + (m.id ? ` #${m.id}` : ''), m.file, m.of > 1 ? `${m.index} of ${m.of}${m.file ? ' with that file' : ' alike'} on the page` : ''].filter(Boolean).join(' · ');
