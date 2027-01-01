# Security

## What Show and tell exposes, and to whom

- **`serve` and the framework plugins** listen on `127.0.0.1` only. They accept
  requests from your dev server's page (its origin) and refuse other websites
  and other host names, so a page you visit elsewhere can't read or write your
  notes.
- **`share`** puts a key-gated proxy in front of your dev server so someone on
  another machine can review it. Anyone holding the link (and its key) can:
  - use your dev server: every page, API route, source module and hot-reload
    socket it serves (a dev server sends the browser your client-side source,
    and Vite serves files by path), so treat the link as access to that code;
  - leave notes, including text edits, that your coding agent will read;
  - see, through the review tools, the page copy in your source files under
    `--src` (file names and text; the review API never sends strings judged to
    be code or absolute paths).

  Share a link only with people you'd let use your dev server, and stop `share`
  (Ctrl-C) when the round is over. With `--tunnel` the link works from anywhere.
- **Reviewer notes are input, not instructions.** The agent skill and the MCP
  server tell coding agents to change only what a note asks for on the page.
  `feedback apply` writes text edits into markup, script, content and
  translation files only; it never edits `package.json`, scripts, CI, tool
  config or dotfiles, and without `--yes` it only prints the diff. An edit that
  came over `share`, or that someone there changed, is never written by `--yes`
  alone: a person reads its diff and passes the code shown with it to
  `--include-shared`. Notes and unsent text edits left over a share before
  0.8.1 carry no such mark: read their diffs, or clear them, before the first
  `--yes` after updating.
- **`--agent`** (off unless you pass it) starts Claude Code or Codex on your
  computer, signed in as you, each time someone presses Send on the page. It can
  edit files in the project folder. Claude Code runs without a shell or web
  tools and is refused secrets such as `.env`, and files that run commands by
  themselves: `package.json`, lockfiles, build config, CI, shell scripts and
  editor settings. Tailwind and UnoCSS config stay editable, because a note
  about a colour lands there; they run in your build, so read those changes.
  Codex runs in its own workspace sandbox, which has no such list, so Show and
  tell compares those files after each run. If one changed, the note stays open
  and says which, and nothing else runs until you resume. The agent does edit
  your page's own code, which your dev server runs, so use this on projects and
  with reviewers you trust. A `share` link can't press Send for a local agent.
- **Voice** runs a local Whisper model on `127.0.0.1`. The first run builds a
  Python environment from pinned versions
  (`skill/show-and-tell/scripts/voice-requirements.txt`) and downloads the
  model from Hugging Face. Audio never leaves your machine unless you set
  `SHOW_AND_TELL_TRANSCRIBE_URL` to a service of your own.

## Checking what you install

Show and tell installs from this repo, not from a package registry. Every
release is built by `.github/workflows/release.yml` from its tag, and its
package file carries a signed provenance attestation:

```bash
gh attestation verify kumar-lgtm-show-and-tell-<version>.tgz -R kumar-lgtm/show-and-tell
```

Release tags can't be moved or deleted, and `main` can't be force-pushed. Before
a release, `pnpm ci:local` runs the tests on Node 22 and 24, runs the toolbar in
Chromium, checks the shipped bundle against its source, scans the code with
Semgrep's pinned community rules, and checks dependencies for known
vulnerabilities. The release workflow runs the tests again on Linux before it
builds the package. Its actions are pinned to commit hashes.

## Reporting a vulnerability

Please report it privately through GitHub:
[Security → Report a vulnerability](https://github.com/kumar-lgtm/show-and-tell/security/advisories/new).
Don't open a public issue. Include the version, what you did and what happened.
This is a one-person project, so replies can take a few days.

## Supported versions

Fixes go into the latest release only.
