// A 3D target is a rung inside the actual canvas. The object graph never
// leaves the page. A stored note carries only a small, plain-data anchor.
import { threeTools } from '../server/three-pick.js';
import { passOf, batchHit, batchPlace, deformed, isDeformed } from './three-parts.js';
import { cleanThree } from '../server/spot.js';
import { canvasDisplay } from './picture.js';
import { onPage, pageRect } from './selector.js';

const tools = new WeakMap(), resolved = new WeakMap(), missing = new WeakMap();
const text = (s, n = 60) => typeof s === 'string' ? s.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, n) : '';
const name = (o) => text(o.name || o.userData?.name);
const id = (o) => text(o.userData?.reviewId, 120);
const shape = (o) => o.geometry?.type || o.type;
const kind = (o) => o.isInstancedMesh ? 'instance' : o.isSkinnedMesh ? 'animated mesh' : o.isMesh ? 'mesh' : 'group';
function path(o, scene) {
  const names = [], way = [];
  for (; o && o !== scene; o = o.parent) {
    if (name(o)) names.unshift(name(o));
    way.unshift(o.parent?.children.indexOf(o));
  }
  return { names: names.slice(-6), way };
}

function observed(el) { return el.ownerDocument.defaultView?.__SAT_THREE__?.get(el); }
export function hasThree(el) {
  return el?.localName === 'canvas' && !el.ownerDocument.defaultView?.__SAT_GAME__ &&
    (typeof el.showAndTellThree === 'function' || !!observed(el)?.renders.length);
}
const drawFor = (state, stage) => state?.renders.find(r => r.camera === stage.camera && r.scene === stage.scene);
function view(el, x, y) {
  if (!hasThree(el)) return;
  const state = observed(el);
  let tool = tools.get(el);
  if (!tool || tool.state !== state) {
    tool = { state, auto: state && threeTools({
      get renders() { return state.renders; },
      deform: (o, stage) => el.ownerDocument.defaultView.__SHOW_AND_TELL__?.observeDrawing === false ?
        o : deformed(o, { camera: stage.camera, draw: drawFor(state, stage) }),
      deformed: isDeformed,
    }) };
    tools.set(el, tool);
  }
  const stage = tool.auto?.stage(x, y);
  if (!el.showAndTellThree) return stage && { stage, picker: tool.auto };
  // A project can supply a simpler pick scene for batched or shader-driven
  // geometry, or register a renderer which ran before our loader.
  const custom = el.showAndTellThree(stage || {});
  if (!custom?.scene || !custom.camera) return;
  if (!tool.custom || tool.custom.scene !== custom.scene || tool.custom.camera !== custom.camera) {
    tool.custom = { renderer: { domElement: el }, frame: 0, scene: custom.scene, camera: custom.camera };
    tool.picker = threeTools({ renders: [tool.custom] });
  }
  return { picker: tool.picker, stage: tool.picker.stage(x, y) };
}
function matrix(o, instance) {
  if (instance === undefined) return o.matrixWorld;
  const m = o.matrixWorld.clone();
  o.getMatrixAt(instance, m);
  return m.premultiply(o.matrixWorld);
}
function matches(o, t, scene) {
  if (t.instance !== undefined && (!o.isInstancedMesh || o.count <= t.instance)) return false;
  if (kind(o) !== t.kind) return false;
  if (t.id) return id(o) === t.id;
  if (t.session) return o.uuid === t.session;
  return shape(o) === t.shape && !!name(o) && JSON.stringify(path(o, scene).names) === JSON.stringify(t.names);
}
function identify(scene, t) {
  let found, count = 0;
  scene.traverse((o) => {
    if (o !== scene && matches(o, t, scene)) { found = o; count++; }
  });
  return count === 1 ? found : null;
}
function visible(o, scene, camera) {
  if (o.layers && !o.layers.test(camera.layers) && o.isMesh) return false;
  if (o.isMesh && [o.material].flat().every((m) => !m?.visible || m.colorWrite === false || (m.transparent && m.opacity < 0.04))) return false;
  for (; o; o = o.parent) {
    if (!o.visible) return false;
    if (o === scene) return true;
  }
  return false;
}

