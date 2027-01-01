// Report the selected target, never infer support from a different canvas.
export function describeView(note) {
  const {three, surface, targetElement:el,reviewContext:ctx}=note;
  const step=ctx?.returnPoint?.step||ctx?.view?.step;
  const slide=ctx?.returnPoint?.slide?.at;
  const bits=[];
  if(slide?.length===2&&ctx.returnPoint.slide.kind==='slides')bits.push('Slide '+(slide[0]+1)+' of '+slide[1]);
  else if(Number.isInteger(step?.slide))bits.push('Slide '+(step.slide+1));
  if(Number.isInteger(step?.x)&&Number.isInteger(step?.y)&&Number.isInteger(step?.slide))bits.push('Camera position');
  if(three){
    if(three.session) bits.push('This run only');
    else bits.push(three.kind==='part'?'3D part':'3D '+three.kind);
  } else if(surface) bits.push(surface.kind==='2d'?'2D object':'Layer');
  else if(el?.localName==='canvas')bits.push('Canvas point');
  if(typeof window!=='undefined' && window.__SAT_GAME__)bits.push(typeof window.__SHOW_AND_TELL__?.game?.restore==='function'?'Game state':'Reference frame only');
  else if(el?.closest?.('[contenteditable=true],[role=textbox]'))bits.push('Editor');
  else if(el?.ownerDocument?.defaultView?.frameElement)bits.push('Embedded view');
  if(el?.ownerDocument?.querySelector('#storybook-root, #storybook-docs'))bits.push('Storybook');
  const component=el?.closest?.('[data-component],[data-testid],[data-pencil-id]');
  if(component&&!component.closest('[data-private],[data-show-and-tell-private]')){
    const name=component.dataset.component||component.dataset.testid||component.dataset.pencilId;
    if(/^[\w .-]{1,55}$/.test(name||''))bits.push(name);
  }
  if(ctx?.surface)bits.push(ctx.surface);
  if(ctx?.state?.length)bits.push(ctx.state.join(', '));
  if(note.playhead?.frame!=null)bits.push('Frame '+note.playhead.frame);
  else if(note.playhead?.clips?.length)bits.push(note.playhead.clips[0].id);
  return bits.join(' · ');
}
