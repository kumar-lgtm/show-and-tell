// Local by default. No recorder, event stream or image readback until Start.
// This is evidence for a person, never a list of actions to execute.
import { pageKey } from './page-key.js';
import { createHost, Z } from './ui.js';
import { h } from './native/dom.js';
import { CHROME } from './native/hooks.js';
import { cleanInteraction, interactionLabel, WIDTH, HEIGHT, FRAMES, COLS } from '../server/interaction.js';

const privateArea='input,textarea,select,[contenteditable],[data-private],[data-show-and-tell-private],iframe';
const duration=10000, period=150;
const tile=()=>{ const c=document.createElement('canvas'); c.width=WIDTH;c.height=HEIGHT;return c; };
const clock=ms=>(ms/1000).toFixed(2)+' s';
const button=(text,onclick,cls)=>h('button',{type:'button',class:cls,onclick},text);
const safe=el=>!el.closest(CHROME+','+privateArea);
const css=[
'.take{position:fixed;z-index:'+Z.notice+';top:14px;left:50%;transform:translateX(-50%);width:min(344px,calc(100vw - 24px));box-sizing:border-box;max-height:calc(100dvh - 28px);overflow:auto;color:#f8f6ff;background:#1b192c;border:1px solid #504a66;border-radius:15px;box-shadow:0 10px 35px #100e2640;padding:13px;font:500 13px/1.45 system-ui;text-align:left}',
'.take[hidden]{display:none}.take strong{font-size:14px}.take p{margin:6px 0 12px;color:#dad6eb;font:inherit}.take button{border:0;background:#343149;color:inherit;padding:8px 11px;border-radius:8px;font:inherit;cursor:pointer}.take .go{background:#ff6547;color:#191227;font-weight:700}.take button:disabled{opacity:.5}.take :focus-visible{outline:2px solid #ffd37e;outline-offset:2px}',
'.take div{display:flex;gap:6px;align-items:center;justify-content:space-between;flex-wrap:wrap}.take canvas{display:block;width:100%;height:auto;margin:8px 0;border-radius:8px;background:#12111e}.take input{width:100%;accent-color:#ff6741}.take output{font-variant-numeric:tabular-nums}.take.compact{width:max-content;max-width:calc(100vw - 24px);padding:7px 8px}.take.next{top:auto;bottom:78px;pointer-events:none}.take.next button{pointer-events:auto}.take.compact strong{padding:0 6px}.take .live{color:#ffa18a}.take small{display:block;color:#cdc7e2;padding-top:4px}',
'@media(pointer:coarse){.take button{min-height:42px}}'
].join('\n');

