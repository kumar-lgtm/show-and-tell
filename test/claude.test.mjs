// The Claude Code adapter against a stand-in CLI: what it is allowed to do,
// what it inherits, and which answers count.
import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { STORE, ORIGIN, cleanup } from './_seed.mjs';
import { checkClaude, runClaude, planWithClaude, workerEnv } from '../server/claude.js';
import { provider } from '../server/providers.js';
import { planIntent, isColor } from '../server/intent.js';

after(() => cleanup());
const file = join(STORE, 'fake-claude'), seen = join(STORE, 'seen.json'), src = join(STORE, 'app');
mkdirSync(src, { recursive: true });
process.env.SHOW_AND_TELL_CLAUDE = file;
const cli = body => writeFileSync(file, `#!/usr/bin/env node\nconst fs = require('node:fs'), args = process.argv.slice(2);\n${body}`, { mode: 0o755 });
const answering = (output, code = 0) => cli(`fs.writeFileSync(${JSON.stringify(seen)}, JSON.stringify({ args, cwd: process.cwd(), env: Object.keys(process.env), input: fs.readFileSync(0, 'utf8') }));
process.stdout.write(${JSON.stringify(typeof output === 'string' ? output : JSON.stringify(output))}); process.exitCode = ${code};`);
const good = { action: 'resolve', message: 'Bigger headline.', verification: 'Read the rule back.' };
const run = (extra = {}) => runClaude({ src, origin: ORIGIN, feedback: 'SECRET-NOTE-TEXT', signal: new AbortController().signal, ...extra });
const last = () => JSON.parse(readFileSync(seen, 'utf8'));
beforeEach(() => answering({ is_error: false, structured_output: good }));

test('an edit runs restricted: file tools in the project only, no shell, no secrets, note text on stdin', async () => {
  assert.deepEqual(await run(), good);
  const { args, cwd, input } = last();
  const value = flag => args[args.indexOf(flag) + 1];
  for (const flag of ['--restricted', '--strict-mcp-config', '--no-session-persistence', '--disable-slash-commands', '--no-chrome']) assert.ok(args.includes(flag), flag);
  assert.equal(value('--tools'), 'Read,Edit,Write,Glob,Grep');
  assert.equal(value('--permission-prompts'), 'none');
  assert.ok(!args.some(a => /bypass|dangerously|--add-dir|Bash/.test(a)));
  const { disableAllHooks, permissions } = JSON.parse(value('--settings'));
  assert.equal(disableAllHooks, true);
  for (const rule of ['Read(**/.env)', 'Read(**/.env.*)', 'Edit(**/.env)', 'Edit(**/.github/**)']) assert.ok(permissions.deny.includes(rule), rule);
  assert.ok(cwd.endsWith('/app'));
  assert.match(input, /SECRET-NOTE-TEXT/);
  assert.match(input, /no shell and no browser/);
  assert.doesNotMatch(args.join(' '), /SECRET-NOTE-TEXT/);
});

test('planning has no tools and no project', async () => {
  answering({ is_error: false, structured_output: { checks: [], human: true } });
  const plan = await planWithClaude({ request: 'Make it nicer', schema: { type: 'object' }, signal: new AbortController().signal });
  assert.deepEqual(plan, { checks: [], human: true });
  const { args, cwd } = last();
  assert.equal(args[args.indexOf('--tools') + 1], '');
  assert.match(cwd, /show-and-tell-claude-/);
});

test('the session that started the server is not passed on, the sign-in is', async () => {
  const env = workerEnv({ PATH: 'x', CLAUDECODE: '1', CLAUDE_CODE_MESSAGING_TOKEN: 't', CLAUDE_CODE_MESSAGING_SOCKET: 's', CLAUDE_CODE_SESSION_ID: 'i',
    CLAUDE_CODE_CHILD_SESSION: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CODE_OAUTH_TOKEN: 'o', ANTHROPIC_API_KEY: 'k', CLAUDE_CONFIG_DIR: 'd' });
  assert.deepEqual(Object.keys(env), ['PATH', 'CLAUDE_CODE_USE_BEDROCK', 'CLAUDE_CODE_OAUTH_TOKEN', 'ANTHROPIC_API_KEY', 'CLAUDE_CONFIG_DIR']);
  process.env.CLAUDE_CODE_MESSAGING_TOKEN = 'parent';
  try { await run(); assert.ok(!last().env.includes('CLAUDE_CODE_MESSAGING_TOKEN')); }
  finally { delete process.env.CLAUDE_CODE_MESSAGING_TOKEN; }
});

