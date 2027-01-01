// Independent evidence for one live attempt. A clean context per viewport,
// one browser per phase. No browser stays open while the agent edits.
import { parameters, readChanges } from './variation.js';
import { parameterOwner, servedSource } from './parameter-source.js';
import { unlinkSync } from 'node:fs';
import { captureShot, loadPlaywright, noteSelectors, shotFile, storeShot } from './shots.js';
import { restoreSteps, replayIssue } from './replay-browser.js';
import { openView } from './view-browser.js';
import { viewIssue } from './view.js';
import { cleanReplay, stepLabel } from './replay.js';
import { noteHints } from './target.js';
import { expectsGone, inScope } from './intent.js';

const privateFields = 'input,textarea,select,[contenteditable],[data-private],[data-show-and-tell-private],iframe';
const unavailable = 'Browser check unavailable. Install Playwright and Chromium in the project.';
export function localPage(page, origin) {
  try {
    const url = new URL(page), base = new URL(origin);
    if (url.username || url.password || url.protocol !== base.protocol || url.port !== base.port) return;
    if (['localhost', '127.0.0.1'].includes(url.hostname) && ['localhost', '127.0.0.1'].includes(base.hostname))
      url.hostname = base.hostname;
    if (url.origin === base.origin && !url.pathname.includes('/__ag')) return url.href;
  } catch {}
}

// Keep auto-loads on the configured dev origin. Fetch without following
// redirects because Playwright routes only the first request in a chain.
async function isolate(page, origin, errors, guard) {
  const context = page.context();
  await context.routeWebSocket?.('**/*', socket => socket.close());
  await context.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    try {
      if (guard.replaying && (request.isNavigationRequest() || !['GET', 'HEAD'].includes(request.method()) ||
          ['fetch', 'xhr', 'eventsource', 'ping'].includes(request.resourceType()))) {
        guard.blocked = true;
        return await route.abort();
      }
      // The review script must stay out of a clean capture. Aborting the
      // installed loopback loader also inserts its "offline" button, changing
      // page text, hit testing and the screenshot. Answer locally with no JS.
      if (url.origin !== origin && request.method() === 'GET' && request.resourceType() === 'script' &&
          /^http:\/\/127\.0\.0\.1:\d+\/loader\.js(?:\?name=[a-z0-9-]+)?$/.test(url.href)) {
        return await route.fulfill({ status: 200, contentType: 'application/javascript', body: '' });
      }
      if (url.origin !== origin || url.username || url.password || !['GET', 'HEAD'].includes(request.method()) ||
          url.pathname.includes('/__ag') || url.pathname.includes('/__kv') ||
          (request.isNavigationRequest() && request.frame() !== page.mainFrame())) return await route.abort();
      const response = await route.fetch({ maxRedirects: 0, timeout: 7000 });
      if (response.status() >= 300 && response.status() < 400) return await route.abort();
      const type = request.resourceType();
      if (guard.sources && (type === 'stylesheet' || type === 'document') && response.ok()) {
        const key = url.href.split('#')[0];
        try {
          const source = servedSource(url, type, await response.body());
          guard.sources.set(key, guard.sources.has(key) ? null : source);
        } catch { guard.sources.set(key, null); }
      }
      await route.fulfill({ response });
    } catch { await route.abort().catch(() => {}); }
  });
  // Compare signatures in memory. Never persist log text or send it to Codex.
  const add = text => { if (errors.length < 100) errors.push(text.slice(0, 256)); };
  page.on('pageerror', e => add('runtime ' + e.message));
  page.on('console', msg => {
    if (msg.type() === 'error' && !msg.text().startsWith('Failed to load resource: net::ERR_FAILED')) add('console ' + msg.text());
  });
}

