// Work in layout coordinates. On a phone the visual viewport can be both
// smaller than the page and offset from it after focusing the textarea.
export function locateEditor(target, press, size, view, bar, sheet=false) {
  const {width:w,height:h}=size, margin=view.width<640?20:12;
  const left=view.left+margin, right=Math.max(left,view.left+view.width-w-margin);
  const top=view.top+12, bottom=Math.max(top,view.top+view.height-h-12);
  const clip=(v,a,b)=>Math.min(b,Math.max(v,a));
  const rect=target && Number.isFinite(target.left) ? {
    left:target.left,top:target.top,right:target.right??target.left+target.width,bottom:target.bottom??target.top+target.height
  } : null;
  const pin={left:press.x-20,right:press.x+20,top:press.y-20,bottom:press.y+20};
  const r=rect||pin;
  const candidates=[[r.left,r.bottom+12],[r.left,r.top-h-12],[r.right+12,r.top],[r.left-w-12,r.top],
    [press.x+22,press.y+22],[press.x-w-22,press.y-h-22]];
  const xs=sheet?[(left+right)/2]:[left,right,clip(r.left,left,right)];
  for(const x of xs) for(const y of [bottom,top,bar?.top-h-12,bar?.bottom+12])
    if(Number.isFinite(y))candidates.push([x,y]);
  const score=([x,y])=>{
    x=clip(sheet?(left+right)/2:x,left,right);y=clip(y,top,bottom);
    const overlap=b=>!b?0:Math.max(0,Math.min(b.right,x+w)-Math.max(b.left,x))*Math.max(0,Math.min(b.bottom,y+h)-Math.max(b.top,y));
    const cost=overlap(pin)*1000+overlap(bar)*30+overlap(r)*4+(sheet?(bottom-y)*2:0);
    return {left:Math.round(x),top:Math.round(y),cost};
  };
  return candidates.map(score).sort((a,b)=>a.cost-b.cost)[0];
}

export function watchEditor(box,getRect,at,bar) {
  const vv=window.visualViewport;
  let queued=0;
  const update=()=>{
    queued=0;
    if(!box.isConnected)return;
    const view={left:vv?.offsetLeft||0,top:vv?.offsetTop||0,width:vv?.width||innerWidth,height:vv?.height||innerHeight};
    const sheet=matchMedia('(pointer:coarse)').matches && view.width<640;
    box.toggleAttribute('data-sheet',sheet);
    box.style.maxHeight=Math.max(64,view.height-24)+'px';
    box.style.setProperty('--sat-visible',Math.max(140,view.width-(view.width<640?40:24))+'px');
    const spot=locateEditor(getRect(),at,{width:box.offsetWidth,height:box.offsetHeight},view,bar?.getBoundingClientRect(),sheet);
    box.style.translate='';
    box.style.left=spot.left+'px';box.style.top=spot.top+'px';
  };
  const queue=()=>{ if(!queued)queued=requestAnimationFrame(update); };
  const ro=new ResizeObserver(queue);
  ro.observe(box);
  window.addEventListener('resize',queue);
  vv?.addEventListener('resize',queue);vv?.addEventListener('scroll',queue);
  update();
  return {update,stop(){
    ro.disconnect();cancelAnimationFrame(queued);window.removeEventListener('resize',queue);
    vv?.removeEventListener('resize',queue);vv?.removeEventListener('scroll',queue);
  }};
}
