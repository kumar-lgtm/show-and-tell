import { createHost, markChrome, CLOSE_ICON } from './ui.js';
export const devices = { mobile: [390, 844], tablet: [820, 1180], desktop: [1440, 900] };
export function viewport() {
  const width = window.innerWidth, height = window.innerHeight;
  return { width, height, name: width < 768 ? 'mobile' : width < 1200 ? 'tablet' : 'desktop' };
}
export function belongsToViewport(annotation) {
  const v = annotation.viewport;
  return !v || (v.name || (v.width < 768 ? 'mobile' : v.width < 1200 ? 'tablet' : 'desktop')) === viewport().name;
}
export function simulatedChild() {
  try { return window.parent !== window && window.parent.__SAT_SIMULATOR__?.frame?.contentWindow === window; } catch { return false; }
}
export function createViewportSimulator() {
  let ui = null, frame = null, current = 'desktop', pageStyle = null, shell = null, observer = null;
  let inertNodes = [];
  function close() {
    if (!ui) return;
    frame?.contentWindow?.__SAT_EDIT__?.toggle(false);
    observer?.disconnect(); observer = null;
    ui.host.remove(); ui = null; frame = null; shell = null;
    pageStyle?.remove();
    for (const node of inertNodes) node.inert = false; inertNodes = [];
    document.documentElement.classList.remove('sk-simulating');
    window.__SAT_SIMULATOR__ = null;
    document.dispatchEvent(new CustomEvent('show-and-tell:annotations-refresh'));
    window.__SAT_REVIEW__?.focusViewport();
  }
  function choose(name, target = null) {
    if (!devices[name]) return;
    if (simulatedChild()) return window.parent.__SAT_SIMULATOR__.choose(name, target);
    const reload = !!ui;
    current = name;
    if (!ui) {
      window.__SAT_EDIT__?.toggle(false);
      ui = createHost(`
        .stage {position:fixed;inset:0;z-index:2147483646;background:#EFE7D8;display:flex;flex-direction:column;align-items:center;font:500 13px var(--sk-font);color:#1D1A2F}
        .tools {display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:6px 12px;width:100%;padding:10px 8px 2px;box-sizing:border-box}
        .devices {display:flex;gap:2px;padding:3px;border-radius:12px;background:#1D1A2F0C}
        button {display:flex;align-items:center;justify-content:center;gap:5px;font:inherit;min-height:34px;padding:0 12px;background:transparent;color:inherit;border:0;border-radius:9px;cursor:pointer}
        button:hover {background:#1D1A2F0D}
        button[aria-pressed=true] {background:#FFFCF5;box-shadow:0 1px 4px #1D1A2F24;font-weight:600}
        button:focus-visible {outline:2px solid #1D1A2F;outline-offset:1px}
        #exit {border:1px solid #1D1A2F33}
        #exit svg {width:16px;height:16px}
        .canvas {overflow:auto;width:100%;flex:1;min-height:0;display:grid;justify-items:center;align-items:start;padding:12px;box-sizing:border-box}
        .canvas>div {overflow:clip;border-radius:8px;box-shadow:0 3px 28px #1D1A2F22}
        iframe {display:block;border:0;background:white;max-width:none}
        .size {font-variant-numeric:tabular-nums;color:#5E516C;white-space:nowrap}
        @media(pointer:coarse){button {min-height:44px;min-width:44px}}
        @media(max-width:580px){
          .tools {gap:5px 8px;padding:6px 6px 0}
          .size {order:1;flex-basis:100%;text-align:center;font-size:12px}
          button {padding:0 8px}
          #exit span {display:none}
        }
      `);
      const content = document.createElement('div');
      content.innerHTML = '<div class="stage"><div class="tools" role="toolbar" aria-label="Viewport simulator"><div class="devices"><button data-device="mobile">Mobile</button><button data-device="tablet">Tablet</button><button data-device="desktop">Desktop</button></div><span class="size" id="size"></span><button id="exit" aria-label="Exit viewport simulator" title="Exit viewport simulator"><span>Exit</span>'+CLOSE_ICON+'</button></div><div class="canvas" id="canvas"></div></div>';
      ui.root.append(content);
      frame = markChrome(document.createElement('iframe'));
      frame.title = 'Page at simulated viewport';
      window.__SAT_SIMULATOR__ = { frame, choose, close, target };
      // Same origin + explicit parent ownership allow this frame's toolbar to mount.
      frame.src = location.href;
      shell = document.createElement('div');
      shell.style.position = 'relative';
      shell.append(frame);ui.el('canvas').append(shell);
      frame.style.transformOrigin = 'top left';
      for (const node of document.body.children) if (node !== ui.host && !node.inert) { node.inert = true; inertNodes.push(node); }
      ui.el('exit').onclick = close;
      ui.root.querySelectorAll('[data-device]').forEach(b => b.onclick = () => choose(b.dataset.device));
      document.documentElement.classList.add('sk-simulating');
      pageStyle = document.createElement('style'); pageStyle.textContent = 'html.sk-simulating{overflow:hidden!important}';
      document.head.append(pageStyle);
      observer = new ResizeObserver(fit);
      observer.observe(ui.el('canvas'));
      ui.el('exit').focus();
    }
    window.__SAT_SIMULATOR__.target = target;
    const [w,h] = devices[name];
    frame.style.width = w + 'px'; frame.style.height = h + 'px';
    if (reload) frame.src = location.href;
    fit();
    ui.root.querySelectorAll('[data-device]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.device === name)));
    frame.addEventListener('load', () => frame.contentWindow?.dispatchEvent(new Event('resize')), { once: true });
  }
  function fit() {
    if (!frame) return;
    const [w,h] = devices[current];
    // Size from the space left by the controls, including a wrapped size label.
    const canvas = ui.el('canvas');
    const scale = Math.max(0, Math.min(1, (canvas.clientWidth-24)/w, (canvas.clientHeight-24)/h));
    frame.style.transform = `scale(${scale})`;
    shell.style.width = w*scale+'px'; shell.style.height = h*scale+'px';
    ui.el('size').textContent = `${w} × ${h}${scale<1 ? ' · '+Math.round(scale*100)+'%' : ''}`;
  }
  window.addEventListener('resize', fit);
  return { choose, close, get current() { return current; } };
}
