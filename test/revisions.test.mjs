// Local revisions (server/revisions.js, bin/show-and-tell.mjs) on throwaway Git
// projects. Each test makes its own project in a temp folder.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as rev from '../server/revisions.js';

// The machine's own Git settings (hooks, signing, autostash) stay out of it.
process.env.GIT_CONFIG_GLOBAL = '/dev/null';
process.env.GIT_CONFIG_NOSYSTEM = '1';
const CLI = fileURLToPath(new URL('../bin/show-and-tell.mjs', import.meta.url));
const temps = [];
after(() => temps.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const cli = (...args) => spawnSync(process.execPath, [CLI, 'revision', ...args], { encoding: 'utf8' });
const put = (dir, files) => {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
};
const text = (dir, path) => readFileSync(join(dir, path), 'utf8');
const refused = (run, message) => assert.throws(run, (e) => e instanceof rev.RevisionError && message.test(e.message) || assert.fail(e.message));

function site() {
  const temp = realpathSync(mkdtempSync(join(tmpdir(), 'revisions-')));
  temps.push(temp);
  const dir = join(temp, 'site');
  put(dir, { 'index.html': 'v1\n', 'style.css': 'red\n', 'brand/logo.svg': 'logo\n', '.gitignore': 'cache/\n*.local\n' });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'config', 'user.name', 'Test');
  git(dir, 'config', 'user.email', 'test@example.invalid');
  git(dir, 'add', '.');
  git(dir, 'commit', '-qm', 'First');
  return dir;
}
/** Edit files in an experiment and save them. */
function save(dir, exp, files, message = 'Edit', add = []) {
  put(exp.folder, files);
  return rev.checkpoint(dir, exp.name, message, { add }).commit;
}
const snapshot = (dir) => [git(dir, 'rev-parse', 'HEAD'), git(dir, 'status', '--porcelain'), text(dir, 'index.html')].join('|');

test('approval fast-forwards to the reviewed commit even when the branch defaults to squash',()=>{
  const dir=site(), a=rev.fork(dir,'bold');
  const tip=save(dir,a,{'index.html':'bolder\n'});
  git(dir,'config','branch.main.mergeOptions','--squash');
  assert.ok(rev.approve(dir,'bold',tip).done);
  assert.equal(git(dir,'rev-parse','HEAD'),tip);
  assert.equal(git(dir,'status','--porcelain'),'');
});

test('fork makes a separate sibling folder; edits there leave the original alone', () => {
  const dir = site(), before = snapshot(dir);
  const a = rev.fork(dir, 'bold');
  assert.equal(a.folder, `${dir}-bold`);
  assert.equal(git(a.folder, 'branch', '--show-current'), 'revision/bold');
  save(dir, a, { 'index.html': 'bold\n' });
  assert.equal(snapshot(dir), before);
  // From inside an experiment, the original is still the baseline and the parent folder.
  const b = rev.fork(a.folder, 'calm');
  assert.equal(b.folder, `${dir}-calm`);
  assert.equal(text(b.folder, 'index.html'), 'v1\n');
  assert.equal(text(rev.fork(dir, 'bolder', { from: 'bold' }).folder, 'index.html'), 'bold\n');
});

test('fork refuses a dirty original, a dirty source, taken names, bad names and non-projects', () => {
  const dir = site();
  put(dir, { 'notes.txt': 'mine' });
  refused(() => rev.fork(dir, 'a'), /uncommitted or untracked[^]*notes\.txt/);
  rmSync(join(dir, 'notes.txt'));
  const a = rev.fork(dir, 'a');
  refused(() => rev.fork(dir, 'a'), /already exists/);
  for (const name of ['../x', 'A', '-x', '', 'original']) refused(() => rev.fork(dir, name), /name/);
  refused(() => rev.fork(dir, 'b', { from: 'nope' }), /neither an experiment nor a commit/);
  put(a.folder, { 'index.html': 'unsaved\n' });
  refused(() => rev.fork(dir, 'b', { from: 'a' }), /"a" has uncommitted/);
  mkdirSync(`${dir}-taken`);
  refused(() => rev.fork(dir, 'taken'), /already exists/);
  refused(() => rev.fork(dirname(dir), 'x'), /not inside a Git project/);
  git(dir, 'switch', '-q', '--detach');
  refused(() => rev.fork(dir, 'c'), /not on a branch/);
  assert.deepEqual(rev.list(dir).map((r) => r.name), ['a']);
});

