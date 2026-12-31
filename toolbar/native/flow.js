/**
 * The one place that says what the review toolbar is doing.
 *
 * The bar, the picker, the comment box and the markers never call each other.
 * Each changes this state and draws from it, so there is one answer to "may a
 * click on the page start a note right now?" (`canPick`) and "are markers on
 * screen?" (`markersOn`).
 *
 *   open       the bar is open
 *   usePage    the reviewer has handed clicks back to the page, bar still open
 *   peek       the same, only while Space is held (keyboard.js)
 *   composing  a comment box is on screen
 *   markers    the reviewer wants markers drawn
 *   settings   the Settings panel is open
 *   arranging  Layout moves has the page (arrange.js)
 *   paused     the page's animations are held
 */
export const START = Object.freeze({ open: false, usePage: false, peek: false, composing: false, markers: true, settings: false, arranging: false, paused: false, theme: 'dark' });

/** `other` is true while another of our tools (Edit text, Tweak, Talk) owns the page. */
export const canPick = (s, other = false) => s.open && !s.usePage && !s.peek && !s.arranging && !other;
export const markersOn = (s) => s.open && s.markers;

/** What follows from a change: closing the bar puts away what only made sense inside it. */
export function next(state, patch) {
  const s = { ...state, ...patch };
  if (!s.open) { s.settings = false; s.usePage = false; }
  if (!s.open || s.usePage) s.arranging = false;
  if (!s.open || s.usePage || s.composing || s.arranging || s.settings) s.peek = false;
  return s;
}

export function createFlow(initial = {}) {
  let state = next(START, initial);
  const listeners = new Set();
  return {
    get state() { return state; },
    set(patch) {
      const was = state, now = next(was, patch);
      if (Object.keys(now).every((k) => now[k] === was[k])) return false;
      state = now;
      // One listener that fails must not leave the others showing the old state.
      for (const fn of [...listeners]) { try { fn(now, was); } catch (e) { console.error(e); } }
      return true;
    },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  };
}
