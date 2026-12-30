// Live review from a real tab. The isolated server changes its own test
// page instead of running a paid session. All measurements are Chromium's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { createRequire } from 'node:module';
import { join } from 'node:path';

test('record, replay, reject a cosmetic change, then accept a compact mobile navigation', {
  skip: !process.env.SHOW_AND_TELL_BROWSER_TESTS, timeout: 110000,
}, async t => {
  const { chromium } = createRequire(import.meta.url)(process.env.SHOW_AND_TELL_PLAYWRIGHT || 'playwright');
  const { STORE, cleanup, uniqueName } = await import('./_seed.mjs');
  const { createLiveAgent } = await import('../server/live-agent.js');
  const { openProject } = await import('../server/agent.js');
  const { createReviewApp } = await import('../server/app.js');
  const { snapshot } = await import('../server/live-check.js');
  const name = uniqueName('intent');
  let app, phase = 0;
  const inputs = [], hits = [];
  const server = createServer((req, res) => {
    if (/^\/(?:__|loader\.js|show-and-tell\.js)/.test(req.url)) return app.handler(req, res);
    if (req.method !== 'GET' || req.url === '/save') hits.push(req.url);
    res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' });
    res.end(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">
      <style>
      body{font:16px system-ui;margin:24px;background:#f7f6f2;color:#143e31}
      button,summary{font:inherit;color:inherit;min-height:44px;cursor:pointer}
      button{background:transparent;border:0;border-radius:7px;padding:0 12px}
      button[aria-selected=true]{background:#d4e6d9}details{margin-top:12px}
      nav{height:72px;display:flex;align-items:center;justify-content:space-around;background:#173b32;color:white;border-radius:10px}
      @media(max-width:599px){nav{height:${phase >= 2 ? 52 : 72}px;background:${phase ? '#235c50' : '#163d35'}}}
      </style>
      <script src="/loader.js"></script>
      <h1>Billing</h1>
      <button role="tab" aria-selected="false" onclick="this.setAttribute('aria-selected','true');document.querySelector('details').hidden=false">Annual</button>
      <details hidden><summary>Comparison</summary>
      <button aria-expanded="false" onclick="this.setAttribute('aria-expanded','true');document.querySelector('nav').hidden=false">Show options</button>
      <nav hidden id="plans" style="display:none"><button>Starter</button><button>Team</button><button>Plus</button></nav></details>
      <script>
      const trigger = document.querySelector('button[aria-expanded]');
      trigger.addEventListener('click', () => {
        document.querySelector('nav').style.removeProperty('display');
        ${phase === 3 ? "fetch('/save',{method:'POST'}).catch(()=>{})" : ''}
      });
      if (${phase === 4}) trigger.remove();
      if (${phase === 5}) trigger.after(trigger.cloneNode(true));
      </script>
      <p>Compare plan features and billing periods.</p>
      <button id="help" onclick="document.querySelector('dialog').showModal()">Open help</button>
      <dialog>Help</dialog>
      <div style="margin-top:160px" data-private><button aria-pressed="false" onclick="this.setAttribute('aria-pressed','true')">Private control</button></div>
      <input aria-label="Private">
      <button aria-pressed="false" onclick="this.setAttribute('aria-pressed','true')">Delete everything</button>`);
  });
  server.listen(0, '127.0.0.1');
  await once(server,'listening');
  const origin = 'http://127.0.0.1:' + server.address().port;
  const liveAgent = createLiveAgent({ name, src: STORE, origin, agent: 'claude',
    planner: async () => { throw new Error('Simple requests should be local'); },
    run: async ({feedback}) => {
      inputs.push(feedback);
      phase++;
      return { action: 'resolve', message: 'Updated the navigation.', verification: 'Checked the mobile layout.' };
    },
  });
  app = createReviewApp({ name, base: origin, origins: [origin], liveAgent });
  const browser = await chromium.launch();
  t.after(async () => {
    liveAgent.close(); await browser.close(); server.closeAllConnections(); server.close(); cleanup();
  });
  const p = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  p.setDefaultTimeout(15000);
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  await p.goto(origin);
  await p.waitForFunction(() => window.__SAT_AGENT_WORK_STATUS__?.connection);
  await p.getByLabel('Private', { exact: true }).fill('private input');
  await p.getByText('Private control').tap();
  await p.getByText('Delete everything').tap();
  await p.evaluate(() => { document.querySelector('input').value = ''; window.scrollTo(0,0); });
  await p.getByText('Annual').tap();
  await p.getByText('Comparison', { exact: true }).press('Enter');
  await p.getByText('Show options').tap();
  await p.locator('#help').tap();
  await p.waitForTimeout(850);
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+Shift+f');
  const inbox = p.locator('[data-review=inbox]');
  await inbox.waitFor();
  await p.locator('#plans').tap({ position: { x: 6, y: 33 } });
  const field = p.locator('[data-annotation-popup] textarea');
  await field.fill('Make the navigation more compact on mobile');
  await field.press('Enter');
  await inbox.and(p.locator('[data-unsent="1"]')).waitFor();
  await inbox.click();
  const path = p.locator('.replay-steps');
  await path.waitFor();
  assert.match(await path.innerText(), /Switch tab.*Open details.*Expand panel/);
  const project = openProject(name);
  const note = project.items()[0];
  assert.deepEqual(note.reviewContext.replay.steps.map(s=>s.kind), ['tab','details','expand']);
  assert.doesNotMatch(JSON.stringify(note.reviewContext.replay), /private|Delete|Annual|Comparison|Show options/);
  const capture = async id => {
    if (!process.env.SHOW_AND_TELL_SCREENSHOTS) return;
    await p.waitForTimeout(240);
    await p.screenshot({path:join(process.env.SHOW_AND_TELL_SCREENSHOTS,'intent-' + id + '.png')});
  };
  await capture('inbox');
  await p.getByRole('button', { name: 'Send 1 to Claude' }).click();
  const open = async () => {
    // Each of the two clean captures has its own 14s limit, followed by a poll.
    await p.waitForFunction(() => window.__SAT_CHECK__?.count() === 1, undefined, {timeout:35000})
      .catch(e => { throw new Error(e.message + JSON.stringify(liveAgent.status())); });
    await p.evaluate(()=>window.__SAT_CHECK__.start());
  };
  await open();
  const card = p.getByRole('dialog',{name:'Check the fix'});
  await capture('failed');
  const first = project.get(note.id);
  assert.equal(first.status,'acknowledged',JSON.stringify(first.proof));
  assert.equal(first.proof.status,'failed',JSON.stringify(first.proof));
  assert.equal(first.proof.intent.checks[0].status,'failed');
  assert.ok(first.proof.replay.before.complete && first.proof.replay.after.complete);
  assert.match(inputs[0], /Switch tab → Open details → Expand panel/);
  assert.doesNotMatch(inputs[0], /private input/);
  await card.getByRole('button', { name: 'Retry', exact: true }).click();
  await card.waitFor({state:'hidden'});
  await open();
  const second = project.get(note.id);
  assert.equal(second.status,'resolved',JSON.stringify(second.proof));
  assert.match(second.proof.intent.checks[0].detail,/72 → 52/);
  assert.equal(second.proof.intent.checks.find(c=>c.label.includes('Layout')).detail,'Unchanged');
  assert.equal(second.proof.intent.checks.find(c=>c.label.includes('Smallest control')).status,'passed');
  assert.match(inputs[1],/Previous browser check/);
  await card.getByText('Browser checks passed').waitFor();
  await capture('passed');
  const summary = card.locator('.replay summary');
  await summary.press('Enter');
  await card.locator('.replay[open]').waitFor();
  // The page moving on redraws the card: what was opened stays open, and the keyboard stays there.
  await p.evaluate(() => document.dispatchEvent(new Event('show-and-tell:fresh'))); await p.waitForTimeout(100);
  assert.equal(await card.locator('.replay[open]').count(), 1); assert.equal(await summary.evaluate((n) => { const a = n.getRootNode().activeElement; return a === n || `${a?.outerHTML?.slice(0, 160)} · connected ${n.isConnected} · ${document.activeElement?.localName}`; }), true);
  assert.equal(await card.locator('.replay td', {hasText:'Done'}).count(),6);
  await p.waitForTimeout(200);
  assert.ok(await card.locator('.replay table').evaluate(table =>
    table.getBoundingClientRect().bottom <= table.closest('.main').getBoundingClientRect().bottom + 1));
  await capture('expanded');
  for (const [width,height] of [[320,568],[844,390],[1280,800]]) {
    await p.setViewportSize({width,height}); await p.waitForTimeout(320);
    const rect = await card.boundingBox();
    assert.ok(rect.y >= 0 && rect.x >= 0 && rect.y+rect.height <= height+1 && rect.x+rect.width <= width+1, JSON.stringify(rect));
    assert.ok(await card.evaluate(c=>c.scrollWidth <= c.clientWidth && c.querySelector('.main').scrollWidth <= c.querySelector('.main').clientWidth));
    await capture(width);
  }
  await card.getByRole('button', {name:'Looks right'}).click();
  await card.waitFor({state:'hidden'});
  // A desktop review requesting a phone fix compares the phone, while the
  // unchanged desktop frame remains a required guard.
  const { compare } = await import('../server/live-check.js');
  const { evaluateIntent } = await import('../server/intent.js');
  const plan = second.proof.intent.plan;
  const desktop = { ...note, viewport: { width: 1280, height: 800 }, reviewContext: { ...note.reviewContext, touch: false } };
  const options = { note: desktop, origin, src: STORE, signal: new AbortController().signal, plan };
  phase = 0;
  const before = await snapshot(options);
  phase = 2;
  const after = await snapshot({ ...options, before });
  assert.deepEqual(after.frames.map(f=>f.viewport.width),[390,1280]);
  assert.equal(compare(before,after).status,'passed');
  assert.ok(evaluateIntent(plan,desktop,before,after).checks.every(c=>c.status === 'passed'));
  for (const [state, status] of [[3,'blocked'],[4,'missing'],[5,'ambiguous']]) {
    phase = state;
    const shot = await snapshot({note,origin,src:STORE,signal:new AbortController().signal});
    assert.equal(shot.frames?.[0]?.replay?.steps[2].status,status,shot.problem);
    assert.ok(!shot.frames[0].buf);
  }
  assert.deepEqual(hits,[]);
  assert.deepEqual(errors,[]);
});
