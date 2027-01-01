# Reading notes, screenshots and copy rounds

Detail behind steps 2 and 4 of the round in `SKILL.md`. The CLI's **How to read this batch** key is the short form of this file.

## Every note

- **Pointers:** `find: file:line`, `in source:` and `at:`. Treat them as leads, not answers. A string can repeat across components, variants or routes, and only one is the one they saw. Check the route, component and state they were on. `in source:` means the new text is already in a file: confirm it's the one they saw, then resolve.
- **Viewport:** the size they were at. Reproduce there.
- **Several notes on one target** can ask for different things. Voice splits a thought at every pause, and later rounds or other reviewers add more. Read each one.
- **`· Ana`** (a name after the kind) is the reviewer who left it. Notes, drafts and Check are per reviewer.

## Films and anything with a timeline

- `time:` is when the note was left; `in:` the timed part the target sits inside; `on screen:` and `sound:` everything playing then, each with its span and file.
- The selector alone doesn't say when, and a full-frame layer can sit over the scene they meant, so read `on screen:` as well.
- `noted while playing` means they reacted mid-playback: the moment may be a beat earlier.
- **Text edits on a timed caption:** FROM is the line on screen when they started typing. One caption element can match several cues in the source, so check `find:` against `in:` and `on screen:` before `apply`.
- **Generated compositions:** when the project builds its HTML from a timeline script, `find:` and `in:` name the generated file. Change the script, then rebuild.

## Voice

- Whole sentences with `[→ T2 …]` markers. The words after a marker were spoken while that target was selected; a legend names each target by its text, role and heading.
- "(check timing)" means the target boundary is approximate: read the sentence as a whole.
- `--same-target` groups open passages from the same recording and target. After Send, it groups only submitted versions. Read each one first. If you fixed only some, resolve their explicit IDs and reply on the others.

## Tweaks

- `tweak:` notes name one property on one element: before → after, the scale token, and the rule that sets it. Example: `tweak: a.cta padding 12px 20px → 16px 24px (--space-4 · --space-5), rule in styles.css .cta`.
- Change that rule with the token, not the raw value. `off scale` means they picked the value on purpose.

## Drags (ADD / MOVE)

- `placement` and `rearrange` notes carry the drop point or the move/resize geometry. The drag is the message: treat it as intent, not exact pixels, and read `said:` for why.

## Reopened, critique and measured

- **`reopened:` / `still off:`**: they checked an earlier fix and it isn't right yet. Read what you said then, and what's still off, before trying again.
- **`from critique:`**: they chose Fix it on one of your critique notes. It's their instruction now.
- **`MEASURED`** notes are facts their browser measured (tap targets, clipped text, contrast), with the number and the rule.

## Screenshots (`--shot`)

- `--shot` loads the page in headless Chromium at their viewport, outlines the target and attaches the picture; Check shows it beside your words.
- For a note with a `time:` it stops the page at that moment first, at the piece's own size, and fails rather than photograph another frame.
- It needs Playwright (`SHOW_AND_TELL_PLAYWRIGHT` can point at an installed one), or pass `--shot-file <png>` with a picture you took yourself. If the picture fails, the note stays open.
- `st feedback <name> shot <id>` takes a *before* first.
- Look at the picture before you resolve: if it doesn't show the change, neither will their page.

## Copy rounds

`apply` does the mechanical part, in two steps:

```bash
st feedback <name> apply --sent --src <project dir>          # dry run: each diff, plus what it skipped and why
st feedback <name> apply --sent --src <project dir> --yes    # writes, then resolves each applied note
```

- **The dry run** writes nothing. It skips, with the reason:
  - an old text found more than once, or not at all;
  - new text that could break the file: `<`, `>`, `{` or `}` in JSX or HTML, or a quote that could end the string it sits in;
  - a file that isn't page copy: `package.json`, scripts, CI, tool config, dotfiles and server code (API routes, middleware, `*.server.*`, env) are never edited from a note;
  - a change to a URL or email address, or to text that looks like code (a key, selector, inline script). Ask the person you work for; only if they want it, re-run with `--include-code <id>` (comma-separate several ids).
  - an edit that came over a share link (`from: a share link`). Show its diff to the person you work for; only if they want it, re-run with `--include-shared <id@code>`.
  - Characters that can't be seen are printed as codes, like `<U+200C>`. Persian and some Indian scripts use them for spelling: take new text from `feedback <name> json`, never by copying a code.

  Fix those by hand.
- **`--yes`:** show them the diff before you run it. It resolves as it writes, so check the page afterwards. If something's wrong, fix it and reply on the note to say so.
- **All text** saves `COPY` notes (`at: file:line path`, one batch per Save). `apply` writes each at its exact span without searching, and skips (with the reason) any whose text has changed since. `st copy --src <dir>` prints the same map of every string, by file and owner.
- **Astro, Vue and Svelte:** All text and `apply` read `.astro`, `.vue` and `.svelte` files too: markup text, quoted props on a component (`body="…"`), and strings in the frontmatter or `<script>`. Text built in an expression (`{count} items`, `{{ name }}`) is listed in its separate plain parts; a string computed at run time isn't in any file, so fix that by hand.
- **Image notes:** a box drawn on one image (or any one element) has a `box` row: its size, the part of the element it covers in percent (`62–75% across and 47–58% down of main > img.poster`) and the image's path. Check and `--shot` outline that part. A box over several things has the box's size and page position only.
- **A whole row captured as one edit** (a nav's wordmark, statement and CTA glued together) still applies: `apply` narrows it to the words that changed.
