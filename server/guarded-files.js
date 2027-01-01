/**
 * Files an agent started by Send leaves alone. They run on this computer, by
 * themselves or with the next command: package scripts, build and server
 * config, CI, shell scripts, editor tasks and instructions to other agents. A
 * note is about the page, and its words may be somebody else's.
 *
 * Claude Code is told to refuse them (claude.js). Codex has no such setting, so
 * live-agent.js also compares them before and after each run, whoever ran.
 *
 * Tailwind and theme config stay editable: "make the brand colour warmer" lands there.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';

const TOOLS = ['vite', 'vitest', 'next', 'nuxt', 'astro', 'svelte', 'vue', 'webpack', 'rollup', 'rspack', 'rsbuild', 'esbuild', 'tsup', 'postcss', 'babel', 'eslint', 'prettier', 'jest', 'playwright', 'cypress', 'remix', 'react-router', 'metro', 'craco', 'snowpack', 'drizzle', 'prisma', 'commitlint', 'lint-staged', 'electron.vite'];
const NAMES = ['package.json', 'package-lock.json', 'npm-shrinkwrap.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.pnpmfile.cjs', 'yarn.lock', '.yarnrc*', 'bun.lock*', 'bunfig.toml', 'deno.json*', 'composer.json', 'Gemfile', 'Cargo.toml', 'pyproject.toml', 'requirements*.txt',
  ...TOOLS.map((t) => `${t}.config.*`), 'gatsby-config.*', 'gatsby-node.*', 'gulpfile.*', 'Gruntfile.*', 'angular.json', 'turbo.json', 'nx.json', '.babelrc*', '.eslintrc*', '.postcssrc*',
  'Makefile', 'Dockerfile', 'Dockerfile.*', '*.dockerfile', 'docker-compose*.y*ml', 'compose*.y*ml', 'Procfile', 'netlify.toml', 'vercel.json', 'wrangler.toml', 'wrangler.json*', 'fly.toml', 'firebase.json', '.gitlab-ci.yml',
  '*.sh', '*.bash', '*.zsh', '*.ps1', '*.bat', '*.cmd', '.mcp.json', '.cursorrules', '.gitattributes', '.gitmodules'];
// Instructions to other agents. A disk may not tell CLAUDE.md from claude.md, so any spelling
// counts, except where a site keeps its pages: docs/agents.md is a page about them.
const AGENTS = ['AGENTS.md', 'AGENTS.override.md', 'CLAUDE.md', 'CLAUDE.local.md', 'GEMINI.md'];
const FOLDERS = ['.github', '.circleci', '.husky', '.vscode', '.idea', '.devcontainer', '.claude', '.cursor', '.codex', '.agents'];

// Storybook's own config runs in Node. Its preview files are the page's, and a note can be about them.
const PATHS = ['.storybook/main.*', '.storybook/manager.*'];

/** For Claude Code's `permissions.deny`. */
export const GUARDED = [...[...NAMES, ...AGENTS, ...PATHS].map((n) => '**/' + n), ...FOLDERS.map((f) => `**/${f}/**`)];

const pattern = (glob) => glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
const NAME = new RegExp(`^(?:${NAMES.map(pattern).join('|')})$`, 'i');
const PATH = new RegExp(`(?:^|/)(?:${PATHS.map(pattern).join('|')})$`, 'i');
export const isGuarded = (rel) => NAME.test(posix.basename(rel)) || AGENTS.includes(posix.basename(rel)) || (!/(?:^|\/)(?:docs?|content|pages|posts|blog|articles|app|routes)\//i.test(rel) && AGENTS.some((n) => n.toLowerCase() === posix.basename(rel).toLowerCase())) || PATH.test(rel) || rel.split('/').slice(0, -1).some((d) => FOLDERS.includes(d.toLowerCase()));

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.svelte-kit', '.astro', '.output', '.turbo', '.cache', 'coverage', 'vendor', '.venv', 'venv']);
// JetBrains rewrites this while you work: which files are open, where the windows are.
const EDITOR_STATE = /(?:^|\/)\.idea\/workspace\.xml$/i;
/**
 * Path → what it holds, for every guarded file under `root`. Level by level, so a
 * folder with thousands of pictures can't use up the limit before package.json.
 * `partial` on the answer: there was more than it looked at.
 */
export function guardedState(root, { limit = 100000 } = {}) {
  const found = new Map(), folders = ['']; let seen = 0;
  for (let i = 0; i < folders.length; i++) {
    const rel = folders[i];
    let entries; try { entries = readdirSync(join(root, rel), { withFileTypes: true }); } catch { continue; }
    seen += entries.length;
    for (const e of entries) {
      const at = rel ? rel + '/' + e.name : e.name;
      if (e.isDirectory()) { if (!SKIP.has(e.name)) folders.push(at); }
      else if (e.isFile() && isGuarded(at) && !EDITOR_STATE.test(at)) { try { found.set(at, createHash('sha256').update(readFileSync(join(root, at))).digest('hex')); } catch { /* gone, or not ours to read */ } }
    }
    if (seen > limit && i < folders.length - 1) { found.partial = true; break; }
  }
  return found;
}
/** The guarded files that differ between two states: changed, added or removed. When either look was cut short, only what both saw can be compared. */
export const guardedChanges = (before, after) => [...new Set([...before.keys(), ...after.keys()])].filter((f) => before.get(f) !== after.get(f) && (!(before.partial || after.partial) || (before.has(f) && after.has(f)))).sort();
