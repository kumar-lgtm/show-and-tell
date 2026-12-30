# Revisions: try a direction without touching the original

Each experiment is a Git branch, `revision/<name>`, in its own folder beside
your project. Edit it, review it, compare it, then keep it or not. Everything is
local: nothing is pushed, stashed, reset or deleted.

```sh
show-and-tell revision <command> … --src <path to your project>
```

`--src` can be the original or any experiment's folder. Without it, the current
folder is used. File paths are always relative to the root of the Git project.

## A round

```sh
# 1. Start two directions from the original. Lock what must not change.
show-and-tell revision fork bold --lock brand/logo.svg --src ~/work/site
show-and-tell revision fork calm --lock brand/logo.svg --src ~/work/site

# 2. Edit in ~/work/site-bold and ~/work/site-calm. Save as you go.
show-and-tell revision checkpoint bold --message "Bigger type" --src ~/work/site
show-and-tell revision checkpoint bold --message "New hero" --add art/hero.svg --src ~/work/site

# 3. Look at them.
show-and-tell revision list --src ~/work/site
show-and-tell revision diff bold --stat --src ~/work/site
show-and-tell revision diff bold calm --path style.css --src ~/work/site

# 4. Take one part of bold into calm.
show-and-tell revision pick bold calm --path art --path style.css --src ~/work/site

# 5. Check, then approve with the id it prints.
show-and-tell revision approve calm --src ~/work/site
show-and-tell revision approve calm --commit 1a2b3c4d5e --src ~/work/site
show-and-tell revision reject bold --reason "Too loud" --src ~/work/site
```

To go back, list the checkpoints and open one as a new experiment:

```sh
show-and-tell revision list bold --src ~/work/site
show-and-tell revision restore bold 9f8e7d6c5b bold-early --src ~/work/site
```

## Review an experiment with the toolbar

The new folder has tracked files only. Install its packages there, and copy any
`.env` it needs yourself. Run its dev server on its own port, then point Show
and tell at the new folder:

```sh
cd ~/work/site-bold && pnpm install && pnpm dev --port 5174
show-and-tell start ~/work/site-bold --origin http://localhost:5174 --name site-bold
```

With the loader or a plugin already in place, use `serve`:

```sh
show-and-tell serve --origin http://localhost:5174 --name site-bold \
  --port 55931 --src ~/work/site-bold
```

**Always give each experiment its own `--name`.** The default name comes from
`package.json`, which is the same in every copy, so their notes would mix.
Stop Show and tell on the original before you approve: approving can replace the
file that holds the loader line.

## What each command does and refuses

| Command | What it does | It refuses when |
|---|---|---|
| `fork` | New branch and folder, from the original or `--from` | The original or the source has unsaved work |
| `checkpoint` | Commits tracked edits, plus each new file named with `--add` | A new file looks like a secret, or was staged but not named |
| `pick` | Copies paths (removals too) into another experiment, as a checkpoint | Either has unsaved work, or a path is locked |
| `approve` | Checks only. With `--commit`, fast-forwards the original | See below |
| `reject` | Marks it. Branch, folder and unsaved edits stay | It is already approved or rejected |
| `restore` | Opens an older checkpoint as a new experiment | The id is not in that experiment's history |

`--from` takes an experiment, a tag or a commit. `approve` needs all of these to be true:

- the original's branch is exactly where it was when the experiment started;
- the original and the experiment have no unsaved or untracked files;
- the id is the experiment's latest checkpoint;
- every locked file is identical to how it was when it was locked;
- no added file looks like a secret or lands on a file Git ignores.

**When the original has moved on**, the experiment is marked stale and stays as
it is. Fork the original again and `pick` what you want into the new one.

**Locks** are set at `fork` and carried by `fork --from <experiment>` and
`restore`. `pick` and `approve` enforce them. `checkpoint` saves the work anyway
and warns you. A fork from a bare commit id carries no locks.

## Limits

- Secrets are recognised by file name (`.env`, `*.pem`, `id_rsa` and similar),
  not by content. A key pasted into a tracked file is not noticed.
- Your Git hooks run as usual, and can do things this tool does not.
- If a hook stops a `pick`, the picked files stay staged in that experiment.
- Submodules are not filled in, and sparse checkouts are refused. Git LFS may
  download files when a folder is made.
- Folders are never removed for you. When you are sure, use
  `git worktree remove <folder>`; the branch keeps the checkpoints.

The code is `server/revisions.js` and `bin/revision.mjs`. The records are JSON
files in `.git/show-and-tell/revisions/`. To run the tests:

```sh
node --test --no-warnings test/revisions.test.mjs
```

## Keep creative direction between rounds

Run from the original Git project. These rules live in the shared Git
directory, outside commits. They apply to existing and future experiments.

```sh
show-and-tell revision rule lock --path brand/logo.svg
show-and-tell revision rule preserve "Free for 14 days" --path index.html
show-and-tell revision rule preserve 'data-duration="3.5"' --path index.html
show-and-tell revision rule avoid "Do not add parallax"
show-and-tell revision rule match "Follow the title typography" --page / --selector "#subtitle"
show-and-tell revision rule explore "Try a quieter opening" --page /intro
show-and-tell revision rules
show-and-tell revision unrule <id>
```

Lock pins the original Git file and mode. Preserve checks for one exact
literal with word boundaries in a tracked UTF-8 file up to 4 MiB. Include
markup or units for precision. These checks run on the resulting source at
pick and approval, even for older experiments. A preserved string can move.
It does not guarantee visibility or an unchanged rendered frame. With hard
rules installed, live Send edits require an open revision worktree. Checkpoints
can still hold unfinished work. Manual writes and other Git commands stay
under your control.

Avoid, match and explore are guidance for the worker. Omit both page and
selector for project-wide advice. The brief includes up to six matching
items, most specific first. Page and element path are exact comparisons.
Use non-sensitive wording. Relevant direction can be sent to the configured
provider. Exact edits stay local and require review when rules apply.