// A small cache valid only while this recording is running. Read WebGL in
// the render turn, before a browser clears a non-preserved drawing buffer.
let sampleCanvas;
export function gameFrame(canvases) {
  if (sampleCanvas) for (const c of canvases) sampleCanvas(c);
}
function canvasAllowed(el){
  if(!safe(el) || el.checkVisibility?.({opacityProperty:true,visibilityProperty:true})===false)return false;
  const r=el.getBoundingClientRect();
  if(!r.width || !r.height || r.right<0 || r.bottom<0 || r.x>=innerWidth || r.y>=innerHeight)return false;
  let fixed=false;
  for(let n=el;n;n=n.parentElement){
    const css=getComputedStyle(n);
    // A viewport-fixed stage escapes ordinary ancestor overflow. Transforms
    // and paint containment establish a new containing block for it.
    if(css.transform!=='none' || css.perspective!=='none' || /paint|layout|strict|content/.test(css.contain)) fixed=false;
    if(css.filter!=='none'||css.clipPath!=='none'||css.maskImage && css.maskImage!=='none'||
        css.visibility!=='visible'||+css.opacity<.99 || n===el && ['cover','none'].includes(css.objectFit))return false;
    if(!fixed && n!==el && (css.overflowX!=='visible'||css.overflowY!=='visible')){
      const b=n.getBoundingClientRect();
      if(r.x<b.x-1||r.y<b.y-1||r.right>b.right+1||r.bottom>b.bottom+1)return false;
    }
    if(css.position==='fixed')fixed=true;
  }
  return true;
}
function drawPreview(video, pointer, painted, canvasMode) {
  const canvas=tile(), ctx=canvas.getContext('2d');
  ctx.fillStyle='#edeaf4';ctx.fillRect(0,0,WIDTH,HEIGHT);
  const sx=WIDTH/innerWidth,sy=HEIGHT/innerHeight, scale=Math.min(sx,sy);
  const dx=(WIDTH-innerWidth*scale)/2,dy=(HEIGHT-innerHeight*scale)/2;
  ctx.setTransform(scale,0,0,scale,dx,dy);
  if(video) ctx.drawImage(video,0,0,innerWidth,innerHeight);
  else {
    // Non-media pages get a layout diagram. Never read text or input values.
    const nodes=document.querySelectorAll('main,section,header,h1,h2,h3,p,[role=tab],button,a,canvas,img,video,svg');
    for(const el of [...nodes].slice(0,180)){
      if(!safe(el) || el.checkVisibility?.({opacityProperty:true,visibilityProperty:true})===false)continue;
      const {x,y,width:w,height:h}=el.getBoundingClientRect();
      if(w<2||h<2||x>innerWidth||y>innerHeight||x+w<0||y+h<0)continue;
      if(canvasMode && el.matches('canvas') && canvasAllowed(el)){
        try {
          const check=tile(),p=check.getContext('2d');
          p.drawImage(painted.get(el)?.tile || el,0,0,WIDTH,HEIGHT);p.getImageData(0,0,1,1);
          ctx.drawImage(check,x,y,w,h);
          continue;
        } catch { /* cross-origin or not decoded */ }
      }
      const color=getComputedStyle(el).backgroundColor;
      ctx.fillStyle=color && !/transparent|, 0\)$/.test(color) ? color :
        el.matches('main,header,section') ? '#e1ddec44':'#938ca98a';
      ctx.fillRect(x,y,w,h);
    }
  }
  // Forms, private blocks and embedded pages are covered in either mode.
  ctx.fillStyle='#544e65';
  for(const el of document.querySelectorAll(privateArea)){
    if(el.closest(CHROME))continue;
    const r=el.getBoundingClientRect();
    ctx.fillRect(r.x-3,r.y-3,r.width+6,r.height+6);
  }
  if(pointer){
    ctx.beginPath();ctx.arc(pointer.x,pointer.y,(pointer.down?6:4)/scale,0,Math.PI*2);
    ctx.fillStyle='#ff502b';ctx.fill();ctx.strokeStyle='#fff';ctx.lineWidth=1.5/scale;ctx.stroke();
  }
  return canvas;
}
function selected(samples,from,to){
  const count=Math.min(FRAMES,to-from+1);
  return Array.from({length:count},(_,n)=>samples[from+Math.round(n*(to-from)/(count-1))]);
}
function strip(samples){
  const c=tile();c.width=COLS*WIDTH;c.height=Math.ceil(samples.length/COLS)*HEIGHT;
  const g=c.getContext('2d');
  samples.forEach(({picture,info},i)=>{
    const x=i%COLS*WIDTH,y=Math.floor(i/COLS)*HEIGHT;
    g.drawImage(picture,x,y);
    g.fillStyle='#151324df';g.fillRect(x,y+HEIGHT-21,WIDTH,21);g.fillStyle='#fff';g.font='12px system-ui';
    g.fillText([clock(info.ms),info.action,info.stop!=null?'Stop '+info.stop:'',info.time!=null?'Media '+clock(info.time):''].filter(Boolean).join('   ·   '),x+7,y+HEIGHT-6);
  });
  return c;
}
let pending, active=false;
// While a local comment is queued, keep its frame sheet across reloads in
// this tab only. Do not write image data to the note or shared storage.
const waiting=new Map(), uploads=new Map();
const stashKey=id=>'sat:pending-frames:'+JSON.stringify([window.__SAT_PROJECT__,id]);
function waitingFor(id){
  if(!id)return;
  if(waiting.has(id))return waiting.get(id);
  try{
    const key=stashKey(id),entry=JSON.parse(sessionStorage.getItem(key));
    if(!entry)return;
    if(entry.expires>Date.now() && /^data:image\/jpeg;base64,/.test(entry.data))return entry.data;
    sessionStorage.removeItem(key);
  }catch{}
}
function forget(id){
  waiting.delete(id);
  try{sessionStorage.removeItem(stashKey(id));}catch{}
}
export const recordingInteraction=()=>active;
export function attachInteraction(note) {
  if(!pending || !note.id || !note.reviewContext)return;
  const data=pending.image.toDataURL('image/jpeg',.86);
  try{
    sessionStorage.setItem(stashKey(note.id),JSON.stringify({data,expires:Date.now()+30*60*1000}));
  }catch{
    if(waiting.size>=6){pending.say('Storage full. This comment has no recording.');pending.close();return;}
    waiting.set(note.id,data);
    pending.say('Keep this page open until the recording saves.');
  }
  note.reviewContext.interaction=pending.meta;
  pending.close();
}
export function createRecorder({endpoint,usePage,comment,say}) {
  let host,box,cancel=()=>{},returnFocus,owner;
  function show(...children){
    box.replaceChildren(...children.filter(Boolean));
    box.hidden=false;
    box.querySelector('button')?.focus({preventScroll:true});
  }
  // Only the interval explicitly chosen with Attach is recoverable. No
  // raw rolling history or audio leaves memory. Require a fresh confirmation.
  const draftKey=()=> 'sat-trim:'+JSON.stringify([window.__SAT_PROJECT__,pageKey()]);
  function saveTrim(meta,image){
    try{
      const key=draftKey();
      sessionStorage.setItem(key,JSON.stringify({meta,data:image.toDataURL('image/jpeg',.86),expires:Date.now()+15*60*1000}));
      return key;
    }catch{say('Keep this tab open. The trim could not be backed up.');}
  }
  function forgetTrim(key){try{if(key)sessionStorage.removeItem(key);}catch{}}
  function savedTrim(){
    try{
      const key=draftKey(), saved=JSON.parse(sessionStorage.getItem(key));
      const meta=cleanInteraction(saved?.meta);
      if(meta&&saved.expires>Date.now()&&saved.data?.length<=1800000&&/^data:image\/jpeg;base64,/.test(saved.data))return {...saved,key,meta};
      forgetTrim(key);
    }catch{}
  }
  async function recover(saved){
    const token=owner, img=new Image();img.src=saved.data;
    try{
      await img.decode();
      if(owner!==token)return;
      if(img.width!==COLS*WIDTH||img.height!==Math.ceil(saved.meta.frames.length/COLS)*HEIGHT)throw Error();
      const frames=saved.meta.frames.map((info,i)=>{
        const picture=tile();
        picture.getContext('2d').drawImage(img,i%COLS*WIDTH,Math.floor(i/COLS)*HEIGHT,WIDTH,HEIGHT,0,0,WIDTH,HEIGHT);
        return {info,picture};
      });
      draft=saved.key;
      review(frames,saved.meta.type);
    }catch{forgetTrim(saved.key);close();say('Could not recover the saved interval.');}
  }
  let draft;
  function close(e){
    if(e?.type!=='pagehide')forgetTrim(draft);
    draft=null;cancel();pending=null;
    if(!box)return;
    box.hidden=true;box.replaceChildren();box.className='take';
    if(returnFocus?.isConnected)returnFocus.focus({preventScroll:true});
    owner=null;
  }
  function review(samples,type){
    box.className='take';
    if(samples.length<2){close();say('Record for a moment before stopping.');return;}
    const preview=tile(),g=preview.getContext('2d');
    let lo=0,hi=samples.length-1,i=hi,timer;
    const scrub=h('input',{type:'range',min:0,max:hi,value:i,'aria-label':'Review recording',oninput:()=>{pause();i=+scrub.value;paint();}});
    const label=h('output'),range=h('small');
    const play=button('Play',()=>{
      if(timer)return pause();
      if(i>=hi||i<lo)i=lo;
      play.textContent='Pause';
      const tick=()=>{paint();if(i>=hi)return pause();const delay=samples[i+1].info.ms-samples[i].info.ms;timer=setTimeout(()=>{i++;tick();},delay);};
      tick();
    });
    function pause(){clearTimeout(timer);timer=null;play.textContent='Play';}
    cancel=pause;
    const start=button('Set start',()=>{pause();lo=i;paint();});
    const end=button('Set end',()=>{pause();hi=i;paint();});
    const save=button('Attach to note',()=>{
      pause();
      const frames=selected(samples,lo,hi),image=strip(frames);
      const meta=cleanInteraction({type,frames:frames.map(f=>f.info)});
      if(!meta){close();say('Could not keep that interval. Try again.');return;}
      cancel=()=>{};
      draft=saveTrim(meta,image);
      pending={meta,image,close,say};
      box.className='take compact next';
      show(h('div',{},h('strong',{},'Click a target to add your note'),button('Discard',close)));
      comment();
    },'go');
    function paint(){
      scrub.value=i;
      label.textContent=clock(samples[i].info.ms);
      start.disabled=i>=hi;end.disabled=i<=lo;
      range.textContent='Keep '+clock(samples[lo].info.ms)+' – '+clock(samples[hi].info.ms)+' · '+Math.min(FRAMES,hi-lo+1)+' frames';
      g.drawImage(samples[i].picture,0,0);
    }
    show(h('div',{},h('strong',{},'Review interaction'),label),preview,scrub,
      h('div',{},play,start,end),range,h('p',{},'Only the selected frames go with your next comment.'),
      h('div',{},button('Discard',close),save));
    paint();
  }
  async function start(type,rolling=false){
    const tab=type==='tab',canvasMode=type==='canvas';
    const token=owner={};
    for(const b of box.querySelectorAll('button')) if(b.textContent!=='Cancel') b.disabled=true;
    let stream,video;
    const endStream=()=>{stream?.getTracks().forEach(t=>t.stop());if(video)video.srcObject=null;};
    if(tab){
      try {
        stream=await navigator.mediaDevices.getDisplayMedia({video:{frameRate:10},audio:false,preferCurrentTab:true,surfaceSwitching:'exclude',monitorTypeSurfaces:'exclude'});
        if(owner!==token){endStream();return;}
        if(stream.getVideoTracks()[0].getSettings().displaySurface!=='browser')throw Error();
        video=document.createElement('video');video.muted=true;video.srcObject=stream;
        await video.play();
        if(owner!==token){endStream();return;}
      }catch{endStream();if(owner===token){close();say('Choose a browser tab, or use the layout preview.');}return;}
    }
    const frames=[],began=performance.now(),listeners=new AbortController();
    let pointer,action,timer,limit;
    const painted=new WeakMap(), drawing=window.__SAT_DRAW__;
    if(canvasMode){
      sampleCanvas=el=>{
        if(!el?.isConnected || el.tagName!=='CANVAS')return;
        const prior=painted.get(el),now=performance.now();
        if(prior && now-prior.at<period*.77)return;
        if(!canvasAllowed(el)){painted.delete(el);return;}
        const frame=prior?.tile || tile(),g=frame.getContext('2d');
        g.clearRect(0,0,WIDTH,HEIGHT);
        try {g.drawImage(el,0,0,WIDTH,HEIGHT);painted.set(el,{at:now,tile:frame});}catch{}
      };
      if(drawing)drawing.afterDraw=sampleCanvas;
    }
    const status=h('output',{class:'live'},'0.0 s');
    function sample(){
      const ms=Math.round(performance.now()-began);
      if(!rolling && (ms>duration || frames.length>=70))return stop();
      if(rolling)while(frames.length && (ms-frames[0].info.ms>5000||frames.length>=35))frames.shift();
      if(frames.length && ms<=frames.at(-1).info.ms)return;
      const info={ms,action};
      const media=document.querySelector('video:not([data-sat-root] video),audio');
      const stopIndex=window.__bt?.k ?? document.body.dataset.stop;
      if(Number.isInteger(+stopIndex))info.stop=+stopIndex;
      if(media && safe(media) && Number.isFinite(media.currentTime))info.time=Math.round(media.currentTime*1000);
      try{frames.push({picture:drawPreview(video,pointer,painted,canvasMode),info});}catch{close();say('Could not capture this view. Nothing was attached.');return;}
      action=undefined;status.textContent=rolling?(Math.min(ms,5000)/1000).toFixed(1)+' s':(ms/1000).toFixed(1)+' / 10 s';
    }
    function finish(){
      if(drawing && drawing.afterDraw===sampleCanvas)delete drawing.afterDraw;
      sampleCanvas=null;
      clearInterval(timer);clearTimeout(limit);listeners.abort();endStream();active=false;comment();cancel=()=>{};
    }
    function stop(){
      if(!active)return;
      finish();
      if(rolling && frames.length){
        const origin=frames[0].info.ms;
        for(const f of frames)f.info.ms-=origin;
      }
      review(frames,type);
    }
    cancel=finish;
    active=true;usePage();
    box.className='take compact';
    show(h('div',{},h('strong',{},rolling?'Rolling':'Recording'),status,button(rolling?'Keep last 5 s':'Stop',stop,'go'),button('Cancel',close)));
    box.querySelector('button')?.blur();
    const listen=(name,fn)=>window.addEventListener(name,fn,{capture:true,passive:true,signal:listeners.signal});
    for(const [name,label] of [['pointermove','move'],['pointerdown','press'],['pointerup','release']]){
      listen(name,e=>{
        if(e.composedPath().some(n=>n?.matches?.(CHROME)))return;
        if(e.target?.closest?.(privateArea)){pointer=null;return;}
        pointer={x:e.clientX,y:e.clientY,down:!!e.buttons};
        if(!action||label==='press')action=label;
      });
    }
    listen('scroll',()=>{action='scroll';});
    listen('keydown',e=>{if(!e.target?.closest?.(privateArea)&&/^Arrow|^Page(Up|Down)$/.test(e.key))action='navigate';});
    stream?.getVideoTracks()[0].addEventListener('ended',stop,{signal:listeners.signal});
    timer=setInterval(sample,period);limit=rolling?setTimeout(()=>{close();say('Rolling capture stopped after one minute.');},60000):setTimeout(stop,duration);sample();
  }
  function open(source){
    if(!box){
      host=createHost(css);
      box=h('section',{class:'take',role:'dialog','aria-label':'Record interaction',hidden:true});
      host.root.append(box);
      addEventListener('pagehide',close);
      document.addEventListener('visibilitychange',()=>{if(active && document.hidden)close();});
      document.addEventListener('show-and-tell:route',()=>{if(active)close();else close({type:'pagehide'});});
      addEventListener('keydown',e=>{
        if(e.key!=='Escape'||box.hidden||document.querySelector('[data-annotation-popup]'))return;
        e.preventDefault();e.stopImmediatePropagation();close();
      },true);
    }
    if(!box.hidden){close();return;}
    returnFocus=source;owner={};
    const saved=savedTrim();
    if(saved){
      show(h('strong',{},'Resume your trimmed recording?'),h('p',{},interactionLabel(saved.meta)+' · Check the frames before attaching.'),
        h('div',{},button('Discard',()=>{forgetTrim(saved.key);close();open(source);}),button('Review saved frames',()=>recover(saved),'go')));
      return;
    }
    show(h('div',{},h('strong',{},'Record interaction'),button('Cancel',close)),
      h('p',{},'Up to 10 seconds of layout and pointer movement. No sound or keystrokes. Trim before saving with a local comment.'),
      h('div',{},button('Start preview',()=>start('preview'),'go')),
      document.querySelector('canvas') && h('p',{},'For 3D or games, include canvas pixels. Overlays may hide content that this captures.'),
      document.querySelector('canvas') && button('Record canvas',()=>start('canvas')),
      h('p',{},'For a moment you can’t predict: use the page, and only the last 5 seconds stay in memory. Stops after one minute or when you leave.'),
      h('div',{},button('Keep last 5 seconds',()=>start('preview',true)),document.querySelector('canvas') ? button('Keep last 5 seconds of canvas',()=>start('canvas',true)) : ''),
      navigator.mediaDevices?.getDisplayMedia && h('p',{},'For full detail, choose this tab only. Everything visible on the tab you select may be recorded, including private information.'),
      navigator.mediaDevices?.getDisplayMedia && button('Capture tab',()=>start('tab')));
  }
  function deliver(local,server){
    if(!local || !server)return;
    if(uploads.has(server))return uploads.get(server);
    const image=waitingFor(local);
    if(!image)return;
    const send=async()=>{
      try{
        const body=Uint8Array.from(atob(image.split(',')[1]),c=>c.charCodeAt(0));
        const res=await fetch(endpoint+'/pictures/'+encodeURIComponent(server)+'/sequence',{method:'POST',body,signal:AbortSignal.timeout(5000),headers:{'Content-Type':'image/jpeg'}});
        if(res.ok)return true;
      }catch{}
      return false;
    };
    const task=(async()=>{
      if(!await send()){
        await new Promise(resolve=>setTimeout(resolve,600));
        if(!await send()){
          say('Comment saved. Send will retry the recording. Keep this tab open.');
          return false;
        }
      }
      forget(local);
      return true;
    })().finally(()=>uploads.delete(server));
    uploads.set(server,task);
    return task;
  }
  document.addEventListener('show-and-tell:note-saved',e=>deliver(e.detail?.local,e.detail?.server));
  async function flush(notes){
    for(const n of notes){
      if (!n.reviewContext?.interaction)continue;
      const task=uploads.get(n.id) || deliver(n.clientId,n.id);
      if(task && !await task)throw new Error('The recording is still saving. Keep the tab open and retry Send.');
    }
  }
  return {open,flush};
}

