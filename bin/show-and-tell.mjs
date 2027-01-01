#!/usr/bin/env node
// show-and-tell — one entry point for every command.
//
//   show-and-tell start    [project dir] [--origin <dev server origin>] [--name <project>]   install + serve in one step
//   show-and-tell demo     [--port 8123]                    a sample page to try a review round on
//   show-and-tell serve    --origin <dev server origin> --name <project> [--port 55930] [--framed] [--route-key id]
//                           [--critique] [--layout-intent] [--src <dir>]
//   show-and-tell install  <project dir | file> [--port 55930] [--remove | --check]
//   show-and-tell feedback <project> list|json|wait|resolve|dismiss|reply|annotate|clear-critique [id] [text] [--all] [--src <dir>]
//   show-and-tell feedback <project> apply [id…] [--yes] | export [--format md|json] [--github | --pr <n>] [--yes]
//   show-and-tell mcp      [--project <name>] [--src <dir>]   MCP server on stdio for coding agents
//   show-and-tell servers                                    which review server runs on which port (no network needed)
//   show-and-tell copy     --src <dir> [--all] [--json] [--file <rel>]   every piece of copy in the source, by file and owner
//   show-and-tell share    --origin <dev server origin> --name <project> [--port 55940] [--tunnel] [--key <token>]
import { readFileSync } from 'node:fs';
import './needs-node.mjs';
const [cmd, ...rest] = process.argv.slice(2);
if (cmd === '--version' || cmd === '-v' || cmd === 'version') {
  console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
  process.exit(0);
}
// What to type to run this again: the printed next steps use it (lib.mjs kit).
process.env.SHOW_AND_TELL_ENTRY = process.argv[1];
const commands = { setup: './setup.mjs', studio: './studio.mjs', start: './start.mjs', open: './open.mjs', demo: './demo.mjs', serve: './serve.mjs', install: './install.mjs', feedback: './feedback.mjs', mcp: './mcp.mjs', share: './share.mjs', servers: './servers.mjs', copy: './copy.mjs', revision: './revision.mjs', direction: './direction.mjs', compare: './compare.mjs' };
const help = !cmd || cmd === '--help' || cmd === '-h' || cmd === 'help';
if (!commands[cmd]) {
  (help ? console.log : console.error)(`usage: show-and-tell <${Object.keys(commands).join('|')}> …

  setup     plan or start a local review (--check, --entry, --story, --game, --view, --origin)
  studio    select, direct, compare and approve visual revisions on a local Git project
  compare   write an offline page to compare two films or pictures to stdout
  direction project decisions, inbox, budgets and usage
  revision  fork, checkpoint, compare or approve a separate Git worktree
  start     one step: add the loader line and run the review server for the dev server that is running
  open      review a finished film, sound or picture, or a folder of them
  demo      a sample page with the toolbar on it, to try a review round
  serve     run the review server beside your dev server
            add --agent local to start, serve or demo for exact edits without a model
            add --agent codex or --agent claude for live agent edits on Send
  install   add (or --remove) the one dev-only line that loads the toolbar
  feedback  read, wait on, answer, check and close the reviewer's notes;
            apply text edits to the source; export the round (markdown, JSON, GitHub)
  mcp       the same agent tools over MCP (stdio), for Claude Code, Codex, Cursor
  share     let a remote reviewer in: key-gated proxy that injects the toolbar (--tunnel)
  servers   which review server runs on which port, read from disk (works where curl can't)
  copy      every piece of copy in the source (strings, arrays, JSX, HTML), by file and owner`);
  process.exit(help ? 0 : 2);
}
process.argv = [process.argv[0], commands[cmd], ...rest];
await import(commands[cmd]);
