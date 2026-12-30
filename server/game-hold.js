// Stopping a running game so a reviewer can point at it, and letting it go on
// as if nothing had happened.
//
// Closing over requestAnimationFrame is not enough. Games read the clock, keep
// a timer as a safety net, hold the mouse, play sound, and listen for the very
// keys a note is typed with. So this stands between the page and all of those,
// and has to be there first: the loader line runs it before the game's scripts
// (`--game`). Installed later by the toolbar it still stops frames and the
// clock, but not listeners or timers that already exist.
//
// `holdGame` is inlined into the page as text: no imports, nothing outside it.
export function holdGame(w) {
  if (w.__SAT_GAME__) return w.__SAT_GAME__;
  var doc = w.document, perf = w.performance, RealDate = w.Date;
  var native = { raf: w.requestAnimationFrame.bind(w), caf: w.cancelAnimationFrame.bind(w), now: perf.now.bind(perf), date: RealDate.now.bind(RealDate), Date: RealDate,
    timeout: w.setTimeout.bind(w), clear: w.clearTimeout.bind(w), every: w.setInterval.bind(w), stop: w.clearInterval.bind(w) };
  var g = w.__SAT_GAME__ = { native: native, frozen: false, frames: 0, onframe: null, renders: [] };
  var offset = 0, at = 0, dateAt = 0, dateOffset = 0;

  // The clock stands still, then goes on from where it stood, however it is read.
  function clock() { return g.frozen ? at : native.now() - offset; }
  function today() { return g.frozen ? dateAt : native.date() - dateOffset; }
  perf.now = clock;
  RealDate.now = today;
  w.Date = new Proxy(RealDate, {
    construct: function (T, args, N) { return Reflect.construct(T, args.length ? args : [today()], N === w.Date ? T : N); },
    apply: function (T) { return new T(today()).toString(); },
  });
  try { RealDate.prototype.constructor = w.Date; } catch (e) { /* only a nicety */ }

  // Frames asked for while stopped are kept and run afterwards.
  var next = 1, asked = new Map(), kept = new Map(), turn = 0, turnAt = -1, look = null;
  function enter(t) { if (t !== turnAt) { turnAt = t; turn++; } }
  function run(id, cb) {
    return function (t) {
      enter(t); asked.delete(id);
      if (g.frozen) { kept.set(id, cb); return; }
      g.frames++; cb(t - offset);
    };
  }
  // Looking at a frame has to wait for every loop that draws it, and happen before
  // it is shown. So ours is asked for again after each of the game's, for the same
  // frame, whether the game asks from inside its last one or from a timer.
  function last() {
    if (look && look.turn === turn) native.caf(look.id);
    var mine = look = { turn: turn };
    mine.id = native.raf(function (t) { enter(t); if (look === mine) look = null; if (!g.frozen && g.onframe) { try { g.onframe(); } catch (e) { /* recording must never stop a game */ } } });
  }
  w.requestAnimationFrame = function (cb) {
    if (typeof cb !== 'function') return native.raf(cb);
    var id = next++; if (g.frozen) kept.set(id, cb); else { asked.set(id, native.raf(run(id, cb))); last(); } return id;
  };
  /** Is a frame of the game's on its way? */
  g.due = function () { return asked.size > 0; };
  w.cancelAnimationFrame = function (id) { kept.delete(id); if (asked.has(id)) { native.caf(asked.get(id)); asked.delete(id); } };

  // A timer has the time it had left, not the time that passed while stopped.
  var timers = new Map();
  function arm(t) {
    t.due = clock() + t.left;
    t.native = native.timeout(function () {
      if (t.every === undefined) timers.delete(t.id); else { t.left = Math.max(0, t.due + t.every - clock()); arm(t); }
      t.cb.apply(w, t.args);
    }, t.left);
    return t.native;
  }
  function timer(cb, ms, args, every) {
    var t = { cb: cb, args: args, left: Math.max(0, Number(ms) || 0) }; if (every) t.every = Math.max(4, t.left);
    t.id = arm(t); if (g.frozen) native.clear(t.native);
    timers.set(t.id, t); return t.id;
  }
  w.setTimeout = function (cb, ms) { return typeof cb !== 'function' ? native.timeout(cb, ms) : timer(cb, ms, Array.prototype.slice.call(arguments, 2)); };
  w.setInterval = function (cb, ms) { return typeof cb !== 'function' ? native.every(cb, ms) : timer(cb, ms, Array.prototype.slice.call(arguments, 2), true); };
  w.clearTimeout = w.clearInterval = function (id) { var t = timers.get(Number(id)); if (t) { timers.delete(t.id); native.clear(t.native); } else native.clear(id); };

  // What the page listens for while it plays. The toolbar's own listeners are
  // told apart by where they are added from.
  var TYPES = /^(key|pointer|mouse|touch|click|dblclick|auxclick|contextmenu|wheel|blur$|focus$|visibilitychange|pagehide|resize|gamepad|device)/;
  var proto = w.EventTarget.prototype, add = proto.addEventListener, remove = proto.removeEventListener, wraps = new WeakMap();
  // The keyboard router must keep hearing presses even while the game is frozen.
  native.listen = add;
  var down = new Map();
  function pass(e) { if (offset && !Object.prototype.hasOwnProperty.call(e, 'timeStamp')) { try { Object.defineProperty(e, 'timeStamp', { value: e.timeStamp - offset, configurable: true }); } catch (x) {} } }
  function hand(me, cb, e) { pass(e); return typeof cb === 'function' ? cb.call(me, e) : cb.handleEvent(e); }
  // Opening the toolbar is not a move in the game. Its keys and a press on it come a
  // moment before the game is stopped, and F or a click would change what is stopped.
  // And what the game didn't hear pressed, on the toolbar or while it was stopped, it
  // doesn't hear let go of either: a drag that ends without having begun breaks games.
  var ON_IT = /^(pointerdown|mousedown|click|dblclick|touch.*)$/, skip = new WeakSet(), unheard = new Set(), telling = false, lent = null; // a touch belongs to where the finger came down
  function ours(e) {
    if (e.type === 'keydown') return g.opens(e) || g.chord && (e.metaKey || e.ctrlKey) && e.shiftKey && (e.key === 'f' || e.key === 'F');
    return ON_IT.test(e.type) && e.composedPath().some(function (n) { return n.matches && n.matches('[data-feedback-toolbar],[data-sat-root]'); });
  }
  /** One key opens and closes the toolbar in a game: on the way to the F, Shift is a dash and Ctrl a crouch. */
  g.key = false; // set by the toolbar, once it is there to open
  g.code = 'Backquote'; // the key the reviewer chose for it
  g.chord = true; // Cmd or Ctrl, Shift, F: also the toolbar's, unless the reviewer turned it off
  g.opens = function (e) {
    var n = e.composedPath()[0] || {};
    return g.key && e.code === g.code && !e.metaKey && !e.altKey && !e.isComposing && !stroke(e) && !n.isContentEditable && !/^(INPUT|TEXTAREA|SELECT)$/.test(n.nodeName);
  };
  /** Shift held to run is no reason to miss it. Shift and ` pressed as one are a ~, which some games open a console with. */
  function stroke(e) {
    return !g.frozen && (e.shiftKey || e.ctrlKey) && Array.from(down.values()).some(function (k) { return (k.key === 'Shift' || k.key === 'Control') && native.now() - k.at < 200; });
  }
  /** What is pressed, the same for its press and its release. */
  function pressed(e) {
    if (/^key/.test(e.type)) return ['key ' + (e.code || e.key)];
    if (/^touch/.test(e.type)) return Array.from(e.changedTouches || []).map(function (t) { return 'touch ' + t.identifier; });
    return [/^pointer/.test(e.type) ? 'pointer ' + e.pointerId : 'button ' + e.button];
  }
  // Buttons and fingers the game heard go down, by what is under them, and those let go of while it was stopped.
  var heard = new Map(), late = [], stray = false;
  function first(e) {
    if (telling) return;
    back();
    // Fire held into the stop and let go of there: a click for the browser, but nobody is pointing at anything.
    // Not reset by mousedown, as a finger's click brings its own. A button pressed with Enter has no `detail`.
    if (e.type === 'pointerdown') stray = false;
    if (e.type === 'click' && g.frozen && stray && e.detail) { stray = false; e.stopImmediatePropagation(); return; }
    var it = ours(e), quietly = g.frozen || it;
    if (/(down|start)$/.test(e.type)) pressed(e).forEach(function (k) { if (quietly) { if (!e.repeat) unheard.add(k); return; } unheard.delete(k); if (e.type !== 'keydown') heard.set(k, e.composedPath()[0]); });
    else if (/(up|end|cancel)$/.test(e.type)) { var list = pressed(e); it = it || (list.length > 0 && list.every(function (k) { return unheard.has(k); })); list.forEach(function (k) { unheard.delete(k); if (g.frozen && heard.has(k)) { late.push([e, k, heard.get(k)]); stray = true; } heard.delete(k); }); }
    if (g.frozen || !it) return;
    skip.add(e); lent = lift([e.type]); native.timeout(back, 0);
  }
  /** The release the game missed, on what was pressed, where it was let go of. */
  function release(e, k, on) {
    var target = on && on.isConnected ? on : doc.body || doc, touch = Array.from(e.changedTouches || []).filter(function (t) { return k === 'touch ' + t.identifier; })[0], at = touch || e;
    var how = { bubbles: true, cancelable: true, composed: true, clientX: at.clientX, clientY: at.clientY, screenX: at.screenX, screenY: at.screenY };
    if (touch) { how.identifier = touch.identifier; how.target = target; return tell(target, new w.TouchEvent(e.type, { bubbles: true, cancelable: true, composed: true, touches: [], targetTouches: [], changedTouches: [new w.Touch(how)] })); }
    how.button = e.button; how.buttons = 0; if (e.pointerId !== undefined) { how.pointerId = e.pointerId; how.pointerType = e.pointerType; how.isPrimary = e.isPrimary; }
    tell(target, /^pointer/.test(e.type) ? new w.PointerEvent(e.type, how) : new w.MouseEvent(e.type, how));
  }
  function tell(target, e) { telling = true; try { target.dispatchEvent(e); } finally { telling = false; } }
  /** Handlers set as a property (`onkeydown = …`) can't be told to skip an event, so another stands in for them. One the game changes meanwhile stays changed. */
  function hush() {}
  function lift(kinds) {
    var out = [];
    [w, doc, doc.body].concat(Array.prototype.slice.call(doc.querySelectorAll('canvas'))).forEach(function (t) {
      if (t) kinds.forEach(function (k) { var h = t['on' + k]; if (typeof h === 'function' && h !== hush) { out.push([t, 'on' + k, h]); t['on' + k] = hush; } });
    });
    return out;
  }
  function put(list) { list.forEach(function (h) { if (h[0][h[1]] === hush) h[0][h[1]] = h[2]; }); }
  function back() { var list = lent; lent = null; if (list) put(list); }
  /** A key the toolbar has a use for (toolbar/keyboard.js): it goes on to the toolbar, and the game doesn't hear it. */
  g.hide = function (e) { skip.add(e); lent = (lent || []).concat(lift([e.type])); native.timeout(back, 0); };
  ['keydown', 'keyup', 'pointerdown', 'pointerup', 'pointercancel', 'mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchmove', 'touchend', 'touchcancel'].forEach(function (k) { add.call(w, k, first, { capture: true, passive: true }); });
  function guard(cb) {
    if (!wraps.has(cb)) wraps.set(cb, function (e) { if (!g.frozen && !skip.has(e)) return hand(this, cb, e); });
    return wraps.get(cb);
  }
  function captures(opts) { return !!(opts && typeof opts === 'object' ? opts.capture : opts); }
  // What is registered, by target, listener, type and phase. As in a browser, the
  // same one twice counts once, and the first registration is the one that stays.
  var listed = new WeakMap();
  function book(target, cb, make) {
    var all = listed.get(target); if (!all && make) listed.set(target, all = new Map());
    var mine = all && all.get(cb); if (!mine && make) all.set(cb, mine = new Map());
    return mine;
  }
  function strike(target, cb, key) { var mine = book(target, cb); if (mine) { mine.delete(key); if (!mine.size) listed.get(target).delete(cb); } }
  proto.addEventListener = function (type, cb, opts) {
    var target = this || w;
    if (!cb || !TYPES.test(type) || /show-and-tell\.js/.test(new Error().stack || '')) return add.call(target, type, cb, opts);
    var phase = captures(opts), key = type + '|' + phase, mine = book(target, cb, true), signal = opts && typeof opts === 'object' ? opts.signal : null;
    if (mine.has(key)) return;
    if (signal && signal.aborted) return;
    var f = guard(cb), options = opts;
    if (opts && typeof opts === 'object' && opts.once) {
      // The browser would use a `once` listener up on a key typed into a note. Ours goes after it was heard.
      f = function (e) { if (g.frozen || skip.has(e)) return; remove.call(target, type, f, phase); strike(target, cb, key); return hand(this, cb, e); };
      options = { capture: phase }; if (opts.passive !== undefined) options.passive = opts.passive; if (signal) options.signal = signal;
    }
    mine.set(key, f);
    if (signal) add.call(signal, 'abort', function () { strike(target, cb, key); }, { once: true });
    return add.call(target, type, f, options);
  };
  proto.removeEventListener = function (type, cb, opts) {
    var target = this || w, phase = captures(opts), key = type + '|' + phase; remove.call(target, type, cb, opts); if (!cb) return;
    var mine = book(target, cb), f = mine && mine.get(key); if (f) { remove.call(target, type, f, phase); strike(target, cb, key); }
  };
  add.call(w, 'keydown', function (e) { if (!g.frozen && !skip.has(e) && !(e.repeat && down.has(e.code || e.key))) down.set(e.code || e.key, { at: native.now(), code: e.code, key: e.key, keyCode: e.keyCode, which: e.which, location: e.location }); }, true);
  add.call(w, 'keyup', function (e) { if (!g.frozen) down.delete(e.code || e.key); }, true);

  // Sound: contexts and elements that were playing pause, and only those resume.
  // Finished ones are let go: a game makes one per shot, and a page may only have so many.
  var sounds = new Set(), players = new Set(), known = new WeakSet(), quiet = [], handlers = [], moving = [], locked = null, sizeAt = '';
  ['AudioContext', 'webkitAudioContext'].forEach(function (name) {
    var Real = w[name]; if (!Real) return;
    w[name] = new Proxy(Real, { construct: function (T, args, N) {
      var c = Reflect.construct(T, args, N === w[name] ? T : N); sounds.add(c);
      add.call(c, 'statechange', function () { if (c.state === 'closed') sounds.delete(c); }); return c;
    } });
  });
  var play = w.HTMLMediaElement.prototype.play;
  function over(e) { var m = e.currentTarget; if (m.paused || m.ended) players.delete(m); } // paused and played again at once: still playing
  w.HTMLMediaElement.prototype.play = function () {
    players.add(this);
    if (!known.has(this)) { known.add(this); add.call(this, 'ended', over); add.call(this, 'pause', over); add.call(this, 'emptied', over); add.call(this, 'error', over); }
    return play.apply(this, arguments);
  };

  // three.js announces every renderer it makes to its devtools. The last few
  // draws say which scene and camera are on screen (three-pick.js): a mirror is
  // drawn inside another draw, a small map in a small part of the picture.
  var tools = w.__THREE_DEVTOOLS__ = w.__THREE_DEVTOOLS__ || new w.EventTarget(), depth = 0;
  var box = { copy: function (v) { return { x: v.x, y: v.y, z: v.z, w: v.w }; } };
  add.call(tools, 'observe', function (e) {
    var o = e.detail; if (!o || o.isScene) return;
    function watch() {
      if (typeof o.render !== 'function' || o.render.sat) return;
      var draw = o.render;
      o.render = function (scene, camera) {
        if (scene && camera && scene.isObject3D) {
          var view = null, target = null;
          try { target = o.getRenderTarget && o.getRenderTarget(); view = o.getViewport && o.getViewport(box); } catch (x) {}
          g.renders.push({ scene: scene, camera: camera, renderer: o, frame: g.frames, depth: depth, target: target ? [target.width, target.height] : null, view: view }); if (g.renders.length > 40) g.renders.shift();
        }
        depth++; try { return draw.apply(this, arguments); } finally { depth--; }
      };
      o.render.sat = true;
    }
    watch(); Promise.resolve().then(watch);
  });

  var ON = ['keydown', 'keyup', 'keypress', 'mousedown', 'mouseup', 'mousemove', 'mouseenter', 'mouseleave', 'click', 'dblclick', 'auxclick', 'pointerdown', 'pointerup', 'pointermove', 'pointerlockchange', 'pointerlockerror',
    'touchstart', 'touchmove', 'touchend', 'wheel', 'blur', 'focus', 'visibilitychange', 'pagehide', 'contextmenu', 'resize'];
  function room() { return w.innerWidth + 'x' + w.innerHeight; }
  g.freeze = function () {
    if (g.frozen) return;
    at = clock(); dateAt = today(); g.stoppedAt = native.now(); g.stoppedDate = native.date(); g.frozen = true; sizeAt = room();
    timers.forEach(function (t) { native.clear(t.native); t.left = Math.max(0, t.due - at); });
    quiet = []; sounds.forEach(function (c) { if (c.state === 'running') { quiet.push(function () { c.resume(); }); c.suspend().catch(function () {}); } });
    Array.from(new Set(Array.from(players).concat(Array.from(doc.querySelectorAll('audio,video'))))).forEach(function (m) { if (m.closest('[data-feedback-toolbar],[data-sat-root]')) return; if (!m.paused) { quiet.push(function () { players.add(m); play.call(m).catch(function () {}); }); m.pause(); } });
    back(); handlers = lift(ON);
    moving = (doc.getAnimations ? doc.getAnimations() : []).filter(function (a) { var n = a.effect && a.effect.target; return a.playState === 'running' && n && !(n.closest && n.closest('[data-feedback-toolbar],[data-sat-root]')); });
    moving.forEach(function (a) { a.pause(); });
    // After `frozen`: the game must not hear that it lost the mouse, or it opens its own pause menu.
    locked = doc.pointerLockElement; if (locked && doc.exitPointerLock) doc.exitPointerLock();
  };
  g.thaw = function () {
    if (!g.frozen) return;
    offset += native.now() - g.stoppedAt; dateOffset += native.date() - g.stoppedDate; g.frozen = false;
    put(handlers);
    moving.forEach(function (a) { try { a.play(); } catch (e) {} });
    quiet.forEach(function (f) { f(); });
    // Keys let go of while it was stopped. Older games read keyCode, which an event made here leaves at 0.
    var held = Array.from(down.values()); down.clear();
    held.forEach(function (k) {
      var e = new w.KeyboardEvent('keyup', { code: k.code, key: k.key, keyCode: k.keyCode, which: k.which, location: k.location, bubbles: true, cancelable: true });
      ['keyCode', 'which'].forEach(function (p) { if (e[p] !== k[p]) { try { Object.defineProperty(e, p, { value: k[p] }); } catch (x) {} } });
      tell(doc.body || doc, e); unheard.add('key ' + (k.code || k.key)); // if it is still down, that was its release
    });
    var missed = late; late = []; missed.forEach(function (x) { try { release(x[0], x[1], x[2]); } catch (err) { /* no touch events in this browser */ } });
    if (room() !== sizeAt) w.dispatchEvent(new w.Event('resize'));
    timers.forEach(arm);
    var waiting = Array.from(kept); kept.clear();
    waiting.forEach(function (x) { asked.set(x[0], native.raf(run(x[0], x[1]))); }); last();
    if (locked && locked.isConnected && locked.requestPointerLock) { try { var p = locked.requestPointerLock(); if (p && p.catch) p.catch(function () {}); } catch (e) {} }
    locked = null;
  };
  /** Seconds this run has been playing, without the stops. */
  g.played = function () { return clock() / 1000; };
  return g;
}

/** The text the loader line starts with on a game page. */
export const holdGameScript = () => `(${holdGame.toString().replace(/^\s*\/\/.*$/gm, '').replace(/<\/script/gi, '<\\/script')})(window);`;