function details(m,index){
  if(!m)return {};
  const map=m.map||m.uniforms?.map?.value;
  // Texture labels are explicit names, never read back paths or pixels.
  const texture=map?.isTexture?(text(map.name).match(/^[\w .-]{1,60}$/)?.[0]||'Colour map'):undefined;
  return {texture,slot:index};
}
function threeLabel(o, t) {
  const fallback = (t.shape?.replace(/(Buffer)?Geometry$/, '') || t.kind) + ' ' + (t.way.at(-1) + 1);
  const leaf = name(o) || id(o) || fallback;
  return '3D · ' + leaf + (t.instance === undefined ? '' : ' #' + (t.instance + 1));
}

/** Resolve at pointerdown. Never turn an approximate sphere hit into a pin. */
export function threeAt(el, point, hover = false) {
  try {
    if (!point || !(point.x >= 0 && point.x <= 100 && point.y >= 0 && point.y <= 100) || !hasThree(el)) return [];
    const x = point.x / 50 - 1, y = 1 - point.y / 50, v = view(el, x, y);
    const hit = v?.picker.pick(x, y, true);
    if (!hit?.local) return [];
    const { scene, part: [left, bottom, width, height] } = v.stage, { object, instance, local, triangle, weights } = hit;
    // A scene can be drawn from two cameras in adjacent viewports. Retain
    // the view's normalized centre, independent of the moving hit point.
    const viewCenter = width < 1 || height < 1 ? [left + width / 2, bottom + height / 2] : undefined;
    const world = object.position.clone().fromArray(local).applyMatrix4(matrix(object, instance));
    const rungs = [];
    const batch = batchHit(object, triangle, el);
    if (batch) {
      const { o, p, owner, offset } = batch;
      const route = path(o, scene);
      const t = cleanThree({ way: route.way, names: [...route.names, ...(!name(o) && owner ? [owner] : []), p.label].slice(-6),
        id:p.id, corner:p.corner, pass:passOf(o), ...details(o.material), scene: name(scene), kind: 'part', shape: shape(o), local, position: world.toArray(), view: viewCenter,
        triangle: offset, weights, material: o.material.name || o.material.type, source: o.userData?.source });
      if (t) rungs.push({ canvas: el, three: t, label: '3D · ' + p.label });
      if (hover) return rungs;
    }
    for (let o = batch?.o || object; o && o !== scene && rungs.length < 6; o = o.parent) {
      const leaf = o === object;
      const owner = batch?.o === o && batch.owner;
      if (!leaf && !(owner || name(o) || id(o))) continue;
      const paint = leaf && [o.material].flat()[hit.material];
      const t = cleanThree({ ...path(o, scene), id: id(o), scene: name(scene), kind: kind(o), shape: shape(o),
        ...(leaf ? { local, instance, triangle, weights } : { local: world.clone().applyMatrix4(o.matrixWorld.clone().invert()).toArray() }),
        position: world.toArray(), view: viewCenter, ...details(paint,hit.material), material: paint && (paint.name || paint.type),
        color: paint?.color?.isColor ? '#' + paint.color.getHexString() : undefined,
        source: o.userData?.source });
      if (!t) continue;
      if (owner && !name(o)) t.names = [...t.names, owner].slice(-6);
      // Unnamed and ambiguous meshes are safe to follow during this run only.
      // Object3D.uuid is not a persistent identifier across rebuilds.
      if ((!name(o) && !id(o)) || (!hover && identify(scene, t) !== o)) {
        delete t.id;
        t.session = o.uuid;
      }
      resolved.set(t, o);
      rungs.push({ canvas: el, three: t, label: owner ? '3D · '+owner : threeLabel(o, t) });
      if (hover) break;
    }
    return rungs;
  } catch { return []; }
}

// Bound a picked object in screen space. No material swaps or extra render
// passes. Parents include each visible submesh. A selected copy has its own box.
function bounds(o, instance, project) {
  const points = [];
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity;
  o.traverseVisible((child) => {
    if (!child.isMesh || !child.geometry?.attributes.position) return;
    const source = child.isSkinnedMesh || (child.isInstancedMesh && child !== o) ? child : child.geometry;
    if (!source.boundingBox) source.computeBoundingBox();
    const box = source.boundingBox;
    if (!box || box.isEmpty()) return;
    const m = matrix(child, child === o ? instance : undefined);
    // Small cards and other low-poly shapes can be tilted in the geometry
    // itself. Follow those edges exactly without walking a detailed model.
    const pos = child.geometry.attributes.position;
    const simple = child === o && pos.count <= 256 && !child.isSkinnedMesh && !child.morphTargetInfluences?.length;
    for (let i = 0; i < (simple ? pos.count : 8); i++) {
      const v = child.position.clone();
      if (simple) v.fromBufferAttribute(pos, i);
      else v.set((i & 1 ? box.max : box.min).x, (i & 2 ? box.max : box.min).y, (i & 4 ? box.max : box.min).z);
      const p = project(v.applyMatrix4(m));
      if (!p) continue;
      left = Math.min(left, p.x); right = Math.max(right, p.x);
      top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
      points.push(p);
    }
  });
  if (right > left && bottom > top) return { left, right, top, bottom, width: right - left, height: bottom - top, points };
}