test('checkpoint saves tracked edits and named files only; secrets and staged surprises stay out', () => {
  const dir = site(), a = rev.fork(dir, 'a');
  put(a.folder, { '.env': 'KEY=1', 'new.html': 'new', 'other.txt': 'x' });
  refused(() => rev.checkpoint(dir, 'a', 'Nothing tracked'), /nothing to checkpoint[^]*other\.txt/);
  put(a.folder, { 'index.html': 'v2\n' });
  refused(() => rev.checkpoint(dir, 'a', ' '), /needs a message/);
  refused(() => rev.checkpoint(dir, 'a', 'x', { add: ['.env'] }), /looks like a secret/);
  refused(() => rev.checkpoint(dir, 'a', 'x', { add: ['brand'] }), /is a folder/);
  refused(() => rev.checkpoint(dir, 'a', 'x', { add: ['../site/index.html'] }), /inside it/);
  const saved = rev.checkpoint(dir, 'a', 'Second', { add: ['new.html'] });
  assert.deepEqual(saved.left.sort(), ['.env', 'other.txt']);
  assert.equal(git(a.folder, 'show', '--format=', '--name-only', 'HEAD'), 'index.html\nnew.html');
  // Staged by hand, or only marked with `add -N`: both would ride along with `add -u`.
  put(a.folder, { 'index.html': 'v3\n' });
  for (const flag of ['-N', '-f']) {
    git(a.folder, 'add', flag, '.env');
    refused(() => rev.checkpoint(dir, 'a', 'Third'), /\.env is new and already staged/);
    git(a.folder, 'rm', '-q', '--cached', '-f', '.env');
  }
  assert.equal(text(a.folder, '.env'), 'KEY=1');
});

test('list and show report checkpoints, unsaved edits and a stale start; a moved folder is found', () => {
  const dir = site(), a = rev.fork(dir, 'a');
  save(dir, a, { 'index.html': 'v2\n' }, 'Bigger type');
  put(a.folder, { 'index.html': 'v3\n' });
  assert.deepEqual(rev.show(dir, 'a').checkpoints.map((c) => c.message), ['Bigger type', 'First']);
  put(dir, { 'style.css': 'blue\n' });
  git(dir, 'commit', '-qam', 'Original moves on');
  git(dir, 'worktree', 'move', a.folder, `${dir}-elsewhere`);
  const [r] = rev.list(dir);
  assert.deepEqual([r.folder, r.changes, r.stale], [`${dir}-elsewhere`, 1, true]);
});

test('diff compares with the original or between experiments, and says what is unsaved', () => {
  const dir = site(), a = rev.fork(dir, 'a'), b = rev.fork(dir, 'b');
  save(dir, a, { 'index.html': 'from a\n', 'style.css': 'green\n' });
  save(dir, b, { 'index.html': 'from b\n' });
  assert.match(rev.diff(dir, 'a').text, /-v1\n\+from a/);
  assert.match(rev.diff(dir, 'a', 'b').text, /-from a\n\+from b/);
  assert.doesNotMatch(rev.diff(dir, 'a', undefined, { paths: ['style.css'] }).text, /index\.html/);
  put(a.folder, { 'index.html': 'unsaved\n' });
  assert.deepEqual(rev.diff(dir, 'a').uncommitted, ['a']);
});

