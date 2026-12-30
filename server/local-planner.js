// Opt-in adapter for a trusted, user-installed local model wrapper. Only the
// server process chooses the executable. A failed plan goes to manual checking.
import { isAbsolute, join } from 'node:path';
import { tmpdir } from 'node:os';
import { mkdtempSync, rmSync } from 'node:fs';
import { runProcess, planPrompt } from './worker.js';
import { UsageError } from '../bin/lib.mjs';

export function localPlanner(command) {
  if (!isAbsolute(command)) throw new UsageError('Set SHOW_AND_TELL_LOCAL_PLANNER to an absolute path to a trusted executable.');
  return async function plan({request,target,medium,schema,signal}) {
    if (signal.aborted) return;
    const cwd=mkdtempSync(join(tmpdir(),'show-and-tell-planner-'));
    try {
      const input=JSON.stringify({prompt:planPrompt(request,target,medium),schema});
      const {code,timedOut,output}=await runProcess({
        command,args:[],cwd,input,signal,env:{PATH:process.env.PATH},timeout:15000,read:16384,
      });
      if (!code && !timedOut && !signal.aborted && output) return JSON.parse(output);
    } catch { /* no fallback to a second provider */ }
    finally { rmSync(cwd,{recursive:true,force:true}); }
  };
}
