// The decisions waiting across local projects, as one HTML file to read offline.
//
// A snapshot, never a control: it changes no note and loads nothing. Everything
// from a note is written as escaped text. The page's script and style are fixed
// text, and the CSP allows those two by hash and pictures by data: only.
import { createHash } from 'node:crypto';
import { sniff } from './shots.js';

const MAX_PICTURE = 512 * 1024; // each, the same as attempts.js keeps
const REFERENCE = /^[a-z0-9-]+\/[A-Za-z0-9_-]{1,80}$/; // nothing a shell would act on when pasted

const ACTIONS = new Map([
  ['check', { name: 'Check', lead: 'Check result', missing: 'No evidence summary was saved.',
    where: 'Open the live page and choose Looks right or Not yet in Check.' }],
  ['approve plan', { name: 'Approve plan', lead: 'The agent’s plan', missing: 'The plan is missing from this snapshot.',
    where: 'Open the live page and choose Go ahead, or reply with a change, under Needs you.' }],
  ['answer', { name: 'Answer', lead: 'The agent asks', missing: 'The question is missing from this snapshot.',
    where: 'Open the live page and reply under Needs you.' }],
  ['check local store', { name: 'Check local store', lead: 'What happened', store: true,
    missing: 'This project’s saved notes could not be read, so its decisions are not in this snapshot.',
    where: 'Look at this project’s local store in the terminal, then make a new snapshot.' }],
]);
const OTHER = { name: 'Other', lead: 'Details', missing: 'Nothing else was recorded.', where: 'Look at this note on the live page.' };

