/**
 * Who has the keyboard: the project, or Review.
 *
 * One key does one thing. When closed, only the launcher and
 * enabled quick tools can start Review. While it is open (Review) the page
 * holds its place: a letter picks a tool, a key typed in a note stays in the
 * note, and the page's own shortcuts hear neither the press nor the release.
 *
 * Every shortcut goes through `decide()` here. It runs from the guard
 * (server/key-guard.js), first in line on window, and gives each key one of:
 *
 *   pass    the project's. Nothing of ours acts on it.
 *   claim   a review command: stopped at once, run once, its release swallowed.
 *   hide    ours to handle where it lands (a note's Enter, Escape, a menu's
 *           arrows). It travels as usual and the page's listeners skip it.
 *   stop    the browser's own default is all it needs (a key that is part of
 *           composing a character, a held Escape). No listener hears it.
 *
 * A key belongs to whoever heard it go down. A game's held arrow is let go of
 * in the game even if Review opened meanwhile; a T that opened Tweak is never
 * heard by the page as a release.
 *
 * "Use the page" gives the project its keys with the bar still open. Our own
 * buttons, panels and notes keep the keys pressed in them. Escape, the
 * launcher and enabled quick tools still work.
 *
 * Holding Space does the same until it is let go, then the mode from before is
 * back. Not where Space already means something: in text, on a focused control,
 * in a note or a menu, with a modifier, or in a game.
 *
 * What a page can do (all optional):
 *
 *   document.addEventListener('show-and-tell:keys', (e) => e.detail.owner)  // 'review' | 'project'
 *   window.__SHOW_AND_TELL__.keys.owner
 *   window.__SHOW_AND_TELL__.keys.owns(event)   // true: this key is Review's. For a listener that
 *                                               // was there before the toolbar and can't be silenced.
 *   window.__SHOW_AND_TELL__ = { keyboard: { pause() {}, resume() {} } }    // called as Review opens and closes
 *   window.__SHOW_AND_TELL__ = { keys: { launcher: false } }                // before the toolbar loads: see DEFAULTS
 *   <div data-show-and-tell-keys>               // keys pressed in here stay the page's during Review
 *   <div data-show-and-tell-keys="Space,ArrowLeft,i">   // only these do
 */
import { listenOn } from './listen.js';
import { watchFrames } from './selector.js';
import { installKeyGuard } from '../server/key-guard.js';

/** The two key maps. A letter not in the map does nothing in Review. */
export const MAPS = {
  review: { comment: 'C', edit: 'E', tweak: 'T', voice: 'V', inbox: 'I', help: '?' },
  // The keys from before. Clear and Send have a button and no key in either map.
  classic: { comment: 'N', edit: 'T', tweak: 'D', voice: 'V', layout: 'L', pause: 'P', markers: 'H', copy: 'C', help: '?' },
};
/** `launcher` is a KeyboardEvent.code, or '' for none. `alias` is Cmd or Ctrl, Shift, F. */
export const DEFAULTS = { map: 'review', launcher: 'Backquote', alias: true, quick: true };
// Browser-local, like the toolbar's position: a `show-and-tell-*` key would ride the KV bridge to every reviewer.
const STORE = () => 'feedback-toolbar-keys:' + (window.__SAT_PROJECT__ || location.pathname);
const KNOWN = 'feedback-toolbar-keys-known';
const USED_BEFORE = ['feedback-toolbar-reviewer', 'feedback-toolbar-placed', 'feedback-toolbar-position'];

