// Private, opt-in history. Keep the last 24 verified notes/attempts, up
// to 512 KiB per preview. Never serve this gallery over the project or share.
import { openDb } from './store.js';
import { sniff } from './shots.js';

function archive(name) {
  const db=openDb(name);
  db.exec(`CREATE TABLE IF NOT EXISTS review_history (
    id INTEGER PRIMARY KEY, note TEXT NOT NULL, attempt INTEGER, created INTEGER,
    result TEXT, summary TEXT, before BLOB, after BLOB)`);
  return db;
}
function picture(frame) {
  return frame?.buf?.length<=524288 && sniff(frame.buf) ? frame.buf : null;
}
export function rememberAttempt(name,note,proof,first,last) {
  const db=archive(name);
  db.prepare('INSERT INTO review_history(note,attempt,created,result,summary,before,after) VALUES(?,?,?,?,?,?,?)')
    .run(note.id,proof.attempt,proof.at,proof.status,String(proof.summary||'').slice(0,280),picture(first),picture(last));
  db.exec('DELETE FROM review_history WHERE id NOT IN (SELECT id FROM review_history ORDER BY id DESC LIMIT 24)');
}
export function clearHistory(name) {
  return archive(name).prepare('DELETE FROM review_history').run().changes;
}
export function history(name,images=false) {
  return archive(name).prepare('SELECT note,attempt,created,result,summary'+(images?',before,after':'')+
    ' FROM review_history ORDER BY id DESC').all();
}

const escape = value => String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
function image(data,label) {
  const buf=data && Buffer.from(data), kind=buf && sniff(buf);
  return '<figure><figcaption>'+label+'</figcaption>'+(kind ?
    '<img loading="lazy" alt="'+label+'" src="data:image/'+(kind==='jpg'?'jpeg':'png')+';base64,'+buf.toString('base64')+'">'
    : '<p>No saved preview</p>')+'</figure>';
}
export function comparePage(name,rows) {
  const title=escape(name)+' · Review history';
  return `<!doctype html><html lang="en"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'">
<title>${title}</title>
<style>body{background:#fffcf5;color:#1d1a2f;margin:3vw auto;width:92%;max-width:1080px;font:16px/1.5 system-ui;overflow-wrap:anywhere}
article{margin-block:2em;border-top:2px solid;padding-top:1em}h2{font-size:20px}small{color:#594e62}
section{display:flex;gap:16px}figure{margin:0;flex:1;min-width:0}figcaption{font-weight:bold;margin-bottom:8px}
img{max-width:100%;border-radius:8px} @media(max-width:560px){section{display:block}}</style>
<h1>${title}</h1><p>Local snapshot · Newest first · Includes private captures</p>
${rows.length ? rows.map(r=>`<article><small>${escape(r.note)} · ${new Date(r.created).toISOString()}</small>
<h2>Attempt ${escape(r.attempt)} · ${escape(r.result)}</h2><p>${escape(r.summary)}</p>
<section>${image(r.before,'Before')}${image(r.after,'After')}</section></article>`).join('') :
  '<p>Enable comparison history in Inbox → Activity before your next round.</p>'}</html>`;
}
