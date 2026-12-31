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
| Writing | Letters, arrow keys, Space and undo stay in the field. Enter finishes a note or line. Shift+Enter inserts a line break. |
| Inbox | With the inbox focused, Cmd/Ctrl+Enter sends the round when Send is available. Inside a reply it submits only that reply. |
| Player | Focus the player controls to play, step or mark a range. A slider keeps its own arrow keys. |
| Leaving Review | Esc closes one layer at a time. Reopen an ordinary comment with C or by selecting the same element. An unsaved comment stays in memory until the page reloads. |

Classic uses N for Comment, T for Edit text, D for Tweak, V for Talk, H for
markers, P for pause, L for layout and C for copy. Open **Edit text → All text**
for a full-page copy pass. Clear and Send have named controls.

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

## Reopening the right view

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
