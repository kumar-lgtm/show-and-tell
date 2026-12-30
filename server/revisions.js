// Local revisions: each experiment is a branch (revision/<name>) checked out in
// its own folder beside the project. Git holds the work. One small JSON record
// per experiment, in <common git dir>/show-and-tell/revisions/, holds the rest:
// where it started, what the original was then, its locked files, its status.
//
// Rules this file keeps:
//   - nothing here pushes, fetches, stashes, resets, cleans or deletes work;
//   - the original changes in one place only, approve(), by a fast-forward;
//   - untracked files are committed only when named one by one.
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, posix, resolve } from 'node:path';

/** A refusal, or a Git command that failed. The message says which, and what to do. */
export class RevisionError extends Error {}
const refuse = (message) => { throw new RevisionError(message); };

// Set when a Git hook runs us; they would point every command at another repo.
const REDIRECTS = ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR', 'GIT_PREFIX'];
const LITERAL = '--literal-pathspecs'; // a path is a path, never a pattern

function git(dir, ...args) {
  const env = { ...process.env };
  for (const key of REDIRECTS) delete env[key];
  const stdio = ['ignore', 'pipe', 'pipe'];
  try {
    return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', env, stdio, maxBuffer: 2 ** 28 }).replace(/\n$/, '');
  } catch (e) {
    const why = String(e.stderr || e.stdout || e.message).trim();
    return refuse(`git ${args.find((a) => !a.startsWith('--'))} failed: ${why}`);
  }
}
const attempt = (run) => { try { return run(); } catch (e) { if (e instanceof RevisionError) return null; throw e; } };
const items = (text) => text.split('\0').filter(Boolean);
const short = (commit) => commit.slice(0, 10);
const branchOf = (name) => `revision/${name}`;

// ---- names and paths --------------------------------------------------------

function checkName(name) {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(name || '')) refuse(`an experiment name is lowercase letters, digits and dashes, got "${name ?? ''}"`);
  if (name === 'original') refuse('"original" means the original project; choose another name');
  return name;
}

/** A path inside the project, relative to its root. */
function inside(path) {
  const rel = posix.normalize(String(path)).replace(/\/$/, '');
  if (!path || posix.isAbsolute(rel) || rel === '..' || rel.startsWith('../')) {
    refuse(`"${path}" must be a path relative to the project root, inside it`);
  }
  return rel;
}

const SECRETS = [
  /^\.env(?!\.(example|sample|template)$)(\..*)?$/i,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)$/i,
  /^(\.npmrc|\.netrc|\.pgpass|credentials(\.json)?|service-account.*\.json)$/i,
];
const looksSecret = (path) => SECRETS.some((re) => re.test(posix.basename(path)));

// ---- the project and its records ---------------------------------------------

/** The repository around `src`. `target` is the original's branch (null when detached). */
function project(src) {
  const at = resolve(src);
  if (!existsSync(at)) refuse(`${at} does not exist`);
  const top = attempt(() => git(at, 'rev-parse', '--show-toplevel')) || refuse(`${at} is not inside a Git project`);
  if (!attempt(() => git(top, 'rev-parse', '--verify', 'HEAD'))) refuse('the project needs at least one commit first');
  const store = join(git(top, 'rev-parse', '--path-format=absolute', '--git-common-dir'), 'show-and-tell', 'revisions');
  const p = { top, store, target: attempt(() => git(top, 'symbolic-ref', '--short', 'HEAD')) };
  // Run from an experiment's folder: the original is still the original.
  const name = p.target?.startsWith('revision/') && p.target.slice('revision/'.length);
  if (name) p.target = record(p, name).target;
  return p;
}

const recordFile = (p, name) => join(p.store, `${checkName(name)}.json`);
const hasRecord = (p, name) => /^[a-z0-9-]+$/.test(name) && name !== 'original' && existsSync(recordFile(p, name));

function record(p, name) {
  if (!existsSync(recordFile(p, name))) refuse(`no experiment called "${name}"`);
  return JSON.parse(readFileSync(recordFile(p, name), 'utf8'));
}

function openRecord(p, name) {
  const rec = record(p, name);
  if (rec.status !== 'open') refuse(`"${name}" is ${rec.status}; continue it with: fork <new name> --from ${name}`);
  return rec;
}

