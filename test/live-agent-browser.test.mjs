// The shipped CLI, loader and bundle in Chromium. A deterministic executable
// stands in for Codex so CI never needs credentials or sends feedback off-box.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { join } from 'node:path';
import { writeFileSync, readFileSync } from 'node:fs';

// The server modules cache the store at import time. Initialize the isolated
// store first even if tests run out of order or only one case is selected.
if (process.env.SHOW_AND_TELL_BROWSER_TESTS) {
  const { cleanup } = await import('./_seed.mjs');
  test.after(() => cleanup());
}

test('live demo: send, keep reviewing, pause, answer and retry from the page', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 100000,
}, async t => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { CLI, STORE, cleanup } = await import('./_seed.mjs');
  const executable = join(STORE, 'fake-codex');
  writeFileSync(executable, `#!/usr/bin/env node
const fs = require('node:fs'), args = process.argv;
if (args[2] === 'login') process.exit(0);
if (args[2] !== 'exec' || !args.includes('workspace-write') || !args.includes('--ephemeral')) process.exit(1);
const prompt = fs.readFileSync(0, 'utf8');
const file = args[args.indexOf('--output-last-message') + 1];
const answer = prompt.includes('Use blue please');
const button = prompt.includes('Shorten the trial label');
const retry = prompt.includes('Previous attempt:');
if (answer && !prompt.includes('At annotation (CSS pixels)')) throw Error('missing review context');
if (answer && !prompt.includes('Clean Chromium before:')) throw Error('missing browser context');
let result = { action: 'resolve', message: 'Updated the button.', verification: 'Checked the rendered label.' };
if (button && !fs.existsSync('retried')) {
  fs.writeFileSync('retried','yes');
  result = { action: 'blocked', message: 'Two labels match.', verification: '' };
} else if (!button && !answer) {
  result = { action: 'ask', message: 'Which headline color?', verification: '' };
}
if (result.action === 'resolve') {
  const html = fs.readFileSync('fieldnote.html','utf8');
  const last = (from, to) => { const i = html.lastIndexOf(from); return i < 0 ? html : html.slice(0, i) + to + html.slice(i + from.length); };
  const next = button ? last('Start free trial', 'Try free') :
    html.replace('</head>', '<style>h1{color:blue!important}</style></head>');
  const bad = '<style>@media(max-width:420px){body{min-width:740px}}</style>';
  fs.writeFileSync('fieldnote.html', button ? retry ? html.replace(bad,'').replace('Try free','Try now') : next.replace('</head>',bad+'</head>') : next);
}
fs.appendFileSync('runs', (answer ? 'answer' : button ? 'button' : 'heading') + '\\n');
const tick = setInterval(() => {
  if (fs.existsSync('release')) { clearInterval(tick); fs.writeFileSync(file, JSON.stringify(result)); }
}, 50);
`, { mode: 0o755 });
  const child = spawn(process.execPath, [CLI, 'demo', '--agent', 'codex'], {
    env: { ...process.env, SHOW_AND_TELL_CODEX: executable }, stdio: ['ignore', 'pipe', 'inherit'],
  });
  const browser = await chromium.launch();
  t.after(async () => {
    await browser.close();
    if (child.exitCode === null) { child.kill('SIGTERM'); await once(child, 'exit'); }
    cleanup();
  });
  const origin = await Promise.race([
    once(child.stdout, 'data').then(([b]) => String(b).match(/http:\/\/localhost:\d+/)[0]),
    once(child, 'exit').then(() => { throw new Error('Demo stopped'); }),
  ]);
  const phone = await browser.newPage({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true });
  await phone.goto(origin);
  const launcher = phone.locator('[data-sat-toolbar] .sat-shell').first();
  await launcher.waitFor();
  assert.equal(await phone.evaluate(() => document.documentElement.scrollWidth), 320);
  const bounds = await launcher.boundingBox();
  assert.ok(bounds.y + bounds.height <= 568 && bounds.x + bounds.width <= 320);
  await launcher.tap();
  await phone.locator('[data-review=inbox]').waitFor();
  await phone.locator('[data-review=inbox]').tap();
  await phone.getByRole('button',{name:'Activity',exact:true}).tap();
  const budget=phone.locator('details.policy:has([name=profile])');
  await budget.locator('summary').tap();
  await budget.locator('[name=profile]').selectOption('economy');
  await budget.locator('[name=tokens]').fill('12000');
  await budget.locator('[name=usd]').fill('0.25');
  assert.equal(await budget.locator('[name=runs]').inputValue(),'3');
  await budget.locator('[name=mode]').selectOption('critique');
  assert.ok(await budget.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await budget.getByRole('button',{name:'Save for this project'}).tap();
  await phone.waitForFunction(()=>window.__SAT_AGENT_WORK_STATUS__?.preferences?.mode==='critique');
  await phone.close();

  const p = await browser.newPage({ viewport: { width: 1240, height: 820 } });
  p.setDefaultTimeout(18000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(origin);
  await p.waitForFunction(() => window.__SAT_REVIEW__ && window.__SAT_AGENT_WORK_STATUS__?.connection);
  assert.equal(await p.evaluate(() => localStorage.getItem('feedback-toolbar-reviewer')), null);
  await p.keyboard.press('Control+Shift+f');
  const inboxButton = p.locator('[data-review=inbox]'), activity = p.getByRole('button', {name:'Activity', exact:true});
  const panel = p.getByRole('region', { name: 'Agent activity' });
  const note = async (target, text) => {
    await target.click();
    const field = p.locator('[data-annotation-popup] textarea');
    await field.fill(text);
    await field.press('Enter');
    await field.waitFor({ state: 'hidden' });
    await inboxButton.and(p.locator('[data-unsent="1"]')).waitFor();
  };
  await inboxButton.waitFor();
  assert.equal(await p.locator('[data-review=agent], [data-agent-work-ui] .activity').count(), 0);
  assert.equal(await p.locator('[data-review=done]').count(), 0);
  await inboxButton.click();await activity.click();
  const settings=panel.locator('details.policy:has([name=profile])');
  await settings.locator('summary').click();
  assert.equal(await settings.locator('[name=mode]').inputValue(),'critique');
  await settings.locator('[name=mode]').selectOption('handle');
  await settings.locator('[name=profile]').selectOption('balanced');
  assert.equal(await settings.locator('[name=tokens]').inputValue(),'12000');
  assert.equal(await settings.locator('[name=usd]').inputValue(),'0.25');
  await settings.locator('[name=tokens]').fill('');
  await settings.locator('[name=usd]').fill('');
  await settings.getByRole('button',{name:'Save for this project'}).click();
  await p.waitForFunction(()=>window.__SAT_AGENT_WORK_STATUS__?.preferences?.mode==='handle');
  await p.getByRole('button',{name:'Back to inbox'}).click();
  await inboxButton.click();
  await note(p.locator('h1'), 'Change the headline color');
  await inboxButton.click();
  await p.locator('.send-footer').getByText('Can edit this project.', { exact: false }).waitFor();
  await p.getByRole('button', { name: 'Send 1 to Codex', exact: true }).click();
  await inboxButton.and(p.locator('[data-state=sent]')).waitFor();
  await p.waitForFunction(() => window.__SAT_AGENT_WORK_STATUS__.state === 'working');
  await note(p.locator('button.cta').last(), 'Shorten the trial label');
  await inboxButton.press('Enter');
  await p.keyboard.press('Control+Enter');
  await inboxButton.and(p.locator('[data-state=sent]')).waitFor();
  await inboxButton.click();
  await activity.click();
  await panel.locator('li[data-state=working]').waitFor();
  await panel.locator('li[data-state=queued]').waitFor();
  assert.equal(await p.locator('.bub[data-pose=working]').isVisible(), true);
  assert.equal(await p.locator('.send-footer').isVisible(), false);
  await p.getByRole('button', {name:'Back to inbox'}).click();
  await p.locator('.row .status', {hasText:'Working'}).first().waitFor();
  await activity.click();
  await panel.getByText('Change direction',{exact:true}).click();
  await panel.getByLabel('New direction for this note').fill('Keep the logo.');
  await panel.getByRole('button',{name:'Stop and redirect'}).waitFor();
  await panel.getByText('Change direction',{exact:true}).click();
  await panel.getByText('Pause queue', { exact: true }).click();
  await panel.getByText('Resume', { exact: true }).waitFor();
  const workspace = join(STORE, 'demo-workspace');
  // Deliver the activity update before the matching question thread.
  const sessions = /\/sessions\?author=all$/;
  await p.route(sessions, async route => {
    const response = await route.fetch(), json = await response.json();
    for (const session of json.sessions) for (const note of session.annotations) note.replies = [];
    await route.fulfill({response, json});
  });
  writeFileSync(join(workspace, 'release'), '');
  await panel.getByText('Which headline color?').waitFor();
  assert.equal(readFileSync(join(workspace, 'runs'), 'utf8'), 'heading\n');
  await panel.getByText('Resume', { exact: true }).click();
  await panel.getByText('Retry this note').waitFor();
  await panel.getByText('Answer in inbox').click();
  const question = p.locator('article.question');
  await p.evaluate(()=>window.__SAT_REVIEW__.refresh());
  await p.locator('section.panel[data-mode=inbox][aria-busy=false]').waitFor();
  assert.equal(await question.count(), 0);
  // An earlier background refresh can finish after the fresh thread arrives.
  // Hold only its response, leaving unrelated toolbar requests alone.
  await p.evaluate(async()=>{
    const original=window.fetch, held=Promise.withResolvers(), ready=Promise.withResolvers();
    window.fetch=async (...args)=>{
      const response=await original(...args);
      ready.resolve();
      await held.promise;
      return response;
    };
    try { window.slowRefresh=window.__SAT_REVIEW__.refresh(true); }
    finally { window.fetch=original; }
    window.releaseRefresh=held.resolve;
    await Promise.race([ready.promise,window.slowRefresh.then(()=>{throw Error('Background refresh did not start');})]);
  });
  await p.unroute(sessions);
  await p.evaluate(()=>window.__SAT_REVIEW__.refresh());
  const answer = question.getByRole('button', {name:'Answer', exact:true});
  await answer.waitFor();
  await p.evaluate(async()=>{ window.releaseRefresh(); await window.slowRefresh; });
  assert.equal(await question.count(), 1, 'an older response cannot remove the new question');
  assert.equal(await answer.evaluate(b=>b.getRootNode().activeElement === b), true, 'focus follows the requested question when its thread arrives');
  await answer.click();
  await question.locator('textarea').fill('Use blue please');
  assert.equal(await activity.isDisabled(),true,'an in-progress answer cannot be replaced by Activity');
  await question.getByText('Send answer', { exact: true }).click();
  await p.waitForFunction(() => window.__SAT_AGENT_WORK_STATUS__.notes.some(n => n.status === 'resolved'));
  await activity.click();
  await panel.getByText('Retry this note').click();
  await p.waitForFunction(() => window.__SAT_AGENT_WORK_STATUS__.notes.some(n => n.status === 'review'));
  await panel.locator('li[data-state=review]').getByText('Review result').click();
  const card = p.getByRole('dialog', { name: 'Check the fix' });
  await card.getByText(/overflow grew by .*390 px/).waitFor();
  const image = card.locator('.shot:visible img');
  await image.evaluate(img => img.decode());
  const after = await image.getAttribute('src');
  await card.getByRole('button', { name: 'Before', exact: true }).click();
  await image.evaluate(img => img.decode());
  assert.notEqual(await image.getAttribute('src'), after);
  const capture = async (width, height, phase = 'verification') => {
    await p.setViewportSize({ width, height });
    await p.waitForTimeout(220);
    const bounds = await card.boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= width + 1 && bounds.y >= 0 && bounds.y + bounds.height <= height + 1, JSON.stringify(bounds));
    assert.ok(await card.evaluate(c => c.scrollWidth <= c.clientWidth && c.querySelector('.foot').scrollWidth <= c.clientWidth));
    if (process.env.SHOW_AND_TELL_SCREENSHOTS) await p.screenshot({path: join(process.env.SHOW_AND_TELL_SCREENSHOTS, phase + '-' + width + '.png')});
  };
  await card.getByRole('button', { name: 'After', exact: true }).click();
  for (const size of [[320,568],[390,844],[844,390],[820,980],[1240,820]]) await capture(...size);
  await card.getByRole('button', { name: 'Retry', exact: true }).click();
  await card.getByRole('button', { name: 'Looks right' }).waitFor();
  await card.getByRole('button', { name: 'Close', exact: true }).click();
  await p.waitForFunction(() => window.__SAT_AGENT_WORK_STATUS__.state === 'complete');
  await inboxButton.click();
  await activity.click();
  assert.equal(await panel.locator('li[data-state=resolved]').count(), 2);
  assert.equal(readFileSync(join(workspace, 'runs'), 'utf8'), 'heading\nbutton\nanswer\nbutton\nbutton\n');
  await panel.locator('li[data-state=resolved]').filter({hasText:'Shorten the trial label'}).getByText('Review result').click();
  await card.getByText('Browser checks passed').waitFor();
  await card.getByText(/Attempt 2/).waitFor();
  await image.evaluate(img => img.decode());
  await capture(390,844,'checked');
  await capture(1240,820,'checked');
  await card.getByText('Add detail', { exact: true }).click();
  await card.getByRole('textbox').fill('Use the shorter label here');
  await card.getByRole('button', { name: 'Cancel' }).click();
  await card.getByRole('button', { name: 'Looks right' }).click();
  await card.getByText(/Attempt 1/).waitFor();
  await card.getByRole('button', { name: 'Close', exact: true }).click();
  // Delay committing a text draft. A different reviewer creates a note in
  // that window. Only the draft's actual receipt belongs to this Send.
  await p.waitForFunction(() => window.__SAT_CHECK__?.count() === 1);
  await p.evaluate(() => window.__SAT_EDIT__.toggle(true));
  await p.locator('h1[data-sk-edit]').click();
  await p.keyboard.press('End');
  await p.keyboard.type(' today');
  await inboxButton.and(p.locator('[data-unsent="1"]')).waitFor();
  await inboxButton.click();
  const { seedNote } = await import('./_seed.mjs');
  const { openProject } = await import('../server/agent.js');
  let later;
  await p.route('**/sessions/*/annotations', async route => {
    if (route.request().method() === 'POST' && route.request().postDataJSON().kind === 'edit')
      later = await seedNote('demo', { comment: 'Second tab, still drafting' });
    await route.continue();
  });
  await p.getByRole('button', { name: 'Send 1 to Codex', exact: true }).click();
  await p.waitForFunction(() => window.__SAT_AGENT_WORK_STATUS__.notes.length === 3);
  const round = openProject('demo').round();
  assert.ok(later && !round.noteIds.includes(later.id));
  assert.equal(round.noteIds.length, 1);
  assert.equal(openProject('demo').get(round.noteIds[0]).kind, 'edit');
  assert.equal(await p.evaluate(() => window.__SAT_CHECK__.count()), 1);
  const checked = await p.evaluate(() => window.__SAT_AGENT_WORK_STATUS__.notes.filter(n => n.status === 'resolved'));
  const retry = checked.map(n => openProject('demo').get(n.id)).find(n => n.proof.attempt === 2);
  assert.equal(retry.verdict.verdict, 'looks-right');
  assert.equal(retry.proof.status, 'passed');
  assert.deepEqual(retry.proof.widths, [1240, 390]);
  assert.ok(retry.reviewContext?.box && retry.reviewContext?.style.fontSize);
  assert.ok(retry.shots?.before?.width && retry.shots?.after?.width);
  await p.waitForFunction(() => window.__SAT_AGENT_WORK_STATUS__.state === 'needs-input');
  assert.deepEqual(errors, []);
});

