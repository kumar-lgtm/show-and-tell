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
