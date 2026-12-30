import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { openProject, lastReply } from './agent.js';
import { activeProof } from './round.js';
import { shotFile } from './shots.js';
import { readPlainFile } from './plain-file.js';
import { studio } from './studio.js';
import { studioBrowser } from './stage.js';
import { studioAssistant } from './studio-assistant.js';

function attention(project,pictureId) {
  const rows=[];
  for (const note of project.items({all:true})) {
    const reply=lastReply(note), proof=activeProof(note);
    const pending=['pending','acknowledged'].includes(note.status) && reply?.from==='agent';
    if (!proof && !pending) continue;
    const row={id:note.id,title:String(note.comment||note.element||'Note').slice(0,180),page:note.pagePath,
      action:proof?'Check':reply.plan?'Plan':'Question',detail:String(proof?.summary||reply?.message||'').slice(0,1200)};
    if (proof && note.id===pictureId) for (const kind of ['before','after']) {
      const file=note.shots?.[kind]?.file;
      if (typeof file!=='string'||!file.startsWith(kind+'-')) continue;
      const shot=shotFile(project.name,note.id,file);
      try {
        if (shot) row[kind]='data:'+shot.type+';base64,'+readPlainFile(shot.path,{max:2**20}).toString('base64');
      } catch { /* Keep the decision visible if a preview expired. */ }
    }
    rows.push(row);
    if (rows.length===50) break;
  }
  return rows;
}

export async function startStudio(options) {
  const assistant=studioAssistant(options), project=openProject(options.name);
  const browser=await studioBrowser();
  const key=randomBytes(32).toString('hex');
  let app,busy=false,host;
  const files=new Map([['/',['studio.html','text/html']],['/studio.js',['studio-client.js','text/javascript']],['/studio.css',['studio.css','text/css']]]);
  for (const font of ['dm-sans','bricolage-grotesque']) files.set('/'+font+'.woff2',['fonts/'+font+'.woff2','font/woff2']);
  const server=createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Security-Policy',"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; font-src 'self'; img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    const send=(code,value)=>{res.writeHead(code,{'Content-Type':'application/json'});res.end(JSON.stringify(value));};
    if (!host || req.headers.host!==host) return send(403,{error:'Use the printed local URL'});
    try {
      if (req.method==='GET' && files.has(req.url)) {
        const [file,type]=files.get(req.url);
        const body=readFileSync(new URL('./'+file,import.meta.url));
        res.writeHead(200,{'Content-Type':type+'; charset=utf-8'}); res.end(body); return;
      }
      if (req.url!=='/api'||req.method!=='POST'||req.headers.origin!=='http://'+host||
          req.headers.authorization!=='Bearer '+key || req.headers['content-type']!=='application/json')
        return send(403,{error:'Use the private URL printed at startup'});
      let body='';
      req.setEncoding('utf8');
      for await (const part of req) {
        body+=part;
        if (body.length>32768) return send(413,{error:'Request too large'});
      }
      const args=JSON.parse(body);
      if (args.action==='pulse') {
        const rows=attention(project,args.pictureId);
        return send(200,{status:assistant.status(),count:rows.length,attention:args.open||args.pictureId?rows:undefined});
      }
      if (args.action==='pause'||args.action==='resume') {
        assistant[args.action]();
        return send(200,assistant.status());
      }
      if (busy) return send(409,{error:'Wait for the current action to finish'});
      busy=true;
      try { send(200,await app.handle(args)); } finally { busy=false; }
    } catch(e) { send(400,{error:String(e.message||'Try again').split('\n')[0].slice(0,300)}); }
  });
  try {
    app=studio({...options,browser,assistant});
    server.listen(options.port||0,'127.0.0.1');
    await once(server,'listening');
    host='127.0.0.1:'+server.address().port;
    return {url:'http://'+host+'/#'+key,async close(){
      server.close(); assistant.pause(); await app.close(); await browser.close();
    }};
  } catch(e) { server.close(); await browser.close(); throw e; }
}
