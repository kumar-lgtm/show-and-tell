// One Chromium process, separate browser contexts. Project JS only sees a
// virtual static origin. No file: navigation or HTTP server for project files.
import { realpathSync } from 'node:fs';
import { extname, join } from 'node:path';
import { readPlainFile } from './plain-file.js';
import { watchGame } from './studio-game.js';
import { loadPlaywright, seekStage } from './shots.js';

const ORIGIN = 'https://stage.invalid';
const types = {
  html:'text/html; charset=utf-8', css:'text/css', js:'text/javascript', mjs:'text/javascript',
  png:'image/png', jpg:'image/jpeg', jpeg:'image/jpeg', webp:'image/webp', avif:'image/avif',
  svg:'image/svg+xml', gif:'image/gif', ico:'image/x-icon', woff2:'font/woff2', woff:'font/woff',
  ttf:'font/ttf', otf:'font/otf', mp4:'video/mp4', webm:'video/webm', mp3:'audio/mpeg',
  ogg:'audio/ogg', wav:'audio/wav', vtt:'text/vtt', json:'application/json', glb:'model/gltf-binary',
  gltf:'model/gltf+json', bin:'application/octet-stream', wasm:'application/wasm',
};
export function asset(root, path) {
  const ext=extname(path).slice(1).toLowerCase();
  if (!Object.hasOwn(types,ext) || path.split('/').some(s=>!s || s.startsWith('.') || s==='node_modules') ||
      /[\\\0:]/.test(path) || realpathSync(join(root,path))!==join(root,path)) throw Error('Unavailable project asset');
  return {contentType:types[ext],body:readPlainFile(join(root,path),{max:96*1024*1024})};
}
export async function studioBrowser() {
  const pw=loadPlaywright();
  if (!pw) throw Error('Install Playwright with Chromium or set SHOW_AND_TELL_PLAYWRIGHT.');
  return pw.chromium.launch();
}
export const screens = {
  desktop:{width:1366,height:850}, phone:{width:390,height:844}, tablet:{width:768,height:1024},
};
export async function stage(browser, {root,entry='index.html',screen='desktop',html,tracked,game=false}) {
  root=realpathSync(root);
  if (!Object.hasOwn(screens,screen)) throw Error('Unknown screen');
  const viewport=screens[screen];
  const source=asset(root,entry);
  if (!source.contentType.startsWith('text/html')) throw Error('Choose a static HTML entry');
  const context=await browser.newContext({viewport,serviceWorkers:'block',acceptDownloads:false,
    isMobile:screen==='phone',hasTouch:screen==='phone',deviceScaleFactor:1});
  const page=await context.newPage();
  let errors=0, blocked=0, missing=0;
  page.setDefaultTimeout(4000);
  page.on('pageerror',()=>errors++);
  context.on('page',p=>p.close().catch(()=>{}));
  try {
    if (game) await watchGame(context);
    await context.routeWebSocket('**/*',s=>s.close());
    await context.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url());
      try {
        if (url.origin!==ORIGIN || req.method()!=='GET' || url.username || url.password) {
          blocked++;
          return await route.abort();
        }
        const rel=decodeURIComponent(url.pathname.slice(1)) || 'index.html';
        if (tracked && !tracked.has(rel)) throw Error('Untracked asset');
        const {body,contentType}=rel===entry ? source : asset(root,rel);
        const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers().range||'');
        if (range && /^(video|audio)\//.test(contentType)) {
          const start=Number(range[1]), end=Math.min(body.length-1,Number(range[2]||Infinity));
          if (start>end) return await route.fulfill({status:416});
          return await route.fulfill({status:206,contentType,body:body.subarray(start,end+1),
            headers:{'Accept-Ranges':'bytes','Content-Range':'bytes '+start+'-'+end+'/'+body.length}});
        }
        await route.fulfill({contentType,body:rel===entry && html!==undefined ? html : body,
          headers:{'Content-Security-Policy':"default-src 'self' data: blob:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval' blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'"}});
      } catch { missing++; await route.abort().catch(()=>{}); }
    });
    const url=ORIGIN+'/'+entry.split('/').map(encodeURIComponent).join('/');
    await page.goto(url,{timeout:12000});
    await page.waitForTimeout(120);
    function assertEntry() {
      const target=new URL(page.url());
      if (target.origin!==ORIGIN || (decodeURIComponent(target.pathname.slice(1))||'index.html')!==entry)
        throw Error('Replay left the entry page. Open the target HTML file with --entry to edit it.');
    }
    return {page,viewport,assertEntry,close:()=>context.close(),stats:()=>({errors,blocked,missing})};
  } catch(e) { await context.close(); throw e; }
}

