/**
 * The two snippets that run before the toolbar bundle: its config global and
 * the localStorage bridge.
 *
 * WHY A BRIDGE: the toolbar keeps some state (text-edit drafts, the "Send to
 * agent" round marker) in localStorage. The bridge mirrors every
 * `show-and-tell-*` key to the sidecar's store, so the agent-side CLI can read
 * it and a fresh browser sees it. Order is load-bearing: config, bridge, then
 * bundle.
 */

/**
 * The keys the bridge shares with the server. Everything else in localStorage
 * (the toolbar's private `sk-*` keys, the app's own) stays in the browser.
 */
export const KV_PREFIX = 'show-and-tell-';

/** `kvUrl` must be absolute, so it works from any page path. */
export function kvBridge(kvUrl) {
  return `<script>
(function(){
  var KV = ${JSON.stringify(kvUrl)};
  var PREFIX = ${JSON.stringify(KV_PREFIX)};
  var MINE = function(k){ return typeof k === "string" && k.indexOf(PREFIX) === 0; };
  var LS; try { LS = window.localStorage; } catch (e) { return; }
  if (!LS || typeof Storage === "undefined") return;
  // Patch the prototype, scoped to localStorage. Assigning setItem/removeItem
  // on the localStorage object made them own properties, so an app doing
  // Object.keys(localStorage) (or for…in) saw two junk "keys".
  var proto = Storage.prototype, set = proto.setItem, del = proto.removeItem;
  if (proto.__satBridge) return;
  // Send awaits its own POST. Cache the confirmed marker without replaying
  // that POST (or triggering a second run of a hosted agent).
  window.__SAT_CACHE_ROUND__ = function(value){ set.call(LS, "show-and-tell-round", value); };
  // The toolbar reads this to tell "saved" from "falling back to this browser"
  // (toolbar/connection.js): the seed's HTTP status, then any failed write.
  var report = function(status){
    window.__SAT_KV_STATUS__ = status;
    try { document.dispatchEvent(new CustomEvent("show-and-tell:kv-status", { detail: { status: status } })); } catch (e) {}
  };
  // Seed synchronously: the bundle is deferred and reads localStorage as it
  // initialises, so an async seed would race it.
  try {
    var xhr = new XMLHttpRequest();
    xhr.open("GET", KV + "?prefix=" + PREFIX, false);
    xhr.send(null);
    report(xhr.status);
    if (xhr.status === 200) {
      var items = JSON.parse(xhr.responseText).items;
      // A fresh project store can reuse the same localhost URL. A missing
      // round on a successful seed supersedes a receipt from an old store.
      if (!items.some(function(i){ return i.key === "show-and-tell-round"; })) del.call(LS, "show-and-tell-round");
      items.forEach(function(i){ if (MINE(i.key)) set.call(LS, i.key, i.value); });
    }
  } catch (e) { report(0); }
  var sent = function(r){ report(r.ok ? 200 : r.status); };
  var failed = function(){ report(0); };
  proto.setItem = function(k, v){
    set.call(this, k, v);
    if (this === LS && MINE(k)) fetch(KV, { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key: k, value: String(v) }) }).then(sent, failed);
  };
  proto.removeItem = function(k){
    del.call(this, k);
    if (this === LS && MINE(k)) fetch(KV + "?key=" + encodeURIComponent(k), { method: "DELETE" }).then(sent, failed);
  };
  try { Object.defineProperty(proto, "__satBridge", { value: true }); } catch (e) {}
})();
</script>`;
}

/** The global the bundle reads at boot (see toolbar/entry.jsx). */
export function reviewConfig(config) {
  return `<script>window.__SAT_CONFIG__=${JSON.stringify(config)};</script>`;
}
