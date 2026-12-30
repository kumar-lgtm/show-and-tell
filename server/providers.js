// The coding agents Send can run. `label` is the name the toolbar and the
// terminal use. `check` throws a UsageError when the CLI isn't ready, and may
// return who pays. `run` edits one note; `plan` reads one request.
import { UsageError } from '../bin/lib.mjs';
import { checkCodex, runCodex, planWithCodex } from './codex.js';
import { checkClaude, runClaude, planWithClaude } from './claude.js';

export const PROVIDERS = {
  local: {
    label: 'Local edits only', check() {}, plan: async () => undefined,
    run: async () => ({ action:'blocked', message:'Local edits only. Use an exact text or style change, or review this note manually.' }),
  },
  codex: { label: 'Codex', check: checkCodex, run: runCodex, plan: planWithCodex },
  claude: { label: 'Claude', check: checkClaude, run: runClaude, plan: planWithClaude },
};

export function provider(agent) {
  if (typeof agent === 'string' && Object.hasOwn(PROVIDERS, agent)) return PROVIDERS[agent];
  throw new UsageError('Use --agent codex or --agent claude for a signed-in CLI, or --agent local for exact edits only.');
}
