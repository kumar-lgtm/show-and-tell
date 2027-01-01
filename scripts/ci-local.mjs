#!/usr/bin/env node
// The tests and scans from .github/workflows, run on this computer. It never
// commits, pushes or publishes.
//
//   pnpm ci:local                        everything
//   pnpm ci:local --only node            one group: node, browser or security
//   pnpm ci:local --only node,security   several
//
// Each step writes a full log. The terminal gets one line per step and the
// names of failing tests. Exit code 1 means at least one step failed.
//
// What this can't cover: Linux and CodeQL. The workflow also runs on Ubuntu, so
// a change to paths, processes or file watching still deserves a Linux run
// somewhere. Code is scanned with Semgrep's community rules, not CodeQL.
import { spawn, execFileSync } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const GROUPS = ['node', 'browser', 'security'];
export const NODE_MAJORS = [24, 22];           // same as the workflow's matrix
const PLAYWRIGHT = '1.60.0';                   // pinned in ci.yml
const SEMGREP = '1.190.0';                     // pinned in codeql.yml
const SEMGREP_RULES = 'bcee624f7732fd29d7fea9a3256a4aa9d3a9bbe3';
// Software or shared GPU rendering: these get the machine to themselves.
export const WEBGL = ['test/game-browser.test.mjs', 'test/three-browser.test.mjs'];

// Node 22 writes TAP when its output is not a terminal, and summarize() reads spec.
export const TEST = ['--test', '--no-warnings', '--test-reporter=spec'];

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function parseGroups(argv) {
  const i = argv.indexOf('--only');
  const unknownFlag = argv.find((a, n) => a !== '--' && a !== '--only' && !(i >= 0 && n === i + 1));
  if (unknownFlag) throw new Error(`unknown argument ${unknownFlag}`);
  if (i < 0) return [...GROUPS];
  const picked = (argv[i + 1] || '').split(',').filter(Boolean);
  const bad = picked.filter(g => !GROUPS.includes(g));
  if (!picked.length || bad.length) throw new Error(`--only takes ${GROUPS.join(', ')}${bad.length ? `; got ${bad.join(', ')}` : ''}`);
  return GROUPS.filter(g => picked.includes(g));
}

/** Newest installed version of one Node major, from folders named v22.1.0. */
export function newest(names, major) {
  const parts = v => v.slice(1).split('.').map(Number);
  return names.filter(n => new RegExp(`^v${major}\\.\\d+\\.\\d+$`).test(n))
    .sort((a, b) => { const [x, y] = [parts(a), parts(b)]; return y[1] - x[1] || y[2] - x[2]; })[0] || null;
}

/** The limit `pnpm test` sets on tests running at once, so this run is no harder on them. */
export const testLimit = script => script.match(/--test-concurrency=\d+/g)?.slice(0, 1) || [];

function findNode(major) {
  if (process.env[`NODE_${major}`]) return process.env[`NODE_${major}`];
  if (process.versions.node.split('.')[0] === String(major)) return process.execPath;
  const roots = [
    [process.env.NVM_DIR ? join(process.env.NVM_DIR, 'versions/node') : join(homedir(), '.nvm/versions/node'), 'bin/node'],
    [join(process.env.FNM_DIR || join(homedir(), '.local/share/fnm'), 'node-versions'), 'installation/bin/node'],
    [join(homedir(), 'Library/Application Support/fnm/node-versions'), 'installation/bin/node'],
  ];
  for (const [root, bin] of roots) {
    const v = existsSync(root) && newest(readdirSync(root), major);
    if (v && existsSync(join(root, v, bin))) return join(root, v, bin);
  }
  throw new Error(`Node ${major} is not installed. Install it with nvm or fnm, or set NODE_${major} to its path.`);
}

/** Totals and failing names from node:test's spec output. Null totals: it never finished. */
export function summarize(log) {
  const count = k => { const m = [...log.matchAll(new RegExp(`^ℹ ${k} (\\d+)`, 'gm'))].pop(); return m ? Number(m[1]) : null; };
  const failed = log.split(/^✖ failing tests:/m)[1] || '';
  return { tests: count('tests'), pass: count('pass'), fail: count('fail'), skipped: count('skipped'),
    names: [...new Set([...failed.matchAll(/^✖ (.+?)(?: \([\d.]+ms\))?$/gm)].map(m => m[1]))] };
}

