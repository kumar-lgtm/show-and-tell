# Studio for visual revisions

Studio runs on your computer. Select a part of a page, try up to three
changes, compare the results and decide which Git checkpoint to keep.
You can do the whole round without a provider account.

## Start a round

Use a trusted, clean local Git project with at least one commit. Choose a
tracked HTML entry with its assets in the repository. Install Playwright
1.60 with Chromium separately and make it resolvable by Show and tell, or
set `SHOW_AND_TELL_PLAYWRIGHT` to its absolute module path. Start in the
Show and tell checkout with Node 22.13 or newer.

```sh
node bin/show-and-tell.mjs studio --src /path/to/site --name portfolio --entry index.html
```

Open the printed private URL. The key in the fragment grants control of this
session, including Git approval. Keep it private. Studio binds to 127.0.0.1
and checks the host, origin and key on requests. Stop it with Ctrl+C.
The interface fits a phone viewport. With an existing private device port
forward, use the same loopback host and port on both devices. There is no
public tunnel or LAN listener.

Use a distinct project name per project. Rules and experiments belong to
the Git repository. The usage ledger, profile and Inbox use the project name.
Inbox refreshes while visible. Open it to see pending questions, plans and
checks for that project. Evidence loads on request. Answer live questions
in the project toolbar. Other projects stay out of this server.

### A first revision

1. Click a headline. Choose **text** and type two or three options separated
   by `|`. Choose **Try another**. Each option gets a separate Git worktree
   in a sibling folder. For work that needs an agent, choose **Start a
   worktree** and add notes to the new copy.
2. Click a version's name to work on it. **Expand** switches between
   full-size captures. Choose **Phone** or **Tablet** for other widths.
   Select **Interact** and click an element, or use **Send key**. The
   same sequence replays from the beginning on each version. Your keyboard
   stays in Studio. Changing widths resets the sequence.
3. Select a point or sketch a box on an experiment. Write a note, then
   choose **Keep this** or **Change this**. Notes remember the point, screen,
   and steps. **Replay** returns to that sequence. Keep is a note. To
   enforce a requirement, save a creative constraint.
4. For another pass, edit the version you like. To mix changes, show both
   versions, focus the destination and use **Combine** to take selected
   edits from the other. This creates a third worktree. Refine and combine
   leave both starting versions intact.
5. Choose **Check for approval**. Inspect the captures and warnings. If
   satisfied, choose **Approve** and confirm the commit. Only this step
   advances the original, by Git fast-forward. Nothing is pushed.
   **Set aside** keeps the folder and history. To recover after a failed
   change, reload the original or choose an earlier version in **Versions**.

### Local edits and checks

- The direct editor accepts a UTF-8 HTML entry up to 1 MiB. It verifies the
  full parsed document before writing. Repeated text can be changed when
  exactly one source substitution produces the requested DOM. Encoded or
  dynamic targets can require a manual change.
- Select a plain text leaf, a CSS property, or a numeric timing attribute.
  Examples include `20px`, `#142849`, `center`, `0.4s` and `ease-out`.
  CSS changes append a narrow style rule before the closing head tag.
  Drag to move adds to a pixel translation. Drag to resize adjusts the
  CSS dimensions on the axes you drag. Use numeric edits on transformed elements.
  The box tool records a layout sketch with coordinates. It does not draw
  on the source. An overriding rule or dynamic script can prevent an edit
  taking effect.
- **slot** moves a whole section, article, list item or div to a one-based
  position among like siblings with unique IDs. It requires simple markup
  that round-trips exactly and refuses embedded scripts and private fields.
  CSS **order** changes visual order only.
- Under **Creative constraints**, lock a file, preserve exact wording or a
  timing literal, or save page, element or project guidance. See
  [persistent rules](revisions.md#keep-creative-direction-between-rounds).
  A **region** rule compares the chosen element's bounds and captured pixels
  to the original at approval. Use it for stable artwork or a settled
  frame. A moving region may fail even if unchanged. Region checks apply
  in Studio. CLI approval enforces file and literal rules only.
- Checks compare overflow, runtime errors, missing assets, clipping and
  solid-background text contrast counts. They verify the selected values
  and render both phone and desktop. At other widths they check the initial
  load to avoid hitting a different button. Warnings on the original can
  remain. Contrast is a heuristic for simple colors. Gradients, images,
  opacity, overlaps and moving backgrounds need visual judgment.
- A manual change to an experiment needs a new checkpoint. Use
  `show-and-tell revision brief <name> --src /path/to/site` or **Download
  agent brief** to pass just its direction to an agent. Briefs include the
  latest six notes, twelve latest target/property changes, omitted counts,
  and matching rules within 16 KiB. All protected regions on the current
  page are included. Inspect private notes before sharing.
  Run the agent only in the experiment's folder, then use
  [revision checkpoint and diff](revisions.md) to review it. Reload Studio
  to see the checkpoint. Manually edited versions require CLI approval
  after reviewing the source diff. A stale commit cannot reuse a prior
  Studio approval.

### Keep model usage small

Studio defaults to local edits only. For optional suggestions, start it
with **one** of the following flags.

| Flag | What runs |
| --- | --- |
| `--model /absolute/path/to/wrapper` | A trusted local executable, no arguments, in a temporary directory with PATH. Reads JSON containing prompt and schema on stdin and returns matching JSON on stdout in 30 seconds. |
| `--agent codex` | Your signed-in Codex CLI in read-only mode in an empty directory. |
| `--agent claude` | Your signed-in restricted Claude Code CLI without tools in an empty directory. |

Select an element, enter a short direction, choose one to three options,
then press **Suggest**. Review the proposals before trying them. A single
request carries selected text, size, styles, timing, applicable rules and
your brief. No screenshots, project tree or conversation are attached.
Only allowlisted literal changes on that element can be applied. A wrapper
is a local program you trust, with its own access to your computer.

The Studio session shares one budget across suggestions, capped at three
launches or your smaller configured limit. Per-Send token and USD limits
apply across that session. Daily limits are shared with live Send. Set
[usage limits](personal-direction.md#stop-between-launches) before starting.
Limits stop subsequent launches. One request can exceed a threshold.
Identical requests reuse a successful result in memory. A failed request
counts and needs a changed brief before another attempt. Pause interrupts
a running suggestion. There is no automatic fallback to a paid service.

### Motion, slides and games

- Use **Motion and replay** to seek a clip or a host timeline, including a
  HyperFrames player. For multiple videos select the clip first. Step at
  the source frame rate. Set up to four extra sample times to check during
  approval. The player must confirm arrival. Edit numeric `data-start`,
  `data-duration` and `data-volume` where present in the HTML. For rendered
  exports, use [exact frame comparisons and WebVTT](films-and-games.md).
- Start with `--game` to freeze the page after replay. Hold a key for up
  to a second, inspect a Three.js scene or select a visible mesh. Use
  **Scene and camera** to inspect with a cloned camera. Reset preview zoom
  for approval. No camera change is saved to the game. Composite passes
  and custom renderers can require the project's own camera controls.
- Studio serves tracked static web assets in isolated Chromium contexts.
  A replay that leaves the entry page stops before editing. To work on a
  linked page, open it with `--entry`.
  External scripts, live APIs, service workers, embeds and untracked assets
  are unavailable. Trusted web pages only. Previews are repeatable captures,
  not continuously synchronized streams. Randomness, asynchronous loading
  and game physics can lead to different outcomes. For a framework dev
  server, use a [revision worktree](revisions.md) with the existing live
  toolbar and the project's own build process.
