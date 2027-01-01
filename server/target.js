// Which element a note is about, when its selector matches several.
//
// A note stores a short path (`.plans > .plan > p`), and every card in a list
// shares it. `querySelector` answers with the first, so Check outlined the Solo
// card for a note on the Team card, and `--shot` photographed it as proof. The
// note also carries what the reviewer saw: the element's words (or an edit's
// FROM and TO) and its box on the page. Those pick the right match: the words
// first, because the page reflows once the agent has changed it, then the box.
//
// Shared by the toolbar (check.js, in the bundle) and the headless shot
// (shots.js, which sends pickTarget into the page as text). pickTarget must
// stay self-contained: no imports, no names from this module.

/** What a note says about its element. */
export function noteHints(a) {
  const texts = [];
  const add = (t) => { const s = String(t ?? '').replace(/\s+/g, ' ').trim(); if (s.length >= 2 && !texts.includes(s)) texts.push(s); };
  if (a?.edit) { add(a.edit.to); add(a.edit.from); }
  if (a?.copy) { add(a.copy.to); add(a.copy.from); } // an All text edit: a place in the source, no selector
  // element: `p "Everything a small team needs"`, cut short with an ellipsis when long.
  const quoted = /^[^\s"]+\s+"([\s\S]*)"$/.exec(String(a?.element || ''));
  if (quoted) add(quoted[1].replace(/(\.\.\.|…)$/, ''));
  // nearbyText: `[before: "$24 per seat"] Start free trial`: the part outside the brackets is its own text.
  if (a?.nearbyText) add(String(a.nearbyText).replace(/\[(?:before|after):[^\]]*\]/g, ' '));
  if (a?.voice?.target?.text) add(a.voice.target.text);
  const b = a?.boundingBox;
  const box = b && [b.x, b.y, b.width, b.height].every((n) => Number.isFinite(Number(n))) ? { x: Number(b.x), y: Number(b.y), width: Number(b.width), height: Number(b.height) } : null;
  const region = boxRegion(a);
  // Where it sat before a live edit (live-check.js), in case the edit changed its words.
  const place = a?.proof?.place;
  // The card or row it was in (nthOf): identical buttons differ only by that.
  const nth = cleanNth(a?.nth), near = nth?.near;
  return { texts, box, ...(near ? { near, of: nth.of } : {}), ...(region ? { region } : {}), ...(place ? { place } : {}) };
}

/**
 * Selectors that match nothing but keep a note's search where it was made: the
 * component or frame its path names. [] for a note on the page itself.
 */
export function scopeOnly(a) {
  const path = [a?.elementPath, a?.selector, a?.voice?.target?.selector].find((s) => typeof s === 'string' && / >>> |⟨shadow⟩/.test(s));
  return path ? [path.replace(/^(.*)( >>> |⟨shadow⟩ ).*$/s, '$1$2:not(*)')] : [];
}

/** Why a note's target needs a person's eye, from pickTarget's `out`; '' when it does not. */
export function describeScope(out) {
  return {
    frame: 'This is inside a frame the toolbar can’t read, so check it by eye.',
    missing: 'The component or frame this was in isn’t on the page right now, so there is nothing to outline. Check it by eye.',
    ambiguous: 'Several components match where this was left, so nothing is outlined. Check it by eye.',
  }[out?.review] || '';
}

/**
 * The element on this page a note is about: the first selector that matches
 * anything, and among its matches the one in the note's card or row, then with
 * its words, then the one nearest the note's box. With no selector that matches, the element that
 * says the note's words. Runs in the page.
 *
 * `host >>> path` (selector.js SCOPE) is looked for only inside that component
 * or frame. When the host is gone, is one of several, or cannot be read, the
 * answer is null and `out.review` says why: a look-alike elsewhere is not it.
 * @param {string[]} selectors  best first
 * @param {{texts?: string[], near?: string, point?: {x, y}, box?: {x, y, width, height}|null, place?: {selector, nth, count, only}}} [hints]
 * @param {{place?: object, review?: 'missing'|'ambiguous'|'frame'}} [out]  receives the place of the match, for next time, and why a person has to look
 * @returns {Element|null}
 */
