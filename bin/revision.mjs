#!/usr/bin/env node
// show-and-tell revision <command> … [--src <path>]: try a direction in its own
// folder, compare it, keep it or not. Local Git only (server/revisions.js).
import { parseArgs, UsageError, exitOnUsage } from './lib.mjs';
import * as revisions from '../server/revisions.js';

const USAGE = `usage: show-and-tell revision <command> [--src <path>]

  brief <name>                                                compact handoff for a Studio experiment
  rule lock --path <file>                                     protect the original file across experiments
  rule preserve "literal" --path <file>                       keep exact words or timing
  rule avoid|explore|match "brief" [--page /route] [--selector css]
  rules | unrule <id>                                         list or remove persistent project direction
  fork <name> [--from <experiment|commit>] [--lock <file>]…   new experiment in a new folder beside the project
  checkpoint <name> --message "…" [--add <new file>]…         save tracked edits, plus the new files you name
  list [name]                                                 every experiment, or one with its checkpoints
  diff <name> [other] [--stat] [--path <path>]…               against the original, or from <name> to <other>
  pick <candidate> <into> --path <path>…                      copy paths into another experiment
  approve <name> [--commit <id>]                              check it; with the id, fast-forward the original
  reject <name> [--reason "…"]                                mark it; the folder and branch stay
  restore <name> <checkpoint> <new name>                      an older checkpoint as a new experiment

  Paths are relative to the project root. Nothing is pushed, stashed, reset or deleted.`;

// Flags each command takes, and how many words may follow it.
const COMMANDS = {
  brief: { flags:[],words:[1,1] },
  rule: { flags:['path','page','selector'],words:[1,2] },
  rules: { flags:[],words:[0,0] },
  unrule: { flags:[],words:[1,1] },
  fork: { flags: ['from', 'lock'], words: [1, 1] },
  checkpoint: { flags: ['message', 'add'], words: [1, 1] },
  list: { flags: [], words: [0, 1] },
  diff: { flags: ['stat', 'path'], words: [1, 2] },
  pick: { flags: ['path'], words: [2, 2] },
  approve: { flags: ['commit'], words: [1, 1] },
  reject: { flags: ['reason'], words: [1, 1] },
  restore: { flags: [], words: [3, 3] },
};
const short = (commit) => (commit || 'missing').slice(0, 10);
const many = (value) => (value === undefined ? [] : [].concat(value));

function read(argv) {
  const { _: [command, ...words], ...flags } = parseArgs(argv, { boolean: ['stat'], repeat: ['lock', 'add', 'path'] });
  const spec = Object.hasOwn(COMMANDS, command ?? '') ? COMMANDS[command] : null;
  if (!spec) throw new UsageError(USAGE);
  // A mistyped flag must not pass silently: --locks would protect nothing.
  for (const [flag, value] of Object.entries(flags)) {
    if (flag !== 'src' && !spec.flags.includes(flag)) throw new UsageError(`revision ${command} has no --${flag}`);
    if (flag !== 'stat' && many(value).includes(true)) throw new UsageError(`--${flag} needs a value`);
  }
  if (words.length < spec.words[0] || words.length > spec.words[1]) throw new UsageError(USAGE);
  return { command, words, flags, src: flags.src ?? process.cwd() };
}

function line(r) {
  const notes = [
    r.changes && `${r.changes} unsaved`,
    r.stale && `stale: ${r.target} has moved`,
    r.brokenLocks.length && `locked files changed: ${r.brokenLocks.join(', ')}`,
  ].filter(Boolean);
  return `${r.name}  ${r.status}  ${short(r.head)}  ${r.folder || '(no folder)'}${notes.length ? `  [${notes.join('; ')}]` : ''}`;
}

function created(r) {
  console.log(`"${r.name}" is ready, from ${short(r.base)}\n  folder  ${r.folder}\n  branch  ${r.branch}`);
  if (r.locks.length) console.log(`  locked  ${r.locks.map((l) => l.path).join(', ')}`);
}

const run = {
  brief(src,[name]) {
    console.log(JSON.stringify(revisions.studioBrief(src,name)));
  },
  rule(src,[kind,body],f) {
    console.log(JSON.stringify(revisions.constrain(src,{kind,body,...f})));
  },
  rules(src) { console.log(JSON.stringify(revisions.constraints(src),null,2)); },
  unrule(src,[id]) { revisions.unconstrain(src,id); console.log('Removed '+id); },
  fork: (src, [name], f) => created(revisions.fork(src, name, { from: f.from, lock: many(f.lock) })),
  restore: (src, [name, commit, newName]) => created(revisions.restore(src, name, commit, newName)),
  checkpoint(src, [name], f) {
    const r = revisions.checkpoint(src, name, f.message, { add: many(f.add) });
    console.log(`Saved ${short(r.commit)} in "${name}"`);
    if (r.left.length) console.log(`  not saved, new files need --add: ${r.left.join(', ')}`);
    if (r.brokenLocks.length) console.log(`  approve will refuse, locked files changed: ${r.brokenLocks.join(', ')}`);
  },
  list(src, [name]) {
    if (!name) {
      const all = revisions.list(src);
      console.log(all.length ? all.map(line).join('\n') : 'No experiments yet.');
      return;
    }
    const r = revisions.show(src, name);
    console.log(line(r));
    if (r.locks.length) console.log(`  locked  ${r.locks.map((l) => l.path).join(', ')}`);
    if (r.reason) console.log(`  reason  ${r.reason}`);
    r.checkpoints.forEach((c, i) => console.log(`  ${short(c.commit)}  ${i === r.checkpoints.length - 1 ? '(start) ' : ''}${c.message}`));
  },
  diff(src, [name, other], f) {
    const r = revisions.diff(src, name, other, { stat: !!f.stat, paths: many(f.path) });
    console.log(r.text || 'No differences.');
    if (r.uncommitted.length) console.error(`Unsaved edits are not shown: ${r.uncommitted.join(', ')}`);
  },
  pick(src, [candidate, into], f) {
    const r = revisions.pick(src, candidate, into, many(f.path));
    console.log(`Saved ${short(r.commit)} in "${into}", from "${candidate}":\n  ${r.changed.join('\n  ')}`);
  },
  approve(src, [name], f) {
    const r = revisions.approve(src, name, f.commit);
    if (r.done) { console.log(`${r.target} is now at ${short(r.tip)} in ${r.original}. Nothing was pushed.`); return; }
    console.log(`"${name}" can be approved. ${r.target} would change in:\n  ${r.files.join('\n  ')}`);
    console.log(`Nothing has changed yet. To approve:\n  show-and-tell revision approve ${name} --commit ${short(r.tip)} --src "${src}"`);
  },
  reject(src, [name], f) {
    const r = revisions.reject(src, name, f.reason);
    console.log(`"${name}" is rejected. Its work is kept:\n  folder  ${r.folder || '(no folder)'}\n  branch  ${r.branch}`);
  },
};

const argv = process.argv.slice(2);
if (argv.some((a) => a === '--help' || a === '-h')) { console.log(USAGE); process.exit(0); }
try {
  const { command, words, flags, src } = read(argv);
  run[command](src, words, flags);
} catch (e) {
  if (!(e instanceof revisions.RevisionError)) exitOnUsage(e);
  console.error(`show-and-tell revision: ${e.message}`);
  process.exit(1);
}
