// Read deformed positions from a ShaderMaterial without disturbing the app's
// GL state. Only runs for a recognized merged mesh during a pick or a pin.
// One small WebGL2 context for the toolbar, no pixels, textures or draw calls
// against the page's canvas. Unsupported shader inputs leave normal picking on.
let gl;
const cache = new Map();
const MAX = 200000;

function compile(g, model) {
  const { geometry, material } = model;
  const code = material.vertexShader;
  // A project-defined macro could change positions even if removing it
  // still produced a valid shader. Do not guess at the active variant.
  if (Object.keys(material.defines || {}).length || material.glslVersion) return;
  if (!code || code.length > 65536 || /#\s*(?:include|version)|\bgl_(?:VertexID|InstanceID)\b/.test(code)) return;
  const resources = [];
  function alloc(kind, ...args) {
    const o = g['create' + kind](...args);
    resources.push(() => g['delete' + kind](o));
    return o;
  }
  function dispose() {
    for (const f of resources.splice(0)) f();
  }
  let ready = false;
  try {
    const program = alloc('Program');
    function shader(type, src) {
      const sh = alloc('Shader', type);
      g.shaderSource(sh, '#version 300 es\nprecision highp float;\nprecision highp int;\n' + src);
      g.compileShader(sh);
      g.attachShader(program, sh);
    }
    shader(
      g.VERTEX_SHADER,
      `
#define attribute in
#define varying out
uniform mat4 projectionMatrix, viewMatrix, modelMatrix, modelViewMatrix;
uniform mat3 normalMatrix;
uniform vec3 cameraPosition;
in vec3 position, normal;
in vec2 uv;
out vec4 satProjected;
#define main satOriginal
${code}
#undef main
void main(){satOriginal();satProjected=gl_Position;}
`,
    );
    shader(g.FRAGMENT_SHADER, 'out vec4 result;void main(){result=vec4(0.);}');
    g.transformFeedbackVaryings(program, ['satProjected'], g.INTERLEAVED_ATTRIBS);
    g.linkProgram(program);
    if (!g.getProgramParameter(program, g.LINK_STATUS)) return;
    const vao = alloc('VertexArray');
    g.bindVertexArray(vao);
    const n = geometry.attributes.position.count;
    const inputs = [];
    for (let i = 0; i < g.getProgramParameter(program, g.ACTIVE_ATTRIBUTES); i++) {
      const { name, type, size } = g.getActiveAttrib(program, i);
      const a = geometry.attributes[name],
        loc = g.getAttribLocation(program, name);
      if (
        !a ||
        a.count !== n ||
        size !== 1 ||
        a.isInterleavedBufferAttribute ||
        [0, g.FLOAT, g.FLOAT_VEC2, g.FLOAT_VEC3, g.FLOAT_VEC4][a.itemSize] !== type
      )
        return;
      const buf = alloc('Buffer');
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      const data = new Float32Array(n * a.itemSize);
      for (let j = 0; j < n; j++) for (let k = 0; k < a.itemSize; k++) data[j * a.itemSize + k] = a.getComponent(j, k);
      g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW);
      g.enableVertexAttribArray(loc);
      g.vertexAttribPointer(loc, a.itemSize, g.FLOAT, false, 0, 0);
      inputs.push({ name, attr: a, version: a.version });
    }
    const uniforms = [];
    for (let i = 0; i < g.getProgramParameter(program, g.ACTIVE_UNIFORMS); i++) {
      const { name, type, size } = g.getActiveUniform(program, i);
      if (
        size !== 1 ||
        ![g.FLOAT, g.FLOAT_VEC2, g.FLOAT_VEC3, g.FLOAT_VEC4, g.FLOAT_MAT4, g.FLOAT_MAT3, g.BOOL, g.INT].includes(type)
      )
        return;
      uniforms.push({ name, type, loc: g.getUniformLocation(program, name) });
    }
    const feedback = alloc('TransformFeedback'),
      out = alloc('Buffer');
    g.bindTransformFeedback(g.TRANSFORM_FEEDBACK, feedback);
    g.bindBuffer(g.TRANSFORM_FEEDBACK_BUFFER, out);
    g.bufferData(g.TRANSFORM_FEEDBACK_BUFFER, n * 16, g.DYNAMIC_READ);
    g.bindBufferBase(g.TRANSFORM_FEEDBACK_BUFFER, 0, out);
    const clip = new Float32Array(n * 4);
    function sample(o, camera, start, count, data) {
      const mv = o.matrixWorld.clone().premultiply(camera.matrixWorldInverse);
      const mvp = mv.clone().premultiply(camera.projectionMatrix);
      if (!mvp.determinant() || g.isContextLost()) return false;
      const builtins = {
        projectionMatrix: camera.projectionMatrix,
        viewMatrix: camera.matrixWorldInverse,
        modelMatrix: o.matrixWorld,
        modelViewMatrix: mv,
        normalMatrix: o.normalMatrix.clone().getNormalMatrix(mv),
        cameraPosition: o.position.clone().setFromMatrixPosition(camera.matrixWorld),
      };
      g.useProgram(program);
      for (const { name, type, loc } of uniforms) {
        const v = builtins[name] ?? o.material.uniforms[name]?.value;
        if (v == null) return false;
        if (type === g.FLOAT) g.uniform1f(loc, v);
        else if (type === g.BOOL || type === g.INT) g.uniform1i(loc, v);
        else if (type === g.FLOAT_MAT4) g.uniformMatrix4fv(loc, false, v.elements);
        else if (type === g.FLOAT_MAT3) g.uniformMatrix3fv(loc, false, v.elements);
        else g['uniform' + (type === g.FLOAT_VEC2 ? 2 : type === g.FLOAT_VEC3 ? 3 : 4) + 'fv'](loc, v.toArray?.() ?? v);
      }
      g.bindVertexArray(vao);
      g.bindTransformFeedback(g.TRANSFORM_FEEDBACK, feedback);
      g.enable(g.RASTERIZER_DISCARD);
      g.beginTransformFeedback(g.POINTS);
      g.drawArrays(g.POINTS, start, count);
      g.endTransformFeedback();
      g.bindBuffer(g.TRANSFORM_FEEDBACK_BUFFER, out);
      g.getBufferSubData(g.TRANSFORM_FEEDBACK_BUFFER, 0, clip, 0, count * 4);
      if (g.getError() !== g.NO_ERROR) return false;
      const e = mvp.invert().elements;
      for (let j = 0; j < count; j++) {
        const i = j * 4,
          x = clip[i],
          y = clip[i + 1],
          z = clip[i + 2],
          w = clip[i + 3];
        const d = x * e[3] + y * e[7] + z * e[11] + w * e[15];
        if (!Number.isFinite(d) || !d) return false;
        for (let k = 0; k < 3; k++) data[j * 3 + k] = (x * e[k] + y * e[4 + k] + z * e[8 + k] + w * e[12 + k]) / d;
      }
      return true;
    }
    ready = true;
    return { sample, dispose, code, inputs };
  } finally {
    if (!ready) dispose();
  }
}

export function vertexData(o, camera, start, count, data) {
  const geometry = o.geometry;
  if (geometry.attributes.position.count > MAX) return false;
  try {
    if (gl === undefined) gl = document.createElement('canvas').getContext('webgl2', { antialias: false, depth: false });
    if (!gl || gl.isContextLost()) return false;
    let entry = cache.get(geometry);
    if (
      entry &&
      (entry.code !== o.material.vertexShader ||
        entry.version !== o.material.version ||
        entry.inputs.some((a) => geometry.attributes[a.name] !== a.attr || a.version !== a.attr.version))
    ) {
      entry.dispose();
      cache.delete(geometry);
    }
    if (!cache.has(geometry)) {
      if (cache.size >= 4) {
        const oldest = cache.keys().next().value;
        cache.get(oldest)?.dispose();
        cache.delete(oldest);
      }
      const built = compile(gl, o);
      cache.set(geometry, { code: o.material.vertexShader, inputs: [], dispose() {}, ...built, version: o.material.version });
    }
    entry = cache.get(geometry);
    return !!entry.sample && entry.sample(o, camera, start, count, data);
  } catch {
    return false;
  }
}
