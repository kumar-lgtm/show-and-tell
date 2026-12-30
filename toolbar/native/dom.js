/** h('button', {class, onclick, ...attributes}, ...children): real elements, text always as text. */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'svg') el.innerHTML = v; // our own constants only
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
const draw = (d) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const ICON = {
  close: draw('<path d="M6 6l12 12M18 6L6 18"/>'),
  wider: draw('<path d="M12 19V6M6 12l6-6 6 6"/>'),
  narrower: draw('<path d="M12 5v13M6 12l6 6 6-6"/>'),
  hand: draw('<path d="M5 4l6 15 2.2-6.2L19 10.5z"/>'),
  layout: draw('<path d="M12 3v18M3 12h18M12 3l-2.5 2.5M12 3l2.5 2.5M12 21l-2.5-2.5M12 21l2.5-2.5M3 12l2.5-2.5M3 12l2.5 2.5M21 12l-2.5-2.5M21 12l-2.5 2.5"/>'),
  pause: draw('<path d="M9 6v12M15 6v12"/>'),
  eye: draw('<path d="M2.5 12Q12-.5 21.5 12Q12 24.5 2.5 12Zm6.75 0a2.75 2.75 0 1 0 5.5 0a2.75 2.75 0 1 0-5.5 0"/>'),
  copy: draw('<rect x="8" y="8" width="11" height="12" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>'),
  bin: draw('<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>'),
  sliders: draw('<path d="M3 7.5h10m4 0h4M3 16.5h4m4 0h10M13 5h4v5h-4Zm-6 9h4v5H7Z"/>'),
};
/** An id nobody else has. Not randomUUID: a page opened over plain http on another machine has none. */
export const newId = () => 'note-' + [...crypto.getRandomValues(new Uint8Array(12))].map((b) => b.toString(16).padStart(2, '0')).join('');