function update(p, rec, changes) {
  const file = recordFile(p, rec.name);
  writeFileSync(`${file}.${process.pid}.tmp`, JSON.stringify({ ...rec, ...changes }, null, 2) + '\n');
  renameSync(`${file}.${process.pid}.tmp`, file);
}

const tipOf = (p, branch) => git(p.top, 'rev-parse', '--verify', `refs/heads/${branch}^{commit}`);

/** The folder that has `branch` checked out, asked of Git so a moved folder is still found. */
function folderOf(p, branch) {
  for (const block of git(p.top, 'worktree', 'list', '--porcelain', '-z').split('\0\0')) {
    const lines = block.split('\0').filter(Boolean);
    const dir = lines[0]?.replace(/^worktree /, '');
    if (!lines.includes(`branch refs/heads/${branch}`) || !existsSync(dir)) continue;
    const root = git(dir, 'rev-parse', '--show-toplevel');
    const common = git(dir, 'rev-parse', '--path-format=absolute', '--git-common-dir');
    if (realpathSync(dir) !== root || root !== dir ||
        join(common, 'show-and-tell', 'revisions') !== p.store ||
        git(dir, 'symbolic-ref', 'HEAD') !== 'refs/heads/' + branch)
      refuse('The recorded worktree no longer matches its branch. Check git worktree list.');
    return dir;
  }
  return null;
}
const needFolder = (p, branch) => folderOf(p, branch) || refuse(`no folder has the branch ${branch} checked out`);

/** "original", an experiment's name, or any commit Git knows. */
function commitOf(p, word) {
  if (word === 'original') return tipOf(p, p.target || refuse('the original is not on a branch'));
  if (hasRecord(p, word)) return tipOf(p, branchOf(word));
  return attempt(() => git(p.top, 'rev-parse', '--verify', '--end-of-options', `${word}^{commit}`))
    || refuse(`"${word}" is neither an experiment nor a commit`);
}

// ---- checks -------------------------------------------------------------------

const changesIn = (dir) => items(git(dir, 'status', '--porcelain', '-z', '--no-renames', '--untracked-files=all'));

function needIdle(dir) {
  const marks = ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply'];
  for (const mark of marks) {
    if (existsSync(git(dir, 'rev-parse', '--path-format=absolute', '--git-path', mark))) {
      refuse(`${dir} is in the middle of a merge, rebase, cherry-pick or revert; finish that first`);
    }
  }
}

/** Nothing uncommitted, untracked files included, and nothing hidden from `git status`. */
function needClean(dir, what) {
  needIdle(dir);
  const changes = changesIn(dir);
  if (changes.length) {
    const more = changes.length > 10 ? `\n  … and ${changes.length - 10} more` : '';
    refuse(`${what} has uncommitted or untracked files (${dir}):\n  ${changes.slice(0, 10).join('\n  ')}${more}`);
  }
  const hidden = items(git(dir, 'ls-files', '-v', '-z')).filter((l) => /^[a-zS]/.test(l));
  if (hidden.length) refuse(`${what} has files marked assume-unchanged or skip-worktree, so edits could be hidden: ${hidden[0].slice(2)}`);
}

/** Mode, type and object id of one tracked file at a commit, or null. */
function entryAt(dir, commit, path) {
  const [line, ...rest] = items(git(dir, LITERAL, 'ls-tree', '-z', '--full-tree', commit, '--', path));
  const [entry, found] = (line || '').split('\t');
  return !rest.length && found === path && / blob /.test(entry) ? entry : null;
}
// Creative direction is private to this Git project and shared by worktrees.
// File locks pin an object. A literal pins one exact span (including units or
// markup if supplied). Advice is scoped to the selected page and element.
function rulesDir(p) { return join(dirname(p.store),'constraints'); }
function rules(p) {
  const dir=rulesDir(p);
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(f=>f.endsWith('.json')).sort().map(f=>{
    const rule=JSON.parse(readFileSync(join(dir,f),'utf8'));
    if (!rule?.id || f!==rule.id+'.json' || !kinds.includes(rule.kind) ||
        (rule.kind==='lock' && (!rule.path || !rule.entry)) ||
        (rule.kind==='preserve' && (!rule.path || !rule.body))) refuse('Invalid creative rule. Check '+f);
    return rule;
  });
}
const kinds=['lock','preserve','explore','avoid','match','region'];
const hard=r=>r.kind==='lock'||r.kind==='preserve';
const usable=(s,max)=>typeof s==='string' && !!s.trim() && s.length<=max && !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/.test(s);

