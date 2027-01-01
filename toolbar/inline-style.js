/** `a:b; c:d` as [name, value, priority], with quotes and brackets left whole. */
function declarations(text) {
  const found = String(text || '').match(/(?:[^;"'(]|"(?:\\.|[^"])*"|'(?:\\.|[^'])*'|\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\))+/g) || [];
  return found.map((d) => /^\s*([\w-]+)\s*:\s*([\s\S]*?)\s*(!\s*important)?\s*$/i.exec(d)).filter(Boolean).map(([, name, value, important]) => [name, value, important ? 'important' : '']);
}
/**
 * Take `names` off an element and put back what its own style attribute said
 * about them. A shorthand with var() in it gives its longhands no value to read,
 * so the declaration itself goes back, not the values.
 */
export function putBack(el, attr, names) {
  const wants = new Set(), probe = document.createElement('div');
  for (const n of names) { wants.add(n); probe.style.setProperty(n, 'inherit'); }
  for (const n of [...probe.style]) wants.add(n);
  for (const n of wants) el.style.removeProperty(n);
  for (const [name, value, priority] of declarations(attr)) {
    probe.removeAttribute('style'); probe.style.setProperty(name, value);
    if ([...probe.style].some((n) => wants.has(n))) el.style.setProperty(name, value, priority);
  }
}
