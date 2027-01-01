import { pageKey, sessionKeyOf, readConfig } from "./page-key.js";
import { installFonts } from "./brand.js";
import { createReviewTools } from "./review-tools.js";
import { viewport, belongsToViewport, simulatedChild } from "./viewport.js";
/**
 * Entry point of the Show and tell toolbar bundle. Plain JavaScript: the file
 * keeps its .jsx name because the build and the docs point at it.
 *
 * It reads its config from a global the review server writes into the page
 * (server/client.js), so a per-link endpoint needs no rebuild, mounts the native
 * toolbar (native/index.js) and starts our layers once the review server has
 * given this page a session. One session answer and one event stream feed them all.
 */
import { createNative } from "./native/index.js";
import { createEditMode } from "./edit-mode.js";
import { openCopyView } from "./copy-open.js";
import { createReplies } from "./replies.js";
import { createCritique } from "./critique.js";
import { createLayoutIntent } from "./layout-intent.js";
import { isProposal } from "./arrange.js";
import { installReviewerGlobals } from "./reviewer.js";
import { installBox } from "./box.js";
import { createConnection } from "./connection.js";
import { createVoice } from "./voice.js";
import { installPopupStyle } from "./popup-style.js";
import { keepChromeAvailable } from "./chrome-availability.js";
import { createAgentWork } from "./agent-work.js";
import { createCheck } from "./check.js";
import { installReplay } from "./replay.js";
import { reviewContext } from "./review-context.js";
import { createFresh, takeResume } from "./fresh.js";
import { createTweak } from "./tweak.js";
import { installToolbarKeys } from "./a11y.js";
import { startKeyboard } from "./keyboard.js";
import { installPlayhead, pointedPlayhead, belongsToMoment } from "./playhead.js";
import { installPoint, takePoint } from "./point.js";
import { attachInteraction } from "./interaction.js";
import { installGame, gameNote, belongsToStop } from "./game.js";

const CONFIG = readConfig();

// Only local reviews include a reproducible path. Shared links expose no interaction history.
const captureContext = CONFIG.localHandoff === true || CONFIG.agentWork?.connection ? reviewContext : undefined;

/**
 * Resolve the session endpoint to an absolute URL.
 *
 * A host may inject a root-relative path (`/p/<token>/__ag`), and a page can be
 * served from a nested one. Normalising once here means nothing downstream
 * derives a URL from `location.pathname`.
 */
function absoluteEndpoint(endpoint) {
  if (!endpoint) return undefined;
  try {
    return new URL(endpoint, window.location.origin).toString().replace(/\/$/, "");
  } catch {
    return undefined;
  }
}

function mount() {
  // Injection is per-HTML-file, so a site that frames its own pages would get a
  // second toolbar inside the frame.
  // A host that shows its pages inside its own frame (Storybook's story pane) opts in with `framed`.
  if (window.top !== window.self && !simulatedChild() && !CONFIG.framed) return;
  // Run checks measures other widths in a hidden copy of the page (measure.js); nothing mounts there.
  if (window.name === "show-and-tell-measure") return;
  // A page with its own timeline (a film, a HyperFrames preview): notes carry the time, and pointing holds it still.
  installPlayhead();
  installPoint();
  // Before anything of ours listens for a key (keyboard.js).
  if (CONFIG.toolbar !== false) startKeyboard(CONFIG.keys);
  if (!CONFIG.media && CONFIG.game !== false && CONFIG.toolbar !== false) installGame({ endpoint: absoluteEndpoint(CONFIG.endpoint), forced: CONFIG.game === true });
  installFonts(absoluteEndpoint(CONFIG.endpoint));
  installReviewerGlobals(absoluteEndpoint(CONFIG.endpoint));
  installBox();
  if (document.getElementById("sat-root")) return;
  // Before any host of ours is added: a page can make them inert with the rest (chrome-availability.js).
  keepChromeAvailable();
  watchRoutes();
  // The bar first: every layer below reads its theme from it, and it is there to
  // comment with when the review server is not.
  if (CONFIG.toolbar !== false) mountNative();
  // Say so on the toolbar when nothing is being saved (connection.js). The
  // config may name the project; the loader always sets __SAT_PROJECT__.
  connection = createConnection({
    endpoint: absoluteEndpoint(CONFIG.endpoint),
    expectedName: CONFIG.name || (typeof window.__SAT_PROJECT__ === "string" ? window.__SAT_PROJECT__ : ""),
    recoverSession: () => join(),
  });
  window.__SAT_CONNECTION__ = connection;
  if (CONFIG.agentWork) window.__SAT_AGENT_WORK__ = createAgentWork({endpoint:absoluteEndpoint(CONFIG.endpoint), integrated: CONFIG.toolbar !== false, ...(typeof CONFIG.agentWork === 'object' ? { hint: CONFIG.agentWork.hint, connection: CONFIG.agentWork.connection, livePage: !!CONFIG.agentWork.livePage } : {})});
  // A server that was down at load and came back: start the layers now.
  document.addEventListener("show-and-tell:health", (e) => {
    if (e.detail?.ok && !started) join();
  });

  // Critique-only links mount no toolbar. The bundle still loads — our layers
  // need it — but the reviewer is not handed a control for adding their own
  // notes on a page whose whole purpose is to show them someone else's.
  // ⚠️ `startLayers` must still run, so the session is resolved directly below
  // as it is with a toolbar.
  if (CONFIG.toolbar === false) {
    window.__SAT_TOOLBAR_OFF__ = true;
  }
  join();
}

