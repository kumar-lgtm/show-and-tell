// A plan is fixed BEFORE the edit. The planning pass can only choose from
// measurements Chromium already takes. Never interpret model output as code,
// selectors, CSS, URLs or permissions to interact with a page.
const labels = {
  height: 'Height', width: 'Width', fontSize: 'Font size', fontWeight: 'Font weight', lineHeight: 'Line height',
  gap: 'Gap', radius: 'Corner radius', paddingX: 'Horizontal padding', paddingY: 'Vertical padding',
  color: 'Text color', background: 'Fill color', align: 'Text alignment', characters: 'Label length',
  lines: 'Lines', visible: 'Removed', copy: 'Wording', shadow: 'Shadow', border: 'Border', contrast: 'Text contrast', columns: 'Columns', touch: 'Smallest control', controls: 'Controls', layout: 'Layout', clipped: 'Clipping',
};
const operators = ['smaller', 'larger', 'same', 'changed', 'equals', 'min', 'max'];
const scopes = ['recorded', 'mobile', 'desktop', 'both'];
const choice = values => ({ type: 'string', enum: values });
const schema = {
  type: 'object', additionalProperties: false, required: ['checks', 'human'],
  properties: {
    human: { type: 'boolean' },
    checks: { type: 'array', items: {
      type: 'object', additionalProperties: false, required: ['metric', 'op', 'scope', 'value'],
      properties: { metric: choice(Object.keys(labels)), op: choice(operators), scope: choice(scopes), value: { type: 'string' } },
    } },
  },
};
const tweakProps = ['font-size', 'font-weight', 'padding', 'gap', 'background-color', 'color', 'border-radius'];
// "Blue" is a family, not #0000ff: the agent should pick the project's own blue.
// Hue ranges in degrees, generous at the edges. The greys go by lightness.
const hues = { red: [340, 20], orange: [15, 48], yellow: [42, 72], green: [70, 175], teal: [160, 200], blue: [190, 262], purple: [248, 312], pink: [300, 350] };
const greys = { black: [0, .2], grey: [.2, .85], gray: [.2, .85], white: [.93, 1] };
export const colorNames = [...Object.keys(hues), ...Object.keys(greys)];
export function isColor(hex, name) {
  if (!/^#[\da-f]{6}$/i.test(hex)) return null;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), range = max - min, light = (max + min) / 2;
  if (greys[name]) {
    if (light < greys[name][0] || light > greys[name][1]) return false;
    return range < .15 || null;
  }
  if (range < .12) return false;
  const hue = (60 * (max === r ? (g - b) / range : max === g ? 2 + (b - r) / range : 4 + (r - g) / range) + 360) % 360;
  const [from, to] = hues[name];
  // Pale pink isn't what "red" meant, and neither is near-black: your eye decides.
  if (!(from > to ? hue >= from || hue <= to : hue >= from && hue <= to)) return false;
  return light >= .2 && light <= .8 || null;
}
// Words that stand for a number or for "none" in a request.
const numbers = { 1: /\b(one|single|stack\w*)\b/i, 2: /\btwo\b/i, 3: /\bthree\b/i, 4: /\bfour\b/i };
const removal = /\b(remov\w*|delet\w*|hid(?:e|den)|get(?:ting)? rid|drop|lose|without|no|none|kill|strip|take (?:this|it|that|them) (?:out|off|away)|don.?t need)\b/i;
const norm = text => String(text ?? '').replace(/\s+/g, ' ').trim();
// The reviewer's wording, whatever quotes, arrows or full stops sit around it.
const plain = text => norm(text).replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"');
const words = text => plain(text).replace(/^["'\s]+|["'\s]+$/g, '').replace(/\s*[.\u2192\u203a\u00bb]$/, '');
const loose = text => words(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const rule = (metric, op, scope = 'recorded', value = '') => ({ metric, op, scope, value });
const manual = () => ({ checks: [], human: true });

function valid(check, text) {
  if (!check || typeof check.metric !== 'string' || !Object.hasOwn(labels, check.metric) || !operators.includes(check.op) || !scopes.includes(check.scope)) return false;
  const { metric, op, value } = check;
  if (typeof value !== 'string' || value.length > (metric === 'copy' ? 200 : 20)) return false;
  // The new wording has to be the reviewer's own, word for word.
  if (metric === 'copy') return op === 'equals' && !!words(value) && plain(text).toLowerCase().includes(words(value).toLowerCase());
  if (metric === 'visible') return op === 'equals' && value === 'no' && removal.test(text);
  if (metric === 'layout' || metric === 'controls') return op === 'same' && !value;
  if (metric === 'clipped') return op === 'equals' && value === '0';
  if (metric === 'shadow') return op === 'changed' ? !value : op === 'equals' && value === 'none' && removal.test(text);
  const symbolic = ['color', 'background', 'align'].includes(metric);
  if (op === 'same' || op === 'changed') return !value;
  if (symbolic) return op === 'equals' && (metric === 'align' ? /^(left|right|center|start|end)$/.test(value) : /^#[\da-f]{6}$/i.test(value) || colorNames.includes(value))
    && text.toLowerCase().includes(value.toLowerCase());
  if (op === 'smaller' || op === 'larger') return !value;
  if (metric === 'border' && value === '0' && removal.test(text)) return true;
  if (metric === 'radius' && value === '0' && /\b(squared?|sharp)\b/i.test(text)) return true;
  if (['lines', 'columns'].includes(metric) && numbers[value]?.test(text)) return true;
  return /^\d{1,4}(\.\d{1,2})?$/.test(value) && text.match(/\d+(?:\.\d+)?/g)?.includes(value);
}

/** `fontSize larger`, `mobile: visible equals no`, `copy equals Start for free` as a check. */
export function readGoal(text) {
  const m = /^\s*(?:(recorded|mobile|desktop|both)\s*:\s*)?([a-z]+)\s+([a-z]+)(?:\s+(.+?))?\s*$/is.exec(String(text));
  if (!m) return { text: String(text) };
  const metric = Object.keys(labels).find(k => k.toLowerCase() === m[2].toLowerCase());
  return { ...rule(metric || m[2], m[3].toLowerCase(), m[1]?.toLowerCase() || 'recorded', (m[4] || '').replace(/^["'](.*)["']$/s, '$1').replace(/^(\d+(?:\.\d+)?)px$/i, '$1')), text: String(text) };
}
/** Why a goal can't be used for this note, in words an agent can act on. */
export function goalProblem(goal, note) {
  if (!labels[goal.metric]) return `"${goal.text}" isn't a goal. Write [mobile:|desktop:|both:] <measurement> <${operators.join('|')}> [value]. Measurements: ${Object.keys(labels).join(', ')}.`;
  if (!operators.includes(goal.op)) return `"${goal.text}": use one of ${operators.join(', ')}.`;
  const words = noteWords(note), takes = ['equals', 'min', 'max'].includes(goal.op);
  if (valid(goal, words)) return;
  if (goal.metric === 'visible') return goal.op === 'equals' && goal.value === 'no' ? `"${goal.text}": the note doesn't clearly ask for this to go. Leave the goal out and pass human, so the reviewer decides.` : `"${goal.text}": the only goal for visible is "visible equals no".`;
  if (goal.value && !takes) return `"${goal.text}": ${goal.op} takes no value.`;
  if (!goal.value && takes) return `"${goal.text}": ${goal.op} needs a value from the note.`;
  if (goal.value) return `"${goal.text}": the note doesn't ask for "${goal.value}", or ${goal.metric} can't be compared with it. A value has to come from the reviewer's words; otherwise use larger, smaller or changed.`;
  return `"${goal.text}": ${goal.metric} doesn't go with ${goal.op}.`;
}
const noteWords = note => [note.note || note.comment, ...(note.replies || []).filter(r => r.from === 'reviewer' && r.message !== 'Reopened: not right yet.').map(r => r.message)].filter(Boolean).join(' ');
export const METRICS = Object.keys(labels);

export function fastPlan(text) {
  const exact = text.toLowerCase().trim().replace(/[.!]+$/, '').replace(/^please /, '');
  if (/^shorten (?:the |this )?(?:[\w-]+ ){0,2}(?:label|title|headline|copy|text)$/.test(exact))
    return rule('characters','smaller');
  const color = /^(?:change|update) (?:the |this )?(?:headline|title|text|heading) colou?r(?: to (blue|red|black|white|green)|\s+use (blue|red|black|white|green)(?: please)?)?$/.exec(exact);
  if (color) {
    const value = color[1] || color[2];
    return value ? rule('color','equals','recorded',value) : rule('color','changed');
  }
  const compact = /^(?:make )?(?:the |this )?(?:navigation|nav|header|toolbar|menu|bar) (?:(?:more )?compact|shorter|less tall)(?: on (mobile|desktop)(?: only)?)?$/.exec(exact);
  if (compact) return rule('height','smaller',compact[1]);
  const size = /^(?:set |make |change )?(?:the |this )?(?:(?:header|nav|navigation|button|card|menu|toolbar|panel|label|heading|title|text) )?(?:(min(?:imum)?|max(?:imum)?) )?(height|width|font[ -]size|line[ -]height|gap|radius) (?:to )?(\d{1,4}) ?px(?: on (mobile|desktop)(?: only)?)?$/.exec(exact);
  if (size) {
    const metric = size[2].replace(/[ -](.)/, (_,c)=>c.toUpperCase());
    return rule(metric, size[1]?.slice(0,3) || 'equals', size[4], size[3]);
  }
}

// "Make this bigger" means type on a heading and width on a picture. The kind of
// element only (`h1`, `button`, `image`), never its words.
const kindOf = note => /^[a-z][a-z0-9-]{0,20}(?=\s|$)/i.exec(String(note.element || ''))?.[0].toLowerCase() || '';

export async function planIntent(note, planner, signal) {
  const replies = (note.replies || []).filter(r => r.from === 'reviewer' && r.message !== 'Reopened: not right yet.');
  const last = note.replies?.at(-1);
  if (note.proof?.intent?.plan && note.proof.revision < note.reopenedAt && !(note.revisedAt > note.reopenedAt)
      && last?.reopen && last.message === 'Reopened: not right yet.' && note.proof.intent.plan.checks.length)
    return note.proof.intent.plan;
  const text = noteWords(note);
  const typed = note.edit || note.copy;
  let plan;
  if (typeof typed?.to === 'string') plan = { checks: [rule('text','equals')], human: false };
  else if (note.tweak) {
    const { property, to } = note.tweak;
    plan = tweakProps.includes(property) && typeof to === 'string' && to.length <= 64
      ? { checks: [rule('css','equals','recorded',to)], human: false } : manual();
  } else {
    const direct = fastPlan(text);
    if (direct) plan = { checks: [direct], human: false };
  }
  if (!plan || (replies.length && (typed || note.tweak))) {
    const request = [note.note || note.comment, ...(note.replies || []).filter(r => !r.reopen || r.message !== 'Reopened: not right yet.')
      .map(r => (r.from === 'agent' ? 'Question: ' : 'Reviewer: ') + r.message)].join('\n');
    if (request.length > 4000) return { ...(plan || manual()), human: true };
    let parsed;
    try { parsed = await planner({ request, target: kindOf(note), schema, signal }); } catch {}
    if (!parsed || !Array.isArray(parsed.checks) || parsed.checks.length > 5 ||
        !parsed.checks.every(c => valid(c, text)) || typeof parsed.human !== 'boolean') return { ...(plan || manual()), human: true };
    const checks = parsed.checks.map(c => rule(c.metric, c.op, c.scope, c.value));
    plan = { checks: [...(plan?.checks || []), ...checks], human: parsed.human || !checks.length };
  }
  if (plan.checks.every(c => c.op === 'same')) plan.human = true;
  const scopesUsed = new Set(plan.checks.map(c => c.scope));
  const single = ['mobile','desktop'].find(s => scopesUsed.has(s) && !scopesUsed.has('both') && scopesUsed.size === 1);
  if (single) plan.checks.push(rule('layout','same', single === 'mobile' ? 'desktop' : 'mobile'));
  if (!typed && !note.tweak && /looks? (better|good)|premium|polish|beautiful|sleek|feels? (right|better)/i.test(text)) plan.human = true;
  return plan;
}

function title(c, note) {
  const metric = c.metric === 'visible' && /^(mobile|desktop)$/.test(c.scope) ? 'Hidden' : c.metric === 'css' ? note.tweak.property : c.metric === 'text' ? 'Requested copy' : labels[c.metric];
  return (c.scope === 'recorded' ? '' : c.scope === 'mobile' ? 'Mobile · ' : c.scope === 'desktop' ? 'Desktop · ' : 'Both · ') + metric;
}
export function intentText(plan, note) {
  return plan.checks.map(c => title(c,note) + ' ' + c.op + (c.value ? ' ' + c.value : '')).join(', ') +
    (plan.human ? ' (human review needed)' : '');
}

const px = new Set(['width','height','fontSize','lineHeight','gap','radius','paddingX','paddingY','touch']);
const ALREADY = 'Already so before the edit';
// `goal`: something the reviewer asked for, as opposed to a guard we added.
function test(rule, before, after, note, goal = false) {
  const { metric, op, value } = rule;
  const label = title(rule,note);
  if (metric === 'visible') return { label, goal: 'Expected it to be gone', ...gone(before, after) };
  const goalText = { smaller: 'Expected a decrease', larger: 'Expected an increase', same: 'Expected no change', changed: 'Expected a change' }[op];
  const report = (pass, detail) => ({ label, goal: goalText, status: pass == null ? 'manual' : pass ? 'passed' : 'failed', detail });
  if (metric === 'layout' && before && after && !before.found && !after.found) return report(true, 'Hidden on both loads');
  if (!before?.found || !after?.found) return report(null, 'Target unavailable');
  if (metric === 'clipped' && after.metrics) return report(!after.metrics.clipped, after.metrics.clipped ? 'Content cut off' : 'None');
  if (metric === 'copy') {
    const reads = (frame, as) => as(frame.label) === as(value) || as(frame.content) === as(value);
    if (goal && reads(before, words)) return report(null, 'Already said this before the edit');
    const same = reads(after, words);
    if (!same && loose(value) && reads(after, loose)) return report(null, 'Reads “' + norm(after.label).slice(0, 60) + '”');
    return report(same, same ? 'Matches' : 'Reads “' + norm(after.label).slice(0, 60) + '”');
  }
  if (metric === 'text') return report(after.textMatches, after.textMatches ? 'Matches' : 'Check text');
  if (metric === 'css') {
    const actual = after.css?.[note.tweak.property];
    if (typeof actual !== 'string') return report(null, 'Check style');
    return report(actual.toLowerCase() === value.toLowerCase(), actual + ' · goal ' + value);
  }
  const a = before.metrics?.[metric], b = after.metrics?.[metric];
  if (metric === 'controls' && a != null && !b) return report(false, 'Missing');
  if (a == null || b == null) return report(null, 'Not measurable');
  // True before the edit, so the edit didn't do it. Often they pointed at a child
  // or a wrapper of what they meant.
  if (goal && ['equals', 'min', 'max'].includes(op) && metric !== 'clipped' && metAlready(rule, a)) return report(null, ALREADY);
  if (['color','background'].includes(metric) && colorNames.includes(value)) {
    const pass = isColor(b, value);
    return report(pass, (a === b ? b : a + ' → ' + b) + ' · goal ' + value);
  }
  if (metric === 'shadow') {
    const pass = op === 'changed' ? a !== b : b === 'none';
    return report(pass, b === 'none' ? 'None' : a === b ? 'Unchanged' : 'Changed, still there');
  }
  // Any increase isn't enough here: these two have a floor people rely on.
  if (op === 'larger' && metric === 'contrast') {
    const floor = after.metrics.fontSize >= 24 ? 3 : 4.5;
    return report(b > a && b >= floor, a + ' → ' + b + ' · ≥ ' + floor);
  }
  if (op === 'larger' && metric === 'touch' && after.viewport?.width < 600) return report(b > a && b >= 44, a + ' → ' + b + ' px · ≥ 44 px');
  const numeric = typeof b === 'number';
  const wanted = numeric ? Number(value) : value.toLowerCase();
  const pass = { same: a === b, changed: a !== b, smaller: b < a, larger: b > a,
    equals: b === wanted, min: b >= wanted, max: b <= wanted }[op];
  if (metric === 'layout') {
    const still = pass && (before.metrics.look == null || before.metrics.look === after.metrics.look);
    return report(still, still ? 'Unchanged' : 'Changed');
  }
  if (metric === 'controls') return report(pass, pass ? 'Unchanged' : 'Changed');
  const unit = px.has(metric) ? ' px' : '';
  const target = value ? ' · ' + ({ min: '≥ ', max: '≤ ', equals: 'goal ' }[op]) + value + unit : '';
  return report(pass, (a === b ? b + unit : a + ' → ' + b + unit) + target);
}

/**
 * Is what the reviewer pointed at gone? Counted by what it was (tag and words),
 * because a path can match the next card along once the first one is removed.
 * An emptied or renamed element that still takes up room is not gone.
 */
function gone(before, after) {
  if (!before?.found) return { status: 'manual', detail: 'Target unavailable' };
  const had = before.twins, left = after?.twins;
  if (!had?.length || !left) return { status: 'manual', detail: 'Not measurable' };
  const lost = had.length - left.length;
  if (!lost) return { status: 'failed', detail: after.found ? 'Still on the page' : 'Invisible, but still takes up space' };
  // The path, or the words, can match something else once the target has gone.
  const neighbour = after.found && (before.peers.includes(after.known) || (before.others || []).some(o => o.key.startsWith(after.known + '|')));
  if (after.found && after.own !== before.self && !neighbour) return { status: 'failed', detail: 'Changed, but still there' };
  if (lost < 0) return { status: 'manual', detail: 'More like it than before' };
  if (had.length === 1) return { status: 'passed', detail: 'Gone' };
  // One of several: the one that went has to be the one they pointed at.
  if (lost > 1) return { status: 'manual', detail: 'Gone, with ' + (lost - 1) + ' like it' };
  const here = list => list.filter(spot => spot === before.spot).length, others = had.filter(spot => spot !== before.spot);
  if (here(left) === here(had)) return { status: 'failed', detail: 'Another one like it went instead' };
  const sure = others.every(spot => left.includes(spot)) && here(left) === here(had) - 1;
  // Identical and side by side, any one of them is the one. Identical in separate places, it isn't clear.
  return sure && (here(had) === 1 || !before.depth) ? { status: 'passed', detail: 'Gone' } : { status: 'manual', detail: 'One of several like it is gone' };
}

function metAlready({ metric, op, value }, was) {
  if (colorNames.includes(value)) return isColor(was, value) === true;
  if (typeof was !== 'number') return was === value.toLowerCase();
  return op === 'equals' ? was === Number(value) : op === 'min' ? was >= Number(value) : was <= Number(value);
}

/** The widths where the target may be gone. Removed outright, that is all of them. */
export function expectsGone(plan, frame, index) {
  return !!plan?.checks.some(c => c.metric === 'visible' && (c.scope === 'recorded' || inScope(c, frame, index)));
}
export const inScope = (c, frame, i) => !!frame && (c.scope === 'both' ||
  (c.scope === 'recorded' ? i === 0 : c.scope === (frame.viewport.width < 600 ? 'mobile' : 'desktop')));

const kinds = { p: 'paragraph', a: 'link', button: 'button', li: 'list item', img: 'picture', video: 'video', label: 'label', span: 'label', h1: 'heading', h2: 'heading', h3: 'heading', h4: 'heading', h5: 'heading', h6: 'heading' };
const count = list => {
  const by = new Map();
  for (const { tag } of list) { const kind = kinds[tag] || 'element'; by.set(kind, (by.get(kind) || 0) + 1); }
  return [...by].map(([kind, n]) => n + ' ' + kind + (n > 1 ? 's' : '')).join(', ');
};
/**
 * Did the edit reach past the target? Only an element's own look counts: moving
 * down because the headline grew is expected. A change of shape on the target's
 * own siblings is one design decision; a change of colour isn't.
 */
export function elsewhere(before, after, plan) {
  const restyled = new Map(), gone = [], reworded = [], extra = [];
  let boxes = 0;
  const frames = before.frames || [];
  for (const [i, frame] of frames.entries()) {
    const next = after.frames?.[i];
    if (!frame?.others || !next?.others) continue;
    const now = new Map(next.others.map(o => [o.key, o])), had = new Set(frame.others.map(o => o.key));
    const lost = new Map(), added = new Map();
    const add = (map, o) => map.set(o.tag, [...(map.get(o.tag) || []), o]);
    for (const o of frame.others) {
      const same = now.get(o.key);
      if (!same) add(lost, o);
      else if (same.paint && o.paint && (same.paint !== o.paint || (same.shape !== o.shape && !o.sibling))) restyled.set(o.key, o);
    }
    for (const o of next.others) if (!had.has(o.key)) add(added, o);
    for (const [tag, list] of added) for (const o of list.slice(lost.get(tag)?.length || 0)) if (!extra.some(x => x.key === o.key)) extra.push(o);
    for (const [tag, list] of lost) {
      const swapped = Math.min(list.length, added.get(tag)?.length || 0);
      for (const [n, o] of list.entries()) {
        const into = n < swapped ? reworded : gone;
        if (!into.some(x => x.key === o.key)) into.push(o);
      }
    }
    // Boxes have no words to match by, so they are counted by look. A removal can
    // take boxes away with it, never bring a new look in.
    const leaving = expectsGone(plan, frame, i);
    const tally = list => (list || []).reduce((m, b) => { const look = [b.tag, b.paint, b.sibling && !leaving ? '' : b.shape].join(); return m.set(look, (m.get(look) || 0) + 1); }, new Map());
    const was = tally(frame.boxes), is = tally(next.boxes);
    const more = (x, y) => [...x].reduce((sum, [look, n]) => sum + Math.max(0, n - (y.get(look) || 0)), 0);
    boxes = Math.max(boxes, more(is, was), leaving ? 0 : more(was, is));
  }
  // Words inside the target, when the request wasn't about words.
  const [a, b] = [frames[0], after.frames?.[0]];
  const inside = a?.found && b?.found && a.content !== b.content && plan?.checks.length
    && !plan.checks.some(c => ['copy', 'text', 'characters', 'visible'].includes(c.metric));
  const parts = [inside && 'the words in it changed', gone.length && count(gone) + ' gone', reworded.length && count(reworded) + ' reworded',
    extra.length && count(extra) + ' added',
    restyled.size && count([...restyled.values()]) + ' restyled', boxes && boxes + (boxes > 1 ? ' boxes' : ' box') + ' changed'].filter(Boolean);
  return parts.length ? { label: REST, status: 'manual', detail: 'Also ' + parts.join(', ') } : null;
}
export const REST = 'Rest of the page';

export function evaluateIntent(plan, note, before, after, prior) {
  // Keep the first reference values on retries. A partial fix doesn't move
  // the goal, and a subsequent edit can't quietly undo an accepted guard.
  const original = prior?.intent?.reference || {};
  const reference = { ...original };
  const checks = [];
  for (const [i, frame] of (before.frames || []).entries()) {
    if (!frame || !after.frames?.[i]) continue;
    const width = frame.viewport.width;
    if (frame.found && frame.metrics && !reference[width] && !frame.wrongState && !frame.view?.why && (!frame.replay || frame.replay.complete))
      reference[width] = { found: frame.found, metrics: frame.metrics };
  }
  for (const c of plan.checks) {
    const mine = [];
    const indices = (after.frames || []).flatMap((frame,i) => inScope(c, frame, i) ? [i] : []);
    if (!indices.length) checks.push({ label: title(c,note), status: 'manual', detail: 'Viewport unavailable' });
    for (const i of indices) {
      const frame = after.frames[i], width = frame.viewport.width;
      // Wording and presence are compared with this attempt's own page.
      const base = c.metric === 'visible' ? before.frames?.[i] : reference[width] || before.frames?.[i];
      const check = test(c, base, frame, note, !prior || c.metric !== 'copy');
      if (c.scope === 'both') check.label += ' · ' + width + ' px';
      checks.push(check); mine.push(check);
      if (c.metric === 'height' && c.op !== 'larger' && base?.metrics?.controls) {
        checks.push(test(rule('controls','same',c.scope), base, frame, note));
        if (base.metrics.clipped === 0 && frame.metrics?.clipped)
          checks.push(test(rule('clipped','equals',c.scope,'0'), base, frame, note));
        if (width < 600 && base.metrics.touch != null)
          checks.push(test(rule('touch','min',c.scope,String(Math.min(44,base.metrics.touch))), base, frame, note));
      }
    }
    // Asked for on both sizes, and one already had it: the edit had only the other to do.
    if (mine.some(check => check.status === 'passed')) for (const check of mine) if (check.detail === ALREADY) check.status = 'passed';
  }
  return { plan, checks, reference, human: plan.human || !checks.length || checks.some(c => c.status === 'manual') };
}