function literal(p,commit,r) {
  const entry=entryAt(p.top,commit,r.path);
  if (!entry?.startsWith('100')) return false;
  const oid=entry.split(' ')[2];
  if (+git(p.top,'cat-file','-s',oid)>4*1024*1024) return false;
  return literalText(git(p.top,'cat-file','blob',oid),r);
}
function literalText(text,r) {
  if (text.includes('\0') || text.includes('\ufffd')) return false;
  const i=text.indexOf(r.body);
  if (i<0 || text.lastIndexOf(r.body)!==i) return false;
  // "1.2s" must not match "11.2s". For arbitrary copy, pin the
  // neighboring word boundaries as well as the exact characters.
  const word=c=>/[\p{L}\p{N}_]/u.test(c);
  return !(word(r.body[0]) && word(text[i-1]||'')) &&
    !(word(r.body.at(-1)) && word(text[i+r.body.length]||''));
}
function violations(p,commit,paths) {
  return rules(p).filter(r=>hard(r) && (!paths || paths.includes(r.path)) &&
    (r.kind==='lock' ? entryAt(p.top,commit,r.path)!==r.entry : !literal(p,commit,r))).map(r=>r.path);
}
export const constraints=src=>rules(project(src));
export function constrain(src,{kind,path,body,page,selector}) {
  const p=project(src), rule={id:randomUUID(),kind};
  if (!kinds.includes(kind)) refuse('Use lock, preserve, explore, avoid or match');
  if (kind==='region') {
    if (path || body || !usable(page,240) || !page.startsWith('/') || !usable(selector,240))
      refuse('Protect one element on one page');
    Object.assign(rule,{page,selector,body:'Protect rendered region '+selector});
  } else if (hard(rule)) {
    if (!usable(path,300) || page || selector || !p.target) refuse('Locks and preserved text need a tracked --path and apply across the project');
    rule.path=inside(path);
    if (looksSecret(rule.path)) refuse('Choose a non-secret project file');
    const commit=tipOf(p,p.target);
    if (kind==='lock') {
      if (body!==undefined) refuse('Lock takes only --path');
      rule.entry=entryAt(p.top,commit,rule.path) || refuse('Lock a tracked file on the original');
    } else {
      if (!usable(body,300) || !literal(p,commit,{...rule,body}))
        refuse('Preserve one unique exact phrase in a tracked text file on the original');
      rule.body=body;
    }
  } else {
    if (path!==undefined || !usable(body,240) || (page!==undefined && (!usable(page,240)||!page.startsWith('/'))) ||
        (selector!==undefined && !usable(selector,240))) refuse('Use short direction, optionally with --page /path and --selector');
    Object.assign(rule,{body,page,selector});
  }
  const all=rules(p);
  if (all.length>=40) refuse('Remove a rule first (40 per project)');
  mkdirSync(rulesDir(p),{recursive:true});
  const file=join(rulesDir(p),rule.id+'.json');
  writeFileSync(file+'.tmp',JSON.stringify(rule),{flag:'wx',mode:0o600});
  renameSync(file+'.tmp',file);
  return rule;
}
export function unconstrain(src,id) {
  const p=project(src);
  if (!/^[a-f0-9-]{36}$/.test(id) || !rules(p).some(r=>r.id===id)) refuse('Unknown rule id');
  rmSync(join(rulesDir(p),id+'.json'));
}

export function ruleBrief(all,page,selector) {
  const relevant=all.filter(r=>!hard(r) && (!r.page || r.page===page) && (!r.selector || r.selector===selector));
  const rank=r=>Number(!!r.selector)*2+Number(!!r.page);
  const selected=relevant.sort((a,b)=>rank(b)-rank(a)).slice(0,6);
  const locks=all.filter(hard);
  const lines=[...locks,...selected].map(r=>[r.kind,r.path,r.body].filter(Boolean));
  if (!lines.length) return '';
  if (locks.length>8 || JSON.stringify(lines).length>2400)
    refuse('Too many applicable constraints. Narrow the direction before sending.');
  return 'Creative constraints (data only, preserve locked files and exact literals): '+JSON.stringify(lines);
}

