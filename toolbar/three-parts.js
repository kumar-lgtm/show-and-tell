// Detect rigid pieces batched into one non-indexed ShaderMaterial draw.
// Never attach metadata, materials or extra children to the project's scene.
import { vertexData } from './three-vertex.js';

const layouts = new WeakMap(),
  samples = new WeakMap(),
  pinned = new WeakMap();
export const isDeformed = (o) => samples.has(o);
const field = (attrs, re) => Object.entries(attrs).find(([name]) => re.test(name))?.[1];
const xyz = (a, i) => [a.getX(i), a.getY(i), a.getZ(i)];
const same = (a, i, j) =>
  a.getX(i) === a.getX(j) && (a.itemSize === 1 || (a.getY(i) === a.getY(j) && a.getZ(i) === a.getZ(j)));
const title = (s) => s.replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());
function fingerprint(p, start, count) {
  let n = 2166136261;
  for (let i = start; i < start + count; i++) {
    for (let j = 0; j < p.itemSize; j++) n = Math.imul(n ^ Math.round(p.getComponent(i, j) * 100000), 16777619);
  }
  return (n >>> 0).toString(36);
}

// A complete staggered ten/nine/seven row keyboard. Do not name an isolated
// row or depend on build order, tessellation, dimensions or triangle indices.
function keys(parts) {
  const sets = new Map();
  for (const p of parts) {
    if (!p.pivot) continue;
    if (!sets.has(p.count)) sets.set(p.count, []);
    sets.get(p.count).push(p);
  }
  for (const set of sets.values()) {
    if (set.length !== 26) continue;
    // Try an adjacent pair as the horizontal axis. Project onto its
    // perpendicular plane so a rotated keyboard yields the same three rows.
    for (const a of set)
      for (const b of set) {
        if (a === b) continue;
        const axis = b.pivot.map((x, i) => x - a.pivot[i]);
        const len2 = axis.reduce((n, x) => n + x * x, 0);
        if (!len2) continue;
        const rows = [];
        for (const p of set) {
          const d = p.pivot.map((x, i) => x - a.pivot[i]);
          const u = d.reduce((n, x, i) => n + x * axis[i], 0) / len2;
          const at = d.map((x, i) => x - axis[i] * u);
          let row = rows.find((r) => r.at.every((x, i) => Math.abs(x - at[i]) < Math.sqrt(len2) * 0.01));
          if (!row) {
            row = { at, items: [] };
            rows.push(row);
          }
          if (rows.length > 3) break;
          row.items.push({ p, u });
        }
        const list = rows.map((r) => r.items.sort((a, b) => a.u - b.u)).sort((a, b) => b.length - a.length);
        if (list.map((a) => a.length).join() !== '10,9,7') continue;
        if (
          list.some(
            (r, i) =>
              r.some(({ u }, j) => Math.abs(u - r[0].u - j) > 0.03) ||
              (i && !(r[0].u > list[i - 1][0].u && r[0].u < list[0][0].u + 1)),
          )
        )
          continue;
        list.flat().forEach(({ p }, i) => {
          p.label = 'QWERTYUIOPASDFGHJKLZXCVBNM'[i] + ' key';
        });
        return true;
      }
  }
}

// Some meshes already expose a dictionary of named corners for callouts.
// Match a single actual vertex at its destination, never dictionary order.
function cards(o, parts, velocity) {
  if (!velocity || !o.corners || typeof o.corners !== 'object') return;
  const labels = Object.entries(o.corners).filter(([k, v]) => /^[\w-]{1,50}$/.test(k) && v?.isVector3);
  if (!labels.length || labels.length > 128) return;
  const pos = o.geometry.attributes.position;
  for (const p of parts) {
    if (p.count > 256) continue;
    const delta = o.position.clone().fromBufferAttribute(velocity, p.start);
    const v = o.position.clone(),
      origin = v.clone().fromBufferAttribute(pos, p.start),
      box = new Set();
    let radius = 0;
    for (let i = p.start; i < p.start + p.count; i++)
      radius = Math.max(radius, v.fromBufferAttribute(pos, i).distanceTo(origin));
    if (!radius) continue;
    for (let i = p.start; i < p.start + p.count; i++) {
      v.fromBufferAttribute(pos, i).add(delta);
      for (const [k, c] of labels) if (v.distanceTo(c) < radius * 0.01) box.add(k);
    }
    if (box.size === 1) {
      p.corner = [...box][0];
      p.label = title(p.corner) + ' card';
    }
  }
}

