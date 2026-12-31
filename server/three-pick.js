// Which object in a three.js scene is under a point on the canvas, what it is
// called, and how to find it again after an edit.
//
// Works on what the game already has in memory (game-hold.js keeps the last
// scenes drawn). three.js itself may be inside a bundle, so nothing is
// imported from it: rays and triangles are worked out here.
//
// `threeTools` also runs inside the headless check as text: self-contained.
export function threeTools(g) {
  const inv = (m) => new m.constructor().copy(m).invert().elements;
  const at = (e, x, y, z, w = 1) => { const d = e[3] * x + e[7] * y + e[11] * z + e[15] * w || 1; return [(e[0] * x + e[4] * y + e[8] * z + e[12] * w) / d, (e[1] * x + e[5] * y + e[9] * z + e[13] * w) / d, (e[2] * x + e[6] * y + e[10] * z + e[14] * w) / d]; };
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], len = (a) => Math.hypot(a[0], a[1], a[2]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const materials = (o) => [o.material].flat().filter(Boolean);

  const same = (a, b) => Math.abs(a - b) < 0.02;
  /** How big a part of the picture a draw covers, and where: [x, y, w, h] from the bottom left, 0–1. */
  function part(r) {
    const c = r.renderer.domElement, k = r.renderer.getPixelRatio?.() || 1;
    if (r.target || !r.view || !(r.view.z > 0) || !c?.width) return [0, 0, 1, 1];
    const W = c.width / k, H = c.height / k; return [r.view.x / W, r.view.y / H, r.view.z / W, r.view.w / H];
  }
  /**
   * The draw that shows the game at a point: not a mirror's (drawn inside another
   * draw), not a small map in the corner, not a full-screen effect pass.
   */
  let shown = null;
  function stage(x = 0, y = 0) {
    const last = Math.max(0, ...g.renders.map((r) => r.frame)), now = g.renders.filter((r) => r.frame >= last - 1), top = Math.min(...now.map((r) => r.depth || 0)), seen = new Map();
    for (const r of now) {
      if ((r.depth || 0) !== top) continue;
      const p = part(r), u = (x + 1) / 2, v = (y + 1) / 2, size = r.target ? Math.min(1, r.target[0] * r.target[1] / Math.max(1, r.renderer.domElement?.width * r.renderer.domElement?.height || 1)) : p[2] * p[3];
      if (u < p[0] || u > p[0] + p[2] || v < p[1] || v > p[1] + p[3]) continue;
      const was = seen.get(r.scene);
      if (!was || size > was.size * 1.05 || (same(size, was.size) && !(r.target && !was.r.target))) seen.set(r.scene, { r, size, part: p });
    }
    let best = null, most = -1;
    if (seen.size === 1) {
      const { r, part } = seen.values().next().value;
      return (shown = { ...r, part });
    }
    for (const { r, part: p } of seen.values()) { let n = 0; r.scene.traverseVisible((o) => { if (o.isMesh || o.isSprite || o.isPoints) n++; }); if (n > most || (n === most && r.camera.isPerspectiveCamera)) { best = { ...r, part: p }; most = n; } }
    return best ? (shown = best) : null;
  }

  const images = new WeakMap();
  /** Is the picture on this surface see-through at u, v? Cut-outs are flat cards with holes. */
  function clear(material, uv) {
    const map = material.map || material.alphaMap || material.uniforms?.map?.value, img = map?.image;
    if (!uv || !img || !(img.width || img.videoWidth) || !(material.transparent || material.alphaTest > 0 || material.isShaderMaterial)) return false;
    let px = images.get(img);
    if (px === undefined) {
      try {
        const c = document.createElement('canvas'), k = Math.min(1, 512 / Math.max(img.width, img.height));
        c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
        const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, c.width, c.height);
        px = { w: c.width, h: c.height, d: x.getImageData(0, 0, c.width, c.height).data };
      } catch { px = null; }
      images.set(img, px);
    }
    if (!px) return false;
    const wrap = (v) => v - Math.floor(v), u = wrap(uv[0] * map.repeat.x + map.offset.x), v = wrap(uv[1] * map.repeat.y + map.offset.y);
    const i = (Math.min(px.h - 1, Math.floor((map.flipY ? 1 - v : v) * px.h)) * px.w + Math.min(px.w - 1, Math.floor(u * px.w))) * 4;
    return px.d[i + 3] < 24;
  }

  /** Nearest hit of a ray (in the object's own space) on its triangles: distance along the ray, or null. */
  function hitMesh(o, from, dir, budget, surface) {
    const pos = o.geometry.attributes.position, index = o.geometry.index, uvs = o.geometry.attributes.uv, n = index ? index.count : pos.count;
    if (budget.left < n) return undefined;
    budget.left -= n;
    const moved = (o.isSkinnedMesh || o.morphTargetInfluences?.length) && typeof o.getVertexPosition === 'function', V = o.position.constructor, keep = moved ? new Map() : null;
    const vertex = (i) => { if (!moved) return [pos.getX(i), pos.getY(i), pos.getZ(i)]; let p = keep.get(i); if (!p) { const v = o.getVertexPosition(i, new V()); keep.set(i, p = [v.x, v.y, v.z]); } return p; };
    const range = o.geometry.drawRange, start = range.start || 0, end = Math.min(n, start + (Number.isFinite(range.count) ? range.count : n)), mats = materials(o);
    let best = null;
    for (let i = start; i + 2 < end; i += 3) {
      const ia = index ? index.getX(i) : i, ib = index ? index.getX(i + 1) : i + 1, ic = index ? index.getX(i + 2) : i + 2;
      const a = vertex(ia), e1 = sub(vertex(ib), a), e2 = sub(vertex(ic), a), p = cross(dir, e2), det = dot(e1, p);
      if (Math.abs(det) < 1e-12) continue;
      const s = sub(from, a), u = dot(s, p) / det; if (u < 0 || u > 1) continue;
      const q = cross(s, e1), v = dot(dir, q) / det; if (v < 0 || u + v > 1) continue;
      const t = dot(e2, q) / det; if (t <= 1e-6 || (best !== null && t >= best)) continue;
      const uv = uvs && [uvs.getX(ia) * (1 - u - v) + uvs.getX(ib) * u + uvs.getX(ic) * v, uvs.getY(ia) * (1 - u - v) + uvs.getY(ib) * u + uvs.getY(ic) * v];
      const material = Array.isArray(o.material) ? o.geometry.groups.find((g) => i >= g.start && i < g.start + g.count)?.materialIndex : 0;
      const paint = mats[material];
      if (!paint || paint.visible === false || paint.colorWrite === false || (paint.transparent && paint.opacity < 0.04) || clear(paint, uv)) continue;
      if (surface) {
        if ((paint.side === 0 && det < 0) || (paint.side === 1 && det > 0)) continue;
        surface.local = from.map((x, k) => x + t * dir[k]);
        surface.material = material;
        if (moved || g.deformed?.(o)) { surface.triangle = [ia, ib, ic]; surface.weights = [1 - u - v, u, v]; }
      }
      best = t;
    }
    return best;
  }

  /** @returns {{object, instance?: number}|null}  x and y from -1 to 1, up is positive */
  function pick(x, y, exact = false) {
    const s = stage(x, y); if (!s) return null;
    x = ((x + 1) / 2 - s.part[0]) / s.part[2] * 2 - 1; y = ((y + 1) / 2 - s.part[1]) / s.part[3] * 2 - 1;
    const { scene, camera } = s, unproject = (z) => { const p = at(camera.projectionMatrixInverse.elements, x, y, z); return at(camera.matrixWorld.elements, p[0], p[1], p[2]); };
    const near = unproject(-1), far = unproject(0.5), ray = sub(far, near), size = len(ray) || 1, dir = ray.map((v) => v / size), budget = { left: 900000 }, found = [];
    scene.traverseVisible((original) => {
      const o = exact && g.deform && original.isMesh ? g.deform(original, s) : original;
      if (!(o.isMesh || o.isSprite) || !o.geometry?.attributes?.position || (o.layers && camera.layers && !o.layers.test(camera.layers))) return;
      if (materials(o).every((m) => m.visible === false || (m.transparent && m.opacity < 0.04) || m.colorWrite === false)) return;
      if (!o.geometry.boundingSphere) { try { o.geometry.computeBoundingSphere(); } catch { return; } }
      const ball = o.geometry.boundingSphere; if (!ball || !(ball.radius > 0)) return;
      const count = o.isInstancedMesh ? Math.min(o.count, 4000) : 1;
      for (let i = 0; i < count; i++) {
        let m = o.matrixWorld;
        if (o.isInstancedMesh) { m = new m.constructor(); o.getMatrixAt(i, m); m.premultiply(o.matrixWorld); }
        const e = m.elements, c = at(e, ball.center.x, ball.center.y, ball.center.z), scale = Math.max(len([e[0], e[1], e[2]]), len([e[4], e[5], e[6]]), len([e[8], e[9], e[10]]));
        // A skinned shape can reach outside the sphere of its rest pose.
        const reach = ball.radius * scale * (o.isSkinnedMesh ? 1.8 : 1), to = sub(c, near), along = dot(to, dir);
        if (len(sub(to, dir.map((v) => v * along))) > reach || along < -reach) continue;
        found.push({ o, i, m, first: along - reach, along });
      }
    });
    found.sort((a, b) => a.first - b.first);
    let best = null;
    for (const f of found) {
      if (best && f.first > best.t) break;
      if (f.o.isSprite) { if (exact) continue; if (!best || f.along < best.t) best = { t: f.along, f }; continue; }
      const back = inv(f.m), from = at(back, near[0], near[1], near[2]), to = at(back, near[0] + dir[0], near[1] + dir[1], near[2] + dir[2]);
      const surface = exact ? {} : null;
      const t = hitMesh(f.o, from, sub(to, from), budget, surface); // the local step is one world unit, so t is in world units
      if (t === undefined) { if (exact) return null; if (!best) best = { t: f.along, f }; continue; } // too much geometry to test: its outline will do
      if (t !== null && (!best || t < best.t)) best = { t, f, surface };
    }
    if (exact && best) {
      const world = at(best.f.m.elements, ...best.surface.local);
      const clip = at(camera.projectionMatrix.elements, ...at(camera.matrixWorldInverse.elements, ...world));
      if (Math.abs(clip[2]) > 1) return null;
    }
    return best ? { object: best.f.o, ...best.surface, ...(best.f.o.isInstancedMesh ? { instance: best.f.i } : {}) } : null;
  }

  const label = (o) => o.name || o.userData?.name || materials(o).map((m) => m.name).find(Boolean) || '';
  const namesOf = (o, scene) => { const names = []; for (let n = o; n && n !== scene; n = n.parent) { const name = label(n); if (name) names.unshift(name); } return names; };
  const kind = (o) => (o.isSkinnedMesh ? 'animated mesh' : o.isInstancedMesh ? 'one of many copies' : o.isSprite ? 'sprite' : (o.geometry?.type || '').replace(/(Buffer)?Geometry$/, '').toLowerCase() || 'mesh');
  /** Its box in its own space, following bones, then eight corners in the world. */
  function corners({ object: o, instance }) {
    const pos = o.geometry.attributes.position, lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], V = o.position.constructor, v = new V();
    const step = Math.max(1, Math.floor(pos.count / 3000)), moved = (o.isSkinnedMesh || o.morphTargetInfluences?.length) && typeof o.getVertexPosition === 'function';
    for (let i = 0; i < pos.count; i += step) { if (moved) o.getVertexPosition(i, v); else v.set(pos.getX(i), pos.getY(i), pos.getZ(i)); [v.x, v.y, v.z].forEach((n, k) => { if (n < lo[k]) lo[k] = n; if (n > hi[k]) hi[k] = n; }); }
    let m = o.matrixWorld; if (instance !== undefined) { m = new m.constructor(); o.getMatrixAt(instance, m); m.premultiply(o.matrixWorld); }
    return [0, 1, 2, 3, 4, 5, 6, 7].map((i) => at(m.elements, i & 1 ? hi[0] : lo[0], i & 2 ? hi[1] : lo[1], i & 4 ? hi[2] : lo[2]));
  }
  const round = (n) => (Number.isFinite(n) ? (Math.abs(n) < 1 ? +n.toPrecision(3) : Math.round(n * 1000) / 1000) : 0);
  /** What a note stores: names an agent can search for, measurements, and the way back to it. */
  function describe(hit) {
    const s = shown || stage(), { object: o, instance } = hit, names = namesOf(o, s.scene), way = [], [px, py, pw, ph] = s.part;
    for (let n = o; n && n !== s.scene; n = n.parent) way.unshift(n.parent ? n.parent.children.indexOf(n) : 0);
    const box = corners(hit), lo = [0, 1, 2].map((k) => Math.min(...box.map((p) => p[k]))), hi = [0, 1, 2].map((k) => Math.max(...box.map((p) => p[k])));
    const seen = box.map((p) => { const v = at(s.camera.matrixWorldInverse.elements, ...p); return v[2] < 0 || s.camera.isOrthographicCamera ? at(s.camera.projectionMatrix.elements, ...v) : null; }).filter(Boolean); // partly behind the camera: it has no outline
    const screen = seen.length === 8 ? [Math.min(...seen.map((p) => p[0])), Math.max(...seen.map((p) => p[1])), Math.max(...seen.map((p) => p[0])), Math.min(...seen.map((p) => p[1]))].map((v, i) => (i % 2 ? (py + ((v + 1) / 2) * ph) * 2 - 1 : (px + ((v + 1) / 2) * pw) * 2 - 1)).map((v, i) => Math.round(Math.max(0, Math.min(100, i % 2 ? (1 - v) * 50 : (v + 1) * 50)) * 10) / 10) : undefined;
    const paint = materials(o)[0], color = (paint?.color || paint?.uniforms?.color?.value)?.getHexString?.();
    return { names: names.slice(-6), kind: kind(o), way: way.slice(0, 24), ...(instance !== undefined ? { instance } : {}), position: lo.map((v, k) => round((v + hi[k]) / 2)), size: lo.map((v, k) => round(hi[k] - v)),
      ...(color ? { color: '#' + color } : {}), ...(typeof o.userData?.source === 'string' ? { source: o.userData.source } : {}), ...(screen ? { screen } : {}) };
  }
  // ---- the same object in another load, and everything else ---------------------
  const drawn = (o) => (o.isMesh || o.isSprite || o.isPoints || o.isLine) && !!o.geometry?.attributes?.position;
  const showing = (o) => { for (let n = o; n; n = n.parent) if (n.visible === false) return false; const m = materials(o); return !m.length || m.some((x) => x.visible !== false && !(x.transparent && x.opacity < 0.03)); };
  const precise = (n) => +n.toPrecision(3), far = (a, b) => len(sub(a, b));
  /** A few numbers for what a texture shows, so that a repainted sign is noticed. */
  let marks = new Map();
  function printOf(map) {
    const img = map?.image; if (!img) return '';
    if (marks.has(img)) return marks.get(img);
    let sum = 7, data = img.data;
    try {
      if (!data) { const c = document.createElement('canvas'); c.width = c.height = 8; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, 8, 8); data = x.getImageData(0, 0, 8, 8).data; }
      for (let i = 0; i < data.length; i += Math.max(1, Math.floor(data.length / 256))) sum = (sum * 31 + (data[i] >> 3)) % 1000003;
    } catch { sum = 0; }
    const print = `${img.width || 0}x${img.height || 0}:${sum}`; marks.set(img, print); return print;
  }
  const NAMED = new Set(['color', 'emissive', 'emissiveIntensity', 'opacity', 'map', 'uuid', 'id', 'version', 'name', 'type', 'needsUpdate', 'userData', 'uniforms']);
  /** Everything else about how it is painted: shine, wireframe, other maps. */
  function finish(o) {
    const out = [];
    for (const m of materials(o)) for (const k of Object.keys(m)) {
      if (NAMED.has(k) || k[0] === '_') continue; const v = m[k];
      if (typeof v === 'number') out.push(k + precise(v)); else if (typeof v === 'boolean') out.push(k + v); else if (v?.isColor) out.push(k + v.getHexString()); else if (v?.isTexture) out.push(k + printOf(v));
    }
    return out.join();
  }
  /** How its bones stand. */
  const pose = (o) => (o.isSkinnedMesh && o.skeleton ? o.skeleton.bones.slice(0, 60).map((b) => [0, 1, 4, 5, 12, 13, 14].map((i) => b.matrixWorld.elements[i].toFixed(2)).join()).join('|') : '');
  const unit = (v) => { const l = len(v) || 1; return v.map((n) => +(n / l).toFixed(4)); };
  /** One object, or one of many copies, as it stands: what it is, how it looks, where, and which way round. */
  function entry(o, instance, scene) {
    const g = o.geometry; if (!g.boundingBox) g.computeBoundingBox();
    let m = o.matrixWorld; if (instance !== undefined) { m = new m.constructor(); o.getMatrixAt(instance, m); m.premultiply(o.matrixWorld); }
    const b = g.boundingBox, e = m.elements, scale = [0, 4, 8].map((i) => len([e[i], e[i + 1], e[i + 2]])), dims = [b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z].map((v, i) => +(v * scale[i]).toPrecision(4)), paint = materials(o)[0];
    const at3 = at(e, (b.min.x + b.max.x) / 2, (b.min.y + b.max.y) / 2, (b.min.z + b.max.z) / 2), names = namesOf(o, scene);
    const tint = instance !== undefined && o.instanceColor ? [0, 1, 2].map((k) => precise(o.instanceColor.array[instance * 3 + k])).join() : '', colour = paint?.color || paint?.uniforms?.color?.value;
    return { id: o.uuid + (instance === undefined ? '' : '#' + instance), shape: (g.type || 'geometry') + '|' + g.attributes.position.count, name: names.at(-1) || '', at: at3.map((n) => +n.toPrecision(6)), dims, size: Math.max(...dims),
      look: { colour: (colour?.getHexString?.() || '') + (tint && ' ' + tint), glow: paint?.emissive ? paint.emissive.getHexString() : '', glowing: precise(paint?.emissiveIntensity ?? 1), opacity: precise(paint?.transparent ? paint.opacity : 1), texture: printOf(paint?.map || paint?.uniforms?.map?.value), finish: finish(o), pose: pose(o) },
      turn: o.isSprite ? null : [...unit([e[0], e[1], e[2]]), ...unit([e[4], e[5], e[6]])], shown: showing(o) && dims.some((v) => v > 1e-6) };
  }
  const MOST = 4000;
  /** Everything that shows, the light it stands in, and where it is seen from. */
  function survey() {
    const s = stage(); if (!s) return null;
    s.scene.updateMatrixWorld(); const objects = [], world = []; let limited = false; marks = new Map();
    s.scene.traverse((o) => {
      if (o.isLight && showing(o)) world.push([o.type, o.color?.getHexString?.(), precise(o.intensity ?? 1), o.groundColor?.getHexString?.() || ''].join(' '));
      if (!drawn(o)) return;
      const n = o.isInstancedMesh ? Math.min(o.count, 600) : 1; if (n < (o.isInstancedMesh ? o.count : 1)) limited = true;
      for (let i = 0; i < n; i++) { if (objects.length >= MOST) { limited = true; return; } let x; try { x = entry(o, o.isInstancedMesh ? i : undefined, s.scene); } catch { continue; } if (x.shown) objects.push(x); }
    });
    const c = s.camera, e = c.matrixWorld.elements, eye = [e[12], e[13], e[14]];
    objects.push({ id: 'camera', shape: 'camera', name: 'camera', at: eye.map((n) => +n.toPrecision(6)), dims: [precise(c.fov || (c.top - c.bottom) || 1), precise(c.zoom || 1)], size: len(eye) * 0.02, look: {}, turn: [...unit([e[8], e[9], e[10]]), ...unit([e[4], e[5], e[6]])], shown: true });
    const back = s.scene.background, fog = s.scene.fog;
    world.push('background ' + (back?.getHexString?.() || (back ? 'picture ' + printOf(back) : 'none')), fog ? 'fog ' + fog.color?.getHexString?.() + ' ' + precise(fog.density ?? fog.far ?? 0) : 'no fog', 'exposure ' + precise(s.renderer.toneMappingExposure ?? 1));
    return { objects, world: world.sort().join('; '), limited };
  }
  /**
   * The same object after a reload. By its names when only one thing has them.
   * Otherwise by its place in the scene, which differs when things load in another
   * order or one before it is taken out: then the one like it that stands where it
   * stood. `sure` only when nothing else could be meant.
   * @returns {{hit: {object, instance?}, sure: boolean}|null}
   */
  function find(note, was) {
    const s = stage(); if (!s) return null;
    const all = []; s.scene.traverse((o) => { if (drawn(o) && kind(o) === note.kind) all.push(o); });
    const wanted = JSON.stringify(note.names || []), named = note.names?.length ? all.filter((o) => JSON.stringify(namesOf(o, s.scene).slice(-6)) === wanted) : [];
    let n = s.scene; for (const i of note.way || []) n = n?.children[i];
    const byWay = n && n !== s.scene && all.includes(n) ? n : null, pool = named.length ? named : note.names?.length && !byWay ? [] : all;
    if (!pool.length) return null;
    const many = (o) => o.isInstancedMesh && note.instance !== undefined, hit = (o) => ({ object: o, ...(many(o) && note.instance < o.count ? { instance: note.instance } : {}) });
    if (named.length === 1) return { hit: hit(named[0]), sure: !many(named[0]) || note.instance < named[0].count };
    const place = was?.at || note.position, facts = pool.map((o) => { const e = entry(o, many(o) ? Math.min(note.instance, o.count - 1) : undefined, s.scene); return { o, e, off: place ? far(e.at, place) : 0 }; });
    const first = byWay && pool.includes(byWay) ? facts.find((f) => f.o === byWay) : null, shape = was?.shape || first?.e.shape, alike = facts.filter((f) => f.e.shape === shape), by = (list) => list.reduce((m, f) => (!m || f.off < m.off ? f : m), null);
    if (first && first.e.shape === shape && alike.length === 1) return { hit: hit(first.o), sure: true };
    if (!place) return first ? { hit: hit(first.o), sure: false } : { hit: hit(facts[0].o), sure: false };
    // Several alike: the one standing where it stood, if the others stand clear of that.
    const near = by(alike.length ? alike : facts), next = by((alike.length ? alike : facts).filter((f) => f !== near)), room = Math.max(1e-4, near.e.size * 0.25);
    if (near.off <= room && (!next || next.off > near.off * 2 + room)) return { hit: hit(near.o), sure: true };
    const best = first && first.off <= near.off ? first : near;
    return { hit: hit(best.o), sure: best === first && best === near && (!next || next.off > near.off * 2 + room) };
  }
  /** What is measured on the object pointed at. Its own size, so that turning round is not growing. */
  function measure(hit) {
    const s = shown || stage(), e = entry(hit.object, hit.instance, s.scene), d = describe(hit), m = materials(hit.object)[0];
    const plain = !!m?.color && !m.map && !m.vertexColors && !m.isShaderMaterial && !m.emissiveMap && !(hit.instance !== undefined && hit.object.instanceColor);
    const c = shown.camera, v = at(c.matrixWorldInverse.elements, ...e.at), p = at(c.projectionMatrix.elements, ...v);
    return { ...e, box: d.size, width: d.size[0], height: d.size[1], screen: d.screen, inView: (v[2] < 0 || !!c.isOrthographicCamera) && Math.abs(p[0]) <= 1.05 && Math.abs(p[1]) <= 1.05, ...(plain ? { color: '#' + m.color.getHexString() } : {}) };
  }
  return { stage, pick, describe, find, survey, measure };
}