function mountNative() {
  if (captureContext) installReplay();
  native = createNative({
    endpoint: absoluteEndpoint(CONFIG.endpoint),
    // Which markers are drawn: this viewport's, and on a film those of the moment showing.
    belongs: (a) => belongsToViewport(a) && belongsToMoment(a) && belongsToStop(a),
    // Read as the target is chosen, while its popover is still open.
    contextFor: captureContext && ((el) => captureContext({}, el)),
    copy: CONFIG.copyToClipboard !== false,
    webhookUrl: CONFIG.webhookUrl || undefined,
    // What is set here is stored: the same object is sent next. The comment box
    // is still open, which is how the film and game layers know their moment.
    onAdd: (note, selection) => {
      note.viewport ||= viewport();
      if (captureContext) note.reviewContext ||= captureContext(note);
      Object.assign(note, takePoint(selection));
      if (!selection.moving && captureContext) attachInteraction(note);
      if (!selection.moving) gameNote(note);
      const at = note.playhead ? null : pointedPlayhead(note);
      if (at) note.playhead = at;
      // Counts it on the bar at once, before the server lists it.
      if (!selection.moving) review?.added(note);
    },
    // Layout moves: what else is known about the page as the move is added, then the server's own copy.
    onArrange: (note) => {
      if (captureContext) note.reviewContext ||= captureContext(note);
      gameNote(note);
      const at = pointedPlayhead(note);
      if (at) note.playhead = at;
    },
    onArranged: (saved) => review?.added(saved),
    onUpdate: () => review?.refresh(),
    onDelete: (note) => { review?.forget?.([note]); review?.refresh(); },
    // Clear all tombstones my notes; a cleared edit must take its overlay with it.
    onClear: (list) => { for (const a of list) editMode?.clearCommitted(a.id, "dismissed"); review?.forget?.(list); review?.refresh(); },
  });
  window.__SAT_NATIVE__ = native;
  // Enter and Space open the collapsed bar; Esc closes Settings before the bar (a11y.js).
  installToolbarKeys();
}

/** Ask the review server for this page's session, and give it to everything that follows one. */
async function join() {
  const page = pageKey(), session = await resolveSession();
  if (!session) return;
  native?.setSession(session, page);
  switchSession(session.id);
}

