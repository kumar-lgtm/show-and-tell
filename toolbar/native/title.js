/**
 * What a target is called while pointing and choosing: its type, then its name.
 *
 *   3D object · Drawer      Text · Plans for every team      Video · 0:03.20, frame 96
 *   Component · price-card  Canvas · Point only
 *
 * Only for reading on screen. A stored note keeps its own wording (target.js).
 */
import { partOf } from '../surface.js';
import { hintOf, labelOf, nameOf } from './target.js';

const PART = { part: 'Part', '2d': '2D object', component: 'Component', frame: 'Embedded page' };
const tagOf = (el) => String(el.localName || '').toLowerCase();
const join = (kind, name) => (name && name !== kind ? kind + ' · ' + name : kind);
const clock = (s) => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');

// Escapes in the patterns: the bundle leaves a pattern's own characters as they
// are, and a page with no charset would read them wrongly.
export function titleOf(rung) {
  const part = partOf(rung);
  if (part) return join(rung.three ? '3D object' : PART[part.kind] || 'Part', rung.label.replace(/^(3D|2D|Part) \u00b7 /, ''));
  const tag = tagOf(rung), plain = labelOf(rung), given = nameOf(rung);
  if (tag === 'video' || tag === 'audio') return join(tag === 'video' ? 'Video' : 'Audio', given !== plain ? given : clock(rung.currentTime || 0));
  if (given !== plain) return given; // a game names what is under the pointer
  if (tag === 'canvas') return (plain.startsWith('Canvas · ') ? plain : 'Canvas') + ' · Point only';
  if (tag.includes('-')) return join('Component', rung.getAttribute('aria-label') || tag);
  const [, kind, words] = plain.match(/^(.*?)(?: \u201c(.*)\u201d)?$/s) || [];
  return join(kind === 'Heading' ? 'Text' : kind, words);
}
/** The same while hovering, where no second column tells one empty block from the next. */
export function hoverTitle(rung) {
  const title = titleOf(rung);
  if (partOf(rung) || title.includes(' · ') || tagOf(rung) === 'body') return title;
  const hint = hintOf(rung);
  return /^[#.]/.test(hint) ? join(title, hint) : title;
}
/** A canvas with nothing to pick here can still have a region marked on it. */
export const pointOnly = (rung) => !partOf(rung) && tagOf(rung) === 'canvas' && titleOf(rung).endsWith(' · Point only');
