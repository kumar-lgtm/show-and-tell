import { holdGame } from './game-hold.js';
import { threeTools } from './three-pick.js';

// Install before project code. Scene objects and camera matrices never go into
// a model request. Only the explicitly picked object's label goes in a note.
export function watchGame(context) {
  return context.addInitScript({content:'('+holdGame.toString()+')(window);'});
}
async function withScene(page,fn,data) {
  const tools=await page.evaluateHandle('('+threeTools.toString()+')(window.__SAT_GAME__)');
  try { return await tools.evaluate(fn,data); } finally { await tools.dispose(); }
}

export async function freezeScene(page,zoom=1) {
  if (!Number.isFinite(zoom)||zoom<.25||zoom>4) throw Error('Use a camera zoom from 0.25 to 4');
  await page.evaluate(()=>window.__SAT_GAME__.freeze());
  return withScene(page,(tools,zoom)=>{
    const stage=tools.stage();
    if (!stage) return {objects:[],camera:'No Three.js scene identified'};
    const {renderer,scene,camera}=stage;
    if (zoom!==1) {
      if (stage.target || !camera.clone || !(camera.zoom>0)) throw Error('This camera needs the project renderer');
      const view=camera.clone();
      view.zoom=camera.zoom*zoom;
      if (camera.parent) camera.matrixWorld.decompose(view.position,view.quaternion,view.scale);
      view.updateProjectionMatrix();
      renderer.render(scene,view);
    }
    const objects=[];
    scene.traverseVisible(node=>{
      if (objects.length>=64 || !(node.name||node.isMesh||node.isLight)) return;
      const names=[];
      for (let n=node;n && n!==scene && names.length<5;n=n.parent) if (n.name) names.unshift(n.name.slice(0,48));
      objects.push((names.join(' › ')||node.type).slice(0,140));
    });
    return {objects,camera:camera.type+' · '+zoom+'× (preview only)'};
  },zoom);
}
export async function objectAt(page,point) {
  return withScene(page,(tools,[x,y])=>{
    x=x*visualViewport.width+visualViewport.offsetLeft;
    y=y*visualViewport.height+visualViewport.offsetTop;
    const canvas=document.elementFromPoint(x,y);
    if (canvas?.localName!=='canvas') return;
    const r=canvas.getBoundingClientRect();
    const hit=tools.pick(2*(x-r.left)/r.width-1,1-2*(y-r.top)/r.height);
    if (!hit) return;
    const {names,kind,position}=tools.describe(hit);
    return {label:(names.join(' › ')||kind).slice(0,160),position};
  },point);
}
