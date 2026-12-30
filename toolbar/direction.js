import { profiles } from '../server/review-profiles.js';

export const modes = {
  handle: ['Handle it','Edit now. Measured fixes can close automatically.'],
  revise: ['Revise','Edit now. You approve each result.'],
  explain: ['Explain','Explain the current implementation without editing.'],
  critique: ['Critique','Review the target and suggest changes without editing.'],
  propose: ['Propose','Read only until you choose Go ahead. Then edit for your review.'],
  explore: ['Explore','Compare ideas in one read-only reply. No edits.'],
};
const cap = s => s[0].toUpperCase()+s.slice(1);
export const directionCSS = `
  .policy{border:1px solid var(--sk-hairline);border-radius:10px;padding:10px 12px;margin:0 0 12px;font-size:13px}
  .policy summary{cursor:pointer;font-weight:650;line-height:1.5;overflow-wrap:anywhere}
  .policy label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:9px 0}
  .policy input,.policy select{color:inherit;font:inherit;margin:0;background:var(--sk-surface);border-radius:6px;border:1px solid var(--sk-hairline);padding:5px 8px}
  .policy select{max-width:60%;min-height:34px}
  .policy input[type=number]{width:64px}
  .policy input:is([name=tokens],[name=usd]){width:96px;max-width:46%}
  .policy textarea{box-sizing:border-box;display:block;width:100%;min-height:64px;resize:vertical;font:inherit;background:var(--sk-surface);color:inherit;border-radius:6px;border:1px solid var(--sk-hairline);padding:8px;margin:8px 0}
  .policy [hidden]{display:none}
  .policy input[type=checkbox]{accent-color:var(--aw-accent);width:17px;height:17px}
  .policy .detail,.work-panel .meter{color:var(--sk-text-2);font-size:12px;line-height:1.45;overflow-wrap:anywhere}
  .policy .detail{margin:6px 0 10px}
  .policy button,.work-panel .stop-job{padding:8px 10px;border-radius:7px;cursor:pointer;color:var(--sk-text);background:var(--sk-raised);font:inherit;font-weight:650}
  .work-panel .stop-job{margin-bottom:10px;color:var(--aw-accent)}
  .policy :is(input,textarea,select,summary,button):focus-visible{outline:2px solid var(--sk-focus);outline-offset:2px}
  @media(pointer:coarse){.policy label,.policy summary,.policy button,.work-panel .stop-job{min-height:40px;align-content:center}}
`;

