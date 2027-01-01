#!/usr/bin/env node
// Read, wait on, and close the feedback left on a local dev review.
//
//   show-and-tell feedback <name> list [--all] [--agent | --sent] [--src <dir>] [--by <reviewer>]
//                                                               open feedback, grouped by page, with source pointers;
//                                                               --agent: your own critique notes and the replies to them
//                                                               --sent: only notes in the latest submitted round
//   show-and-tell feedback <name> json [--all] [--agent | --sent]   same, raw annotation objects
//   show-and-tell feedback <name> wait [--timeout 3600]        block until the reviewer chooses Inbox → Send,
//                                                               answers a question or replies to a critique note;
//                                                               then print the list
//   show-and-tell feedback <name> resolve <id>[,<id>…] [note]  done — clears a text-edit overlay live
//   show-and-tell feedback <name> dismiss <id>[,<id>…] [why]   won't do
//     --same-target   also close matching voice passages in this round and recording
//     --shot          photograph each note's target at the reviewer's viewport first (Playwright), shown in Check the fix
//     --shot-file <f> attach a PNG/JPEG you took yourself instead
//   show-and-tell feedback <name> reply <id> <question>        ask the reviewer; shows as "Questions for you"
//     --plan          say what you'll do and ask for a go-ahead; the reviewer gets Go ahead
//   show-and-tell feedback <name> shot <id> [--before|--after] [--shot-file <f>]
//                                                               photograph a note's target now (before: open notes; after: closed)
//   show-and-tell feedback <name> check <id> --before [--goal "<goal>"]… [--human] [--plan-with claude|codex]
//                                                               before you edit: fix the goals and record the page
//   show-and-tell feedback <name> check <id>[,<id>…]            after you edit: did it do what the note asks, and nothing else?
//                                                               exit 0 passed, 1 failed, 4 needs the reviewer's eye
//   show-and-tell feedback <name> annotate <page url> <comment> [--selector <css>] [--severity blocking|important|suggestion] [--replace] [--create]
//                                       [--suggest-text "<new text>" | --suggest-tweak "<property>=<value>"]
//                                                               leave the agent's own note on a page (needs serve --critique to show),
//                                                               optionally with a change the reviewer can preview and accept
//   show-and-tell feedback <name> clear-critique               delete every agent note on the project
//   show-and-tell feedback <name> apply [id…] [--sent] [--yes]          write text edits that match the source exactly once;
//                                                               dry run (a diff per note) unless --yes
//   show-and-tell feedback <name> export [--format md|json]    the round as a document, to stdout
//   show-and-tell feedback <name> export --github [--repo o/r] [--label x] [--yes]   one GitHub issue (dry run without --yes)
//   show-and-tell feedback <name> export --pr <n> [--repo o/r] [--yes]              one PR review with line comments
//
// Works on the store directly (server/agent.js), so the review server does not
// have to be running. When it is, the toolbar picks changes up within ~3s.
// Every command refuses a project name with no store (and lists the ones that
// exist) rather than reporting "no feedback" for a typo; `annotate --create`
// is the one way to start a store from here.
import { resolve } from 'node:path';
import { srcArg } from './lib.mjs';
import { flags, positiveNumber, UsageError, assertSlug, STORE } from './lib.mjs';
import { openProject, unknownProject, projects, isOpen, SEVERITIES } from '../server/agent.js';
import { defaultName, projectRoot } from '../server/project-name.js';
import { knownIdentity, isClaimed } from '../server/review-identity.js';
import { createChecker, renderVerdict, renderRecord } from '../server/check.js';
import { provider } from '../server/providers.js';
import { applyEdits, renderApply } from '../server/apply.js';
import { printable, visible, visibleJson } from '../server/format.js';
import { exportMarkdown, exportJson, githubIssue, githubPrReview } from '../server/export.js';

const USAGE = [
  'usage: show-and-tell feedback <name> list|json [--all] [--agent | --sent] [--src <dir>] [--by <reviewer>]',
  '       show-and-tell feedback <name> wait [--timeout <seconds>]',
  '       show-and-tell feedback <name> resolve|dismiss|acknowledge <id>[,<id>…] [text] [--same-target] [--shot | --shot-file <png|jpg>] [--anyway]',
  '       show-and-tell feedback <name> reply <id> <question> [--plan]',
  '       show-and-tell feedback <name> shot <id> [--before | --after] [--shot-file <png|jpg>]',
  '       show-and-tell feedback <name> check <id> --before [--goal "[mobile:|desktop:|both:] <measurement> <op> [value]"]… [--human] [--plan-with claude|codex]',
  '       show-and-tell feedback <name> check <id>[,<id>…]',
  `       show-and-tell feedback <name> annotate <page url> "<comment>" [--selector <css>] [--severity ${SEVERITIES.join('|')}] [--replace] [--create]`,
  '                                           [--suggest-text "<new text>" | --suggest-tweak "<property>=<value>"]',
  '       show-and-tell feedback <name> clear-critique',
  '       show-and-tell feedback <name> apply [id…] [--sent] [--yes] [--include-code <id,…>] [--include-shared <id@code,…>] [--src <dir>]',
  '       show-and-tell feedback <name> export [--format md|json] [--all] [--github | --pr <n>] [--repo owner/name] [--label x] [--yes]',
].join('\n');
const COMMANDS = new Set(['list', 'json', 'wait', 'resolve', 'dismiss', 'reply', 'acknowledge', 'shot', 'check', 'annotate', 'clear-critique', 'apply', 'export']);