export function pickTarget(selectors, hints, out) {
  const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const wants = ((hints && hints.texts) || []).map(norm).filter((t) => t.length >= 2);
  const box = hints && hints.box, place = hints && hints.place, point = hints && hints.point;
  const near = norm(hints && hints.near);
  const wordsOf = (n) => norm(n.textContent || (n.getAttribute && (n.getAttribute('alt') || n.getAttribute('aria-label'))) || n.value);
  const chosen = (n, sel, list) => {
    if (out) out.place = { selector: sel, nth: list.indexOf(n), count: list.length, only: wants.includes(wordsOf(n)) && list.filter((x) => wants.includes(wordsOf(x))).length === 1 };
    return n;
  };
  const ours = (n) => !!n.closest('[data-feedback-toolbar],[data-sat-root]');
  const isFrame = (n) => /^I?FRAME$/.test(n.tagName);
  const inside = (n) => { try { return isFrame(n) ? n.contentDocument : n.shadowRoot; } catch { return null; } };
  const review = (why) => { if (out && !out.review) out.review = why; };
  // The comment tool writes a shadow root as `host > ⟨shadow⟩ path`.
  const all = (selectors || []).filter((s) => typeof s === 'string' && s.trim()).map((s) => s.replace(/(^| > )⟨shadow⟩ /g, ' >>> '));
  const scoped = all.filter((s) => s.includes(' >>> '));
  // A per-record key is also a boundary. A vanished product card must
  // never resolve to the next card with the same Buy button.
  const anchor = path => {
    const first = path.split(' > ')[0];
    return /\[data-(?:anchor|item|item-id|record-id|row-id|row-key|id|key|testid|test-id|test|cy|qa|fig-d|fig-m|pencil-id)=/.test(first) ||
      (first.startsWith('#') && first !== path) ? first : null;
  };
  const options = scoped.length ? scoped : all;
  const anchored = options.filter(s => anchor(s.split(' >>> ').pop()));
  const bounded = scoped.length || anchored.length;
  const roots = [];
  let takenOut = false; // its look-alikes are here and it isn't: their words are the same, so words can't find it
  for (const sel of anchored.length ? anchored : options) {
    const steps = sel.split(' >>> '), path = steps.pop();
    let root = document, dx = 0, dy = 0;
    for (const step of steps) {
      let hosts = [];
      try { hosts = Array.from(root.querySelectorAll(step)).filter((n) => !ours(n)); } catch { /* no such host */ }
      if (hosts.length !== 1) { review(hosts.length || !step ? 'ambiguous' : 'missing'); root = null; break; }
      root = inside(hosts[0]);
      if (!root) { review(isFrame(hosts[0]) ? 'frame' : 'missing'); break; }
      if (isFrame(hosts[0])) { const f = hosts[0].getBoundingClientRect(); dx += f.left + hosts[0].clientLeft; dy += f.top + hosts[0].clientTop; }
    }
    if (!root) continue;
    const key = anchor(path);
    if (key) {
      let matches;
      try { matches = root.querySelectorAll(key); } catch { continue; }
      if (matches.length !== 1) { review(matches.length ? 'ambiguous' : 'missing'); continue; }
      roots.push(matches[0]);
    } else if (steps.length) roots.push(root);
    let list;
    try { list = Array.from(root.querySelectorAll(path)); } catch { continue; }
    const peers = list.filter((n) => !ours(n));
    list = peers.filter((n) => {
      const r = n.getBoundingClientRect();
      return r.width > 0 || r.height > 0;
    });
    if (!list.length) continue;
    // A host known only by its place may be another one by now: its words have to agree.
    const known = place && place.selector === sel && place.count === list.length;
    if (!known && wants.length && steps.some((s) => s.includes(':nth-')) && !list.some((n) => { const own = wordsOf(n); return own && wants.some((w) => own.includes(w) || w.includes(own)); })) { review('missing'); roots.pop(); continue; }
    // The only one left of several, and not in the card the note names: a neighbour, not the one it was on.
    if (list.length === 1 && !known && near && hints.of > 1) {
      let up = list[0].parentElement, its = false;
      for (; up && up.tagName !== 'BODY' && !its; up = up.parentElement) {
        const head = up.querySelector('h1,h2,h3,h4,h5,h6,legend,caption,figcaption');
        its = [head && head.textContent, up.getAttribute('aria-label'), up.textContent].some((t) => t && norm(t).slice(0, 60).trim() === near);
      }
      if (!its) { review('missing'); takenOut = true; roots.pop(); continue; }
    }
    if (list.length === 1) { if (isFrame(list[0]) && !inside(list[0])) review('frame'); return chosen(list[0], sel, list); }
    // Same path, same number of matches: it is still the one in that place, even
    // when its words are now what the note asked for and a look-alike kept the
    // old ones. Unless its words were its own and sit elsewhere: the list was re-ordered.
    if (place && place.selector === sel && place.count === list.length && list[place.nth]) {
      const moved = place.only && !wants.includes(wordsOf(list[place.nth])) ? list.filter((n) => wants.includes(wordsOf(n))) : [];
      return chosen(moved.length === 1 ? moved[0] : list[place.nth], sel, list);
    }
    // The heading of the largest box around a match that holds no other one, as
    // nthOf (selector.js) read it when the note was made. Counted in one pass.
    const held = new Map();
    if (near) for (const n of peers) for (let up = n.parentElement; up; up = up.parentElement) held.set(up, (held.get(up) || 0) + 1);
    const inCard = (n) => {
      if (!near) return 0;
      let card = n;
      while (card.parentElement && card.parentElement.tagName !== 'BODY' && held.get(card.parentElement) === 1) card = card.parentElement;
      if (card === n || !card.querySelector) return 0;
      const head = card.querySelector('h1,h2,h3,h4,h5,h6,legend,caption,figcaption');
      const named = [head && head.textContent, card.getAttribute('aria-label'), card.textContent].map(norm).find(Boolean) || '';
      return named.slice(0, 60).trim() === near ? 1 : 0;
    };
    const rows = list.map((n) => {
      const own = wordsOf(n), r = n.getBoundingClientRect();
      const words = wants.includes(own) ? 2 : own.length >= 2 && wants.some((w) => own.includes(w) || w.includes(own)) ? 1 : 0;
      const moved = box ? Math.abs(r.left + dx - box.x) + Math.abs(r.top + dy + window.scrollY - box.y) : Infinity;
      const far = box ? moved + Math.abs(r.width - box.width) + Math.abs(r.height - box.height)
        : point ? Math.max(0, r.left - point.x, point.x - r.right) + Math.max(0, r.top + window.scrollY - point.y, point.y - r.bottom - window.scrollY) : 0;
      return { n, card: inCard(n), words, moved, far };
    });
    // No card says what the note's did: this one was reworded, so a look-alike that
    // kept the old words is not it if something still stands where the note was.
    const reworded = near && !rows.some((r) => r.card);
    // Fewer of them than there were, and none in its card: it has been taken out.
    if (reworded && hints.of > list.length) { review('missing'); takenOut = true; roots.pop(); continue; }
    const rank = (r) => [r.card, reworded && r.moved <= 2 ? 1 : 0, r.words, -r.far];
    const best = rows.reduce((a, b) => { const x = rank(a), y = rank(b), i = x.findIndex((v, k) => v !== y[k]); return i >= 0 && y[i] > x[i] ? b : a; });
    // What tells it from the others, for a caller that follows it (ui.js).
    if (out) out.only = { card: best.card === 1 && rows.filter((r) => r.card).length === 1, words: best.words === 2 && rows.filter((r) => r.words === 2).length === 1 };
    return chosen(best.n, sel, list);
  }
  // No selector matched (an All text edit names a place in the source, a box
  // note several things at once, or the page has changed): the element whose
  // whole text is the note's words, the innermost one that says them.
  // For a scoped note, only in its component or frame, and only if one says them.
  if (takenOut || !wants.length || !document.body || !document.createTreeWalker) return null;
  for (const w of wants) for (const root of bounded ? roots : [document]) {
    let found = null;
    const walker = document.createTreeWalker(root.body || root, 1);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(n.tagName) || ours(n)) continue;
      if (norm(n.textContent) !== w) continue;
      const r = n.getBoundingClientRect();
      if (!(r.width > 0 || r.height > 0)) continue;
      if (found && !found.contains(n)) { review('ambiguous'); return null; }
      found = n;
    }
    if (found) return found;
  }
  return null;
}