test('pick copies chosen paths, removals included, into another experiment only', () => {
  const dir = site(), a = rev.fork(dir, 'a'), b = rev.fork(dir, 'b');
  rmSync(join(a.folder, 'style.css'));
  save(dir, a, { 'index.html': 'from a\n', 'art/hero.svg': 'hero' }, 'A', ['art/hero.svg']);
  const before = git(a.folder, 'rev-parse', 'HEAD');
  const got = rev.pick(dir, 'a', 'b', ['art', 'style.css']);
  assert.deepEqual(got.changed, ['art/hero.svg', 'style.css']);
  assert.equal(text(b.folder, 'index.html'), 'v1\n');
  assert.equal(text(b.folder, 'art/hero.svg'), 'hero');
  assert.equal(existsSync(join(b.folder, 'style.css')), false);
  assert.equal(git(b.folder, 'status', '--porcelain'), '');
  assert.equal(git(a.folder, 'rev-parse', 'HEAD'), before);
  assert.equal(text(dir, 'style.css'), 'red\n');
});

test('pick refuses itself, the original, unsaved work, locked files and ignored files in the way', () => {
  const dir = site(), a = rev.fork(dir, 'a'), b = rev.fork(dir, 'b', { lock: ['brand/logo.svg'] });
  save(dir, a, { 'index.html': 'a\n', 'brand/logo.svg': 'new logo\n', 'art/x.svg': 'x' }, 'A', ['art/x.svg']);
  refused(() => rev.pick(dir, 'a', 'a', ['index.html']), /same one/);
  refused(() => rev.pick(dir, 'a', 'original', ['index.html']), /original/);
  refused(() => rev.pick(dir, 'a', 'b', []), /--path/);
  refused(() => rev.pick(dir, 'a', 'b', ['*.html']), /same in both, or in neither/);
  refused(() => rev.pick(dir, 'a', 'b', ['brand']), /locked in "b": brand\/logo\.svg/);
  put(b.folder, { 'index.html': 'unsaved\n' });
  refused(() => rev.pick(dir, 'a', 'b', ['index.html']), /"b" has uncommitted/);
  assert.equal(text(b.folder, 'index.html'), 'unsaved\n');
  git(b.folder, 'checkout', '-q', '--', 'index.html');
  put(dirname(dir), { 'site/.git/info/exclude': 'art/\n' });
  put(b.folder, { 'art/x.svg': 'mine' });
  refused(() => rev.pick(dir, 'a', 'b', ['art']), /would replace a file/);
  assert.equal(text(b.folder, 'art/x.svg'), 'mine');
});

test('approve only checks until it is given the current checkpoint, then fast-forwards', () => {
  const dir = site(), a = rev.fork(dir, 'a', { lock: ['brand/logo.svg'] }), before = snapshot(dir);
  refused(() => rev.approve(dir, 'a'), /no checkpoints/);
  const old = save(dir, a, { 'index.html': 'v2\n' });
  const tip = save(dir, a, { 'index.html': 'v3\n' });
  assert.deepEqual(rev.approve(dir, 'a').files, ['index.html']);
  for (const bad of [old, 'HEAD', 'revision/a', '', tip.slice(0, 4)]) refused(() => rev.approve(dir, 'a', bad), /compare it again/);
  assert.equal(snapshot(dir), before);
  // Even when this project turns autostash on, nothing is stashed.
  git(dir, 'config', 'merge.autoStash', 'true');
  assert.equal(rev.approve(dir, 'a', tip.slice(0, 10)).done, true);
  assert.equal(git(dir, 'rev-parse', 'main'), tip);
  assert.equal(text(dir, 'index.html'), 'v3\n');
  assert.equal(git(dir, 'stash', 'list'), '');
  assert.equal(existsSync(a.folder), true);
  refused(() => rev.approve(dir, 'a', tip), /is approved/);
});

