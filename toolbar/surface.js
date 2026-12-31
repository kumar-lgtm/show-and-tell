// A host may expose a few named parts without exposing a scene graph or
// the inside of a component. Canvas coordinates are backing pixels. Other
// hosts use their untransformed CSS box. Only the small anchor travels.
import { cleanSurface } from '../server/spot.js';
import { pageRect, onPage } from './selector.js';
import { canvasDisplay, pointIn } from './picture.js';
import { hasThree, threeAt, threePlace } from './three.js';

export const partOf = (o) => o?.three || o?.surface;
export const fieldsOf = (o) => o?.three ? { three: o.three } : o?.surface ? { surface: o.surface } : {};
const win = el => el?.ownerDocument?.defaultView;
const isolated = el => el?.localName === 'iframe' && !el.contentDocument;
const custom = el => typeof el?.showAndTellTargets === 'function';
const observed = el => win(el)?.__SAT_DRAW__?.data.get(el);
export const hasParts = el => !!el && !win(el)?.__SAT_GAME__ && (custom(el) || hasThree(el) || observed(el) || isolated(el) || (el.localName?.includes('-') && !el.shadowRoot) || el.hasAttribute?.('data-review-surface'));
// Projected polygons share the same boundary for picking and highlighting.
// Keep their vertices local to the frame. A note stores an ID and two fractions.
function polygon(part) {
  const vertices = part.points;
  if (!Array.isArray(vertices) || vertices.length < 3 || vertices.length > 128 ||
      !vertices.every(v => Array.isArray(v) && v.length === 2 && v.every(Number.isFinite))) return;
  const xs = vertices.map(v => v[0]), ys = vertices.map(v => v[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { ...part, x, y, width: Math.max(...xs)-x, height: Math.max(...ys)-y };
}
function inside(vertices, x, y) {
  let odd = false;
  for (let i=0, j=vertices.length-1; i<vertices.length; j=i++) {
    const [ax,ay]=vertices[i], [bx,by]=vertices[j];
    if ((ay>y)!==(by>y) && x < ax+(bx-ax)*(y-ay)/(by-ay)) odd=!odd;
  }
  return odd;
}
export function surfaceFrame(el) {
  if (!onPage(el) || el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return;
  const canvas = el.localName === 'canvas', r = pageRect(el);
  const w = canvas ? el.width : el.offsetWidth, h = canvas ? el.height : el.offsetHeight;
  if (!w || !h || !r.width || !r.height) return;
  const map = canvas ? canvasDisplay(el) : (x,y) => [x,y];
  if (!map) return;
  let parts, kind;
  if (custom(el)) {
    parts = el.showAndTellTargets(); kind = 'part';
  } else if (canvas) {
    const drawn = observed(el);
    if (!drawn || drawn.width !== w || drawn.height !== h) return;
    parts = drawn.parts; kind = '2d';
  } else {
    kind = isolated(el) ? 'frame' : 'component';
    const label = el.getAttribute('aria-label') || el.title || (kind === 'frame' ? 'Embedded page' : el.localName);
    parts = [{ id: kind, label, x: 0, y: 0, width: w, height: h }];
  }
  if (!Array.isArray(parts) || parts.length > 2048) return;
  const byId = new Map(), list = [];
  for (const raw of parts) {
    const p = raw?.points ? polygon(raw) : raw;
    if (typeof p?.id !== 'string' || !p.id || p.id.length > 120 || p.visible === false ||
        ![p.x,p.y,p.width,p.height].every(Number.isFinite) || p.width <= 0 || p.height <= 0) continue;
    byId.set(p.id, byId.has(p.id) ? null : p);
    list.push(p);
  }
  function project(x,y) {
    const [u,v] = map(x/w,y/h);
    return { x:r.left+u*r.width, y:r.top+v*r.height, u, v };
  }
  return { kind, w, h, list, byId, project };
}
export function partsAt(el, point, hover = false) {
  try {
    if (!point || !hasParts(el) || !(point.x>=0 && point.x<=100 && point.y>=0 && point.y<=100)) return [];
    if (!custom(el) && hasThree(el)) return threeAt(el, point, hover);
    const f = surfaceFrame(el);
    if (!f) return [];
    const hits = [];
    for (let i=f.list.length-1; i>=0 && hits.length<8; i--) {
      const p=f.list[i], u=(point.x*f.w/100-p.x)/p.width, v=(point.y*f.h/100-p.y)/p.height;
      if (!(u>=0 && u<=1 && v>=0 && v<=1) || (p.ellipse && (u-.5)**2+(v-.5)**2>.25)) continue;
      if (p.points && !inside(p.points,point.x*f.w/100,point.y*f.h/100)) continue;
      // Duplicated draw styles have no persistent identity. Never guess
      // the front sprite or pin a different object underneath instead.
      if (!f.byId.get(p.id)) break;
      const surface=cleanSurface({ kind:f.kind, id:p.id, label:p.label || p.id, local:[u,v], source:p.source, color:p.color });
      if (!surface || surface.id !== p.id) break;
      const label=(f.kind==='2d' ? '2D · ' : f.kind==='part' ? 'Part · ' : '') + surface.label;
      hits.push({ canvas:el, surface, label });
      if (hover) break;
    }
    if (custom(el) && hasThree(el) && (!hover || !hits.length)) hits.push(...threeAt(el, point, hover));
    return hits;
  } catch { return []; }
}

export function hoverPart(el,x,y) {
  return hasParts(el) && partsAt(el, pointIn(el,x,y), true)[0];
}

export function partPlace(el,t,box=false,frame) {
  if (!t || t.way) return threePlace(el,t,box,frame);
  try {
    const f = frame === undefined ? surfaceFrame(el) : frame;
    const p = f?.kind === t.kind && f.byId.get(t.id);
    if (!p) return null;
    const x = p.x+p.width*t.local[0], y = p.y+p.height*t.local[1];
    if (p.points && !inside(p.points,x,y)) return null;
    const hit = f.project(x,y);
    if (!(hit.u>=0 && hit.u<=1 && hit.v>=0 && hit.v<=1)) return null;
    if (!box) return hit;
    const corners = p.ellipse ? Array.from({length:24},(_,i)=>[.5+.5*Math.cos(i*Math.PI/12),.5+.5*Math.sin(i*Math.PI/12)]) : [[0,0],[1,0],[1,1],[0,1]];
    const points = p.points ? p.points.map(([x,y])=>f.project(x,y)) : corners.map(([u,v])=>f.project(p.x+p.width*u,p.y+p.height*v));
    const xs = points.map(q=>q.x), ys=points.map(q=>q.y);
    const left=Math.min(...xs), top=Math.min(...ys), right=Math.max(...xs), bottom=Math.max(...ys);
    return {left,top,right,bottom,width:right-left,height:bottom-top,ordered:!!p.points,points};
  } catch { return null; }
}