const usage = (why) => new UsageError(why ? `${why}\n${USAGE}` : USAGE);
// Notes hold whatever a visitor of a share typed. Everything this command prints goes
// through here, so no note can move the cursor and redraw a diff somebody is reading.
for (const to of ['log', 'error']) { const print = console[to].bind(console); console[to] = (...a) => print(...a.map((v) => (typeof v === 'string' ? visible(v) : v))); }

if (process.argv.slice(2).some((a) => a === '--help' || a === '-h')) { console.log(USAGE); process.exit(0); }

// Switches never take a value, so `--yes abc` keeps abc as a positional.
const args = flags({ boolean: ['all', 'sent', 'replace', 'yes', 'github', 'agent', 'create', 'same-target', 'shot', 'plan', 'before', 'after', 'anyway', 'human'], repeat: ['goal'], value: ['by', 'create', 'format', 'include-code', 'include-shared', 'label', 'plan-with', 'pr', 'replace', 'repo', 'severity', 'shot-file', 'src', 'suggest-text', 'suggest-tweak', 'timeout', 'title', 'selector'] });
// In a project's own folder the name can be left out: `feedback wait`,
// `feedback resolve <id> "…"`. It is the name `start` and `install` give the
// project, used only when notes exist under it. A folder that was never given one
// falls back to its default name, unless that belongs to another copy.
let positionals = args._;
if (!positionals.length || COMMANDS.has(positionals[0])) {
  try {
    const root = projectRoot(process.cwd()), base = defaultName(root);
    const here = knownIdentity(root) || (isClaimed(base) ? null : base);
    const named = positionals.length ? openProject(positionals[0]).exists() : false; // a project really called "list" keeps its name
    if (!named && here && openProject(here).exists()) {
      positionals = [here, ...positionals];
      // Said every time: the store is keyed by name alone, so a stale or same-named project would otherwise be used silently.
      console.error(`(project "${here}", from this folder)`);
    }
  } catch { /* no name to infer: the usage error below says what is missing */ }
}
const [rawName, cmd = 'list', id, ...rest] = positionals;

