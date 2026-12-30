// An agent with no live connection: a note from the real toolbar, then only
// CLI commands, against a real page in Chromium.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { startPreview, stopPreview } from './_preview.mjs';
import { once } from 'node:events';
import { cpSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

test('feedback check: record, wrong edit, right edit, resolve, and the result in Check', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 90000,
}, async t => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { CLI, STORE, cleanup, cli } = await import('./_seed.mjs');
  const { createServer } = await import('node:http');
  const app = mkdtempSync(join(STORE, 'app-')), file = join(app, 'index.html');
  cpSync(new URL('../example/fieldnote.html', import.meta.url), file);
  const original = readFileSync(file, 'utf8');
  const { withLoader, freePort } = await import('../server/start.js');
  const { loaderGate } = await import('../server/loader-tag.js');
  const port = await freePort(56200);
  const site = createServer((req, res) => { res.writeHead(req.url === '/' ? 200 : 404, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end(req.url === '/' ? withLoader(readFileSync(file, 'utf8'), loaderGate({ port, name: 'manual' })) : ''); }).listen(0, '127.0.0.1');
  await once(site, 'listening');
  const origin = 'http://localhost:' + site.address().port;
  let child, browser;
  t.after(async () => {
    try { await browser?.close(); }
    finally { await stopPreview(child); site.closeAllConnections(); site.close(); cleanup(); }
  });
  ({child} = await startPreview(CLI, 'serve', '--origin', origin, '--name', 'manual', '--port', String(port), '--src', app));
  browser = await chromium.launch();

  const p = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  p.setDefaultTimeout(15000);
  await p.goto(origin);
  await p.waitForFunction(() => window.__SAT_REVIEW__);
  await p.keyboard.press('Control+Shift+f');
  await p.locator('[data-review=inbox]').waitFor();
  await p.locator('.featured .cta').click();
  const field = p.locator('[data-annotation-popup] textarea');
  await field.fill('Say "Try it free" here');
  await field.press('Enter');
  await field.waitFor({ state: 'hidden' });
  await p.locator('[data-review=inbox][data-unsent="1"]').waitFor();
  await p.locator('[data-review=inbox]').press('Enter');
  await p.keyboard.press('Control+Enter');
  await p.locator('[data-review=inbox][data-state=sent]').waitFor();

  const run = (...a) => new Promise(done => {
    const c = spawn(process.execPath, ['--no-warnings', CLI, 'feedback', 'manual', ...a, '--src', app], { env: process.env });
    let out = ''; c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; }); c.on('close', code => done({ code, out }));
  });
  const [note] = JSON.parse(cli(['feedback', 'manual', 'json', '--sent']).out);
  const recorded = await run('check', note.id, '--before', '--goal', 'copy equals Try it free');
  assert.equal(recorded.code, 0, recorded.out);
  assert.match(recorded.out, /Wording equals Try it free/);

  writeFileSync(file, original.replace('Start free trial', 'Try it free')); // the other plan's button
  const wrong = await run('check', note.id);
  assert.equal(wrong.code, 1, wrong.out);
  assert.match(wrong.out, /FAILED: Wording/);
  const refused = await run('resolve', note.id, 'Done');
  assert.equal(refused.code, 1);
  assert.match(refused.out, /the check failed/);

  const at = original.lastIndexOf('Start free trial');
  writeFileSync(file, original.slice(0, at) + 'Try it free' + original.slice(at + 16));
  const right = await run('check', note.id);
  assert.equal(right.code, 0, right.out);
  const closed = await run('resolve', note.id, 'The Team button says Try it free');
  assert.match(closed.out, /resolved, with the check attached/, closed.out);

  await p.reload();
  await p.waitForFunction(() => window.__SAT_CHECK__?.count() === 1);
  await p.evaluate(() => window.__SAT_CHECK__.start());
  const card = p.getByRole('dialog', { name: 'Check the fix' });
  await card.getByText('Browser checks passed').waitFor();
  await card.getByText('Wording').waitFor();
  assert.equal(await card.getByRole('button', { name: 'Retry' }).count(), 0, 'no live agent to retry with');
  await card.getByRole('button', { name: 'Not yet' }).waitFor();
  if (process.env.SHOW_AND_TELL_SCREENSHOTS) await p.screenshot({ path: join(process.env.SHOW_AND_TELL_SCREENSHOTS, 'manual-check.png') });
  await card.getByRole('button', { name: 'Looks right' }).click();
  await p.waitForFunction(() => window.__SAT_CHECK__.count() === 0);
});