const ENTITIES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escape = (value) => value.replace(/[&<>"']/g, (c) => ENTITIES[c]);
const text = (value) => typeof value === 'string' || typeof value === 'number' ? String(value).trim() : '';
/** Text from a note. dir="auto" keeps right-to-left characters from reordering what is around it. */
const note = (tag, value, attributes = '') => `<${tag} data-find dir="auto" ${attributes}>${escape(value)}</${tag}>`;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

function time(ms) {
  const date = new Date(typeof ms === 'number' ? ms : NaN);
  if (Number.isNaN(date.getTime())) return 'Time not recorded';
  const iso = date.toISOString();
  return `<time datetime="${iso}">${iso.slice(0, 16).replace('T', ' ')} UTC</time>`;
}

/** {src} for a picture small enough to inline, {why} for one that is not there. */
function picture(value) {
  if (value == null || value.length === 0) return { why: 'No picture saved' };
  if (!(value instanceof Uint8Array)) return { why: 'Left out: not a PNG or JPEG' };
  if (value.length > MAX_PICTURE) return { why: 'Left out: larger than 512 KiB' };
  const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength); // SQLite returns a plain Uint8Array
  const type = sniff(buf);
  if (!type) return { why: 'Left out: not a PNG or JPEG' };
  return { src: `data:image/${type === 'jpg' ? 'jpeg' : 'png'};base64,${buf.toString('base64')}` };
}

function pictures(row, expected) {
  if (row.before == null && row.after == null) {
    return expected ? '<p class="shots none">No before or after picture was saved. Compare this one on the live page.</p>' : '';
  }
  const figure = (label, { src, why }) => `<figure><figcaption>${label}</figcaption>${src
    ? `<button type="button" class="shot" data-label="${label}" aria-label="Open the ${label.toLowerCase()} picture"><img alt="" src="${src}"></button>`
    : `<p class="none">${why}</p>`}</figure>`;
  return `<div class="shots">${figure('Before', picture(row.before))}${figure('After', picture(row.after))}</div>`;
}

function item(row, index) {
  const kind = ACTIONS.get(row.action) || OTHER;
  const project = text(row.project), id = text(row.id), title = text(row.title), summary = text(row.summary);
  let lead = text(row.detail);
  // The inbox cuts a check's detail short; the summary is the same words in full.
  if (row.action === 'check' && summary.startsWith(lead)) lead = summary;
  const reference = REFERENCE.test(`${project}/${id}`) ? `${project}/${id}` : '';
  const fact = (label, value, missing = '') => value || missing
    ? `<div><dt>${label}</dt>${value ? note('dd', value) : `<dd class="quiet">${missing}</dd>`}</div>` : '';
  const absent = kind.store ? '' : 'Not recorded';

  return `<li data-project="${escape(project)}" data-action="${kind.name}"><article aria-labelledby="item-${index}">
<div class="meta"><p class="action">${kind.name}</p>${note('p', project || 'Unnamed project')}<p class="quiet">${time(row.updatedAt)}</p></div>
<div class="body">
${kind.store ? `<h2 id="item-${index}">Local store needs a look</h2>`
    : `<p class="label">Original request</p>
${title ? note('h2', title, `id="item-${index}" class="clamp"`) : `<h2 id="item-${index}" class="quiet">Not included in this snapshot</h2>`}`}
<p class="label">${kind.lead}</p>
${lead ? note('p', lead, 'class="clamp"') : `<p class="quiet">${kind.missing}</p>`}
<details><summary>Details</summary><dl>
${fact('Evidence summary', summary === lead ? '' : summary)}${fact('Page', text(row.page), absent)}${fact('Note', id, absent)}${fact('Attempt', text(row.attempt))}
<div><dt>Where to act</dt><dd>${kind.where}</dd></div></dl></details>
${reference ? `<p class="reference"><code>${reference}</code> <button type="button" class="copy" aria-label="Copy reference ${reference}" hidden>Copy reference</button></p>` : ''}
</div>
${pictures(row, row.action === 'check')}
</article></li>`;
}

function filters(rows) {
  const count = new Map();
  for (const row of rows) {
    const { name } = ACTIONS.get(row.action) || OTHER;
    count.set(name, (count.get(name) || 0) + 1);
  }
  const choice = (value, label, n) => `<label><input type="radio" name="action" value="${value}"${value ? '' : ' checked'}><span>${label} <b>${n}</b></span></label>`;
  const names = [...new Set(rows.map((row) => text(row.project)))].sort();
  // An unnamed project's value is a space: "" already means every project.
  const options = names.map((name) => `<option value="${escape(name) || ' '}">${escape(name) || 'Unnamed project'}</option>`);
  return `<section id="filters" aria-label="Filter this snapshot" hidden>
<fieldset><legend>Action</legend>${choice('', 'All', rows.length)}${[...ACTIONS.values(), OTHER].filter(({ name }) => count.has(name))
    .map(({ name }) => choice(name, name, count.get(name))).join('')}</fieldset>
<label class="field">Project <select id="project" autocomplete="off"><option value="">All projects</option>${options.join('')}</select></label>
<label class="field">Search <input id="search" type="search" autocomplete="off" placeholder="Request, page or note id"></label>
</section>`;
}

const STYLE = `
:root{color-scheme:light;--paper:#fffcf5;--shade:#f6efe0;--line:#dfd4bf;--ink:#1d1a2f;--quiet:#594e62;--tomato:#ff5436}
*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0 auto;padding:clamp(20px,4vw,56px) clamp(16px,4vw,40px);max-width:1160px;background:var(--paper);color:var(--ink);font:16px/1.5 "DM Sans",system-ui,sans-serif;overflow-wrap:anywhere}
h1,h2,p,dl,dd,figure,fieldset{margin:0;padding:0;border:0}
h1{font-size:clamp(30px,5vw,44px);line-height:1.1;letter-spacing:-.02em}
h2{font-size:19px;line-height:1.35;text-wrap:pretty}
button,select,input{font:inherit;color:inherit}
button,select,[type=search]{min-height:44px;border:1px solid var(--quiet);border-radius:8px;background:var(--paper);padding:0 14px}
button{cursor:pointer}button:hover{background:var(--shade)}
:focus-visible,input:focus-visible+span{outline:3px solid var(--ink);outline-offset:2px}
.quiet,.label,legend,.field,dt,figcaption{color:var(--quiet)}
.label,legend,.field,dt,figcaption{font-size:13px}
.notice{margin:16px 0 28px;padding-left:14px;border-left:3px solid var(--tomato);max-width:72ch}.notice p+p{margin-top:4px}
#filters{display:flex;flex-wrap:wrap;gap:16px 20px;align-items:end;margin-bottom:20px}
fieldset{display:flex;flex-wrap:wrap;gap:8px;min-width:0;flex:1 1 100%}legend{margin-bottom:4px}
fieldset label{position:relative}fieldset input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
fieldset span{display:flex;align-items:center;gap:8px;min-height:44px;padding:0 14px;border:1px solid var(--line);border-radius:8px}
fieldset b{font-weight:400;font-variant-numeric:tabular-nums}
fieldset input:checked+span{background:var(--ink);border-color:var(--ink);color:var(--paper)}
.field{display:grid;gap:4px;flex:1 1 220px;min-width:0}.field select,.field input{width:100%;min-width:0;font-size:16px;color:var(--ink)}
#list{list-style:none;margin:12px 0 0;padding:0}
article{display:grid;grid-template-columns:150px minmax(0,1fr) 320px;gap:12px 32px;padding:24px 0;border-top:1px solid var(--ink)}
.action{font-weight:700}.action::before{content:"";display:inline-block;width:9px;height:9px;margin-right:8px;background:var(--tomato)}
.meta{font-size:14px}
.body .label:not(:first-child){margin-top:12px}
.clamp{white-space:pre-line;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;overflow:hidden}
article:has(details[open]) .clamp{display:block}
summary{display:flex;align-items:center;gap:8px;width:fit-content;min-height:44px;margin-top:4px;cursor:pointer;font-weight:600}
summary::-webkit-details-marker{display:none}summary::before{content:"+";width:1ch}details[open] summary::before{content:"−"}
dl{display:grid;gap:10px;padding:2px 0 12px}dd{white-space:pre-line}
.reference{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}code{font:14px/1.5 ui-monospace,monospace}
.shots{display:grid;grid-template-columns:1fr 1fr;gap:12px;align-content:start}
figcaption{margin-bottom:4px}
.shot{display:block;width:100%;height:170px;padding:4px;border-color:var(--line);background:var(--shade);cursor:zoom-in}
.shot img{display:block;width:100%;height:100%;object-fit:contain}
.none{padding:12px;border:1px dashed var(--quiet);border-radius:8px;color:var(--quiet);font-size:14px}p.shots{display:block;align-self:start}
#said{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.empty{padding:40px 0;border-top:1px solid var(--ink)}.empty p{margin:6px 0 16px;max-width:60ch}
dialog{width:min(1200px,calc(100vw - 24px));max-width:none;max-height:calc(100dvh - 24px);padding:16px;border:0;border-radius:16px;background:var(--paper);color:var(--ink)}
dialog::backdrop{background:#1d1a2fcc}
dialog div{display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin-bottom:12px}dialog h2{flex:1 1 200px}
dialog img{display:block;max-width:100%;margin:auto}
@media(max-width:960px){article{grid-template-columns:minmax(0,1fr)}.meta{display:flex;flex-wrap:wrap;gap:2px 16px}.shots{max-width:480px}}
@media(forced-colors:active){fieldset input:checked+span{outline:3px solid}}
`;

/** Runs in the page, sent as source. Nothing from a note is ever written into it. */
function inPage() {
  const el = (id) => document.getElementById(id);
  const all = (selector, root = document) => [...root.querySelectorAll(selector)];
  for (const t of all('time')) t.textContent = new Date(t.dateTime).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  if (!el('list')) return;

  // Filters and search
  const items = [...el('list').children].map((node) => ({ node, project: node.dataset.project || ' ', action: node.dataset.action,
    words: all('[data-find]', node).map((n) => n.textContent).join('\n').toLowerCase() }));
  const filter = () => {
    const action = document.querySelector('[name=action]:checked').value, project = el('project').value;
    const terms = el('search').value.toLowerCase().split(/\s+/).filter(Boolean);
    let shown = 0;
    for (const i of items) {
      const match = (!action || i.action === action) && (!project || i.project === project) && terms.every((t) => i.words.includes(t));
      i.node.hidden = !match;
      if (match) shown++;
    }
    el('count').textContent = `Showing ${shown} of ${items.length}`;
    el('no-match').hidden = shown > 0;
  };
  el('filters').addEventListener('input', filter);
  el('clear').addEventListener('click', () => {
    document.querySelector('[name=action][value=""]').checked = true;
    el('project').value = el('search').value = '';
    filter();
    el('search').focus();
  });
  el('filters').hidden = false;
  filter();

  // Copy a reference, or select it where the browser refuses the clipboard
  for (const button of all('.copy')) {
    const code = button.previousElementSibling;
    button.hidden = false;
    button.addEventListener('click', async () => {
      let said = 'Copied';
      try { await navigator.clipboard.writeText(code.textContent); } catch {
        getSelection().selectAllChildren(code);
        said = 'Selected. Press Ctrl+C or ⌘C';
      }
      button.textContent = el('said').textContent = said;
      setTimeout(() => { button.textContent = 'Copy reference'; el('said').textContent = ''; }, 2500);
    });
  }

  // Before and after, full size, swapped in the same place
  const viewer = el('viewer'), big = viewer.appendChild(new Image());
  let shot, other;
  const view = (button) => {
    shot = button;
    other = all('.shot', button.closest('.shots')).find((b) => b !== button);
    big.src = button.querySelector('img').src;
    big.alt = `${button.dataset.label} picture`;
    el('viewer-title').textContent = button.dataset.label;
    el('swap').hidden = !other;
    if (other) el('swap').textContent = `Show ${other.dataset.label.toLowerCase()}`;
  };
  for (const button of all('.shot')) button.addEventListener('click', () => { view(button); viewer.showModal(); });
  el('swap').addEventListener('click', () => view(other));
  el('close').addEventListener('click', () => viewer.close());
}

const SCRIPT = `(${inPage.toString().replaceAll('\r\n', '\n')})()`; // the parser drops \r, so the hash must too
const hash = (source) => `'sha256-${createHash('sha256').update(source).digest('base64')}'`;
const CSP = `default-src 'none'; img-src data:; style-src ${hash(STYLE)}; script-src ${hash(SCRIPT)}; base-uri 'none'; form-action 'none'`;

/**
 * @param {{project, action, id?, page?, detail?, title?, updatedAt?, before?, after?, summary?, attempt?}[]} rows
 * @returns {string} a self-contained HTML document, newest first, undated last
 */
export function decisionInbox(rows) {
  const when = (row) => Number.isFinite(row.updatedAt) ? row.updatedAt : -Infinity;
  const sorted = [...rows].sort((a, b) => when(b) === when(a) ? 0 : when(b) - when(a));
  const projects = new Set(sorted.map((row) => text(row.project))).size;
  const content = sorted.length ? `${filters(sorted)}
<p id="count" class="quiet" role="status">${plural(sorted.length, 'item')} in ${plural(projects, 'project')}</p>
<ol id="list">
${sorted.map(item).join('\n')}
</ol>
<div id="no-match" class="empty" hidden><h2>Nothing matches</h2><p>Try fewer words, another action or all projects.</p><button type="button" id="clear">Clear filters</button></div>
<p id="said" role="status"></p>
<dialog id="viewer" aria-labelledby="viewer-title"><div><h2 id="viewer-title">Picture</h2><button type="button" id="swap">Show after</button><button type="button" id="close">Close</button></div></dialog>`
    : `<div class="empty"><h2>Nothing was waiting for you</h2><p>No project had a result to check, a plan to approve or a question to answer when this snapshot was made. Newer feedback shows on the live page.</p></div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${CSP}">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Decision inbox · Show and tell</title>
<style>${STYLE}</style>
</head>
<body>
<header><h1>Decision inbox</h1>
<div class="notice"><p><strong>Read-only snapshot</strong> from ${time(Date.now())}. Keep these notes and pictures private.</p>
<p><strong>Live feedback</strong> stays in each project’s toolbar. Decide there, then refresh this snapshot from the CLI.</p></div></header>
<main>
${content}
</main>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
