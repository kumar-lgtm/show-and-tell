/**
 * Keyboard access for the native shell, settings and notes. Layout moves
 * handles its own focus and Escape in arrange.js. When the toolbar closes,
 * keyboard.js returns focus to the element that had it before the review.
 */
import { focusLost, holdFocus, modeButton } from "./ui.js";
import { arrive, changed, launchKeys, leave, returnToPage } from "./keyboard.js";
import { closeNote } from "./note-draft.js";

const SHELL = '[data-sat-toolbar] .sat-shell';
const SETTINGS_OPEN = '[data-sat-toolbar] .sat-settings.enter';
const OPEN_LABEL = "Open review toolbar";

const collapsed = (shell) => !!shell && /collapsed/.test(shell.className);
const visible = (n) => !!n && !n.hidden && n.getClientRects().length > 0;

/** Name the collapsed shell; take the name off once it opens. Idempotent. */
export function syncToggle(shell = document.querySelector(SHELL)) {
  if (!shell) return;
  if (collapsed(shell)) {
    if (shell.getAttribute("aria-label") !== OPEN_LABEL) shell.setAttribute("aria-label", OPEN_LABEL);
    const keys = launchKeys();
    if (!keys) shell.removeAttribute("aria-keyshortcuts");
    else if (shell.getAttribute("aria-keyshortcuts") !== keys) shell.setAttribute("aria-keyshortcuts", keys);
  } else {
    if (shell.hasAttribute("aria-label")) shell.removeAttribute("aria-label");
    if (shell.hasAttribute("aria-keyshortcuts")) shell.removeAttribute("aria-keyshortcuts");
  }
}

/** Where focus goes once the bar opens from the keyboard: the current mode. */
function firstControl() {
  const bar = document.querySelector("[data-sat-toolbar]");
  if (!bar) return null;
  return modeButton() || [...bar.querySelectorAll(".sk-review-controls button:not([data-review=grip])")].find(visible) || null;
}

/** Settings takes focus from More once its first page is visible. */
export function focusInto(kind) {
  if (kind !== "settings") return;
  const sel = SETTINGS_OPEN;
  const label = "Settings";
  let tries = 0;
  const go = () => {
    const n = document.querySelector(sel);
    if (!n || !visible(n)) { if (++tries < 40) requestAnimationFrame(go); return; }
    if (!n.hasAttribute("tabindex")) n.tabIndex = -1;
    if (!n.getAttribute("role")) n.setAttribute("role", "dialog");
    if (!n.getAttribute("aria-label")) n.setAttribute("aria-label", label);
    if (!n.contains(document.activeElement)) n.focus({ preventScroll: true });
  };
  requestAnimationFrame(go);
}

function closeSettings() {
  const panel = document.querySelector(SETTINGS_OPEN);
  const gear = document.querySelector('[data-sat-toolbar] .sat-controls button[aria-label="Settings"]');
  if (!panel || !gear) return false;
  const hadFocus = panel.contains(document.activeElement);
  gear.click();
  // Settings goes inert as it closes (review-tools.js syncInert), so focus
  // inside it would fall to <body>. More is where it was opened from.
  if (hadFocus || document.activeElement === document.body) {
    requestAnimationFrame(() => {
      const more = document.querySelector("[data-sat-toolbar] [data-review=more]");
      (visible(more) ? more : visible(gear) ? gear : null)?.focus({ preventScroll: true });
    });
  }
  return true;
}

