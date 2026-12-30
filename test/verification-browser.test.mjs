// The verifier's accuracy, as a gate: real Chromium over notes with edits that
// do what was asked and edits that don't (test/fixtures/verification). The
// plans are saved answers from a real planning pass, so this needs no account.
// After changing the planner's prompt, refresh them:
//   node scripts/eval-verification.mjs --plan claude [--set held|reviewed]
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const skip = !process.env.SHOW_AND_TELL_BROWSER_TESTS;
const least = { tuned: 19, held: 11, reviewed: 25 };
for (const set of Object.keys(least)) test(`verification accuracy: ${set} notes`, { skip, timeout: 150000 }, async () => {
  const { evaluate, score } = await import('../scripts/eval-verification.mjs');
  const saved = JSON.parse(readFileSync(new URL('./fixtures/verification/plans.json', import.meta.url), 'utf8'));
  const { rows } = await evaluate({ saved, set, parallel: 3 });
  const list = (kind, status) => rows.filter(r => (r.kind === 'good') === kind && r.status === status && !r.human).map(r => r.id + ' ' + r.kind + ': ' + r.summary);
  assert.deepEqual(list(false, 'passed'), [], 'a bad edit was accepted');
  assert.deepEqual(list(true, 'failed'), [], 'a correct edit was rejected');
  assert.ok(score(rows).goodPassed >= least[set], JSON.stringify(score(rows)));
});