// ---- a box drawn on one element --------------------------------------------
//
// A reviewer drags a box over part of a poster or a screenshot (one <img>). The
// component files that as a note on "1 element", and the box itself was thrown
// away: the agent could not tell which part of the image was meant, and Check
// and --shot had no element to find (`elementPath: "multi-select"`). The note
// now keeps the box: its size on the page and, when it sits on one element,
// which part of that element it covers, as percentages (they survive a resize).

const num = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : null);
const pct = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(100, Math.round(Number(v)))) : null);

/** A note's `box` as plain numbers and short strings, whatever a client sent; undefined when it is not one. */
export function cleanBox(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return undefined;
  const out = { x: num(b.x), y: num(b.y), width: num(b.width), height: num(b.height) };
  if (Object.values(out).some((v) => v == null) || out.width <= 0 || out.height <= 0) return undefined;
  const of = b.of;
  if (of && typeof of === 'object' && !Array.isArray(of) && typeof of.selector === 'string' && of.selector.trim()) {
    const part = { x0: pct(of.x0), x1: pct(of.x1), y0: pct(of.y0), y1: pct(of.y1) };
    out.of = {
      selector: of.selector.slice(0, 512),
      ...(typeof of.tag === 'string' ? { tag: of.tag.slice(0, 32) } : {}),
      ...(typeof of.src === 'string' && of.src ? { src: of.src.slice(0, 512) } : {}),
      ...(Object.values(part).every((v) => v != null) && part.x1 > part.x0 && part.y1 > part.y0 ? part : {}),
    };
  }
  return out;
}