test('clean Chromium verifies exact copy, respects display preferences, and contains network and console data', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 60000,
}, async t => {
  const { createServer } = await import('node:http');
  const { snapshot, compare, contextText } = await import('../server/live-check.js');
  const hits = [];
  async function start(handler) {
    const server = createServer(handler);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    t.after(() => { server.closeAllConnections(); server.close(); });
    return 'http://127.0.0.1:' + server.address().port;
  }
  const other = await start((req,res) => { hits.push('other'); res.end(); });
  let title = 'First';
  const origin = await start((req,res) => {
    if (req.method !== 'GET' || req.url.startsWith('/__ag')) hits.push(req.url);
    if (req.url === '/redirect') { res.writeHead(302,{ Location: other }); return res.end(); }
    res.setHeader('content-type','text/html');
    res.end(`<!doctype html><meta name="viewport" content="width=device-width"><style>
      h1 { display:none }
      @media (prefers-color-scheme:dark) and (prefers-reduced-motion:reduce) {h1{display:block}}
      </style><h1>${title}</h1><input value="private form">
      <script src="${other}/loader.js?name=demo" onerror="document.querySelector('h1').remove()"></script>
      <script src="${other}/unrelated.js" onload="document.querySelector('h1').remove()"></script>
      <script>fetch('/write',{method:'POST'}).catch(()=>{});fetch('/__ag/sessions').catch(()=>{});
      fetch('/redirect').catch(()=>{});fetch('${other}').catch(()=>{});
      ${title === 'Broken' ? "console.error('private console')" : ''}</script>`);
  });
  const note = { url: origin + '/current', page: other, elementPath: 'h1', viewport: { width: 390, height: 844 },
    reviewContext: { dark: true, reducedMotion: true }, edit: { from: 'First', to: 'Updated' } };
  const load = before => snapshot({ note, origin, signal: new AbortController().signal, before });
  const before = await load();
  assert.ok(before.frames?.[0]?.found, before.problem);
  title = 'Broken';
  const broken = await load(before);
  assert.match(compare(before, broken).summary, /requested text/);
  assert.doesNotMatch(contextText(note, broken), /private console|private form/);
  note.edit.to = title;
  const result = compare(before, await load(before));
  assert.equal(result.status, 'failed');
  assert.match(result.summary, /browser error/);
  assert.doesNotMatch(JSON.stringify(result), /private console/);
  note.edit.to = title = 'Updated';
  const fixed = compare(before, await load(before));
  assert.equal(fixed.status, 'passed', fixed.summary);
  assert.deepEqual(fixed.widths, [390, 1280]);
  assert.deepEqual(hits, []);
});