const NAMES = { Backquote: '`', Slash: '/', Backslash: '\\', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.' };
/** What a key is called: `KeyR` is R. */
export const keyName = (code) => NAMES[code] || String(code || '').replace(/^(Key|Digit)(?=.$)/, '');

/** Settings that can be used, whatever was stored or passed in. */
export function cleanKeys(...sources) {
  const out = { ...DEFAULTS };
  for (const s of sources) {
    if (!s || typeof s !== 'object') continue;
    if (Object.hasOwn(MAPS, s.map)) out.map = s.map;
    if (s.launcher === false || s.launcher === '') out.launcher = '';
    else if (typeof s.launcher === 'string' && canLaunch(s.launcher)) out.launcher = s.launcher;
    if (typeof s.quick === 'boolean') out.quick = s.quick;
    if (typeof s.alias === 'boolean') out.alias = s.alias;
  }
  return out;
}
/** Keys that move, type, confirm or modify can't open the toolbar; nor can a letter that is a tool in either map. */
export function canLaunch(code) {
  if (!/^[A-Za-z0-9]{2,24}$/.test(code) || /^(Escape|Enter|NumpadEnter|Tab|Space|Backspace|Delete|Home|End|Page.*|Arrow.*|Shift.*|Control.*|Alt.*|Meta.*|OS.*|CapsLock|Fn|Unidentified)$/.test(code)) return false;
  return !Object.values(MAPS).some((m) => Object.values(m).some((k) => code === 'Key' + k));
}

/** The letter of a press, whatever the alphabet: the key's place on the board when it types no Latin letter. */
export function letterOf(e) {
  const k = e.key || '';
  if (k.length === 1 && k.charCodeAt(0) > 127 && /^Key[A-Z]$/.test(e.code || '')) return e.code.slice(3);
  return k.length === 1 ? k.toUpperCase() : k;
}
/** The action a bare key has in a map, or ''. */
export function actionFor(e, map) {
  const k = letterOf(e);
  if (e.shiftKey && k !== '?') return '';
  return Object.keys(MAPS[map]).find((a) => MAPS[map][a] === k) || '';
}

const PRESSED = /^(button|checkbox|radio|range|color|file|submit|reset|image)$/;
/**
 * Is this key text? Asked of the real target, through open shadow roots:
 * `contenteditable="plaintext-only"`, a textbox role and a select's
 * type-to-find count. A focused component with a closed root says nothing about
 * what is inside it, so it gets the benefit of the doubt.
 */
export const typing = (e) => isText(e.composedPath()[0]);
function isText(t) {
  if (t?.nodeType !== 1) return false; // not instanceof: it may be in a frame
  if (t.isContentEditable) return true;
  if (t.localName === 'input') return !PRESSED.test(t.type);
  if (t.closest('textarea,select,[role=textbox],[role=searchbox],[role=combobox],[role=spinbutton]')) return true;
  return t.localName.includes('-') && !t.shadowRoot && t.matches(':focus');
}

const SHELL = '[data-sat-toolbar] .sat-shell';
const CHROME = '[data-feedback-toolbar],[data-sat-root],[data-annotation-popup],[data-annotation-marker]';
const shell = () => document.querySelector(SHELL);
const expanded = (s = shell()) => !!s && /expanded/.test(s.className);
const inChrome = (e) => e.composedPath().some((n) => n instanceof Element && n.matches(CHROME));
const inPageText = (e) => !!window.__SAT_EDIT__?.active && !holding() && e.composedPath().some((n) => n?.nodeType === 1 && n.matches('[data-sk-edit]'));
const recording = () => !!window.__SAT_VOICE_RECORDING__ && window.__SAT_VOICE_KIND__ === 'session';
const holding = () => !!window.__SAT_NATIVE__?.holding;
const usingPage = () => !!window.__SAT_NATIVE__?.usingPage && expanded();
const checking = () => !!window.__SAT_CHECK__?.showing?.();
/** A dialog of ours on screen with the toolbar closed: the agent's question, Check. */
const dialogUp = () => [...document.querySelectorAll('.sk-edit-ui')].some((h) => [...(h.shadowRoot?.querySelectorAll('[role=dialog]') || [])].some((n) => n.getClientRects().length > 0));

/** 'review' or 'project'. While Talk or "Use the page" lets the reviewer use the page, the project has the keys back. */
export function owner() {
  if (recording() && !window.__SAT_VOICE_POINT__) return 'project';
  return expanded() && !usingPage() || checking() || document.querySelector('[data-annotation-popup]') ? 'review' : 'project';
}

// The native toolbar can take a comment before the session supplies the other tools.
// An explicit shortcut overrides the preference to open in Use the page.
const commands = {
  canStart: (action) => action === 'comment',
  comment() {
    const native = window.__SAT_NATIVE__;
    if (native?.arranging) native.stopArrange();
    if (native?.usingPage) native.usePage(false);
  },
};
/** What each action does. A name with no command is not a shortcut. */
export const setCommands = (more) => { Object.assign(commands, more); };

let guard = null, config = {}, settings = cleanKeys(), stored = null, capture = null, was = 'project', entry = null, usedBefore = false;
const held = new Map(); // physical key → what its press was
const PASS = { kind: 'pass' }, HIDE = { kind: 'hide' }, STOP = { kind: 'stop' }, CLAIM = { kind: 'claim' };
const theirs = new WeakSet();
/** Was this press given to the page? Asked by handlers of ours that hear it all the same. */
export const isTheirs = (e) => theirs.has(e);
const idOf = (e) => e.code || e.key;
// Keep game controls, disabled launchers and explicitly reserved page keys intact.
export const quickKeys = () => !!(settings.quick && settings.launcher && !window.__SAT_GAME__);
const chord = (e) => settings.alias && (e.metaKey || e.ctrlKey) && e.shiftKey && !e.altKey && letterOf(e) === 'F';
function launches(e) {
  if (!settings.launcher) return false;
  // A game also takes it with Shift or Ctrl held, to run or crouch, and knows when that is a character instead.
  const game = window.__SAT_GAME__;
  if (game?.key) return game.opens(e);
  return e.code === settings.launcher && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && !typing(e);
}
/** A part of the page that keeps its keys during Review: a player's controls. */
function pagesOwn(e) {
  const at = e.composedPath().find((n) => n?.nodeType === 1 && n.hasAttribute('data-show-and-tell-keys'));
  if (!at) return false;
  const list = at.getAttribute('data-show-and-tell-keys').split(',').map((k) => k.trim().toLowerCase()).filter(Boolean);
  return !list.length || list.includes(e.key === ' ' ? 'space' : String(e.key).toLowerCase());
}

const CONTROL = 'a[href],area[href],button,input,select,textarea,summary,audio[controls],video[controls],[tabindex]:not([tabindex^="-"]),[role=button],[role=link],[role=checkbox],[role=switch],[role=radio],[role=slider],[role=tab],[role=option],[role=treeitem],[role=gridcell],[role^=menuitem]';
/**
 * Does Space belong to what has focus? Not when a pointer put focus there (a
 * mode button just clicked, a button used during the last hold), nor on Comment
 * while commenting, where pressing it again does nothing and a new note leaves focus.
 */
function onControl(e) {
  const t = e.composedPath()[0];
  if (t?.nodeType !== 1) return false;
  const bar = !!t.closest(SHELL);
  if (inChrome(e) && !bar) return true;
  if (t === tapped || bar && t.matches('[data-mode=comment][aria-pressed=true]')) return false;
  return t.matches(CONTROL);
}
const isSpace = (e) => e.code === 'Space' || e.key === ' ';
/** Would this press start using the page for as long as it is held? */
const holds = (e) => isSpace(e) && !e.repeat && !e.shiftKey && !onControl(e) && !!window.__SAT_NATIVE__?.canHold?.();
/** Review's own keys end a hold first, then do what they always do. So does Cmd: a Mac never reports a key let go of under it. */
function takesBack(e) {
  if (e.isComposing || e.repeat || e.defaultPrevented) return false;
  if (e.key === 'Escape' || e.key === 'Meta' || chord(e) || launches(e)) return true;
  if (e.metaKey || e.ctrlKey || e.altKey || typing(e) || pagesOwn(e) || !quickKeys()) return false;
  return !!commands.canStart?.(actionFor(e, settings.map));
}

/** What a key is, with nothing done about it. */
// A quick tap keeps Comment open. A deliberate hold from the closed
// launcher lends the page to Review for just one note.
let single=null, waitingKey=null, singleTimer;
function armSingle(id){
  const native=window.__SAT_NATIVE__;
  if(!native?.flow.state.open||native.flow.state.composing)return;
  waitingKey=id;
  clearTimeout(singleTimer);
  singleTimer=setTimeout(()=>{
    if(waitingKey!==id||!held.has(id)||!native.flow.state.open||native.usingPage||native.flow.state.composing)return;
    single=id;
    native.root.dataset.single='true';
  },320);
}
export function finishSingle() {
  if (!single) return;
  single=null;
  const native=window.__SAT_NATIVE__;
  if(native)delete native.root.dataset.single;
  if(native?.flow.state.open && !native.flow.state.composing)toggle();
}
function decide(e) {
  const id = idOf(e), before = held.get(id);
  if (e.type !== 'keydown') return before || PASS;
  if (e.repeat && before) return before === HIDE && e.key === 'Escape' ? CLAIM : before;
  if (capture) return { kind: 'claim', run: capture };
  const composing = e.isComposing || e.keyCode === 229, text = typing(e), review = owner() === 'review';
  // The closed toolbar is a button on the page: Enter and Space press it, even when tool keys are off.
  const s = shell(), onButton = !!s && !expanded(s) && e.composedPath()[0] === s;
  const ours = !onButton && inChrome(e) || inPageText(e);
  if (composing) return ours ? STOP : PASS;
  const handled = e.defaultPrevented; // a listener from before ours has used it
  if (!handled && s && !e.repeat && (chord(e) || launches(e))) return { kind: 'claim', run: toggle };
  const altGr = !!e.getModifierState?.('AltGraph'), bare = !e.metaKey && !e.ctrlKey && !e.altKey && !altGr;
  // Always Review's, even from a field on the page, or there would be no way back out of it. One press, one layer.
  // A reselect is ahead of the editor. Its standalone key listener, like
  // project listeners on window, cannot hear keys hidden by the guard.
  if (e.key === 'Escape' && window.__SAT_EDIT__?.cancelPlacement)
    return { kind: 'claim', run: () => window.__SAT_EDIT__.cancelPlacement(null) };
  if (e.key === 'Escape') return review || usingPage() || ours || recording() && !text || dialogUp() ? HIDE : PASS;
  if (onButton && bare && (e.key === 'Enter' || e.key === ' ')) return HIDE;
  // Space again while a press on the page keeps the last hold going.
  if (holding() && lease && isSpace(e) && bare && !text) return { kind: 'claim', run: () => { lease.up = false; } };
  if (pagesOwn(e)) return PASS;
  if (ours && text) return HIDE;
  if (s && !review && !ours && !text && bare && !handled && !e.repeat && quickKeys() && !recording()) {
    const action = actionFor(e, settings.map);
    if (commands.canStart?.(action) && !dialogUp()) return { kind: 'claim', action, run() {
      const start=!expanded(s);
      if(start)toggle();
      if(expanded(s)){
        commands[action]();
        if(start&&action==='comment')armSingle(id);
      }
    } };
  }
  if (review && !text && bare && !handled && holds(e)) return { kind: 'claim', run: startHold };
  if ((review || ours && usingPage()) && !text) {
    const action = bare && !handled && !e.repeat && expanded(s) && !recordingPaused() ? actionFor(e, settings.map) : '';
    if (action && commands[action]) return { kind: 'claim', run: () => commands[action](), action };
    if (bare) return HIDE;
  }
  // Cmd or Ctrl with a letter is the page's or the browser's, from a button of ours too. With Enter it is Send.
  return ours && (bare || e.key === 'Enter') ? HIDE : PASS;
}
const recordingPaused = () => recording() && !window.__SAT_VOICE_POINT__;

/**
 * On a page whose scripts ran before the guard, `hide` only reaches listeners
 * added since. A key no listener of ours needs is stopped outright instead,
 * which also covers the page's older ones below window.
 */
function onlyTheBrowser(e) {
  const t = e.composedPath()[0], k = e.key;
  if (!(t instanceof Element) || !(k.length === 1 || /^(Arrow|Page|Home$|End$|Backspace$|Delete$)/.test(k))) return false;
  if (inChrome(e) || inPageText(e)) {
    // With a deferred loader we stop plain editing keys before the page's
    // listeners. Option + up/down belongs to the note's target selector.
    if (t.matches('textarea.sat-field') && t.closest('[data-annotation-popup]') &&
        e.altKey && !e.ctrlKey && !e.metaKey && (k === 'ArrowUp' || k === 'ArrowDown')) return false;
    if (t.localName === 'textarea') return true;
    return typing(e) && k.length === 1 && k !== ' ';
  }
  return t === document.body && !checking() && !document.querySelector('[data-sk-arrange]');
}

function onKey(e, framed = false) {
  if (lease && e.type === 'keydown' && takesBack(e)) endHold();
  const v = decide(e), id = idOf(e);
  if(waitingKey===id&&e.type==='keyup')waitingKey=null;
  if(single===id && e.type==='keyup' && !window.__SAT_NATIVE__?.flow.state.composing && !pointing)finishSingle();
  if (e.type === 'keyup') held.delete(id);
  // Not a repeat: one of a key the project is holding is hidden in a note, but its release is still the project's.
  else if (e.type === 'keydown' && !e.repeat) { if (v === PASS) held.delete(id); else held.set(id, { claim: CLAIM, stop: STOP, hide: HIDE }[v.kind]); }
  if (lease && e.type === 'keyup' && id === lease.id) { lease.up = true; if (!pointing) endHold(); }
  if (v.kind === 'pass') { theirs.add(e); return; }
  // A key released after focus returned to the page is still ours. Inline
  // edits live under the project's own DOM listeners. Keep native editing
  // (beforeinput and input), without bubbling the key through the project.
  if (v.kind === 'hide' && !inChrome(e)) {
    const line = inPageText(e) && e.composedPath().find(n => n?.matches?.('[data-sk-edit]'));
    if (framed && e.key === 'Escape') {
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.type === 'keydown' && !e.repeat) {
        if (line) { line.blur(); shell()?.querySelector('[data-mode=edit]')?.focus({ preventScroll: true }); }
        else if (!commands.closePanel?.()) toggle();
      }
      return;
    }
    if (line && e.key !== 'Escape') {
      window.__SAT_EDIT__?.handleKey?.(e, line);
      e.stopImmediatePropagation();
      return;
    }
    if (e.type === 'keyup') { e.stopImmediatePropagation(); return; }
  }
  // A frame's events never reach our document handlers. Stop review keys
  // before the deck can move, including default activation of focused controls.
  if (framed && v.kind === 'hide') {
    e.stopImmediatePropagation();
    if (e.key !== 'Tab') e.preventDefault();
    return;
  }
  if (v.kind === 'hide' && (guard.early || !onlyTheBrowser(e))) { guard.hide(e); return; }
  e.stopImmediatePropagation();
  if (v.kind !== 'claim') return;
  e.preventDefault();
  if (v.run && !e.repeat) v.run(e);
}