test('approve refuses when the original moved, or either side has unsaved work', () => {
  const dir = site(), a = rev.fork(dir, 'a'), b = rev.fork(dir, 'b');
  const tip = save(dir, a, { 'index.html': 'v2\n' });
  put(dir, { 'style.css': 'mine\n' });
  refused(() => rev.approve(dir, 'a', tip), /the original has uncommitted/);
  assert.equal(text(dir, 'style.css'), 'mine\n');
  git(dir, 'update-index', '--assume-unchanged', 'style.css');
  refused(() => rev.approve(dir, 'a', tip), /assume-unchanged/);
  git(dir, 'update-index', '--no-assume-unchanged', 'style.css');
  git(dir, 'checkout', '-q', '--', 'style.css');
  put(a.folder, { 'unreviewed.txt': 'x' });
  refused(() => rev.approve(dir, 'a', tip), /"a" has uncommitted[^]*unreviewed/);
  rmSync(join(a.folder, 'unreviewed.txt'));
  const other = save(dir, b, { 'style.css': 'b\n' });
  rev.approve(dir, 'b', other);
  refused(() => rev.approve(dir, 'a', tip), /main has changed since/);
  assert.equal(git(dir, 'rev-parse', 'HEAD'), other);
});

test('approve refuses an older baseline, ignored files in the way and a secret committed by hand', () => {
  const dir = site(), first = git(dir, 'rev-parse', 'HEAD');
  put(dir, { 'index.html': 'v2\n' });
  git(dir, 'commit', '-qam', 'Second');
  const old = rev.fork(dir, 'old', { from: first });
  assert.equal(text(old.folder, 'index.html'), 'v1\n');
  const tip = save(dir, old, { 'style.css': 'old\n' });
  refused(() => rev.approve(dir, 'old', tip), /can't fast-forward/);

  const a = rev.fork(dir, 'a');
  put(a.folder, { 'x.local': 'theirs' });
  git(a.folder, 'add', '-f', 'x.local');
  git(a.folder, 'commit', '-qm', 'By hand');
  put(dir, { 'x.local': 'mine' });
  refused(() => rev.approve(dir, 'a', git(a.folder, 'rev-parse', 'HEAD')), /x\.local would replace/);
  assert.equal(text(dir, 'x.local'), 'mine');

  const s = rev.fork(dir, 's');
  put(s.folder, { '.env': 'KEY=1' });
  git(s.folder, 'add', '.env');
  git(s.folder, 'commit', '-qm', 'Oops');
  refused(() => rev.approve(dir, 's'), /\.env looks like a secret/);
});

test('locks hold at approval for edits, removals and forks of forks', () => {
  const dir = site();
  refused(() => rev.fork(dir, 'x', { lock: ['nope.svg'] }), /not a tracked file/);
  refused(() => rev.fork(dir, 'x', { lock: ['brand'] }), /not a tracked file/);
  refused(() => rev.fork(dir, 'x', { lock: ['/etc/hosts'] }), /relative/);
  const a = rev.fork(dir, 'a', { lock: ['./brand/logo.svg'] });
  put(a.folder, { 'brand/logo.svg': 'changed\n' });
  assert.deepEqual(rev.checkpoint(dir, 'a', 'Logo').brokenLocks, ['brand/logo.svg']);
  refused(() => rev.approve(dir, 'a'), /locked files were changed: brand\/logo\.svg/);
  // The lock keeps the value from the first fork, even when set again.
  const b = rev.fork(dir, 'b', { from: 'a', lock: ['brand/logo.svg'] });
  refused(() => rev.approve(dir, 'b'), /locked files were changed/);
  rmSync(join(b.folder, 'brand/logo.svg'));
  rev.checkpoint(dir, 'b', 'Remove it');
  refused(() => rev.approve(dir, 'b'), /locked files were changed/);
  const back = save(dir, rev.fork(dir, 'c', { from: 'a' }), { 'brand/logo.svg': 'logo\n', 'index.html': 'v2\n' });
  assert.equal(rev.approve(dir, 'c', back).done, true);
});

test('reject keeps the branch, the folder and unsaved edits', () => {
  const dir = site(), a = rev.fork(dir, 'a'), tip = save(dir, a, { 'index.html': 'v2\n' });
  put(a.folder, { 'index.html': 'unsaved\n', 'idea.txt': 'x' });
  const r = rev.reject(dir, 'a', 'Too loud');
  assert.deepEqual([r.status, r.reason, r.head, r.folder], ['rejected', 'Too loud', tip, a.folder]);
  assert.equal(text(a.folder, 'index.html') + text(a.folder, 'idea.txt'), 'unsaved\nx');
  refused(() => rev.approve(dir, 'a', tip), /is rejected/);
  rev.checkpoint(dir, 'a', 'Late save', { add: ['idea.txt'] });
  assert.equal(text(rev.fork(dir, 'again', { from: 'a' }).folder, 'idea.txt'), 'x');
});

test('restore opens an older checkpoint as a new experiment, with its locks', () => {
  const dir = site(), a = rev.fork(dir, 'a', { lock: ['style.css'] });
  const one = save(dir, a, { 'index.html': 'one\n' }), two = save(dir, a, { 'index.html': 'two\n' });
  put(a.folder, { 'index.html': 'unsaved\n' });
  const back = rev.restore(dir, 'a', one.slice(0, 10), 'back');
  assert.equal(text(back.folder, 'index.html'), 'one\n');
  assert.deepEqual(back.locks.map((l) => l.path), ['style.css']);
  assert.equal(git(a.folder, 'rev-parse', 'HEAD'), two);
  assert.equal(text(a.folder, 'index.html'), 'unsaved\n');
  const other = save(dir, rev.fork(dir, 'b'), { 'index.html': 'b\n' });
  refused(() => rev.restore(dir, 'a', other, 'x'), /not a checkpoint of "a"/);
  refused(() => rev.restore(dir, 'a', 'HEAD~1', 'x'), /not a checkpoint id/);
  assert.equal(rev.approve(dir, 'back', one).done, true);
});

test('an unfinished merge is left for the person to finish', () => {
  const dir = site(), a = rev.fork(dir, 'a'), b = rev.fork(dir, 'b');
  save(dir, a, { 'index.html': 'a\n' });
  save(dir, b, { 'index.html': 'b\n' });
  assert.throws(() => git(a.folder, 'merge', 'revision/b'));
  refused(() => rev.checkpoint(dir, 'a', 'Half merged'), /in the middle of a merge/);
  assert.match(text(a.folder, 'index.html'), /<<<<<<</);
});

test('a failed worktree or commit loses nothing', () => {
  const dir = site(), a = rev.fork(dir, 'a');
  put(dir, { '.git/hooks/pre-commit': '#!/bin/sh\necho no thanks >&2\nexit 1\n' });
  execFileSync('chmod', ['+x', join(dir, '.git/hooks/pre-commit')]);
  put(a.folder, { 'index.html': 'v2\n' });
  refused(() => rev.checkpoint(dir, 'a', 'Blocked'), /git commit failed: no thanks/);
  assert.equal(text(a.folder, 'index.html'), 'v2\n');
  // A file where Git needs a folder for the new branch.
  renameSync(join(dir, '.git/refs/heads/revision'), join(dir, '.git/kept'));
  put(dir, { '.git/refs/heads/revision': `${git(dir, 'rev-parse', 'HEAD')}\n` });
  refused(() => rev.fork(dir, 'b'), /git worktree failed/);
  assert.equal(existsSync(join(dir, '.git/show-and-tell/revisions/b.json')), false);
});

test('the command line runs a whole round and rejects bad usage', () => {
  const dir = site(), at = ['--src', dir];
  assert.match(cli('list', ...at).stdout, /No experiments yet/);
  const made = cli('fork', 'a', '--lock', 'style.css', '--lock', 'brand/logo.svg', ...at);
  assert.equal(made.status, 0, made.stderr);
  assert.match(made.stdout, /locked {2}style\.css, brand\/logo\.svg/);
  put(`${dir}-a`, { 'index.html': 'v2\n', 'new.txt': 'n' });
  assert.match(cli('checkpoint', 'a', '--message', 'Two', ...at).stdout, /Saved [^]*need --add: new\.txt/);
  assert.equal(cli('checkpoint', 'a', '--message', 'Three', '--add', 'new.txt', ...at).status, 0);
  assert.match(cli('list', 'a', ...at).stdout, /Three\n[^]*Two\n[^]*\(start\) First/);
  assert.match(cli('diff', 'a', '--stat', ...at).stdout, /2 files changed/);
  const check = cli('approve', 'a', ...at).stdout;
  assert.match(check, /Nothing has changed yet/);
  assert.equal(text(dir, 'index.html'), 'v1\n');
  const done = cli('approve', 'a', '--commit', /--commit (\w+)/.exec(check)[1], ...at);
  assert.match(done.stdout, /Nothing was pushed/, done.stderr);
  assert.equal(text(dir, 'index.html'), 'v2\n');

  for (const bad of [[], ['nope'], ['fork'], ['fork', 'b', '--locks', 'style.css'], ['fork', 'b', '--lock'], ['approve', 'a', '--commit']]) {
    assert.equal(cli(...bad, ...at).status, 2, bad.join(' '));
  }
  const refusal = cli('reject', 'a', ...at);
  assert.equal(refusal.status, 1);
  assert.match(refusal.stderr, /^show-and-tell revision: "a" is approved/);
});

test('a staged version is preserved when it differs from both HEAD and the working copy', () => {
  const dir = site(), a = rev.fork(dir, 'split');
  put(a.folder, { 'index.html': 'only in the index' });
  git(a.folder, 'add', 'index.html');
  put(a.folder, { 'index.html': 'v1\n' });
  refused(() => rev.checkpoint(dir, 'split', 'Do not replace'), /staged and unstaged/);
  assert.equal(git(a.folder, 'show', ':index.html'), 'only in the index');
});
test('a removed sensitive file still blocks bringing its history into the original', () => {
  const dir = site(), a = rev.fork(dir,'earlier');
  put(a.folder, { '.env': 'example' });
  git(a.folder,'add','-f','.env');
  git(a.folder,'commit','-qm','added');
  git(a.folder,'rm','.env');
  put(a.folder, { 'index.html': 'changed' });
  git(a.folder,'commit','-qam','removed');
  refused(() => rev.approve(dir,'earlier',git(a.folder,'rev-parse','HEAD')), /looks like a secret/);
  assert.equal(text(dir,'index.html'),'v1\n');
});

test('a stale worktree entry cannot stage changes from another checkout',()=>{
  const dir=site(), a=rev.fork(dir,'moved');
  renameSync(a.folder, a.folder+'-elsewhere');
  mkdirSync(a.folder);
  git(a.folder,'init','-q','-b','revision/moved');
  put(a.folder,{'index.html':'other project'});
  refused(()=>rev.checkpoint(dir,'moved','wrong folder'),/no longer matches/);
  assert.equal(git(a.folder,'diff','--cached','--name-only'),'');
});

test('project locks protect older experiments and picks, through until explicit removal',()=>{
  const dir=site(), a=rev.fork(dir,'a'), b=rev.fork(dir,'b');
  const changed=save(dir,a,{'brand/logo.svg':'changed'});
  const lock=rev.constrain(dir,{kind:'lock',path:'brand/logo.svg'});
  assert.deepEqual(rev.constraints(b.folder),[lock]);
  assert.equal(rev.liveRules(dir,{}).blocked,true);
  assert.equal(rev.liveRules(b.folder,{}).blocked,false);
  refused(()=>rev.pick(dir,'a','b',['brand']),/locked/);
  refused(()=>rev.approve(dir,'a',changed),/locked/);
  assert.equal(text(dir,'brand/logo.svg'),'logo\n');
  rev.unconstrain(b.folder,lock.id);
  assert.ok(rev.approve(dir,'a',changed).done);
});

test('preserved wording and timing are literal, unique and enforced after restore',()=>{
  const dir=site();
  put(dir,{'index.html':'<h1>Keep  this</h1><p>1.2s</p>'});
  git(dir,'commit','-qam','baseline');
  for (const body of ['Keep  this','1.2s']) {
    const result=cli('rule','preserve',body,'--src',dir,'--path','index.html');
    assert.equal(result.status,0,result.stderr);
  }
  refused(()=>rev.constrain(dir,{kind:'preserve',body:'Keep this',path:'index.html'}),/unique/);
  const a=rev.fork(dir,'first');
  for (const html of ['<h1>Keep this</h1>1.2s','Keep  this 11.2s','Keep  this 1.2s 1.2s']){
    const tip=save(dir,a,{'index.html':html});
    refused(()=>rev.approve(dir,'first',tip),/locked/);
  }
  const ok=save(dir,a,{'index.html':'Keep  this 1.2s and more'});
  assert.ok(rev.approve(dir,'first',ok).done);
});
test('only relevant project direction reaches a bounded brief',()=>{
  const dir=site();
  rev.constrain(dir,{kind:'avoid',body:'parallax'});
  rev.constrain(dir,{kind:'match',body:'Title',page:'/a',selector:'#title'});
  rev.constrain(dir,{kind:'explore',body:'Separate',page:'/b'});
  const note={pagePath:'/a',elementPath:'#title'};
  const {brief,blocked}=rev.liveRules(dir,note);
  assert.equal(blocked,false);
  assert.match(brief,/Title.*parallax/);
  assert.doesNotMatch(brief,/Separate/);
  assert.doesNotMatch(rev.liveRules(dir,{...note,elementPath:'p'}).brief,/Title/);
  refused(()=>rev.unconstrain(dir,'../bad'),/Unknown/);
  refused(()=>rev.constrain(dir,{kind:'lock',path:'.env'}),/secret/);
});

test('a short Studio brief keeps the latest revision to a previously edited target',()=>{
  const dir=site(), project=rev.studioProject(dir,'index.html');
  const {base}=rev.fork(dir,'trial');
  const edits=Array.from({length:13},(_,i)=>({selector:'#t'+i,property:'text',value:String(i)}));
  edits.push({...edits[0],value:'Newest'});
  project.save('trial',{entry:'index.html',commit:base,edits,notes:[]});
  rev.constrain(dir,{kind:'region',page:'/',selector:'#logo'});
  rev.constrain(dir,{kind:'region',page:'/other',selector:'#other'});
  rev.constrain(dir,{kind:'match',selector:'#aside',body:'unrelated'});
  const brief=rev.studioBrief(dir,'trial');
  assert.deepEqual(brief.constraints.map(c=>c.selector),['#logo']);
  assert.match(brief.instructions,/visually/i);
  assert.equal(brief.omitted.changes,1);
  assert.deepEqual(brief.changes,edits.slice(-12));
});

test('a late save in an approved worktree keeps the original Studio decision intact',()=>{
  const dir=site(), project=rev.studioProject(dir,'index.html'), exp=rev.fork(dir,'trial');
  const commit=save(dir,exp,{'index.html':'Approved'});
  project.save('trial',{entry:'index.html',commit,edits:[],notes:[]});
  rev.approve(dir,'trial',commit);
  const later=save(dir,exp,{'index.html':'Later'});
  assert.notEqual(later,commit);
  const [row]=project.experiments();
  assert.equal(row.status,'approved');
  assert.equal(row.studio.commit,commit);
  assert.equal(rev.show(dir,'trial').head,later);
});
