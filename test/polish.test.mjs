// UX review round 5, polish, the parts that need no browser: the question
// notice's line (#2), the inbox footer's wording (#8), Agent activity's body
// (#15), colour swatches (#16), the Talk review's target line (#17), where a
// marker goes at the page margin (N15), and the CSS behind #4 to #7 and #3.
// test/polish-browser.test.mjs measures the same on the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { noticeText } from '../toolbar/replies.js';
import { sendSummary } from '../toolbar/review-tools.js';
import { activityHeader, bodyText } from '../toolbar/agent-work.js';
import { swatchKind } from '../toolbar/tweak-scale.js';
import { nearText } from '../toolbar/voice-context.js';
import { markerSpot, MARKER, baseCSS } from '../toolbar/ui.js';
import { css as native } from '../toolbar/native/style.js';

test('Inbox pairs each agent state with a distinct Bub pose and a readable label', () => {
  for (const [state, pose] of Object.entries({listening:'listening', working:'working', paused:'paused',
    'needs-input':'question', failed:'concerned', complete:'cheering', offline:'asleep'})) {
    for (const live of [true, false]) {
      const header = activityHeader({state}, live);
      assert.equal(header.pose, pose);
      assert.ok(header.label);
    }
  }
  assert.equal(activityHeader({state:'working', paused:true, queued:2}, true).label, 'Working · queue paused');
  assert.equal(activityHeader({state:'paused', queued:2}, true).label, 'Paused · 2 queued');
  assert.equal(activityHeader({state:'unknown'}, false).state, 'offline');
});

test('#2: the notice leads with the number, singular and plural', () => {
  assert.equal(noticeText(1), '1 question from the agent');
  assert.equal(noticeText(2), '2 questions from the agent');
  assert.equal(noticeText(12), '12 questions from the agent');
});

test('the inbox footer shows the scope of a manual send, with a quiet resend and no empty action', () => {
  assert.equal(sendSummary(), null);
  assert.deepEqual(sendSummary({n: 3, pages: 2}), {
    heading: '3 open notes', detail: '2 pages', label: 'Send again', facts: [],
  });
  assert.deepEqual(sendSummary({fresh: 2, n: 5, pages: 2}), {
    heading: '2 new notes', detail: '+ 3 open notes · 2 pages', label: 'Send 2', facts: [],
  });
  assert.equal(sendSummary({fresh: 1, n: 2}).detail, '+ 1 open note');
});

test('the live footer names the project and discloses write access and outstanding drafts', () => {
  assert.deepEqual(sendSummary({fresh: 3, n: 6, live: true, agent: 'Codex', project: 'demo', drafts: 2, tweaks: 1}), {
    heading: 'Codex · demo', detail: 'Can edit this project.', label: 'Send 3',
    facts: ['2 text edits will be saved first.', '1 tweak will be saved first.'],
  });
});

test('#15: a body that repeats the heading is dropped, whatever its case or punctuation', () => {
  assert.equal(bodyText('Changes ready', 'Changes ready.', 'complete'), '');
  assert.equal(bodyText('Changes ready', 'changes ready!', 'complete'), '');
  assert.equal(bodyText('Changes ready', '  Changes ready…  ', 'complete'), '');
  assert.equal(bodyText('Changes ready', 'Changes ready. Reload the preview to review them.', 'complete'), 'Reload the preview to review them.');
  assert.equal(bodyText('Agent working', 'Updating the title.', 'working'), 'Updating the title.');
  assert.equal(bodyText('Agent working', '', 'working'), '');
  // Listening's own status line, as before.
  assert.equal(bodyText('Agent listening', 'Listening for Send to agent.', 'listening'), '');
});

test('#16: None is slashed, a near-black swatch is ringed, the rest are plain', () => {
  assert.equal(swatchKind('rgba(0, 0, 0, 0)'), 'none');
  assert.equal(swatchKind('transparent'), 'none');
  assert.equal(swatchKind('rgb(27, 27, 27)'), 'dark');
  assert.equal(swatchKind('#1b1b1b'), 'dark');
  assert.equal(swatchKind('#000'), 'dark');
  assert.equal(swatchKind('rgba(255, 255, 255, 0.05)'), 'dark', 'a faint tint is dark on the dark panel');
  assert.equal(swatchKind('rgb(62, 99, 221)'), '');
  assert.equal(swatchKind('#fafaf8'), '');
  assert.equal(swatchKind('var(--brand)'), '');
});

