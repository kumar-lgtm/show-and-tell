/**
 * What a note may say about the page around it. A region marked private, and
 * words somebody typed into an editor on the page, never leave it in a note.
 * (Edit text makes page copy editable too: that is still the page's own copy.)
 */
export const PRIVATE = '[data-private],[data-show-and-tell-private],[contenteditable]:not([contenteditable=false],[data-sk-edit])';
export const isPrivate = (n) => !!n?.closest?.(PRIVATE);
/** An element's words without the private ones inside it; '' when it is private itself. */
export function publicText(node, read = (n) => n.textContent) {
  if (!node || isPrivate(node)) return '';
  if (!node.querySelector?.(PRIVATE)) return read(node) || '';
  let out = '';
  const visit = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3) out += c.data; else if (c.nodeType === 1 && !c.matches(PRIVATE) && !/^(script|style|noscript|template)$/i.test(c.tagName)) { out += ' '; visit(c); out += ' '; } } };
  visit(node);
  return out;
}
