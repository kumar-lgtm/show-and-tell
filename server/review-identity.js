// Which project name a folder's notes are filed under when nobody passed one.
//
// The store is keyed by name alone, so two copies of a project (same package
// name, different folders) would read and answer each other's notes. Here the
// first folder to ask for a name keeps it and the next one gets `my-app-2`.
// Linked git worktrees of one repo share a name on purpose.
//
// Claims live in the store, never in the project being reviewed:
//   <store>/identities/names/<name>.json   who has the name
//   <store>/identities/roots/<owner>.json  the name a folder was given
// An owner is a hash of the folder's path, so neither the files nor the name
// (which reaches the page) says where a project is. Each claim is published
// with link(2): it appears whole or not at all, and only one process can win.
//
// Notes already in the store with no claim could be any copy's. They are never
// handed out; `--name` is how their owner picks them up again.
import { createHash } from 'node:crypto';
import { linkSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { STORE } from '../bin/lib.mjs';
import { defaultName, sanitizeName } from './project-name.js';

const claimFile = (kind, id) => join(STORE, 'identities', kind, `${id}.json`);
const real = (path) => realpathSync.native(path);

/** The main checkout's folder for a linked worktree at `top`, else null. */
function mainCheckout(top) {
  try {
    const dir = /^gitdir:\s*(.+?)\s*$/m.exec(readFileSync(join(top, '.git'), 'utf8'))?.[1];
    if (!dir) return null;
    const git = resolve(top, dir);
    // Git records where each worktree is. A copied worktree folder still points
    // at the original's record, so it only counts when the original is gone (moved).
    const recorded = resolve(git, readFileSync(join(git, 'gitdir'), 'utf8').trim());
    if (statSync(recorded, { throwIfNoEntry: false }) && real(recorded) !== real(join(top, '.git'))) return null;
    const common = real(resolve(git, readFileSync(join(git, 'commondir'), 'utf8').trim()));
    return basename(common) === '.git' ? dirname(common) : common;
  } catch { return null; } // a submodule, or a .git file whose repo is gone: the folder stands for itself
}

/** What identifies `root`: its real path, or for a linked worktree the same folder in the main checkout. */
function ownerOf(root) {
  const here = real(resolve(root));
  let place = here;
  for (let d = here; ; d = dirname(d)) {
    const git = statSync(join(d, '.git'), { throwIfNoEntry: false });
    if (git) {
      const main = git.isFile() && mainCheckout(d);
      if (main) place = join(main, relative(d, here));
      break;
    }
    if (dirname(d) === d) break;
  }
  return createHash('sha256').update(place).digest('hex');
}

/** A claim's contents; null when there is none, {} when it can't be read (taken, by nobody we know). */
function readClaim(kind, id) {
  try { return JSON.parse(readFileSync(claimFile(kind, id), 'utf8')) || {}; }
  catch (e) { return e.code === 'ENOENT' ? null : {}; }
}

/** Publish a claim. False when someone else already has it. */
function claim(kind, id, value) {
  const file = claimFile(kind, id);
  const tmp = `${file}.${process.pid}.${crypto.randomUUID()}.tmp`;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  try {
    writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
    linkSync(tmp, file);
    return true;
  } catch (e) {
    if (e.code === 'EEXIST') return false;
    throw e;
  } finally { rmSync(tmp, { force: true }); }
}

/** Notes, pictures or settings under this name. Names have no dots, so the prefix is exact. */
function hasData(name) {
  try { return readdirSync(STORE).some((f) => f.startsWith(`${name}.`)); }
  catch (e) { if (e.code === 'ENOENT') return false; throw e; }
}

const given = (owner) => {
  const name = readClaim('roots', owner)?.name;
  return typeof name === 'string' && name && sanitizeName(name) === name ? name : null;
};

/** The name `root` was given earlier, or null. Reads only. */
export const knownIdentity = (root) => given(ownerOf(root));

/** Has some folder been given this name? Reads only. */
export const isClaimed = (name) => readClaim('names', name) !== null;

/**
 * The project name for `root` when none was passed: the one it was given
 * before, else its default name, numbered when that is taken.
 *
 * @param {string} root
 * @param {{ check?: boolean }} [o]  check: say what the name would be and write nothing
 * @returns {string} [a-z0-9-]
 */
export function reviewIdentity(root, { check = false } = {}) {
  const owner = ownerOf(root);
  const known = given(owner);
  if (known) return known;
  const base = defaultName(root);
  for (let n = 1; ; n++) {
    const name = n === 1 ? base : `${base}-${n}`;
    const holder = readClaim('names', name);
    if (holder ? holder.owner !== owner : hasData(name)) continue;
    if (check) return name;
    if (!holder && !claim('names', name, { owner }) && readClaim('names', name)?.owner !== owner) continue;
    // Two worktrees with different package names can get here together: the first
    // one's name is the repo's. The other name stays reserved, which is harmless.
    return claim('roots', owner, { name }) ? name : given(owner) || name;
  }
}

/** An explicit name, sanitised, always wins (and claims nothing); else reviewIdentity. */
export const reviewName = (explicit, root, options) => sanitizeName(explicit) || reviewIdentity(root, options);

/** A line for someone whose folder did not get its own name, or '' when it did. */
export function identityNote(name, root) {
  const base = defaultName(root);
  if (name === base || !(isClaimed(base) || hasData(base))) return '';
  return `"${base}" is another copy's name or has earlier notes, so this folder uses "${name}". Pass --name ${base} if those notes are yours.`;
}
