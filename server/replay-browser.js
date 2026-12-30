import { cleanReplay, replayControls, stepLabel } from './replay.js';

// Match in the page again immediately before activation. A note can supply
// only a bounded list of opaque keys and expected booleans. No raw events.
async function activate(controls, step) {
  let match;
  for (let i = 0; i < 10; i++) {
    const candidates = controls.matches(step);
    if (candidates.length > 1) return 'ambiguous';
    if (candidates.length === 1) { match = candidates[0]; break; }
    await new Promise(resolve => setTimeout(resolve, 60));
  }
  if (!match) return 'missing';
  if (match.state() === step.on) return 'already';
  const { el } = match;
  el.scrollIntoView({ block: 'center', behavior: 'instant' });
  const r = el.getBoundingClientRect();
  const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  if (!hit || !el.contains(hit) || typeof el.click !== 'function') return 'covered';
  el.click();
  for (let i = 0; i < 12; i++) {
    await new Promise(resolve => setTimeout(resolve, 65));
    // A re-render may have replaced the activated node.
    if (step.kind === 'open' || el.isConnected) {
      if (match.state() === step.on) return 'replayed';
    } else {
      const next = controls.matches(step);
      if (next.length === 1 && next[0].state() === step.on) return 'replayed';
    }
  }
  return 'unchanged';
}

export async function restoreSteps(page, raw, url, blocked) {
  const path = cleanReplay(raw);
  if (!path) return;
  const steps = path.steps.map(step => ({ label: stepLabel(step), status: 'skipped' }));
  const result = { steps, complete: false };
  if (path.incomplete) return result;
  for (const [i, step] of path.steps.entries()) {
    if (page.url() !== url) { steps[i].status = 'navigation'; return result; }
    // Chromium evaluates only this shipped function and the cleaned step.
    const code = '(' + activate.toString() + ')((' + replayControls.toString() + ')(), ' + JSON.stringify(step) + ')';
    const status = await page.evaluate(code).catch(() => 'interrupted');
    steps[i].status = blocked() ? 'blocked' : page.url() !== url ? 'navigation' : status;
    if (!['already', 'replayed'].includes(steps[i].status)) return result;
  }
  await page.waitForTimeout(150);
  result.complete = page.url() === url && !blocked();
  if (!result.complete) steps.at(-1).status = 'interrupted';
  return result;
}

export function replayIssue(replay) {
  if (!replay || replay.complete) return;
  const index = replay.steps.findIndex(step => !['already', 'replayed'].includes(step.status));
  if (index < 0) return 'The recorded path is incomplete. Reopen the page and capture a shorter path.';
  const step = replay.steps[index];
  const reason = { blocked: 'a request was blocked', navigation: 'the page changed', ambiguous: 'more than one control matched',
    missing: 'control missing', covered: 'control covered', unchanged: 'state did not change' }[step.status] || 'replay interrupted';
  return 'Step ' + (index + 1) + ' · ' + step.label + ' — ' + reason + '.';
}
