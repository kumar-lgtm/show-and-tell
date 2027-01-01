// Which view of a page a note was left on. One URL can be many screens: a slide,
// a tab, a section that swaps as you scroll. A fresh browser opens the first of
// them, and the note's selector often matches there too, so an edit to the wrong
// slide could pass. The review tab records what this file reads, the verifier
// reads it again before it measures, and a difference leaves the note open.
//
// `viewTools` runs in both pages (it is sent to Chromium as source), so it has
// to stay self-contained. Navigation is limited to scroll, the controllers
// below and the page's explicit view hook:
//
//   window.__SHOW_AND_TELL__ = { ...window.__SHOW_AND_TELL__, view: {
//     state: () => ({ slide: 3, build: 1 }),   // small whole numbers, booleans or short ids
//     restore: (state) => { goTo(state.slide, state.build); },   // may return a promise
//   } };
//
// Words are kept as short hashes, never as text. Typed values and marked private
// regions are left out before hashing.
export function viewTools(controls) {
  const own = '[data-feedback-toolbar],[data-sat-toolbar],[data-sat-root],#sat-root,[data-annotation-popup]';
  const secret = '[data-private],[data-show-and-tell-private]';
  const unread = 'script,style,noscript,template,input,textarea,select,[contenteditable]:not([contenteditable=false],[data-sk-edit]),' + secret + ',' + own;
  const norm = text => String(text ?? '').replace(/\s+/g, ' ').trim();
  // A clock's reading is not its wording.
  const steady = text => norm(text).replace(/\d{1,2}:\d{2}(:\d{2})?( ?[ap]m)?/gi, '0:00');
  function key(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16).padStart(8, '0');
  }
  const words = text => key(steady(text).slice(0, 4000));
  // Ids a framework makes up on every load say nothing about the view.
  const stable = id => (id && !/^:|:r|radix|headlessui|react-aria|mui-|\d{4,}/i.test(id) ? id : '');
  const seen = n => n.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false && n.getClientRects().length > 0;

  // What an element says. `edits`: text the reviewer changed in their own tab,
  // read as it was, because the source may not have it yet.
  function text(node, edits) {
    let out = '';
    const visit = n => {
      if (out.length > 4000) return;
      if (n.nodeType === 3) { out += n.data; return; }
      if (n.nodeType !== 1 || n.matches(unread)) return;
      const edit = edits?.find(e => e.node === n && e.from);
      if (edit) { out += edit.from; return; }
      for (const child of n.childNodes) visit(child);
    };
    visit(node);
    if (norm(out) || node.closest(secret)) return norm(out);
    const src = (node.getAttribute('src') || '').split(/[?#]/)[0];
    return norm(node.getAttribute('aria-label') || node.getAttribute('alt') || node.getAttribute('title') || (/^data:|^blob:/.test(src) ? '' : src));
  }
  // The heading that covers it: the last one before it in the smallest box that has any.
  function heading(el, edits) {
    const list = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading],legend')].filter(h => h !== el && !el.contains(h) && !h.closest(own) && seen(h));
    for (let box = el.parentElement; box; box = box.parentElement) {
      const inside = list.filter(h => box.contains(h));
      if (inside.length) return text(inside.filter(h => h.contains(el) || h.compareDocumentPosition(el) & 4).at(-1) || inside[0], edits);
    }
    return '';
  }
  // Every open panel it sits in, outermost last. None is an answer too.
  function surface(el, edits) {
    const chain = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      if (!n.matches('dialog[open],details[open],[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tabpanel],:popover-open')) continue;
      const by = (n.getAttribute('aria-labelledby') || '').split(/\s+/).map(id => id && document.getElementById(id)).filter(Boolean);
      chain.push((n.getAttribute('role') || n.localName) + ':' + steady(n.getAttribute('aria-label') || by.map(b => text(b, edits)).join(' ')));
    }
    return chain.join('|');
  }
  // The slide or section the page's own markup names.
  function slide(el) {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      for (const name of ['data-slide', 'data-slide-id', 'data-step', 'data-anchor']) if (n.getAttribute(name)) return name + '=' + n.getAttribute(name);
      if (n.getAttribute('aria-roledescription') === 'slide') return 'slide=' + (norm(n.getAttribute('aria-label')) || stable(n.id));
      if (n.matches('section,article') && stable(n.id)) return n.localName + '#' + n.id;
    }
    return '';
  }
  // Which tabs, switches and steps are on. A toggle the recorder won't press
  // counts only when it belongs to the target.
  function on(el, edits) {
    const near = el?.closest('section,article,[role=region],[role=group]');
    const list = [];
    for (const n of document.querySelectorAll('[role=tab],[role=switch],[role=radio],[aria-pressed],[aria-current=step],[aria-current=page]')) {
      if (list.length > 60 || n.closest(own + ',' + secret + ',form') || !seen(n)) continue;
      const role = n.getAttribute('role');
      const is = role === 'tab' ? 'selected' : role === 'switch' || role === 'radio' ? 'checked' : n.hasAttribute('aria-pressed') ? 'pressed' : 'current';
      if (is !== 'current' && n.getAttribute('aria-' + is) !== 'true') continue;
      const panel = document.getElementById(n.getAttribute('aria-controls') || '');
      if (is === 'pressed' && !controls.inspect(n) && !panel?.contains(el) && !(near && near.contains(n)) && n !== el) continue;
      list.push(is + ':' + (el && el.contains(n) ? '' : steady(text(n, edits))));
    }
    return list.sort().join('|');
  }

  // ---- a step the page names itself
  function cleanStep(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    const out = {}, names = Object.keys(raw).sort();
    if (!names.length || names.length > 8) return undefined;
    for (const name of names) {
      const v = raw[name];
      if (!/^[a-z][\w-]{0,31}$/i.test(name) || /token|secret|passw|email|auth|session|cookie|^(__proto__|constructor|prototype)$/i.test(name)) return undefined;
      if (!(typeof v === 'boolean' || (Number.isInteger(v) && Math.abs(v) < 1e6) || (typeof v === 'string' && /^[a-z0-9][\w.:-]{0,47}$/i.test(v)))) return undefined;
      out[name] = v;
    }
    return out;
  }
  // Detect a controller by its public shape. Never run a stored selector,
  // arbitrary global, macro or key. The page's own view contract always wins.
  function controller(win = window) {
    const explicit = win.__SHOW_AND_TELL__?.view;
    if (explicit !== undefined) return explicit;
    const doc = win.document, body = doc?.body;
    if (!body || !doc.querySelectorAll || !doc.querySelector || win.__SAT_GAME__) return;
    const wait = ms => new Promise(resolve => setTimeout(resolve,ms));
    const same = (fields,names) => Object.keys(fields).sort().join(',') === names;
    const binding=win.__SAT_VIEW_CONTROLLER__;
    if (binding!==undefined) {
      if (typeof binding!=='string' || !/^[A-Za-z_$][a-zA-Z0-9_$]{0,47}$/.test(binding) ||
          /^(?:constructor|prototype|__proto__|window|self|top|location|history|parent|document|frames|opener)$/i.test(binding))return;
      const d=Object.getOwnPropertyDescriptor(win,binding)?.value;
      const count=d?.slides?.length;
      if (!Number.isInteger(count) || count<2 || count>200)return;
      const index=['activeIndex','currentIndex','index'].find(k=>Number.isInteger(d[k]));
      const go=['slideTo','goTo','go'].find(k=>typeof d[k]==='function');
      if (!index || !go)return;
      const state=()=>d.slides.length===count && Number.isInteger(d[index]) && d[index]>=0 && d[index]<count
        ? {slide:d[index],count,controller:words(binding)} : undefined;
      if(!state())return;
      return {kind:'Linked deck',state,async restore(s,active=()=>true){
        if(!same(s,'controller,count,slide') || s.controller!==words(binding) || s.count!==count ||
          !Number.isInteger(s.slide)||s.slide<0||s.slide>=count||!state()||!active())return;
        if(d[index]!==s.slide) await d[go](s.slide);
      }};
    }
    const shots = doc.querySelectorAll('section.shot,section.slide,[data-slide-id]');
    if (shots.length >= 2 && shots.length <= 200 && doc.querySelector('canvas')) {
      // Indexed camera decks advertise a direct, instant go(index, true)
      // and normalized look coordinates. Never search unrelated globals.
      const candidates = ['__deck','__bt'].map(k=>Object.getOwnPropertyDescriptor(win,k)?.value)
        .filter(d=>typeof d?.go==='function' && Number.isInteger(d.k) && d.look &&
          ['x','y','tx','ty','at'].every(n=>Number.isFinite(d.look[n])));
      if (candidates.length === 1) {
        const d = candidates[0];
        // Some decks enumerate every stop to warm the GPU before publishing
        // ready. Never save or jump to one of those transient stops.
        const ready=()=>d===win.__bt ? d.ready===true : d.ready!==false;
        return { kind:'Camera deck', ready, state:()=>!ready() ? undefined : ({
          // Capture the rendered angle. The pointer's destination can be several
          // frames ahead of the camera, especially while motion is frozen.
          slide:d.k, x:Math.round(d.look.x*1000), y:Math.round(d.look.y*1000)
        }), async restore(s,active=()=>true) {
          if (!same(s,'slide,x,y') || ![s.slide,s.x,s.y].every(Number.isInteger) ||
              s.slide<0 || s.slide>shots.length+1 || Math.max(Math.abs(s.x),Math.abs(s.y))>1000) return;
          for (let i=0;i<45 && !ready() && active();i++) await wait(50);
          if (!active() || !ready()) return;
          d.go(s.slide,true);
          Object.assign(d.look,{x:s.x/1000,y:s.y/1000,tx:s.x/1000,ty:s.y/1000,at:win.performance.now()/1000});
          await wait(65);
        }};
      }
    }
    const left = doc.querySelector('#leftPage,.page.left'), right = doc.querySelector('#rightPage,.page.right');
    if (left && right && left.parentNode===right.parentNode && typeof win.__flip==='function') {
      const page = () => left.style.backgroundImage.match(/(?:^|\/)(pg-\d{1,6})\./i)?.[1];
      if (page()) return {kind:'Page spread',state:()=>({page:page()}),async restore(s,active=()=>true){
        if (!same(s,'page') || !/^pg-\d{1,6}$/i.test(s.page)) return;
        const seen = new Set();
        while(active() && page() && page()!==s.page && !seen.has(page()) && seen.size<24) {
          seen.add(page());
          await win.__flip(0);
        }
      }};
    }
    const deck = doc.querySelectorAll('[aria-roledescription="slideshow" i]');
    if (deck.length===1 && body.dataset?.phase && /^\d{1,3}$/.test(body.dataset?.stop||'')) {
      const nav=doc.querySelectorAll('nav button[aria-label]');
      const buttons=['Previous slide','Next slide'].map(label=>[...nav].filter(b=>
        b.getAttribute('aria-label').startsWith(label) && !b.form && !b.closest(own+','+secret)));
      if (buttons.every(group=>group.length===1 && (deck[0].contains(group[0]) ||
          (deck[0].nextElementSibling===group[0].closest('nav') && group[0].closest('nav').getAttribute('aria-label')==='Presentation controls')))) {
        const at=()=>Number(body.dataset.stop);
        return {kind:'Slide controls',state:()=>({stop:at()}),async restore(s,active=()=>true){
          if (!same(s,'stop') || !Number.isInteger(s.stop) || s.stop<0 || Math.abs(at()-s.stop)>20) return;
          const end=Date.now()+2400;
          while(active() && Date.now()<end && at()!==s.stop) {
            if (body.dataset.phase!=='still') {await wait(30);continue;}
            const was=at(), next=buttons[Number(s.stop>was)][0];
            if (!next.isConnected || next.disabled) return;
            next.click();
            await wait(35);
            if (body.dataset.phase==='still' && Math.abs(at()-s.stop)>=Math.abs(was-s.stop)) return;
          }
        }};
      }
    }
    // Same-origin framed presentations can have a compact preview that
    // has to open before its own controller can restore a stop.
    const frames=doc.querySelectorAll('iframe');
    const child=frames.length===1 ? frames[0].contentDocument : null;
    if (child?.documentElement?.hasAttribute('data-framed') && typeof child.defaultView?.playShow==='function'
        && child.querySelector('canvas') && child.defaultView.__bt?.look) {
      const open=()=>!child.documentElement.hasAttribute('data-tiny');
      return {kind:'Embedded deck',state:()=>({full:open()}),async restore(s,active=()=>true){
        if (!same(s,'full') || s.full!==true || !active() || open()) return;
        child.defaultView.playShow();
        for(let i=0;i<30 && !open() && active();i++) await wait(50);
      }};
    }
  }
  function step() {
    try { return cleanStep(controller()?.state?.()); } catch { return undefined; }
  }
  async function setStep(want) {
    const hook = controller(), clean = cleanStep(want);
    if (!clean || typeof hook?.restore !== 'function') return false;
    let timer, running=true;
    try {
      const restore = hook === window.__SHOW_AND_TELL__?.view ? hook.restore({ ...clean }) : hook.restore({ ...clean },()=>running);
      await Promise.race([Promise.resolve(restore), new Promise(done => { timer = setTimeout(done, 3000); })]);
      return true;
    } catch { return false; } finally { running=false; clearTimeout(timer); }
  }

  // ---- scroll, the page's own and the panes inside it
  const page = () => document.scrollingElement || document.documentElement;
  const span = n => [Math.max(0, n.scrollWidth - n.clientWidth), Math.max(0, n.scrollHeight - n.clientHeight)];
  function panes() {
    const list = [], count = new Map();
    for (const n of [...document.getElementsByTagName('*')].slice(0, 8000)) {
      if (n === page() || n.scrollHeight - n.clientHeight < 2 && n.scrollWidth - n.clientWidth < 2 || n.matches('textarea,input,select') || n.closest(own + ',' + secret)) continue;
      const css = getComputedStyle(n);
      if (!/auto|scroll|hidden/.test(css.overflowX + css.overflowY) || !n.clientHeight) continue;
      const id = key([n.localName, stable(n.id), n.getAttribute('role'), n.getAttribute('aria-label'), n.classList[0]].join('|')), nth = count.get(id) || 0;
      count.set(id, nth + 1);
      list.push({ n, key: id, nth });
    }
    return list;
  }
  const at = n => [Math.round(n.scrollLeft), Math.round(n.scrollTop)];
  function scrolls(el) {
    const inner = panes().filter(p => p.n.contains(el) || p.n.scrollTop || p.n.scrollLeft)
      .sort((a, b) => b.n.contains(el) - a.n.contains(el)).slice(0, 5);
    return [{ key: 'page', nth: 0, at: at(page()), of: span(page()) }, ...inner.map(p => ({ key: p.key, nth: p.nth, at: at(p.n), of: span(p.n) }))];
  }
  /** Put every pane back. `share`: at the same fraction of its length, for a window of another size. */
  function scrollTo(list, share) {
    const known = panes();
    let short = false;
    for (const { key: id, nth, at: to, of } of list) {
      const n = id === 'page' ? page() : known.find(p => p.key === id && p.nth === nth)?.n;
      if (!n) { short = short || to.some(Boolean); continue; }
      const room = span(n), want = share ? to.map((v, i) => (of[i] ? Math.round(v / of[i] * room[i]) : 0)) : to;
      if (Math.abs(n.scrollLeft - want[0]) > 1 || Math.abs(n.scrollTop - want[1]) > 1) n.scrollTo({ left: want[0], top: want[1], behavior: 'instant' });
      // Fonts and scrollbars make a page a little shorter here than in the review tab.
      const slack = Math.max(8, n.clientHeight / 10);
      if (Math.abs(n.scrollLeft - want[0]) > slack || Math.abs(n.scrollTop - want[1]) > slack) short = true;
    }
    return !short;
  }

  // A document-timed effect can be put back at a millisecond on a fresh
  // load. Scroll timelines are driven by the scroll positions below. Keep
  // only a fingerprint of the effect, never its keyframes or attribute values.
  function effects(el) {
    const out = [];
    for (let node = el, depth = 0; node; node = node.parentElement || node.getRootNode?.().host, depth++) {
      for (const a of node.getAnimations?.() || []) {
        if (a.effect?.target !== node || a.timeline !== document.timeline || typeof a.currentTime !== 'number' ||
            a.playState === 'idle' || a.playState === 'finished') continue;
        const id = key(JSON.stringify([depth, node.localName, a.animationName, a.transitionProperty, a.id,
          a.effect.pseudoElement, a.effect.getTiming(), a.effect.getKeyframes().map(k => Object.keys(k).sort())]));
        out.push({ a, id, at: Math.round(a.currentTime) });
        if (out.length > 12) return out;
      }
    }
    return out;
  }
  function position(el, motion, hold) {
    try {
      const list = effects(el);
      if (!motion.length || motion.length !== list.length || new Set(list.map(e => e.id)).size !== list.length) return false;
      if (list.some((e, i) => e.id !== motion[i].id)) return false;
      return list.every(({ a }, i) => {
        if (hold) { a.playbackRate = 0; a.currentTime = motion[i].at; }
        return a.playbackRate === 0 && Number.isFinite(a.currentTime) && Math.abs(a.currentTime - motion[i].at) <= 1;
      });
    } catch { return false; }
  }
  function read(el, edits) {
    return {
      route: key(location.pathname + location.search + location.hash), step: step(), on: key(on(el, edits)),
      ...(el ? { target: words(text(el, edits)), heading: words(heading(el, edits)), surface: key(surface(el, edits)), slide: key(slide(el)),
        aria: ['expanded', 'pressed', 'checked', 'selected', 'disabled'].filter(k => el.getAttribute('aria-' + k) === 'true').join() } : {}),
    };
  }
  /** What a note stores. Where the reviewer changed words in their tab, both readings are kept. */
  function record(el, edits = []) {
    const now = read(el), was = edits.length ? read(el, edits) : now, out = { route: [now.route], aria: now.aria, scroll: scrolls(el) };
    for (const name of ['target', 'heading', 'surface', 'slide', 'on']) out[name] = [...new Set([now[name], was[name]])];
    if (now.step) out.step = now.step;
    if (!window.__SHOW_AND_TELL__?.timeline && !window.__SAT_GAME__) {
      try {
        const list = effects(el);
        if (list.length) out.motion = list.length > 12 ? [] : list.map(({ id, at }) => ({ id, at }));
      } catch { /* The view still has its text, step and position. */ }
    }
    return out;
  }
  /** Pinned to the window or a pane, so its look can depend on how far the page is scrolled. */
  function pinned(el) {
    for (let n = el; n && n !== document.body; n = n.parentElement) if (/fixed|sticky/.test(getComputedStyle(n).position)) return true;
    return false;
  }
  function uncovered(el) {
    const r = el.getBoundingClientRect(), left = Math.max(0, r.left), right = Math.min(innerWidth, r.right), top = Math.max(0, r.top), bottom = Math.min(innerHeight, r.bottom);
    if (right - left < 2 || bottom - top < 2) return false;
    let hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
    while (hit?.shadowRoot) {
      const inner = hit.shadowRoot.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      if (!inner || inner === hit) break;
      hit = inner;
    }
    return !hit || el.contains(hit) || hit.contains(el);
  }
  return { read, record, position, text, words, cleanStep, controller, setStep, scrollTo, pinned, uncovered };
}