function measure({ styleSelector, expected, hidden, found, surface, state, was, leaves }) {
  const marked = window[Symbol.for('show-and-tell.shot')]?.node;
  const el = found && marked?.isConnected && marked.ownerDocument === document ? marked : null;
  const norm = text => String(text).replace(/\s+/g, ' ').trim();
  const shown = n => !n.closest(hidden) && n.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  // What an element is to a reader: its tag and words, or what it points at.
  const identity = n => n.localName + '|' + (norm(n.textContent || '').slice(0, 200) || n.getAttribute('aria-label') || n.getAttribute('alt') ||
    n.getAttribute('src') || n.getAttribute('class') || '');
  // Any CSS colour, including oklch() and color(): painted once and read back.
  let ink;
  const rgba = value => {
    const m = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/.exec(value);
    if (m) return [+m[1], +m[2], +m[3], m[4] === undefined ? 1 : +m[4]];
    ink ||= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    ink.clearRect(0, 0, 1, 1); ink.fillStyle = '#000'; ink.fillStyle = value; ink.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ink.getImageData(0, 0, 1, 1).data;
    return [r, g, b, a / 255];
  };
  const sized = n => { const b = n.getBoundingClientRect(); return b.width > 0 && b.height > 0; };
  const painted = s => s.backgroundImage !== 'none' || rgba(s.backgroundColor)[3] > 0 || s.boxShadow !== 'none' || parseFloat(s.borderTopWidth) > 0 || parseFloat(s.borderBottomWidth) > 0;
  const moving = document.getAnimations().filter(a => a.playState === 'running').map(a => a.effect?.target).filter(Boolean);
  // A clock's reading is not its wording.
  const steady = text => text.replace(/\d{1,2}:\d{2}(:\d{2})?( ?[ap]m)?/gi, '0:00');
  // Everything with words, a control or a picture outside the target, by its own
  // look. Then the boxes that hold them, by where they are in the page.
  const beside = n => !!el && n.parentElement === el.parentElement && n.localName === el.localName;
  const others = [], holders = [], seen = new Map();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  for (let n = walker.nextNode(), i = 0; n && i < 6000 && others.length < 1500; n = walker.nextNode(), i++) {
    // An animated element has no look of its own to compare, but still has its words.
    // Once the target has gone, whatever its path matches now is a neighbour.
    if (el && !leaves && el.contains(n) || n.closest('script,style,noscript,template,svg,[data-feedback-toolbar],[data-sat-root]')) continue;
    const still = !moving.some(m => m.contains(n));
    if (!(still ? shown(n) : sized(n))) continue;
    const s = getComputedStyle(n), paint = still && [s.color, s.backgroundColor, s.backgroundImage, s.borderColor, s.opacity].join();
    if (!n.matches('button,a[href],img,video') && ![...n.childNodes].some(c => c.nodeType === 3 && c.data.trim())) {
      if (still && painted(s) && holders.length < 1500) holders.push({ tag: n.localName, sibling: beside(n), paint: [s.backgroundColor, s.backgroundImage, s.opacity].join(), shape: [s.boxShadow, s.borderWidth, s.borderColor].join() });
      continue;
    }
    const id = steady(identity(n)), nth = seen.get(id) || 0;
    seen.set(id, nth + 1);
    others.push({ key: id + '|' + nth, tag: n.localName, sibling: beside(n),
      paint, shape: [s.fontSize, s.fontWeight, s.fontStyle, s.fontFamily, s.padding, s.borderRadius, s.borderWidth, s.textAlign].join() });
  }
  // Look-alikes are told apart by what is around them: the words of the largest
  // box that holds only that one. `depth` is fixed by the target before the edit.
  // An element that is merely invisible still takes up its room, so size counts.
  const self = was?.self || (el && identity(el));
  const alike = self ? [...document.body.getElementsByTagName(self.split('|')[0])].filter(n => identity(n) === self && sized(n) && !n.closest('[data-feedback-toolbar],[data-sat-root]')) : [];
  const up = (n, by) => { for (; by && n.parentElement && n.parentElement !== document.documentElement; by--) n = n.parentElement; return n; };
  let depth = was?.depth ?? 0;
  if (!was && el && alike.length > 1) {
    for (let p = el.parentElement; p && p !== document.body && alike.filter(n => p.contains(n)).length === 1; p = p.parentElement) depth++;
  }
  const around = n => {
    const box = up(n, depth), text = norm(box.textContent);
    if (box !== n && text !== norm(n.textContent)) return text.slice(0, 2000);
    let before = box.previousElementSibling; // the label in front of it, past any look-alikes
    while (before && identity(before) === self) before = before.previousElementSibling;
    return 'after ' + norm(before?.textContent || '').slice(0, 2000);
  };
  const twins = self ? alike.map(around) : null;
  const place = JSON.parse(el?.getAttribute('data-show-and-tell-shot') || 'null');
  const peers = place ? [...el.getRootNode().querySelectorAll(place.selector.split(' >>> ').pop())].filter(n => n !== el && sized(n)).map(n => steady(identity(n))) : [];
  const root = document.documentElement;
  const overflow = Math.max(0, root.scrollWidth - root.clientWidth);
  const page = { others, boxes: holders, twins, spot: el && around(el), depth, self, peers, place, scroll: scrollY };
  if (!el || el.closest(hidden) || !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return { ...page, overflow, found: false };
  const r = el.getBoundingClientRect();
  if (!r.width || !r.height || r.right <= 0 || r.bottom <= 0 || r.top >= innerHeight || r.left >= innerWidth) return { ...page, overflow, found: false };
  const container = el.closest('dialog[open],details[open],[role=dialog],[role=menu],[role=listbox]');
  const actualSurface = container?.getAttribute('role') || container?.localName;
  let center = document.elementFromPoint((Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2,
    (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2);
  while (center?.shadowRoot) {
    const hit = center.shadowRoot.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    if (!hit || hit === center) break;
    center = hit;
  }
  const covered = center && !el.contains(center) && !center.contains(el);
  const wrongState = Boolean(covered || (Array.isArray(state) && surface !== actualSurface) ||
    (Array.isArray(state) && state.some(key => el.getAttribute('aria-' + key) !== 'true')));
  const style = getComputedStyle(el);
  const n = value => Number.isFinite(value) ? Math.round(value * 100) / 100 : null;
  const number = value => /^-?[\d.]+px$/.test(value) ? n(parseFloat(value)) : null;
  const hex = value => {
    const [r, g, b, a] = rgba(value), bytes = [r, g, b];
    if (a < 1) bytes.push(Math.round(a * 255));
    return '#' + bytes.map(v => v.toString(16).padStart(2,'0')).join('');
  };
  const css = {};
  for (const prop of ['padding','gap','border-radius','font-weight','font-size','color','background-color']) {
    const value = style.getPropertyValue(prop);
    css[prop] = prop.includes('color') ? hex(value) : value;
  }
  const hash = text => {
    let value = 2166136261;
    for (let i = 0; i < text.length; i++) value = Math.imul(value ^ text.charCodeAt(i),16777619);
    return (value >>> 0).toString(16);
  };
  const selector = 'button,a[href],summary,[role=button],[role=tab],[role=menuitem]';
  const controls = (el.matches(selector) ? [el] : [...el.querySelectorAll(selector)]).filter(c =>
    !c.closest(hidden) && c.checkVisibility({ opacityProperty: true, visibilityProperty: true }) &&
    !c.matches('[disabled],[aria-disabled=true],[inert]') && c.getBoundingClientRect().width > 0);
  const boxes = controls.map(c => c.getBoundingClientRect());
  // Measure the actual hit area after clipping by containers. A 44px button
  // inside a 30px overflow-hidden header is not a 44px touch target.
  const hitSizes = controls.map((control,i) => {
    let {top, bottom, left, right} = boxes[i];
    for (let p = control.parentElement; p && p !== document.body; p = p.parentElement) {
      const css = getComputedStyle(p), rect = p.getBoundingClientRect();
      if (css.overflowX !== 'visible') { left = Math.max(left,rect.left); right = Math.min(right,rect.right); }
      if (css.overflowY !== 'visible') { top = Math.max(top,rect.top); bottom = Math.min(bottom,rect.bottom); }
    }
    return Math.max(0, Math.min(right-left, bottom-top));
  });
  const range = document.createRange();
  range.selectNodeContents(el);
  const lines = new Set([...range.getClientRects()].filter(rect => rect.width && rect.height).map(rect => Math.round(rect.y))).size;
  const label = norm(el.innerText || ''), content = norm(el.textContent || '');
  // Text on its nearest solid background. A picture, a gradient or another layer
  // behind it can't be read from styles, so the ratio is left out, not guessed.
  const contrast = () => {
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    const covers = n => { const b = n.getBoundingClientRect(); return b.left <= x && b.right >= x && b.top <= y && b.bottom >= y; };
    const apart = n => !el.contains(n) && !n.contains(el);
    if ([...document.querySelectorAll('img,video,canvas,svg')].some(n => apart(n) && shown(n) && covers(n))) return null;
    // Not elementsFromPoint: decorative layers usually ignore the pointer.
    if ([...document.body.getElementsByTagName('*')].slice(0, 6000).some(n => apart(n) && covers(n) && shown(n) &&
      (s => s.backgroundImage !== 'none' || rgba(s.backgroundColor)[3] > 0)(getComputedStyle(n)))) return null;
    let under = [255, 255, 255];
    const layers = [];
    for (let p = el; p; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (s.backgroundImage !== 'none' || Number(s.opacity) < 1) return null;
      if (['::before', '::after'].some(at => { const q = getComputedStyle(p, at); return q.content !== 'none' && (q.backgroundImage !== 'none' || rgba(q.backgroundColor)[3] > 0); })) return null;
      const c = rgba(s.backgroundColor);
      if (c[3]) layers.push(c);
      if (c[3] === 1) break;
    }
    const over = (c, base) => base.map((v, i) => c[i] * c[3] + v * (1 - c[3]));
    for (const c of layers.reverse()) under = over(c, under);
    const light = c => c.map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
    const [hi, lo] = [light(over(rgba(style.color), under)), light(under)].sort((a, b) => b - a);
    return n((hi + .05) / (lo + .05));
  };
  const kids = [...el.children].filter(shown).map(c => c.getBoundingClientRect()).filter(b => b.width && b.height);
  const edges = ['Top', 'Right', 'Bottom', 'Left'].map(side => style['border' + side + 'Style'] === 'none' || !rgba(style['border' + side + 'Color'])[3] ? 0 : parseFloat(style['border' + side + 'Width']));
  const metrics = {
    height: n(r.height), width: n(r.width), fontSize: number(style.fontSize), fontWeight: n(Number(style.fontWeight)),
    lineHeight: number(style.lineHeight), gap: number(style.gap), radius: number(style.borderRadius),
    paddingX: n((parseFloat(style.paddingLeft) + parseFloat(style.paddingRight)) / 2),
    paddingY: n((parseFloat(style.paddingTop) + parseFloat(style.paddingBottom)) / 2),
    align: style.textAlign, color: css.color, background: css['background-color'], lines: lines || null,
    characters: label ? [...label].length : null, clipped: Number(el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight),
    touch: hitSizes.length ? n(Math.min(...hitSizes)) : null,
    controls: controls.length ? hash(JSON.stringify(controls.map(c => [c.localName,c.getAttribute('aria-label') || norm(c.innerText)]))) : null,
  };
  metrics.layout = hash(JSON.stringify([metrics, css, Math.round(r.x + scrollX), Math.round(r.y + scrollY),
    boxes.map(b => [b.x-r.x,b.y-r.y,b.width,b.height].map(Math.round))]));
  // Kept out of the `layout` hash: a saved reference from an older version has to match.
  const inks = style.boxShadow.match(/[a-z]+\([^)]*\)/g) || [];
  metrics.border = n(Math.max(...edges));
  metrics.shadow = style.boxShadow === 'none' || (inks.length && inks.every(c => !rgba(c)[3])) ? 'none' : style.boxShadow;
  metrics.contrast = label ? contrast() : null;
  metrics.columns = kids.length > 1 ? new Set(kids.filter(k => k.top < kids[0].bottom && k.bottom > kids[0].top).map(k => Math.round(k.left))).size : null;
  metrics.look = hash(JSON.stringify([metrics.border, metrics.shadow, metrics.columns]));
  // text-transform changes innerText only, so the source's own words count too.
  const textMatches = typeof expected === 'string' ? label === norm(expected) || content === norm(expected) : undefined;
  let uniqueRule = false;
  if (styleSelector) {
    try {
      const matches = document.querySelectorAll(styleSelector);
      uniqueRule = matches.length === 1 && matches[0] === el;
    } catch { /* Not a selector we can apply locally. */ }
  }
  return { ...page, uniqueRule, own: identity(el), known: steady(identity(el)), label, content, overflow, found: true, textMatches, wrongState, css, metrics, box: [r.left, r.top, r.width, r.height].map(Math.round),
    layout: { display: style.display, fontSize: style.fontSize, lineHeight: style.lineHeight, color: style.color, padding: style.padding } };
}

async function inspect({ note, src, browser, url, origin, viewport, primary, recorded, previous, playwright, leaves, redirected, place = previous?.place }) {
  const prefs = note.reviewContext || {}, errors = [];
  const guard = { replaying: false, blocked: false };
  const picks = !previous && !redirected && readChanges(note.variation?.changes);
  if (picks) guard.sources = new Map();
  let replay;
  const touch = recorded ? prefs.touch : undefined;
  const expected = redirected ? undefined : note.edit?.to ?? note.copy?.to;
  const selectors = noteSelectors(note), hints = { ...noteHints(note), ...(place ? { place } : {}) };
  let opened;
  const inspection = {
    browser,
    options: { acceptDownloads: false, serviceWorkers: 'block', deviceScaleFactor: 1,
      ...(typeof touch === 'boolean' ? { hasTouch: touch, isMobile: touch && viewport.width < 600 } : {}),
      colorScheme: prefs.dark ? 'dark' : 'light', reducedMotion: prefs.reducedMotion ? 'reduce' : 'no-preference' },
    prepare: page => isolate(page, origin, errors, guard),
    async restore(page, size) {
      opened = openView(page, { note, selectors, hints, recorded, previous, leaves, guard });
      await opened.begin();
      if (prefs.replay) {
        guard.replaying = true;
        replay = await restoreSteps(page, prefs.replay, url, () => guard.blocked);
        // A mobile-only menu often has no trigger in the desktop layout.
        // Measure that untouched layout but never claim it was replayed.
        if (replay && !replay.complete && (primary || recorded || replay.steps[0]?.status !== 'missing'))
          return { viewport: size, recorded, replay, errors, found: false, overflow: 0 };
      }
      // For captureShot: true when the target is on screen where the reviewer had
      // scrolled to, so centring it would show another part of a scroll-driven page.
      inspection.keepScroll = await opened.restore();
    },
    async measure(page, size, framed, timing) {
      if (page.url() !== url || timing.unsettled) throw new Error('Page changed');
      const { view, focus } = await opened.ready(framed);
      const metrics = await page.evaluate(measure, { styleSelector: note.tweak?.ruleSource?.selector, expected, hidden: privateFields, found: !!focus,
        was: previous && { self: previous.self, depth: previous.depth }, leaves, surface: recorded && prefs.surface, state: recorded && prefs.state });
      if (guard.blocked && replay) { replay.complete = false; replay.steps.at(-1).status = 'blocked'; }
      if (note.variation && !redirected) metrics.parameters = await page.evaluate(parameters);
      if (picks) metrics.parameterSource = guard.sources.get(await page.evaluate(parameterOwner, picks));
      const result = { ...metrics, ...timing, viewport: size, recorded, errors, replay, view };
      const photograph = area => page.screenshot({ type: 'jpeg', quality: 88, scale: 'css', timeout: 4000,
        animations: note.reviewContext?.view?.motion ? 'allow' : 'disabled', clip: area, mask: [page.locator(privateFields)], maskColor: '#888888' });
      if (primary && !metrics.found && leaves && previous?.clip) {
        // The place it used to be is the picture of a removal.
        await page.evaluate(y => scrollTo({ top: y, behavior: 'instant' }), previous.scroll);
        return { ...result, buf: await photograph(previous.clip), clip: previous.clip };
      }
      if (!primary || !metrics.found) return result;
      const [x, y, w, h] = metrics.box;
      const prior = previous?.clip;
      const width = prior?.width ?? Math.min(740, size.width, Math.max(480, Math.ceil(focus.width) + 128));
      const height = prior?.height ?? Math.min(400, size.height, Math.max(240, Math.ceil(focus.height) + 128));
      const offset = (n, limit) => Math.max(0, Math.min(limit, Math.round(n)));
      // Same frame for a scrub comparison unless the target has moved out.
      const clip = prior && focus.x >= prior.x && focus.y >= prior.y &&
        focus.x + focus.width <= prior.x + width && focus.y + focus.height <= prior.y + height
        ? prior : { x: offset(focus.x + (focus.width-width)/2, size.width-width),
          y: offset(focus.y + (focus.height-height)/2, size.height-height), width, height };
      const buf = await photograph(clip);
      // A changing neighbour (clock, ad, carousel) is not a changed target.
      // Compare its own pixels or its position, without saving a third file.
      const left = Math.max(clip.x, x), top = Math.max(clip.y, y);
      const target = await photograph({ x: left, y: top,
        width: Math.min(clip.x + width, x + w) - left, height: Math.min(clip.y + height, y + h) - top });
      if (page.url() !== url) throw new Error('Page changed');
      // A carousel can turn between the measurements and the pictures.
      if (!view.why && !await opened.still(view)) view.why = 'moving';
      if (guard.blocked && replay) {
        replay.complete = false;
        replay.steps.at(-1).status = 'blocked';
        return result;
      }
      return { ...result, buf, target, clip };
    },
  };
  return captureShot({ url, src, playwright, viewport, selectors, hints, playhead: note.playhead, settleMs: 400, inspection });
}

export async function snapshot({ note, src, origin, signal, before, plan, redirected }) {
  const url = localPage(note.url || note.page, origin);
  if (!url) return { problem: 'The note is outside the connected preview.' };
  const playwright = loadPlaywright(src);
  if (!playwright || signal.aborted) return { problem: unavailable };
  let browser, timer;
  const close = () => browser?.close().catch(() => {});
  try {
    browser = await playwright.chromium.launch({ timeout: 8000 });
    signal.throwIfAborted();
    signal.addEventListener('abort', close, { once: true });
    timer = setTimeout(close, 14000);
    const primary = note.viewport || { width: 1440, height: 900 };
    const sizes = [primary];
    if (!note.playhead?.stage) sizes.push(primary.width < 600 ? { width: 1280, height: 800 } : { width: 390, height: 844 });
    // Compare the screen the reviewer asked to change. The original screen
    // still gets measured, with its own device and interaction preferences.
    const goals = plan?.checks.filter(c => c.op !== 'same') || [];
    const opposite = primary.width < 600 ? 'desktop' : 'mobile';
    if (goals.length && goals.every(c => c.scope === opposite) && !plan.checks.some(c => c.scope === 'recorded')) sizes.reverse();
    const look = (viewport, i, place) => inspect({
      note, src, url, origin, browser, playwright, viewport, redirected, primary: i === 0, recorded: viewport === primary, previous: before?.frames?.[i],
      leaves: !!before && expectsGone(plan, { viewport }, i), ...(place ? { place } : {}),
    }).catch(e => { if (process.env.SHOW_AND_TELL_DEBUG) console.error(e.message); return null; });
    const frames = await Promise.all(sizes.map((viewport, i) => look(viewport, i)));
    // Among look-alikes, the box they clicked only means something on the screen
    // they clicked it on. The other size measures the same one, not the nearest.
    const at = sizes.indexOf(primary), other = 1 - at, place = frames[at]?.place;
    if (!before && place?.count > 1 && frames[other]?.place && frames[other].place.selector === place.selector
      && frames[other].place.count === place.count && frames[other].place.nth !== place.nth) frames[other] = await look(sizes[other], other, place);
    return frames.every(Boolean) ? { frames } : { frames, problem: note.playhead
      ? 'Could not verify the same moment in this preview. Check the scene and playback time on the page.'
      : 'Could not load the same preview. Check the route and local server.' };
  } catch { return { problem: unavailable }; }
  finally { clearTimeout(timer); signal.removeEventListener('abort', close); await close(); }
}

import { interactionLabel } from './interaction.js';

export function contextText(note, before) {
  const frame = before.frames?.[0];
  // Its view is hashes, for the browser to compare and nobody to read.
  const { replay, view, map, group, interaction, ...context } = note.reviewContext || {};
  const steps = cleanReplay(replay)?.steps;
  return [
    interactionLabel(interaction),
    steps?.length && 'Reviewer path: ' + steps.map(stepLabel).join(' → '),
    replayIssue(frame?.replay),
    (before.frames || []).map(f => f?.recorded && viewIssue(f.view?.why, note, 'Clean Chromium opened another view, so its measurements are not of the target. ')).find(Boolean),
    note.reviewContext && 'At annotation (CSS pixels): ' + JSON.stringify(context).slice(0, 1500),
    frame && 'Clean Chromium before: ' + JSON.stringify({ viewport: frame.viewport, found: frame.found, box: frame.box, layout: frame.layout,
      overflow: frame.overflow, errorCount: frame.errors.length, measurements: frame.metrics && {
        height: frame.metrics.height, width: frame.metrics.width, smallestControl: frame.metrics.touch,
        paddingX: frame.metrics.paddingX, paddingY: frame.metrics.paddingY, gap: frame.metrics.gap,
      } }),
    before.problem,
    note.reopenedFrom && 'Previous attempt: ' + String(note.reopenedFrom.resolution || '').slice(0, 1200),
    note.reopenedFrom && note.proof && 'Previous browser check: ' + note.proof.summary,
  ].filter(Boolean).join('\n');
}

/**
 * Did either load show another view than the one the note is about? The screen
 * the reviewer was on always has to match. The other size has to when the
 * request, or a guard on it, is measured there.
 */
export function strayView(before, after, plan, note) {
  for (const [snap, when] of [[before, 'Before · '], [after, 'After · ']]) {
    for (const [i, frame] of (snap.frames || []).entries()) {
      if (frame?.view?.why && (frame.recorded || plan?.checks.some(c => inScope(c, frame, i))))
        return { why: frame.view.why, summary: viewIssue(frame.view.why, note, when) + (frame.recorded ? '' : ' (' + frame.viewport.width + ' px)') };
    }
  }
}

export function compare(before, after, prior, plan, note) {
  const a = before.frames?.[0], b = after.frames?.[0];
  const widths = (after.frames || []).filter(Boolean).map(f => f.viewport.width);
  // Keep the stricter of the original and current baselines. A retry starts
  // from today's pixels but must still repair the previous regression.
  const baseline = { ...prior?.baseline };
  for (const frame of before.frames || []) {
    if (!frame || (frame.replay && !frame.replay.complete && !frame.replay.steps.length)) continue;
    const width = frame.viewport.width, original = baseline[width];
    baseline[width] = {
      overflow: Math.min(original?.overflow ?? Infinity, frame.overflow),
      errors: Math.min(original?.errors ?? Infinity, frame.errors.length),
      found: frame.found || !!original?.found,
    };
  }
  const replay = a?.replay || b?.replay ? { before: a?.replay, after: b?.replay } : undefined;
  const report = (status, summary) => ({ status, summary, widths, baseline, replay });
  const problem = before.problem || after.problem;
  if (problem) return report('unavailable', problem);
  if (replayIssue(a?.replay)) return report('unavailable', 'Before · ' + replayIssue(a.replay));
  if (replayIssue(b?.replay)) return report('failed', 'After · ' + replayIssue(b.replay));
  // Numbers from another screen say nothing about this note, good or bad, and
  // must not become the baseline of the next attempt.
  const stray = strayView(before, after, plan, note);
  if (stray) return { ...report('unavailable', stray.summary), baseline: prior?.baseline || {}, stray: stray.why };
  const leaves = (after.frames || []).map((frame, i) => expectsGone(plan, frame, i) && !!frame && !frame.found);
  if (!a?.found || (!b?.found && !leaves[0]) || !a.buf || !b.buf) return report('unavailable', 'Could not see the target on both loads. Check it on the page.');
  if (a.untimed || b.untimed) return report('unavailable', 'No playback time was recorded. Check the animation on the page.');
  if (a.wrongState || b.wrongState) return report('unavailable', 'The page opened in a different state. Check the interaction on the page.');
  if (b.textMatches === false) return report('failed', 'The target still differs from your requested text.');
  for (const [i, frame] of after.frames.entries()) {
    const prev = before.frames[i], width = frame.viewport.width;
    const limits = baseline[width];
    if (i > 0 && (replayIssue(prev.replay) || replayIssue(frame.replay))) {
      if (frame.recorded || prev.replay?.steps[0]?.status !== 'missing' || frame.replay?.steps[0]?.status !== 'missing')
        return report(prev.replay?.complete ? 'failed' : 'unavailable', 'Could not repeat the same steps at ' + width + ' px.');
    }
    if (prev.wrongState || frame.wrongState) return report('unavailable', 'The page opened in a different state at ' + width + ' px.');
    if (limits.found && !frame.found && !leaves[i]) return report('failed', 'The target disappeared at ' + width + ' px.');
    if (frame.found && frame.textMatches === false) return report('failed', 'Requested text differs at ' + width + ' px.');
    if (frame.overflow > limits.overflow) return report('failed', 'Horizontal overflow grew by ' + (frame.overflow - limits.overflow) + ' px at ' + width + ' px.');
    if (frame.errors.length > limits.errors) return report('failed', 'New browser error at ' + width + ' px. Check the console.');
    const remaining = [...prev.errors];
    for (const error of frame.errors) {
      const index = remaining.indexOf(error);
      if (index < 0) return report('failed', 'New browser error at ' + width + ' px. Check the console.');
      remaining.splice(index, 1);
    }
  }
  const unchanged = a.target && b.target && a.target.equals(b.target) && JSON.stringify(a.box) === JSON.stringify(b.box);
  const still = a.buf.equals(b.buf);
  if (!leaves[0] && (unchanged || still)) return { ...report('unavailable', 'No visible change in the capture. Check the interaction on the page.'), unchanged: still ? 'all' : 'target' };
  // The words match either way: only a person, or the source, can say where the line breaks.
  if (note?.edit?.breaks && b.textMatches) return report('unavailable', 'The words match. Check the line break on the page.');
  return report('passed', (expectsGone(plan, b, 0) ? 'Target gone. ' : b.textMatches ? 'Requested text matches. ' : 'Target visible. ') + 'No new overflow or browser errors.');
}

// Stage both immutable files before the guarded database write. A stale write
// removes only this attempt's files and leaves the previous pair intact.
export async function saveEvidence(name, note, before, after, write, pictures = (snap) => snap.frames?.[0]) {
  const shots = {};
  let saved;
  try {
    for (const [kind, snap] of Object.entries({ before, after })) {
      const frame = pictures(snap);
      if (frame?.buf) shots[kind] = { ...storeShot(name, note.id, kind, frame.buf, { retainPrevious: true }),
        found: true, viewport: frame.viewport, time: frame.time, untimed: frame.untimed, by: 'live' };
    }
    saved = await write(shots);
    return saved;
  } finally {
    for (const shot of Object.values((saved ? note.shots : shots) || {})) {
      const file = shotFile(name, note.id, shot?.file);
      if (file) { try { unlinkSync(file.path); } catch {} }
    }
  }
}