// ---- in and out of Review ----------------------------------------------------
const deepFocus = () => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a; };
const ofPage = (n) => !!n && n !== document.body && n !== document.documentElement && !n.closest?.(CHROME) && !n.getRootNode().host?.matches?.(CHROME);
/** Remember what had focus, for `leave`. `by` is 'key', 'pointer' for a press on the closed toolbar, or 'button' for Enter on it. */
export function arrive(by) { const a = deepFocus(); entry = { by, from: ofPage(a) ? a : null, body: !a || a === document.body }; }
/** Open or close the toolbar. A note with words in it keeps it open (review-tools.js). */
export function toggle() {
  const s = shell(); if (!s) return;
  if (!expanded(s)) { arrive('key'); s.click(); } else s.querySelector('.sat-controls > :last-child button')?.click();
  // The component renders in a microtask.
  setTimeout(changed, 0);
}
/**
 * The toolbar has just closed: put focus back where it was before Review.
 * False when there is nowhere to go back to, and the closed toolbar should have it.
 */
export function leave() {
  const { from, by, body, used } = entry || {}; entry = null;
  if (from?.isConnected && from.getClientRects().length) { from.focus({ preventScroll: true }); if (deepFocus() === from) return true; }
  // Opened with a key while playing or presenting, or the page was in use: the page itself had it, and Space must not press the toolbar.
  if (used || by === 'key' && body) { const a = document.activeElement; if (a && a !== document.body) a.blur(); return true; }
  return false;
}

