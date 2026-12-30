import { spawn } from 'node:child_process';
import { once } from 'node:events';

export async function stopPreview(child) {
  if (!child?.pid || child.exitCode !== null || child.signalCode !== null) return;
  const done = once(child, 'exit');
  child.kill('SIGTERM');
  await done;
}

// Let "open" bind its own port and retry concurrent launches. The printed
// origin is authoritative. A failed startup should fail the test right away.
export async function startPreview(cli, ...args) {
  const child = spawn(process.execPath, ['--no-warnings', cli, ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  const opening = args[0] === 'open';
  let output = '', timer;
  try {
    const origin = await new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error(args[0] + ' did not start in 20 seconds')), 20000);
      child.once('error', reject);
      child.once('exit', (code, signal) => reject(new Error(args[0] + ' exited before startup: ' + (signal || code))));
      child.stdout.on('data', chunk => {
        output += chunk;
        if (opening) {
          const match = /^  Open\s+(http:\/\/localhost:\d+)(?:\/|\r?\n)/m.exec(output);
          if (match) resolve(match[1]);
        } else if (/^show-and-tell "/m.test(output)) resolve();
      });
    });
    return {child, origin};
  } catch (error) {
    await stopPreview(child);
    throw error;
  } finally {
    clearTimeout(timer);
    child.stdout.removeAllListeners('data');
    child.stdout.resume();
  }
}
