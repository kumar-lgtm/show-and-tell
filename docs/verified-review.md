# Verified feedback and interaction replay

Start here when continuing development in Claude Code or Codex. For the
reviewer workflow, see [Send directly to Claude Code or Codex](../README.md#send-directly-to-claude-code-or-codex).
For [budgets and personal review controls](personal-direction.md), use
`demo --agent local` to test exact edits without a login. Agent runs use
the signed-in Claude Code or Codex CLI. Either
can also handle notes from an open session with the
[manual review workflow](../AGENTS.md). Run only one worker per project.

## Try it without an agent account

Use Node 22 or 24, pnpm and ripgrep. The browser tests need Playwright and
its Chromium binary. If Playwright is already installed, set
`SHOW_AND_TELL_PLAYWRIGHT` to the absolute path of its module. These commands
use a temporary install to keep the repository lockfile unchanged.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm test
pw_dir="$(mktemp -d)"
pnpm --dir "$pw_dir" add --ignore-scripts --save-exact playwright@1.60.0
export SHOW_AND_TELL_PLAYWRIGHT="$pw_dir/node_modules/playwright"
"$pw_dir/node_modules/.bin/playwright" install chromium
SHOW_AND_TELL_BROWSER_TESTS=1 node --test --no-warnings test/intent-browser.test.mjs
```

The focused test opens a tab, a disclosure and a panel. It submits a note to
make mobile navigation more compact. A simulated worker changes only the
color, so the height check fails. Retry reduces the height from 72 to 52 px.
Real Chromium checks the remaining controls, usable touch area and desktop
layout. The test also exercises missing and duplicate controls, blocked
requests, a dismissed dialog and a mobile request sent from desktop.

Run the full browser suite before shipping toolbar changes.

```sh
SHOW_AND_TELL_BROWSER_TESTS=1 node --test --no-warnings --test-concurrency=4 test/*browser.test.mjs
pnpm build
git diff --exit-code -- dist
```

Commit the generated `dist/show-and-tell.js` with any changes to the bundled
source. The last command checks for unstaged changes from a rebuild.

## Try a live review

Use `node bin/show-and-tell.mjs demo --agent claude` (or `codex`) for a separate sample.
Check the source folder at startup. Sending a note authorizes edits in that
folder and uses that signed-in account. On a trusted development page,
open a tab or disclosure, then point at a specific element and leave a note.

1. Inspect the steps in **Inbox**. Choose **Remove steps** to send without them.
2. Press **Send** and continue reviewing. See each note under **Activity**.
3. Open **Check** to compare the captures, measurements and replay results.
   Expand the replay row to see where the path stopped. The agent's account
   of its checks appears separately.
4. Choose **Looks right** to accept, **Retry** to resend that note, or
   **Add detail** to correct the request. A fresh capture pair replaces the
   old one. A plain retry retains the original measurable goals and reference
   values so a partial fix cannot silently move the target.

## Where to make changes

The browser sources and test files are in the Git repository. Links to
those files open the main branch. For a version-specific review, use the
matching checkout.

| Concern | Entry points |
| --- | --- |
| Group requests, check limits and record launches | [review-batch.js](../server/review-batch.js), [direction.js](../server/direction.js), [provider-usage.js](../server/provider-usage.js) |
| Apply a narrowly scoped edit without a CLI | [local-edit.js](../server/local-edit.js), [local edit tests](https://github.com/kumar-lgtm/show-and-tell/blob/main/test/local-edit.test.mjs) |
| Choose a mode, interrupt work or compare settings | [direction.js](https://github.com/kumar-lgtm/show-and-tell/blob/main/toolbar/direction.js), [variations.js](https://github.com/kumar-lgtm/show-and-tell/blob/main/toolbar/variations.js), [queue tests](https://github.com/kumar-lgtm/show-and-tell/blob/main/test/review-batch.test.mjs) |
| Record recent UI transitions and attach them to a note | [toolbar/replay.js](https://github.com/kumar-lgtm/show-and-tell/blob/main/toolbar/replay.js), [toolbar/review-context.js](https://github.com/kumar-lgtm/show-and-tell/blob/main/toolbar/review-context.js) |
| Validate steps, match controls and replay in Chromium | [server/replay.js](../server/replay.js), [server/replay-browser.js](../server/replay-browser.js) |
| Plan and evaluate measurements | [server/intent.js](../server/intent.js), [server/verdict.js](../server/verdict.js) |
| Start an agent, and what it may do | [server/providers.js](../server/providers.js), [server/worker.js](../server/worker.js), [server/claude.js](../server/claude.js), [server/codex.js](../server/codex.js) |
| Find the target again after the edit | [server/target.js](../server/target.js) |
| Schedule one edit, capture evidence and save a result | [server/live-agent.js](../server/live-agent.js), [server/live-check.js](../server/live-check.js), [server/sessions.js](../server/sessions.js) |
| Show the path in Inbox and the result in Check | [toolbar/review-tools.js](https://github.com/kumar-lgtm/show-and-tell/blob/main/toolbar/review-tools.js), [toolbar/check.js](https://github.com/kumar-lgtm/show-and-tell/blob/main/toolbar/check.js) |
| Regression tests | [intent.test.mjs](https://github.com/kumar-lgtm/show-and-tell/blob/main/test/intent.test.mjs), [intent-browser.test.mjs](https://github.com/kumar-lgtm/show-and-tell/blob/main/test/intent-browser.test.mjs) |

### One verifier per kind of thing

[server/backends.js](../server/backends.js) picks who measures a note. All of them
answer the same calls (`capture`, `plan`, `judge`), so `check`, Send and the
Check card work the same everywhere.

| Medium | Measures | Entry points |
| --- | --- | --- |
| Web page | the element in Chromium | [live-check.js](../server/live-check.js), [intent.js](../server/intent.js) |
| Film, sound, picture | the file with ffmpeg: cuts, loudness, light, movement | [film-check.js](../server/film-check.js), [media.js](../server/media.js), [moment.js](../server/moment.js) |
| Game | the scene and the game's own values, stopped at the note's moment | [game-check.js](../server/game-check.js), [game-hold.js](../server/game-hold.js), [three-pick.js](../server/three-pick.js) |

## Matching the reviewer's screen

Read [interactive project setup](interactive-review.md) for the keyboard,
slide and media hooks. Local notes can describe the step, active controls,
panel, text fingerprints and scroll positions even without a live agent.
Before measuring, the verifier checks that it reached the marked view. It
checks again after capture. A missing slide, a changing title or a different
clip requires human review. The next attempt must not use that screen as its
baseline. Check the original and companion viewport when changing this rule.

## Rules to preserve

- Fix the criteria before editing. Exact copy, supported style tweaks and
  simple measurements use local rules. A free-form request can use an extra
  planning pass with no project access over the note and replies. The server accepts a bounded
  set of measurement rules. Chromium evaluates them. An unavailable planner or
  subjective request leaves room for human judgment.
- Measure the requested viewport and check the companion layout. Widths below
  600 px count as mobile. The companion is 390 or 1280 px wide. A timed film
  with its own stage uses that stage. For a shorter mobile bar with controls,
  preserve the controls and check the smaller of 44 px and the original
  smallest usable control size. Check new clipping, page overflow and browser
  errors alongside the requested change.
- Record up to six same-page transitions. The tab discards idle history after
  two minutes. The note stores step types, opaque lookup keys and expected
  states. Typed values, pointer trails and raw events are excluded. A key is
  only a hint. Recheck the control and the resulting state on each load.
  When the path is ambiguous or incomplete, surface the problem to the reviewer.
- Use trusted loopback apps only. Each verification runs in fresh Chromium
  contexts without the reviewer's login. Replay rejects forms, links, private
  regions and recognized consequential actions. It blocks navigation and
  fetch/XHR during replay. Custom click handlers can still have side effects.
  Keep authenticated flows, submissions and cross-page interactions manual.
- The local evidence images mask form controls, frames and marked private
  regions. Other nearby content can appear. The verifier keeps screenshots
  and raw browser logs out of the agent prompt. The exception is a note on a film
  or a game: the agent gets that note's own pictures, and only those.
  Never restart an interrupted queue automatically.
- A film note belongs to its picture, not its second. An earlier fix can move it, so
  find the shot again (`findMoment`) and say so when it can't be found.
- Say what else changed only where it was compared. The claim "the rest is as it
  was" once covered things nobody had looked at: the note's own shot in a film,
  hidden objects in a game. `test/film-surprises.test.mjs` and
  `test/game-browser.test.mjs` hold the edits that used to slip through. Add to
  them before changing the rules.
- A picture of a game is measured only when the game went back to the note's
  moment. Otherwise it shows the opening screen, and measuring that proves nothing.
- A game never passes. Three rounds of review kept finding edits that broke something
  half a second can't show. The best result is "measured as asked, and nothing else
  was seen to change", and the reviewer plays it. A film can pass: every frame and
  sound level of it is compared.

## Check from the terminal or MCP

Send with `--agent` runs all of this by itself. Any other agent calls the same
verifier with `feedback <name> check <id> --before`, then `check <id>` after the
edit, or with the MCP `check` tool ([server/check.js](../server/check.js)). The
agent sets the goals, so they are fixed before the edit and a value has to come
from the reviewer's words. The record sits in the notes store, readable by this
user only, until the note closes. `resolve` attaches the verdict.

## Measure the verifier

`scripts/eval-verification.mjs` runs notes with a known-good edit and known-bad
ones through the real planner output and real Chromium. The number that matters
most is `falsePass`, a bad edit that was accepted. It has to stay at zero.

```sh
node scripts/eval-verification.mjs               # saved plans, no account
node scripts/eval-verification.mjs --set held     # or reviewed
node scripts/eval-verification.mjs --plan claude # ask again, after changing the planning prompt
```

`test/verification-browser.test.mjs` holds both sets as a gate. When a live
review is judged wrongly, add the note and the edit to
`test/fixtures/verification/cases.mjs` before changing the rules. Give a note
what a real click records. Notes without the target's words hid the bug where a
correctly reworded button was compared with its unchanged look-alike. The
`reviewed` set holds cases an independent review found.

- A target is found again by its place among the elements its path matches,
  recorded before the edit. Its words are what the edit may change.
- A goal that was already true before the edit is not credited to it.
- One of several look-alikes is told apart by the words around it.
- Changes outside the target never fail a note. They leave it open and say what else changed.
- Known limits: position ("move this above"), margins, letter case and anything
  subjective are handed to the reviewer.

## Claude Code: why a separate session

Send starts a fresh restricted session for each note. Page text is untrusted,
and a session with no shell has nothing for it to run. Pushing notes into a
Claude Code session that is already open is possible through channels, which are
a research preview: the session has to be started with a development flag, and
events are not acknowledged. For an open session, use the skill's `wait` loop.
It wakes the session on Send without that flag.

## Good next checks

Check the touch and keyboard flow on physical devices.
When adding another interaction type, cover missing, duplicated and changed
controls and prove that unrelated page changes cannot make the check pass.
