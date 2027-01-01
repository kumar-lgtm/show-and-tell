# Show and tell annotation engine

Show and tell reads existing reviews without converting the review database.

## Upgrading from an earlier toolbar

Open each page with unsent comments in the same browser profile, on the
same origin, in the same project and as the same reviewer. The toolbar checks
that page’s stored comments and retries eligible drafts using their original
IDs. A previous version could mark a draft as sent even when a request
failed. In that case, the toolbar waits for the matching session’s list
and skips any note already there, including closed notes.

It checks the new queue before removing a draft
from the old store. If the queue or browser storage is full, a draft may
stay in the old store without appearing in the toolbar. Let waiting notes
sync, free space if necessary and reload the page. Keep the site’s browser
data until you’ve confirmed the notes in Inbox.

## Review a presentation or interactive page

Open the toolbar and choose **Use the page** (the pointer) to play a slide,
open a menu or follow a link. Press the pointer again to comment. On a
keyboard, Alt + Up and Alt + Down move from an element to its parent and back
while writing a note.

When several things overlap, open the target name above the comment. Move
over the choices or use the arrow keys to preview each outline. Choose the
one you meant and keep typing. Escape closes the list without clearing the
draft.

Inside a same-origin frame you can select the slide's HTML and the pictures
behind it. Three.js can also expose the individual objects in the canvas.
Browser-native fullscreen and frames from another origin can limit access
to the toolbar or the contents.

## Three.js targets

Load the development toolbar **before creating the WebGL renderer**. If a
previous installation added a loader line, reinstall it to get the early
observer. The observer uses Three.js renderer announcements and the page's
own scene and camera. It keeps no image history. It does not need a second
copy of Three.js. For a same-origin iframe with a toolbar in its parent,
load just the observer in the child before the scene script. Use the same
review server and path prefix as the parent loader.

```html
<script src="http://127.0.0.1:55930/three.js"></script>
```

For ordinary meshes the project can leave its rendering code alone. A name
makes the target readable. A stable ID helps Show and tell find it again if
the scene is rebuilt. These are optional hints.

```js
desk.name = 'Desk'
drawer.name = 'Top drawer'
drawer.userData.reviewId = 'desk/top-drawer'
drawer.userData.source = 'src/furniture.js:42'
```

- **Comment** targets the nearest tested surface. Choose the title to
  preview a named parent, the canvas, or overlapping HTML. **Talk** saves
  separate targets for separate points, even on the same canvas.
- **Pause animations** holds a renderer using `setAnimationLoop`. Commenting
  on one of its meshes holds that canvas until the comment closes. An app
  that manages its own clock can assign `canvas.showAndTellPause = on => …`
  to suspend and resume its own simulation and clock. Account for elapsed
  wall time when resuming. A regular review leaves application timers alone.
- The `three` field keeps the name path, instance index when applicable,
  local and world hit point, available material, colour and source hints.
  Use `feedback <name> json` for raw coordinates. The canvas selector and
  percentage point remain available for screenshots. Browser checks on the
  page do not replay a specific 3D pose or verify a mesh edit. `check` takes
  no goals for a note on a 3D object or a projected part, because it can only
  measure the whole canvas. The reviewer decides.
- For a reload, use a unique review ID or a unique path of names. Keep
  instance order stable. Ambiguous or unnamed objects use a runtime UUID.
  Their notes remain in Inbox after reload. A hidden or missing target
  loses its marker until it can be found again.
- Side-by-side camera views on one canvas keep separate pins. Keep the
  viewport layout stable across reloads. Overlapping cameras, mirrors and
  postprocessing can make the source of a pixel ambiguous.
- The outline follows a convex envelope or projected bounds. It can include
  holes and occluded surfaces. Point clouds, lines, sprites, large scenes
  beyond the picking budget and other engines may only give a canvas point.

### Automatic picking inside merged meshes

Run `show-and-tell setup /path/to/project`, open **Comment** and point at a
moving part. Look for a part name above the outline. Use the title on the
draft to move up to the mesh or canvas. With an HTML or Vite preview started
by setup, same-origin frames served by that preview get their own observers
and share the parent's toolbar.

For a non-indexed Three.js `ShaderMaterial`, the picker looks for consecutive
triangles with a shared pivot or part ID. Examples include `aPivot`, `aPiv`
and `partId`. It runs the vertex shader in a separate WebGL2 context and
casts against the resulting positions. A saved part pin keeps its triangle
and the location within it. The picker samples those three vertices again
as the shape moves. A change to the part's geometry can invalidate the pin.

