// Installed before the page builds a renderer. No Three import.
// Keep only the outer draws of the most recent render turn for
// each canvas. A postprocessing pass often follows the actual scene.
import { drawingScript } from './draw-observe.js';
function observeThree(w) {
  if (w.__SAT_GAME__ || w.__SAT_THREE__ || !w.EventTarget) return;
  var registry = w.__SAT_THREE__ = new WeakMap();
  var tools = w.__THREE_DEVTOOLS__ || (w.__THREE_DEVTOOLS__ = new w.EventTarget());
  if (!tools.addEventListener) return;
  tools.addEventListener("observe", function (event) {
    var renderer = event.detail, canvas = renderer && renderer.domElement;
    if (!canvas || typeof renderer.render !== "function" || registry.has(canvas) && registry.get(canvas).renderer === renderer) return;
    var draw = renderer.render, loop = renderer.setAnimationLoop, depth = 0, pending = false;
    var state = { renderer: renderer, renders: [], held: false };
    registry.set(canvas, state);
    var box = { copy: function (v) { return { x: v.x, y: v.y, z: v.z, w: v.w }; } };
    renderer.render = function (scene, camera) {
      if (!depth && w.__SAT_DRAW__ && (!state.loop || w.__SAT_DRAW__.afterDraw)) w.__SAT_DRAW__.draw(canvas);
      if (!depth && scene && scene.isObject3D && camera && camera.isCamera) {
        if (!pending) {
          pending = true;
          state.renders.length = 0;
          Promise.resolve().then(function () { pending = false; });
        }
        var target = null, view = null;
        try { target = renderer.getRenderTarget && renderer.getRenderTarget(); view = renderer.getViewport && renderer.getViewport(box); } catch (ignore) {}
        state.renders.push({ renderer: renderer, scene: scene, camera: camera, view: view, target: target && [target.width, target.height], frame: 0 });
        if (state.renders.length > 40) state.renders.shift();
      }
      depth++;
      try { return draw.apply(this, arguments); } finally { depth--; }
    };
    if (typeof loop === "function") renderer.setAnimationLoop = function (callback) {
      state.loop = !!callback;
      return loop.call(this, callback && function () { if (!state.held) return callback.apply(this, arguments); });
    };
  });
}

export const threeObserverScript = () => drawingScript() + '(' + observeThree.toString().replace(/\s+/g, ' ') + ')(window);';
