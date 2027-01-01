# Reviewing keyboard-driven and moving projects

## Who has the keyboard?

Toggle Review with the round button or the backquote key (`` ` ``). Cmd+Shift+F
or Ctrl+Shift+F also works if the browser delivers it. **More → Keyboard**
lets you change the toggle key, disable quick shortcuts or select **Classic**.
Turning off the single-key launcher also disables quick shortcuts. Turn off
the modifier shortcut too for a click-only launcher.
These preferences stay in this browser for this project.

| Where you are | What the keys do |
| --- | --- |
| Closed or using the page | C starts Comment and E starts Edit text. In Classic use N and T. Games keep their tool keys. Backquote and letters stay text in an editor. |
| Review | C comments, E edits text, T tweaks styles, V opens Talk, I opens the Inbox and ? shows the keys. |
| Pointing | Pause over a target. Tab or Shift+Tab cycles through overlapping layers. Alt+wheel also works. Click to select the outlined layer. |
| Moving around | While commenting, editing or tweaking, hold Space to use the page. Release to resume the same tool. Games, open composers and focused controls keep their own keys. |
| Writing | Letters, arrow keys, Space and undo stay in the field. Enter finishes a note or line. Shift+Enter inserts a line break. |
| Inbox | With the inbox focused, Cmd/Ctrl+Enter sends the round when Send is available. Inside a reply it submits only that reply. |
| Player | Focus the player controls to play, step or mark a range. A slider keeps its own arrow keys. |
| Leaving Review | Esc closes one layer at a time. Reopen an ordinary comment with C or by selecting the same element. Cancel discards the draft. |

Classic uses N for Comment, T for Edit text, D for Tweak, V for Talk, H for
markers, P for pause, L for layout and C for copy. Open **Edit text → All text**
for a full-page copy pass. Clear and Send have named controls.

While you type a local comment, Show and tell keeps a draft in this tab's
session storage if available. After a reload, select the same target in the
same view to recover it. Closing the tab can discard unfinished work.

Hover labels describe the selection. **Canvas · Point only** means the project
has no identifiable object there. Drag to mark an area or use the layer list
in the comment to select a different target.

### Integrating a deck or tool

With `setup`, you can focus a slide inside a same-origin frame and start
reviewing it directly. Click the text in Edit text mode, type your change,
then press Enter to finish the line. Press backquote to return to the deck.
Clicking the slide background during an edit keeps the current slide in place.
For a project that already uses the tool keys, set
`window.__SHOW_AND_TELL__ = { keys: { quick: false } }` before the toolbar loads.

Load the review script before application scripts. A toolbar loaded late
cannot take back a key an earlier listener already received. The Keyboard
panel warns when that may happen. If your page installs its listeners early,
consult the owner in the handler before changing a slide or playing a clip.

```js
window.addEventListener('keydown', event => {
  if (window.__SHOW_AND_TELL__?.keys?.owns?.(event)) return;
  if (event.key === 'ArrowRight') deck.next();
}, true);
```

For an app with a keyboard manager or held movement keys, provide
`window.__SHOW_AND_TELL__.keyboard.pause()` and `.resume()`. Release movement
state in the pause callback. The document also emits `show-and-tell:keys`
with `detail.owner` set to `review` or `project`. For a focused player control,
`data-show-and-tell-keys="Space,ArrowLeft,ArrowRight"` leaves those keys with
that control. Use an empty attribute only if the entire control needs its keys.
A host can set `keys: { launcher: false, alias: false }` before the toolbar loads.
A saved reviewer preference takes precedence.

### Leave one comment

With Review closed and quick keys enabled, hold **C** for a third of a second.
Click a target, release C, write the comment and press Enter. Review closes
when the note closes. Let go before clicking to cancel. Tap C to leave
Review open. These keys stay with editors, text fields and games.

When **Undo** appears, use it within 12 seconds to recover a canceled draft
or reverse a single edit, move or deletion of a pending local comment.
A later update prevents the older action from overwriting it. Bulk clears,
shared reviews and already handled notes have no recovery guarantee.

## Choose a layer

Tap to comment or hold for about half a second and release to compare layers.
The selected row and its outline preview what the note will follow. In a 3D
note, **Move view** lets the page handle the pointer while you look around.
**Return to note** keeps the original object and the draft. **Freeze motion**
holds supported animations and canvases separately. Resume motion to inspect
a moving scene. On presentations and timelines, **More** also has Talk and
Tweak. The compact toolbar keeps these modes in its mode picker.

Hold a picture on a touchscreen to magnify the detail under your finger.
For a supported Three.js object, the inset shows the projected outline and
the point you pressed. Release to choose the layer. Rotate the device while
typing to make room for the draft. When several layers overlap you can also
choose a parent or child with Alt and the up or down arrow.

Choose **Material** or **Texture** when the selected object exposes one.
These labels travel with the comment. Jump can measure changes in projected
width, height and position when the camera and canvas size still match.
It measures the outline in the frame. Perspective, depth, lighting and
whether the result looks right still need your judgment. Missing or
duplicated object identities can require a new selection.

On a seekable timeline, use **Previous frame** or **Next frame** to adjust
the moment before saving. When there is no usable frame rate, the controls
move by a tenth of a second. If the target leaves the scene, step back to a
visible frame or select a different layer.

## Record an interaction

In a local session choose **Record** (on a phone or plain page use **More → Record interaction**).
Choose **Start preview** for a layout diagram and pointer movement. It leaves
out text and images. **Record canvas** includes canvas pixels, which may
contain content behind overlays. **Capture tab**, where offered, opens the
browser picker. Select only the tab being reviewed. Treat all tab pixels as
sensitive, including anything visible while typing. Avoid recording private
material. These options do not request a microphone or save typed keys.

Use the project, press **Stop** or wait ten seconds. Scrub, use **Set start**
and **Set end**, then **Attach to note** and select the target. Discard
unwanted frames before adding the note. The Inbox shows the selected interval
and a scrubber. Up to 12 sampled frames are saved as one JPEG sheet. This
is an illustration of the interaction. Jump never plays the actions back.

For a moment you cannot predict, choose **Keep last 5 seconds** (or **of canvas**).
While active, only the last five seconds stay in memory. Use **Keep last 5 s**
and trim as usual. Rolling stops after one minute or when you leave the page.
Once you choose **Attach to note**, a reload on the same origin, project,
page and tab can recover the selected frames for up to 15 minutes. Reopen
Record and choose **Review saved frames** to check and attach them again.

The tab can temporarily hold the sheet while the comment saves. Stay on the
same preview until saving finishes. The local feedback command prints the
interval and file path. Sending to an agent includes the sheet. Shared
review links and configured webhooks omit this recording. A reload before
the comment is saved, a new port, restricted storage or closing the tab can
lose a pending attachment. Check the saved frames in the Inbox.

## Reopening the right view

In the local Inbox, choose **Jump to location** beside a note. If a local
static HTML preview restarts on a new port, open the same project and
jump from any page. Show and tell checks the file in the running preview
and reopens it with the query and fragment saved for that page. If the file is missing,
the Inbox stays open. You can restore the file and try again.

Show and tell checks
the saved scroll position, target and any recorded time. It can reopen
a matching tab panel or disclosure, and use Reveal or a single non-looping
Swiper to return to a slide. A CSS animation can be held briefly. It can
also recognize indexed camera decks with a compatible look controller,
numbered two-page spreads with a flip control, and presentations that
expose a stop number and previous/next buttons. Same-origin embeds can
offer their own controls. The toolbar checks the resulting view before
highlighting the target. The small Inbox diagram marks its original place
without keeping a screenshot. An ambiguous repeated control needs confirmation.

For other decks, try [linking a controller](agent-setup.md#4-put-the-toolbar-on-the-project).
The explicit view hook below takes precedence. Pass a trusted local script
with `setup --view ./review-view.js` for one preview.
Three.js object picking works independently of this hook.

If Show and tell cannot confirm a frame or find the object, the note stays
in the Inbox. A game with no restore hook can show a saved reference frame
when available. For your own unsent local comment, choose **Reattach** and
click a replacement or draw a region. The comment keeps its ID and discussion.
A region with no matching element is shown at the saved page coordinates.
Check the layout after a resize.

Use `--route-hash` with `start`, `serve` or `share` for hash-routed apps.
For a dev plugin set `routeHash: true`. Combine it with `--route-key id`
to keep a Storybook story and its slide separate. Ordinary anchor links
share a session by default. For a deck that reuses a single URL, expose
its slide and build as small, stable, non-sensitive identifiers.

```js
window.__SHOW_AND_TELL__ = {
  ...window.__SHOW_AND_TELL__,
  view: {
    state: () => ({ slide: deck.index, build: deck.build }),
    restore: ({ slide, build }) => deck.goTo(slide, build)
  }
};
```

Return up to eight fields with short IDs, booleans or small whole numbers.
Restore may return a promise. Keep it local, deterministic and free of writes.
The verifier opens a clean browser without the reviewer's login and checks
the resulting state. Local handoffs can include recent steps even without a
live agent. Inspect or remove them in the Inbox. Sharing an existing project
leaves local replay and view details out of the shared response.

- Give repeated cards unique `data-anchor` values that stay with the record
  when the list is sorted. To recover an unplaced draft, select **Choose text**
  in the Inbox and click its intended line. Delete it if it no longer applies.
- Open shadow roots and accessible frames can identify a component by its
  host path. Use `--framed` to run a full toolbar in a preview document.
  Embedded frames are masked in automatic proof. Check inaccessible frames
  and closed components manually.
- On ordinary pages a comment can hold the selected media or its running CSS
  and Web Animations. Check compares the saved animation times and identities.
  See [motion controls and named parts](annotation-engine.md#moving-and-embedded-projects)
  for draw loops, GSAP and Lenis. Custom clocks need a [timeline or game
  integration](films-and-games.md) for deterministic playback.
- The note keeps the media clock and, when provided by the browser, the
  displayed video frame timestamp. Captures report the requested and landed
  times separately. A different clip, a seek across a cut, an unavailable
  frame or an ambiguous view needs a person to check it.

## Checking a change locally

Run `pnpm build` and `pnpm test`. Run `pnpm run test:browser` with Chromium,
ffmpeg and Playwright installed. Set `SHOW_AND_TELL_PLAYWRIGHT` to the
Playwright package directory if it lives outside the repo. The browser
command discovers all `test/*browser.test.mjs` files and limits concurrency
to three files at a time.