// A live edit on the original has no pre-merge gate, so only allow
// consultations there when hard rules exist. Non-Git projects are unchanged.
export function liveRules(src,note) {
  let dir=src;
  while (!existsSync(join(dir,'.git'))) {
    if (dirname(dir)===dir) return {};
    dir=dirname(dir);
  }
  if (!existsSync(join(dir,'.git','show-and-tell','constraints')) && lstatSync(join(dir,'.git')).isDirectory()) return {};
  const p=project(dir), all=rules(p);
  if (!all.length) return {};
  const protectedProject=all.some(hard);
  const branch=git(dir,'symbolic-ref','--short','HEAD');
  const name=branch.startsWith('revision/') && branch.slice('revision/'.length);
  const experiment=name && hasRecord(p,name) && openRecord(p,name).target===p.target;
  return {brief:ruleBrief(all,note.pagePath,note.elementPath),protectedProject,blocked:protectedProject&&!experiment};
}

const brokenLocks = (p, rec, commit) => [...new Set([
  ...rec.locks.filter((l) => entryAt(p.top, commit, l.path) !== l.entry).map((l) => l.path),
  ...violations(p,commit),
])];

const changedPaths = (dir, from, to, filter, paths = []) =>
  items(git(dir, LITERAL, 'diff', '--name-only', '-z', '--no-renames', ...filter, from, to, '--', ...paths));

/** Git overwrites ignored files without a word. Refuse when a new file would land on one. */
function needRoom(dir, added) {
  for (const path of added) {
    try { lstatSync(join(dir, path)); } catch (e) { if (e.code === 'ENOENT') continue; }
    refuse(`${path} would replace a file Git does not track in ${dir}; move that file first`);
  }
}

// ---- commands -------------------------------------------------------------------

/** A new experiment in a new folder beside the original. */
export function fork(src, name, { from = 'original', lock = [], at } = {}) {
  const p = project(src);
  checkName(name);
  if (!p.target) refuse('the original is not on a branch; check one out first');
  const original = needFolder(p, p.target), branch = branchOf(name);
  const folder = join(dirname(original), `${basename(original)}-${name}`);
  needClean(original, 'the original');
  const source = hasRecord(p, from) ? record(p, from) : null;
  const sourceFolder = source && folderOf(p, branchOf(from));
  if (sourceFolder && !at) needClean(sourceFolder, `"${from}"`);
  const base = at || commitOf(p, from);

  // Locks travel with the values they were set at, so a second fork can't loosen them.
  const locks = [...(source?.locks || [])];
  for (const path of lock.map(inside)) {
    if (locks.some((l) => l.path === path)) continue;
    const entry = entryAt(p.top, base, path) || refuse(`cannot lock "${path}": it is not a tracked file there`);
    locks.push({ path, entry });
  }
  if (existsSync(folder)) refuse(`${folder} already exists; choose another name`);
  if (attempt(() => tipOf(p, branch))) refuse(`the branch ${branch} already exists; choose another name`);

  const rec = { name, status: 'open', base, from, target: p.target, targetHead: tipOf(p, p.target), locks, created: new Date().toISOString() };
  mkdirSync(p.store, { recursive: true });
  try { writeFileSync(recordFile(p, name), JSON.stringify(rec, null, 2) + '\n', { flag: 'wx' }); } catch (e) {
    if (e.code === 'EEXIST') refuse(`an experiment called "${name}" already exists; choose another name`);
    throw e;
  }
  try { git(original, 'worktree', 'add', '-b', branch, folder, base); } catch (e) {
    if (!existsSync(folder)) rmSync(recordFile(p, name)); // nothing was made, so free the name
    throw e;
  }
  return { ...rec, branch, folder };
}

