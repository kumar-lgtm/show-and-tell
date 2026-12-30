// Did a seek land on the moment a note is about?
//
// A page is asked for a time and answers with another: players snap to whole
// frames, and a slow or broken one stops somewhere else. Near is not enough at a
// cut, where one frame early is another scene. So the time asked for and the
// time landed on are kept apart, and this says whether the second will do.
//
// Used by the toolbar (playhead.js) and sent into the page as source by the
// proof screenshot (shots.js): it must stay self-contained.

/**
 * @param {object} o
 * @param {number} o.asked     the note's time, in seconds
 * @param {number} [o.landed]  where the page says it is now
 * @param {number} [o.fps]     frames a second, when known: then one frame is the limit
 * @param {number} [o.slack]   the limit when it is not (default 0.15 s, a frame at about 7 fps)
 * @param {(t: number) => Array} [o.clips]  what the page shows at a time
 * @param {{clips?: Array, within?: Array}} [o.recorded]  what the note says was showing
 * @returns {{ok: boolean, why?: string}} `why` follows the page's name: "stopped at 5.10 s instead"
 */
export function judgeArrival({ asked, landed, fps, slack, clips, recorded, presented }) {
  if (recorded?.source === 'media' && recorded.presented != null && recorded.presented !== presented)
    return { ok: false, why: 'could not confirm the displayed video frame' };
  if (typeof landed !== 'number' || !Number.isFinite(landed)) return { ok: false, why: 'stopped at an unknown time instead' };
  const off = Math.abs(landed - asked), known = fps > 0;
  // A stored time is rounded to a millisecond.
  if (off > (known ? 1 / fps + 0.001 : slack ?? 0.15)) return { ok: false, why: `stopped at ${landed.toFixed(2)} s instead${known ? `, ${Math.round(off * fps)} frames away` : ''}` };
  const name = (c) => String(c?.id ?? '').replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, 80);
  const seen = (list) => (Array.isArray(list) ? [...new Set(list.filter((c) => c && c.kind !== 'audio').map(name).filter(Boolean))] : null);
  const at = (t) => { try { return seen(clips?.(t)); } catch { return null; } };
  const say = (ids) => ids.join(', ') || 'nothing';
  const here = at(landed);
  // Within a frame, and over a cut.
  if (off > 0.001) {
    const there = at(asked);
    if (here && there && (here.length !== there.length || there.some((id) => !here.includes(id)))) return { ok: false, why: `stopped on the other side of a cut (${say(here)}, not ${say(there)})` };
  }
  // The right time, but no longer the scene the note was left on.
  const then = seen(recorded?.clips) || [];
  if (!then.length) return { ok: true };
  if (!here) return { ok: false, why: 'no longer says what is on screen' };
  const around = seen(recorded.within) || [], scenes = seen(recorded.clips.filter((c) => c?.kind === 'scene'));
  const own = then.filter((id) => around.includes(id)), wanted = own.length ? own : scenes.length ? scenes : then;
  const gone = wanted.filter((id) => !here.includes(id));
  return gone.length ? { ok: false, why: `shows ${say(here)} then, not ${say(gone)}` } : { ok: true };
}
