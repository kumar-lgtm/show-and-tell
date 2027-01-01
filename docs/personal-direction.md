# Personal review controls

Start in the dev checkout with Node 22.13 or newer. These controls apply to
live Send on trusted local projects. Keep a separate project name for each
checkout and use a separate [Git revision](revisions.md) when you want to
compare code changes before they reach your original.

## Choose when the project can change

```sh
node bin/show-and-tell.mjs demo --agent local
node bin/show-and-tell.mjs start /path/to/site --origin http://localhost:5173 --agent codex
```

Use one command at a time. In the demo, edit the paragraph just below the
main headline. The sample copy persists under the local notes store. For a
project with an existing loader use `serve` with its name, port, origin and
`--src`. The CLI examples below use `show-and-tell` for
`node bin/show-and-tell.mjs` from this checkout.

**Local only** (`--agent local`) runs exact edits with no coding CLI,
planner, repair or login. Each result waits for you. Ambiguous edits stay
open. When you return to Codex or Claude, your previous agent settings
still apply. A build command you explicitly configure can still run.
Local projects and their scripts must be trusted.

With a connected agent, open **Inbox → Activity** and expand the settings
summary. Choose the next Send, then **Save for this project**.

| Mode | What happens |
| --- | --- |
| Explain | Read the source and explain the current behavior. |
| Critique | Describe problems and trade-offs with the current result. |
| Explore | Compare one to three ideas in one read-only reply. |
| Propose | Request a read-only plan. **Go ahead** authorizes that note for revision. |
| Revise | Edit the working copy. You decide every result, even when checks pass. |
| Handle it | Edit the working copy. A measured pass can close a note automatically. |

The first four start with read-only tools. A reply to Explain, Critique
or Explore stays read-only. Send requires a matching connection and settings.
Queued work keeps its original settings. A new reviewer answer can use
another launch from that same Send. A deliberate Retry starts a new budget
for one note, subject to the daily limit.

**Pause queue** lets the current work finish. **Stop work and pause**
interrupts the active request. During a single agent run, **Change direction**
also lets you supply a correction. The corrected note stays at the front.
Inspect partial edits before **Resume**. The worker then takes fresh evidence
and leaves the decision to you because the original goals may have changed.
The correction is held in the queue until a result is saved. A render that
has already started can finish. Stopping a process or rejecting a result
does not undo file changes.

For code you want to keep separate, use **revision fork**, run your dev
server from that folder and connect Show and Tell to it. Checkpoint and
compare the work, then approve the reviewed commit explicitly. File locks
are checked by the revision workflow. They do not prevent writes inside the
experiment. **Looks right** accepts a note. Git approval is a separate step.

## Set a ceiling

| Starting profile | Launches per Send | Exact local edits and grouping | Planning | One build repair |
| --- | ---: | --- | --- | --- |
| Economy | 3 | Yes | Off | Off |
| Balanced (default) | 8 | Yes | On | On |
| Explore | 16 | Yes | On | On |
| Classic | 1,000 | Off | On | On |

These are editable starting points. Choosing a profile alone leaves the
review mode unchanged. A run is a launch for editing, consultation, planning
or repair. A failed or interrupted attempt still counts. Planning leaves the
last available launch for an edit. Zero runs permits only eligible local
edits if enabled. Use `--agent local` to avoid the provider login check too.

```sh
show-and-tell direction my-app settings --profile economy --mode revise --runs 2
show-and-tell direction my-app usage
SHOW_AND_TELL_DAILY_RUNS=12 show-and-tell start /path/to/site --name my-app --origin http://localhost:5173 --agent claude
```

The daily limit applies to one project and resets at midnight UTC. By
default only the per-Send limit applies. The usage report counts launches,
local changes, planning and repair attempts, prompt bytes, reported tokens
and reported US dollar amounts. Cached tokens are included in input.
Missing fields stay unknown. Check the counts of metered and priced runs
before interpreting totals. Elapsed time measures finished launches.
First-try acceptance counts explicit approvals on the first proof.
The daily ledger stores numbers and identifiers, without prompts or transcripts.

### Stop between launches

Optionally set **Tokens per Send** and **USD per Send** in Activity.
Leave a field empty to disable it. Zero prevents the first provider call.
Use the CLI for the same settings and the server environment for daily
limits. Changing a profile preserves these settings.