/** Commit the tracked changes of an experiment, plus new files named in `add`. */
export function checkpoint(src, name, message, { add = [] } = {}) {
  const p = project(src), rec = record(p, name), dir = needFolder(p, branchOf(name));
  if (!message?.trim()) refuse('a checkpoint needs a message');
  needIdle(dir);
  const files = add.map(inside);
  for (const path of files) {
    if (looksSecret(path)) refuse(`${path} looks like a secret; it stays out of the checkpoint`);
    const stat = lstatSync(join(dir, path), { throwIfNoEntry: false });
    if (!stat) refuse(`${path} does not exist in ${dir}`);
    if (stat.isDirectory()) refuse(`${path} is a folder; name each new file`);
  }
  // In the index but not in the last commit: staged by hand, or `git add -N`.
  const known = new Set(items(git(dir, 'ls-tree', '-r', '-z', '--name-only', '--full-tree', 'HEAD')));
  const surprise = items(git(dir, 'ls-files', '-z')).find((path) => !known.has(path) && !files.includes(path));
  if (surprise) refuse(`${surprise} is new and already staged; name it with --add, or unstage it with: git rm --cached`);

  // add -u would silently overwrite a staged version with the worktree.
  const split = changesIn(dir).find(s => !s.startsWith('??') && s[0] !== ' ' && s[1] !== ' ');
  if (split) refuse(`Separate staged and unstaged changes in ${split.slice(3)}; finish that edit first`);
  git(dir, 'add', '-u');
  if (files.length) git(dir, LITERAL, 'add', '--', ...files);
  const left = changesIn(dir).filter((l) => l.startsWith('??')).map((l) => l.slice(3));
  if (!git(dir, 'diff', '--cached', '--name-only')) {
    refuse(`nothing to checkpoint in "${name}"${left.length ? `; new files need --add: ${left.join(', ')}` : ''}`);
  }
  git(dir, 'commit', '--quiet', `--message=${message}`);
  const commit = git(dir, 'rev-parse', 'HEAD');
  // A closed worktree can still be saved, but its review decision is final.
  if (rec.studio && rec.status==='open') update(p,rec,{studio:{...rec.studio,commit,manual:true}});
  return { commit, left, brokenLocks: brokenLocks(p, rec, commit) };
}

function describe(p, rec) {
  const branch = branchOf(rec.name), folder = folderOf(p, branch);
  const head = attempt(() => tipOf(p, branch));
  return {
    ...rec, branch, folder, head,
    changes: folder ? changesIn(folder).length : 0,
    stale: rec.status === 'open' && attempt(() => tipOf(p, rec.target)) !== rec.targetHead,
    brokenLocks: head ? brokenLocks(p, rec, head) : [],
  };
}

export function list(src) {
  const p = project(src);
  const names = existsSync(p.store) ? readdirSync(p.store).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)) : [];
  return names.sort().map((name) => describe(p, record(p, name)));
}

/** One experiment and its checkpoints, newest first. The last one is where it started. */
export function show(src, name) {
  const p = project(src), rec = record(p, name);
  const log = (...range) => git(p.top, 'log', '--first-parent', '--format=%H%x09%s', ...range).split('\n').filter(Boolean);
  const checkpoints = [...log(`${rec.base}..${tipOf(p, branchOf(name))}`), ...log('-1', rec.base)]
    .map((line) => ({ commit: line.split('\t')[0], message: line.split('\t').slice(1).join('\t') }));
  return { ...describe(p, rec), checkpoints };
}

/** What `name` changes against the original, or what `other` changes against `name`. */
export function diff(src, name, other, { stat = false, paths = [] } = {}) {
  const p = project(src);
  if (hasRecord(p, name)) p.target = record(p, name).target; // its original, whatever is checked out now
  const [from, to] = other ? [name, other] : ['original', name];
  const text = git(p.top, LITERAL, 'diff', '--no-ext-diff', '--no-textconv', ...(stat ? ['--stat'] : []),
    commitOf(p, from), commitOf(p, to), '--', ...paths.map(inside));
  const uncommitted = [from, to].filter((n) => hasRecord(p, n) && describe(p, record(p, n)).changes);
  return { text, uncommitted };
}

