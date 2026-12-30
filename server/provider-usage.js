// What a coding agent's CLI says a run used, as {input, output, cached, usd}.
// Only numbers the provider reported: an unknown is left out, never guessed,
// and no price is worked out here. `input` is every input token, cache reads
// and writes included. `cached` is the part of it read from the cache.
const LINE = 16384;

const valid = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;

/** Keep the usable numbers, or undefined when there are none. */
function clean({ input, output, cached, usd }) {
  // More read from the cache than was read at all can't be a part of it.
  if (valid(cached) && valid(input) && cached > input) cached = undefined;
  const known = Object.entries({ input, output, cached, usd }).filter(([, n]) => valid(n));
  return known.length ? Object.fromEntries(known) : undefined;
}

/**
 * Reads `codex exec --json` as it streams and adds up its turn.completed lines.
 * Holds one line of at most 16 KiB; longer ones (messages, tool output) are
 * dropped unread. Codex already counts cached tokens in input_tokens.
 */
export function codexUsage() {
  const sum = { input: 0, output: 0, cached: 0 };
  let turns = 0, parts = [], size = 0;

  const add = piece => {
    size += piece.length;
    if (size > LINE) parts = [];
    else if (piece.length) parts.push(piece);
  };
  const endLine = () => {
    const line = Buffer.concat(parts).toString('utf8');
    parts = [];
    size = 0;
    if (!line.includes('turn.completed')) return;
    let event;
    try { event = JSON.parse(line); } catch { return; }
    if (event?.type !== 'turn.completed') return;
    turns++;
    const { input_tokens: input, output_tokens: output, cached_input_tokens: cached } = event.usage || {};
    // A turn that leaves a number out makes that total unknown, not smaller.
    for (const [key, n] of Object.entries({ input, output, cached })) sum[key] += valid(n) ? n : NaN;
  };

  return {
    data(chunk) {
      let from = 0;
      for (let at; (at = chunk.indexOf(10, from)) !== -1; from = at + 1) {
        add(chunk.subarray(from, at));
        endLine();
      }
      add(chunk.subarray(from));
    },
    total() {
      endLine(); // the last line may have no newline
      return turns ? clean(sum) : undefined;
    },
  };
}

/** The usage in Claude Code's JSON result. Its input_tokens leaves the cache out. */
export function claudeUsage(result) {
  const usage = result?.usage || {};
  const { input_tokens: fresh, cache_read_input_tokens: cached, cache_creation_input_tokens: written } = usage;
  // The API uses null for "no caching". Anything else unusable makes the total unknown.
  const input = [fresh, cached ?? 0, written ?? 0].reduce((sum, n) => sum + (valid(n) ? n : NaN), 0);
  return clean({ input, output: usage.output_tokens, cached, usd: result?.total_cost_usd });
}

/** Tell the caller, once. A listener that throws or rejects can't fail the run. */
export function reportUsage(onUsage, usage) {
  if (onUsage && usage) (async () => onUsage(usage))().catch(() => {});
}