Labels are best effort. Matching named corners can identify cards. A complete
staggered 10/9/7 key layout is interpreted as QWERTY. A textured strip can
be labeled as a sheet. Other pieces get numbers. Use a named picking scene
for different keyboard layouts or when the exact names matter.

The automatic path is bounded to 200,000 vertices and 2,048 runs. It works
with float positions and simple vertex inputs. Shader includes, custom
defines, texture-driven vertex motion, instancing and indexed batches need
other picking paths. A fragment shader can also discard part of a triangle.
If the vertex pass is unavailable, ordinary mesh or canvas selection remains
available. An explicit `showAndTellThree` hook takes priority. The drawing
observer opt-out below also disables automatic batch picking.

### Custom geometry and cameras

When the automatic picker cannot distinguish the parts of a merged mesh,
supply a lightweight picking scene of named meshes.
Use the same camera, place each mesh where its visible counterpart is this
frame, and keep its identity stable. The callback runs during picking and
while showing pins. Reuse the scene and meshes. Do not call render inside it.

```js
// panelProxy belongs only to pickScene, never the rendered scene.
panelProxy.name = 'Side panel'
panelProxy.userData.reviewId = 'cabinet/side'
renderer.domElement.showAndTellThree = () => {
  if (!cabinetVisible) return null
  panelProxy.position.copy(panelPosition)
  panelProxy.quaternion.copy(panelRotation)
  pickScene.updateMatrixWorld(true)
  return { scene: pickScene, camera }
}
```

The hook also receives the observed draw as its first argument when
available. A project that already owns the camera and scene can provide them
directly even if renderer discovery was too late. Return null while there is
no pickable view. A thrown error or miss leaves the canvas selectable.

## Moving and embedded projects

Open **Comment** to pick. Select the name above a draft to choose an overlapping
part, its canvas or another layer. Switch to **Use the page** to navigate.
**More → Pause animations** can hold several things while you compare them.
Closing the toolbar releases its holds. A separate film timeline or game clock
continues to use the [playback controls](films-and-games.md).

### Which integrations need setup?

