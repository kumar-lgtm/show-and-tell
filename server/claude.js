// Editing and planning sessions with the signed-in Claude Code CLI.
//
// --restricted is the boundary: no shell and no web tools, file tools confined
// to the project folder, no user or project settings, and no writes to settings
// or git files. The note text is untrusted, so there is nothing here it could
// talk the agent into running. The browser check is ours (live-check.js).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { UsageError } from '../bin/lib.mjs';
import { editPrompt, consultPrompt, planPrompt, editResult, failed, runProcess,
  knownConsult, badConsult, timedOutMessage } from './worker.js';
import { claudeUsage, reportUsage } from './provider-usage.js';

const schema = readFileSync(new URL('./live-result.json', import.meta.url), 'utf8');
const executable = () => process.env.SHOW_AND_TELL_CLAUDE || 'claude';
const RESTRICTED_SINCE = [2, 1, 248];

const secret = ['.env', '.env.*', '.envrc', '.dev.vars*', '.npmrc', '.netrc', '*.pem', '*.key', '*.p12', '*.pfx', 'id_rsa*', 'id_ed25519*', '*credentials*.json', '*service-account*.json', '*service_account*.json'].map(f => '**/' + f);
const settingsWith = (...more) => JSON.stringify({
  disableAllHooks: true,
  permissions: { deny: [...secret, '**/.github/**'].map(p => `Edit(${p})`).concat(secret.map(p => `Read(${p})`), more) },
});
export const settings = settingsWith();

/**
 * The environment without the session that started us. Show and tell is often
 * started from inside Claude Code: its session id, messaging socket and token
 * must not reach the worker. How the person signs in (ANTHROPIC_*,
 * CLAUDE_CONFIG_DIR, CLAUDE_CODE_USE_*, CLAUDE_CODE_OAUTH_TOKEN) stays theirs.
 */
export function workerEnv(env = process.env) {
  const session = /^(CLAUDECODE|CLAUDE_PID|CLAUDE_EFFORT|AI_AGENT|CLAUDE_CODE_(SESSION|CHILD|BRIDGE|MESSAGING|REMOTE|ENTRYPOINT|EXECPATH|STARTER)\w*)$/;
  return Object.fromEntries(Object.entries(env).filter(([key]) => !session.test(key)));
}

/** Throws when the CLI can't do this safely. Returns who pays, for the start-up line. */
export function checkClaude() {
  const ask = args => spawnSync(executable(), args, { encoding: 'utf8', timeout: 15000, env: workerEnv(), stdio: ['ignore', 'pipe', 'ignore'] });
  const version = ask(['--version']);
  if (version.error?.code === 'ENOENT') throw new UsageError('Install Claude Code to use --agent claude.');
  const found = /(\d+)\.(\d+)\.(\d+)/.exec(version.stdout || '')?.slice(1).map(Number);
  const older = !found || (found[0] - RESTRICTED_SINCE[0] || found[1] - RESTRICTED_SINCE[1] || found[2] - RESTRICTED_SINCE[2]) < 0;
  if (older) throw new UsageError(`Update Claude Code to ${RESTRICTED_SINCE.join('.')} or later with claude update. Live edits need its restricted mode.`);
  const auth = ask(['auth', 'status']);
  if (auth.status !== 0) throw new UsageError('Sign in to Claude Code with claude auth login, then restart.');
  let info = {};
  try { info = JSON.parse(auth.stdout); } catch {}
  if (info.authMethod === 'claude.ai') return 'your Claude' + (/^\w+$/.test(info.subscriptionType) ? ' ' + info.subscriptionType : '') + ' plan';
  return /^api_key/.test(info.authMethod) ? 'an Anthropic API key, billed per use' : 'your Claude Code sign-in';
}

// `consult` ('explain', 'critique' or 'propose') answers with a plan and has
// tools to read files only. `onUsage` hears once what Claude reported using.
export async function runClaude({ src, origin, feedback, signal, medium, builds, pictures = [], timeout = 15 * 60_000, onUsage, consult }) {
  if (!knownConsult(consult)) return badConsult();
  // The note's pictures sit in the notes store: readable for this run, never writable.
  const folder = pictures.length ? dirname(pictures[0]) : '';
  const input = consult ? consultPrompt({ origin, feedback, consult }) : editPrompt({ origin, feedback, checks: 'source', medium, builds });
  const access = consult ? ['--tools', 'Read,Glob,Grep', '--permission-mode', 'default']
    : ['--tools', 'Read,Edit,Write,Glob,Grep', '--permission-mode', 'acceptEdits'];
  const deny = [...(folder ? [`Edit(/${folder}/**)`] : []), ...(consult ? ['Edit', 'Write', 'NotebookEdit', 'Bash'] : [])];
  const { value, problem } = await execute({ cwd: src, input, signal, timeout, schema, deny, onUsage, consult,
    args: [...access, ...(folder ? ['--add-dir', folder] : [])] });
  return problem ? failed(problem) : editResult(value, consult) || failed('No usable result from Claude. Check the preview before retrying.');
}

// A separate pre-edit interpretation in an empty folder with no tools at all.
export async function planWithClaude({ request, target, medium, schema, signal, onUsage }) {
  return structuredClaude({input:planPrompt(request,target,medium),schema,signal,onUsage});
}
export async function structuredClaude({input,schema,signal,onUsage}) {
  const cwd = mkdtempSync(join(tmpdir(), 'show-and-tell-claude-'));
  try {
    const { value } = await execute({ cwd, input, signal, timeout: 45000,
      schema: JSON.stringify(schema), args: ['--tools', ''], onUsage });
    return value;
  } finally { rmSync(cwd, { recursive: true, force: true }); }
}

async function execute({ cwd, input, signal, timeout, schema, args, deny = [], onUsage, consult }) {
  if (signal.aborted) return { problem: 'Stopped.' };
  const { code, timedOut, output } = await runProcess({ command: executable(), cwd, input, signal, timeout, env: workerEnv(), read: 1 << 20,
    args: ['--print', '--restricted', '--strict-mcp-config', '--disable-slash-commands', '--no-session-persistence', '--no-chrome',
      '--permission-prompts', 'none', '--settings', settingsWith(...deny), '--output-format', 'json', '--json-schema', schema, ...args] });
  let result;
  try { result = JSON.parse(output); } catch {}
  reportUsage(onUsage, claudeUsage(result)); // a run that failed was still used
  if (timedOut) return { problem: timedOutMessage(consult) };
  if (code !== 0 || !result || result.is_error) return { problem: 'Claude stopped. Check your sign-in, usage limits and local changes before retrying.' };
  const value = result.structured_output;
  return value && JSON.stringify(value).length <= 16384 ? { value } : {};
}