// The phone screenshot can be scaled. CSS hit coordinates follow the
// visible viewport, while overflow is relative to the layout viewport.
export function stageLayout() {
  const root=document.scrollingElement||document.documentElement;
  return {width:visualViewport.width,height:visualViewport.height,
    x:visualViewport.offsetLeft,y:visualViewport.offsetTop,
    overflow:Math.max(0,root.scrollWidth-root.clientWidth)};
}

export async function confirmSeek(page,step) {
  if (step?.seek===undefined) return;
  if (!await page.evaluate(({selector,seek})=>{
    const matches=document.querySelectorAll(selector||'video,audio');
    const media=matches[0];
    return matches.length===1 && media instanceof HTMLMediaElement && media.paused &&
      !media.seeking && media.readyState>=2 && Math.abs(media.currentTime-seek)<0.05;
  },step)) throw Error('Media moved away from the requested time or resumed playback');
}

export async function playStep(page, step) {
  const {click,key,hold=0,wait,seek,selector,scroll,point,timeline,fps}=step;
  if (Object.keys(step).some(k=>!['click','key','hold','wait','seek','selector','scroll','point','timeline','fps'].includes(k)) ||
      [click,key,wait,seek,scroll,point,timeline].filter(v=>v!==undefined).length!==1) throw Error('Expected one replay action');
  if (Number.isFinite(timeline) && timeline>=0 && timeline<=86400 &&
      (fps===undefined || (Number.isFinite(fps) && fps>0 && fps<=240))) return seekStage(page,timeline,fps);
  if (typeof click==='string') return page.locator(click).click();
  if (typeof key==='string' && /^(?:Arrow(Up|Down|Left|Right)|Enter|Escape|Space|Tab|[a-zA-Z0-9])$/.test(key))
    return page.keyboard.press(key,{delay:Number.isInteger(hold)&&hold>0&&hold<=2000 ? hold : 0});
  if (Number.isInteger(wait) && wait>=0 && wait<=3000) return page.waitForTimeout(wait);
  if (Number.isInteger(scroll) && Math.abs(scroll)<=3000) return page.evaluate(d=>window.scrollBy(0,d),scroll);
  if (Array.isArray(point) && point.length===2 && point.every(v=>Number.isFinite(v)&&v>=0&&v<=1)) {
    const {width,height,x,y}=await page.evaluate(stageLayout);
    return page.mouse.click(x+point[0]*width,y+point[1]*height);
  }
  if (Number.isFinite(seek) && seek>=0 && seek<=86400) {
    const frame=await page.evaluate(async ({selector,seek})=>{
      const matches=document.querySelectorAll(selector||'video,audio');
      if (matches.length!==1) return false;
      const media=matches[0];
      if (!(media instanceof HTMLMediaElement)) return false;
      media.pause();
      if (media.readyState===0) { media.preload='auto'; media.load(); }
      for (let i=0;i<100 && media.readyState===0;i++) await new Promise(r=>setTimeout(r,25));
      if (!(media.duration>=seek)) return false;
      media.currentTime=seek;
      for (let i=0;i<120 && (media.seeking||media.readyState<2);i++) await new Promise(r=>setTimeout(r,25));
      return !media.seeking && media.readyState>=2 && Math.abs(media.currentTime-seek)<0.05;
    },{selector,seek});
    if (!frame) throw Error('Could not confirm the requested media time');
    return confirmSeek(page,step);
  }
  throw Error('Unknown replay action');
}
