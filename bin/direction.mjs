#!/usr/bin/env node
// Private, on-device commands only. No HTTP route exposes notes from other projects.
import { parseArgs, assertSlug, UsageError, exitOnUsage } from './lib.mjs';
import { direction, settings } from '../server/direction.js';
import { openProject, projects, lastReply } from '../server/agent.js';
import { activeProof } from '../server/round.js';
import { shotFile } from '../server/shots.js';
import { readPlainFile } from '../server/plain-file.js';

const usage = `usage: show-and-tell direction <project> [usage|settings|remember|decisions|forget|history]

  direction inbox [--project <name>] [--html]  local decisions, optional private HTML snapshot
  direction <project> usage             UTC day, known costs, checks and first approvals
  direction <project> settings [--profile economy|balanced|explore|classic]
    [--mode explain|critique|propose|explore|revise|handle] [--runs 0..1000]
    [--tokens <count|off>] [--usd <amount|off>]  stop between provider launches per Send
  direction <project> remember "Keep the copy" [--page /path]
  direction <project> decisions
  direction <project> forget <id>
  direction <project> clear-history      delete saved comparisons
  direction <project> history [--html]   local comparison history, optional HTML on stdout

JSON by default. Remembered text is included in future agent briefs for that project.`;
const fail = () => { throw new UsageError(usage); };
const print = object => console.log(JSON.stringify(object,null,2));

function inbox(only, images) {
  const out=[];
  let remaining=24*1024*1024;
  for (const name of only ? [assertSlug(only)] : projects()) {
    try {
      const project=openProject(name);
      for (const n of project.items({all:true})) {
        const q=lastReply(n);
        const action = activeProof(n) ? 'check' : ['pending','acknowledged'].includes(n.status) && q?.from==='agent'
          ? q.plan ? 'approve plan' : 'answer' : null;
        if (!action) continue;
        // An offline reviewer needs the entire question or plan. Keep only
        // the compact JSON listing and the proof preview short.
        const detail=String(action==='check'?n.proof.summary:q.message);
        const row={project:name,action,id:n.id,page:n.pagePath,
          detail:images && action!=='check' ? detail : detail.slice(0,400)};
        out.push(row);
        if (!images) continue;
        row.title=n.note || n.comment || n.element;
        row.updatedAt=n.updatedAt;
        if (action!=='check') continue;
        const checks=n.proof.intent?.checks;
        const report=Array.isArray(checks) ? checks.slice(0,16).map(c=>
          [c?.label,c?.status,c?.detail].filter(v=>typeof v==='string').join(' · ').slice(0,300)) : [];
        row.summary=[n.proof.summary,...report].filter(Boolean).join('\n');
        row.attempt=n.proof.attempt;
        for (const kind of ['before','after']) {
          const file=n.shots?.[kind]?.file;
          if (typeof file!=='string' || !file.startsWith(kind+'-') || !remaining) continue;
          try {
            const shot=shotFile(name,n.id,file);
            if (!shot) continue;
            row[kind]=readPlainFile(shot.path,{max:Math.min(512*1024,remaining)});
            remaining-=row[kind].length;
          } catch { /* A missing or oversized picture must not hide the decision. */ }
        }
      }
    } catch { out.push({project:name,action:'check local store'}); }
  }
  return out;
}
function reviewQuality(name,store) {
  const notes=openProject(name).items({all:true}).filter(n=>n.proof);
  const judged=notes.filter(n=>n.proof.attempt>1 || n.verdict?.proofId===n.proof.id);
  const accepted=notes.filter(n=>n.proof.id && n.verdict?.proofId===n.proof.id && n.verdict.verdict==='looks-right').length;
  return { ...store.perApproval(accepted), checked:notes.length, judged:judged.length, acceptedOnFirstTry:judged.filter(n=>
    n.proof.attempt===1 && n.verdict?.verdict==='looks-right').length };
}
async function main(){
  const {_:words,...args}=parseArgs(process.argv.slice(2),{boolean:['help','html']});
  if (args.help || !words.length) return console.log(usage);
  const [name,cmd='usage',value]=words;
  if (name==='inbox' && words.length===1) {
    if (Object.keys(args).some(k=>!['project','html'].includes(k))) fail();
    // A malformed project filter must never turn into an all-project export.
    if (args.project!==undefined && (typeof args.project!=='string' || !args.project)) fail();
    const rows=inbox(args.project,args.html);
    if (!args.html) return print(rows);
    const {decisionInbox}=await import('../server/decision-inbox.js');
    return console.log(decisionInbox(rows));
  }
  if (words.length>3 || (value!==undefined && !['remember','forget'].includes(cmd))) fail();
  const allowed={usage:[],settings:['profile','mode','runs','tokens','usd'],remember:['page'],decisions:[],forget:[],'clear-history':[],history:['html']};
  if (!Object.hasOwn(allowed,cmd) || Object.keys(args).some(k=>!allowed[cmd].includes(k))) fail();
  const store=direction(assertSlug(name));
  switch(cmd){
    case 'usage': return print({today:store.today(),byProvider:store.byProvider(),allTime:reviewQuality(name,store)});
    case 'settings': {
      if (!Object.keys(args).length) return print(store.read());
      if (args.runs!==undefined) {
        if (!/^\d+$/.test(args.runs)) fail();
        args.runs=Number(args.runs);
      }
      const current=store.read();
      for (const key of ['tokens','usd']) if (args[key]!==undefined) {
        const pattern=key==='usd'?/^\d+(?:\.\d{1,4})?$/:/^\d+$/;
        if(args[key]!=='off' && !pattern.test(args[key])) fail();
        args[key]=args[key]==='off'?null:Number(args[key]);
      }
      const {mode,history,tokens,usd}=current;
      return print(store.save(settings({...(args.profile ? {mode,history,tokens,usd} : current),...args})));
    }
    case 'remember': return print({id:store.remember(args.page??'*',value)});
    case 'forget':
      if (!/^\d+$/.test(value??'')) fail();
      return print({forgotten:!!store.forget(Number(value))});
    case 'decisions': return print(store.decisions());
    case 'clear-history': {
      const {clearHistory}=await import('../server/attempts.js');
      return print({cleared:clearHistory(name)});
    }
    case 'history': {
      const {history,comparePage}=await import('../server/attempts.js');
      const rows=history(name,!!args.html);
      return args.html ? console.log(comparePage(name,rows)) : print(rows);
    }
  }
}
try { await main(); } catch (e) { exitOnUsage(e.status===422?new UsageError(e.message):e); }
