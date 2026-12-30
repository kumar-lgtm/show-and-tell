// Internal state classes shared by the native bar, composer and settings.
export const HOOK = {
  open: 'expanded', closed: 'collapsed', shown: 'visible', hidden: 'hidden',
  entered: 'enter', cancel: 'sat-cancel', light: 'sat-light',
};
export const ROOT = { 'data-sat-root': '' };
export const BAR = { 'data-sat-toolbar': '' };
export const POPUP = { 'data-annotation-popup': '' };
export const THEME = 'data-sat-theme';

/** Anything the toolbar draws, which is never the page under review. */
export const CHROME = '[data-sat-root],[data-feedback-toolbar],[data-annotation-popup],.sk-edit-ui,.sk-crit-dot';
// Not `instanceof Element`: an element in a frame belongs to that frame's own window.
export const isElement = (n) => n?.nodeType === 1;
export const inChrome = (e) => e.composedPath().some((n) => isElement(n) && n.matches(CHROME));