```sh
show-and-tell direction my-app settings --tokens 12000 --usd 0.50
show-and-tell direction my-app settings --tokens off --usd off
SHOW_AND_TELL_DAILY_TOKENS=80000 SHOW_AND_TELL_DAILY_USD=4.50 show-and-tell start /path/to/site --name my-app --origin http://localhost:5173 --agent claude
```

The queue checks reported input plus output and reported dollar amounts
before each launch. **A single run can exceed the limit.** With a usage
limit enabled, remote planning is skipped to keep the first call available
for editing. Local planners count toward launch limits only. If a provider
omits a required total, further calls stop for that Send or UTC day.
This includes calls already recorded today if you start with a new daily
limit. If your CLI reports only tokens, use a token limit on its own.
Inspect `direction my-app usage` for a breakdown by provider.

Exact local edits can still proceed. External listeners, independent
commands and builds are outside the live queue's usage limits.
Use the provider's billing controls for a hard monetary limit.

## What saves a run

- Exact, first-pass text edits need a single matching HTML text span or a
  supported copy attribute. A CSS tweak must identify a unique, simple rule
  in an external stylesheet and a supported literal value. Source checks
  require ripgrep. Repeated targets, additional instructions, saved preferences,
  uncertain matches and dynamic source can require an agent or manual work.
- Two to four consecutive, compatible size requests for the same static web
  target may share one worker. Every note still gets its own measurements
  and verdict. Replays, retries, media, game moments and separate Sends stay
  separate.
- Exact checks use local rules. Repeated planning requests can reuse up to
  twelve answers inside a single Send. Browser evidence is captured again.
- Optionally set `SHOW_AND_TELL_LOCAL_PLANNER` to the absolute path of a
  trusted executable when starting a connected server. It runs with no
  arguments, an empty temporary working directory and only PATH in its
  environment. It receives JSON with `prompt` and `schema` on stdin and
  should emit the requested JSON object on stdout. The prompt includes
  the reviewer's request and target description. The executable runs as
  your user and is responsible for its own network behavior. Output over
  16 KiB, invalid criteria or a 15-second timeout leave the check for you.
  There is no second planning call. The edit can still go to your connected
  provider. This hook installs no model.

## Try A and B on a page

A project can expose up to twelve numeric CSS custom properties on the
document root. The built-in Fieldnote demo exposes card spacing and corners.

```html
<style>
  :root { --slide-hold: 2s }
  .slide { animation-duration: var(--slide-hold) }
</style>
<script>
  (window.__SHOW_AND_TELL__ ??= {}).parameters = [
    { property: '--slide-hold', label: 'Reading time', min: 1, max: 6, step: 0.5 }
  ];
</script>
```

Choose **More tools → Try variations**. Move the sliders and compare **Preview A**
with **Preview B**. With at least two properties, choose **Mix** and select A
or B for each property. Both previews stay intact. Choose **Save as note**
to keep your direction. Closing restores the page. Saving
adds one unsent request. Previews use no model. Supported values are unitless
numbers or a number with px, %, rem, s, ms, deg, vh or vw.

After **Send**, local edits can apply a fresh, unmodified selection in one
write. Both phone and desktop must still offer the same properties, starting
values and valid steps. Each value must be a literal in one plain `:root`
block at the start of a CSS file or in a static HTML page’s single head
stylesheet. Both captures must load the same file and match its source
bytes. Minified, transformed or remapped stylesheets can require manual
review. Changing these variables can affect other pages that use them.
Show and tell checks both widths again and waits for your judgment.

A stale preview stops before editing. Make a new selection. If the source
is ambiguous or the request has extra instructions, a connected agent can
handle it under the usual budget. Use `--agent local` to leave those requests
open without calling a provider.

## Save only the context you choose

```sh
show-and-tell direction my-app remember "Keep the approved pricing copy"
show-and-tell direction my-app remember "Keep the intro under five seconds" --page /tour
show-and-tell direction my-app decisions
show-and-tell direction my-app forget 2
show-and-tell direction inbox
show-and-tell direction inbox --project my-app
show-and-tell direction inbox --html > ~/review-inbox.html
```

