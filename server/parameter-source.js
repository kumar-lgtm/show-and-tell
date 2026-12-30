// Only compare the bytes of responses the clean browser actually received.
// A matching value in a source scan can belong to a completely unrelated page.
import { createHash } from 'node:crypto';
import { loaderGate } from './loader-tag.js';

const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export function servedSource(url, type, bytes) {
  if (bytes.length > 2 * 1024 * 1024) return null;
  let file = decodeURIComponent(url.pathname.slice(1));
  if (type === 'document') {
    if (!file || file.endsWith('/')) file += 'index.html';
    // The built-in demo serves fieldnote.html at / and inserts its exact
    // loader just before </head>. Never strip arbitrary scripts or markup.
    if (url.pathname === '/' || url.pathname === '/fieldnote.html') {
      const html = bytes.toString('utf8');
      const port = /127\.0\.0\.1:(\d+)\/loader\.js\?name=demo"/.exec(html)?.[1];
      if (port) {
        const tag = '<script>' + loaderGate({port, name:'demo'}) + '</script>';
        const end = html.search(/<\/head\s*>/i);
        if (end >= tag.length && html.slice(end - tag.length, end) === tag) {
          bytes = html.slice(0, end - tag.length) + html.slice(end);
          file = 'fieldnote.html';
        }
      }
    }
  }
  if (type === 'document' ? !file.endsWith('.html') : !file.endsWith('.css')) return null;
  return { file, digest: digest(bytes) };
}

export function matchesSource(frames, rel, text) {
  const hash = digest(text);
  return frames.length === 2 && frames.every(({parameterSource: source}) =>
    source?.file === rel.replaceAll('\\', '/') && source.digest === hash);
}

// Runs in the clean page. A single first :root rule must own the selection.
// Decline ambiguous declarations, imports and sheets we cannot inspect.
export function parameterOwner(picks) {
  try {
    const declares = style => picks.some(p => style?.getPropertyValue(p.property));
    if (declares(document.documentElement.style) || document.adoptedStyleSheets.length) return null;
    let owner;
    for (const sheet of document.styleSheets) {
      if (sheet.disabled) continue;
      const rules = sheet.cssRules;
      const stack = [...rules];
      while (stack.length) {
        const rule = stack.pop();
        if (rule.type === CSSRule.IMPORT_RULE) return null;
        if (rule.cssRules?.length) stack.push(...rule.cssRules);
        if (!declares(rule.style)) continue;
        if (owner || rule !== rules[0] || rule.selectorText !== ':root' ||
            (sheet.media.length && !matchMedia(sheet.media.mediaText).matches) ||
            !picks.every(p => rule.style.getPropertyValue(p.property).trim() === p.from)) return null;
        if (!sheet.href && sheet.ownerNode?.parentNode !== document.head) return null;
        owner = sheet.href || location.href;
      }
    }
    return owner?.split('#')[0] || null;
  } catch { return null; }
}
