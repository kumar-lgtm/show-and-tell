#!/usr/bin/env node
// How often is Check right? Runs the real planner output and the real Chromium
// verifier over notes with a known-good edit and known-bad ones.
//
//   node scripts/eval-verification.mjs [--plan codex|claude] [--set tuned|held|reviewed] [--only id,id]
//
// --plan asks that signed-in CLI to translate each note and saves its answers in
// test/fixtures/verification/plans.json. Without it the saved answers are used,
// so a verifier change is compared on the same plans and nothing leaves the
// machine. A false pass (a bad edit accepted) is the number that matters most.
import { createServer } from 'node:http';
import { once } from 'node:events';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { sets } from '../test/fixtures/verification/cases.mjs';
import { parseArgs } from '../bin/lib.mjs';
import { planIntent } from '../server/intent.js';
import { snapshot } from '../server/live-check.js';
import { judge } from '../server/verdict.js';
import { provider } from '../server/providers.js';
import { loadPlaywright } from '../server/shots.js';

const file = name => fileURLToPath(new URL('../test/fixtures/verification/' + name, import.meta.url));

async function one(c, { ask, saved, log, browser }) {
  let edit = {};
  const page = c.body || readFileSync(file(c.page), 'utf8');
  const server = createServer((req, res) => {
    let body = page;
    if (edit.html) body = body.replace(...edit.html);
    if (edit.css) body = body.replace('</style>', edit.css + '\n</style>');
    res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(req.url === '/' ? body : '');
  });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + server.address().port, signal = new AbortController().signal;
  const viewport = c.phone ? { width: 390, height: 844 } : { width: 1280, height: 800 };
  let raw;
  try {
    // What a click records: a short path every look-alike shares, the words and the box.
    const tab = await browser.newPage({ viewport });
    await tab.goto(origin);
    const target = await tab.evaluate(at => {
      const el = document.querySelector(at), r = el.getBoundingClientRect(), path = [];
      for (let n = el; n && n !== document.body && path.length < 4; n = n.parentElement) path.unshift(n.classList[0] ? '.' + n.classList[0] : n.localName);
      const text = el.textContent.replace(/\s+/g, ' ').trim();
      return { elementPath: path.join(' > '), element: el.localName + ' "' + text.slice(0, 40) + (text.length > 40 ? '...' : '') + '"',
        boundingBox: { x: r.x + scrollX, y: r.y + scrollY, width: r.width, height: r.height } };
    }, c.at);
    await tab.close();
    const note = { comment: c.say, ...target, url: origin + '/', viewport, reviewContext: { viewport } };
    const plan = await planIntent(note, async job => (raw = ask ? await ask(job) : saved[c.id]), signal);
    const before = await snapshot({ note, origin, src: process.cwd(), signal, plan });
    const rows = [];
    for (const [kind, change] of [...(c.good ? [['good', c.good]] : []), ...Object.entries(c.bad)]) {
      if (change.html && page === page.replace(...change.html)) throw new Error('Edit does not match the page: ' + change.html[0]);
      edit = change;
      const after = await snapshot({ note, origin, src: process.cwd(), signal, plan, before });
      const { status, summary } = judge(plan, note, before, after);
      const row = { id: c.id, kind, human: !!c.human, checks: plan.checks.map(x => [x.metric, x.op, x.scope, x.value].filter(Boolean).join(' ')), status, summary };
      rows.push(row); log(row);
    }
    return { id: c.id, rows, raw };
  } finally { server.closeAllConnections(); server.close(); }
}

export async function evaluate({ ask, saved = {}, only, set = 'tuned', log = () => {}, parallel = 6 } = {}) {
  const queue = sets[set].filter(c => !only || only.includes(c.id)), done = [];
  const browser = await loadPlaywright(process.cwd()).chromium.launch();
  try {
    await Promise.all(Array.from({ length: parallel }, async () => {
      for (let c; (c = queue.shift());) done.push(await one(c, { ask, saved, log, browser }));
    }));
  } finally { await browser.close(); }
  return { rows: done.flatMap(d => d.rows), plans: Object.fromEntries(done.filter(d => d.raw).map(d => [d.id, d.raw])) };
}

export function score(rows) {
  const good = rows.filter(r => r.kind === 'good' && !r.human), bad = rows.filter(r => r.kind !== 'good');
  const n = (list, status) => list.filter(r => r.status === status).length;
  return { good: good.length, goodPassed: n(good, 'passed'), falseFail: n(good, 'failed'), goodToYou: n(good, 'unavailable'),
    bad: bad.length, badCaught: n(bad, 'failed'), falsePass: n(bad, 'passed'), badToYou: n(bad, 'unavailable') };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.env.SHOW_AND_TELL_DEBUG = '1'; // a capture that throws is a bug here, not a hand-back
  const args = parseArgs(process.argv.slice(2), {});
  const read = () => existsSync(file('plans.json')) ? JSON.parse(readFileSync(file('plans.json'), 'utf8')) : {};
  const saved = read();
  const { rows, plans } = await evaluate({ saved, ask: args.plan && provider(args.plan).plan, only: args.only?.split(','), set: args.set || 'tuned',
    log: r => console.log([r.id.padEnd(20), r.kind.padEnd(11), r.status.padEnd(12), r.checks.join(', ').padEnd(44), r.summary].join(' ')) });
  if (args.plan) writeFileSync(file('plans.json'), JSON.stringify({ ...read(), ...plans }, null, 1) + '\n');
  console.log(JSON.stringify(score(rows)));
}
