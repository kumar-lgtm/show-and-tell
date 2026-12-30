import { variationComment } from '../server/variation.js';
export { parameters } from '../server/variation.js';

export function variations(fields,save,button) {
  const root=document.documentElement;
  const slots={ A:fields.map(f=>f.from), B:fields.map(f=>f.from) };
  const sources=fields.map(()=>'A');
  const selected=i=>slots[current==='Mix'?sources[i]:current][i];
  const originals=fields.map(({property})=>[root.style.getPropertyValue(property),root.style.getPropertyPriority(property)]);
  let current='B', written=[], pending=false, closed=false;
  function restore() {
    fields.forEach(({property},i)=>{
      if (!written[i] || root.style.getPropertyValue(property)!==written[i] || root.style.getPropertyPriority(property)!=='important') return;
      const [value,priority]=originals[i];
      if (value) root.style.setProperty(property,value,priority); else root.style.removeProperty(property);
    });
    written=[];
  }
  const intro=document.createElement('p');
  intro.textContent='Compare two previews here. Closing restores the page. Save a note to request the selected changes.';
  const choices=document.createElement('div');
  choices.style.cssText='display:flex;gap:6px;margin:10px 0';
  choices.style.flexWrap='wrap';
  const names=fields.length>1?['A','B','Mix']:['A','B'];
  const switches=names.map(k=>button(k==='Mix'?'Mix':'Preview '+k,()=>{current=k;paint();}));
  choices.append(...switches,button('Reset',()=>{
    if(current==='Mix') sources.fill('A');
    else slots[current]=fields.map(f=>f.from);
    paint();
  }));
  const rows=fields.map((f,i)=>{
    const label=document.createElement('div'), value=document.createElement('div'), slider=document.createElement('input');
    label.style.cssText='margin:8px 0';
    const source=document.createElement('select');
    source.setAttribute('aria-label',f.label+' source');
    source.style.cssText='width:100%;min-height:36px;margin:4px 0;font:inherit;color:inherit;background:var(--sk-surface);border:1px solid var(--sk-hairline);border-radius:6px';
    source.add(new Option('A','A'));source.add(new Option('B','B'));
    source.onchange=()=>{sources[i]=source.value;paint();};
    Object.assign(slider,{type:'range',min:f.min,max:f.max,step:f.step});
    slider.style.cssText='width:100%;height:32px;margin:0;cursor:pointer';
    slider.setAttribute('aria-label',f.label);
    slider.oninput=()=>{
      if (current==='Mix') return;
      // Range inputs normalize literals such as .5s to 0.5s. Returning to the
      // starting value must remove the change from this preview.
      slots[current][i]=slider.valueAsNumber===parseFloat(f.from)?f.from:slider.value+f.unit;
      paint();
    };
    label.append(value,slider,source);
    return {label,slider,source,value};
  });
  const error=document.createElement('p');error.setAttribute('role','alert');
  const add=button('Save as note',async()=>{
    if (pending) return;
    const changes=fields.flatMap(({property,from},i)=>selected(i)===from?[]:[{property,from,to:selected(i)}]);
    const variation={choice:current,changes};
    const comment=variationComment(variation);
    if (!comment) { error.textContent='Choose a different value within the available range.'; return; }
    pending=true;paint();
    try { await save(comment,variation); }
    catch { pending=false;paint();error.textContent='Could not save the preview. Check the connection and try again.'; }
  },'primary');
  function paint(){
    if (closed) return;
    restore();
    switches.forEach((b,i)=>b.setAttribute('aria-pressed',String(names[i]===current)));
    fields.forEach(({property,label,from},i)=>{
      const choice=selected(i), row=rows[i], mixing=current==='Mix';
      if (choice!==from) { root.style.setProperty(property,choice,'important');written[i]=choice; }
      row.slider.hidden=mixing;row.source.hidden=!mixing;
      row.slider.value=String(parseFloat(choice));
      row.value.textContent=label+' · '+choice;
      if (mixing) {
        row.source.options[0].text='A · '+slots.A[i];
        row.source.options[1].text='B · '+slots.B[i];
        row.source.value=sources[i];
      }
    });
    add.disabled=pending || !written.length;
    error.textContent='';
  }
  paint();
  return { close(){closed=true;restore();}, mount(body){ body.append(intro,choices,...rows.map(r=>r.label),add,error); } };
}