| Project | Automatic behavior | When to add a hook |
| --- | --- | --- |
| Canvas 2D | Picks simple filled rectangles, circles, ellipses and drawn images. A unique drawing type and colour let a pin follow a moving shape. | Use named parts for repeated sprites, paths, compositing, clipped or rotated artwork. |
| WebGL, WebGPU or a custom renderer | A canvas remains selectable by point or region. Common draw loops pause while you comment. | Supply projected parts to identify objects without a Three.js scene. |
| Three.js and React Three Fiber | Follows ordinary meshes and [supported shader batches](#automatic-picking-inside-merged-meshes). | For other merged or displaced meshes use a [picking scene](#custom-geometry-and-cameras) or projected parts. Give rebuilt objects stable IDs. |
| GSAP and Lenis | Discovers global instances and respects existing pauses. | Register module-local instances below. Supply a [timeline](films-and-games.md) to seek to an exact time. |
| Closed components and embedded pages | Select a location on an isolated frame or a closed custom-element host. Same-origin previews support deeper picking. | Expose selected parts on the host, or run the toolbar in the embedded project itself. |
| Virtualized lists | Tracks elements by a stable record attribute, even below a recycled button ID. Hides the pin when that record is absent. | Provide a record key when the framework only renders a pool position. |

### Animation clocks

Load the development script before the project scripts. Rerun the loader
installer with the same options after updating. For a same-origin iframe
with a toolbar in its parent, use the observer alone in the child.

```html
<script src="http://127.0.0.1:55930/observe.js"></script>
```

With a global `gsap`, a comment holds the running tween or top-level timeline
that moves the target or an ancestor. Siblings on that timeline stay in sync.
Other timelines keep playing until you choose **Pause animations**. That
control stops the global timeline and an active Lenis instance. An ordinary
comment stops a Lenis glide in progress. Giving scrolling back can cancel the
old destination. A stopped or locked instance stays under project control.

If the libraries live inside a module, register the project's own instances
in development. Keep existing review hooks.

```js
window.__SHOW_AND_TELL__ ??= {}
Object.assign(window.__SHOW_AND_TELL__, { gsap, lenis })
```

The early observer recognizes a callback that schedules itself with
`requestAnimationFrame` and paints one canvas. It observes common Canvas 2D
operations, a WebGL colour clear, Three.js renders and WebGPU presentation
textures. On resume it discounts held time from the callback timestamp.
Timers, `performance.now()`, workers and other callbacks keep running. Loops
that draw multiple surfaces or schedule a new function each frame may keep
running. Use the explicit hook for a simulation with a separate clock.

```js
canvas.showAndTellPause = held => simulation.setReviewPaused(held)
```

Let that method handle both suspension and elapsed time on resume. An explicit
hook takes precedence over automatic frame holding. Non-canvas hosts can add
`data-review-motion` for inclusion in **Pause animations**. To keep the browser's
frame and drawing methods unchanged, set
`window.__SHOW_AND_TELL__ = { observeDrawing: false }` before the loader,
preserving any other settings. This disables automatic drawing observation.
Named parts and the separate Three.js renderer integration still work.

### Projected parts

A project can return a small list of targets in paint order, back to front.
Use unique string IDs that survive reordering and reloads. Use canvas backing
pixels on a canvas, CSS pixels relative to the host on another element.
The method is synchronous. Return current geometry and omit hidden parts.

```js
canvas.showAndTellTargets = () => [
  { id: 'panel', label: 'Panel', x: 20, y: 40, width: 460, height: 260 },
  { id: 'dial', label: 'Dial', x: 80, y: 90, width: 90, height: 90,
    ellipse: true, source: 'src/instruments.js:42' },
  { id: 'pointer', label: 'Pointer', points: [[120, 115], [180, 80], [130, 138]] }
]
```

Select a part to see its outline. A pin follows the same fraction of its
bounding box. Polygons with 3–128 vertices support irregular outlines. For
bone deformation or rotating surfaces use a Three.js picking scene. An ID
that disappears or becomes ambiguous hides its pin. The note stays in Inbox.
Comment and Talk retain a small `surface` record with the ID, label, local
coordinates and optional colour and source. The drawing observer stores no
image pixels, canvas text or scene graphs in the note.

For automatic 2D picking, later paint covers earlier paint. The observer
keeps at most 256 recent simple shapes between clears. A partial clear can
discard prior geometry. Transparent portions of an image, complex paths,
masks and shaders can make the visible boundary differ from a draw box.
When drawing identity is ambiguous, choose the canvas or draw a region.
Use explicit parts for durable object identity. A list can contain up to
2,048 parts. Restrict it to visible items for large scenes.

### Frames and closed components

A cross-origin or sandboxed iframe receives its own input in **Use the page**.
In **Comment**, select a location on its box. The note follows the frame
as it moves. Its internal scroll position and document are unavailable to
the parent. Add `data-review-interactive` to keep that iframe interactive
during a parent review. Run the toolbar with `--framed` in a preview you
control, or open its URL directly for internal DOM selection.

A closed custom element can expose `showAndTellTargets` on its public host
using the same format. Mark a plain host with `data-review-surface` for
location-based notes. Only expose names and bounds intended for review.

### Lists that reuse DOM nodes

Use a durable attribute on the row, such as `data-anchor="product-42"`,
`data-row-key`, `data-record-id`, `data-row-id` or `data-item-id`. The
record must keep its key when sorted, filtered or remounted. A React key
alone is invisible to the DOM. A pool index can mean another record after
scrolling. Keep child controls in a stable order within each row. For a deck
with multiple states at one URL, supply a [view hook](interactive-review.md).

## Try the sample

Run `node scripts/prototype.mjs` from this checkout. Open the address printed
by the server, then click the Show and tell mark. The sample uses a local
review store in `.prototype-data`. Use a separate store when trying real work.

1. Click the words inside a card. Begin typing, then use **Select parent**
   or **Option + ↑** to point at the whole card. **Option + ↓** goes back
   to the original element. The text stays in the editor. On other keyboards
   use Alt. Press Enter to add the note.
2. Select a phrase or drag a rectangle around several elements. Reopen the
   note by its numbered marker. Open Inbox to review the whole round.
3. In More, choose **Layout moves**. Move or resize a section, compare the
   proposal with its original position, and add a reason. Use the arrow keys
   for single pixels or hold Shift to move ten. Try a placeholder for an
   element that does not exist yet. The proposal leaves the page markup intact.
4. Use **Use the page** for links and interaction. The text editor, voice
   recorder and style tools can also take over the page from the picker.

## What is different

- The annotation UI ships as browser JavaScript. The build permits local
  modules from `toolbar/` and `server/` and checks the actual output against
  the source. React is optional for the framework integration.
- The server still understands the existing notes and reviewer identities.
  Unsent notes are kept in browser storage when available. A retry uses the
  same client ID. A rejected edit stays visible as an error.
- The connection indicator has its own click target. The toolbar can still
  be opened while the review server is down.
- **More → Layout moves → Blank canvas** lets you sketch a new page at
  desktop, tablet or phone width. Name it, add blocks and use Review to send
  the entire proposal as one note. The CLI calls out a separate page. Its
  JSON includes the blocks in CSS pixels from the top left of the canvas.
  Taking the note back restores the sketch for another pass.
- Drafts of sketches and moves stay in this browser for the project, page
  and reviewer. They need an explicit Add after a reload. If the page has
  changed, review the target before reusing the draft. When storage is
  unavailable the editor warns you that the draft will be lost on reload.
- **Settings** offers Concise, Standard and Developer Markdown. Start in
  Comment or Use the page. **Clear after copy or send** is off by default.
  When enabled, it hides your delivered markers on this browser. The inbox,
  server and other reviewers keep their notes. Restore markers in Settings.
  New edits and questions resurface. Partial acceptance only clears the
  notes that were accepted. Failed copies or sends leave markers in place.
- **MCP and webhooks** shows the local command and lets you use or disable
  an endpoint for this tab. Use an address you control. An active endpoint
  receives review data. **Send a test** uses sample data and reports the
  HTTP result. A CORS or connection failure means the browser could not
  confirm delivery. Reload restores the project configuration. An address
  typed here is held in memory, and the UI masks the active endpoint.
- Read [Upgrading](../README.md#upgrading) before replacing a running
  toolbar or changing your review store.

## What a point means

A comment should keep referring to what the reviewer meant even after they
finish speaking, scroll the page, or see a revision. Treat the press, the
reason for the change and the check after editing as separate events.

- At the press, capture the page and viewport, then the smallest meaningful
  element, selection or region. Keep the option to choose a containing element.
- On pictures, preserve the point or region in the picture's coordinates. On
  a film, carry the time of the press. For a game, retain the paused state and
  object information already available to the review tools.
- Let the reviewer move between commenting, talking, editing and tweaking
  without sending a click to two tools. A cancelled gesture leaves no note.
- Keep a note in the same review round through reloads, replies and resolution.
  Do not turn a failed save into apparent success.
- If two cards are indistinguishable after a reorder, keep the note and ask
  the reviewer to choose again. A guessed location must never authorize a
  source edit. Treat this as an acceptance test for each editing path.

## Integration boundaries

Keep the local review API, SQLite records, CLI, framework loaders and the
existing note format. The browser implementation belongs in `toolbar/native/`.
The entry point is `toolbar/entry.jsx`. Use `toolbar/selector.js` and
`server/target.js` for page targeting, `toolbar/box.js` and `toolbar/point.js`
for regions and media, and `toolbar/ui.js` for shared marker placement. Keep
reviewer ownership and delivery checks in the existing review and server code.


## How to check a release candidate

Start from a fresh worktree. Use the package manager version in CI.

```sh
pnpm install --frozen-lockfile
pnpm build
git diff --exit-code -- dist
pnpm test
SHOW_AND_TELL_BROWSER_TESTS=1 node --test --test-concurrency=1 'test/*browser.test.mjs'
```

The browser tests need Playwright and Chromium. If installed separately,
set `SHOW_AND_TELL_PLAYWRIGHT` to the Playwright module path. Run the
prototype with `pnpm prototype` to try the toolbar on the sample page.
Keep any migration rehearsal in a copy of the store, with the original closed.

### Acceptance checklist

The items below describe required evidence. They are not test results.

| Scenario | What to verify |
| --- | --- |
| Existing reviews | Open a copied store with old notes, identify the same reviewer, edit one, ask a question, resolve and reopen it. Confirm the other notes are unchanged. |
| Target identity | Use repeated buttons, nested text, an iframe, an open shadow root and a reordered list. Force ambiguous cases. Check the exact target the agent receives. |
| Real review | Point at a mascot, change a headline, switch a CSS colour token, send all three notes once, apply in a disposable project and check each change. |
| Navigation | Change a route while a note is saving. Return, reload, resize and rotate. A comment cannot land on the other route. |
| Input | Try touch, Tab, Enter, Escape, draft recovery, focus return, and a keyboard-heavy host. Typing in one tool cannot trigger another. |
| Layout | Move, resize and add a placeholder. Compare before and after, cancel, save, refresh and withdraw. Verify geometry, intent and review ownership. |
| Media | Pin a moving frame and a cropped image. Record a voice round, edit the transcript and verify each target. Pause, point at and resume a game. |
| Resilience | Delay or refuse a save. Disconnect during a reply. Check pending counts, reconnection, no duplicates, two reviewers, and references to a withdrawn annotation. |
| Delivery | Exercise clipboard output, configured webhook delivery against a local receiver, CLI and MCP, framework plugins, Check, replay and Studio. |

## Before public distribution

Verify the built script and the packed archive from a clean installation.
Inspect the build inputs, generated assets and any retained styles, icons,
tests and documentation for origin. Keep third-party notices with their
assets. Check the public export in isolation before approving a release.
