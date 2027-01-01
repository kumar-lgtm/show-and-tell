// The local runner stands in for GitHub, so a mistake in how it reads results
// would look like a passing build.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { GROUPS, NODE_MAJORS, TEST, WEBGL, newest, parseGroups, semgrepVerdict, summarize, testLimit } from '../scripts/ci-local.mjs';

const read = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('ci:local runs every group by default and refuses a group it does not know', () => {
  assert.deepEqual(parseGroups([]), GROUPS);
  assert.deepEqual(parseGroups(['--', '--only', 'security,node']), ['node', 'security']);
  for (const argv of [['--only'], ['--only', 'nodes'], ['--only', 'node,linux'], ['--fast']]) assert.throws(() => parseGroups(argv));
});

test('ci:local picks the newest installed version of a Node major by number', () => {
  assert.equal(newest(['v22.9.0', 'v22.22.0', 'v22.23.5', 'v24.1.0', '.DS_Store'], 22), 'v22.23.5');
  assert.equal(newest(['v20.1.0'], 22), null);
});

test('ci:local reads totals and failing names, and an unfinished run has no totals', () => {
  const log = '✔ one (1ms)\n✖ two (2.5ms)\nℹ tests 2\nℹ pass 1\nℹ fail 1\nℹ skipped 0\n\n✖ failing tests:\n\ntest at test/a.test.mjs:1:1\n✖ two (2.5ms)\n';
  assert.deepEqual(summarize(log), { tests: 2, pass: 1, fail: 1, skipped: 0, names: ['two'] });
  assert.equal(summarize('✔ one (1ms)\n').tests, null);
  assert.ok(TEST.includes('--test-reporter=spec'), 'Node 22 would write TAP to a log, which has no totals to read here');
});

test('ci:local blocks on a high-confidence error and on a scan that read nothing', () => {
  const finding = (severity, confidence) => ({ extra: { severity, metadata: { confidence } } });
  const paths = { scanned: ['a.js'] };
  assert.equal(semgrepVerdict({ paths, results: [finding('ERROR', 'LOW'), finding('WARNING', 'HIGH')] }).ok, true);
  assert.equal(semgrepVerdict({ paths, results: [finding('ERROR', 'HIGH')] }).ok, false);
  assert.equal(semgrepVerdict({ paths: { scanned: [] }, results: [] }).ok, false);
});

test('ci:local keeps the limit on simultaneous tests that pnpm test sets', () => {
  assert.deepEqual(testLimit("node --test --test-concurrency=4 'test/*.test.mjs'"), ['--test-concurrency=4']);
  assert.deepEqual(testLimit('node --test'), []);
});

test('ci:local uses the versions the workflows pin', () => {
  const runner = read('scripts/ci-local.mjs'), ci = read('.github/workflows/ci.yml'), scans = read('.github/workflows/codeql.yml');
  assert.ok(runner.includes(`'${ci.match(/playwright@([\d.]+)/)[1]}'`), 'Playwright');
  // A public copy of this repo scans with CodeQL and has no Semgrep to compare.
  if (scans.includes('semgrep==')) {
    assert.ok(runner.includes(`'${scans.match(/semgrep==([\d.]+)/)[1]}'`), 'Semgrep');
    assert.ok(runner.includes(scans.match(/ref: ([0-9a-f]{40})/)[1]), 'Semgrep rules');
  }
  assert.deepEqual([...NODE_MAJORS].sort(), ci.match(/node: \[(.+)\]/)[1].split(',').map(Number).sort());
  for (const f of WEBGL) assert.ok(existsSync(new URL('../' + f, import.meta.url)) && ci.includes(f), f);
});

test('ci:local started through a symlink still runs, and does not exit 0 having tested nothing', () => {
  const link = join(mkdtempSync(join(tmpdir(), 'ci-local-link-')), 'scripts');
  symlinkSync(fileURLToPath(new URL('../scripts', import.meta.url)), link);
  const run = spawnSync(process.execPath, [join(link, 'ci-local.mjs'), '--nonsense'], { encoding: 'utf8' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /FAILED/);
});
