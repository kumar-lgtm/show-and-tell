'use strict';
const $=id=>document.getElementById(id);
const put=(id,text)=>{$(id).textContent=text;};
const el=(tag,text,cls)=>{const n=document.createElement(tag);n.textContent=text;if(cls)n.className=cls;return n;};
const key=location.hash.slice(1);
let lastAttention, state,token,frames=[],steps=[],name='original',selection,point,approval,drag,busy=false,paused=false;
const current=()=>state.experiments.find(e=>e.name===name);
const version=n=>n==='original'?'Original':n;
const editText=e=>e.selector+' · '+e.property+' → '+e.value;
const options=values=>values.map(v=>new Option(v,v));
function tell(message,error=false) {put('status',message);$('status').className=error?'error':'';}
async function api(action,data={}) {
  const res=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
    body:JSON.stringify({action,token,name,...data})});
  const result=await res.json();
  if (!res.ok) throw Error(result.error);
  return result;
}
async function work(fn) {
  if (busy) return;
  busy=true; document.body.setAttribute('aria-busy','true');
  tell('Working locally…');
  try { await fn(); if ($('status').textContent==='Working locally…') tell('Ready'); }
  catch(e) {tell(e.message,true); if(innerWidth<900)$('status').scrollIntoView({block:'center'});}
  finally { busy=false; document.body.removeAttribute('aria-busy'); }
}
function on(id,fn) {$(id).onclick=()=>work(fn);}
function button(label,fn) {
  const b=el('button',label);b.onclick=()=>work(fn);return b;
}
function checkbox(parent,label,value,checked=false,type='checkbox') {
  const box=el('input','');box.type=type;box.value=value;box.checked=checked;
  const l=el('label','');l.append(box,document.createTextNode(label));parent.append(l);
  return box;
}
function clearApproval(){approval=null;$('approve').hidden=true;put('result','');}
function list(){
  put('project',state.assistant.name+' / '+state.entry);
  put('versions','');put('history','');put('saved','');
  for (const row of state.experiments) {
    const label=row.name+' · '+row.head.slice(0,8)+' · '+row.edits.slice(-2).map(editText).join(' + ');
    if (row.status==='open'&&!row.stale) checkbox($('versions'),label,row.name,frames.some(f=>f.name===row.name));
    else $('history').append(el('div',label+' · '+(row.stale && row.status==='open'?'stale':row.status),'card'));
  }
  if (!$('versions').childElementCount) put('versions','New versions will appear here. Your original stays untouched until approval.');
  for (const rule of state.rules) {
    const card=el('div',[rule.kind,rule.body,rule.path,rule.page,rule.selector].filter(Boolean).join(' · ')+' ','card');
    card.append(button('Remove',async()=>{
      if (confirm('Remove this rule for all revisions?')) { state=await api('unrule',{id:rule.id,head:state.head});clearApproval();list(); }
    }));
    $('saved').append(card);
  }
}
function focus(n) {
  name=n;selection=point=drag=null;clearApproval();put('draft','');put('suggestions','');
  put('focus',version(name)+' · '+frames.find(f=>f.name===name).head.slice(0,8));
  const scene=frames.find(f=>f.name===n).scene;
  $('scene').hidden=!scene;
  if (scene) put('graph',scene.camera+' · '+scene.objects.join(' / '));
  $('editor').hidden=true;
  $('review').hidden=name==='original';
  for (const lane of $('lanes').children) {
    lane.classList.toggle('active',lane.dataset.name===name);
    lane.querySelectorAll('i:not(.pin)').forEach(i=>i.remove());
  }
  $('note').value='';
  if (name==='original') return;
  const row=current();
  put('edits','');put('notes','');put('sources','');
  for (const edit of row.edits) $('edits').append(el('div',editText(edit),'card'));
  for (const note of row.notes) {
    const card=el('div',note.body+' ','card');
    card.append(button('Replay '+note.screen,async()=>{
      $('zoom').value=note.zoom===.75?'.75':String(note.zoom||1);
      $('screen').value=note.screen;steps=note.steps;
      await compare([row],row.name);
    }));
    $('notes').append(card);
  }
  for (const other of frames.filter(f=>f.name!=='original'&&f.name!==name)) {
    const row=state.experiments.find(r=>r.name===other.name);
    for (const [i,edit] of row.edits.entries())
      checkbox($('sources'),row.name+' · '+editText(edit),row.name+':'+i);
  }
  if (!$('sources').childElementCount) put('sources','Compare at least two experiments to combine them.');
}
function marker(parent,x,y,w,h) {
  const m=el('i','','');
  m.style.left=x*100+'%';m.style.top=y*100+'%';
  if(w===undefined) m.className='pin';
  else {m.style.width=w*100+'%';m.style.height=h*100+'%';}
  parent.append(m);
}
function paint(frame){
  const {image,name:n,head,width,height,metrics:m}=frame;
  const card=el('article','');card.dataset.name=n;
  const title=el('div','','row between');
  title.append(button(version(n),async()=>focus(n)),el('small',head.slice(0,8)),button('Expand',async()=>{
    const show=frame=>{$('full').src=frame.image;$('full').alt=version(frame.name)+' · '+frame.head.slice(0,8);};
    put('switcher','');
    for (const other of frames) $('switcher').append(button(version(other.name),async()=>show(other)));
    $('switcher').append(button('Close',async()=>$('large').close()));
    show(frame);$('large').showModal();
  }));
  const shot=el('div','','shot');shot.style.width=width+'px';
  const img=el('img','');img.alt=version(n)+' preview';img.src=image;img.draggable=false;
  shot.append(img);
  const row=state.experiments.find(e=>e.name===n);
  for(const note of row?.notes||[]) if (note.screen===frame.screen && JSON.stringify(note.steps)===JSON.stringify(steps))
    marker(shot,...note.point);
  const xy=e=>{
    const r=shot.getBoundingClientRect(),clamp=v=>Math.max(0,Math.min(.9999,v));
    return [clamp((e.clientX-r.x)/r.width),clamp((e.clientY-r.y)/r.height)];
  };
  let start;
  shot.onpointerdown=e=>{if (!busy) {start=xy(e);shot.setPointerCapture(e.pointerId);}};
  shot.onpointercancel=()=>{start=null;};
  shot.onpointerup=e=>{
    if (!start||busy) return;
    const from=start,to=xy(e);start=null;
    work(async()=>{
      const tool=$('tool').value;
      if (tool==='click') return step({point:from});
      focus(n);point=from;
      const css=frame.layout;
      const dx=Math.round((to[0]-from[0])*css.width),dy=Math.round((to[1]-from[1])*css.height);
      if (tool==='sketch') {
        marker(shot,Math.min(from[0],to[0]),Math.min(from[1],to[1]),Math.abs(dx)/css.width,Math.abs(dy)/css.height);
        $('note').value='Box at '+Math.round(css.x+Math.min(from[0],to[0])*css.width)+', '+Math.round(css.y+Math.min(from[1],to[1])*css.height)+' · '+Math.abs(dx)+' × '+Math.abs(dy)+'px. ';
        tell(n==='original'?'Sketch on an experiment to attach a note.':'Describe your sketch and choose Change this.');
        return;
      }
      selection=await api('select',{point:from});
      const s=selection;
      marker(shot,(s.x-css.x)/css.width,(s.y-css.y)/css.height,s.width/css.width,s.height/css.height);
      $('selector').value=s.selector;$('editor').hidden=false;
      $('rule').value=s.text||'';
      $('property').value=s.text?'text':'font-size';$('value').value='';property();
      if (dx||dy) {
        const op=(property,value)=>({selector:s.selector,property,value});
        if (tool==='move'||tool==='resize') {
          const px=v=>typeof v==='string' && /^-?[\d.]+px$/.test(v);
          if (s.transformed) throw Error('Use numeric edits for a transformed element.');
          if (tool==='move') {
            const parts=s.styles.translate==='none'?[]:s.styles.translate.split(' ');
            if (parts.length>2||!parts.every(px)) throw Error('Drag requires a two-dimensional pixel translation.');
            const [x=0,y=0]=parts.map(parseFloat);
            drag=[op('translate',Math.round(x+dx)+'px '+Math.round(y+dy)+'px')];
          } else {
            drag=[];
            for(const [key,value,delta] of [['width',s.cssWidth,dx],['height',s.cssHeight,dy]]) {
              if (!delta) continue;
              if (!px(value)) {drag=null;throw Error('Resize requires a measurable CSS size.');}
              drag.push(op(key,Math.max(1,Math.round(parseFloat(value)+delta))+'px'));
            }
          }
        }
        if (drag) put('draft',drag.map(editText).join('\n'));
      }
      tell('Selected '+(s.object?.label||s.selector)+' in '+version(n));
      if (innerWidth<900) $('focus').scrollIntoView({block:'start'});
    });
  };
  const warnings=Object.entries(m).filter(([,v])=>v).map(([k,v])=>v+' '+k);
  card.append(title,shot,el('small',width+' × '+height+' · '+(warnings.join(' · ')||'No warnings'),'muted'));
  $('lanes').append(card);
}
const choices=()=>frames.slice(1).map(({name,head})=>({name,head}));
async function compare(rows=choices(),active=name) {
  clearApproval();
  const res=await api('compare',{choices:rows.map(({name,head})=>({name,head})),head:state.head,zoom:Number($('zoom').value),screen:$('screen').value,steps});
  token=res.token;frames=res.frames;put('lanes','');$('lanes').className=$('screen').value;
  const moment=steps.findLast(s=>s.timeline!==undefined||s.seek!==undefined);
  $('time').value=String(moment?.timeline??moment?.seek??0);
  if (moment) {
    $('player').value=moment.timeline!==undefined?'host':'media';
    $('fps').value=String(moment.fps||30);
  }
  for(const frame of frames) paint(frame);
  put('steps',steps.map(s=>JSON.stringify(s)).join(' → '));
  list();focus(frames.some(f=>f.name===active)?active:'original');
  tell('Showing '+frames.length+' of '+(state.experiments.length+1)+' versions · '+steps.length+' replay steps');
}
async function step(value) {
  const previous=steps;
  steps=value===null?[]:value==='back'?steps.slice(0,-1):[...steps,value];
  try {await compare();} catch(e) {steps=previous;throw e;}
}
async function generated({choices:rows}) {
  state=await api('state');list();
  const keep=rows.length===1 && name!=='original'?[{name,head:current().head}]:[];
  await compare([...keep,...rows],rows[0].name);
  $('lanes').scrollIntoView({block:'nearest'});
}
function property() {
  drag=null;put('draft','');
  const prop=$('property').value,s=selection;
  put('current',String(s?.styles[prop]??s?.timing[prop]??s?.[prop]??'').slice(0,50));
  $('value').placeholder=prop==='slot'?'Position from 1':prop==='text'?'New copy or A | B | C':prop.includes('color')?'#182434':prop.includes('duration')?'0.4s':'16px | 20px';
}
$('property').onchange=()=>{$('value').value='';property();};
$('value').oninput=property;
on('branch',async()=>generated(await api('branch')));
on('handoff',async()=>{
  const data=await api('brief');
  const href=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}));
  const a=el('a','');a.href=href;a.download=name+'-brief.json';a.click();
  setTimeout(()=>URL.revokeObjectURL(href),10000);
});
on('generate',async()=>{
  const variants=drag?[drag]:$('value').value.split('|').map(v=>[{selector:selection.selector,property:$('property').value,value:v.trim()}]);
  await generated(await api('generate',{variants}));
});
on('suggest',async()=>{
  put('suggestions','');
  const result=await api('suggest',{count:Number($('count').value),brief:$('brief').value});
  for (const v of result.variants) $('suggestions').append(el('div',v.map(editText).join(', '),'card'));
  $('suggestions').append(button('Try these edits',async()=>generated(await api('generate',{variants:result.variants}))));
  tell(result.cached?'Reused this suggestion.':'Review the proposed changes before trying them.');
});
on('combine',async()=>{
  const checked=[...$('sources').querySelectorAll(':checked')].map(c=>c.value.split(':'));
  if(new Set(checked.map(([s])=>s)).size!==1) throw Error('Select changes from one other version.');
  await generated(await api('combine',{source:checked[0][0],indices:checked.map(([,i])=>Number(i))}));
});
for (const id of ['keep','change']) on(id,async()=>{
  if (!point) throw Error('Select a point or sketch a box first.');
  const text=$('note').value.trim();
  if (id==='change'&&!text) throw Error('Describe the change.');
  state=await api('note',{point,sketch:!selection,body:(id==='keep'?'Keep ':'Change ')+(selection?.object?.label||selection?.selector||'this')+(text?' · '+text:'')});
  await compare();
});
$('samples').oninput=clearApproval;
on('check',async()=>{
  clearApproval();
  const times=$('samples').value.trim();
  const report=await api('check',{samples:times?times.split(',').map(Number):[]});
  approval=report.approval;
  put('result',report.checks.length?report.checks.join('\n'):'Checked '+report.screens.join(', ')+'. Review '+report.files.join(', ')+' and any warnings before approving.');
  $('approve').hidden=!approval;
  if(approval)put('approve','Approve '+approval.head.slice(0,8));
});
on('approve',async()=>{
  if (!approval || !confirm('Fast-forward the original to '+approval.head+'?')) return;
  const result=await api('approve',approval);
  state=await api('state');steps=[];await compare([]);
  tell('Approved '+result.approved.slice(0,8)+'. '+(result.warning||'Nothing pushed.'));
});
on('reject',async()=>{
  if(!confirm('Set aside this version? The branch and files stay available.')) return;
  const rest=choices().filter(c=>c.name!==name);
  state=await api('reject');await compare(rest);
});
$('kind').onchange=()=>{
  const kind=$('kind').value, hard=['lock','preserve'].includes(kind);
  $('pathLabel').hidden=!hard;$('ruleLabel').hidden=kind==='lock'||kind==='region';$('scope').hidden=hard||kind==='region';
};
on('saveRule',async()=>{
  const kind=$('kind').value,scope=$('scope').value,rule={kind,head:state.head};
  if (!['lock','region'].includes(kind)) rule.body=$('rule').value;
  if (['lock','preserve'].includes(kind)) rule.path=$('path').value;
  else if (scope!=='global'||kind==='region') {
    rule.page=state.entry==='index.html'?'/':'/'+state.entry;
    if(scope==='target'||kind==='region') {
      if(!selection)throw Error('Select an element first.');
      rule.selector=selection.selector;
    }
  }
  state=await api('rule',rule);clearApproval();list();tell('Saved for this Git project.');
});
on('compare',async()=>{
  const selected=[...$('versions').querySelectorAll(':checked')].map(c=>state.experiments.find(r=>r.name===c.value));
  await compare(selected,selected[0]?.name||'original');
});
on('refresh',async()=>{state=await api('state');steps=[];list();await compare([]);});
$('zoom').onchange=()=>work(()=>compare());
$('screen').onchange=()=>work(async()=>{steps=[];await compare();});
$('key').append(...options(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Space','Enter','Escape','Tab',...'abcdefghijklmnopqrstuvwxyz']));
$('key').onchange=()=>work(async()=>{const key=$('key').value;$('key').value='';if(key)await step({key,hold:Number($('duration').value)});});
on('reset',()=>step(null));on('undo',()=>step('back'));
on('up',()=>step({scroll:-540}));on('down',()=>step({scroll:540}));
for (const [id,by] of [['prev',-1],['seek',0],['next',1]]) on(id,async()=>{
  const fps=Number($('fps').value);
  const time=Math.max(0,Number($('time').value)+by/fps);
  if (!(fps>=1 && fps<=240)) throw Error('Choose a frame rate from 1 to 240.');
  const action=$('player').value==='host'?{timeline:time,fps}:{seek:time,selector:selection?.selector,fps};
  const last=steps.at(-1);
  if(last&&(last.seek!==undefined||last.timeline!==undefined)){
    if (!action.selector && last.selector) action.selector=last.selector;
    const previous=steps;
    steps=steps.slice(0,-1);
    try { await step(action); } catch(e) {steps=previous;throw e;}
  } else await step(action);
  $('time').value=String(time);
});

async function pulse(pictureId) {
  const {status:s,attention,count}=await api('pulse',{pictureId,open:$('queue').open});
  paused=s.paused;$('pause').hidden=!s.enabled;
  put('pause',paused?'Resume suggestions':'Pause suggestions');
  put('usage',s.enabled?s.agent+' · '+(s.working?'Working':s.used+'/'+s.limit+' runs'):'Local edits only');
  put('inbox','Inbox ('+count+(count===50?'+':'')+')');
  const u=s.usage;
  put('budget',s.today.runs+' launches today · '+s.today.local+' local edits · Studio '+(u.metered===u.runs?(u.tokens||0)+' tokens':'tokens unknown')+' · '+(u.priced===u.runs?'$'+(u.usd||0).toFixed(4):'cost unknown'));
  if (!$('queue').open || pictureId || !attention) return attention;
  const latest=JSON.stringify(attention);
  if (lastAttention===latest) return attention;
  lastAttention=latest;
  put('attention','');
  if (!attention.length) put('attention','No decisions waiting in the connected project.');
  for (const row of attention) {
    const card=el('div',row.action+' · '+row.title,'card');
    card.append(el('p',row.detail));
    if (row.action==='Check') card.append(button('Show evidence',async()=>{
      const fresh=(await pulse(row.id)).find(r=>r.id===row.id);
      for (const k of ['before','after']) if (fresh?.[k]) {
        const img=el('img','');img.src=fresh[k];img.alt=k;card.append(img);
      }
    }));
    $('attention').append(card);
  }
  $('attention').append(el('p','Answer live notes in the project toolbar.'));
}
$('pause').onclick=async()=>{try{await api(paused?'resume':'pause');await pulse();}catch(e){tell(e.message,true);}};
$('inbox').onclick=()=>{$('queue').showModal();pulse().catch(e=>tell(e.message,true));};
$('close').onclick=()=>$('queue').close();
work(async()=>{
  state=await api('state');
  $('property').append(...options(['text',...state.properties.filter(p=>p!=='text')]));
  $('path').value=state.entry;
  $('assistant').hidden=!state.assistant.enabled;
  put('disclosure','Sends only this element’s text, size, style, timing, relevant rules and direction to '+state.assistant.agent+'.');
  await pulse();
  setInterval(()=>{if(!document.hidden) pulse().catch(()=>{});},6000);
  await compare([]);
});