test('an error, an unusable answer, a timeout or a stop leaves the note open and leaks nothing', async () => {
  for (const [output, code] of [[{ is_error: true, result: 'private output', structured_output: good }, 0], ['private output', 1], ['', 0],
    [{ is_error: false, result: 'private output' }, 0], [{ is_error: false, structured_output: { ...good, action: 'deploy' } }, 0], [{ is_error: false, structured_output: { ...good, message: ' ' } }, 0]]) {
    answering(output, code);
    const result = await run();
    assert.equal(result.action, 'blocked', JSON.stringify(output));
    assert.doesNotMatch(result.message, /private/);
  }
  cli(`setInterval(() => {}, 1000);`);
  assert.match((await run({ timeout: 300 })).message, /Timed out/);
  const stop = new AbortController();
  setTimeout(() => stop.abort(), 200);
  assert.equal((await run({ signal: stop.signal })).action, 'blocked');
  assert.equal((await run({ signal: AbortSignal.abort() })).message, 'Stopped.');
});

test('start-up asks for a CLI that can be restricted and a sign-in, and says who pays', () => {
  const as = (version, auth, code = 0) => cli(`if (args[0] === '--version') console.log(${JSON.stringify(version)}); else { console.log(${JSON.stringify(JSON.stringify(auth))}); process.exitCode = ${code}; }`);
  as('2.1.247 (Claude Code)', {}); assert.throws(checkClaude, /Update Claude Code to 2\.1\.248/);
  as('1.9.999 (Claude Code)', {}); assert.throws(checkClaude, /Update/);
  as('2.1.248 (Claude Code)', { authMethod: 'none' }, 1); assert.throws(checkClaude, /claude auth login/);
  as('2.2.0 (Claude Code)', { authMethod: 'claude.ai', subscriptionType: 'max', email: 'someone@example.com' }); assert.equal(checkClaude(), 'your Claude max plan');
  as('3.0.0 (Claude Code)', { authMethod: 'api_key' }); assert.match(checkClaude(), /API key, billed per use/);
  process.env.SHOW_AND_TELL_CLAUDE = join(STORE, 'missing');
  try { assert.throws(checkClaude, /Install Claude Code/); } finally { process.env.SHOW_AND_TELL_CLAUDE = file; }
  assert.equal(provider('claude').label, 'Claude');
});

test('a colour word is a family, and wording, removal and counts must come from the request', async () => {
  for (const [hex, name, yes] of [['#1d4ed8', 'blue', true], ['#0000ff', 'blue', true], ['#b91c1c', 'blue', false], ['#dc2626', 'red', true], ['#d97706', 'red', false],
    ['#111827', 'black', true], ['#000066', 'black', null], ['#fecaca', 'red', null], ['#dbeafe', 'blue', null], ['#fafafa', 'white', true], ['#9ca3af', 'gray', true], ['#16a34a', 'green', true], ['#1d243380', 'blue', null]]) assert.equal(isColor(hex, name), yes, hex + ' ' + name);
  const plan = (comment, check) => planIntent({ comment }, async () => ({ human: false, checks: [{ scope: 'recorded', op: 'equals', value: '', ...check }] }));
  const kept = async (comment, check) => (await plan(comment, check)).checks.length > 0;
  assert.ok(await kept('Say "Start for free"', { metric: 'copy', value: 'Start for free' }));
  assert.ok(!await kept('Say something friendlier', { metric: 'copy', value: 'Start for free' }));
  assert.ok(await kept('Hide this on phones', { metric: 'visible', scope: 'mobile', value: 'no' }));
  assert.ok(!await kept('Make this smaller', { metric: 'visible', value: 'no' }));
  assert.ok(await kept('Keep it on one line', { metric: 'lines', value: '1' }));
  assert.ok(!await kept('This wraps badly', { metric: 'lines', value: '1' }));
  assert.ok(await kept('Square off the corners', { metric: 'radius', value: '0' }));
  assert.ok(!await kept('Tidy the corners', { metric: 'radius', value: '0' }));
});

test('a helper that outlives the CLI and holds its output cannot hold up the queue', { timeout: 15000 }, async () => {
  cli(`require('node:child_process').spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'inherit' });
fs.writeSync(1, ${JSON.stringify(JSON.stringify({ is_error: false, structured_output: good }))}); process.exit(0);`);
  const started = Date.now();
  assert.deepEqual(await run(), good);
  assert.ok(Date.now() - started < 8000);
});
