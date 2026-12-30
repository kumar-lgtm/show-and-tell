// Studio is local and opt-in. No Git write in the original except approve.
// A preview token belongs to one comparison, with one exact head per lane.
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { freezeScene, objectAt } from './studio-game.js';
import { replaceFile } from './apply.js';
import { asset, stage, playStep, stageLayout, confirmSeek } from './stage.js';
import { editHTML, inspectElement, validateEdit, properties } from './studio-edits.js';
import * as revisions from './revisions.js';

const fail=message=>{throw Error(message);};
const bounded=(s,max=300)=>typeof s==='string' && !!s.trim() && s.length<=max;
const privateFields='input,textarea,select,[contenteditable],[data-private],[data-show-and-tell-private],iframe';
const pointOK=p=>Array.isArray(p) && p.length===2 && p.every(v=>Number.isFinite(v)&&v>=0&&v<=1);

async function guardRegions(page,rules) {
  const reports=[];
  for (const {selector} of rules) {
    try {
      const node=page.locator('css='+selector);
      if (await node.count()!==1) throw Error();
      const bounds=await node.boundingBox();
      if (!bounds || bounds.width*bounds.height>4000000) throw Error();
      const pixels=await node.screenshot({timeout:2500,type:'png',mask:[page.locator(privateFields)]});
      reports.push({selector,box:JSON.stringify(bounds),pixels});
    } catch { reports.push({selector}); }
  }
  return reports;
}
async function render(browser,project,item,screen,steps,game,zoom,interactive=false) {
  const view=await stage(browser,{root:item.folder,entry:item.studio.entry,tracked:project.tracked(item.head),screen,game});
  const {page}=view;
  try {
    for (const step of steps) await playStep(page,step);
    await page.waitForTimeout(80);
    view.assertEntry();
    const scene=game ? await freezeScene(page,zoom) : undefined;
    const session=interactive ? await page.context().newCDPSession(page) : null;
    if (session) await page.evaluate(()=>{
      for (const animation of document.getAnimations()) if (animation.playState==='running') animation.pause();
    });
    const {overflow,...layout}=await page.evaluate(stageLayout);
    const metrics=await page.evaluate(()=>{
      let lowContrast=0, uncertain=0, clipped=0;
      const rgb=s=>/^rgb\((\d+), (\d+), (\d+)\)$/.exec(s)?.slice(1).map(Number);
      const light=rgb=>rgb.reduce((n,c,i)=>{
        c/=255;
        return n+[.2126,.7152,.0722][i]*(c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
      },0);
      for (const el of [...document.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p,button,a,li,figcaption,span')].slice(0,1500)) {
        if (!el.checkVisibility({opacityProperty:true,visibilityProperty:true}) ||
            ![...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())) continue;
        const s=getComputedStyle(el);
        if (el.clientWidth && (el.scrollWidth>el.clientWidth+1 && s.overflowX==='hidden' ||
            el.scrollHeight>el.clientHeight+1 && s.overflowY==='hidden')) clipped++;
        const fg=rgb(s.color);
        let bg;
        for (let n=el;n;n=n.parentElement) {
          const st=getComputedStyle(n);
          if (st.backgroundImage!=='none'||st.opacity!=='1') break;
          bg=rgb(st.backgroundColor);
          if (bg || st.backgroundColor!=='rgba(0, 0, 0, 0)') break;
        }
        if (!fg || !bg) { uncertain++; continue; }
        const a=light(fg)+.05,b=light(bg)+.05;
        const big=parseFloat(s.fontSize)>=(Number(s.fontWeight)>=700?18.67:24);
        if (Math.max(a/b,b/a)<(big?3:4.5)) lowContrast++;
      }
      return {lowContrast,uncertain,clipped};
    });
    const bytes=await page.screenshot({type:'jpeg',quality:81,mask:[page.locator(privateFields)]});
    // Chromium needs a compositor frame to capture. Stop its clock immediately
    // afterwards so page timers cannot swap targets while a reviewer decides.
    if (session) await session.send('Emulation.setVirtualTimePolicy',{policy:'pause'});
    view.assertEntry();
    await confirmSeek(page,steps.at(-1));
    return {view,item,frame:{name:item.name,head:item.head,scene,layout,metrics:{overflow,...metrics,...view.stats()},
      image:'data:image/jpeg;base64,'+bytes.toString('base64'),screen,...view.viewport}};
  } catch(e) { await view.close(); throw e; }
}

export function studio({src,entry='index.html',browser,assistant,game=false}) {
  const project=revisions.studioProject(src,entry);
  let zoom=1,lanes=[],token,steps=[],screen,selected,verified;
  const close=async()=>{
    token=verified=selected=undefined;
    await Promise.all(lanes.splice(0).map(l=>l.view.close().catch(()=>{})));
  };
  function state() {
    const {head}=project.state();
    return {entry,head,properties,game,rules:revisions.constraints(src),assistant:assistant?.status(),
      experiments:project.experiments().map(({name,studio,status,targetHead,created})=>
        ({name,head:studio.commit,status,stale:targetHead!==head,created,edits:studio.edits,notes:studio.notes}))};
  }
  async function compare(args) {
    const {choices}=args;
    if (!Array.isArray(choices)||choices.length>3||!Array.isArray(args.steps)||args.steps.length>24)
      fail('Compare up to three experiments with at most 24 replay steps');
    const next=[],size=args.screen||'desktop',camera=args.zoom??1;
    const original=project.inspect('original',args.head);
    const all=[original,...choices.map(c=>project.inspect(c.name,c.head))];
    if (new Set(all.map(c=>c.name)).size!==all.length) fail('Choose distinct previews');
    try {
      for (const item of all) next.push(await render(browser,project,item,size,args.steps,game,camera,true));
      await close();
      lanes=next; screen=size; steps=args.steps; zoom=camera;
      token=randomUUID();
      return {token,frames:lanes.map(l=>l.frame)};
    } catch(e) { await Promise.all(next.map(l=>l.view.close().catch(()=>{}))); throw e; }
  }

  // Every proposed variant is checked in memory before creating any folders.
  async function generate(base,variants) {
    if (project.protectedEntry()) fail('This page is locked');
    if (!Array.isArray(variants)||variants.length<1||variants.length>3) fail('Choose 1–3 variants');
    const bytes=asset(base.folder,entry).body;
    if (bytes.length>1024*1024) fail('Edit a static entry up to 1 MiB');
    const html=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
    const plans=[];
    for (const edits of variants) {
      const after=await editHTML(browser,html,edits);
      if (Buffer.byteLength(after)>1024*1024) fail('Page too large for a direct edit');
      project.checkText(after);
      if (plans.some(p=>p.after===after)) fail('Choose distinct alternatives');
      plans.push({after,edits:edits.map(validateEdit)});
    }
    const results=[];
    for (const {after,edits} of plans) {
      project.inspect(base.name,base.head);
      const name='take-'+randomUUID().slice(0,8);
      const fork=revisions.fork(src,name,{from:base.name});
      if (fork.base!==base.head || fork.targetHead!==lanes[0].item.head) fail('Base changed. Refresh before continuing.');
      if (!asset(fork.folder,entry).body.equals(bytes)) fail('Source differs in the new worktree');
      replaceFile(fork.folder,join(fork.folder,entry),html,after);
      const saved=revisions.checkpoint(src,name,'Visual revision of '+entry);
      const studio={entry,commit:saved.commit,manual:!!base.studio.manual,edits:[...base.studio.edits,...edits],notes:base.studio.notes};
      project.save(name,studio);
      results.push({name,head:saved.commit});
    }
    return {choices:results};
  }

  async function check(lane,samples=[]) {
    verified=undefined;
    const {name,head,studio}=lane.item;
    if (game && zoom!==1) fail('Reset the inspection camera before approval');
    const review=revisions.approve(src,name);
    if (studio.manual) fail('This version includes manual changes. Inspect revision diff and use revision approve with the reviewed commit.');
    if (review.tip!==head || review.files.length!==1 || review.files[0]!==entry) fail('Review the source changes in Git');
    const checks=[], edits=latest(studio.edits);
    const effects=new Set();
    const screens=new Set([screen,'phone','desktop']);
    const rules=revisions.constraints(src);
    const regions=rules.filter(r=>r.kind==='region' && r.page===(entry==='index.html'?'/':'/'+entry));
    if (!Array.isArray(samples) || samples.length>4 || samples.some(n=>!Number.isFinite(n)||n<0||n>86400))
      fail('Choose at most four sample times in seconds');
    const moment=steps.at(-1);
    const which=moment?.timeline!==undefined?'timeline':moment?.seek!==undefined?'seek':null;
    if (samples.length && !which) fail('Seek to a film or timeline before adding sample times');
    const trials=[...screens].map(size=>({size,replay:size===screen?steps:[],label:size}));
    for (const time of samples) trials.push({size:screen,replay:[...steps.slice(0,-1),{...moment,[which]:time}],label:screen+' at '+time+'s'});
    for (const {size,replay,label} of trials) {
      const metrics=[],protectedPixels=[];
      let originalValues;
      for (const l of [lanes[0],lane]) {
        // Replay the exact interaction at its recorded width. At other
        // widths coordinate clicks may hit another target. Check initial load.
        // Measure in disposable contexts so a region capture can't scroll
        // or mutate a preview the user is still looking at.
        const fresh=await render(browser,project,l.item,size,replay,game,zoom);
        try {
          const m=fresh.frame.metrics;
          metrics.push(m);
          const values=await fresh.view.page.evaluate(edits=>edits.map(({selector,property})=>{
            const nodes=document.querySelectorAll(selector);
            if (nodes.length!==1) return null;
            const el=nodes[0];
            if (property==='slot') return [...el.parentElement.children].indexOf(el);
            if (property==='text') return el.textContent;
            if (property.startsWith('data-')) return el.getAttribute(property);
            // Computed declarations can change without affecting layout,
            // e.g. width on inline text or gap on a block container.
            const box=el.getBoundingClientRect();
            if (property==='width'||property==='height') return box[property];
            if (property==='translate') return JSON.stringify([box.x,box.y]);
            if (property==='gap') {
              // Measure separation, so padding moving both children together
              // cannot make an ineffective gap pass as a second edit.
              const children=Array.from(el.children).slice(0,100).map(c=>c.getBoundingClientRect())
                .filter(b=>b.width && b.height);
              return JSON.stringify(children.slice(1).map((b,i)=>{
                const a=children[i];
                return [Math.max(0,b.left-a.right,a.left-b.right),Math.max(0,b.top-a.bottom,a.top-b.bottom)];
              }));
            }
            return getComputedStyle(el).getPropertyValue(property);
          }),edits);
          if (l!==lane) originalValues=values;
          else values.forEach((value,i)=>{
            if (value!==null && value!==originalValues[i]) effects.add(i);
          });
          if (regions.length) {
            const shots=await guardRegions(fresh.view.page,regions);
            if (l!==lane) protectedPixels.push(...shots);
            else shots.forEach(({selector,box,pixels},i)=>{
              const before=protectedPixels[i];
              if (!pixels || !before.pixels || box!==before.box || !pixels.equals(before.pixels))
                checks.push(label+' · Protected region changed or unavailable: '+selector);
            });
          }
          if (l===lane) {
            const base=metrics[0];
            for (const field of ['overflow','lowContrast','clipped','errors','missing'])
              if (m[field]>base[field]) checks.push(label+' · '+field+' grew from '+base[field]+' to '+m[field]);
            const targets=await fresh.view.page.evaluate(edits=>edits.every(({selector,property,value})=>{
              const els=document.querySelectorAll(selector);
              if (els.length!==1) return false;
              const el=els[0];
              if (property==='slot') return el.parentElement.children[Number(value)-1]===el;
              if (property==='text') return el.textContent===value;
              if (property.startsWith('data-')) return el.getAttribute(property)===value;
              if (!CSS.supports(property,value)) return false;
              if (property==='order' && !/flex|grid/.test(getComputedStyle(el.parentElement).display)) return false;
              const style=getComputedStyle(el);
              const actual=style.getPropertyValue(property);
              // Compare to the computed result of an explicit declaration,
              // including relative units and canonical color syntax.
              const old=el.getAttribute('style');
              el.style.setProperty(property,value,'important');
              const expected=getComputedStyle(el).getPropertyValue(property);
              if (old===null) el.removeAttribute('style'); else el.setAttribute('style',old);
              return !!actual && actual===expected;
            }),edits);
            if (!targets) checks.push(label+' · Some requested values were not confirmed');
          }
        } finally { await fresh.view.close(); }
      }
    }
    edits.forEach(({selector,property},i)=>{
      if (!effects.has(i)) checks.push(selector+' · '+property+' had no measured effect');
    });
    if (!checks.length) verified={name,head,token,id:randomUUID(),rules:JSON.stringify(rules)};
    return {checks,approval:verified && {id:verified.id,name,head,token},files:review.files,screens:trials.map(t=>t.label)};
  }
  async function handle(args) {
    const {action}=args;
    if (action==='state') return state();
    if (action==='compare') return compare(args);
    if (action==='rule'||action==='unrule') {
      if (project.state().head!==args.head) fail('Original changed. Refresh before changing rules.');
    }
    if (action==='rule') {
      const {kind,body,path,page,selector}=args;
      revisions.constrain(src,{kind,body,path,page,selector});
      verified=undefined; return state();
    }
    if (action==='unrule') { revisions.unconstrain(src,args.id); verified=undefined; return state(); }
    if (!token || args.token!==token) fail('This comparison expired. Reload it.');
    const lane=lanes.find(l=>l.item.name===args.name);
    if (!lane) fail('Choose a visible version');
    lane.view.assertEntry();
    const {name,head}=lane.item;
    const base=project.inspect(name,head);
    if (action==='select') {
      if (!pointOK(args.point)) fail('Click a visible element');
      const {width,height,x,y}=lane.frame.layout;
      const at=[x+args.point[0]*width,y+args.point[1]*height];
      const result=await lane.view.page.evaluate(inspectElement,{at});
      if (result && game) result.object=await objectAt(lane.view.page,args.point);
      lane.point=result && args.point;
      selected=result && {name,...result};
      return selected || fail('Choose a public page element');
    }
    if (action==='branch') {
      const child='take-'+randomUUID().slice(0,8);
      const fork=revisions.fork(src,child,{from:name});
      if (fork.base!==head || fork.targetHead!==lanes[0].item.head) fail('Base changed. Reload Studio.');
      project.save(child,{...base.studio,commit:head});
      return {choices:[{name:child,head}]};
    }
    if (action==='generate') return generate(base,args.variants);
    if (action==='suggest' && assistant && selected?.name===name) {
      if (project.protectedEntry()) fail('This page is locked. No suggestion requested.');
      return assistant.suggest(selected,args.brief,args.count,revisions.ruleBrief(revisions.constraints(src),
        entry==='index.html'?'/':'/'+entry,selected.selector));
    }
    if (action==='combine') {
      const source=lanes.find(l=>l.item.name===args.source && l!==lane);
      if (!source || !Array.isArray(args.indices) || !args.indices.length) fail('Choose changes from another preview');
      const other=project.inspect(source.item.name,source.item.head);
      const edits=args.indices.map(i=>Number.isInteger(i)&&other.studio.edits[i]);
      return generate(base,[edits]);
    }
    if (name==='original') fail('Choose an experiment');
    if (action==='brief') return revisions.studioBrief(src,name);
    if (action==='note') {
      if (!bounded(args.body,500) || !pointOK(args.point) || base.studio.notes.length>=64) fail('Choose a point and add a short note');
      const note={body:args.body,zoom,point:args.point,screen,steps,at:Date.now(),
        selector:!args.sketch && selected?.name===name && lane.point?.every((v,i)=>v===args.point[i])?selected.selector:undefined};
      project.save(name,{...base.studio,notes:[...base.studio.notes,note]});
      return state();
    }
    if (action==='reject') { revisions.reject(src,name); await close(); return state(); }
    if (action==='check') return check(lane,args.samples);
    if (action==='approve') {
      if (!verified || verified.token!==token || verified.name!==name || verified.head!==args.head ||
          verified.id!==args.id || verified.rules!==JSON.stringify(revisions.constraints(src))) fail('Check the selected revision again before approving');
      const result=revisions.approve(src,name,head);
      await close();
      try { assistant?.approved(); }
      catch { return {approved:result.tip,warning:'Usage ledger could not record this approval'}; }
      return {approved:result.tip};
    }
    fail('Unknown studio action');
  }
  return {handle,close};
}

function latest(edits) {
  return [...new Map(edits.map(e=>[e.selector+'|'+e.property,e])).values()];
}