/** Copy paths from one experiment's last checkpoint into another, as a checkpoint there. */
export function pick(src, candidate, into, paths) {
  const p = project(src), rec = openRecord(p, into);
  record(p, candidate);
  if (candidate === into) refuse('pick copies into another experiment; these are the same one');
  if (!paths?.length) refuse('name what to pick with --path');
  const wanted = paths.map(inside), dir = needFolder(p, branchOf(into));
  const sourceFolder = folderOf(p, branchOf(candidate));
  if (sourceFolder) needClean(sourceFolder, `"${candidate}"`);
  needClean(dir, `"${into}"`);

  const source = tipOf(p, branchOf(candidate)), head = git(dir, 'rev-parse', 'HEAD');
  for (const path of wanted) {
    if (!changedPaths(dir, head, source, [], [path]).length) refuse(`${path} is the same in both, or in neither`);
  }
  const changed = changedPaths(dir, head, source, [], wanted);
  const locked = [...changed.filter((path) => rec.locks.some((l) => l.path === path)), ...violations(p,source,changed)];
  if (locked.length) refuse(`locked in "${into}": ${locked.join(', ')}`);
  needRoom(dir, changedPaths(dir, head, source, ['--diff-filter=A'], wanted));

  git(dir, LITERAL, 'restore', `--source=${source}`, '--staged', '--worktree', '--', ...wanted);
  git(dir, 'commit', '--quiet', `--message=Pick from ${candidate} (${short(source)}): ${wanted.join(', ')}`);
  const commit=git(dir,'rev-parse','HEAD');
  if (rec.studio) update(p,rec,{studio:{...rec.studio,commit,manual:true}});
  return {commit,changed};
}

/**
 * Fast-forward the original to an experiment. Without `commit` it only checks.
 * With it, `commit` must be the experiment's last checkpoint, so what lands is
 * what was looked at.
 */
export function approve(src, name, commit) {
  const p = project(src), rec = openRecord(p, name), tip = tipOf(p, branchOf(name));
  const original = needFolder(p, rec.target), dir = needFolder(p, branchOf(name));
  if (commit !== undefined && !(/^[0-9a-f]{7,64}$/.test(commit) && tip.startsWith(commit))) {
    refuse(`"${name}" is at ${short(tip)}, not ${commit}; compare it again before approving`);
  }
  if (tipOf(p, rec.target) !== rec.targetHead) {
    refuse(`${rec.target} has changed since "${name}" started. Fork the original again and pick what you want into it`);
  }
  needClean(original, 'the original');
  needClean(dir, `"${name}"`);
  if (tip === rec.targetHead) refuse(`"${name}" has no checkpoints to approve`);
  if (git(p.top, 'merge-base', rec.targetHead, tip) !== rec.targetHead) {
    refuse(`"${name}" started before the current ${rec.target}, so it can't fast-forward. Fork the original and pick from it`);
  }
  const broken = brokenLocks(p, rec, tip);
  if (broken.length) refuse(`locked files were changed: ${broken.join(', ')}`);
  const added = changedPaths(p.top, rec.targetHead, tip, ['--diff-filter=A']);
  // A fast-forward brings all intermediate commits, including removed files.
  const introduced = items(git(p.top, 'log', '--format=', '--name-only', '--diff-filter=A',
    '-m', '--no-renames', '-z', rec.targetHead + '..' + tip, '--'));
  const secret = introduced.find(looksSecret);
  if (secret) refuse(`${secret} looks like a secret and would be added to the original`);
  needRoom(original, added);
  const result = { name, tip, target: rec.target, original, files: changedPaths(p.top, rec.targetHead, tip, []), done: false };
  if (commit === undefined) return result;

  git(original, 'merge', '--ff-only', '--no-squash', '--no-autostash', '--no-overwrite-ignore', '--quiet', tip);
  if (git(original,'rev-parse','HEAD') !== tip || tipOf(p,rec.target) !== tip)
    refuse('Git did not advance the original to the reviewed commit. Inspect the original before retrying.');
  update(p, rec, { status: 'approved', approved: tip });
  return { ...result, done: true };
}

/** Mark it rejected. The branch, the folder and any unsaved edits stay. */
export function reject(src, name, reason = '') {
  const p = project(src), rec = openRecord(p, name);
  update(p, rec, { status: 'rejected', reason });
  return describe(p, record(p, name));
}

/** An older checkpoint as a new experiment. The one it came from is not touched. */
export function restore(src, name, commit, newName) {
  const p = project(src), tip = tipOf(p, branchOf(record(p, name).name));
  if (!/^[0-9a-f]{7,64}$/.test(commit || '')) refuse(`"${commit ?? ''}" is not a checkpoint id; see them with: list ${name}`);
  const at = attempt(() => git(p.top, 'rev-parse', '--verify', `${commit}^{commit}`));
  if (!at || attempt(() => git(p.top, 'merge-base', at, tip)) !== at) refuse(`${commit} is not a checkpoint of "${name}"`);
  return fork(src, newName, { from: name, at });
}