// ---- Use the page ------------------------------------------------------------
let lastFocus = null, pressed = false, using = false;
const isFrame = (n) => /^I?FRAME$/.test(n?.tagName);
/** A frame's window, or null when it is another origin's: that one is left alone. */
const inside = (frame) => { try { return frame.contentDocument && frame.contentWindow; } catch { return null; } };
const onScreen = (n) => {
  if (!n?.isConnected || n.checkVisibility && !n.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false;
  const r = n.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && r.right > 0 && r.bottom > 0 && r.left < innerWidth && r.top < innerHeight;
};
/** The frame that is the page, as far as anyone looking can tell: in front at the centre, and most of the window. */
function fullFrame() {
  const n = document.elementsFromPoint(innerWidth / 2, innerHeight / 2).find((el) => !el.closest(CHROME));
  if (!isFrame(n)) return null;
  const r = n.getBoundingClientRect(), w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
  return w * h >= innerWidth * innerHeight * .75 ? n : null;
}
/** Keyboard events stay in the focused document. Use the same decision and
 * held-key ledger from the first press, even before Review has ever opened. */
function frameKey(e) { onKey(e, true); }
function listenFrame(doc) {
  const view = doc.defaultView;
  if (!view || view.__SAT_KEYS__?.on) return;
  // Setup installed this guard ahead of the project. Other embeds use capture.
  const early = view.__SAT_KEYS__;
  if (early) {
    early.on = frameKey;
    return () => { if (early.on === frameKey) early.on = null; };
  }
  const types = ['keydown', 'keyup', 'keypress'];
  for (const type of types) view.addEventListener(type, frameKey, true);
  return () => { for (const type of types) view.removeEventListener(type, frameKey, true); };
}
/** Focus a frame's page, and the frame inside it that had focus. Never a field: arrows and Space would type. */
function enterFrame(frame) {
  for (let next; isFrame(next = inside(frame).document.activeElement) && inside(next);) frame = next;
  const at = inside(frame).document.activeElement;
  if (isText(at)) at.blur();
  frame.focus({ preventScroll: true });
  inside(frame).focus();
}
/** After a press on "Use the page": keys go where they went before the toolbar was used. */
export function returnToPage() {
  const now = deepFocus();
  if (!usingPage() || owner() !== 'project' || ofPage(now) || isText(now)) return;
  const was = onScreen(lastFocus) ? lastFocus : null, frame = isFrame(was) ? inside(was) && was : !was && fullFrame();
  if (frame && inside(frame)) { enterFrame(frame); return; }
  if (was && !isFrame(was) && !isText(was)) was.focus({ preventScroll: true });
  if (deepFocus() === was) return;
  now?.blur?.();
  entry = { ...entry, used: true };
}

// ---- Space held --------------------------------------------------------------
let lease = null;    // the hold: its key, whether it is up, and the control focus came from
let pointing = false; // a press on the page is under way
let tapped = null;    // what a pointer last gave focus to
let handing = false;  // a hold is starting or ending: the page's event says so
const focusNow = () => { let a = deepFocus(); while (isFrame(a) && inside(a)) { a = inside(a).document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; } return a; };
function hand(on) { handing = true; try { window.__SAT_NATIVE__.hold(on); changed(); } finally { handing = false; } }
function startHold(e) {
  const from = deepFocus(), ringed = from !== tapped && !!from?.closest?.(SHELL);
  lease = { id: idOf(e), up: false, from: ringed ? from : null, at: null };
  hand(true);
  if (!holding()) { lease = null; return; }
  // From a button on the bar, the page's arrows would go nowhere.
  if (!ofPage(from)) { returnToPage(); lease.at = tapped = focusNow(); }
}
/** Back to the mode from before. */
function endHold() {
  const was = lease; if (!was) return;
  lease = null; hand(false);
  if (was.from?.isConnected && focusNow() === was.at) was.from.focus({ preventScroll: true });
}
/** Another window, or a frame we can't hear, has the keyboard: the release would be missed. */
function lostFocus() {
  if (!lease && !waitingKey && !single) return;
  const a = deepFocus();
  if (!document.hasFocus() || isFrame(a) && !inside(a)) {
    held.clear(); endHold(); waitingKey=null; pointing=false;
    if(!window.__SAT_NATIVE__?.flow.state.composing)finishSingle();
  }
}
/** A press begun on the page is finished there, even when Space is let go first. In the page and in each frame. */
function watchPress(view) {
  const down = (e) => { if (inChrome(e)) endHold(); pointing = true; };
  const up = () => {
    pointing = false;
    if(single) setTimeout(()=>{
      if(single && !held.has(single) && !pointing && !window.__SAT_NATIVE__?.flow.state.composing)finishSingle();
    },0);
    if (lease?.up) setTimeout(() => { if (lease?.up && !pointing) endHold(); }, 0); }; // after its click
  const focus = (e) => { tapped = pointing ? e.composedPath()[0] : null; };
  const blur = () => setTimeout(lostFocus, 0);
  const gone = () => { waitingKey=null;pointing = false; endHold();if(!window.__SAT_NATIVE__?.flow.state.composing)finishSingle(); };
  const on = [['pointerdown', down], ['pointerup', up], ['pointercancel', up], ['focusin', focus], ['blur', (e) => { if (e.target === view) blur(); }], ['pagehide', gone]];
  for (const [t, fn] of on) listenOn(view, t, fn, true);
  return () => { for (const [t, fn] of on) view.removeEventListener(t, fn, true); };
}

/** Tell the page, and the reviewer, when the keyboard changes hands. */
export function changed() {
  const now = owner(); if (now === was) return;
  was = now;
  try { window.__SHOW_AND_TELL__?.keyboard?.[now === 'review' ? 'pause' : 'resume']?.(); } catch (e) { console.error(e); }
  document.dispatchEvent(new CustomEvent('show-and-tell:keys', { detail: { owner: now, by: handing ? 'hold' : entry?.by } }));
}

// ---- settings ----------------------------------------------------------------
const read = () => { try { return JSON.parse(localStorage.getItem(STORE())); } catch { return null; } };
export const keySettings = () => ({ ...settings });
/** Was the page here first? Then some of its own shortcuts can't be silenced. */
export const late = () => !guard?.early;
export function setKeys(patch) {
  stored = { ...(stored || {}), ...patch };
  settings = cleanKeys(config, stored);
  try { localStorage.setItem(STORE(), JSON.stringify(stored)); } catch { /* this page only */ }
  document.dispatchEvent(new CustomEvent('show-and-tell:keys-change'));
}
/** The key an action has now, or ''. */
export const keyFor = (action) => MAPS[settings.map][action] || '';
export const launcherName = () => keyName(settings.launcher);
/** For aria-keyshortcuts on the closed toolbar. */
export const launchKeys = () => [launcherName(), settings.alias && 'Meta+Shift+F Control+Shift+F'].filter(Boolean).join(' ');
/** The next key pressed goes to `take(code)`, and nowhere else. Returns a way to stop waiting. */
export function nextKey(take) {
  const stop = () => { capture = null; };
  capture = (e) => { if (/^(Shift|Control|Alt|Meta|CapsLock)/.test(e.key)) return; stop(); take(e.key === 'Escape' ? '' : e.code); };
  return stop;
}
/** Someone who reviewed before the keys changed, and hasn't said which they want. Asked once. */
export function askWhichKeys() {
  if (!usedBefore || settings.map !== 'review' || stored?.map || stored?.asked) return false;
  setKeys({ asked: true });
  return true;
}

/** Start once, before the toolbar mounts. `from` is the page's or the project's own choice of keys. */
export function startKeyboard(from) {
  if (guard) return;
  installKeyGuard(window); // does nothing when the loader already has
  guard = window.__SAT_KEYS__;
  const page = window.__SHOW_AND_TELL__?.keys;
  config = cleanKeys(from, page); stored = read(); settings = cleanKeys(config, stored);
  // Somebody whose first review has these keys never had others. Said once for every
  // project here: moving the toolbar or giving a name leaves the same traces.
  try {
    const known = localStorage.getItem(KNOWN) !== null;
    usedBefore = !known && !stored && USED_BEFORE.some((k) => localStorage.getItem(k) !== null);
    if (!known && !usedBefore) localStorage.setItem(KNOWN, '1');
  } catch { /* no storage */ }
  guard.on = onKey;
  // Keys let go of while another window has them are never heard. Nor, on a Mac, is a letter let go of under Cmd.
  // Focus moving into a frame of the page is a blur too: a held Space is still held.
  addEventListener('blur', () => { const id = lease?.id; held.clear(); if (id) held.set(id, CLAIM); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) { held.clear(); pointing = false; endHold(); } });
  watchPress(window);
  addEventListener('pointerdown', (e) => { const s = shell(); if (s && !expanded(s) && e.composedPath().includes(s)) arrive('pointer'); }, true);
  window.__SAT_THEIR_KEY__ = isTheirs; // the component's own Escape (build.mjs)
  document.addEventListener('show-and-tell:voice-capture', () => setTimeout(changed, 0));
  document.addEventListener('show-and-tell:slot', () => {
    changed();
    if (lease && !holding()) lease = null; // the bar closed, or something of ours opened
    const now = usingPage();
    // From the keyboard, focus stays on the control that was used.
    if (now && !using && pressed) setTimeout(returnToPage, 0);
    using = now;
  });
  // A press, not Enter or Space on a button (those click with no detail). Over once this click is.
  addEventListener('click', (e) => { pressed = !!e.detail && inChrome(e); if (pressed) setTimeout(() => { pressed = false; }, 0); }, true);
  const noteFocus = () => { const a = deepFocus(); if (ofPage(a)) lastFocus = a; };
  addEventListener('focusin', () => { noteFocus(); if (usingPage()) setTimeout(changed, 0); }, true); // a note opened or closed
  addEventListener('blur', () => setTimeout(noteFocus, 0));
  watchFrames(listenFrame);
  watchFrames((doc) => doc.defaultView && watchPress(doc.defaultView));
  window.__SHOW_AND_TELL__ = { ...(window.__SHOW_AND_TELL__ || {}), keys: { get owner() { return owner(); }, get early() { return guard.early; }, owns: (e) => decide(e).kind !== 'pass' } };
}
