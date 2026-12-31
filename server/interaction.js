// A small, inert storyboard. Times are elapsed milliseconds in the recording,
// never instructions for driving a page. All images stay in the local store.
export const FRAMES = 12, COLS = 3, WIDTH = 320, HEIGHT = 180;
export function cleanInteraction(raw) {
  if (!raw || !Array.isArray(raw.frames) || raw.frames.length < 2 || raw.frames.length > FRAMES) return;
  const frames = [];
  for (const f of raw.frames) {
    if (!f || !Number.isInteger(f.ms) || f.ms < 0 || f.ms > 12000 || frames.at(-1)?.ms >= f.ms) return;
    const frame = {ms:f.ms};
    if (['press','move','scroll','release','navigate'].includes(f.action)) frame.action=f.action;
    if (Number.isInteger(f.stop) && f.stop>=0 && f.stop<1000) frame.stop=f.stop;
    if (Number.isInteger(f.time) && f.time>=0 && f.time<86400000) frame.time=f.time;
    frames.push(frame);
  }
  return {type:['canvas','tab'].includes(raw.type)?raw.type:'preview',frames};
}
export function interactionLabel(raw) {
  const clip=cleanInteraction(raw);
  if (!clip) return '';
  const seconds=f=>(f.ms/1000).toFixed(2);
  return 'Interaction · '+seconds(clip.frames[0])+'–'+seconds(clip.frames.at(-1))+' s';
}
