# Options

## Voice

- The first time the reviewer opens Talk or a note's microphone, the review server starts a local speech model (faster-whisper, on this computer, free) and the panel says **Getting ready** until it answers.
- **First run on a machine** takes a few minutes: it builds `~/.show-and-tell/voice-venv` and downloads the Whisper `base` model. Tell the reviewer, or warm it up yourself beforehand with `bash "$S/voice-server.sh"` (wait for `READY <url>`; a bridge it finds already running is reused and isn't yours to stop).
- **It needs** macOS or Linux and Python 3.10 to 3.13 (or `uv`). Without them the panel says so and offers **Type a note instead**; it never invents text.
- **Options:** `SHOW_AND_TELL_VOICE=off` turns it off, `SHOW_AND_TELL_VOICE_PORT` moves it off 55945, and `SHOW_AND_TELL_TRANSCRIBE_URL` uses a transcription service of your own instead (see the end of this file).

## Critique (your own notes on the page)

For when the reviewer wants your eye first.

```bash
st feedback <name> annotate <page url> "<comment>" --selector <css> --severity blocking|important|suggestion
```

- **A change they can accept:** add `--suggest-text "<new text>"` or `--suggest-tweak "<property>=<value>"`. They can preview it and accept it into their drafts.
- **Visibility:** they see critique notes only when the server runs with `--critique`.
- **Their decisions:** `list --agent` shows Fix it, or Not an issue with a reason, and `wait` wakes on one.
- **`MEASURED` notes** are facts their browser measured (tap targets, clipped text, contrast), with the number and the rule.

## Storybook

`serve … --framed --route-key id` files notes per story, and `install <dir> --storybook` targets `.storybook/preview-head.html`. Pass `--storybook` to `install --remove` and `--check` at cleanup too.

## A HyperFrames composition, or a page with a timeline

For a finished file (`.mp4`, `.wav`, `.png`) use `st open` instead: `$KIT/docs/films-and-games.md`.

Nothing to turn on. Point `--origin` at the preview server and have the reviewer open the composition's own preview URL, not the Studio that frames it. In HyperFrames Studio that is the preview iframe's `src` (`/api/projects/<project>/preview`).

- **Reload and check on a preview:** the preview document is built from `index.html` and the compositions, so on a page with a film timeline the toolbar also compares the page's HTML with what it loaded (only after you resolve something, and never under a live-reload dev server). If a reviewer still sees old content, ask whether the page says it's out of date.
- **Text edits on a timed caption:** FROM and `time:` are the line on screen and the moment when the reviewer started typing. One caption element can match several cues in the source, so check `find:` against `in:` and `on screen:` before `apply`. A draft the page redrew away before Save is still sent, as its own note.
- **Area notes on a film** give only the box's viewport position; read `on screen:` to know which layer they meant.
- **What the reviewer gets:** pointing pauses the film at that moment and Add gives it back; Talk pauses it and leaves play to them; Check takes them back to each note's moment.
- **What you get:** `time:`, `in:`, `on screen:` and `sound:` rows on comments, text edits, tweaks and each voice passage (see `reading-notes.md`).
- **Other pages with a timeline** describe it with `window.__SHOW_AND_TELL__.timeline` (`$KIT/README.md`, "A film, or any page with a timeline").
- **Generated compositions:** change the timeline script, then rebuild.

## MCP instead of the CLI

`st mcp --project <name> --src <dir>` gives the same tools over stdio, for Claude Code, Codex, Cursor and other MCP clients. `apply` and `export` stay CLI-only.

## A remote reviewer

A client, a teammate, a phone on another network: `st share --origin … --name <name> --tunnel` runs a key-gated proxy that injects the toolbar. This exposes their dev server, so only do it when they ask. The printed link holds the key: whoever has it can use their dev server. Send it only to the person they name, and stop the share when the round is done.

## Several reviewers

Use separate browser profiles. No name is required. The toolbar assigns a project-local tag and respects names saved by earlier versions. Mine and Everyone appear when there is other feedback. Drafts and Check belong to the browser that created the notes. Send includes the project’s open notes. See “Several reviewers” in `$KIT/README.md`.

## Export a round

`st feedback <name> export --format md`. `--github` or `--pr <n>` posts to GitHub, and only when they say so.

## Other transcription services

Any OpenAI-compatible endpoint works. Set:

- `SHOW_AND_TELL_TRANSCRIBE_URL`;
- `SHOW_AND_TELL_TRANSCRIBE_KEY`: from the environment or a secret manager, never inline in a command or a file;
- `SHOW_AND_TELL_TRANSCRIBE_MODEL`.

Local voice has a 30-minute daily budget per project; `SHOW_AND_TELL_VOICE_DAILY_SECONDS` changes it.
