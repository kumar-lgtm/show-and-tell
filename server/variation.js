// A project opts in by listing numeric root CSS properties. No evaluation,
// injected stylesheets, playback recording or model calls.
// Also evaluated on a clean page by Playwright. Keep this function self-contained.
export function parameters() {
  const numeric = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|%|rem|s|ms|deg|vh|vw)?$/;
  const source=window.__SHOW_AND_TELL__?.parameters;
  if (!Array.isArray(source)) return [];
  const style=getComputedStyle(document.documentElement);
  return source.slice(0,12).flatMap(item=>{
    const {property,label,min,max,step=1}=item||{};
    if (typeof property!=='string' || !/^--[a-zA-Z][\w-]{0,60}$/.test(property)) return [];
    if (source.slice(0,12).filter(p=>p?.property===property).length!==1) return [];
    const m=numeric.exec(style.getPropertyValue(property).trim());
    if (!m || m[0].length>64 || ![min,max,step].every(Number.isFinite) || step<=0 || min>=max || min< -1e6 ||
        max>1e6 || Number(m[1])<min || Number(m[1])>max || (max-min)/step>100000) return [];
    return [{property,label:typeof label==='string'?label.slice(0,48):property,min,max,step,from:m[0],unit:m[2]||''}];
  });
}

// The names and units toolbar/variations.js offers, in valid CSS spelling only ("20.px" isn't).
const NAME = /^--[a-zA-Z][\w-]{0,60}$/;
const VALUE = /^(-?(?:\d+(?:\.\d+)?|\.\d+))(px|%|rem|s|ms|deg|vh|vw)?$/;

/** A private copy of the changes, or null if any of them is not one plain number becoming another in the same unit. */
export function readChanges(changes) {
  if (!Array.isArray(changes) || changes.length < 1 || changes.length > 12) return null;
  const picks = Array.from(changes, (c) => ({ property: c?.property, from: c?.from, to: c?.to }));
  const good = picks.every(({ property, from, to }) => {
    if (![property, from, to].every((s) => typeof s === 'string' && s.length <= 64) || !NAME.test(property)) return false;
    const a = VALUE.exec(from), b = VALUE.exec(to);
    return !!a && !!b && a[2] === b[2] && Number(a[1]) !== Number(b[1]) && [a, b].every((m) => Math.abs(Number(m[1])) <= 1e6);
  });
  return good && new Set(picks.map((p) => p.property)).size === picks.length ? picks : null;
}

/** The human-readable request and the exact values must agree. */
export function variationComment(selection) {
  const changes=readChanges(selection?.changes);
  if (!changes || !['A','B','Mix'].includes(selection.choice)) return null;
  const labels=changes.map(({property,from,to})=>property+' from '+from+' to '+to);
  return 'Use preview '+selection.choice+' on this page. Change '+labels.join(', ')+'. Preserve the other settings.';
}

// Check the project's own declarations on two fresh loads. The note cannot
// declare a property editable or supply its own limits.
export function matchesVariation(selection, snapshot, side) {
  const picks=readChanges(selection?.changes), frames=snapshot?.frames;
  if (!picks || !['from','to'].includes(side) || snapshot?.problem || !Array.isArray(frames) || frames.length!==2 ||
      !frames.some(f=>f?.viewport?.width<600) || !frames.some(f=>f?.viewport?.width>=600)) return false;
  return frames.every(f=>f?.found && !f.wrongState && !f.view?.why && !f.errors?.length &&
    Array.isArray(f.parameters) && picks.every(p=>{
      const list=f.parameters.filter(field=>field.property===p.property);
      if (list.length!==1) return false;
      const {from, min, max, step, unit}=list[0], to=parseFloat(p.to);
      const ticks=(to-min)/step;
      return from===p[side] && (VALUE.exec(p.to)[2]||'')===unit &&
        to>=min && to<=max && Number.isFinite(ticks) && Math.abs(ticks-Math.round(ticks))<1e-7;
    }));
}