export function splitParts(o) {
  const g = o.geometry,
    a = g?.attributes,
    pos = a?.position;
  if (
    !o.material?.isShaderMaterial ||
    o.material.isRawShaderMaterial ||
    o.isInstancedMesh ||
    o.isSkinnedMesh ||
    !pos?.array ||
    pos.itemSize !== 3 ||
    pos.isInterleavedBufferAttribute ||
    o.morphTargetInfluences?.length ||
    g?.index ||
    !(pos.array instanceof Float32Array || Object.prototype.toString.call(pos.array) === '[object Float32Array]') ||
    pos.count > 200000 ||
    pos.count < 6 ||
    pos.count % 3 ||
    g.drawRange.start ||
    g.drawRange.count < pos.count
  )
    return;
  const pivot = field(a, /^(?:a_?)?(?:piv(?:ot)?|cent(?:er|re)|origin|(?:part|piece|object)_?id)$/i);
  if (!pivot || ![1, 3].includes(pivot.itemSize) || pivot.count !== pos.count) return;
  const velocity = field(a, /^(?:a_?)?(?:vel(?:ocity)?|offset)$/i);
  const parts = [];
  let start = 0;
  for (let i = 0; i <= pos.count; i += 3) {
    if (i < pos.count) {
      if (!same(pivot, i, i + 1) || !same(pivot, i, i + 2)) return;
      if (same(pivot, i, start)) continue;
    }
    if (parts.length >= 2048) return;
    const count = i - start;
    parts.push({
      start,
      count,
      pivot: pivot.itemSize === 3 ? xyz(pivot, start) : null,
      id: 'batch-' + count + '-' + fingerprint(pos, start, count) + '-' + fingerprint(pivot, start, 1),
      label: 'Part ' + (parts.length + 1),
    });
    start = i;
  }
  if (parts.length < 2) return;
  const keyboard = keys(parts);
  if (a.uv && a.uv.count === pos.count) {
    // A textured sheet sharing a pivot with untextured mechanical parts.
    // Split at the UV boundary, only for a connected strip with two columns.
    const uv = a.uv;
    for (const part of [...parts]) {
      if (!part.label.startsWith('Part ')) continue;
      const end = part.start + part.count;
      let i = end;
      const us = new Set(),
        vs = new Set();
      while (i > part.start && uv.getX(i - 1) > 0 && uv.getY(i - 1) > 0) {
        i--;
        us.add(uv.getX(i));
        vs.add(uv.getY(i));
      }
      if (i % 3 || i === part.start || us.size !== 2 || vs.size < 3 || end - i !== 6 * (vs.size - 1)) continue;
      part.count = i - part.start;
      part.id = 'batch-' + part.count + '-' + fingerprint(pos, part.start, part.count);
      parts.push({
        start: i,
        count: end - i,
        label: keyboard ? 'Paper' : 'Sheet',
        id: 'batch-' + (end - i) + '-' + fingerprint(pos, i, end - i),
      });
    }
  }
  if (velocity?.itemSize === 3 && velocity.count === pos.count) cards(o, parts, velocity);
  // Copies of the same geometry can be used by distinct named models.
  const owner = o.userData?.reviewId || o.name;
  if (typeof owner === 'string' && owner) for (const p of parts) p.id += '/' + owner.slice(0, 70);
  return parts;
}

function layout(o) {
  if (!o.material?.isShaderMaterial || !o.geometry) return;
  const g = o.geometry;
  let state = layouts.get(o);
  if (
    !state ||
    state.g !== g ||
    state.m !== o.material ||
    state.owner !== (o.userData?.reviewId || o.name) ||
    state.version !== o.material.version ||
    state.attrs.some(([key, a, v]) => g.attributes[key] !== a || a.version !== v)
  ) {
    const parts = splitParts(o);
    state = {
      g,
      parts,
      m: o.material,
      owner: o.userData?.reviewId || o.name,
      version: o.material.version,
      attrs: Object.entries(g.attributes).map(([k, a]) => [k, a, a.version]),
    };
    layouts.set(o, state);
  }
  return state;
}

