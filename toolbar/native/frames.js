// An inaccessible frame doesn't bubble events. In Comment only, let the
// parent receive the press. Briefly disable our rule during hit testing so
// the browser resolves clipping, overlaps and transforms in stacking order.
// No messaging, reading frame contents or changing its location.
const styles = new WeakMap();
const attr = 'data-sat-external-frame';
export function externalAt(el, x, y) {
  const doc = el?.ownerDocument, tracked = styles.get(doc);
  const css = tracked?.style;
  if (!css || css.disabled) return;
  let over = false;
  for (const frame of tracked.tagged) {
    const r = frame.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) { over = true; break; }
  }
  if (!over) return;
  try {
    css.disabled = true;
    const top = doc.elementFromPoint(x,y);
    return top?.hasAttribute(attr) ? top : null;
  } finally { css.disabled = false; }
}
export function externalFrames(doc) {
  let style;
  const tagged = new Set();
  function inspect(frame) {
    if (!frame?.matches?.('iframe')) return;
    if (!frame.contentDocument && !frame.hasAttribute('data-review-interactive')) {
      if (!style) {
        style = doc.createElement('style');
        style.textContent = 'iframe[' + attr + '] { pointer-events:none !important }';
        doc.head.append(style);
        styles.set(doc, { style, tagged });
      }
      frame.setAttribute(attr,'');
      tagged.add(frame);
    } else if (tagged.delete(frame)) frame.removeAttribute(attr);
  }
  const loaded = e => inspect(e.target);
  doc.addEventListener('load',loaded,true);
  doc.querySelectorAll('iframe').forEach(inspect);
  return () => {
    doc.removeEventListener('load',loaded,true);
    for (const el of tagged) el.removeAttribute(attr);
    style?.remove(); styles.delete(doc);
  };
}
