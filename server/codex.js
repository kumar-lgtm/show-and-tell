// Ephemeral editing and read-only planning sessions with the Codex CLI. The
// CLI owns credentials and the sandbox.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError } from '../bin/lib.mjs';
import { editPrompt, consultPrompt, planPrompt, editResult, failed, runProcess,
  knownConsult, badConsult, timedOutMessage } from './worker.js';
import { codexUsage, reportUsage } from './provider-usage.js';
import { readPlainFile } from './plain-file.js';

const schema = fileURLToPath(new URL('./live-result.json', import.meta.url));
const executable = () => process.env.SHOW_AND_TELL_CODEX || 'codex';

export function checkCodex() {
  const result = spawnSync(executable(), ['login', 'status'], { stdio: 'ignore', timeout: 10000 });
  if (result.error?.code === 'ENOENT') throw new UsageError('Install the Codex CLI to use --agent codex.');
  if (result.status !== 0) throw new UsageError('Check your Codex CLI connection with codex login status, then restart.');
}

// `consult` ('explain', 'critique' or 'propose') answers with a plan from a
// read-only sandbox. `onUsage` hears once what Codex reported using.
export async function runCodex({ src, origin, feedback, signal, medium, builds, pictures = [], timeout = 15 * 60_000, onUsage, consult }) {
  if (!knownConsult(consult)) return badConsult();
  const input = consult ? consultPrompt({ origin, feedback, consult }) : editPrompt({ origin, feedback, checks: 'browser', medium, builds });
  return execute({ src, input, signal, timeout, pictures, onUsage, consult });
}

// A separate pre-edit interpretation, with no project directory or write
// access. Only the reviewer request is needed. Its output cannot run actions.
export function planWithCodex({ request, target, medium, schema, signal, onUsage }) {
  return structuredCodex({input:planPrompt(request,target,medium),schema,signal,onUsage});
}
export function structuredCodex({input,schema,signal,onUsage}) {
  return execute({ input, signal, timeout: 45000, planSchema: schema, onUsage });
}

async function execute({ src, input, signal, timeout, planSchema, pictures = [], onUsage, consult }) {
  if (signal.aborted) return failed('Stopped.');
  const dir = mkdtempSync(join(tmpdir(), 'show-and-tell-codex-'));
  const file = join(dir, 'result.json');
  try {
    const outputSchema = planSchema ? join(dir, 'criteria.json') : schema;
    if (planSchema) writeFileSync(outputSchema, JSON.stringify(planSchema));
    const cwd = planSchema ? dir : src;
    const usage = onUsage && codexUsage();
    const { code, timedOut } = await runProcess({ command: executable(), cwd, input, signal, timeout, onData: usage?.data,
      args: ['exec', ...pictures.map(p => '--image=' + p), ...(usage ? ['--json'] : []),
        '--ephemeral', '--sandbox', planSchema || consult ? 'read-only' : 'workspace-write',
        '--skip-git-repo-check', '--output-schema', outputSchema, '--output-last-message', file, '-C', cwd, '-'] });
    reportUsage(onUsage, usage?.total()); // a run that failed was still used
    if (timedOut) return failed(timedOutMessage(consult));
    if (code !== 0) return failed('Codex stopped. Check login, usage limits and local changes before retrying.');
    const result = JSON.parse(readPlainFile(file, { max: 16384 }).toString('utf8'));
    if (planSchema) return result;
    if (editResult(result, consult)) return result;
  } catch { /* A missing, incomplete or oversized result leaves the note open. */ }
  finally { rmSync(dir, { recursive: true, force: true }); }
  return failed('No usable result from Codex. Check the preview before retrying.');
}