Saved preferences are explicit and per project. Up to six are included in
agent briefs, with exact page matches first and newest entries first.
Do not save secrets. The local inbox lists outstanding questions, proposals
and results across projects. It has no shared web endpoint.

Open the HTML file locally to search requests, filter by project or action,
and switch between before and after pictures. It is a read-only snapshot.
Decide on the live page and regenerate the file to see updates. Keep this
file outside public folders. It includes private notes and available current
proof pictures (up to 512 KiB each and 24 MiB total), even with history off.
Add `--project my-app` to limit it to one project. JSON stays text-only.

Enable **Save 24 private comparisons** before sending to keep recent proof
history. The gallery stores the last 24 attempts per project, skipping
unsupported images and previews larger than 512 KiB each. Turning it off
stops collection. Use `clear-history` to remove saved gallery rows.
The current proof, original notes and any exported files remain separate.

```sh
show-and-tell direction my-app history
show-and-tell direction my-app history --html > comparison.html
show-and-tell direction my-app clear-history
```

Save exported HTML in a private folder outside web roots and source control.
It contains inline images and can show project content.

## Reproduce the offline benchmark

From the development checkout with ripgrep installed, run each profile.

```sh
node scripts/bench-review.mjs classic
node scripts/bench-review.mjs balanced
node scripts/bench-review.mjs economy
```

The fixture includes four HTML changes, three style edits, three measurements
on a header and one subjective request. It runs the queue and verifier, writes
temporary source files and uses simulated provider and browser responses.
The regression test requires 11 proof records, 22 captures and 10 measured
passes, with the subjective result left to a human. Prompt bytes exclude
provider-added context, images and tool responses. Use the live usage report
for actual account measurements.

## Compare two cuts or pictures offline

```sh
show-and-tell compare > compare.html
```

Open the file in a browser and select two local videos or two stills.
Videos start muted. Choose sound from A or B, scrub both together and
mark the section you want to discuss. The shorter cut holds its last
frame. Playback corrects drift but cannot guarantee frame accuracy.
Choose formats your browser can decode with a known video duration.

With focus on the player controls, K toggles playback, arrows move 0.1 s,
Shift plus an arrow moves one second and I or O sets a mark. Typing in the
notes leaves the player alone. Pick what to take from each version, such
as the layout of A and pacing of B. Write what to keep and avoid. Review
the full brief before copying it or downloading Markdown. Changes require
fresh approval. Optional **Approved wording** and **Minimum reading time**
give the agent explicit requirements to verify on the next revision. This
page does not check or edit the rendered text itself.

The page makes no uploads or agent calls. Reloading clears the review.
The brief includes file names, choices and your words. Share it with your
agent only after checking the contents. No media is embedded in the brief.

## Measure a real project locally

Run `pnpm bench:projects` in the dev checkout with ripgrep, Playwright 1.60
and Chromium available. To bring your own static builds, pass a private
manifest like `scripts/projects.json` with `node scripts/bench-projects.mjs /path/to/tasks.json`.
Each root resolves relative to the manifest. Use only trusted local pages.
The browser intercepts requests at a virtual origin, with service workers
and external requests blocked. Supply assets locally (up to 96 MiB each).
External libraries, API-backed interactions and embeds may be unavailable.

Each case chooses an HTML entry, screen (desktop, tablet or phone) and a
unique visible CSS target. Optional steps include `{"click":"#next"}`,
`{"key":"Space"}`, `{"wait":250}` or `{"seek":4,"selector":"#clip"}`.
Set `from` to assert exact text. Add `to` to exercise the actual local
editor on a disposable copy of the HTML entry, then replay in a fresh
context and check the rendered result. Set `expectRefusal:true` to test an
ambiguous target. The entry is checked for changes at the end. Only the
entry participates in source matching. The live editor searches the project.

Failures include missing assets, uncaught page errors and horizontal
overflow beyond `maxOverflow` (default zero). Results include capture sizes
and elapsed times. These checks run without a provider. To measure actual
provider spend, `direction <project> usage` divides all recorded remote runs'
cost, tokens and prompt bytes, including failures, by the current count
of explicitly accepted proofs plus recorded Studio approvals. A missing receipt or zero approvals produces
null for the affected metric. Use a dedicated project name per trial.
Clearing notes or reopening them can alter the denominator.
