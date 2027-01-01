// The keyboard guard: a few lines that have to run before a page's own scripts.
//
// The project and the review toolbar share one keyboard, and a listener that has
// already heard a key cannot be made to un-hear it. So this takes the first place
// in line (window, capture) and does two things for the toolbar, which decides
// what each key means (toolbar/keyboard.js sets `on`):
//
//   - a review command is stopped there, press and release, before the page;
//   - a key typed into a note has to reach the note's own handlers, so it can't be
//     stopped. `hide(event)` lets it travel and has the page's listeners skip it.
//     For that, global key listeners the page adds from here on are wrapped.
//
// Focus and presses inside the toolbar are ours too. A dialog library listens on the
// document for both, and takes focus back or closes when they land outside it: the
// same wrapper has the page's global listeners skip the ones that are in our hosts.
// Leaving a field of the page for the toolbar is heard too (it may save then), except from a dialog, a menu or a list, which would take focus back.
// Letting go is always heard: a drag begun on the page can end over the toolbar.
//
// Nothing else on the page is touched: no timers, no events on its own elements,
// and until the toolbar sets `on`, no key either.
//
// `early` is false when page scripts may have run first. Their listeners on window
// can't be silenced from here: toolbar/keyboard.js has the hook a page can use.
//
// On a page opened as a game, server/game-hold.js already wraps listeners, and
// `hide` hands over to it.
//
// Kept as text, with no backslash, backtick or comment in it, because it is also
// written into inline scripts (server/loader-tag.js), where a function's
// toString() differs between bundles. toolbar/build.mjs turns it back into a
// function for the bundle, so there is one copy.
const BODY = `
if(w.__SAT_KEYS__)return;
var d=w.document,P=w.EventTarget.prototype,add=P.addEventListener,rem=P.removeEventListener,later=w.setTimeout.bind(w);
var T=["keydown","keypress","keyup"],s=d.currentScript,hidden=new WeakSet(),lent=[];
var g=w.__SAT_KEYS__={on:null,early:d.readyState==="loading"&&!!s&&ran(s)&&![].some.call(d.scripts,function(n){return n!==s&&ran(n);})};
function ran(n){return(!n.type||n.type.indexOf("javascript")>=0)&&!(n.src&&(n.async||n.defer));}
function hush(){}
function back(){lent.splice(0).forEach(function(h){if(h[0][h[1]]===hush)h[0][h[1]]=h[2];});}
g.hide=function(e){
if(hidden.has(e))return;
hidden.add(e);
if(w.__SAT_GAME__&&w.__SAT_GAME__.hide){w.__SAT_GAME__.hide(e);if(game)return;}
var k="on"+e.type;
e.composedPath().forEach(function(n){
var h=n[k];
if(typeof h!=="function"||h===hush)return;
if(n!==w&&n!==d&&(n.getRootNode()!==d||n.closest("[data-feedback-toolbar],[data-sat-root]")))return;
lent.push([n,k,h]);n[k]=hush;
});
later(back,0);
};
var game=w.__SAT_GAME__,listen=game&&game.native.listen||add;
g.listen=listen;
T.forEach(function(t){listen.call(w,t,function(e){back();if(g.on)g.on(e);},true);});
if(game)return;
var U=["focusin","focusout","pointerdown","mousedown","click","touchstart"],HOST="[data-feedback-toolbar],[data-sat-root]",MODAL="dialog,[role=dialog],[role=alertdialog],[aria-modal=true],[role=menu],[role=listbox]";
function inHost(n){return !!(n&&n.nodeType===1&&n.closest&&n.closest(HOST));}
function ours(e){return U.indexOf(e.type)>=0&&(e.composedPath().some(inHost)||e.type==="focusout"&&inHost(e.relatedTarget)&&!!e.target.closest&&!!e.target.closest(MODAL));}
function cap(o){return !!(o&&typeof o==="object"?o.capture:o);}
function watch(x){
if(!x)return;
var registry=new WeakMap();
x.addEventListener=function(t,f,o){
if(T.indexOf(t)<0&&U.indexOf(t)<0||!f||(typeof f!=="function"&&typeof f!=="object"))return add.apply(x,arguments);
var k=t+cap(o),m=registry.get(f),signal=o&&o.signal;
if(!m)registry.set(f,m={});
if(m[k]||(signal&&signal.aborted))return;
function drop(){if(m[k]===h){delete m[k];rem.call(x,t,h,cap(o));}}
function h(e){
if(hidden.has(e)||ours(e))return;
if(o&&o.once)drop();
return typeof f==="function"?f.call(this,e):f.handleEvent(e);
}
add.call(x,t,h,o&&o.once?Object.assign({},o,{once:false}):o);
m[k]=h;
if(signal)add.call(signal,"abort",drop,{once:true});
};
x.removeEventListener=function(t,f,o){
var m=(T.indexOf(t)>=0||U.indexOf(t)>=0)&&registry.get(f),k=t+cap(o);
if(m&&m[k]){rem.call(x,t,m[k],o);delete m[k];}
return rem.apply(x,arguments);
};
}
[w,d,d.documentElement,d.body].forEach(watch);
if(!d.body&&d.documentElement){
var observer=new MutationObserver(function(){if(d.body){watch(d.body);observer.disconnect();}});
observer.observe(d.documentElement,{childList:true});
}
`.replace(/\n/g, '');

/** The guard as a self-running script: the loader starts with it, and a page can put it in <head> itself. */
export const keyGuardScript = () => `(function(w){${BODY}})(window);`;
/** The body on its own, for the toolbar's build. */
export const KEY_GUARD_BODY = BODY;
/** The same guard, from the toolbar: for a page whose loader has no guard. The build replaces this with a plain function. */
export const installKeyGuard = (w) => new Function('w', BODY)(w);
