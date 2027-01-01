// All measurements use CSS pixels. A different projection or viewport can
// change the apparent size of an unchanged object and must invalidate a pair.
import {threePlace,threeFrame} from './three.js';
import {pageRect} from './selector.js';
export function objectSample(canvas,hit) {
  if(!canvas||!hit||hit.session)return;
  try{
    const frame=threeFrame(canvas,hit.view);
    if(!frame)return;
    const box=threePlace(canvas,hit,true,frame),r=pageRect(canvas);
    if(!box||!r.width||!r.height)return;
    const camera=frame.camera;
    const pose=[...camera.projectionMatrix.elements,...camera.matrixWorldInverse.elements].map(n=>Math.round(n*1000));
    if(pose.length!==32||!pose.every(Number.isSafeInteger))return;
    const projection=[r.width,r.height,box.left-r.left,box.top-r.top,box.width,box.height].map(Math.round);
    if(!projection.every(Number.isSafeInteger)||projection[4]<2||projection[5]<2)return;
    return {projection,pose};
  }catch{return;}
}
export function compareObjects(saved,current) {
  const a=saved?.projection,b=current?.projection;
  if(!a||!b||!saved.pose||!current.pose)return;
  if(a[0]!==b[0]||a[1]!==b[1]||saved.pose.length!==current.pose.length||
    saved.pose.some((n,i)=>Math.abs(n-current.pose[i])>2))return 'View changed. Compare size from the original camera.';
  if(!a[4]||!a[5])return;
  const signed=n=>(n>0?'+':'')+n;
  const change=i=>signed(Math.round(100*(b[i]/a[i]-1)))+'%';
  const dx=Math.round(b[2]+b[4]/2-a[2]-a[4]/2),dy=Math.round(b[3]+b[5]/2-a[3]-a[5]/2);
  const size=Math.abs(b[4]-a[4])+Math.abs(b[5]-a[5]);
  if(size<=2&&Math.abs(dx)+Math.abs(dy)<=2)return 'Same camera · Object bounds unchanged';
  return 'Same camera · Width '+change(4)+' · Height '+change(5)+' · Centre '+signed(dx)+', '+signed(dy)+' px';
}