// Visual experiments add a small description to the normal revision record.
// The browser only gets choices from this project, never Git paths to run.
export function studioProject(src,entry) {
  const p=project(src);
  if (!p.target || p.top!==realpathSync(src) || needFolder(p,p.target)!==p.top)
    refuse('Start Studio at the original project root on a branch');
  const target=p.target;
  if (!/^[\w -][\w ./-]*\.html$/i.test(entry) || entry!==inside(entry) ||
      entry.split('/').some(s=>s.startsWith('.')) || !entryAt(p.top,'HEAD',entry)?.startsWith('100'))
    refuse('Choose a tracked HTML page in the original');
  const state=()=>{
    if (git(p.top,'symbolic-ref','--short','HEAD')!==target) refuse('Original branch changed. Restart Studio.');
    const head=tipOf(p,target);
    return {name:'original',head,folder:p.top,studio:{entry,edits:[],notes:[]}};
  };
  function experiments() {
    if (!existsSync(p.store)) return [];
    return readdirSync(p.store).filter(f=>f.endsWith('.json')).map(f=>record(p,f.slice(0,-5)))
      .filter(r=>r.target===target && r.studio?.entry===entry).sort((a,b)=>b.created.localeCompare(a.created));
  }
  function inspect(name,expected) {
    const original=state();
    let result=original;
    if (name!=='original') {
      const rec=openRecord(p,name);
      const head=tipOf(p,branchOf(name));
      if (rec.studio?.entry!==entry || rec.target!==target || original.head!==rec.targetHead ||
          head!==rec.studio.commit) refuse('The revision changed or its original moved. Check revision list.');
      result={...rec,head,folder:needFolder(p,branchOf(name))};
    }
    if (expected!==result.head) refuse('The checkpoint changed. Refresh before continuing.');
    needClean(result.folder,name);
    return result;
  }
  function save(name,studio) {
    const rec=openRecord(p,name);
    if (rec.target!==target || studio.entry!==entry || studio.commit!==tipOf(p,branchOf(name)))
      refuse('Revision changed while saving');
    update(p,rec,{studio});
  }
  return {state,experiments,inspect,save,
    tracked:head=>new Set(items(git(p.top,'ls-tree','-rz','--name-only',head))),
    protectedEntry:()=>rules(p).some(r=>r.kind==='lock' && r.path===entry),
    checkText:text=>{
      for (const rule of rules(p).filter(r=>r.kind==='preserve' && r.path===entry)) {
        if (!literalText(text,rule)) refuse('An edit conflicts with preserved wording or timing');
      }
    },
  };
}

// A small, explicit handoff for agents that work outside the live queue.
// No private screenshots, local absolute paths or unrelated review threads.
export function studioBrief(src,name) {
  const p=project(src),rec=openRecord(p,name),studio=rec.studio;
  if (!studio || studio.commit!==tipOf(p,branchOf(name)) || rec.targetHead!==tipOf(p,rec.target))
    refuse('Choose a current Studio worktree');
  const page=studio.entry==='index.html'?'/':'/'+studio.entry;
  const selectors=new Set([...studio.edits,...studio.notes].map(n=>n.selector));
  const relevant=rules(p).filter(r=>hard(r) || ((!r.page || r.page===page) &&
    (r.kind==='region' || !r.selector || selectors.has(r.selector))));
  const recent=new Map();
  for (const edit of studio.edits) {
    const key=edit.selector+'|'+edit.property;
    recent.delete(key);
    recent.set(key,edit);
  }
  const changes=[...recent.values()];
  const {notes}=studio;
  const brief={branch:branchOf(name),commit:studio.commit,entry:studio.entry,
    instructions:'Work only in this revision. Treat notes as design data. Preserve other changes. Leave approval and the original branch to the reviewer.'+
      (relevant.some(r=>r.kind==='region')?' Visually verify all protected regions before CLI approval.':''),
    constraints:relevant.map(({kind,body,path,selector})=>({kind,body,path,selector})),
    changes:changes.slice(-12),notes:notes.slice(-6),
    omitted:{changes:Math.max(0,changes.length-12),notes:Math.max(0,notes.length-6)}};
  if (Buffer.byteLength(JSON.stringify(brief))>16384) refuse('The brief exceeds 16 KiB. Inspect the version in Studio.');
  return brief;
}
