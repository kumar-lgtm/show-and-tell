/**
 * Keep native comments within the viewport and leave enough space for
 * dictation and touch controls. The popup is rendered by native/composer.js.
 */
import { markChrome } from "./ui.js";

export const popupCSS = `
[data-annotation-popup] textarea[data-voice-dictated] { width: calc(100% - 50px) !important; }
[data-annotation-popup] [data-voice-dictate] { position: absolute; }
@media (pointer: coarse) {
  [data-annotation-popup] .sat-actions button { min-height: 44px; min-width: 44px; }
}
@media (pointer: coarse) and (max-width: 639px) {
  html [data-annotation-popup] { width: min(312px, calc(100vw - 40px)) !important; max-width: calc(100vw - 40px) !important; box-sizing: border-box; }
}
`;

const EDGE = 20, EDGE_Y = 12;
/**
 * Phones: the component places its popup as close as 4px to the screen edge.
 * Keep it inside the bar's 20px side margins with a CSS translate (separate
 * from the component's own transform and inline position, which React owns).
 *
 * Any width: the component places a box note's popup under the box, with no
 * check against the window. A box drawn low on an image taller than the window
 * put it past the bottom edge, where a fixed element can't be scrolled to: the
 * reviewer could neither write the note nor cancel it. It is brought back whole,
 * the same way (a translate), at every window size.
 */
export function clampPopup(el, width = innerWidth, height = innerHeight) {
  const [cx, cy] = [0, 1].map((i) => parseFloat(String(el.style.translate || "").split(" ")[i]) || 0);
  const r = el.getBoundingClientRect();
  if (!r.width) return cx;
  let dx = 0, dy = 0;
  if (width < 640) {
    const left = r.left - cx, right = r.right - cx;
    if (left < EDGE) dx = EDGE - left;
    else if (right > width - EDGE) dx = Math.max(EDGE - left, width - EDGE - right);
  }
  const top = r.top - cy, bottom = r.bottom - cy;
  if (bottom > height - EDGE_Y) dy = Math.max(EDGE_Y - top, height - EDGE_Y - bottom);
  else if (top < EDGE_Y) dy = EDGE_Y - top;
  if (Math.abs(dx - cx) > 0.5 || Math.abs(dy - cy) > 0.5) el.style.translate = dx || dy ? dx + "px " + dy + "px" : "";
  return dx;
}
/**
 * The component's popup is a bare div with a placeholder for a label: a screen
 * reader announced nothing when it opened and "edit text" for its field.
 */
export function namePopup(el) {
  if (el.getAttribute("role")) return;
  el.setAttribute("role", "dialog");
  const field = el.querySelector("textarea");
  const words = field?.getAttribute("placeholder") || "Your note";
  el.setAttribute("aria-label", "Comment");
  if (field && !field.getAttribute("aria-label")) field.setAttribute("aria-label", words.replace(/(\.\.\.|…)$/, ""));
}
let clampTimer = 0;
function watchPopups() {
  if (clampTimer || typeof setInterval !== "function") return;
  clampTimer = setInterval(() => { for (const el of document.querySelectorAll("[data-annotation-popup]")) { if (!el.matches("#sat-root .sat-note")) clampPopup(el); namePopup(el); } }, 120);
}

let installed = null;
export function installPopupStyle() {
  watchPopups();
  if (installed?.isConnected || typeof document === "undefined") return installed;
  installed = markChrome(document.createElement("style"));
  installed.dataset.satPopup = "";
  installed.textContent = popupCSS;
  document.head.append(installed);
  return installed;
}