test('#17: the target line says Near:, never a bare role', () => {
  assert.equal(nearText({ kind: 'element', context: { role: 'heading' } }), 'Near: heading');
  assert.equal(nearText({ kind: 'element', context: { role: 'button', heading: 'Starter' } }), 'Near: button, under “Starter”');
  assert.equal(nearText({ kind: 'element', context: { tag: 'p' } }), 'Near: p');
  assert.equal(nearText({ kind: 'element', context: {} }), '');
  assert.equal(nearText({ kind: 'region', context: { elements: [{ name: 'Starter' }, { name: 'Pro' }], more: 2 } }), 'Contains “Starter”, “Pro” and 2 more');
  assert.equal(nearText({ kind: 'element' }), '');
});

test('N15: at the page margin a marker goes above its element, never onto its first letters', () => {
  // The h1 at the 16px margin with a 26px "A3": it was pushed right onto "Pr".
  const s = markerSpot({ left: 16, top: 64 }, 26);
  assert.equal(s.x - 13, 16, 'its left edge on the element’s');
  assert.ok(s.y + MARKER / 2 <= 64 - 2, `wholly above: bottom ${s.y + MARKER / 2}`);
  // On a touch screen the target below the marker clears the element too.
  const touch = markerSpot({ left: 16, top: 64 }, MARKER, [], 0, 22);
  assert.ok(touch.y + 22 <= 64, `touch target bottom ${touch.y + 22}`);
  // With room on the left, as before: 3px into the corner, no further.
  const roomy = markerSpot({ left: 300, top: 200 });
  assert.equal(roomy.x + MARKER / 2, 303);
  assert.equal(roomy.y + MARKER / 2, 203);
  // At the very top there is no room above: it stays on the page.
  const top = markerSpot({ left: 16, top: 4 }, 26);
  assert.ok(top.y - MARKER / 2 >= 0 && top.x - 13 >= 0, JSON.stringify(top));
  // Two at the margin on one corner still step apart.
  const a = markerSpot({ left: 16, top: 151 }, 22), b = markerSpot({ left: 16, top: 151 }, 26, [a]);
  assert.ok(b.x - a.x >= (22 + 26) / 2, `${a.x} ${b.x}`);
});

test('#4: every shadow root draws the one focus ring', () => {
  // The shared rule also covers focusable custom elements.
  assert.match(baseCSS(), /\n:focus-visible \{ outline: 2px solid var\(--sk-focus\); outline-offset: 2px; \}/);
});

test('secondary labels use the native theme and the Exit hint clears the notice', () => {
  assert.match(native, /#sat-root\[data-sat-theme=light\] \{[^}]*--sat-soft: rgba\([^)]+,\.74\)/);
  assert.match(native, /\.sat-settings legend \{[^}]*color: var\(--sat-soft\)/);
  assert.match(native, /\.sat-tip span \{[^}]*color: var\(--sat-soft\)/);
  assert.match(native, /\.sat-tip \{[^}]*var\(--sk-tip-lift, 0px\)/);
});

test('native light and dark themes supply separate focus rings', () => {
  assert.match(native, /#sat-root \{[^}]*--sat-ring: #FFC72C/);
  assert.match(native, /#sat-root\[data-sat-theme=light\] \{[^}]*--sat-ring: #1D1A2F/);
  assert.match(native, /:focus-visible \{ outline: 2px solid var\(--sat-ring\)/);
});

test('side sheets go where they cover least of the working target', async () => {
  const { sheetSide } = await import('../toolbar/ui.js');
  const r = (left, right) => ({ left, right, width: right - left, top: 0, bottom: 10, height: 10 });
  assert.equal(sheetSide(384, null, 1280), 'right', 'nothing to avoid: the right');
  assert.equal(sheetSide(384, r(340, 460), 1280), 'right', 'words on the left: the right is clear');
  assert.equal(sheetSide(384, r(900, 1200), 1280), 'left', 'words under the right sheet: the left');
  assert.equal(sheetSide(384, r(320, 889), 1280), 'right', 'both sides overlap: the smaller overlap');
});
