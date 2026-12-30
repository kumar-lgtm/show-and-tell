import { basename,extname,resolve } from 'node:path';
import { statSync } from 'node:fs';
import { compareCuts } from '../server/compare-cuts.js';
import { run,MEDIA_TYPES } from '../server/media.js';

const usage=`usage: show-and-tell compare > compare.html
       show-and-tell compare --frame 120 cut-a.mp4 cut-b.mp4 > frames.html
       show-and-tell compare --frame 120,96 cut-a.mp4 cut-b.mp4 > frames.html

Compare videos or images offline. With --frame, decode the specified
zero-based frame of each local video using FFmpeg and embed both stills.
Keep the resulting HTML private.`;

// Decode in presentation order, without a time seek or assumed frame rate.
async function still(path,index) {
  if (!MEDIA_TYPES[extname(path).toLowerCase()]?.startsWith('video/') || !statSync(path).isFile())
    throw Error('Choose a local movie file');
  const {out}=await run('ffmpeg',['-v','error','-xerror','-protocol_whitelist','file','-i','file:'+resolve(path),
    '-map','0:V:0','-vf','select=eq(n\\,'+index+')','-frames:v','1','-an','-c:v','png','-f','image2pipe','pipe:1'],
  {max:32*1024*1024,timeout:120000});
  if (!out.length) throw Error('No decoded frame '+index+' in '+basename(path));
  return {name:basename(path).slice(0,150)+' · frame '+index+'.png',base64:out.toString('base64')};
}
const args=process.argv.slice(2);
if (!args.length) process.stdout.write(compareCuts());
else if (args.length===4 && args[0]==='--frame' && /^\d{1,7}(?:,\d{1,7})?$/.test(args[1])) {
  const [a,b=a]=args[1].split(',').map(Number);
  try { process.stdout.write(compareCuts([await still(args[2],a),await still(args[3],b)])); }
  catch(e) { console.error(e.message);process.exitCode=1; }
} else {
  const help=args.length===1 && ['-h','--help'].includes(args[0]);
  (help?console.log:console.error)(usage);
  if (!help) process.exitCode=2;
}
