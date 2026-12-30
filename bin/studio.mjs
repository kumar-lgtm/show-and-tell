import { realpathSync } from 'node:fs';
import { parseArgs,assertSlug,portArg } from './lib.mjs';
import { startStudio } from '../server/studio-server.js';
import { provider } from '../server/providers.js';

const usage='show-and-tell studio --src <clean Git root> --name <project> [--entry index.html] [--port N] [--game] [--agent codex|claude|local | --model /absolute/executable]';
try {
  const {_:words,...options}=parseArgs(process.argv.slice(2),{boolean:['help','game']});
  if (options.help || words[0]==='-h') console.log(usage);
  else {
    if (words.length || !options.src || !options.name || Object.entries(options).some(([key,v])=>
        key!=='game' && (!['src','entry','name','port','agent','model'].includes(key)||typeof v!=='string'||!v))) throw Error(usage);
    options.src=realpathSync(options.src);
    options.port=portArg(options.port,0);
    assertSlug(options.name);
    if (options.agent && options.model) throw Error(usage);
    if (options.agent) provider(options.agent).check();
    const server=await startStudio(options);
    console.log('Visual revisions · '+options.name+' · '+(options.model?'local model':options.agent||'local edits only'));
    console.log('Private Studio URL (keep the key private)\n'+server.url);
    const stop=async()=>{await server.close();process.exit(0);};
    for (const signal of ['SIGINT','SIGTERM','SIGHUP']) process.once(signal,stop);
  }
} catch(e) { console.error(e.message);process.exitCode=1; }