test('local-only demo applies real text and mixed preview drafts with zero runs', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 100000,
}, async t => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { CLI, STORE, cleanup } = await import('./_seed.mjs');
  const browser = await chromium.launch();
  const child = spawn(process.execPath, [CLI, 'demo', '--agent', 'local'], {
    env: { ...process.env, SHOW_AND_TELL_CODEX: join(STORE, 'no-cli') }, stdio: ['ignore','pipe','inherit'],
  });
  t.after(async () => {
    await browser.close();
    if (child.exitCode === null) { child.kill('SIGTERM'); await once(child,'exit'); }
    cleanup();
  });
  const origin = await Promise.race([
    once(child.stdout, 'data').then(([b]) => String(b).match(/http:\/\/localhost:\d+/)[0]),
    once(child, 'exit').then(() => { throw new Error('Local demo stopped'); }),
  ]);
  const p = await browser.newPage();
  p.setDefaultTimeout(14000);
  await p.goto(origin);
  await p.waitForFunction(()=>window.__SAT_AGENT_WORK_STATUS__?.localOnly);
  await p.keyboard.press('Control+Shift+f');
  await p.locator('[data-mode=edit]').click();
  await p.locator('.lede').fill('For small teams starting out.');
  await p.locator('.lede').blur();
  await p.locator('[data-review=inbox]').click();
  await p.locator('.send-footer').getByText(/Local edits only · Review each change/).waitFor();
  let deliveries=0;
  p.on('request',r=>{ if (r.url().endsWith('/agent-work/send')) deliveries++; });
  await p.route('**/__ag/agent-work',route=>route.abort());
  await p.locator('.send-footer').getByText(/Waiting for review settings/).waitFor();
  assert.ok(await p.locator('.send-footer [data-focus=send]').isDisabled());
  await p.keyboard.press('Control+Enter');
  await p.unroute('**/__ag/agent-work');
  await p.locator('.send-footer').getByText(/Local edits only · Review each change/).waitFor();
  assert.equal(deliveries,0);
  await p.keyboard.press('Control+Enter');
  await p.waitForFunction(()=>window.__SAT_AGENT_WORK_STATUS__.notes?.some(n=>['review','failed'].includes(n.status)),
    undefined,{timeout:35000});
  const {notes,usage}=await p.evaluate(()=>window.__SAT_AGENT_WORK_STATUS__);
  assert.equal(notes[0].status,'review',JSON.stringify(notes));
  assert.equal(usage.runs,0);assert.equal(usage.local,1);
  assert.match(readFileSync(join(STORE,'demo-workspace','fieldnote.html'),'utf8'),/<p class="lede">For small teams starting out\.<\/p>/);

  // A clean page, with the first edit already applied. Save a combination,
  // check that the preview was removed, and only then explicitly Send it.
  const file=join(STORE,'demo-workspace','fieldnote.html');
  const source=readFileSync(file,'utf8');
  await p.reload();
  await p.waitForFunction(()=>window.__SAT_AGENT_WORK_STATUS__?.localOnly);
  const bar=p.locator('[data-sat-toolbar] .sat-shell').first();
  if (!/expanded/.test(await bar.getAttribute('class'))) await p.keyboard.press('Control+Shift+f');
  await p.locator('[data-review=more]').click();
  await p.getByRole('menuitem',{name:/Try variations/}).click();
  const choose=name=>p.getByRole('button',{name,exact:true}).click();
  await p.getByRole('slider',{name:'Card spacing'}).press('End');
  await choose('Preview A');
  await p.getByRole('slider',{name:'Corners'}).press('Home');
  await choose('Mix');
  await p.getByRole('combobox',{name:'Card spacing source'}).selectOption('B');
  await choose('Save as note');
  await p.getByText(/--plan-gap from 20px to 36px/).first().waitFor();
  assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--plan-gap').trim()),'20px');
  assert.equal(readFileSync(file,'utf8'),source);
  await p.locator('.send-footer [data-focus=send]').click();
  await p.waitForFunction(()=>window.__SAT_AGENT_WORK_STATUS__.notes?.some(n=>
    n.title.includes('--plan-gap') && ['review','failed','resolved'].includes(n.status)),undefined,{timeout:35000});
  const changed=await p.evaluate(()=>window.__SAT_AGENT_WORK_STATUS__);
  assert.equal(changed.notes.find(n=>n.title.includes('--plan-gap')).status,'review',JSON.stringify(changed.notes));
  assert.equal(changed.usage.runs,0);
  assert.equal(changed.usage.local,2);
  const {cli}=await import('./_seed.mjs');
  const feedback=cli(['feedback','demo','json','--all']);
  assert.equal(feedback.code,0,feedback.err);
  const list=JSON.parse(feedback.out);
  const edit=list.find(n=>n.kind==='edit');
  assert.ok(edit.reviewContext.view);
  assert.equal(edit.reviewContext.view.motion,undefined,'the editing highlight is not a project animation');
  assert.doesNotMatch(edit.proof.summary,/animation could not be held/);
  const mix=list.find(n=>n.variation?.choice==='Mix');
  assert.ok(mix.reviewContext.view);
  assert.ok(mix.proof.requiresApproval);
  assert.equal(mix.proof.intent.checks.find(c=>c.label==='Preview values').status,'passed',mix.proof.summary);
  const inbox=cli(['direction','inbox','--html','--project','demo']);
  assert.equal(inbox.code,0,inbox.err);
  assert.ok(inbox.out.includes('Preview values · passed · Matched at both widths.'));
  assert.equal(readFileSync(file,'utf8'),source.replace('--plan-gap: 20px','--plan-gap: 36px').replace('--plan-radius: 12px','--plan-radius: 0px'));
});