export const FIELDS = ['route', 'step', 'on', 'surface', 'slide', 'target', 'heading'];
const { cleanStep, words } = viewTools({});
export const wordsKey = words;
const HASH = /^[a-f0-9]{8}$/;
const whole = v => Number.isInteger(v) && Math.abs(v) < 1e7;
const pair = v => Array.isArray(v) && v.length === 2 && v.every(whole);

/** A stored view as hashes, small numbers and a clean step, whoever wrote it. `{ invalid: true }` when it is anything else. */
export function cleanView(raw) {
  if (raw == null) return undefined;
  const invalid = { invalid: true };
  if (typeof raw !== 'object' || Array.isArray(raw)) return invalid;
  const out = {};
  for (const name of FIELDS) {
    if (raw[name] === undefined) continue;
    if (name === 'step') { out.step = cleanStep(raw.step); if (!out.step) return invalid; continue; }
    if (!Array.isArray(raw[name]) || !raw[name].length || raw[name].length > 2 || !raw[name].every(v => typeof v === 'string' && HASH.test(v))) return invalid;
    out[name] = raw[name].slice();
  }
  if (!out.target || !out.route) return invalid;
  if (raw.aria !== undefined) {
    if (typeof raw.aria !== 'string' || !/^((expanded|pressed|checked|selected|disabled)(,(?!$)|$))*$/.test(raw.aria)) return invalid;
    out.aria = raw.aria;
  }
  if (raw.motion !== undefined) {
    if (!Array.isArray(raw.motion) || raw.motion.length > 12 ||
        !raw.motion.every(m => m && typeof m.id === 'string' && HASH.test(m.id) && whole(m.at))) return invalid;
    out.motion = raw.motion.map(({ id, at }) => ({ id, at }));
  }
  if (raw.scroll !== undefined) {
    if (!Array.isArray(raw.scroll) || raw.scroll.length > 6 || !raw.scroll.every(s => s && (s.key === 'page' || HASH.test(s.key)) && whole(s.nth) && pair(s.at) && pair(s.of))) return invalid;
    out.scroll = raw.scroll.map(({ key, nth, at, of }) => ({ key, nth, at: at.slice(), of: of.slice() }));
  }
  return out;
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** The first way `now` is not the view in `wanted` (a list of accepted values per field), or undefined. */
export function strayed(wanted, now, fields = FIELDS) {
  return fields.find(name => wanted[name] !== undefined && !wanted[name].some(v => same(v, now[name])));
}
const reasons = {
  route: 'the page is at a different address', step: 'the page is on a different step', on: 'different tabs or switches are on',
  surface: 'a different panel is open', slide: 'it is in a different section', target: 'the text there is different', heading: 'it is under a different heading',
  aria: 'the control is in a different state', clip: 'a different scene is showing', scroll: 'the page did not scroll back to the same place',
  motion: 'the animation could not be held at the same time',
  start: 'the page stayed on its first view', moving: 'the page kept changing', blocked: 'the page needed a request that is blocked', invalid: 'its saved place could not be read',
};
/** For the reviewer and the agent. The name is the note's own label for the element. */
export function viewIssue(why, note, when = '') {
  if (!why) return;
  const name = quotedWords(note);
  return when + 'Couldn’t reopen ' + (name ? '“' + name.slice(0, 40) + '”' : 'the view you marked') + ': ' + (reasons[why] || reasons.target) + '. Check it on the page.';
}
/** The words a note's own label quotes: `h1 "Retention"`, `paragraph: "Everything a…"`. Notes from before views were recorded have only this. */
export function quotedWords(note) {
  // Not an input: its label quotes the placeholder.
  const m = /^(?!input\b)(?:(?:list item|[a-z][\w-]*):?\s+)?"([\s\S]+)"$/.exec(String(note?.element || ''));
  return m ? m[1].replace(/(\.\.\.|…)$/, '').replace(/\s+/g, ' ').trim() : '';
}
