/**
 * Holding Space hands the page over until it is let go. keyboard.js decides
 * when a press is that and when it ends; this says whether the review is in a
 * state that can stand aside, and tells the reviewer what is going on.
 */
import { h } from './dom.js';
import { slotFront } from '../ui.js';

const SEEN = 'feedback-toolbar-hold-hint', TIMES = 3, HINT_MS = 4500;
const BUSY = new Set(['voice', 'more', 'mode-sheet']);
const NAMES = { comment: 'commenting', edit: 'editing text', tweak: 'Tweak' };
const edit = () => window.__SAT_EDIT__, tweak = () => window.__SAT_TWEAK__;

export function createHold({ root, flow, drawing }) {
  const line = h('div', { class: 'sat-hold', role: 'status' });
  root.append(line);
  let timer = 0;
  const show = (text, on) => { clearTimeout(timer); line.textContent = text; line.toggleAttribute('data-on', !!on); };

  /** Told on the first few openings, until it has been used. */
  function hint() {
    if (window.__SAT_GAME__ || !matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    let seen = TIMES; try { seen = Number(localStorage.getItem(SEEN)) || 0; if (seen < TIMES) localStorage.setItem(SEEN, String(seen + 1)); } catch { /* no storage: don't repeat it forever */ }
    if (seen >= TIMES) return;
    show('Hold Space to use the page');
    timer = setTimeout(() => show(''), HINT_MS);
  }

  flow.on((s, was) => {
    if (s.peek !== was.peek) {
      edit()?.lend?.(s.peek); tweak()?.lend?.(s.peek);
      if (s.peek) { try { localStorage.setItem(SEEN, String(TIMES)); } catch { /* this page only */ } }
      show(s.peek ? `Using the page. Release Space to go back to ${NAMES[edit()?.active ? 'edit' : tweak()?.active ? 'tweak' : 'comment']}` : '', s.peek);
    } else if (!s.open && was.open || s.composing && !was.composing || s.usePage && !was.usePage) show('');
    if (s.open && !was.open && !s.usePage) hint();
  });

  return {
    /** Nothing is open that Space, or a click on the page, could disturb. */
    can() {
      const s = flow.state;
      return s.open && !s.usePage && !s.composing && !s.settings && !s.arranging && !drawing() && !BUSY.has(slotFront())
        && !window.__SAT_GAME__ && !window.__SAT_VOICE_RECORDING__ && !edit()?.cancelPlacement && !tweak()?.selected
        && !document.documentElement.classList.contains('sk-simulating');
    },
    set: (on) => flow.set({ peek: !!on }),
  };
}
