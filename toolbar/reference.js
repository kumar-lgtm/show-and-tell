import { wordsKey } from '../server/view.js';
import { pageRect } from './selector.js';

const exclude='[data-private],[data-show-and-tell-private],[data-feedback-toolbar],#sat-root,input,textarea,select,[contenteditable]';
const container='article,li,tr,[role=row],[role=listitem],[role=article]';
const names='h1,h2,h3,h4,h5,h6,[role=heading],th,[role=rowheader]';
const controls='button,a[href],[role=button],[role=link],[role=tab]';
function groupName(n){
  const title=n.querySelector(names);
  if(!title||title.closest(exclude)||title.closest(container)!==n)return;
  if(title.querySelector(exclude))return;
  const text=title.textContent.trim();
  return text && wordsKey(text);
}
// A repeated "Edit" is not an identity. A changed caption cannot grant
// permission to move a comment. Only use the title hash as a guard.
export function controlGroup(el){
  if(!el?.matches?.(controls) || el.closest(exclude) || el.querySelector(exclude))return;
  const group=el.closest(container);
  if(!group || group.matches('[data-anchor],[data-record-id],[data-row-key]'))return;
  const title=groupName(group);
  if(!title)return;
  return {title,tag:el.localName,caption:wordsKey(el.textContent||el.getAttribute('aria-label')||'')};
}
export function groupMatches(a,el){
  const original=a?.reviewContext?.group;
  if(!original || a.edit || a.copy || a.tweak)return true;
  const found=controlGroup(el);
  if(!found || found.title!==original.title || found.tag!==original.tag || found.caption!==original.caption)return false;
  const root=el.getRootNode(),items=root.querySelectorAll(container);
  if(items.length>500)return false;
  const groups=[...items].filter(g=>!g.closest(exclude) && groupName(g)===original.title && g.getClientRects().length);
  return groups.length===1 && [...groups[0].querySelectorAll(controls)].filter(n=>
    n.localName===original.tag && n.getClientRects().length && controlGroup(n)?.caption===original.caption).length===1;
}
// A reference map made of normalized rectangles. No DOM, text or input
// values are copied into a screenshot. Captured only when starting a note.
export function referenceMap(el){
  if(!el?.closest || el.closest(exclude) || !innerWidth || !innerHeight)return;
  const rect=n=>{
    const r=pageRect(n);
    if(!r.width||!r.height||r.bottom<=0||r.right<=0||r.top>=innerHeight||r.left>=innerWidth)return;
    return [r.left/innerWidth,r.top/innerHeight,r.width/innerWidth,r.height/innerHeight].map(x=>Math.round(100*x));
  };
  const target=rect(el);
  if(!target)return;
  const list=[target];
  for(const n of [...el.ownerDocument.querySelectorAll('h1,h2,h3,p,button,img,video,canvas,section,article')].slice(0,100)){
    if(n===el||n.closest(exclude))continue;
    const pos=rect(n);
    if(pos)list.push(pos);
    if(list.length===25)break;
  }
  return list;
}
export function mapPreview(a){
  const list=a.reviewContext?.map;
  if(!Array.isArray(list)||!list.length||list.length>25)return;
  const c=document.createElement('canvas');
  c.width=128;c.height=78;
  c.style.cssText='width:54px;height:33px;display:block;border-radius:4px;flex:none';
  c.setAttribute('aria-hidden','true');
  const ctx=c.getContext('2d');
  if (!ctx) return;
  ctx.fillStyle='#37334e';ctx.fillRect(0,0,c.width,c.height);
  for(let i=list.length-1;i>=0;i--){
    const b=list[i];
    if(!Array.isArray(b)||b.length!==4||!b.every(x=>Number.isInteger(x)&&Math.abs(x)<100000))return;
    const [x,y,w,h]=b;
    ctx.fillStyle=i?'#aba3ca4f':'#ff704b';
    const left=x*1.28,top=y*.78,width=Math.max(w*1.28,4),height=Math.max(h*.78,4);
    if(i || width*height < 4700)ctx.fillRect(left,top,width,height);
    else {ctx.strokeStyle='#ff704b';ctx.lineWidth=4;ctx.strokeRect(left+2,top+2,width-4,height-4);}
  }
  const pos=a.point?.display;
  if(pos && [pos.x,pos.y].every(Number.isFinite)){
    const [x,y,w,h]=list[0];
    ctx.fillStyle='#ff724f';ctx.beginPath();ctx.arc((x+w*pos.x/100)*1.28,(y+h*pos.y/100)*.78,6,0,Math.PI*2);ctx.fill();
  }
  return c;
}