try {
  if (rawName === undefined || COMMANDS.has(rawName) && !openProject(rawName).exists()) {
    let known = [];
    try { known = projects(); } catch {}
    throw usage(`feedback needs a project name${known.length ? ` (${known.join(', ')})` : ''}, or run it in a project folder that has notes.`);
  }
  assertSlug(rawName);
  if (!COMMANDS.has(cmd)) throw usage(`unknown command "${cmd}".`);
  srcArg(args.src);
  const timeout = cmd === 'wait' ? positiveNumber(args.timeout, 'timeout', 3600) : undefined;

  const p = openProject(rawName, { src: args.src });
  if (!p.exists() && !(cmd === 'annotate' && args.create)) {
    throw new UsageError(unknownProject(p.name) + (cmd === 'annotate' ? ' Or pass --create to start it from here.' : ''));
  }
  if (args.sent && (args.agent || !['list', 'json', 'apply'].includes(cmd))) throw usage('--sent is for list, json or apply of reviewer notes.');
  const filter = { all: !!args.all, sent: !!args.sent, ...(typeof args.by === 'string' ? { reviewer: args.by } : {}) };

  if (cmd === 'list' || cmd === 'json') {
    // --agent: your own critique notes, with what the reviewer said back.
    const list = args.agent ? p.critique(filter) : p.read(filter);
    if (cmd === 'json') console.log(visibleJson(JSON.stringify(list, null, 2)));
    else if (args.agent && !list.length) console.log(`No ${filter.all ? '' : 'open '}critique notes on "${p.name}".`);
    else console.log(p.render(list, filter));
    process.exit(0);
  }

  if (cmd === 'wait') {
    console.log(`Waiting on "${p.name}" — open Inbox and press Send, or answer a question.`);
    const r = await p.wait({ timeout });
    if (r.reason === 'timeout') { console.log('Timed out with nothing new.'); process.exit(3); }
    if (r.reason === 'round') {
      console.log('Reviewer sent the round.\n');
      console.log(p.render(r.list));
    } else {
      // The answers are the news: show those notes first, not buried under the whole round.
      const answered = new Set(r.answered);
      const hit = r.list.filter((a) => answered.has(a.id));
      console.log(`Reviewer answered ${r.answered.length} question(s): ${r.answered.join(', ')}\n`);
      if (hit.length) console.log(p.render(hit));
      const rest = r.list.length - hit.length;
      if (rest > 0) console.log(`\n${rest} other open note(s). \`feedback ${p.name} list --sent\` shows them.`);
    }
    if (r.critique?.length) console.log(`\n# Replies to your critique\n${p.render(r.critique)}`);
    process.exit(0);
  }

  const shotFile = args['shot-file'];
  if (shotFile === true) throw usage('--shot-file needs the path of a PNG or JPEG.');
  const wantsShot = !!args.shot || typeof shotFile === 'string';
  if (args.shot && typeof shotFile === 'string') throw usage('pass --shot or --shot-file, not both.');
  if (args.before && args.after) throw usage('pass --before or --after, not both.');
  const shotLine = (sh) => sh ? ` · ${sh.kind} shot ${sh.width}×${sh.height}${Number.isFinite(sh.time) ? (sh.untimed ? ` with the page's timeline at ${sh.time.toFixed(2)} s (this note has no time)` : ` at ${sh.time.toFixed(2)} s`) : ''}${sh.unsettled ? ' (a video was still loading: look at the picture)' : ''}${sh.found === false ? ' (target not found: whole viewport)' : ''}` : '';

  if (cmd === 'shot') {
    if (!id) throw usage('shot needs a note id.');
    if (args.shot) throw usage('shot takes a picture already; --shot-file attaches your own instead.');
    const kind = args.before ? 'before' : args.after ? 'after' : undefined;
    const meta = await p.takeShot(id, { kind, ...(typeof shotFile === 'string' ? { file: shotFile } : {}) });
    const view = await p.attachShot(id, meta);
    console.log(`shot → ${view.id} (${view.status})${shotLine(meta)}`);
    process.exit(0);
  }

  const checker = createChecker(p);
  if (cmd === 'check') {
    const goals = [].concat(args.goal || []), ids = p.expandIds(id);
    if (!ids.length) throw usage('check needs a note id.');
    if (goals.some((g) => typeof g !== 'string')) throw usage('--goal needs a goal, e.g. --goal "fontSize larger".');
    if (!args.before && (goals.length || args.human || args['plan-with'] !== undefined)) throw usage('goals are set with --before, not after the edit.');
    // Each note starts from the page as it is when you begin on it. Recorded together, the first fix would look like damage to the rest.
    if (args.before && ids.length > 1) throw usage('record one note at a time, right before you edit for it.');
    if (args.before) {
      console.log(renderRecord(await checker.before(ids[0], { goals, human: !!args.human, planner: args['plan-with'] === undefined ? undefined : provider(args['plan-with']).plan })));
      process.exit(0);
    }
    let worst = 0;
    for (const one of ids) {
      try { const r = await checker.after(one); console.log(renderVerdict(r)); worst = Math.max(worst, { passed: 0, unavailable: 1, failed: 2 }[r.status]); }
      catch (e) { worst = 2; console.error(`check → ${one}: ${e.message}`); }
    }
    process.exit([0, 4, 1][worst]);
  }

  if (['resolve', 'dismiss', 'reply', 'acknowledge'].includes(cmd)) {
    if (!id) throw usage(`${cmd} needs a note id.`);
    if (args.plan && cmd !== 'reply') throw usage('--plan is for reply.');
    if (wantsShot && !['resolve', 'dismiss'].includes(cmd)) throw usage(`--shot is for resolve and dismiss; \`feedback ${p.name} shot <id>\` takes one on its own.`);
    const ids = p.expandIds(id, { sameTarget: !!args['same-target'] });
    if (cmd === 'reply' && ids.length > 1) throw usage('reply takes one note id.');
    let failed = 0;
    for (const one of ids) {
      try {
        // A note recorded with `check` is looked at once more and closed with the result, which has both pictures already.
        const checked = cmd === 'resolve' && await checker.finish(one, rest.join(' '), { anyway: !!args.anyway });
        if (checked?.view) {
          console.log(`${renderVerdict(checked.result)}\n${checked.line}`);
          if (isOpen(checked.view) && ids.length > 1) { console.log(`The other ${ids.length - 1} at that target stay open with it.`); break; }
          continue;
        }
        // The proof first: a note is not closed on a picture that failed.
        const shot = wantsShot ? await p.takeShot(one, { kind: 'after', ...(typeof shotFile === 'string' ? { file: shotFile } : {}) }) : null;
        const view = await p.act(cmd, one, checked?.anyway ?? rest.join(' '), { plan: !!args.plan, shot });
        if (!isOpen(view)) checker.drop(one);
        console.log(`${cmd} → ${view.id} (${view.status})${view.resolution ? `: ${view.resolution}` : ''}${shotLine(shot)}${args.plan ? ' · plan: the reviewer gets Go ahead' : ''}`);
      } catch (e) {
        failed++; console.error(`${cmd} → ${one}: ${e.message}`);
        if (cmd === 'resolve' && args['same-target']) break; // the rest were only closed because this one is done
      }
    }
    process.exit(failed ? 1 : 0);
  }

  if (cmd === 'annotate') {
    const comment = rest.join(' ').trim();
    if (!id || !comment) throw usage('annotate needs a page URL and a comment.');
    const item = { comment, ...(typeof args.selector === 'string' ? { selector: args.selector } : {}), ...(typeof args.severity === 'string' ? { severity: args.severity } : {}) };
    // A suggested fix (show-and-tell.pen 9.2). The text's `from` is the target's
    // current text, which only the reviewer's browser can read, so it is left out.
    if (args['suggest-text'] !== undefined && args['suggest-tweak'] !== undefined) throw usage('pass --suggest-text or --suggest-tweak, not both.');
    if (args['suggest-text'] !== undefined) {
      if (typeof args['suggest-text'] !== 'string') throw usage('--suggest-text needs the new text.');
      item.suggestion = { kind: 'text', to: args['suggest-text'] };
    }
    if (args['suggest-tweak'] !== undefined) {
      const m = /^\s*([a-zA-Z-]+)\s*=\s*(.+)$/.exec(typeof args['suggest-tweak'] === 'string' ? args['suggest-tweak'] : '');
      if (!m) throw usage('--suggest-tweak takes "<property>=<value>", e.g. "min-height=44px".');
      item.suggestion = { kind: 'tweak', property: m[1], to: m[2].trim() };
    }
    const r = await p.annotate(id, [item], { replace: !!args.replace, create: !!args.create });
    for (const a of r.annotations) console.log(`annotate → ${a.id} on ${r.url}${a.selector ? ` at ${a.selector}` : ' (page-level)'}${a.severity ? ` · ${a.severity}` : ''}${a.suggestion ? ` · suggests a ${a.suggestion.kind} change` : ''}`);
    console.log('Shows in the page as a critique marker when the review server runs with --critique.');
    process.exit(0);
  }

  if (cmd === 'clear-critique') {
    const n = await p.clearCritique();
    console.log(`clear-critique → removed ${n} agent note(s) from "${p.name}"`);
    process.exit(0);
  }

  if (cmd === 'apply') {
    const idList = (v) => (typeof v === 'string' ? v.split(',').map((x) => x.trim()).filter(Boolean) : []);
    const ids = [id, ...rest].filter(Boolean);
    const result = await applyEdits(p, { ids, sent: !!args.sent, yes: !!args.yes, includeCode: idList(args['include-code']), includeShared: idList(args['include-shared']) });
    console.log(renderApply(result, { yes: !!args.yes }));
    process.exit(result.results.some((r) => r.status === 'failed') ? 1 : 0);
  }

  if (cmd === 'export') {
    const format = args.format === undefined ? 'md' : args.format;
    // Exit 1, not 2: kept as it was before usage errors had their own code.
    if (format !== 'md' && format !== 'json') throw new Error(`--format must be md or json, got "${format === true ? '' : format}".`);
    const list = p.items(filter);
    const opts = { ...filter, repo: args.repo, label: args.label, title: typeof args.title === 'string' ? args.title : undefined, yes: !!args.yes };
    if (args.pr !== undefined) process.stdout.write(printable(githubPrReview(p, list, { ...opts, pr: args.pr })) + '\n');
    else if (args.github) process.stdout.write(printable(githubIssue(p, list, opts)) + '\n');
    else if (format === 'json') console.log(visibleJson(exportJson(p, list)));
    else process.stdout.write(printable(exportMarkdown(p, list, filter)));
    process.exit(0);
  }
} catch (e) {
  // A sandboxed shell (a coding agent's) often mounts the home folder read-only.
  // SQLite then answers a plain `list` with "attempt to write a readonly
  // database", which says nothing about what to do.
  const inStore = typeof e?.path === 'string' && resolve(e.path).startsWith(resolve(STORE));
  if (/readonly database|unable to open database|SQLITE_READONLY|SQLITE_CANTOPEN/i.test(String(e?.message)) || (['EROFS', 'EPERM', 'EACCES'].includes(e?.code) && inStore)) {
    console.error(`The notes store (${STORE}) can't be written from this shell, and even reading it needs write access (SQLite keeps a journal beside it).\nIf this shell is sandboxed, run the same command outside the sandbox.`);
    process.exit(1);
  }
  console.error(e.message);
  process.exit(e instanceof UsageError ? 2 : 1);
}