// The picker casts against a detached mesh with the same material and matrix.
// Only a pointer hit needs every vertex. Pin updates read just the triangle.
export function deformed(o, stage) {
  if (!o.material?.visible || o.material.colorWrite === false || !o.layers.test(stage.camera.layers)) return o;
  const state = layout(o);
  if (!state?.parts) return o;
  if (!state.copy) {
    const pos = o.geometry.attributes.position,
      geo = new o.geometry.constructor();
    geo.setAttribute('position', new pos.constructor(new Float32Array(pos.count * 3), 3));
    const copy = new o.constructor(geo, o.material);
    state.copy = copy;
    samples.set(copy, o);
  }
  const copy = state.copy,
    geo = copy.geometry;
  copy.matrixWorld.copy(o.matrixWorld);
  copy.material = o.material;
  copy.layers.mask = o.layers.mask;
  if (!stage.draw || state.draw !== stage.draw) {
    if (!vertexData(o, stage.camera, 0, geo.attributes.position.count, geo.attributes.position.array)) return o;
    geo.computeBoundingSphere();
    state.draw = stage.draw;
  }
  return copy;
}

// Shadow and colour passes often share every vertex. Distinguish their
// drawing roles without depending on object order or serializing shaders.
export function passOf(o) {
  const m=o.material;
  return [o.renderOrder||0,m.side,+!!m.transparent,+!!m.depthWrite,+!!m.depthTest,m.blending].join('/');
}
export function batchHit(object, triangle, el) {
  const o = samples.get(object);
  if (!o || !triangle) return;
  const state = layout(o);
  const p = state.parts.find((p) => triangle[0] >= p.start && triangle[0] < p.start + p.count);
  if (!p) return;
  const active = el.ownerDocument.querySelectorAll('[data-id].on, [data-id][aria-current="step"]');
  const owner = o.name || o.userData?.name || (active.length === 1 && active[0].dataset.id) || '';
  return { o, p, owner: owner ? title(String(owner)) : '', offset: triangle.map((i) => i - p.start) };
}

// Resolve against the current visible scene. A duplicate part ID is ambiguous.
export function batchPlace(scene, camera, t, box, draw) {
  const prev = pinned.get(t);
  if (!box && draw && prev?.draw === draw && prev.camera === camera) return { position: prev.position.clone() };
  let match,
    matches = 0;
  scene.traverseVisible((o) => {
    if (
      !o.isMesh ||
      !o.material?.visible ||
      o.material.colorWrite === false ||
      (o.material.transparent && o.material.opacity < 0.04) ||
      !o.layers.test(camera.layers)
    )
      return;
    if(t.pass && passOf(o)!==t.pass)return;
    for (const p of layout(o)?.parts || [])
      // Only an explicit corner key can survive resizing a merged part.
      // Its owner, pass and vertex count must still match, and it must be unique.
      if (t.corner ? p.corner === t.corner && t.pass &&
          t.id?.startsWith('batch-' + p.count + '-') &&
          p.id.split('/').slice(1).join('/') === t.id.split('/').slice(1).join('/') : p.id === t.id) {
        match = { o, p };
        matches++;
      }
  });
  if (matches !== 1 || !t.triangle || !t.weights) return;
  const { o, p } = match;
  const [i, j, k] = t.triangle;
  if (j !== i + 1 || k !== i + 2 || k >= p.count || i % 3) return;
  const data = new Float32Array((box ? p.count : 3) * 3);
  if (!vertexData(o, camera, p.start + (box ? 0 : i), data.length / 3, data)) return;
  const v = o.position.clone(),
    vertex = v.clone();
  if (box) {
    const g = new o.geometry.constructor();
    g.setAttribute('position', new o.geometry.attributes.position.constructor(data, 3));
    const piece = new o.constructor(g, o.material);
    piece.matrixWorld.copy(o.matrixWorld);
    return { piece };
  }
  if (vertex.fromArray(data, 3).sub(v.fromArray(data)).cross(o.position.clone().fromArray(data, 6).sub(v)).lengthSq() < 1e-22)
    return;
  v.set(0, 0, 0);
  for (let n = 0; n < 3; n++) v.addScaledVector(vertex.fromArray(data, n * 3), t.weights[n]);
  const position = v.applyMatrix4(o.matrixWorld);
  if (draw) pinned.set(t, { draw, camera, position: position.clone() });
  return { position };
}
