/** The page's notes as Markdown, for pasting into a chat. A reviewer's line breaks stay inside their own item. */
const line = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const code = (s) => { const t = line(s), fence = '`'.repeat(Math.max(0, ...(t.match(/`+/g) || []).map((m) => m.length)) + 1); return `${fence}${fence.length > 1 ? ' ' : ''}${t}${fence.length > 1 ? ' ' : ''}${fence}`; };
const round = (v) => Math.round(Number(v) * 10) / 10;
const sized = (r) => (r && [r.x, r.y, r.width, r.height].every((v) => Number.isFinite(Number(v))) ? `x ${round(r.x)}, y ${round(r.y)}, ${round(r.width)}×${round(r.height)}` : '');
const pairs = (o, names) => names.filter((k) => o?.[k] !== undefined && o[k] !== null && o[k] !== '').map((k) => `${k} ${line(o[k])}`).join('; ');

/** What a developer wants besides: where it was, what it looked like, on what. Never the recorded steps (reviewContext.replay). */
function developer(n) {
  const c = n.reviewContext || {}, l = n.layout, at = sized(n.boundingBox), out = [];
  const add = (name, value) => { if (value) out.push(`   - ${name}: ${value}`); };
  if (n.note) add('Reason', line(n.note));
  if (at) add('Position', `${at} px${n.isFixed ? ', fixed to the window' : ' on the page'}`);
  if (l?.after) add('Layout', [sized(l.before) && `from ${sized(l.before)}`, sized(l.after) && `to ${sized(l.after)}`, l.origin && `px in the ${line(l.origin)}`].filter(Boolean).join(' '));
  const style = pairs(c.style, ['display', 'fontSize', 'weight', 'lineHeight', 'color', 'background', 'padding', 'gap', 'radius']);
  add('Styles', style && code(style));
  const parent = pairs(c.parent, ['tag', 'display', 'gap', 'width']);
  add('Parent', parent && code(parent));
  add('State', [Array.isArray(c.state) && c.state.map(line).join(', '), c.surface && `in a ${line(c.surface)}`].filter(Boolean).join(', '));
  add('Context', [n.viewport?.name && `${line(n.viewport.name)} width`, c.touch && 'touch', c.dark !== undefined && (c.dark ? 'dark scheme' : 'light scheme'), c.reducedMotion && 'reduced motion', Array.isArray(c.scroll) && `scrolled to ${c.scroll.slice(0, 2).map(round).join(', ')}`].filter(Boolean).join(', '));
  add('Note', `${code(n.id)}${n.kind ? ` (${line(n.kind)})` : ''}`);
  return out;
}

/** @param {'concise'|'standard'|'developer'} [detail] how much each note says (output.js DETAILS) */
export function toMarkdown(notes, { url = '', nameOf = () => '', detail = 'standard' } = {}) {
  const brief = detail === 'concise';
  const out = [`# Feedback on ${line(url) || 'this page'}`, ''];
  notes.forEach((n, i) => {
    const by = nameOf(n), v = n.viewport;
    out.push(`${i + 1}. ${String(n.comment || '').trim().split(/\r?\n/).join('\n   ')}`);
    if (n.element) out.push(`   - On: ${code(n.element)}`);
    if (n.surface && !brief) {
      const t = n.surface;
      out.push('   - Target: ' + code([t.kind, t.label, t.id, t.color, t.source].filter(Boolean).join(' · ')));
      if (detail === 'developer') out.push('   - Local point: ' + code(t.local.map(v => +(v*100).toFixed(2)+'%').join(', ')));
    }
    if (n.three && !brief) {
      const t = n.three;
      out.push('   - Three.js: ' + code([t.scene, t.names?.join(' › '), t.kind, t.id, t.focus && 'Review '+t.focus, t.material, t.slot!=null?'Slot '+t.slot:null, t.texture, t.color, t.source].filter(Boolean).join(' · ')));
      if (detail === 'developer' && t.local) out.push('   - Local point: ' + code(t.local.join(', ')));
    }
    if (n.elementPath && !brief) out.push(`   - Selector: ${code(n.elementPath)}${n.nth ? ` (${n.nth.index} of ${n.nth.of}${n.nth.near ? `, in “${line(n.nth.near)}”` : ''})` : ''}`);
    if (n.selectedText) out.push(`   - Words: “${line(n.selectedText)}”`);
    if (v?.width && !brief) out.push(`   - Viewport: ${v.width}×${v.height}`);
    if (by && !brief) out.push(`   - From: ${line(by)}`);
    if (detail === 'developer') out.push(...developer(n));
  });
  return out.join('\n') + '\n';
}
/** Copy, also where the clipboard API is missing (a page over plain http on another machine). Resolves to whether it worked. */
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* below */ }
  const t = document.createElement('textarea'), had = document.activeElement;
  t.value = text; t.readOnly = true; t.setAttribute('data-feedback-toolbar', ''); t.style.cssText = 'position:fixed;top:0;left:-9999px';
  document.body.append(t); t.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { /* refused */ }
  t.remove(); had?.focus?.({ preventScroll: true });
  return ok;
}
