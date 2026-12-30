// Shared between the review tab and isolated Chromium. This function is sent
// to the page as source. It never accepts a selector, event, script or URL.
export function replayControls() {
  const allowed = 'summary,button,[role=tab],[role=button],[role=switch],[role=radio]';
  const skip = 'form,a,input,textarea,select,[contenteditable],[data-private],[data-show-and-tell-private],[data-feedback-toolbar],[data-sat-toolbar],[data-sat-root],#sat-root,[data-annotation-popup],[inert]';
  const dialogs = () => document.querySelectorAll('dialog[open],[role=dialog]:not([hidden],[aria-hidden=true]),[role=menu]:not([hidden],[aria-hidden=true]),:popover-open');
  const openCount = () => [...dialogs()].filter(el => el.checkVisibility?.({visibilityProperty:true})).length;
  // An opaque lookup hint, not an authority to click. Recheck semantics and
  // uniqueness on both pages. Never serialize labels, IDs, form data or HTML.
  function key(text) {
    let hash = 2166136261;
    for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
    return (hash >>> 0).toString(16).padStart(8, '0');
  }
  function inspect(node) {
    const el = node?.closest?.(allowed);
    if (!el || node.closest(skip) || el.querySelector('input,textarea,select,[contenteditable],[data-private],[data-show-and-tell-private]') || el.closest(skip) || el.form || el.matches('[disabled],[aria-disabled=true],[formaction],[download],[href]') ||
        !el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true })) return;
    const role = el.getAttribute('role');
    const label = (el.getAttribute('aria-label') || el.innerText || '').trim().toLowerCase().replace(/\s+/g, ' ');
    const metadata = [label, el.innerText, el.id, el.title, el.getAttribute('name'), el.getAttribute('aria-controls')].join(' ');
    if (/delete|remove|erase|clear|submit|save|send|buy|checkout|purchase|pay|order|confirm|accept|approve|publish|deploy|upload|download|invite|share|subscribe|logout|sign[ -]?(out|in|up)|log[ -]?(out|in)|reset|destroy|discard|cancel|disconnect|revoke|transfer|create|update|disable|enable|archive|install|uninstall|apply|commit/i.test(metadata)) return;
    let kind, state;
    const aria = k => () => el.getAttribute('aria-' + k) === 'true';
    if (el.matches('details > summary')) {
      kind = 'details'; state = () => !!el.parentElement?.open;
    } else if (role === 'tab' && el.hasAttribute('aria-selected')) {
      kind = 'tab'; state = aria('selected');
    } else if (role === 'radio' && el.hasAttribute('aria-checked')) {
      kind = 'choice'; state = aria('checked');
    } else if (role === 'switch' && el.hasAttribute('aria-checked')) {
      kind = 'switch'; state = aria('checked');
    } else if (el.hasAttribute('aria-expanded')) {
      kind = 'expand'; state = aria('expanded');
    } else if (el.hasAttribute('aria-pressed')) {
      kind = 'toggle'; state = aria('pressed');
    } else if (el.hasAttribute('popovertarget') || el.hasAttribute('aria-haspopup') ||
               /^(open|show|view|preview|menu|details|more|options)\b/i.test(label)) {
      const count = openCount();
      kind = 'open'; state = () => openCount() > count;
    } else return;
    const token = key([kind, el.id, el.getAttribute('aria-controls'), el.getAttribute('popovertarget'), label].join('|'));
    return { el, kind, key: token, state };
  }
  function matches(step) {
    return [...document.querySelectorAll(allowed)].map(inspect).filter(c => c && c.kind === step.kind && c.key === step.key);
  }
  return { inspect, matches };
}

export const MAX_STEPS = 6;
const labels = {
  tab: ['Switch tab', 'Switch tab'], choice: ['Select option', 'Select option'],
  expand: ['Collapse panel', 'Expand panel'], details: ['Close details', 'Open details'],
  toggle: ['Toggle off', 'Toggle on'], switch: ['Switch off', 'Switch on'], open: ['Open overlay', 'Open overlay'],
};
export const stepLabel = s => labels[s.kind]?.[Number(s.on)] || 'Interaction';

// Untrusted note payloads have exactly the same limits as the recorder.
// Do not execute a valid-looking prefix of a stale or malformed sequence.
export function cleanReplay(raw) {
  if (raw == null) return;
  const incomplete = { steps: [], incomplete: true };
  if (raw.incomplete || !Array.isArray(raw.steps) || raw.steps.length > MAX_STEPS) return incomplete;
  const steps = [];
  for (const s of raw.steps) {
    if (!s || typeof s.kind !== 'string' || !Object.hasOwn(labels, s.kind) || typeof s.key !== 'string' || !/^[a-f0-9]{8}$/.test(s.key) ||
        typeof s.on !== 'boolean' || (!s.on && ['open', 'choice', 'tab'].includes(s.kind))) return incomplete;
    steps.push({ kind: s.kind, key: s.key, on: s.on });
  }
  if (steps.length) return { steps };
}