/** The workflow's rule: files were scanned, and no error-level, high-confidence finding. */
export function semgrepVerdict(report) {
  const scanned = report.paths?.scanned?.length || 0;
  const blocking = (report.results || []).filter(r => r.extra?.severity === 'ERROR' && r.extra?.metadata?.confidence === 'HIGH');
  return { scanned, blocking, ok: scanned > 0 && !blocking.length };
}

async function main() {
  const groups = parseGroups(process.argv.slice(2));
  const logs = mkdtempSync(join(tmpdir(), 'show-and-tell-ci-'));
  const cache = join(process.platform === 'darwin' ? join(homedir(), 'Library/Caches') : process.env.XDG_CACHE_HOME || join(homedir(), '.cache'), 'show-and-tell-ci');
  // Start from the settings a fresh runner has, not this person's review setup.
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith('SHOW_AND_TELL_') && k !== 'NODE_OPTIONS'));
  const failures = [];

  const run = (label, cmd, args, { extra = {}, cwd = repo, tests = false } = {}) => new Promise(done => {
    const file = join(logs, label.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '.log');
    const out = createWriteStream(file), started = Date.now();
    const child = spawn(cmd, args, { cwd, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(out, { end: false }); child.stderr.pipe(out, { end: false });
    let spawnError = null;
    child.once('error', e => { spawnError = e; });
    child.once('close', code => out.end(() => {
      const log = readFileSync(file, 'utf8'), secs = Math.round((Date.now() - started) / 1000);
      const s = tests ? summarize(log) : null;
      // A runner that exits 0 without reporting any test has not tested anything.
      const ok = !spawnError && code === 0 && (!tests || s.tests > 0);
      console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}  ${secs}s${s?.tests != null ? `  ${s.pass} passed, ${s.fail} failed, ${s.skipped} skipped` : ''}`);
      if (!ok) {
        failures.push(label);
        if (spawnError) console.log(`      ${spawnError.message}`);
        for (const n of s?.names.slice(0, 20) || []) console.log(`      ✖ ${n}`);
        if (!s?.names.length) console.log(log.trimEnd().split('\n').slice(-12).map(l => `      ${l}`).join('\n'));
        console.log(`      log: ${file}`);
      }
      done({ ok, log });
    }));
  });
  const must = async (...a) => { const r = await run(...a); if (!r.ok) throw new Error(`stopped: ${a[0]} failed`); return r; };
  const need = (bin, why) => { try { execFileSync('/usr/bin/env', ['which', bin], { stdio: 'ignore' }); } catch { throw new Error(`${bin} is not installed (${why}).`); } };

  if (groups.some(g => g !== 'security')) { need('rg', 'the source search uses it'); need('ffmpeg', 'the film checks use it'); }
  const nodes = groups.includes('node') ? NODE_MAJORS.map(m => [m, findNode(m)]) : [];
  // GitHub tested a clean copy of one commit. This tests the folder as it is, so say when they differ.
  const git = (...a) => execFileSync('git', a, { cwd: repo, encoding: 'utf8' }).trim();
  const subject = `${git('rev-parse', '--short', 'HEAD')}${git('status', '--porcelain') ? ' plus uncommitted changes' : ''}`;
  console.log(`Local CI on ${subject}: ${groups.join(', ')}. Logs: ${logs}`);

  // CI tells pnpm nobody is there to answer when it has to rebuild node_modules. Tests don't get it.
  await must('Install', 'pnpm', ['install', '--frozen-lockfile'], { extra: { CI: 'true' } });
  await must('Build', 'pnpm', ['build']);
  await must('Shipped bundle matches its source', 'git', ['diff', '--exit-code', '--stat', '--', 'dist']);

  const security = async () => {
    const rules = join(cache, `semgrep-rules-${SEMGREP_RULES}`);
    if (!existsSync(join(rules, '.complete'))) {
      mkdirSync(rules, { recursive: true });
      const g = (...a) => must(`Semgrep rules, ${a[0]}`, 'git', ['-C', rules, ...a]);
      await g('init', '-q');
      await g('fetch', '-q', '--depth', '1', 'https://github.com/semgrep/semgrep-rules.git', SEMGREP_RULES);
      await g('checkout', '-q', '--force', SEMGREP_RULES);
      writeFileSync(join(rules, '.complete'), '');
    }
    const json = join(logs, 'semgrep.json');
    const scan = await run('Security scan', 'uvx', ['--from', `semgrep==${SEMGREP}`, 'semgrep', 'scan', '--metrics=off', '--disable-version-check',
      '--strict', '--timeout=30', '--config', join(rules, 'javascript'), '--config', join(rules, 'typescript'),
      '--config', join(rules, 'yaml/github-actions/security'), '--exclude=dist', '--json', '--output', json]);
    if (scan.ok) {
      const v = semgrepVerdict(JSON.parse(readFileSync(json, 'utf8')));
      console.log(`${v.ok ? 'PASS' : 'FAIL'}  Security findings  ${v.scanned} files scanned, ${v.blocking.length} blocking`);
      for (const r of v.blocking) console.log(`      ✖ ${r.path}:${r.start.line} ${r.check_id}`);
      if (!v.ok) failures.push('Security findings');
    }
    // The review on GitHub looks at newly added packages. This looks at all of them.
    await run('Known vulnerabilities in packages', 'pnpm', ['audit', '--audit-level', 'moderate']);
  };
  // One Node version at a time: some tests bind fixed ports.
  const node = async () => {
    const files = readdirSync(join(repo, 'test')).filter(f => f.endsWith('.test.mjs')).map(f => `test/${f}`);
    const limit = testLimit(JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8')).scripts.test);
    for (const [major, bin] of nodes) await run(`Tests on Node ${major}`, bin, [...TEST, ...limit, ...files],
      { tests: true, extra: { PATH: `${dirname(bin)}:${env.PATH}` } });
  };
  const browser = async () => {
    let pw = process.env.SHOW_AND_TELL_PLAYWRIGHT;
    if (!pw) {
      const dir = join(cache, `playwright-${PLAYWRIGHT}`);
      mkdirSync(dir, { recursive: true });
      if (!existsSync(join(dir, 'node_modules/playwright'))) {
        writeFileSync(join(dir, 'package.json'), '{"private":true}');
        writeFileSync(join(dir, 'pnpm-workspace.yaml'), '');
        await must('Install Playwright', 'pnpm', ['--dir', dir, 'add', '--ignore-scripts', '--save-exact', `playwright@${PLAYWRIGHT}`]);
      }
      await must('Install Chromium', join(dir, 'node_modules/.bin/playwright'), ['install', 'chromium']);
      pw = join(dir, 'node_modules/playwright');
    }
    const all = readdirSync(join(repo, 'test')).filter(f => f.endsWith('browser.test.mjs')).map(f => `test/${f}`);
    const extra = { SHOW_AND_TELL_BROWSER_TESTS: '1', SHOW_AND_TELL_PLAYWRIGHT: pw };
    const suite = (label, n, files) => run(label, process.execPath, [...TEST, `--test-concurrency=${n}`, ...files], { tests: true, extra });
    await suite('Toolbar in Chromium', 3, all.filter(f => !WEBGL.includes(f)));
    await suite('3D and games in Chromium', 1, all.filter(f => WEBGL.includes(f)));
  };

  // Scanning is separate from the tests, so it runs alongside them. The browser
  // tests are sensitive to timing and wait for the Node suites to finish.
  const settle = p => p.catch(e => { failures.push(e.message); console.log(`FAIL  ${e.message}`); });
  await Promise.all([
    groups.includes('security') && settle(security()),
    (async () => { if (groups.includes('node')) await settle(node()); if (groups.includes('browser')) await settle(browser()); })(),
  ]);
  console.log(failures.length ? `\nFAILED: ${[...new Set(failures)].join('; ')}` : `\nPASSED: ${groups.join(', ')} on ${process.platform}, for ${subject}. Not covered: Linux, CodeQL.`);
  process.exitCode = failures.length ? 1 : 0;
}

// Compare real paths. Through a symlink the plain paths differ, and the script would exit 0 having done nothing.
const real = path => realpathSync.native(path);
if (process.argv[1] && real(process.argv[1]) === real(fileURLToPath(import.meta.url))) {
  main().catch(e => { console.error(`\nFAILED: ${e.message}`); process.exitCode = 1; });
}
