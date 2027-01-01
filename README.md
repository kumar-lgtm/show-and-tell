# Show and tell

**[Get the latest release](https://github.com/kumar-lgtm/show-and-tell/releases/latest)** · [Installation](#install-show-and-tell) · [Annotation engine](docs/annotation-engine.md)

Review rounds on your local dev server, with your coding agent. A reviewer points
at the page and says, types or edits what should change. The agent gets notes
with source pointers, fixes the code and closes each note, and the reviewer
watches it happen, checks each fix and reopens what isn't right.

**See a review in 30 seconds.** Move a note from the pencil to Bub,
rewrite the headline and change the button colour. Send all three requests
together, then check each one on the page.

https://github.com/user-attachments/assets/0d701b98-2316-4212-ab39-d03d41027506

[Watch on the web](https://www.braveenkumar.com/?project=show-and-tell#sandbox) · The demo uses the CLI and a local script to apply the changes between shots.

**New in 0.8.3** · **Update from any earlier version.** A web page you visited
could crash the review server, and someone with your share link could make text
in your agent's list look like it came from you. Both are fixed. Notes now work
inside pop-up dialogs and on sites that change page without reloading, an agent
can't close a note whose new wording it hasn't seen, and a mistyped command
option is refused instead of ignored. [Upgrading](#upgrading)

**Quick comments and 3D** · Hold **C** from the closed toolbar and click to leave one
comment. Release C and finish the note to give the project its controls back.
A tap on C keeps Comment open. On touchscreens, hold a target to inspect
its layers. The comment box makes room for the selected point and follows
the available space as the keyboard opens.

Use [Move view](docs/interactive-review.md#choose-a-layer) to look around
a 3D object mid-comment. On supported camera decks, return to the original
angle and compare the object's projected size after an edit. On a timeline,
step through frames. For hard-to-catch interactions, [keep the last five
seconds](docs/interactive-review.md#record-an-interaction) and trim the result.

[Jump to location](docs/interactive-review.md#reopening-the-right-view) can
restore supported slide, camera and page controls automatically. It still
works when a static preview restarts on a new port.

**Review controls** · [Start a review](docs/agent-setup.md#4-put-the-toolbar-on-the-project)
and keep separate copies of the same project in their own inboxes.
Press **C** to comment or **E** to edit. Hold **Space** to use the page,
then release to keep reviewing. Hover and press **Tab** to change targets.
[Jump back to a note](docs/interactive-review.md) to check the saved view,
object or moment. If the target has changed, you can move your unsent comment.

Point, talk, type or edit text in place. Voice is local and free: speak a
review while you click or box parts of the page, then edit a transcript whose
passages keep their targets ([VOICE.md](VOICE.md)).

```bash
# From a terminal with Node 22.13 or later
git clone https://github.com/kumar-lgtm/show-and-tell.git
cd show-and-tell
node scripts/prototype.mjs   # a sample page: open http://127.0.0.1:8877

# Then on your own project
node bin/show-and-tell.mjs setup /path/to/project   # a static site or a Vite app: starts a preview
node bin/show-and-tell.mjs start /path/to/project   # anything with its own dev server running
```

**Try the native controls.** Open More → Layout moves → Blank canvas. Name
a page, arrange blocks and reload before adding it. Reopen the canvas to
resume. Settings also lets you choose how much detail to copy, clear
delivered markers locally, start in Use the page and test a webhook.

## Install Show and tell

Download the [latest release](https://github.com/kumar-lgtm/show-and-tell/releases/latest)
and extract the package or source ZIP. Use Node 22.13 or newer. The local demo includes
the built toolbar. Run the CLI directly from this directory or point your
project at this extracted source. Voice needs macOS or Linux.

```bash
node bin/show-and-tell.mjs setup /path/to/project
```

Open the printed URL. For a static site or a trusted Vite project with
dependencies installed, this starts a local preview and adds the toolbar
in memory. Stop it with Ctrl+C. Use `--check` to see the plan without
loading project code. For a site with several exports, pass
`--entry dist/example.html`. For a built Storybook, use `--story button--primary`.
If you already run your own dev server, pass
`--origin http://localhost:5173` to use the temporary loader flow.

Three.js scenes are detected at runtime. You can pick individual parts
of [supported merged meshes](docs/annotation-engine.md#automatic-picking-inside-merged-meshes)
without editing the renderer.

```bash
node bin/show-and-tell.mjs --help
# From the project where you want to use the framework plugins
pnpm add -D /path/to/show-and-tell
```

The toolbar ships prebuilt in `dist/`. The package has no required runtime
dependencies or install scripts. Every release is checked against its
source. The [engine and source notes](docs/engine-origin.md)
explain what ships and how to verify a local build.

<details>
<summary>Verify a signed GitHub release</summary>

For a package downloaded from [GitHub Releases](https://github.com/kumar-lgtm/show-and-tell/releases),
run the following command from a directory containing just that release’s
tarball. It checks the build provenance. A local build has no GitHub
attestation. Check the version before installing.

```bash
gh attestation verify kumar-lgtm-show-and-tell-*.tgz -R kumar-lgtm/show-and-tell
```

</details>

**Setting it up with an agent?** Paste this into your coding agent from inside
your project:

> Set up Show and tell for this project. Clone
> https://github.com/kumar-lgtm/show-and-tell.git next to this project (not
> inside it), then follow `docs/agent-setup.md` in that repo from the top. Tell
> me the URL to open when the toolbar is live.

[`docs/agent-setup.md`](docs/agent-setup.md) takes any agent (Claude Code,
Codex, Cursor, anything with a shell) from a fresh clone to a live toolbar and
a first round, and back out again.

Show and tell uses the [Show and tell annotation engine](docs/annotation-engine.md).
If you have unsent comments from an earlier version, revisit those pages in
the same browser and project to recover them. See [Upgrading](#upgrading) for the migration steps.

**It leaves nothing behind in what you ship.** The one line `install` adds runs
only on `localhost`, a local git filter keeps it out of every commit, and
`install --remove` restores the file byte for byte. (`git status` lists that
file as changed while the line is in; `git diff` shows nothing.) A framework
plugin adds nothing to your pages' source, and builds are untouched.

## Compare visual revisions before approving

For a clean Git project with a static HTML entry, start [Studio](docs/studio.md).
It uses local Chromium and Git. Select an element and enter up to three
alternatives separated by `|`. Compare, annotate, combine and approve the
reviewed checkpoint. The original stays unchanged until approval.

```sh
node bin/show-and-tell.mjs studio --src /path/to/site --name portfolio
```

A provider is optional. Save repeatable creative constraints, replay
interactions, check motion samples and inspect usage in the same workspace.
See the [real-project benchmark](docs/personal-direction.md#measure-a-real-project-locally)
for local measurements.

## Send directly to Claude Code or Codex

**To try an edit without a model**, run `node bin/show-and-tell.mjs demo --agent local`.
In **Edit text**, change the paragraph directly below the pricing headline.
Open **Inbox**, send the change and review it in **Check**. You need ripgrep
for source matching and Playwright with Chromium for browser checks.

Use this checkout with a trusted local dev server and a signed-in Claude Code or
Codex CLI. `--agent claude` and `--agent codex` work the same way on the page.
Start one review server for the project. Choose the command that fits your setup.

```bash
node bin/show-and-tell.mjs demo --agent claude      # or --agent codex
node bin/show-and-tell.mjs start /path/to/app --origin http://localhost:5173 --agent claude
# If the toolbar loader is already installed, match its name and port
node bin/show-and-tell.mjs serve --name my-app --port 55930 --origin http://localhost:5173 --src /path/to/app --agent claude
```

The demo edits a separate sample under the notes store. In your app, check the
folder printed at startup. **By default, Send allows edits in that folder.**
In **Inbox → Activity**, choose **Propose** to approve a plan first, or
**Revise** to check every result yourself. The default Balanced budget allows
eight launches per Send. It handles eligible text and style edits locally and
can group related measurements into a single editing session. See
[personal review controls](docs/personal-direction.md) for budgets, recorded
usage, A/B previews and private history. Use `show-and-tell compare > compare.html`
to compare two videos or images offline and download a reviewed Markdown brief.
Use `show-and-tell direction inbox --html > ~/review-inbox.html` for a private
snapshot of decisions across projects. Use [Git revisions](docs/revisions.md)
to try changes in a separate checkout before accepting them into the original.

| | Claude Code | Codex |
|---|---|---|
| Boundary | `claude -p --restricted`: file tools inside the folder, no shell, no web, no `.env` or key files, no settings or git files | `codex exec` in the workspace-write sandbox |
| Checks its own work by | reading the source back; the browser check is Show and Tell's | running what it needs, a browser included |
| Reads | `CLAUDE.md` or `AGENTS.md` at the top of the folder. Your personal settings, hooks, skills and MCP servers are not loaded | its usual project instructions |
| Needs | Claude Code 2.1.248 or later | a current Codex CLI |

For free-form feedback that needs interpretation, an optional planning session
translates the request into checks before editing. Your account
processes the feedback and relevant project context, and normal usage limits
apply. For Claude the terminal says at startup whether that is your plan or an API key: an
`ANTHROPIC_API_KEY` in the environment is used ahead of your plan. Use a dedicated worktree for isolation. Only
enable this for a page and scripts you trust, with a project name reserved for
this checkout. Keep the manual workflow for shared reviews and framework plugins.

1. Add a note and open **Inbox** with the stacked notes icon. Check the agent
   and project in the footer, then press **Send N** or ⌘/Ctrl+Enter. The inbox
   closes so you can keep reviewing.
   If the note includes steps, Inbox shows the path before you send it.
   Choose **Remove steps** to leave out that path. Send more notes while the agent works.
2. Open **Inbox → Activity** on desktop or phone. Bub and the status beside
   the inbox title summarize progress. Activity shows each note separately.
   **Pause queue** holds the next job while the current one finishes. Additional
   Sends queue new work. Only one edit runs at a time. Use **Change direction**
   during a single agent request to stop it and supply a correction. Inspect
   partial edits before pressing **Resume**.
3. Use **Answer in inbox** to jump to a question or plan under **Needs you**.
   Your answer returns that note to the queue automatically. A blocked note
   stays open for **Retry this note**.
4. Choose **Check** or **Activity → Review result**. Switch between **Before**
   and **After** or open either capture full size. The browser report and the
   agent’s own verification are separate. Choose **Looks right** to accept,
   **Retry** to immediately send only this note again, or **Add detail** to
   include a correction. A retry takes a fresh pair of images and keeps the
   original visibility, overflow and error limits. By default the latest
   pair replaces the previous pair when the new result is saved.
5. Ctrl+C stops the worker and drops its queue. Notes, replies and resolutions
   persist. Check for partial edits after interruption, withdrawal or timeout
   (15 minutes per attempt). Reload the connected page and explicitly send
   outstanding work again after restarting.

### Checking the requested change

Try opening a tab or expanding a menu, pointing at the navigation and writing
“Make the navigation more compact on mobile”. **Check** shows the measured
height before and after, whether the same controls remain, their usable touch
size and whether the selected desktop layout stayed the same. A color change
alone won't satisfy the request. Expand the replay row to inspect each
interaction before and after the edit.

The verifier fixes the criteria before the edit. Exact text, style tweaks and
simple dimensions use local rules. More complex feedback may use the read-only
planning pass. It receives the request and replies, and can only propose a
limited set of measurements. Chromium evaluates them independently. Subjective
requests, missing targets and unsupported checks remain open for you to judge.

It can tell that something was removed or hidden (on one screen size or both),
that the wording is exactly what you asked for, that a colour belongs to the
family you named, and that a shadow, border, wrap or column count changed as
asked. "More contrast" has to reach a readable ratio and "too small to tap" has
to reach 44 px on a phone. If anything outside your target was restyled, reworded
alongside it or went missing, Check says so and leaves the note open.

The live toolbar keeps up to six recent same-page UI transitions in tab memory
for up to two minutes of inactivity. It recognizes tabs, options, disclosures,
overlays and stateful buttons. A note saves the path with opaque control keys
and expected states. Replay excludes typed input, forms, links, private regions
and recognized destructive actions. It runs in isolated browser profiles,
never in your reviewing tab. Use trusted local apps only. Custom controls with
side effects or data fetched after a click may be unsuitable for replay.

See [the verification and replay guide](docs/verified-review.md) for scope,
implementation details, test commands and limitations.

### What the browser checks

For automatic comparisons install Playwright and Chromium in the project or
Show and Tell checkout (`pnpm add -D playwright`, then `pnpm exec playwright install chromium`).
The reviewer can keep working during capture. For a click note, the toolbar
records the target's bounds, layout, display preferences and interaction state.
The agent receives that context and the clean browser's baseline measurements.

Each live attempt loads the local preview before editing and again when the agent
reports a verified fix. When you specify a different screen size, the images
show the requested phone or desktop layout. Chromium checks the recorded viewport plus a 390 px
phone or 1280 px desktop. A timed film uses its own stage when available.
Checks cover target visibility, exact text edits, new horizontal page overflow
and new console or runtime errors. An unchanged target, an unreproduced state
or missing Chromium leaves the note open for review. Passing these checks
doesn't decide whether the design or interaction feels right.

The browser uses a fresh profile without your signed-in session, blocks writes
and off-origin requests, and masks form controls, frames and elements marked
`data-private` or `data-show-and-tell-private`. Other visible content near
the target can appear in the images. The latest pair lives in the local
notes store. For a web page the verifier sends no images or raw browser logs to
the agent. A note on a film or a game is different: the agent is given that
note's own pictures, because "this drags" can't be understood without them.
For authenticated screens and interactions that need setup, check the live
page yourself before accepting.

The live connection is opt-in. Without `--agent`, use the manual pickup
flow below. Avoid running another agent on the same queue.

## Use it with your coding agent

The repo ships an agent skill, [`skill/show-and-tell/SKILL.md`](skill/show-and-tell/SKILL.md).
It walks an agent through a whole round: start the review server, load the
toolbar, wait for the round, read the notes properly, ask questions in the page,
fix, verify, resolve and clean up. Install it once per machine.

- **Claude Code:** link the skill into your skills folder:
  ```bash
  mkdir -p ~/.claude/skills && ln -s "$PWD/skill/show-and-tell" ~/.claude/skills/show-and-tell   # run from the repo root
  ```
  For one project only, link it into that project's `.claude/skills/` instead.
- **Codex, Cursor and other agents:** point the agent at `skill/show-and-tell/SKILL.md`, or copy the folder to wherever your tool reads skills.

An agent starting from nothing should read [`docs/agent-setup.md`](docs/agent-setup.md) first.

Then ask your agent for "a show and tell round on this app". The skill finds
the kit from its own location, so keep it inside the repo, or link to it.

A review toolbar for your local dev server. A reviewer opens the app, clicks
anything to leave a note, edits copy in place and presses **Inbox → Send**. A
coding agent (Claude Code, Codex, anything with a shell) reads those notes from
the terminal with source pointers, asks questions back and resolves them. Every
answer and resolution shows up live in the reviewer's toolbar.

The review workflow includes the following tools.

- **One bar, four modes:** Comment (C, click anything), Talk (V, speak while
  you point), Edit text (E) and Tweak (T, when loaded). Hover or focus an
  icon for its name and shortcut. The active mode has a tomato outline.
  Press backquote (`` ` ``) to toggle the toolbar. **C** and **E** also start
  their tools directly from the closed bar or **Use the page**. I opens the
  Inbox and ? shows the keys. If your project uses these letters, turn off
  quick shortcuts under **More → Keyboard**. Games keep their controls.
  [Interactive pages and playback](docs/interactive-review.md) covers earlier
  page listeners, frames and slide restoration. On phones the mode button opens
  a short sheet. Viewport, layout moves, pause, markers, notes as
  Markdown, clear and settings are under **More (…)**.
- **Edit text (E):** click any text on the page and rewrite it. Each change is a
  draft you commit, revise or reject, and it reaches the agent as a FROM → TO
  edit. Enter finishes the line (Shift+Enter breaks it). **All text** opens every
  string on the page. If a draft loses its target, use **Choose text** in
  the Inbox to place it before sending.
- **Inbox:** grouped by where each note stands: **Needs you** (the agent asked),
  **Not sent yet**, **Sent** and **Done**, with a jump-to-location
  link and the page for notes left elsewhere.
- **Inbox → Send N** submits the round. The badge counts unsent notes, text
  edits and tweaks across the project. With none pending, Inbox can show requests
  for your attention. Check the footer for other open notes and outstanding
  drafts. If **Mine** hides work in the round, choose **Review all** first.
  With focus in the open inbox, ⌘/Ctrl+Enter sends new work. In a reply field
  it submits just the answer. If delivery fails, retry in the inbox.
- **Send & copy** also copies a short pickup prompt for a local coding agent.
  It includes the project name and pickup commands. Notes, page URLs and file
  paths stay off the clipboard. Reopen **Inbox** to copy it again.
- **Awaiting pickup** confirms the server saved the manual round. **Read by
  agent** means the local CLI, MCP server or listener retrieved it.
  Use the inbox and **Check** to follow up on the fixes. The optional listener's
  progress appears under **Inbox → Activity** on every screen size.
- **Agent replies:** the agent can ask a clarifying question on a note, and you
  answer it in the page.
- **Viewport monitor:** review at mobile 390, tablet 820 or desktop 1440 in a
  real-size frame. The viewport is recorded with every note.
- **Single-page apps:** notes follow client-side routes, so a note left on
  `/pricing` is filed under `/pricing`.

Nothing leaves your machine (unless you run `share`). Notes and toolbar state
live in SQLite under `~/.show-and-tell/`.

## Requirements

- Node **22.13 or newer** (it uses the built-in `node:sqlite`)
- [ripgrep](https://github.com/BurntSushi/ripgrep) (`rg`) on your PATH for
  source pointers. Optional: without it, notes still list, just without
  `find: file:line`.

The toolbar bundle ships prebuilt in `dist/`, so there is nothing to install to
use it.

## Quick start

```bash
git clone https://github.com/kumar-lgtm/show-and-tell.git
KIT="$PWD/show-and-tell"; show-and-tell() { node "$KIT/bin/show-and-tell.mjs" "$@"; }   # works with spaces in the path

show-and-tell demo            # a sample page with the toolbar on it, to try a round first

# On your own app: start its dev server as usual, then, in the project folder
show-and-tell start           # finds the dev server, adds the loader line, runs the review server
                              # (add --game for a game: opening the toolbar stops it, closing it plays on)

# Something already finished: a film, a sound, a picture, or a game exported to one .html
show-and-tell open out/film.mp4
```

[Films, sounds, pictures and games](docs/films-and-games.md) covers those.

`start` prints the page to open and the command that reads the notes. The
toolbar is in the bottom-right corner. Ctrl+C stops the review server and takes
the loader line out again (`--keep` leaves it).

It works out three things you can also pass yourself:

- **The dev server**: whichever answers on a usual port (5173, 3000, 4321, 8080,
  6006 and so on). When several do, or yours is elsewhere, say which:
  `--origin http://localhost:5180`.
- **The project name** starts with the package or folder name. Separate copies
  can get a suffix. Linked Git worktrees share one inbox. Use `--name my-app`
  to reopen a specific inbox, including notes from an earlier version.
- **The review port**: 55930, or the next free one when another project's review
  server has it. `--port 55940`.

`start` is `install` and `serve` in one step. Run them yourself when you want
the two apart (a review server that outlives the terminal, an entry file
`install` can't guess):

```bash
show-and-tell serve --origin http://localhost:5173 --name my-app   # the review server
show-and-tell install path/to/my-app --name my-app                 # the one dev-only line
```

`install` finds your entry file: `app/layout.*` or `pages/_document.*` (Next.js),
`index.html` / `public/index.html` (Vite, CRA, plain HTML), `src/app.html`
(SvelteKit), `src/layouts/*.astro` (Astro) or `default.hbs` (Ghost). A project
that also has Storybook still gets the app entry; pass `--storybook` to install
into `.storybook/preview-head.html` instead (that is also the fallback when there
is no app entry). The output says which file it used and why. For anything
else, pass the file that renders `<head>`.

The installed line loads `/loader.js?name=<project>`, where the name is `--name`
or the name assigned to this checkout. Pass the same name to `serve --name`.
The review server refuses a page that names a different project, so one
project's page can't file notes under another's when they share a port.
Use `--port` on both if you don't use the default.

The line is gated twice: HTML versions only run on `localhost` / `127.0.0.1`, and
JSX versions only when `NODE_ENV=development`. It is still scaffolding, so take
it out before you commit:

```bash
show-and-tell install path/to/my-app --remove   # byte-identical restore
show-and-tell install path/to/my-app --check    # exits 1 while it's still there
```

`--remove` deletes a file only if `install` created it (a new
`.storybook/preview-head.html`); a file that existed before, even empty, is left
as it was. The block is written with the file's own line endings, so a CRLF
file stays CRLF.

### Try it

```bash
show-and-tell demo
```

It serves the sample page in `example/` with the toolbar on it and prints where
to open it. Leave a note, choose Inbox → Send, then `show-and-tell feedback demo list`
in another terminal. Nothing is written to any project: the loader line is
added as the page is served.

## Framework plugins

On Vite, Astro or Next.js, a plugin replaces both `serve` and `install`. The
review server starts inside your dev server and stops with it, and the loader is
added at serve time, so there's no second terminal and nothing to remove before
committing. Builds are untouched.

```bash
pnpm add -D /path/to/show-and-tell   # the extracted package
# Next.js: the release file itself. Turbopack doesn't follow a folder outside the project.
pnpm add -D /path/to/kumar-lgtm-show-and-tell-<version>.tgz
```

**Vite** (`vite.config.js`):

```js
import showAndTell from '@kumar-lgtm/show-and-tell/vite';

export default { plugins: [showAndTell()] };
```

**Astro** (`astro.config.mjs`):

```js
import { defineConfig } from 'astro/config';
import showAndTell from '@kumar-lgtm/show-and-tell/astro';

export default defineConfig({ integrations: [showAndTell()] });
```

**Next.js** needs two pieces because its config can't add HTML. Wrap the config
to start the review server with `next dev`, then render the loader in the root
layout. `<ShowAndTell />` renders nothing unless `NODE_ENV` is `development`,
so it can stay committed.

```js
// next.config.mjs (next.config.ts works too)
import { withShowAndTell } from '@kumar-lgtm/show-and-tell/next';

export default withShowAndTell({ /* your config */ });
```

```jsx
// app/layout.jsx (or pages/_document.jsx, inside <body>)
import { ShowAndTell } from '@kumar-lgtm/show-and-tell/react';

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body>
        {children}
        <ShowAndTell />
      </body>
    </html>
  );
}
```

Options, all optional, the same for every plugin:

| Option | Default | Meaning |
| --- | --- | --- |
| `name` | assigned to this checkout | Project name for the store and `feedback`, sanitised to `[a-z0-9-]` (`@acme/web` → `acme-web`, `My App` → `my-app`). The loader sends it as `?name=`. On Next.js, pass the same `name` to `<ShowAndTell />`. |
| `port` | `55930` | Review server port. On Next.js, pass the same `port` to `<ShowAndTell />`. |
| `start` | `true` | `false` adds the loader only, for when you run `show-and-tell serve` yourself. |
| `framed`, `routeKey`, `routeHash`, `critique`, `layoutIntent` | off | As `serve --framed`, `--route-key`, `--route-hash`, `--critique`, `--layout-intent`. |
| `game` | off | As `--game`: opening the toolbar stops the game, closing it plays on. On Next.js, pass `game` to `<ShowAndTell />` too. |
| `storybook` (Vite only) | detected | Storybook's Vite builder: the loader skips Playwright story tests (`navigator.webdriver`) unless `?show-and-tell=1`, and `framed` / `routeKey: 'id'` default on. Detected from Storybook's own Vite plugins or a root under `.storybook/`; `true` / `false` overrides. |
| `origin` (Next.js only) | | Your dev server's origin, if it isn't on `localhost` / `127.0.0.1`. Any local port is accepted already. |

The agent's side is unchanged: `pnpm exec show-and-tell feedback <name> wait`.

**Two dev servers for one project** (say `vite` and `vite --port 5180`) share
one review server. The second finds the port taken by a review server with the
same `name` and attaches to it: it registers its page origin with the first
(over a loopback-only `POST /__origins`, which browsers can't call), so its
pages work too. It checks every few seconds that the first is still there; when
the first dev server stops, the second takes the port over and the toolbar
keeps working after a reload.

If the port has a `serve` you started yourself for the same `name`, the plugin
reuses it but can't add origins to it: a page on an origin `serve` wasn't given
gets 403s, and the dev server's log says to restart `serve` with that
`--origin`. When that `serve` stops, nothing takes over. A server for a
different name stops the dev server with an error naming both projects: give
one of them its own `port`.

The in-process server loads Node's built-in SQLite without printing its
"experimental feature" warning in your dev server's terminal. Only that one
warning is dropped; others still show.

## The agent's side

```bash
show-and-tell feedback my-app list --sent --src path/to/my-app  # latest submitted round
show-and-tell feedback my-app list --src path/to/my-app         # all open notes, including work in progress
show-and-tell feedback my-app wait --src path/to/my-app   # block until Inbox → Send or an answer
show-and-tell feedback my-app reply <id> "Monthly or annual price?"
show-and-tell feedback my-app reply <id> "Here's what I'll do: …" --plan   # asks for a go-ahead: they get Go ahead
show-and-tell feedback my-app resolve <id> "Shortened to four words"
show-and-tell feedback my-app resolve <id> "Bolder" --shot            # + a screenshot of the target at their viewport
show-and-tell feedback my-app resolve <id> "Bolder" --shot-file a.png # + a screenshot you took yourself
show-and-tell feedback my-app shot <id>                               # a "before" screenshot of an open note
show-and-tell feedback my-app dismiss <id> "Keeping it: legal copy"
show-and-tell feedback my-app resolve <id>,<id> "One fix for both"     # a comma list
show-and-tell feedback my-app resolve <id> "Done" --same-target          # + matching submitted passages in that recording
show-and-tell feedback my-app list --all                   # include closed notes
show-and-tell feedback my-app json                         # raw annotation objects

# Critique mode: the agent's own notes on a page (shown with serve --critique)
show-and-tell feedback my-app annotate http://localhost:5173/pricing "Headline wraps at 390px" \
  --selector "main h1" --severity blocking
show-and-tell feedback my-app annotate http://localhost:5173/pricing "Fresh take" --replace
show-and-tell feedback my-app clear-critique               # remove every agent note
show-and-tell feedback my-app apply --sent --src path/to/my-app   # preview submitted edits, add --yes to write
show-and-tell feedback my-app export > review.md           # the round as markdown (--format json, --github, --pr <n>)
```

Each note in `list` gives what the reviewer said, the element and selector, the
viewport, and where it probably lives in your source (`find: src/Hero.tsx:12`).
A text edit whose new wording is already in the source is flagged
`in source: … (resolve it)`.

A note whose selector matches several elements (cards from one component) says
which one (`which: 2nd of 3 that match this selector, in “Team”`), and is
matched to it by its words and position in **Check the fix** and in `--shot`.
A note with no selector on the page (an All text edit) is found by its words;
if the page still shows the old words after a resolve, Check says so. A box drawn on one image has a `box` row:
its size, the part of the image it covers (`62–75% across and 47–58% down`)
and the image's path.

In the project's own folder the name can be left out (`show-and-tell feedback
wait`): it is the name `start` and `install` gave the project.

`feedback` reads the store directly, so it works whether or not the server is
running. With the server up, the toolbar picks up replies and resolutions within
a few seconds. `wait` exits 3 when it times out with nothing new.

To have your coding agent run the loop, point it at [`AGENTS.md`](AGENTS.md).

**Proof and plans.** `--shot` loads the note's path from this project's own dev server in headless Chromium at
the viewport the reviewer left the note at (the toolbar stands down in it),
outlines the target, and attaches a picture cropped to it; **Check the fix**
shows it under what the agent said. It needs Playwright with Chromium, found
in the kit, the project or `SHOW_AND_TELL_PLAYWRIGHT`; without it, take the
picture with your own browser tool and pass `--shot-file`. The picture comes
first: if it fails, the note stays open. Files live beside the store, in
`~/.show-and-tell/<name>.shots/`, one before and one after per note.
`reply --plan` is for a note about an idea rather than a measurement: the
reviewer gets **Go ahead** beside the answer box, and `wait` wakes on it like
any answer.

`annotate` is the other direction: the agent points out problems for the
reviewer to weigh in on. With `serve --critique`, each note is a numbered amber
marker on the element its `--selector` matches (red when `--severity blocking`),
listed worst first in a **From the agent** panel the reviewer can reply to. A
note without a selector, or whose selector matches nothing, is page-level.
Severities are `blocking`, `important` (the default) and `suggestion`.
`--replace` clears your earlier notes on that page first. Agent notes never
appear in `list`, which is the reviewer's notes only.

## MCP server

`show-and-tell mcp` serves the same agent tools over MCP (stdio), so an agent
can call them directly instead of shelling out. No install step: it is plain
Node, like the rest of the kit.

| Tool | Does |
| --- | --- |
| `list_projects` | Every project with a store, its open notes, questions waiting on the reviewer and last round. |
| `get_pending` | Open notes with source pointers. Use `sent: true` for the latest submitted round. `all`, `src` and `reviewer` are optional. Filtering by reviewer leaves the round unread. |
| `get_critique` | The agent's own critique notes, including the reviewer's replies. |
| `get_note` | One note by `id`, with its thread. |
| `wait_for_round` | Blocks until **Inbox → Send** or an answer, then returns the notes. `timeout` in seconds (default 240, max 600); on `timeout`, call again. |
| `reply`, `resolve`, `dismiss`, `acknowledge` | As the CLI verbs, by `id`. `reply` takes `plan: true`; `resolve` and `dismiss` take `shot: true` or an image path. |
| `check` | Did the edit do what the note asks? `stage: "before"` with `goals` first, then `stage: "after"` once it is edited. |
| `shot` | A before or after screenshot of a note's target (`kind`, or `file` for your own image). |
| `annotate` | Critique notes on a page: `url`, `items: [{ comment, selector?, severity? }]`, `replace?`. |
| `clear_critique` | Removes every agent note on the project. |

Every tool takes `project` (the `serve --name`). Start the server with
`--project <name>` to make it the default, and `--src <dir>` to set where source
pointers are searched (default: the directory the client starts it in). Each
result is a text block (the same rendering as `feedback list`) plus
`structuredContent` JSON.

**Claude Code** (run in your project, so pointers search it):

```bash
claude mcp add show-and-tell -- node /path/to/show-and-tell/bin/show-and-tell.mjs mcp --project my-app
```

**Codex**: `codex mcp add show-and-tell -- node /path/to/show-and-tell/bin/show-and-tell.mjs mcp --project my-app`,
or in `~/.codex/config.toml`:

```toml
[mcp_servers.show-and-tell]
command = "node"
args = ["/path/to/show-and-tell/bin/show-and-tell.mjs", "mcp", "--project", "my-app", "--src", "/path/to/my-app"]
```

**Cursor**: `.cursor/mcp.json` in the project:

```json
{
  "mcpServers": {
    "show-and-tell": {
      "command": "node",
      "args": ["/path/to/show-and-tell/bin/show-and-tell.mjs", "mcp", "--project", "my-app", "--src", "/path/to/my-app"]
    }
  }
}
```

The review server (`serve`) still has to run for the reviewer's toolbar; the
MCP server only reads and writes the store, like `feedback`. Pass
`SHOW_AND_TELL_STORE` in the client's `env` if you moved the store.
## Applying edits and exporting

`apply` writes the reviewer's text edits (FROM → TO) into the source, but only
where that is unambiguous: the old text must occur exactly once across the
text files under `--src` (HTML, JS/TS/JSX, and `.astro`, `.vue` and `.svelte`
files: markup text, quoted props and script strings). It doesn't search dependencies, build output,
lockfiles, binaries, minified files or symlinks out of the tree. Rendered text
and source can differ in whitespace (line wraps, indentation, CRLF); only the
words that changed are rewritten, so the file keeps its own line breaks.

```bash
show-and-tell feedback my-app apply --src path/to/my-app            # dry run: a diff per note, plus what it skipped and why
show-and-tell feedback my-app apply --src path/to/my-app --yes      # write, then resolve each note ("Applied: src/Hero.tsx:12")
show-and-tell feedback my-app apply <id> <id> --src path/to/my-app  # only these notes
```

A note is skipped, with the reason, when the old text is not found, is found
more than once, looks split across JSX or markup (`Hello <b>world</b>`), is
written with HTML entities (`&amp;`), or when the new text would break the file
(`<`, `>`, `{` or `}` in JSX, HTML or any `.js`/`.ts` file, which may hold JSX;
a quote in a `.js`/`.ts`/`.vue`/`.svelte`/`.astro` file that could end the
string the text sits in, such as `Bob's` inside `'…for our friends'`). If the new text is already in
the source, `--yes` resolves the note without writing. Files are written whole
(temp file, then rename), never outside `--src`. Run your tests afterwards:
`apply` changes copy, not logic, but it can't see a snapshot test.

`export` prints the round as a document, grouped by page, with the viewport,
source pointers, the reviewer's words, edits as FROM/TO and any agent Q&A.
`--all` includes closed notes.

```bash
show-and-tell feedback my-app export                     # markdown to stdout
show-and-tell feedback my-app export --format json       # notes plus pointers and locations
show-and-tell feedback my-app export --github --repo acme/site --label review          # what it would create
show-and-tell feedback my-app export --github --repo acme/site --label review --yes    # one issue, via gh
show-and-tell feedback my-app export --pr 42 --yes       # one PR review via gh api
```

`--pr` puts a line comment on each note whose source pointer lands on a line in
the PR's diff, and the rest in the review body. Both GitHub modes need the
[GitHub CLI](https://cli.github.com) signed in, and are dry runs unless you pass
`--yes`: without it they print exactly what they would post. `@handles` in
reviewer text are made inert in every markdown export (plain `export` too,
since it may be pasted into an issue), so a note can't notify people on GitHub.
`--format json` keeps the text raw.

## Copy edit mode

Text edit mode changes what the page shows right now. A lot of copy never sits
in the DOM at once: a random line from an array, a rotating role, a label drawn
on a canvas, a mascot's dialogue in a `data-*` attribute, an SVG diagram built in
a template string. `copy` reads all of it from the source, with the exact span
of each string, grouped by file and by the variable, function or section that
holds it:

```bash
show-and-tell copy --src path/to/my-app            # copy, plus "?" for maybe-copy (short labels, words in a list)
show-and-tell copy --src path/to/my-app --all      # also the strings judged to be code, with the reason
show-and-tell copy --src path/to/my-app --json     # every unit: file, start, end, line, path, kind, parts
show-and-tell copy --src path/to/my-app --file src/hero.js
```

It reads JS/TS string and template literals (`${…}` stays a locked part), JSX
text and attributes, HTML text, `alt` / `title` / `aria-label` / `placeholder`
/ meta descriptions, and copy-looking `data-*` values; markup inside a string is
listed piece by piece. Whether a string is copy is a judgement: selectors, class
names, URLs, event names, keys, CSS values and comparisons are left out.

The review server joins this with the page: `POST /__ag/copy-map` with the
outline from `toolbar/copy-outline.js` returns the page's copy in reading order
(landmarks, headings, text), each item traced to its source span. Data copy
(`const recordData = [...]`) is shown whole where it first renders; the rest
goes under "elsewhere in the code", limited to the scripts the page loaded.
`serve --src <dir>` sets the folder it reads (default: the current directory).

In the toolbar, open **Edit text** and press **All text** (or call `window.__SHOW_AND_TELL__.allText()`). A full-page view opens in a
new tab: an outline of the page on the left (sections with their string counts
and how many are edited), and every string in a reading column, sized as it is
on the page, with its kind and `file:line` beside it. A data list
(`recordData`) shows once, where it renders ("Shown 72 times on the page");
the rest sits under "Elsewhere in the code" by file and owner, with how it shows
up ("Drawn on canvas", "Picked at random"). `/` finds; the filter shows All
text, Edited, On the page, Elsewhere in the code, Maybe text or the strings
judged to be code. `${…}` parts are locked chips you type around. Escape reverts
a field; drafts survive a reload. On a phone the view is one column; tapping a
string shows what it is and where it lives, with arrows to the next one.

**Review** shows before and after for each edit, grouped by file, with an Undo
each and whether it can be placed ("Ready", "Moved, found once", or "Can't
place", which saves as an ordinary FROM → TO note). **Save** turns each changed
string into a `kind: "copy"` note carrying its exact span, sharing one batch
id; the inbox shows a save as one row. Saving again revises the open note.

`feedback <name> apply` writes copy notes at their spans: only the changed words
are rewritten, so escapes, entities and line wraps elsewhere in the string stay
as they were, and new text is escaped for where it sits (a quote inside `'…'`,
`<` in HTML, `{` in JSX). If the file moved since the view opened, the old text
must still occur exactly once; if it changed, the note is skipped with the
reason. Copy notes and find-and-replace edits apply in the same run.

## When the page is older than the fix

Without live reload (a static server, a Ghost theme, unversioned scripts) the
reviewer's tab keeps the page it loaded before the agent's fix, and a plain
reload can still take an old script from the browser cache. The toolbar checks:
every few seconds it sends the review server the same-origin files the page
loaded and when (`POST /__ag/freshness`), and the server compares each with its
file under `--src`. Files it can't map to the source (bundler chunks) are left
out rather than guessed at, and a hot-reloading dev server re-fetches what
changed, so it stays quiet there.

When something is newer, a strip says which file changed, with **Reload**.
While Check the fix has changes to walk, its strip says **Reload and check**
instead, and the card opens by itself on the reloaded page. Both re-fetch the
changed files with `cache: 'reload'` first, and both wait while a recording or
unsent text would be lost. Turn it off with `fresh: false` in the toolbar
config.

## Comment on a Three.js scene

Open **Comment** and point at a model. A highlight and a name show what a
click or tap will select. Use the name above your comment to move from a part
to a named group or the whole canvas. Option/Alt + ↑ and ↓ step through these
choices without clearing your draft. Use **Use the page** to orbit the camera
or move to another slide. A pin follows the selected spot as the view changes.

On a regular page the early loader observes Three.js WebGL renderers. Give
meshes descriptive names and stable IDs to help notes survive reloads.
For shader animation, same-origin frames and custom draw loops,
see [setting up 3D targets](docs/annotation-engine.md#threejs-targets).
Games can still use `--game` for a full simulation stop.

## Moving and embedded projects

Comment on a moving shape in a 2D canvas. Its draw loop can pause while
you type and resume when you close the comment. Use **More → Pause animations**
to hold a broader scene. Switch to **Use the page** to interact with an
embedded preview. For a virtual list, give each record a stable
`data-anchor` so recycled rows keep their own notes.

The [integration guide](docs/annotation-engine.md#moving-and-embedded-projects)
covers GSAP, Lenis, WebGL, WebGPU, closed components and frames. It includes
examples of named, projected targets for sprites and shader-built parts.

## A film, or any page with a timeline

A page that plays over time is one URL for its whole length, so a note's page
and selector do not say *when*. When the page has a timeline:

- **Pointing holds it still.** Opening a note, Edit text and Tweak pause it at
  the moment of the press and give it back when the reviewer finishes. Talk
  pauses it and leaves the transport to them.
- **Notes say when.** Comments, text edits, tweaks and each voice passage carry
  the time, the timed part the target sits in, and what was on screen and
  audible. The agent reads `time:`, `in:`, `on screen:` and `sound:` rows.
  Layout drags and measured checks do not carry a time yet.
- **The proof is of that moment.** `resolve --shot` and `shot` stop a fresh load
  at the note's time, at the size the piece is made at, and fail with the
  reason rather than photograph another frame (the page has no timeline now,
  the film is shorter, the seek did not finish). A note with no time is
  photographed where the load rests, and the shot says so. Check the fix takes
  the reviewer back to the note's moment.

A [HyperFrames](https://hyperframes.heygen.com) preview is recognised with
nothing added: its `window.__player`, and the `data-start` / `data-duration`
attributes on its scenes and clips, read by HyperFrames' own rules (a start
relative to another clip, local to its composition). The preview does not state
a frame rate, so its notes give seconds and no frame number. Open the
composition's own preview URL, not the Studio that frames it. Any other page describes its timeline with a hook:

```js
window.__SHOW_AND_TELL__ = { ...window.__SHOW_AND_TELL__, timeline: {
  time: () => video.currentTime,            // seconds; the only required part
  duration: () => video.duration,
  playing: () => !video.paused,
  pause: () => video.pause(),
  play: () => video.play(),
  seek: (t) => { video.currentTime = t; },  // may return a promise
  fps: 30,                                  // without it no frame number is claimed
  clips: (t) => [{ id: 'intro', kind: 'scene', start: 0, end: 4, src: 'scenes/intro.html' }],
  within: (el) => [{ id: 'intro', start: 0, end: 4 }],   // the timed parts an element sits in
  stage: () => ({ width: 1920, height: 1080 }),
  settled: () => new Promise((r) => video.addEventListener('seeked', r, { once: true })),
} };
```

A `seek` or `settled` that never answers is given a few seconds, then treated as
not having arrived.

Markers show only near their note's moment. For a finished file rather than a
page, use `show-and-tell open`: it has its own player, frame steps, cuts and
notes about a stretch of time ([guide](docs/films-and-games.md)).

Not yet: sounds can be read from a note but not pointed at.

## Storybook

Stories render in an iframe, and each story is `/iframe.html?id=…`. Two flags
handle that:

```bash
show-and-tell serve --origin http://localhost:6006 --name my-stories --framed --route-key id
show-and-tell install path/to/project --storybook   # writes .storybook/preview-head.html
```

`--framed` lets the toolbar mount inside the preview frame, and `--route-key id`
files notes per story rather than per pathname. The loader skips Playwright test
runs (`navigator.webdriver`) unless the URL has `?show-and-tell=1`. With the Vite
plugin in Storybook's Vite config (`viteFinal`), all of that is on by default.

## Sharing with a remote reviewer

`serve` and `install` only work on your own machine. To have a client or a
teammate review a dev build from theirs, run `share` instead. It needs no
`install` line:

```bash
show-and-tell share --origin http://localhost:5173 --name my-app --tunnel
```

`share` starts a proxy on one port (default 55940) in front of your dev server.
It forwards every request, including streamed responses and the HMR WebSocket,
and adds the toolbar to each HTML page. The review server runs on the same
origin under `/__show-and-tell`. Notes go to the same store as `serve`, so
`show-and-tell feedback my-app list` reads them as usual.

With `--tunnel`, it starts a [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/)
quick tunnel (`brew install cloudflared`) and prints the link to send:
`https://<random>.trycloudflare.com/?agk_key=<key>`. Opening it sets a cookie
and drops the key from the address bar. Without `--tunnel`, point any tunnel at
the port yourself (`ngrok http 55940`) and send `https://<tunnel host>/?agk_key=<key>`.

**The key is the only protection.** Anyone with the link can use your whole
dev server (every page, API route and socket it serves), not only the review
toolbar. Requests without the key get a 401. A new random key is made on each
run, unless you pass `--key <token>` to keep one across restarts. Don't post
the link anywhere public, and stop `share` (Ctrl-C) when the round is done.
Stopping it also stops the tunnel.

| Flag | Meaning |
| --- | --- |
| `--origin`, `--name` | As for `serve`. |
| `--port` | Proxy port (default 55940). |
| `--tunnel` | Start a cloudflared quick tunnel and print the share link. |
| `--key` | Use this key instead of a random one (16+ characters). |
| `--framed`, `--route-key`, `--route-hash` | As for `serve` (Storybook). |

The proxy sends your dev server its own `Host`, so Vite's `allowedHosts` and
similar checks pass, and it rewrites redirects to `localhost` back to the
public address.

## Several reviewers

Start leaving feedback immediately. There’s no name prompt. If a second
person is reviewing, open the page in a separate browser profile.

- Each new browser gets a random reviewer tag for this project, stored locally
  under `sk-reviewer-id`. The shared store keeps that tag on notes, edits,
  answers and rounds. Older installs keep using their previously saved name
  so they can still edit and check their own notes.
- Your notes read **You**. A second browser appears as **Guest** or its
  previously saved name. **Mine / Everyone** appears when there is feedback
  from another browser. Only the author gets Edit and Delete.
- **Clear all** in the toolbar clears your own notes; they stay in the history
  as dismissed (`list --all` shows them). Press it twice to confirm the count.
  Older unsigned notes can be changed only when this browser remembers their IDs.
- **Questions go to the note's author.** An agent's question pops up only for the
  person who wrote the note. It still shows under **Everyone** for the rest.
- **Text edits:** everyone sees every overlay on the page, but a draft belongs to
  the person who typed it. It is not in anyone else's count, and their Send does
  not commit it.
- **One round for the whole project.** Anyone's Send wakes `feedback wait` with
  everyone's open notes at Send time. `wait`, `list --sent`, `json --sent`,
  `apply --sent` and MCP `get_pending` with `sent: true` skip notes added,
  revised or reopened afterwards. Send again to include those changes.
  An answer to a question still wakes the agent immediately.

The agent side:

```bash
show-and-tell feedback my-app list            # includes reviewer tags and the round sender
show-and-tell feedback my-app list --by "Guest 4ab73ed1"   # use a tag from list
```

These labels help organize feedback. Anyone who can reach the project can
supply a label. They don’t authenticate reviewers. Clearing browser storage
or switching profiles can remove access to your own edit and Check controls.

## Options

| Command | Flag | Meaning |
| --- | --- | --- |
| `serve` | `--origin` | Your dev server's origin. `localhost` and `127.0.0.1` are both accepted. Other origins get a 403. |
| `serve` | `--name` | Project name, `[a-z0-9-]`. It picks the store and isolates the browser's toolbar state per project. |
| `serve` | `--port` | Review server port (default 55930). Must match `install --port`. |
| `open` | `<file or folder>`, `--src`, `--name`, `--port`, `--agent`, `--build` | Review a finished film, sound, picture or `.html` game. `--src` is the source it is made from (default: its folder), `--build` the command that renders it after an agent's edit, `--port` the page's port (default 8130). |
| `start`, `install`, `serve` | `--game` | The page is a game: opening the toolbar stops it, closing it plays on. |
| `start`, `serve` | `--build "<command>"` | Run this after each agent edit, before checking. Needs `--agent`. |
| `feedback check` | `--before`, `--goal`, `--human` | Record a note's page and goals before the edit, then check after it. `--human`: part of the request can't be measured. |
| `feedback resolve` | `--anyway` | Close a note whose check failed, with the reason in your message. |
| `start`, `serve`, `share` | `--route-hash` | Separate review sessions for URL fragments such as `#slide-3`. |
| `serve` | `--framed`, `--route-key` | See Storybook. `--route-key search` keys on the whole query string. |
| `serve` | `--critique` | Show the agent's own notes (`feedback annotate`, the MCP `annotate` tool) as markers and a **From the agent** panel. Off by default. |
| `serve` | `--layout-intent` | In layout mode, ask the reviewer what a drag meant, so the agent gets the intent with the move. Off by default. |
| `install` | `--port`, `--name`, `--storybook`, `--remove`, `--check` | As above. `--name` defaults to the nearest `package.json` name, else the git repo's folder (a worktree is named for its repo); install prints which. On a git-tracked file it registers a local clean filter so commits leave the loader out. |
| `servers` | `--json` | The running review servers by port, read from disk (no network). |
| `serve` | `--src` | The source folder copy edit mode reads (default: the current directory). Never sent to the page. |
| `copy` | `--src`, `--all`, `--json`, `--file` | Every piece of copy in the source; `--all` adds code strings with the reason; `--file` limits it to one file. |
| `feedback` | `--src`, `--all`, `--timeout`, `--by`, `--sent`, `--same-target` | Where to search for source pointers (default: current directory), include closed notes, `wait` timeout in seconds (default 3600), only one reviewer's notes, or the latest submitted versions. After Send, `--same-target` groups submitted voice passages from the same recording and target. |
| `feedback annotate` | `--selector`, `--severity`, `--replace` | The element to pin to, `blocking` / `important` / `suggestion`, and clear your earlier notes on that page first. |
| `mcp` | `--project`, `--src` | Default project for every tool, and where to search for source pointers (default: current directory). |
| `feedback apply` | `--yes` | Write the edits and resolve the notes. Without it, a dry run. |
| `feedback export` | `--format md\|json`, `--github`, `--pr <n>`, `--repo`, `--label`, `--title`, `--yes` | Output format; post as one issue or one PR review via `gh` (dry run without `--yes`). |

Set `SHOW_AND_TELL_STORE` to keep notes somewhere other than `~/.show-and-tell/`.

## Security

The review server listens on `127.0.0.1` only and answers pages from the
origins it was started for (`--origin`, or the dev server's own URLs with a
plugin); anything else gets a 403. It also checks the `Host` header, so a
DNS-rebinding page (a hostile domain that re-resolves to 127.0.0.1) can't reach
it under another name. Toolbar state the browser mirrors (`/__kv`) lives in the
same per-project SQLite file as the notes, not in a separate JSON file.

The loader URL carries the project name (`/loader.js?name=my-app`), and the
review server refuses a page that names a different project.

## Troubleshooting

- **"Review toolbar offline" pill:** the review server isn't running, or its
  `--port` doesn't match the installed line.
- **"Review server not reachable — notes aren't being saved":** the bundle
  loaded, but the server or note store refused a request or stopped answering.
  Notes remain in this browser. The notice explains the failure; dismissing it
  leaves a status button on the toolbar. Failed answers keep their typed text.
- **No toolbar, and the console says the server is for another project:** the
  page's loader names one project (`?name=`) and the server on that port runs
  another. Use the same `--name` for `install` and `serve`, or give each project
  its own `--port`.
- **Notes from another project appear:** the browser keeps toolbar state per
  origin (`localhost:3000` is every app you've run on port 3000). The loader
  swaps that state by `--name`, so use a distinct, stable name per project.
- **Edit text (E) is disabled:** the page already has its own inline editor
  (`[data-editid]`), so text edit stands down. The tooltip says why.
- **A committed edit still shows after a change:** the overlay shows the new
  text until the agent resolves the note. After that, a reload shows what the
  source says.
- **Strict CSP:** allow `http://127.0.0.1:<port>` in `script-src` and
  `connect-src`, in development only.
- **Only “Canvas” appears over a model.** Load Show and tell before creating
  the Three.js renderer. Check the [3D integration](docs/annotation-engine.md#threejs-targets)
  for embedded scenes and custom shaders. Unsupported renderers and empty
  space still accept precise canvas points and regions.

## How it works

```
your page ──<script> loader.js──▶ review server (127.0.0.1:55930)
   │                                 ├─ /show-and-tell.js toolbar bundle (dist/)
   │                                 ├─ /__ag/*          sessions + notes API, SSE stream
   │                                 └─ /__kv            localStorage mirror
   └── toolbar ◀──── live updates ───┘
                                     ~/.show-and-tell/<name>.sqlite  ◀── show-and-tell feedback
```

| Path | What it is |
| --- | --- |
| `toolbar/` | `entry.jsx` connects the native picker, comment editor and markers to the review, voice, copy, style and verification tools. |
| `server/sessions.js` | The HTTP API the toolbar syncs to, plus the agent-side update used by `feedback`. |
| `server/store.js`, `server/kv-store.js` | The SQLite store: notes and the mirrored toolbar state. |
| `server/agent.js` | The agent's side, shared by `feedback` and `mcp`. |
| `server/proxy.js` | The `share` proxy: key gate, HTML injection, WebSocket splice. |
| `bin/` | `serve`, `install`, `feedback`, `mcp` and `share`. |
| `integrations/` | The Vite, Astro and Next.js plugins and `<ShowAndTell />`. They share the loader snippet (`server/loader-tag.js`), project naming (`server/project-name.js`) and the in-process server (`server/dev-server.js`). |
| `dist/show-and-tell.js` | The prebuilt toolbar, served per request. |

## Building the toolbar

```bash
pnpm install
pnpm build    # → dist/show-and-tell.js, then checks it parses and has every layer
pnpm test     # server, API, CLI, critique, MCP, plugins, apply, export, share proxy (binds local ports; gh and cloudflared are faked)
```

Optional real-browser checks use Playwright and an isolated temporary store:

```bash
# With Playwright installed locally and its Chromium browser available:
SHOW_AND_TELL_BROWSER_TESTS=1 node --test --no-warnings test/browser.test.mjs
```

Set `SHOW_AND_TELL_PLAYWRIGHT` to an existing Playwright module path if it is
installed elsewhere. `SHOW_AND_TELL_SCREENSHOTS` saves the review captures to a
directory. The browser checks cover immediate saves, delayed naming, clearing
only your notes, question panels, failed saves, connection recovery and touch
controls at 320, 360, 390 and 820 wide. They are skipped in the default suite.

To run the tests and scans on your own computer instead of GitHub:

```bash
pnpm ci:local                  # build, tests on Node 22 and 24, Chromium, security scan
pnpm ci:local --only node      # one group: node, browser or security
```

It needs Node 22 and 24 (nvm or fnm), ripgrep, ffmpeg and uv, and downloads
Playwright, Chromium and the scanner's rules the first time. It tests the folder
as it is, including uncommitted changes. It doesn't cover Linux or CodeQL; it
scans with Semgrep's community rules.

The browser script is built from local modules. Run `pnpm build` before
testing a source change. Use `git diff --exit-code -- dist` after a rebuild
of a committed revision to check that the served file is reproducible.
The [engine guide](docs/annotation-engine.md) explains the compatibility
checks and release criteria.

## Upgrading

**From v0.8.x** · Update your checkout or replace the extracted package, then
restart the preview and any running share. Keep your project name to keep your
notes. If you added the toolbar with `show-and-tell install`, run the same
command again: the line it puts in your page has changed. A script that passes
an option the command doesn't have now stops with an error.

**From v0.4.x** · Update your checkout or replace the extracted package.
Keep your project name and store. Restart the review and dev servers and
reload open pages. Your existing loader still works. To switch to in-memory
setup on a page with an installed loader, first remove that loader with
`show-and-tell install path/to/my-app --remove`, then run
`show-and-tell setup path/to/my-app --name your-existing-project-name`.

**From v0.2.x or v0.3.x** · Update your checkout or replace the extracted package.
Keep your project name and store. For a page with an injected loader,
rerun `show-and-tell install path/to/my-app` with your original options.
This replaces the loader in place so it can observe drawing and animation
before the scene starts. Framework plugins get the new loader when updated.
Restart the dev and review servers and reload open pages.

**From an earlier installation** · The public repository started a new
history at v0.2.0. Clone it in a new directory and keep your previous
checkout until you have finished moving your work.

1. Send outstanding edits and finish open rounds with your existing toolbar.
   Remove any injected loader with that version’s uninstall command before
   installing the new one. Restart the review server and reload open pages.
2. Use the `show-and-tell` CLI and `SHOW_AND_TELL_*` environment variables.
   The framework exports are `showAndTell`, `withShowAndTell` and `ShowAndTell`.
3. The default data directory is `~/.show-and-tell`. To reuse reviews stored
   elsewhere, stop the previous server, back up the directory and set
   `SHOW_AND_TELL_STORE` to its absolute path before starting the new server.
   Use the same project name. Notes stay in the existing review database.
4. Revisit pages with unsent comments in the same browser profile and
   confirm the recovered notes in Inbox. Browser-only text edits and the
   last Send marker use new keys. Finish those edits before upgrading.

See [the engine guide](docs/annotation-engine.md) for recovery checks.

## Licence

Show and tell’s own code is under the [MIT licence](LICENSE). See
[NOTICE.md](NOTICE.md) for third-party material and the separate terms for
the bundled fonts. The source archive excludes the explainer film.