test('Mix only writes the stylesheet actually loaded at both widths', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 60000,
}, async t => {
  const {createServer}=await import('node:http');
  const {mkdtempSync,realpathSync,rmSync}=await import('node:fs');
  const {tmpdir}=await import('node:os');
  const {snapshot}=await import('../server/live-check.js');
  const {localEdit}=await import('../server/local-edit.js');
  const {variationComment,matchesVariation}=await import('../server/variation.js');
  const root=realpathSync(mkdtempSync(join(tmpdir(),'mix-source-')));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  const css=':root { --gap: 20px; }';
  const candidate=join(root,'archive.css');
  writeFileSync(candidate,css);
  writeFileSync(join(root,'live.min.css'),css);
  const optIn='<script>window.__SHOW_AND_TELL__={parameters:[{property:"--gap",min:10,max:50}]}</script>';
  let sheet='live.min.css', served=css;
  const server=createServer((req,res)=>{
    if (req.url==='/') {
      res.writeHead(200,{'Content-Type':'text/html'});
      return res.end('<!doctype html><link rel="stylesheet" href="/'+sheet+'">'+optIn+'<p>Plans</p>');
    }
    res.writeHead(200,{'Content-Type':'text/css'}); res.end(served);
  });
  server.listen(0,'127.0.0.1'); await once(server,'listening');
  t.after(()=>{ server.closeAllConnections(); server.close(); });
  const origin='http://127.0.0.1:'+server.address().port;
  const variation={choice:'Mix',changes:[{property:'--gap',from:'20px',to:'26px'}]};
  const note={id:'pick',author:'reviewer',status:'pending',kind:'feedback',elementPath:'html',
    url:origin+'/',comment:variationComment(variation),variation};
  const capture=async()=>{
    const result=await snapshot({note,src:root,origin,signal:AbortSignal.timeout(15000)});
    assert.ok(matchesVariation(variation,result,'from'),result.problem);
    return result;
  };
  const apply=before=>localEdit({root},note,{before});
  const ignored=await capture();
  assert.equal(await apply(ignored),null,'an unused match cannot stand in for ignored CSS');
  assert.equal(readFileSync(candidate,'utf8'),css);
  assert.equal(readFileSync(join(root,'live.min.css'),'utf8'),css);
  sheet='archive.css'; served=css+' /* transformed */';
  assert.equal(await apply(await capture()),null,'the path alone is insufficient');
  served=css;
  const exact=await capture();
  assert.equal(await apply({frames:[exact.frames[0],ignored.frames[1]]}),null,'both captures must agree');
  assert.equal(readFileSync(candidate,'utf8'),css);
  assert.ok(await apply(exact));
  assert.equal(readFileSync(candidate,'utf8'),css.replace('20px','26px'));
});