export function sequenceView(note,endpoint){
  const clip=cleanInteraction(note.reviewContext?.interaction);
  if(!clip)return;
  const panel=h('details'),title=h('summary',{},interactionLabel(clip));
  panel.append(title);
  panel.ontoggle=()=>{
    if(!panel.open || panel.childElementCount>1)return;
    const image=new Image(),preview=tile(),label=h('small',{},'Loading frames…');
    preview.style.cssText='display:block;width:100%;height:auto;border-radius:8px;margin-top:8px';
    const scrub=h('input',{type:'range',min:0,max:clip.frames.length-1,value:0,'aria-label':'Saved interaction frames'});
    scrub.style.width='100%';
    const paint=()=>{
      const n=+scrub.value,frame=clip.frames[n];
      preview.getContext('2d').drawImage(image,n%COLS*WIDTH,Math.floor(n/COLS)*HEIGHT,WIDTH,HEIGHT,0,0,WIDTH,HEIGHT);
      label.textContent=[clock(frame.ms),frame.action,frame.stop!=null?'Stop '+frame.stop:''].filter(Boolean).join(' · ');
    };
    image.onload=()=>{scrub.oninput=paint;paint();};
    image.onerror=()=>{label.textContent='No frames available. Your comment is safe.';preview.remove();scrub.remove();};
    image.src=endpoint+'/pictures/'+encodeURIComponent(note.id)+'/sequence';
    panel.append(preview,scrub,label);
  };
  return panel;
}