export function directionPanel(body, el, control) {
  const box=el('details','policy'), title=el('summary'), meter=el('p','meter'), stop=el('button','stop-job','Stop work and pause');
  box.append(title);
  const controls={};
  function field(key, label, type, options) {
    const row=el('label','',label), input=el(type==='select'?'select':'input');
    controls[key]=input;
    if (options) for (const [value,name] of options) input.add(new Option(name,value));
    else input.type=type;
    input.name=key;
    row.append(input);box.append(row);
    return input;
  }
  const mode=field('mode','Next Send','select',Object.entries(modes).map(([k,[v]])=>[k,v]));
  const detail=el('p','detail');box.append(detail);
  const preset=field('profile','Budget','select',Object.keys(profiles).map(k=>[k,cap(k)]));
  const runs=field('runs','Runs per Send','number');
  runs.min='0';runs.max='1000';runs.required=true;
  const tokens=field('tokens','Tokens per Send','number'), usd=field('usd','USD per Send','number');
  for (const input of [tokens,usd]) { input.min='0';input.placeholder='Off'; }
  tokens.max='1000000000000';usd.max='1000000';usd.step='0.0001';
  const caution=el('p','detail','Limits apply between runs. A run can exceed them. Missing usage stops the next provider run.');
  box.append(caution);
  const variations=field('variations','Ideas to compare','select',[1,2,3].map(i=>[i,i]));
  field('local','Exact local edits','checkbox');
  field('group','Group related sizes','checkbox');
  field('planner','Allow planning runs','checkbox');
  field('repair','One build repair','checkbox');
  field('history','Save 24 private comparisons','checkbox');
  const save=el('button','','Save for this project');
  save.type=stop.type='button';
  const hint=el('p','detail','A run is one agent launch, including plans and repairs. Zero allows only local edits. Existing jobs keep their settings.');
  box.append(hint,save);
  const steer=el('details','policy'), correction=el('textarea'), redirect=el('button','','Stop and redirect');
  redirect.type='button';
  correction.setAttribute('aria-label','New direction for this note');
  correction.maxLength=500;
  steer.append(el('summary','','Change direction'),correction,
    el('p','detail','Stops this run and pauses the queue. Check for partial edits before resuming. The next run uses the same budget.'),redirect);
  body.prepend(box,meter,stop,steer);
  box.hidden=meter.hidden=stop.hidden=steer.hidden=true;
  let previous='', active, attemptId;
  function explain() {
    detail.textContent=modes[mode.value][1];
    variations.parentElement.hidden=mode.value!=='explore';
  }
  function populate(values) {
    for (const [k,v] of Object.entries(values)) {
      const input=controls[k];
      if (!input) continue;
      if (input.type==='checkbox') input.checked=v; else input.value=v;
    }
    explain();
  }
  mode.onchange=explain;
  preset.onchange=()=>populate(profiles[preset.value]);
  save.onclick=async()=>{
    if (![runs,tokens,usd].every(input=>input.reportValidity())) return;
    const preferences=Object.fromEntries(Object.entries(controls).map(([k,input])=>
      [k,input.type==='checkbox'?input.checked:input.type==='number'?(input.value===''?null:input.valueAsNumber):
        k==='variations'?Number(input.value):input.value]));
    if (await control('settings',save,undefined,{preferences})) {
      previous='';box.open=false;title.focus();
    }
  };
  stop.onclick=()=>control('stop',stop,active,{attemptId});
  redirect.onclick=()=>{
    const instruction=correction.value.trim();
    if (!instruction) return correction.focus();
    return control('redirect',redirect,active,{attemptId,instruction});
  };
  return status=>{
    const { preferences:p,usage:u,batch:b }=status;
    box.hidden=meter.hidden=!p || !u;
    active=status.activeId;
    if (attemptId!==status.attemptId) {
      attemptId=status.attemptId;
      steer.open=false;
      correction.value='';
    }
    steer.hidden=!status.canRedirect;
    stop.hidden=!active;
    if (box.hidden) return;
    title.textContent=status.localOnly?'Local edits only · Review each change':modes[p.mode][0]+' · '+cap(p.profile)+' · '+p.runs+' runs';
    if (previous!==JSON.stringify(p)) { populate(p);previous=JSON.stringify(p); }
    if (status.localOnly) {
      for (const [key,input] of Object.entries(controls)) if (key!=='history') input.parentElement.hidden=true;
      detail.textContent='Only exact text and style edits can run. Review each change before accepting.';
      hint.hidden=caution.hidden=true;
    }
    const complete=(u,field)=>u.runs-(u.localPlans||0)===u[field];
    const parts=[
      b && 'Last Send '+b.used+'/'+b.limit+' runs, '+b.local+' local',
      b?.tokens!=null && (complete(b.usage,'metered')?(b.usage.tokens||0).toLocaleString()+'/'+b.tokens.toLocaleString()+' tokens':'Token total unavailable'),
      b?.usd!=null && (complete(b.usage,'priced')?'$'+(b.usage.usd||0).toFixed(4)+' of $'+b.usd:'Cost unavailable'),
      'Today '+u.runs+(status.dailyLimit==null?'':'/'+status.dailyLimit)+' runs, '+u.local+' local',
      u.localPlans && u.localPlans+' local planning runs',
      u.metered && u.tokens.toLocaleString()+' tokens reported',
      u.runs-u.localPlans>u.metered && (u.runs-u.localPlans-u.metered)+' without token totals',
      u.priced && '$'+u.usd.toFixed(3)+' reported for '+u.priced+' runs',
      status.daily?.tokens!=null && 'Daily stop at '+status.daily.tokens.toLocaleString()+' tokens',
      status.daily?.usd!=null && 'Daily stop at $'+status.daily.usd,
    ];
    meter.textContent=parts.filter(Boolean).join(' · ');
  };
}
