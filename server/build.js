// The project's own build or render command, given by the person who started
// the review (`--build "make film"`). It never comes from a note or the agent.
// Its output goes to the terminal; the last lines go back to the agent once if
// it fails, because that is usually the agent's own typo.
//
// Only stopping the server ends a build early. It writes over a finished film,
// and one that is cut off leaves a file nothing can open.
import { spawn } from 'node:child_process';

export function createBuild({ command, src, timeout = 20 * 60_000, grace = 4000, log = (text) => process.stderr.write(text) }) {
  return ({ stop } = {}) => new Promise((resolve) => {
    if (stop?.aborted) return resolve({ ok: false, stopped: true });
    const group = process.platform !== 'win32';
    const child = spawn(command, { cwd: src, shell: true, stdio: ['ignore', 'pipe', 'pipe'], detached: group });
    let tail = '', late = false, hard;
    const keep = (d) => { tail = (tail + d).slice(-4000); };
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    const kill = (how) => { try { group ? process.kill(-child.pid, how) : child.kill(how); } catch {} };
    // Asked first: most tools finish the file they are writing.
    // Said now: the server may be gone before the build is.
    const end = () => { if (!late) log(`\nThe build was stopped before it finished: ${command}\nThe file it was writing may be incomplete. Run it again before you use it.\n`); kill('SIGTERM'); hard = setTimeout(() => kill('SIGKILL'), grace); };
    const timer = setTimeout(() => { late = true; end(); }, timeout);
    stop?.addEventListener('abort', end, { once: true });
    const done = (code) => {
      clearTimeout(timer); clearTimeout(hard); stop?.removeEventListener('abort', end);
      if (code === 0) return resolve({ ok: true });
      if (!stop?.aborted) log(`\nThe build failed (${late ? 'it took too long' : 'exit ' + code}): ${command}\n${tail.trim()}\n`);
      resolve({ ok: false, stopped: !!stop?.aborted, output: tail.trim().split('\n').slice(-25).join('\n') });
    };
    child.once('error', (e) => { keep(e.message); done(-1); });
    child.once('close', done);
  });
}
