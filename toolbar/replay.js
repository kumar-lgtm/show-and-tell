import { replayControls, MAX_STEPS } from '../server/replay.js';

// Live, same-document review only. No global store, typed input, mouse paths
// or request history. Keep only actual transitions, not attempted clicks.
let read = () => undefined;
export const recentReplay = () => read();

export function installReplay() {
  const controls = replayControls();
  let steps = [], pending, route, last = 0, incomplete = false;
  function clear() {
    steps = []; pending = undefined; last = 0; incomplete = false;
  }
  // A backdrop click or Escape closes a surface without a second trigger
  // click. Drop that suffix before it can be attached to the next note.
  function prune() {
    while (steps.length) {
      const { control, on } = steps.at(-1);
      if (!on || (control.kind !== 'open' && !(control.el.isConnected && ['expand','details'].includes(control.kind)))) break;
      if (control.state()) break;
      steps.pop();
    }
  }
  function settle() {
    if (location.href !== route || performance.now() - last > 120000) return clear();
    if (!pending) return;
    const { control, was } = pending;
    pending = undefined;
    // A page that redraws the control answers from the new one.
    const again = control.el.isConnected || control.kind === 'open' ? [control] : controls.matches(control);
    const on = again.length === 1 ? again[0].state() : was;
    if (on === was) return;
    if (!on && ['tab', 'choice', 'open'].includes(control.kind)) return;
    const prev = steps.at(-1);
    if (prev?.control.key === control.key && prev.on !== on) steps.pop();
    else if (steps.length < MAX_STEPS) steps.push({ control, on });
    else incomplete = true;
  }
  window.addEventListener('click', event => {
    if (!event.isTrusted || event.button || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    settle(); prune();
    const control = controls.inspect(event.target);
    if (!control) return;
    route = location.href;
    last = performance.now();
    pending = { control, was: control.state() };
    const click = pending;
    setTimeout(() => { if (pending === click) settle(); }, 800);
  }, true);
  window.addEventListener('pagehide', clear);
  document.addEventListener('show-and-tell:route', clear);
  read = () => {
    settle(); prune();
    if (incomplete) return { steps: [], incomplete: true };
    if (steps.length) return { steps: steps.map(({control, on}) => ({ kind: control.kind, key: control.key, on })) };
  };
}