function onKeyDown(e) {
  if (e.defaultPrevented || e.isComposing) return;
  if (e.key === "Escape" && !e.metaKey && !e.ctrlKey && !e.altKey) {
    // The note is on top, wherever focus is short of a panel of its own.
    if ((inPopup(e) || focusLost() || document.activeElement.closest?.("[data-sat-toolbar]")) && closeNote()) {
      e.preventDefault(); e.stopImmediatePropagation(); returnFromPopup();
      return;
    }
    if (document.querySelector(SETTINGS_OPEN) && closeSettings()) {
      e.preventDefault(); e.stopImmediatePropagation();
      return;
    }
    return;
  }
  if ((e.key === "Enter" || e.key === " ") && !e.metaKey && !e.ctrlKey && !e.altKey && !e.repeat) {
    const shell = e.composedPath()[0];
    if (!(shell instanceof Element) || !shell.matches(SHELL) || !collapsed(shell)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    arrive("button");
    shell.click();
    requestAnimationFrame(() => requestAnimationFrame(() => {
      if (!collapsed(shell)) firstControl()?.focus({ preventScroll: true });
    }));
  }
}

let installed = false;
/** Install once. The shell can remount (hide until restart), so the observer rebinds. */
export function installToolbarKeys() {
  if (installed || typeof window === "undefined") return;
  installed = true;
  // Window, capture: ahead of the component's document listener and our own.
  window.addEventListener("keydown", onKeyDown, true);
  let watched = null, obs = null, portal = null;
  // React mounts the toolbar in a portal after render() returns. Name it
  // before the first paint, including when the shell alone is replaced.
  const mounts = new MutationObserver(() => {
    if (!watched?.isConnected) bind();
  });
  mounts.observe(document.body, { childList: true });
  const bind = () => {
    const shell = document.querySelector(SHELL);
    const root = shell?.closest("[data-sat-root]") ?? document.querySelector("[data-sat-root]");
    if (root !== portal) {
      portal = root;
      mounts.disconnect();
      mounts.observe(document.body, { childList: true });
      if (portal) mounts.observe(portal, { childList: true, subtree: true });
    }
    if (shell !== watched) {
      obs?.disconnect(); watched = shell;
      if (shell) {
        let was = collapsed(shell);
        obs = new MutationObserver(() => {
          syncToggle(shell);
          // Collapsing removes the focused control from the bar: focus goes
          // back to where it was before Review, or stays on the toggle rather
          // than dropping a keyboard user to the page.
          const now = collapsed(shell);
          if (now && !was && (document.activeElement === document.body || shell.contains(document.activeElement)) && !leave()) shell.focus({ preventScroll: true });
          was = now;
          changed();
        });
        obs.observe(shell, { attributes: true, attributeFilter: ["class"] });
      }
    }
    syncToggle(shell);
  };
  bind();
  document.addEventListener("show-and-tell:slot", bind);
  document.addEventListener("show-and-tell:keys-change", () => syncToggle());
  // A note just added closes the comment popup and focus falls to the page:
  // return it to the current mode, where the reviewer started. Not at once:
  // the popup animates out (about 150ms) with its field still focused, and
  // only its removal drops focus. So hold until the popup has gone. Only for
  // a note added here: one arriving on the stream changes nobody's focus.
  document.addEventListener("show-and-tell:note-added", () => {
    if (!document.querySelector("[data-annotation-popup]")) return;
    returnFromPopup();
  });
  // The popup's other two exits, Esc (above) and Cancel, dropped focus the same
  // way (UX review 6, N4): back to the current mode, as Add does. Only the
  // reviewer's own Cancel: a bar button that clears an empty popup first
  // (review-tools.js popupYields) clicks it from script and takes focus itself.
  window.addEventListener("click", (e) => {
    if (e.isTrusted && e.composedPath().some((n) => n instanceof Element && n.matches('[data-annotation-popup] .sat-cancel'))) returnFromPopup();
  }, true);
}

const inPopup = (e) => e.composedPath().some((n) => n instanceof Element && n.matches("[data-annotation-popup]"));
/** Once the comment popup has animated out, focus the current mode. */
function returnFromPopup() {
  if (window.__SAT_NATIVE__?.usingPage) { setTimeout(returnToPage, 0); return; }
  // The focus repair spans several paints. A Space hold can start in
  // that interval and must keep keyboard focus on the page.
  holdFocus(() => firstControl(), { ms: 1500, when: () => !window.__SAT_NATIVE__?.usingPage && !document.querySelector("[data-annotation-popup]") });
}
