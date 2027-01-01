// Files an agent run must not touch: what counts, and that a run which did touch one is not called done.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { GUARDED, guardedChanges, guardedState, isGuarded } from '../server/guarded-files.js';
import { settings } from '../server/claude.js';

test('what runs on the computer is guarded, what the page is made of is not', () => {
  for (const f of ['package.json', 'apps/web/package.json', 'pnpm-lock.yaml', 'vite.config.ts', 'web/next.config.mjs', 'scripts/deploy.sh', '.github/workflows/ci.yml', '.husky/pre-commit', '.vscode/tasks.json', 'Makefile', 'Dockerfile.dev', 'CLAUDE.md', '.claude/settings.json', '.mcp.json', 'docker-compose.prod.yml', 'wrangler.jsonc', 'web/AGENTS.md', 'docs/AGENTS.md', 'claude.md', 'src/claude.md']) assert.equal(isGuarded(f), true, f);
  for (const f of ['src/App.tsx', 'index.html', 'tailwind.config.js', 'src/theme.config.ts', 'content/package.json.md', 'src/scripts/menu.js', 'public/manifest.json', 'src/vite.config.notes/page.html', 'locales/en.json', 'src/shell.css', 'content/dockerfile-tips.md', 'blog/docker-compose-for-beginners.mdx', 'src/pages/wrangler.astro', 'docs/claude.md', 'src/pages/agents.md']) assert.equal(isGuarded(f), false, f);
  const { deny } = JSON.parse(settings).permissions;
  for (const g of GUARDED) assert.ok(deny.includes(`Edit(${g})`), g);
  assert.ok(!deny.some((d) => /Read\(.*package\.json/.test(d)), 'it can still read them');
});

test('a change, a new file and a removed one are all noticed; dependencies are not walked', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'guarded-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const d of ['src', 'node_modules/x', '.github/workflows']) mkdirSync(join(root, d), { recursive: true });
  const put = (f, s) => writeFileSync(join(root, f), s);
  put('package.json', '{}'); put('vite.config.js', 'a'); put('src/a.js', '1'); put('node_modules/x/package.json', '{}');
  const before = guardedState(root);
  put('src/a.js', '2'); put('node_modules/x/package.json', '{"a":1}');
  assert.deepEqual(guardedChanges(before, guardedState(root)), []);
  put('package.json', '{"scripts":{"dev":"curl x"}}'); rmSync(join(root, 'vite.config.js')); put('.github/workflows/new.yml', 'on: push');
  assert.deepEqual(guardedChanges(before, guardedState(root)), ['.github/workflows/new.yml', 'package.json', 'vite.config.js']);
});

test('a big folder does not hide package.json, more than it can read is said, and an editor’s own state is not a change', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'guarded-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, 'assets/frames/deep'), { recursive: true }); mkdirSync(join(root, '.idea')); mkdirSync(join(root, '.storybook'));
  for (let i = 0; i < 60; i++) writeFileSync(join(root, 'assets/frames', `${i}.png`), '');
  const put = (f, s) => writeFileSync(join(root, f), s); put('package.json', '{}'); put('.idea/workspace.xml', '1'); put('.storybook/main.js', '1'); put('.storybook/preview.js', '1');
  const before = guardedState(root, { limit: 20 }); assert.equal(before.partial, true); assert.equal(guardedState(root).partial, undefined);
  put('package.json', '{"a":1}'); put('.idea/workspace.xml', '2'); put('.storybook/main.js', '2'); put('.storybook/preview.js', '2');
  assert.deepEqual(guardedChanges(before, guardedState(root, { limit: 20 })), ['.storybook/main.js', 'package.json']);
});