// Reuse one camera and CSS measurement per canvas viewport per frame.
export function threeFrame(el, [u, v] = [0.5, 0.5]) {
  if (!onPage(el) || !hasThree(el)) return null;
  const stage = view(el, u * 2 - 1, v * 2 - 1)?.stage;
  if (!stage) return null;
  const { camera, scene, part: [x, y, w, h] } = stage;
  const r = pageRect(el), display = canvasDisplay(el);
  if (!display || !r.width || !r.height || el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) === false) return null;
  function project(p, clip = false) {
    p.applyMatrix4(camera.matrixWorldInverse);
    if (p.z >= 0 && !camera.isOrthographicCamera) return null;
    p.applyMatrix4(camera.projectionMatrix);
    if (clip && (Math.abs(p.x) > 1 || Math.abs(p.y) > 1 || Math.abs(p.z) > 1)) return null;
    const [u, v] = display(x + (p.x + 1) * w / 2, 1 - y - (p.y + 1) * h / 2);
    if (!Number.isFinite(u + v) || (clip && (u < 0 || u > 1 || v < 0 || v > 1))) return null;
    return { x: r.left + r.width * u, y: r.top + r.height * v };
  }
  return { scene, camera, project, draw: drawFor(observed(el), stage) };
}

/** null means the scene, target or hit is out of view. Never attach to a
 * different mesh merely because it inherited the old child index. */
export function threePlace(el, t, box = false, frame) {
  try {
    const current = frame === undefined ? threeFrame(el, t?.view) : frame;
    if (!current || !t || name(current.scene) !== (t.scene || '')) return null;
    const { scene, camera, project } = current;
    if (t.kind === 'part') {
      if (el.showAndTellThree || el.ownerDocument.defaultView.__SHOW_AND_TELL__?.observeDrawing === false) return null;
      const hit = batchPlace(scene, camera, t, box, current.draw);
      return hit ? (box ? bounds(hit.piece, undefined, project) : project(hit.position, true)) : null;
    }
    let o = resolved.get(t);
    let root = o;
    while (root?.parent && root !== scene) root = root.parent;
    if (root !== scene || !matches(o, t, scene)) {
      // Missing objects can appear after an asynchronous load. Limit full
      // graph walks while a scene is rebuilding or a target is absent.
      if (missing.get(t) > performance.now()) return null;
      o = identify(scene, t);
      if (!o) {
        resolved.delete(t);
        missing.set(t, performance.now() + 300);
        return null;
      }
      resolved.set(t, o);
    }
    if (!visible(o, scene, camera)) return null;
    const p = o.position.clone().fromArray(t.local);
    if (t.triangle && o.getVertexPosition) {
      if (t.triangle.some((i) => i >= o.geometry.attributes.position.count)) return null;
      const v = p.clone();
      p.set(0, 0, 0);
      t.triangle.forEach((index, i) => p.addScaledVector(o.getVertexPosition(index, v), t.weights[i]));
    }
    const at = project(p.applyMatrix4(matrix(o, t.instance)), true);
    return at && (box ? bounds(o, t.instance, project) : at);
  } catch { return null; }
}

// Only the picked canvas is held while writing. A dedicated game owns its
// clock separately. Custom requestAnimationFrame loops can opt into the hook.
const holds = new WeakMap();
export function holdThree(el, on, reason = 'comment') {
  try {
    const active = holds.get(el) || new Set();
    const was = active.size > 0;
    if (on) active.add(reason); else active.delete(reason);
    holds.set(el, active);
    if (was === (active.size > 0)) return;
    const state = observed(el);
    if (state) state.held = on;
    el.showAndTellPause?.(on);
  } catch { /* a disappearing canvas must never block a note */ }
}