async function resolveSession() {
  const requested = pageKey();
  const endpoint = absoluteEndpoint(CONFIG.endpoint);
  if (!endpoint) return null;
  try {
    const res = await fetch(`${endpoint}/sessions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url: window.location.href, ...(sessionKeyOf(window.location.href) ? { pageKey: sessionKeyOf(window.location.href) } : {}) }),
    });
    connection?.report("sessions", res, "sessions");
    if (!res.ok) return null;
    const session = await res.json();
    return pageKey() === requested && session?.id ? session : null;
  } catch {
    connection?.report("sessions", null);
    return null;
  }
}

/**
 * Client-side routes.
 *
 * ⚠️ A session is ONE page, and everything here used to resolve it once, at
 * load. On a single-page app (Next, React Router, SvelteKit, Astro view
 * transitions) the reviewer then walks to /pricing without a reload, and every
 * note, edit and answer they leave there is filed under the page they STARTED
 * on — measured: an edit made on /pricing was stored against /. The agent
 * then looks for the fix in the wrong file.
 *
 * So a pathname change is broadcast as `show-and-tell:route`. The native
 * toolbar turns to the new page's notes at once, and it and our layers follow
 * its session through `join`. History methods are wrapped because
 * `pushState` fires no event; `popstate` covers back/forward; the poll is the
 * backstop for routers that navigate some other way (the Navigation API,
 * a framework that captured `history.pushState` before we wrapped it).
 */
// The page key, not the bare pathname: a host routing by query (routeKey, page-key.js) changes page on replaceState(?id=…).
let routePath = typeof location !== "undefined" ? pageKey() : "/";
function checkRoute() {
  if (pageKey() === routePath) return;
  routePath = pageKey();
  document.dispatchEvent(new CustomEvent("show-and-tell:route", { detail: { pathname: routePath } }));
}
function watchRoutes() {
  if (window.__SAT_ROUTES__) return;
  window.__SAT_ROUTES__ = true;
  for (const method of ["pushState", "replaceState"]) {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      queueMicrotask(checkRoute);
      return result;
    };
  }
  addEventListener("popstate", checkRoute);
  if (CONFIG.routeHash) addEventListener("hashchange", checkRoute);
  setInterval(checkRoute, 1000);
  document.addEventListener("show-and-tell:route", () => {
    native?.turn();
    critique?.reload();
    join();
  });
}

function switchSession(sessionId) {
  if (!started) return startLayers(sessionId);
  if (sessionId === window.__SAT_SESSION__) return;
  window.__SAT_SESSION__ = sessionId;
  editMode?.setSession(sessionId);
  tweak?.setSession(sessionId);
  review?.setSession(sessionId);
  voice?.setSession(sessionId);
  openStream(sessionId);
  document.dispatchEvent(new CustomEvent("show-and-tell:session", { detail: { sessionId } }));
}

let native = null;
let connection = null;
let editMode = null;
let tweak = null;
let replies = null;
let critique = null;
let layoutIntent = null;
let stream = null;
let review = null;
let voice = null;
let check = null;
let started = false;

/**
 * Start the sharekit layers for a session.
 *
 * Two independent concerns share one stream, and they must fail independently:
 * a page that brings its own editor still needs to receive an agent's
 * clarifying question. Bundling them meant standing down the editor also
 * silenced replies, which is the opposite of what a page-with-its-own-editor
 * wants.
 */
function startLayers(sessionId) {
  if (started || !sessionId) return;
  started = true;
  window.__SAT_SESSION__ = sessionId;
  const endpoint = absoluteEndpoint(CONFIG.endpoint);

  // --- direct editing (optional) ---
  //
  // Stand down when the page already ships its own editor. Two contenteditable
  // systems over the same text is not a merge, it is a coin flip: whichever
  // saves last wins, and edits made in one are invisible to the other. A page
  // that built its own knows more about its content model than we do. Detected
  // by the marker attribute so no page has to be changed to be safe.
  if (CONFIG.edit === false) {
    window.__SAT_EDIT_STANDDOWN__ = "disabled for this link";
  } else if (document.querySelector("[data-editid]")) {
    window.__SAT_EDIT_STANDDOWN__ = "page has its own editor ([data-editid])";
  } else {
    editMode = createEditMode({ endpoint, sessionId, context: captureContext, integrated: CONFIG.toolbar !== false });
    window.__SAT_EDIT__ = editMode;
    document.addEventListener("show-and-tell:edit-toggle", (e) => editMode.toggle(e.detail?.on));
  }

  // Copy edit mode: `window.__SAT_COPY__.open()` opens the copy view
  // (the "All copy" button in the text editing panel does the same).
  // Off with `copyView: false`: All text reads the project's source through the
  // review server, and a hosted link has neither.
  const copyView = CONFIG.copyView !== false;
  if (copyView) {
    window.__SAT_COPY__ = { open: () => openCopyView(endpoint) };
    // The public handle: window.__SHOW_AND_TELL__.allText() opens All text from a script or the console.
    window.__SHOW_AND_TELL__ = { ...(window.__SHOW_AND_TELL__ || {}), allText: () => openCopyView(endpoint) };
  }

  if (CONFIG.toolbar !== false) {
    // Tweak: before the review tools, so the bar shows its mode at once.
    // `!== false` like critique: a cached older config must not turn it off.
    // Phone-sized Cancel and Add, and room for Dictate, in the comment popup.
    installPopupStyle();
    if (CONFIG.tweak !== false) tweak = createTweak({ endpoint, sessionId, context: captureContext });
    review = createReviewTools({ endpoint, sessionId, editMode, copyView, localHandoff: CONFIG.localHandoff === true, connection: CONFIG.agentWork?.connection });
    window.__SAT_REVIEW__ = review;
    // Off with `voice: false`, for a host with no transcription route. The bar
    // offers Talk only while this handle exists (review-tools.js modeAvailable).
    if (CONFIG.voice !== false) {
      voice = createVoice({ endpoint, sessionId, contextFor: captureContext, config: CONFIG.voice || {} });
      window.__SAT_VOICE__ = voice;
    }
    // Is this page older than its source? (fresh.js) Off with `fresh: false` in the config.
    const fresh = CONFIG.fresh !== false ? createFresh({ endpoint }) : null;
    window.__SAT_FRESH__ = fresh;
    // Check the fix: what the agent closed since this browser's Send, one change at a time.
    check = createCheck({ endpoint, fresh, since: CONFIG.agentWork?.since, connection: CONFIG.agentWork?.connection });
    window.__SAT_CHECK__ = check;
    // Back from Reload and check: carry on checking.
    const resume = takeResume();
    if (resume?.then === "check") check.resume(resume.id);
    if (simulatedChild() && window.parent.__SAT_SIMULATOR__.target) {
      const target = window.parent.__SAT_SIMULATOR__.target;
      window.parent.__SAT_SIMULATOR__.target = null;
      setTimeout(() => review.locate(target), 300);
    }
  }

  // --- agent replies (always) ---
  replies = createReplies({ endpoint, connection: CONFIG.agentWork?.connection });
  window.__SAT_REPLIES__ = replies;

  // --- agent critique (mode) ---
  //
  // Renders `author=agent` annotations, which the toolbar's own markers never
  // include: an agent's opinion is not a note of the reviewer's to delete.
  //
  // ⚠️ `!== false`, not truthiness. The bundle is cached for an hour, so a
  // reviewer can be running a build older than the flag that controls it —
  // absent has to keep meaning on, or a stale cache silently turns modes off.
  //
  // With critique off the layer still runs for Run checks (More), measuring
  // needs no agent (show-and-tell.pen 9.4), but it loads no agent notes.
  if (CONFIG.critique !== false || CONFIG.toolbar !== false) {
    critique = createCritique({ endpoint, opinion: CONFIG.critique !== false, toolbar: CONFIG.toolbar !== false });
    window.__SAT_CRITIQUE__ = critique;
  }

  // --- layout intent (mode) ---
  //
  // Asks what a drag meant, off the stream below. Layout moves
  // (arrange.js) asks before Add; this is for an older bundle in another tab.
  if (CONFIG.layoutIntent !== false && CONFIG.toolbar !== false) {
    layoutIntent = createLayoutIntent({ endpoint });
    window.__SAT_LAYOUT_INTENT__ = layoutIntent;
  }

  openStream(sessionId);
}

// A browser gives one address six connections, for every tab together. An open
// stream holds one, so six tabs of an app left none for saving a note. A tab
// nobody is looking at closes its own, and picks up where it stopped when seen.
let streamFor = null, lastEvent = "", hiding = 0;
document.addEventListener("visibilitychange", () => {
  clearTimeout(hiding);
  if (document.hidden) hiding = setTimeout(() => { stream?.close(); stream = null; }, 1500);
  else if (streamFor && !stream) openStream(streamFor, true);
});

function openStream(sessionId, resume = false) {
  const endpoint = absoluteEndpoint(CONFIG.endpoint);
  if (!endpoint) return;
  stream?.close(); stream = null;
  if (streamFor !== sessionId) lastEvent = "";
  streamFor = sessionId;
  if (document.hidden) return;
  try {
    stream = new EventSource(`${endpoint}/sessions/${sessionId}/events${resume && lastEvent ? `?lastEventId=${encodeURIComponent(lastEvent)}` : ""}`);
    const onFrame = (event) => {
      try {
        const data = JSON.parse(event.data);
        const payload = data.payload || {};
        const { id, status } = payload;
        if (editMode && id && (status === "resolved" || status === "dismissed")) {
          editMode.clearCommitted(id, status);
        }
        // One stream for every subscriber. Each ignores what is not its own.
        native?.ingest(payload);
        review?.ingest(payload);
        check?.ingest(payload);
        replies.ingest(payload);
        critique?.ingest(payload);
        if (!isProposal(payload)) layoutIntent?.ingest(payload);
      } catch { /* keepalive or malformed frame */ }
    };
    // The server sends every frame twice, named and unnamed, so a tab with an
    // older bundle keeps working. Listen to both and handle each change once.
    const seen = new Set();
    const once = (event) => {
      if (event.lastEventId) lastEvent = event.lastEventId;
      // `lastEventId` is the row's `updated_at`; pairing it with the payload id
      // identifies one change without growing unbounded per annotation.
      const key = `${event.lastEventId || ""}:${event.data}`;
      if (seen.has(key)) return;
      seen.add(key);
      // Bounded: the stream replays 7 days on a fresh connection, and this only
      // has to catch a duplicate arriving in the same instant as its twin.
      if (seen.size > 200) seen.clear();
      onFrame(event);
    };
    stream.addEventListener("annotation.updated", once);
    stream.onmessage = once;
  } catch { /* no EventSource — commits still work, overlays just linger */ }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", mount);
} else {
  mount();
}