/** Does the box cover (nearly) the whole element? Then it is a note on the element, not on a part of it. */
const wholeElement = (of) => of.x0 == null || (of.x0 <= 4 && of.y0 <= 4 && of.x1 >= 96 && of.y1 >= 96);

/** The part of its element a note's box covers ({x0, x1, y0, y1} in percent), or null. */
export function boxRegion(a) {
  const of = cleanBox(a?.box)?.of;
  return of && !wholeElement(of) ? { x0: of.x0, x1: of.x1, y0: of.y0, y1: of.y1 } : null;
}

/** One line for the agent: `195×120 px, 62–75% across and 47–58% down of main > img.poster (/poster.png)`. */
export function describeBox(box) {
  const b = cleanBox(box);
  if (!b) return '';
  const size = `${b.width}×${b.height} px`;
  if (!b.of) return `${size} at x ${b.x}, y ${b.y} on the page`;
  const what = `${b.of.selector}${b.of.src ? ` (${b.of.src})` : ''}`;
  return wholeElement(b.of) ? `${size}, the whole of ${what}` : `${size}, ${b.of.x0}–${b.of.x1}% across and ${b.of.y0}–${b.of.y1}% down of ${what}`;
}

// ---- one of several look-alikes ---------------------------------------------
//
// A note on the second card's button has the same selector as one on the
// first's. The toolbar counts the matches when the note is made (selector.js
// nthOf) and the agent reads "2nd of 3 … in “Team”".

/** A note's `nth` as sent by a page: small whole numbers and a short string, or undefined. */
export function cleanNth(n) {
  if (!n || typeof n !== 'object') return undefined;
  const index = Math.round(Number(n.index)), of = Math.round(Number(n.of));
  if (!(index >= 1) || !(of >= 2) || index > of || of > 100000) return undefined;
  const near = typeof n.near === 'string' ? n.near.replace(/\s+/g, ' ').trim().slice(0, 60) : '';
  return { index, of, ...(near ? { near } : {}) };
}

/** "2nd of 3 that match this selector, in “Team”". */
export function describeNth(n) {
  const c = cleanNth(n);
  if (!c) return '';
  const end = c.index % 100 >= 11 && c.index % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][c.index % 10] || 'th';
  return `${c.index}${end} of ${c.of} that match this selector${c.near ? `, in “${c.near}”` : ''}`;
}
