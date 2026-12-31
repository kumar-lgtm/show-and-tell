// Dev loader only. Keep a small geometry list, never pixels, image URLs or text.
// This runs before a canvas may paint its only frame. Keep it self-contained.
function observeDrawing(w) {
  if (w.__SAT_GAME__ || w.__SAT_DRAW__ || w.__SHOW_AND_TELL__?.observeDrawing === false || !w.HTMLCanvasElement) return;
  const data = new WeakMap(), held = new WeakSet(), loops = new WeakMap(), waiting = new Map();
  const frame = w.requestAnimationFrame?.bind(w), cancel = w.cancelAnimationFrame?.bind(w);
  let active;
  // WebGL can discard its drawing buffer after paint. The optional local
  // recorder samples in the same render turn. Idle pages never read pixels.
  const pending = new Set();
  function draw(el) {
    const after = w.__SAT_DRAW__?.afterDraw;
    if (after && !pending.has(el)) {
      pending.add(el);
      Promise.resolve().then(()=>{
        pending.delete(el);
        if (after===w.__SAT_DRAW__?.afterDraw) try { after(el); } catch {}
      });
    }
    if (!active) return;
    if (!active.canvas) active.canvas = el;
    else if (active.canvas !== el) active.mixed = true;
  }
  function paused(loop) {
    return loop.repeat && !loop.mixed && loop.canvas && held.has(loop.canvas);
  }
  w.__SAT_DRAW__ = {
    data, draw,
    hold(el, on) {
      if (on) { held.add(el); return; }
      held.delete(el);
      for (const ticket of waiting.values()) {
        if (ticket.next == null && ticket.loop.canvas === el) ticket.next = frame(ticket.run);
      }
    }
  };
  // Only a callback which reschedules itself AND painted this one canvas
  // is eligible. Never halt clocks, one-shot UI work or another canvas.
  if (frame && cancel) {
    w.requestAnimationFrame = function (callback) {
      if (typeof callback !== 'function') return frame(callback);
      let loop = loops.get(callback);
      if (!loop) loops.set(callback, loop = { offset: 0 });
      if (active === loop) loop.repeat = true;
      const ticket = { loop, next: null };
      ticket.run = function (time) {
        if (paused(loop)) {
          ticket.next = null;
          if (loop.since == null) loop.since = time;
          waiting.set(ticket.id, ticket);
          return;
        }
        if (loop.since != null) {
          loop.offset += time - loop.since;
          loop.since = null;
        }
        waiting.delete(ticket.id);
        active = loop;
        loop.canvas = null;
        loop.mixed = false;
        try { callback.call(w, time - loop.offset); } finally { active = null; }
      };
      ticket.id = frame(ticket.run);
      return ticket.id;
    };
    w.cancelAnimationFrame = function (id) {
      const ticket = waiting.get(id);
      if (ticket) {
        waiting.delete(id);
        if (ticket.next != null) cancel(ticket.next);
        ticket.loop.since = null;
      } else cancel(id);
    };
  }
  // A presentable WebGPU texture tells us which surface this frame paints,
  // even when the project does not expose its GPU resources.
  const gpu = w.GPUCanvasContext?.prototype, texture = gpu?.getCurrentTexture;
  if (typeof texture === 'function') {
    gpu.getCurrentTexture = function () {
      const result = texture.call(this);
      draw(this.canvas);
      return result;
    };
  }
  // For a raw WebGL loop observe the usual frame clear, not every draw
  // call. Three renderers are already observed at the renderer boundary.
  for (const gl of [w.WebGLRenderingContext?.prototype, w.WebGL2RenderingContext?.prototype]) {
    const clear = gl?.clear;
    if (typeof clear !== 'function') continue;
    gl.clear = function (mask) {
      const result = clear.call(this, mask);
      if (active && (mask & 16384) && !w.__SAT_THREE__?.has(this.canvas)) draw(this.canvas);
      return result;
    };
  }
  const proto = w.CanvasRenderingContext2D?.prototype;
  if (!proto) return;
  function box(ctx, x, y, width, height) {
    if (![x,y,width,height].every(Number.isFinite)) return;
    const m = ctx.getTransform();
    if (m.b || m.c) return;
    x = m.a * x + m.e; y = m.d * y + m.f; width *= m.a; height *= m.d;
    return { x: Math.min(x, x+width), y: Math.min(y, y+height), width: Math.abs(width), height: Math.abs(height) };
  }
  function observe(ctx, method, a) {
    const el = ctx.canvas;
    draw(el);
    if (!el.width || !el.height || el.showAndTellTargets) return;
    let s = data.get(el);
    if (!s || s.width !== el.width || s.height !== el.height || method === 'reset') {
      data.set(el, s = { width: el.width, height: el.height, parts: [] });
    }
    if (method === 'beginPath') { s.path = null; return; }
    if (method === 'clearRect') {
      // Partial erases may change any underlying shape. Prefer a point to
      // stale geometry. Subsequent paints will repopulate the list.
      s.parts.length = 0; s.full = false; return;
    }
    if (s.full || ctx.globalAlpha < .04 || ctx.globalCompositeOperation !== 'source-over') return;
    if (method !== 'drawImage' && typeof ctx.fillStyle === 'string' && /^rgba\(.*?, 0\)$/.test(ctx.fillStyle)) return;
    let r, kind;
    if (method === 'arc' || method === 'ellipse') {
      const [x,y,rx] = a, circle = method === 'arc', ry = circle ? rx : a[3];
      const i = circle ? 3 : 5;
      s.path = (circle || a[4] === 0) && Math.abs(a[i+1] - a[i]) >= Math.PI*2 ? box(ctx,x-rx,y-ry,2*rx,2*ry) : null;
      return;
    }
    if (method === 'fill') {
      if (!s.path || (a[0] && typeof a[0] !== 'string')) return;
      r = s.path; kind = 'Ellipse';
    } else if (method === 'fillRect') {
      r = box(ctx, ...a); kind = 'Rectangle';
    } else if (method === 'drawImage') {
      const b = a.length === 9 ? 5 : 1;
      r = box(ctx, a[b], a[b+1], a[b+2] ?? (a[0].naturalWidth || a[0].width), a[b+3] ?? (a[0].naturalHeight || a[0].height));
      kind = 'Image';
    } else return;
    if (!r || r.width < 1 || r.height < 1) return;
    if (r.x <= 0 && r.y <= 0 && r.width+r.x >= el.width && r.height+r.y >= el.height && kind !== 'Ellipse') {
      s.parts.length = 0; return;
    }
    if (s.parts.length === 256) { s.parts.length = 0; s.full = true; return; }
    const color = kind !== 'Image' && typeof ctx.fillStyle === 'string' && /^#[a-f0-9]{6}$/i.test(ctx.fillStyle) ? ctx.fillStyle : '';
    s.parts.push({ ...r, label: kind, color, ellipse: kind === 'Ellipse', id: kind + color });
  }
  for (const key of ['reset','clearRect','fillRect','drawImage','beginPath','arc','ellipse','fill']) {
    const fn = proto[key];
    if (typeof fn !== 'function') continue;
    proto[key] = function (...args) {
      const result = fn.apply(this, args);
      try { observe(this, key, args); } catch {}
      return result;
    };
  }
}

export const drawingScript = () => '(' + observeDrawing.toString().replace(/^\s*\/\/.*$/gm, '').replace(/\s+/g, ' ') + ')(window);';
