// One verdict from the two independent reports: did the page stay healthy
// (compare), and did the requested thing happen (evaluateIntent)?
import { compare } from './live-check.js';
import { viewOf } from './view-browser.js';
import { evaluateIntent, elsewhere, REST } from './intent.js';

export const VIEW = 'View';

export function judge(plan, note, before, after, prior) {
  const intent = evaluateIntent(plan, note, before, after, prior);
  const { unchanged, stray, ...health } = compare(before, after, prior, plan, note);
  const proof = { ...health, intent };
  // A retry starts from the page the last attempt left, so what that attempt
  // disturbed looks original now. Keep it in view until someone accepts it.
  const earlier = prior?.intent?.checks?.find(check => check.label === REST);
  const carried = earlier && { ...earlier, detail: 'Last attempt: ' + earlier.detail.replace(/^Last attempt: /, '') };
  if (stray) {
    // Whatever was measured was on another screen, so no measurement is shown as met or missed.
    intent.checks = [{ label: VIEW, status: 'manual', detail: 'Not the view you marked' }, ...(carried ? [carried] : [])];
    intent.human = true;
    intent.reference = prior?.intent?.reference || {};
    for (const name of ['view', 'place']) if (prior?.[name]) proof[name] = prior[name];
    return proof;
  }
  const place = before.frames?.[0]?.place;
  if (place) proof.place = place;
  // The edit may have changed the words a retry would look for.
  const view = viewOf(after.frames?.find(frame => frame?.recorded));
  if (view) proof.view = view;
  const spread = elsewhere(before, after, plan) || carried;
  const miss = intent.checks.find(check => check.status === 'failed');
  // Both loads were sound and nothing moved: the measurement that missed says so.
  if ((proof.status === 'passed' || unchanged) && miss) {
    proof.status = 'failed';
    proof.summary = miss.label + ' · ' + (miss.goal || miss.detail) + '.';
  } else if (unchanged === 'target' && !intent.human && intent.plan.checks.filter(check => check.op !== 'same').every(check => ['shadow', 'visible'].includes(check.metric))) {
    // The picture changed, only not inside the target: a shadow is drawn around it,
    // and an identical neighbour can slide into the place of what was removed.
    proof.status = 'passed';
    proof.summary = 'Changed as asked. No new overflow or browser errors.';
  } else if (proof.status === 'passed' && intent.human) {
    proof.status = 'unavailable';
    proof.summary = intent.checks.length ? 'Please judge the rest of this request on the page.' : 'This request needs your judgment.';
  }
  // An old note, or one from a page the toolbar couldn't read: there is nothing
  // to tell its view from the first one, so a pass is for the reviewer to give.
  if (before.frames?.some(frame => frame?.recorded && frame.view?.unknown)) {
    intent.checks.push({ label: VIEW, status: 'manual', detail: 'Not recorded with this note' });
    if (proof.status === 'passed') {
      proof.status = 'unavailable';
      proof.summary = 'Changed as asked on the page’s first view. Check it is the one you marked.';
    }
  }
  // Something else changed too. Never a failure: a shared style can be the right
  // place for the fix. But it isn't what was asked, so it isn't closed unseen.
  if (spread) {
    intent.checks.push(spread);
    if (proof.status === 'passed') {
      proof.status = 'unavailable';
      proof.summary = spread.detail + '. Check that you want that.';
    }
  }
  return proof;
}
