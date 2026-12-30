// A proposal is data. It cannot supply markup, arbitrary CSS or a path.
const lengths=/^(?:0|[1-9]\d{0,3})(?:\.\d{1,2})?(?:px|rem|%|vh|vw)$/;
const seconds=/^\d{1,4}(?:\.\d{1,3})?(?:ms|s)$/;
const color=/^#(?:[\da-f]{3}|[\da-f]{6})$/i;
const number=/^\d{1,5}(?:\.\d{1,3})?$/;
const formats={
  width:lengths,height:lengths,'font-size':lengths,padding:lengths,gap:lengths,margin:lengths,
  'letter-spacing':lengths,'border-radius':lengths,color,'background-color':color,
  'text-align':/^(left|right|center|start|end)$/,order:/^-?\d{1,3}$/,
  slot:/^[1-9]\d{0,2}$/,
  translate:/^-?\d{1,4}px -?\d{1,4}px$/,
  'animation-duration':seconds,'animation-delay':seconds,'transition-duration':seconds,
  'animation-timing-function':/^(linear|ease|ease-in|ease-out|ease-in-out)$/,
  'data-start':number,'data-duration':number,'data-volume':/^(?:0(?:\.\d{1,3})?|1)$/,
  text:/^[^<>{}\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]{1,300}$/u,
};
export const properties=Object.keys(formats);
export function validateEdit(change) {
  const {selector,property,value}=change||{};
  if (typeof selector!=='string' || selector.length>240 ||
      !selector.split(' > ').every(s=>/^(?:[a-z][\w-]*(?::nth-child\(\d{1,4}\))?|[.#][a-z_][\w-]*)$/i.test(s)) ||
      typeof property!=='string'||!Object.hasOwn(formats,property)||typeof value!=='string'||
      !formats[property].test(value)||!value.trim()) throw Error('Use a single static target and a supported literal value');
  return {selector,property,value};
}

// Run only on an empty, network-blocked Chromium page. Parse inert copies,
// then compare the complete parsed trees. Only the requested node may differ.
// This preserves source formatting and refuses script-generated targets.
function patch({html,edits}) {
  const parse=s=>new DOMParser().parseFromString(s,'text/html');
  for (const {property,selector,value} of edits) {
    const doc=parse(html), targets=doc.querySelectorAll(selector);
    if (targets.length!==1) throw Error('Select one element present in the static HTML');
    const el=targets[0];
    if (!doc.body.contains(el) || el.closest('script,style,textarea,template,noscript,iframe,object,input,select,[contenteditable],[data-private],[data-show-and-tell-private]'))
      throw Error('Choose a public page element');
    // Only move complete authored siblings. Both the source bytes and
    // the parsed result must agree. Moving JS or private fields is unsafe.
    if (property==='slot') {
      const siblings=[...el.parentElement.children];
      const index=Number(value)-1,was=siblings.indexOf(el);
      if (!selector.startsWith('#') || selector.includes(' ') || !el.id ||
          !['SECTION','ARTICLE','LI','DIV'].includes(el.tagName) ||
          new Set(siblings.map(n=>n.id)).size!==siblings.length ||
          !siblings[index] || was===index || siblings.length>64 ||
          siblings.some(n=>n.tagName!==el.tagName || !n.id ||
            n.matches('[data-private],[data-show-and-tell-private]') ||
            n.querySelector('script,style,iframe,object,input,select,textarea,[contenteditable],[data-private],[data-show-and-tell-private]')))
        throw Error('Choose a different slot among same-type sections with unique IDs');
      const original=siblings.map(n=>n.outerHTML);
      const moved=[...siblings];
      moved.splice(was,1); moved.splice(index,0,el);
      let offset=0,output='';
      for (const [i,source] of original.entries()) {
        const at=html.indexOf(source);
        if (at<offset || html.lastIndexOf(source)!==at) throw Error('Cannot isolate complete sections in this source');
        output+=html.slice(offset,at)+moved[i].outerHTML;
        offset=at+source.length;
      }
      output+=html.slice(offset);
      const slots=siblings.map(node=>{const marker=doc.createComment('slot');node.replaceWith(marker);return marker;});
      slots.forEach((marker,i)=>marker.replaceWith(moved[i]));
      if (parse(output).documentElement.outerHTML!==doc.documentElement.outerHTML)
        throw Error('Cannot verify section order');
      html=output;
      continue;
    }
    let from,to;
    if (property==='text') {
      if (el.childNodes.length!==1 || el.firstChild.nodeType!==3 || !el.textContent.trim())
        throw Error('Select a single plain text element');
      from='>'+el.textContent+'<';
      el.textContent=value;
      to='>'+el.innerHTML+'<';
    } else if (property.startsWith('data-')) {
      const old=el.getAttribute(property);
      if (!/^\d+(?:\.\d+)?$/.test(old)) throw Error('Choose an existing numeric attribute');
      from=property+'="'+old+'"';
      to=property+'="'+value+'"';
      el.setAttribute(property,value);
    } else {
      if (!CSS.supports(property,value)) throw Error('Unsupported CSS value for '+property);
      from='</head>';
      const tag=doc.createElement('style');
      tag.setAttribute('data-show-direction','');
      tag.textContent=selector+' { '+property+': '+value+'; }';
      doc.head.appendChild(tag);
      to=tag.outerHTML+from;
    }
    if (from===to || !html.includes(from)) throw Error('The original literal is unchanged or encoded.');
    // A selector can disambiguate a repeated caption or duration. Limit
    // re-parses, and require exactly one candidate matching the entire DOM.
    const expected=doc.documentElement.outerHTML;
    let found=null,tries=0;
    for (let at=html.indexOf(from);at>=0;at=html.indexOf(from,at+1)) {
      if (++tries>16) throw Error('Too many repeated literals. Edit the source directly.');
      const candidate=html.slice(0,at)+to+html.slice(at+from.length);
      if (parse(candidate).documentElement.outerHTML!==expected) continue;
      if (found) throw Error('Ambiguous source. Choose a unique literal.');
      found=candidate;
    }
    if (!found) throw Error('The source would affect a different element');
    html=found;
  }
  return html;
}
export async function editHTML(browser,html,changes) {
  if (!Array.isArray(changes) || !changes.length || changes.length>12) throw Error('Choose 1–12 changes');
  const edits=changes.map(validateEdit);
  const page=await browser.newPage({serviceWorkers:'block'});
  try {
    await page.context().route('**/*',r=>r.abort());
    return await page.evaluate(patch,{html,edits});
  } finally { await page.close(); }
}

// Coordinates are normalized to the displayed screenshot. Use short selectors
// whenever possible. Dynamic targets can still be annotated.
export function inspectElement({at,selector}) {
  let el;
  if (at) el=document.elementFromPoint(...at);
  else if (document.querySelectorAll(selector).length===1) el=document.querySelector(selector);
  if (!el || !document.body.contains(el) ||
      el.closest('input,textarea,select,[contenteditable],[data-private],[data-show-and-tell-private]')) return null;
  const path=[];
  for (let node=el;node;node=node.parentElement) {
    const unique=s=>document.querySelectorAll(s).length===1;
    const safe=t=>/^[a-z_][\w-]*$/i.test(t);
    if (safe(node.id) && unique('#'+node.id)) {path.unshift('#'+node.id);break;}
    const name=[...node.classList].find(c=>safe(c)&&unique('.'+c));
    if (name) {path.unshift('.'+name);break;}
    const tag=node.localName;
    if (unique(tag)) {path.unshift(tag);break;}
    path.unshift(tag+':nth-child('+([...node.parentNode.children].indexOf(node)+1)+')');
  }
  const {x,y,width,height}=el.getBoundingClientRect(), s=getComputedStyle(el);
  const text=el.childElementCount ? '' : (el.textContent||'').slice(0,300);
  let transformed=false;
  for(let n=el;n;n=n.parentElement) {
    const style=getComputedStyle(n);
    if (style.transform!=='none'||style.rotate!=='none'||style.scale!=='none'||Number(style.zoom)!==1)
      transformed=true;
  }
  return {selector:path.join(' > '),text,x,y,width,height,transformed,
    cssWidth:s.width,cssHeight:s.height,slot:[...el.parentElement.children].indexOf(el)+1,
    styles:Object.fromEntries(['font-size','color','background-color','gap','padding','margin','animation-duration',
      'animation-delay','animation-timing-function','text-align','translate','order'].map(k=>[k,s.getPropertyValue(k)])),
    timing:Object.fromEntries(['data-start','data-duration','data-volume'].filter(k=>el.hasAttribute(k)).map(k=>[k,el.getAttribute(k)]))};
}
