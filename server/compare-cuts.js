// One private page for comparing two exports, A and B: two films in step, or two
// stills. It opens from disk, reads only the files the reviewer picks, and turns
// their choices into a Markdown handoff they download themselves.
//
// `page` is sent as source, so it has to stay self-contained. What a file is
// called and what the reviewer types only ever travel as text.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

const ASPECTS = [
  { id: 'layout', label: 'Layout' },
  { id: 'wording', label: 'Wording' },
  { id: 'color', label: 'Color' },
  { id: 'pacing', label: 'Pacing', film: true },
  { id: 'motion', label: 'Motion', film: true },
  { id: 'sound', label: 'Sound', film: true },
];

function page(ASPECTS,frames) {
  const LOAD_MS = 15000, SEEK_MS = 4000;
  const NEAR = 0.03;   // closer than this counts as in step
  const FAR = 0.25;    // further than this needs a jump, not a nudge
  const TAIL = 0.05;   // this close to the end is the end: play() there would start over
  const $ = (id) => document.getElementById(id);
  const newSide = (key) => ({ key, name: '', kind: '', el: null, url: '', timer: 0, ready: false, duration: 0,
    want: 0, moving: null, jumped: -1, lost: '', problem: '' });
  const A = newSide('a'), B = newSide('b'), sides = [A, B];
  const letter = (side) => side.key.toUpperCase();

  let mode = 'still';           // still, starting or playing
  let run = 0;                  // goes up on every play and stop, so a late answer can tell it is late
  let position = 0;             // the selected moment, in seconds
  let sound = 'off';
  let marking = 0;
  let markIssue = '';
  let marks = { in: null, out: null };
  let approved = '';
  let cues = [];
  const fps = () => Number($('fps').value) || 30;
  const stamp = (t) => {
    const ms=Math.round(t*1000);
    const digits=n=>String(Math.floor(n)).padStart(2,'0');
    return digits(ms/3600000)+':'+digits(ms/60000%60)+':'+digits(ms/1000%60)+'.'+String(ms%1000).padStart(3,'0');
  };
  const captions = () => 'WEBVTT\n\n'+cues.map(c=>stamp(c.start)+' --> '+stamp(c.end)+'\n'+
    c.text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'\n\n').join('');
  const frameStep = delta => {
    if (!isFilm()) return;
    const at=mode==='playing'?lead().el.currentTime:position;
    stop((Math.round(at*fps())+delta)/fps());
  };
  function saveCue() {
    const text=$('caption').value.trim();
    if (!isFilm() || markIssue || marks.in===null || marks.out===null ||
        !text || text.match(controls) || /\n\s*\n/.test(text))
      return say('Set in and out, then enter one caption without blank lines.');
    const others=cues.filter(c=>c.start!==marks.in);
    if (others.length>=100 || others.some(c=>c.start<marks.out && c.end>marks.in))
      return say('Choose a non-overlapping range, up to 100 captions.');
    cues=[...others,{start:marks.in,end:marks.out,text}].sort((a,b)=>a.start-b.start);
    $('caption').value='';
    changed();
    say('Caption saved. Review the handoff to export WebVTT.');
  }
  function cueAtMark() { return cues.find(c=>c.start===marks.in); }


  const secs = (n) => n.toFixed(2) + ' s';
  const kind = () => (A.ready && B.ready && A.kind === B.kind ? A.kind : '');
  const isFilm = () => kind() === 'video';
  const lead = () => (A.duration >= B.duration ? A : B);   // the longer one keeps the time
  const end = () => lead().duration;
  const say = (text) => { $('say').textContent = text; };

  // ---- Files ----

  function kindOf(file) {
    const type = /^(video|image)\//.exec(file.type);
    if (type) return type[1];
    if (file.type) return '';
    if (/\.(mp4|m4v|mov|webm|mkv|ogv)$/i.test(file.name)) return 'video';
    return /\.(png|jpe?g|gif|webp|avif|svg|bmp)$/i.test(file.name) ? 'image' : '';
  }

  function drop(side) {
    marking++;
    markIssue = '';
    const { el, url } = side;
    clearTimeout(side.timer);
    Object.assign(side, { el: null, url: '', ready: false, duration: 0, moving: null, jumped: -1, lost: '' });
    if (el) {
      if (side.kind === 'video') el.pause();
      el.removeAttribute('src');
      if (side.kind === 'video') el.load();   // lets go of the file
      el.remove();
    }
    if (url) URL.revokeObjectURL(url);
  }

  function fail(side, problem) {
    stop();
    drop(side);
    side.problem = problem;
    changed();
  }

  function load(side, file) {
    const replaced = side.name !== '';
    stop();
    drop(side);
    side.problem = '';
    side.name = fileName(file.name);
    side.kind = kindOf(file);
    // Marks point at the old pictures. Choices and typed notes stay, to be reviewed again.
    if (replaced) {
      marks = { in: null, out: null }; cues=[]; $('caption').value='';
      marking++; markIssue='';
    }
    if (sound === side.key) setSound('off');
    say(replaced ? `${letter(side)} was replaced. Marks and captions are cleared. Check your choices again.` : '');
    if (!side.kind) return fail(side, 'This is not a film or a still. Choose an MP4, WebM, PNG or JPEG.');
    if (!file.size) return fail(side, 'This file is empty. Export it again.');

    const el = document.createElement(side.kind === 'video' ? 'video' : 'img');
    const on = (type, act) => el.addEventListener(type, () => { if (side.el === el) act(); });
    const broken = () => fail(side, 'This browser cannot open the file. Try an H.264 MP4 or a PNG.');
    side.el = el;
    side.url = URL.createObjectURL(file);
    side.timer = setTimeout(() => { if (side.el === el) broken(); }, LOAD_MS);
    on('error', broken);
    if (side.kind === 'image') {
      el.alt = `Source ${letter(side)}: ${side.name}`;
      on('load', () => arrive(side, 0));
    } else {
      el.muted = true;
      el.volume=Number($('level').value||'100')/100;
      el.playsInline = true;
      el.preload = 'auto';
      el.setAttribute('aria-label', `Source ${letter(side)}: ${side.name}`);
      on('loadedmetadata', () => {
        if (!Number.isFinite(el.duration) || el.duration <= 0) fail(side, 'This film does not say how long it is. Export it again as an MP4.');
        else if (!el.videoWidth) fail(side, 'This file has no picture.');
        else arrive(side, el.duration);
      });
      on('ended', () => { if (mode === 'playing' && side === lead()) stop(); });
      // The browser or a media key can pause one of them. Then both stop.
      on('pause', () => { if (mode === 'playing' && el.paused && !el.ended) stop(); });
    }
    el.src = side.url;
    $(side.key + '-stage').append(el);
    changed();
  }

  function arrive(side, duration) {
    clearTimeout(side.timer);
    side.duration = duration;
    side.ready = true;
    if (kind()) say(isFilm() ? 'Both films are ready.' : 'Both stills are ready.');
    else if (A.ready && B.ready) say('One is a film and one is a still. Choose two of the same kind.');
    if (isFilm()) stop(position);   // the new one goes to the moment already selected
    changed();
  }

  // ---- Moving both to one moment ----

  /** Resolves true once the film is showing `at`, false if it never gets there. */
  const land = (el, at) => new Promise((done) => {
    if (!el.seeking && Math.abs(el.currentTime - at) < 0.001) return done(true);
    const finish = (ok) => {
      clearTimeout(timer);
      el.removeEventListener('seeked', arrived);
      el.removeEventListener('error', missed);
      done(ok);
    };
    const arrived = () => finish(Math.abs(el.currentTime - at) < FAR);
    const missed = () => finish(false);
    const timer = setTimeout(missed, SEEK_MS);
    el.addEventListener('seeked', arrived);
    el.addEventListener('error', missed);
    try { el.currentTime = at; } catch { missed(); }
  });

  /** One seek at a time per film. Moments asked for meanwhile collapse into the newest. */
  function seek(side, to) {
    const { el } = side;
    side.want = Math.min(to, side.duration);
    side.moving ||= (async () => {
      let at, ok;
      do {
        at = side.want;
        ok = await land(el, at);
      } while (side.el === el && at !== side.want);
      if (side.el !== el) return;   // replaced while it was moving
      side.moving = null;
      side.lost = ok ? '' : `${letter(side)} did not reach ${secs(at)}. Try another moment, or export the film again.`;
      paint();
    })();
    return side.moving;
  }

  const together = () => Promise.all(sides.map((side) => seek(side, position)));

  /** Stops both on one moment: the one given, or wherever they had got to. */
  function stop(to) {
    if (!isFilm() || (mode === 'still' && to === undefined)) return;
    if (to !== undefined) position = to;
    else if (mode === 'playing') position = lead().el.currentTime;
    position = Math.min(Math.max(position, 0), end());
    run++;
    mode = 'still';
    for (const side of sides) {
      side.el.pause();
      side.el.playbackRate = 1;
      side.jumped = -1;
    }
    together();
    paint();
  }

  async function play() {
    if (!isFilm() || mode !== 'still') return;
    const turn = ++run;
    mode = 'starting';
    if (position >= end() - TAIL || lead().el.ended) position = 0;
    say('');
    paint();
    await together();
    if (turn !== run) return;
    if (A.lost || B.lost) return stop();
    const going = sides.filter((side) => position < side.duration - TAIL && !side.el.ended);
    const started = await Promise.allSettled(going.map(async (side) => side.el.play()));
    if (turn !== run) return;
    const refused = going.filter((side, i) => started[i].status === 'rejected');
    if (refused.length) {
      stop();
      return say(`The browser would not play ${refused.map(letter).join(' or ')}. Press Play to try again.`);
    }
    mode = 'playing';
    paint();
    tick(turn);
  }

  function tick(turn) {
    if (mode !== 'playing' || turn !== run) return;
    const first = lead();
    position = Math.min(first.el.currentTime, end());
    follow(first === A ? B : A);
    paintTime();
    requestAnimationFrame(() => tick(turn));
  }

  /** Two players drift apart. Small gaps close with speed, large ones with a jump. */
  function follow(side) {
    const { el } = side;
    if (side.moving) return;
    if (side.lost) return stop();
    const gap = position - el.currentTime;
    let rate = 1;
    if (!el.ended && position < side.duration - TAIL) {
      if (Math.abs(gap) > FAR) {
        // At most one jump a second, so a slow file is not kept seeking.
        if (side.jumped < 0 || position - side.jumped > 1) { side.jumped = position; seek(side, position); }
      } else if (Math.abs(gap) > NEAR) rate = gap > 0 ? 1.05 : 0.95;
    }
    if (el.playbackRate !== rate) el.playbackRate = rate;
  }

  function setSound(key) {
    sound = key;
    $('sound-' + key).checked = true;
    for (const side of sides) if (side.el && side.kind === 'video') side.el.muted = side.key !== sound;
  }

  // ---- Marks ----

  async function mark(which) {
    if (!isFilm()) return;
    if (mode === 'playing') position = lead().el.currentTime;
    const aligned = () => sides.every(side => !side.moving && !side.lost && !side.el.seeking &&
      Math.abs(side.el.currentTime - Math.min(position, side.duration)) <= NEAR);
    // Allow marking during smooth playback. Freeze a drifting pair until we
    // can show the same instant, including a shorter film held at its end.
    if (mode === 'starting' || (mode === 'playing' && !aligned())) stop(position);
    const at = Math.round(position * 1000) / 1000;
    const token = ++marking, moment = run;
    markIssue = 'Waiting for both films to reach the mark.';
    changed();
    if (mode !== 'playing') await together();
    if (token !== marking) return;
    if (run !== moment || !aligned()) {
      markIssue = 'The films did not settle at the selected moment. Try the mark again or clear marks.';
      say(markIssue);
      return changed();
    }
    markIssue = '';
    const other = which === 'in' ? 'out' : 'in';
    marks[which] = at;
    const crossed = marks.in !== null && marks.out !== null && marks.in >= marks.out;
    if (crossed) marks[other] = null;
    say(`Mark ${which} is at ${secs(at)}.` + (crossed ? ` Mark ${other} was cleared: in has to come before out.` : ''));
    changed();
  }

  // ---- The handoff ----

  const controls = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069\ufeff]/g;
  function clean(text) {
    return text.replace(/\r\n?|[\u2028\u2029]/g, '\n').replace(controls, '').trim();
  }
  const fileName = (name) => [...clean(name).split(/[\\/]/).pop().replace(/\s+/g, ' ')].slice(0, 200).join('') || 'unnamed file';
  // A run of backticks longer than any inside, so the text cannot close its own block.
  const ticks = (text, least) => '`'.repeat(Math.max(least, ...(text.match(/`+/g) || []).map((run) => run.length + 1)));
  const inline = (text) => { const t = ticks(text, 1), gap = t.length > 1 ? ' ' : ''; return t + gap + text + gap + t; };
  const block = (text) => { const t = ticks(text, 3); return `${t}text\n${text}\n${t}`; };

  const aspects = () => ASPECTS.filter((aspect) => !aspect.film || isFilm());
  const picked = (side) => aspects().filter((aspect) => $(`${side.key}-${aspect.id}`).checked).map((aspect) => aspect.label);
  const typed = (id) => clean($(id).value);
  const hold = () => isFilm() ? $('hold').value.trim().replace(',', '.') : '';

  /** What still stands between the reviewer and a handoff, or nothing. */
  function missing() {
    if (!A.ready || !B.ready) return 'Choose a source for A and for B first.';
    if (!kind()) return 'Choose two films or two stills.';
    if (markIssue) return markIssue;
    if (isFilm() && $('caption').value.trim()) return 'Save the caption draft or clear it before reviewing.';
    if ($('words').value.match(controls)) return 'Remove control characters from approved wording before review.';
    if (hold() && (!/^\d{1,5}(?:\.\d{1,2})?$/.test(hold()) || Number(hold())<=0))
      return 'Enter a positive reading time in seconds with up to two decimal places.';
    if (!cues.length && !picked(A).length && !picked(B).length && !typed('keep') && !typed('avoid') && !typed('words') && !hold())
      return 'Pick what works, or write what to keep or avoid.';
    return '';
  }

  function markdown() {
    const source = (side) => `- ${letter(side)}: ${inline(side.name)} (${isFilm() ? 'film, ' + secs(side.duration) : 'still'})`;
    const works = (side) => `- ${letter(side)}: ${picked(side).join(', ') || 'nothing picked'}`;
    const lines = ['# Cut comparison handoff', '',
      'A reviewer compared two exports and asks for the changes below. Review the proposed changes before editing.', '',
      '## Sources', '', source(A), source(B), '', 'Use the named files as references. Confirm any missing source with the reviewer.', '',
      '## What works', '', works(A), works(B), ''];
    if (isFilm()) {
      const shorter = lead() === A ? B : A, from = marks.in ?? 0;
      lines.push('## Marked part', '',
        `- In: ${marks.in === null ? 'not set' : secs(marks.in)}`, `- Out: ${marks.out === null ? 'not set' : secs(marks.out)}`);
      if (shorter.duration < end()) lines.push(`- ${letter(shorter)} ends at ${secs(shorter.duration)}` + (from >= shorter.duration ? ', before this part starts.' : `. ${letter(lead())} runs to ${secs(end())}.`));
      lines.push('');
    }
    if (isFilm() && cues.length) lines.push('## Captions', '', block(captions()), '');
    if (typed('words') || hold()) {
      lines.push('## Required for approval', '');
      if (typed('words')) lines.push('Keep this wording exactly, even if the source wording differs.', '', block($('words').value), '');
      if (hold()) lines.push('Keep the text fully readable for at least ' + secs(Number(hold())) + ', excluding transitions.', '');
      lines.push('Check these requirements in the revised output and report what you verified.', '');
    }
    for (const [id, title] of [['keep', 'Keep'], ['avoid', 'Avoid']]) lines.push('## ' + title, '', typed(id) ? block(typed(id)) : 'Nothing requested.', '');
    return lines.join('\n');
  }

  function confirmed() {
    if (approved && $('reviewed').checked && !missing() && approved === markdown() && approved === $('handoff').textContent) return true;
    changed();
    return false;
  }

  async function copy() {
    if (!confirmed()) return;
    const text = approved;
    try {
      await navigator.clipboard.writeText(text);
      if (text === approved) $('receipt').textContent = 'Brief copied.';
    } catch {
      if (text !== approved) return;
      const range = document.createRange(), selection = window.getSelection();
      range.selectNodeContents($('handoff'));
      selection.removeAllRanges();
      selection.addRange(range);
      $('receipt').textContent = 'Brief selected. Use Copy or download the file.';
    }
  }

  function download() {
    if (!confirmed()) return;
    const url = URL.createObjectURL(new Blob([approved], { type: 'text/markdown' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'cut-comparison-handoff.md';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    $('receipt').textContent = 'Your browser is saving the handoff. Nothing was sent.';
  }

  // ---- Drawing ----

  /** Anything the handoff says has changed, so the review starts again. */
  function changed() {
    approved = '';
    $('receipt').textContent = '';
    $('reviewed').checked = false;
    paint();
  }

  function paint() {
    const film = isFilm(), gap = missing();
    $('deck').hidden = kind() === 'image';
    $('hold-field').hidden = kind() === 'image';
    $('deck').disabled = !film;
    $('cycle-cue').disabled=!cues.length;
    $('cue-status').textContent=cues.length+' saved';
    $('remove-cue').disabled=$('edit-cue').disabled=!cueAtMark();
    $('play').textContent = mode === 'still' ? 'Play' : 'Pause';
    $('seek').max = film ? end() : 1;
    $('marks').textContent = marks.in === null && marks.out === null ? 'No marks'
      : `In ${marks.in === null ? 'not set' : secs(marks.in)}, out ${marks.out === null ? 'not set' : secs(marks.out)}`;
    $('clear').disabled = !markIssue && marks.in === null && marks.out === null;
    const at = (t) => String(film ? t / end() : 0);
    $('part').hidden = !film || (marks.in === null && marks.out === null);
    $('part').style.setProperty('--from', at(marks.in ?? 0));
    $('part').style.setProperty('--to', at(marks.out ?? (film ? end() : 0)));
    for (const side of sides) {
      const loading = side.el && !side.ready;
      $(side.key + '-name').textContent = side.name || 'No file yet';
      $(side.key + '-pick').textContent = (side.name ? 'Replace ' : 'Choose ') + letter(side);
      $(side.key + '-empty').hidden = side.ready;
      $(side.key + '-empty').textContent = loading ? 'Opening…' : side.problem ? 'Nothing to show' : 'A film or a still from this computer';
      $(side.key + '-note').textContent = side.problem || side.lost;
      for (const aspect of ASPECTS) if (aspect.film) $(`${side.key}-${aspect.id}-row`).hidden = kind() === 'image';
    }
    const brief = gap || markdown();
    if ($('handoff').textContent !== brief) $('handoff').textContent = brief;
    $('reviewed').disabled = !!gap;
    if (gap || approved !== brief) $('reviewed').checked = false;
    $('copy').disabled = $('download').disabled = !$('reviewed').checked;
    $('vtt').disabled=!film || !cues.length || !$('reviewed').checked;
    paintTime();
  }

  function paintTime() {
    const film = isFilm(), at = film ? position : 0, text = film ? `${secs(at)} of ${secs(end())}` : 'Choose two films';
    $('seek').value = String(at);
    $('seek').setAttribute('aria-valuetext', text);
    $('time').textContent = text;
    $('frame-no').textContent=film?'Frame '+Math.round(at*fps())+' · '+stamp(at):'';
    const caption=cues.find(c=>c.start<=at && c.end>at);
    for (const side of sides) $(side.key+'-caption').textContent=caption?.text||'';
    for (const side of sides) {
      $(side.key + '-time').textContent = !side.ready ? '' : side.kind === 'image' ? 'Still'
        : film && position > side.duration ? `Ended at ${secs(side.duration)}, holding its last frame`
          : `${secs(Math.min(side.el.currentTime, side.duration))} of ${secs(side.duration)}`;
    }
  }

  // ---- Controls ----

  const toggle = () => (mode === 'still' ? play() : stop());
  const step = (by) => stop((mode === 'playing' ? lead().el.currentTime : position) + by);

  for (const side of sides) {
    const input = $(side.key + '-file');
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = '';               // so the same file can be picked again after a new export
      if (file) load(side, file);     // none: the picker was cancelled, keep what is here
    });
    for (const aspect of ASPECTS) $(`${side.key}-${aspect.id}`).addEventListener('change', changed);
  }
  for (const id of ['keep', 'avoid', 'words', 'hold']) $(id).addEventListener('input', changed);
  for (const key of ['off', 'a', 'b']) $('sound-' + key).addEventListener('change', () => setSound(key));
  $('frame-back').addEventListener('click',()=>frameStep(-1));
  $('frame-next').addEventListener('click',()=>frameStep(1));
  $('fps').addEventListener('change',paintTime);
  $('level').addEventListener('input',()=>{
    for (const side of sides) if(side.kind==='video' && side.el) side.el.volume=Number($('level').value)/100;
  });
  $('caption').addEventListener('input',changed);
  $('cycle-cue').addEventListener('click',async()=>{
    if (!cues.length || !isFilm() || markIssue) return;
    const next=cues[(cues.indexOf(cueAtMark())+1)%cues.length];
    stop(next.start);
    const moment=run, token=++marking;
    markIssue='Seeking to the saved caption.';
    changed();
    await together();
    if (token!==marking) return;
    if (moment!==run || sides.some(s=>s.lost || s.moving)) {
      markIssue='Could not seek to the caption. Clear marks and try again.';
    } else {
      marks={in:next.start,out:next.end}; markIssue='';
    }
    changed();
  });
  $('save-cue').addEventListener('click',saveCue);
  $('remove-cue').addEventListener('click',()=>{ cues=cues.filter(c=>c.start!==marks.in); changed(); });
  $('edit-cue').addEventListener('click',()=>{ if (cueAtMark()) { $('caption').value=cueAtMark().text; changed(); } });
  $('vtt').addEventListener('click',()=>{
    if (!confirmed() || !cues.length || !isFilm()) return;
    const url=URL.createObjectURL(new Blob([captions()],{type:'text/vtt'}));
    const a=document.createElement('a');
    a.href=url; a.download='reviewed-captions.vtt'; a.click();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  });
  $('play').addEventListener('click', toggle);
  $('back').addEventListener('click', () => step(-0.1));
  $('next').addEventListener('click', () => step(0.1));
  $('seek').addEventListener('input', () => stop(Number($('seek').value)));
  $('in').addEventListener('click', () => mark('in'));
  $('out').addEventListener('click', () => mark('out'));
  $('clear').addEventListener('click', () => { marking++; markIssue = ''; marks = { in: null, out: null }; say('Marks are cleared.'); changed(); });
  $('reviewed').addEventListener('change', () => {
    approved = $('reviewed').checked ? $('handoff').textContent : '';
    $('receipt').textContent = '';
    paint();
  });
  $('copy').addEventListener('click', copy);
  $('download').addEventListener('click', download);

  // Shortcuts work while the focus is in the player, never while typing.
  $('deck').addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey || event.target.type === 'radio' || ['level','fps','caption'].some(id=>event.target===$(id)) || !isFilm()) return;
    const by = event.shiftKey ? 1 : 0.1;
    const act = {
      ArrowLeft: () => step(-by), ArrowDown: () => step(-by), ArrowRight: () => step(by), ArrowUp: () => step(by),
      PageDown: () => step(-1), PageUp: () => step(1), Home: () => stop(0), End: () => stop(end()),
      k: toggle, i: () => mark('in'), o: () => mark('out'),
      ' ': event.target === $('seek') ? toggle : null,   // on a button, Space presses it
    }[event.key.length === 1 ? event.key.toLowerCase() : event.key];
    if (!act) return;
    event.preventDefault();
    if (!event.repeat || event.key.length > 1) act();
  });
  // A file dropped on the page would open in its place and lose the review.
  for (const type of ['dragover', 'drop']) document.addEventListener(type, (event) => event.preventDefault());

  setSound('off');
  changed();
  if (frames) frames.forEach(({name,base64},i)=>{
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
    load(sides[i],new File([bytes],name,{type:'image/png'}));
  });
}

// The brand's values are in toolbar/brand.js, which is not shipped with the server.
const STYLE = `
  :root { --ink: #1D1A2F; --deep: #100E1B; --raised: #2A2640; --line: #4A4466; --chalk: #FFF4E0; --muted: #C9C0BA;
    --paper: #FFFCF5; --sunk: #F6F0E4; --rule: #D6CBB8; --soft: #5E586B; --coral: #FF5436; --tint: #FF9C87; --focus: #1D1A2F;
    --sans: "ST Sans", "DM Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    --display: "ST Display", "Bricolage Grotesque", var(--sans); color-scheme: light; }
  * { box-sizing: border-box; }
  body { margin: 0; background: var(--paper); color: var(--ink); font: 15px/1.5 var(--sans); }
  [hidden] { display: none !important; }
  :focus-visible, .pick:has(:focus-visible) { outline: 2px solid var(--focus); outline-offset: 2px; }
  header, main { max-width: 1240px; margin: 0 auto; padding: 0 24px; }
  header { display: flex; align-items: center; gap: 10px; padding-block: 18px; }
  header svg { width: 26px; height: 26px; flex: none; }
  h1 { font: 700 20px/1.2 var(--display); margin: 0; }
  header p { margin: 0 0 0 auto; color: var(--soft); font-size: 13px; }
  h2, legend { font: 700 17px/1.3 var(--display); margin: 0; padding: 0; }
  fieldset { border: 0; margin: 0; padding: 0; min-width: 0; }
  button, .pick { font: 600 14px/1.2 var(--sans); color: inherit; background: transparent; border: 1px solid var(--rule); border-radius: 8px;
    min-height: 44px; padding: 0 14px; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; white-space: nowrap; }
  button:disabled { opacity: .5; cursor: default; }
  .main { background: var(--coral); border-color: var(--coral); color: var(--ink); }

  .player { --focus: #FFC72C; background: var(--ink); color: var(--chalk); border-radius: 16px; padding: 16px; color-scheme: dark; }
  .player button, .pick { border-color: var(--line); }
  .player button:hover:enabled, .pick:hover { background: var(--raised); }
  .player .main:hover:enabled, .main:hover:enabled { background: var(--tint); }
  .player .main { border-color: var(--coral); min-width: 84px; }
  .pair { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; }
  .cut { margin: 0; min-width: 0; display: grid; gap: 8px; align-content: start; }
  .cut figcaption { display: flex; align-items: center; gap: 10px; }
  .badge { flex: none; width: 30px; height: 30px; border-radius: 8px; display: grid; place-items: center; font: 700 16px/1 var(--display); color: var(--ink); background: var(--coral); }
  .badge.b { background: var(--chalk); }
  .name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
  .pick { position: relative; }
  .pick input { position: absolute; inset: 0; width: 100%; height: 100%; opacity: 0; cursor: pointer; }
  .stage { aspect-ratio: 16 / 9; background: var(--deep); border-radius: 10px; overflow: hidden; display: grid; place-items: center; position: relative; }
  .stage video, .stage img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; }
  .subtitle { position:absolute; z-index:2; bottom:5%; max-width:95%; white-space:pre-wrap; overflow-wrap:anywhere; background:#111e; color:#fff; padding:3px 8px; font-size:clamp(12px,1.5vw,22px); text-align:center; }
  .subtitle:empty { display:none }
  #deck select, #deck input, #deck textarea {max-width:100%}
  #deck textarea { min-height:64px; }
  #deck details {margin:8px 0}
  .stage p { margin: 0; padding: 16px; color: var(--muted); text-align: center; }
  .facts { margin: 0; min-height: 20px; font-size: 13px; line-height: 20px; color: var(--muted); font-variant-numeric: tabular-nums; }
  .note { margin: 0; font-size: 13px; color: var(--tint); }
  .note:empty, .say:empty { display: none; }
  #deck { margin-top: 12px; }
  #deck:disabled { opacity: .6; }
  .track { position: relative; height: 44px; }
  .track input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; background: transparent; appearance: none; -webkit-appearance: none; cursor: pointer; border-radius: 8px; }
  .track input::-webkit-slider-runnable-track { height: 6px; border-radius: 3px; background: var(--line); }
  .track input::-moz-range-track { height: 6px; border-radius: 3px; background: var(--line); }
  .track input::-webkit-slider-thumb { -webkit-appearance: none; width: 20px; height: 20px; margin-top: -7px; border-radius: 50%; border: 3px solid var(--ink); background: var(--chalk); box-shadow: 0 0 0 1px var(--chalk); }
  .track input::-moz-range-thumb { box-sizing: border-box; width: 20px; height: 20px; border-radius: 50%; border: 3px solid var(--ink); background: var(--chalk); box-shadow: 0 0 0 1px var(--chalk); }
  /* The thumb's middle travels the width less one thumb, so the marks do too. */
  .part { position: absolute; top: 8px; height: 5px; border-radius: 3px; background: var(--coral); pointer-events: none;
    left: calc(10px + (100% - 20px) * var(--from)); width: max(3px, calc((100% - 20px) * (var(--to) - var(--from)))); }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .time { min-width: 150px; font-variant-numeric: tabular-nums; }
  .marks { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
  .sound { display: flex; align-items: center; gap: 4px; margin-left: auto; }
  .sound legend { float: left; font: 13px/44px var(--sans); color: var(--muted); margin-right: 6px; }
  .check { display: flex; align-items: center; gap: 10px; min-height: 44px; cursor: pointer; }
  .sound .check { padding: 0 8px; gap: 6px; }
  input[type=checkbox], input[type=radio] { width: 18px; height: 18px; margin: 0; flex: none; accent-color: var(--coral); }
  .keys { margin: 8px 0 0; font-size: 13px; color: var(--muted); }
  .say { margin: 12px 0 0; }

  .review { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 28px 32px; padding-block: 28px 48px; }
  .choices { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); margin-top: 6px; }
  .field { display: grid; gap: 6px; align-content: start; }
  .field label { font: 700 17px/1.3 var(--display); }
  #hold { min-height: 44px; width: 100%; font: inherit; border: 1px solid #8A8294; border-radius: 10px; padding: 10px 12px; }
  .field small { color: var(--soft); font-size: 14px; }
  .finish button { border-color: var(--soft); }
  .finish .check { flex: 1 1 320px; }
  textarea { font: inherit; color: inherit; background: #fff; border: 1px solid #8A8294; border-radius: 10px; padding: 10px 12px; min-height: 96px; width: 100%; resize: vertical; }
  .handoff { grid-column: 1 / -1; border-top: 1px solid var(--rule); padding-top: 24px; display: grid; gap: 12px; }
  .handoff p { margin: 0; color: var(--soft); }
  pre { margin: 0; padding: 16px; overflow: auto; background: var(--sunk); border-radius: 10px; font: 13px/1.55 ui-monospace, "SF Mono", Menlo, Consolas, monospace; white-space: pre-wrap; overflow-wrap: anywhere; }
  .finish { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; }

  @media (max-width: 720px) {
    header, main { padding-inline: 12px; }
    header { flex-wrap: wrap; } header p { margin: 0; flex-basis: 100%; }
    .player { padding: 12px; border-radius: 12px; }
    .pair, .review { grid-template-columns: minmax(0, 1fr); }
    .stage { max-height: 32vh; width: 100%; }
    .sound { margin-left: 0; } .keys { display: none; }
    .time { flex: 1; }
    .finish button { flex: 1 1 auto; }
  }
`;

const MARK = '<svg viewBox="0 0 20 20" aria-hidden="true" focusable="false"><path transform="translate(0 0.1104)" d="M19.801 6.951c-.213-1.015-.464-2.044-.839-3.008-.968-2.544-3.04-3.943-5.519-3.943-1.01 0-1.993 .213-2.892 .417-1.747 .412-3.735 .913-5.514 1.39-1.487 .399-2.567 .964-3.392 1.812-1.08 1.112-1.645 2.614-1.645 4.356 0 .904 .167 1.728 .352 2.539 .325 1.432 .779 2.707 1.724 3.698 1.084 1.145 2.725 1.863 4.3 1.863 .491 0 .969-.056 1.441-.157 1.506-.325 3.207-.802 4.574-1.108 .051-.009 .093 0 .13 .032 .306 .283 .7 .886 .783 1.298l.556 2.702c.111 .528 .718 .62 .927 .199l.815-1.478c.042-.075 .121-.084 .172-.019l1.575 1.988c.209 .264 .561 .329 .811 .134l.858-.695c.245-.19 .273-.542 .074-.792l-1.539-1.97c-.046-.051-.032-.101 .042-.12l1.566-.361c.445-.112 .491-.709 .084-.909l-2.248-1.117c-.046-.023-.046-.064 0-.088 1.826-1.065 3.003-2.863 3.003-5.023 0-.565-.088-1.116-.199-1.64z" fill="currentColor"/><path transform="translate(0.9917 1.0696)" d="M17.354 4.078c-.746-2.604-2.516-4.078-4.972-4.078-.793 0-1.557 .162-2.271 .32-1.96 .458-4.129 1.001-5.954 1.487-2.679 .714-4.157 2.618-4.157 5.181 0 .825 .162 1.617 .343 2.382 .278 1.214 .681 2.414 1.534 3.29 .94 .959 2.326 1.538 3.614 1.538 .338 0 .681-.037 1.01-.106 1.594-.348 3.499-.844 4.847-1.191 .367-.088 .765 .204 1.001 .454l-.241-1.613c-.046-.319 .2-.495 .473-.407 .695 .236 1.631 .583 2.271 .838 1.969-.848 3.183-2.599 3.183-4.61 0-1.242-.347-2.392-.681-3.485z" fill="#FF5436"/></svg>';

const cut = (key, letter) => `
      <figure class="cut" aria-label="Source ${letter}">
        <figcaption>
          <span class="badge ${key}">${letter}</span>
          <span class="name" id="${key}-name"></span>
          <label class="pick"><span id="${key}-pick"></span><input type="file" id="${key}-file" accept="video/*,image/*" aria-describedby="${key}-name ${key}-note"></label>
        </figcaption>
        <div class="stage" id="${key}-stage"><p id="${key}-empty"></p><span class="subtitle" id="${key}-caption"></span></div>
        <p class="facts" id="${key}-time"></p>
        <p class="note" id="${key}-note" role="status"></p>
      </figure>`;

const choices = (key, letter) => `
    <fieldset>
      <legend>What works in ${letter}</legend>
      <div class="choices">${ASPECTS.map(({ id, label }) => `
        <label class="check" id="${key}-${id}-row"><input type="checkbox" id="${key}-${id}" autocomplete="off"> ${label}</label>`).join('')}
      </div>
    </fieldset>`;

const sha = (text) => `'sha256-${createHash('sha256').update(text).digest('base64')}'`;
const font = (family, file, weight) => `@font-face { font-family: "${family}"; font-weight: ${weight}; font-display: swap; src: url("data:font/woff2;base64,${readFileSync(new URL('./fonts/' + file, import.meta.url), 'base64')}") format("woff2"); }`;

/** The whole page as one HTML string. It needs no server and asks for nothing. */
export function compareCuts(frames=null) {
  // A browser reads CRLF as LF, and the hashes have to match what it reads.
  const lf = (text) => text.replace(/\r\n/g, '\n');
  const style = lf([font('ST Sans', 'dm-sans.woff2', '100 1000'), font('ST Display', 'bricolage-grotesque.woff2', '200 800'), STYLE].join('\n'));
  const embedded=JSON.stringify(frames).replaceAll('<','\\u003c').replaceAll('>','\\u003e');
  const script = lf(`'use strict';\n(${page})(${JSON.stringify(ASPECTS)},${embedded});`);
  const policy = ["default-src 'none'", `script-src ${sha(script)}`, `style-src ${sha(style)}`, 'img-src blob:', 'media-src blob:', 'font-src data:',
    "connect-src 'none'", "base-uri 'none'", "form-action 'none'", "require-trusted-types-for 'script'", "trusted-types 'none'"].join('; ');
  return lf(`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${policy}">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<title>Compare two cuts · Show and tell</title>
<style>${style}</style>
</head>
<body>
<header>${MARK}<h1>Compare two cuts</h1><p>Your files stay on this computer.</p></header>
<main>
  <section class="player" aria-label="Player">
    <div class="pair">${cut('a', 'A')}${cut('b', 'B')}
    </div>
    <fieldset id="deck" aria-label="Play both together">
      <div class="track"><div class="part" id="part"></div><input type="range" id="seek" min="0" max="1" step="any" value="0" autocomplete="off" aria-label="Moment in both films, in seconds"></div>
      <div class="row">
        <button type="button" class="main" id="play">Play</button>
        <button type="button" id="back">Back 0.1 s</button>
        <button type="button" id="next">Forward 0.1 s</button>
        <span class="time" id="time"></span>
        <button type="button" id="in">Mark in</button>
        <button type="button" id="out">Mark out</button>
        <button type="button" id="clear">Clear marks</button>
        <span class="marks" id="marks"></span>
        <fieldset class="sound">
          <legend>Sound</legend>
          <label class="check"><input type="radio" name="sound" id="sound-off" autocomplete="off" checked> Off</label>
          <label class="check"><input type="radio" name="sound" id="sound-a" autocomplete="off"> A</label>
          <label class="check"><input type="radio" name="sound" id="sound-b" autocomplete="off"> B</label>
        </fieldset>
      </div>
      <details><summary>Frames, volume and captions</summary>
        <div class="row">
          <label>Source FPS <select id="fps"><option>23.976</option><option>24</option><option>25</option><option>29.97</option><option selected>30</option><option>50</option><option>59.94</option><option>60</option></select></label>
          <button id="frame-back" type="button">−1 frame</button><button id="frame-next" type="button">+1 frame</button>
          <span id="frame-no"></span>
          <label>Preview volume <input type="range" id="level" min="0" max="100" value="100"></label>
        </div>
        <p class="keys">Frame numbers use the selected rate. Browser seeks are approximate. Set both marks for a caption. Mark its start again to edit or remove it.</p>
        <label for="caption">Caption for this range</label><textarea maxlength="400" id="caption" autocomplete="off"></textarea>
        <div class="row"><button id="save-cue" type="button">Save caption</button><button id="cycle-cue" type="button">Next caption</button><button id="edit-cue" type="button">Edit at in</button>
        <button id="remove-cue" type="button">Remove at in</button><span id="cue-status"></span>
        <button id="vtt" type="button">Download reviewed VTT</button></div>
      </details>
      <p class="keys">Focus the player to use K for playback, arrows to move 0.1 s (1 s with Shift), and I or O for marks.</p>
    </fieldset>
    <p class="say" id="say" role="status"></p>
  </section>
  <section class="review" aria-label="Your review">${choices('a', 'A')}${choices('b', 'B')}
    <div class="field"><label for="keep">Keep</label><textarea id="keep" maxlength="2000" autocomplete="off"></textarea></div>
    <div class="field"><label for="avoid">Avoid</label><textarea id="avoid" maxlength="2000" autocomplete="off"></textarea></div>
    <div class="field"><label for="words">Approved wording</label><textarea id="words" maxlength="2000" autocomplete="off" placeholder="Optional text to preserve exactly"></textarea></div>
    <div class="field" id="hold-field"><label for="hold">Minimum reading time in seconds</label><input id="hold" inputmode="decimal" maxlength="8" autocomplete="off" placeholder="Optional" aria-describedby="hold-help"><small id="hold-help">Ask the agent to check the revised cut with the text fully visible. Transitions don’t count.</small></div>
    <section class="handoff" aria-labelledby="handoff-title">
      <h2 id="handoff-title">Handoff for your agent</h2>
      <p>This is exactly what the file will say. Any change you make asks you to review it again.</p>
      <pre id="handoff" tabindex="0" role="region" aria-label="Handoff text"></pre>
      <div class="finish">
        <label class="check"><input type="checkbox" id="reviewed" autocomplete="off"> I have read this handoff and it says what I want</label>
        <button type="button" id="copy">Copy brief</button>
        <button type="button" class="main" id="download">Download Markdown</button>
      </div>
      <p id="receipt" role="status"></p>
    </section>
  </section>
</main>
<script>${script}</script>
</body>
</html>
`);
}
