import { controlGroup, referenceMap } from './reference.js';
import { returnPoint } from './return.js';
import { pageRect } from './selector.js';
import { recentReplay } from './replay.js';
import { noteHints, pickTarget } from '../server/target.js';
import { replayControls } from '../server/replay.js';
import { viewTools } from '../server/view.js';

let tools;
/** The view an element is in right now: hashes, scroll positions and the page's own step. No words, no URL. */
export function viewOf(target) {
  tools ||= viewTools(replayControls());
  // What the reviewer typed over the page is not in the source yet.
  let edits = [];
  try { edits = (window.__SAT_EDIT__?.pendingEdits?.() || []).filter(e => e.node && e.from).map(({ node, from }) => ({ node, from })); } catch { /* none */ }
  return tools.record(target, edits);
}

// Read the actual review tab when the target is chosen. A clean browser can't infer its
// open popover, scroll position or input device. Never record typed values,
// HTML, arbitrary attributes, storage, URLs, console output or keystrokes.
export function reviewContext(note, selected) {
  const media = query => matchMedia(query).matches;
  const context = {
    replay: recentReplay(),
    touch: media('(pointer: coarse)'), dark: media('(prefers-color-scheme: dark)'),
    reducedMotion: media('(prefers-reduced-motion: reduce)'),
    scroll: [Math.round(scrollX), Math.round(scrollY)],
  };
  try {
    const target = selected || pickTarget([note.elementPath, note.selector], noteHints(note));
    if (!target) return context;
    context.view = viewOf(target);
    context.group = controlGroup(target);
    context.map = referenceMap(target);
    context.returnPoint = returnPoint(target);
    const r = pageRect(target);
    const css = getComputedStyle(target);
    const container = target.closest('dialog[open],details[open],[role=dialog],[role=menu],[role=listbox]');
    context.box = [r.left, r.top, r.width, r.height].map(Math.round);
    context.state = ['expanded', 'pressed', 'checked', 'selected', 'disabled'].filter(k => target.getAttribute('aria-' + k) === 'true');
    if (container) context.surface = container.getAttribute('role') || container.localName;
    context.style = { display: css.display, fontSize: css.fontSize, weight: css.fontWeight, lineHeight: css.lineHeight,
      color: css.color, background: css.backgroundColor, padding: css.padding, gap: css.gap, radius: css.borderRadius };
    const parent = target.parentElement;
    if (parent) {
      const layout = getComputedStyle(parent);
      context.parent = { tag: parent.localName, display: layout.display, gap: layout.gap, width: parent.clientWidth };
    }
  } catch { /* A detached target must never prevent Add. */ }
  return context;
}
