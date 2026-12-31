import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { seedNote, readNote, uniqueName, cleanup, ORIGIN } from './_seed.mjs';
import { handle } from '../server/store.js';

after(()=>cleanup());

test('moving a note preserves its discussion and rejects stale or unrelated changes', async () => {
  const name = uniqueName('move');
  const a = await seedNote(name, { comment:'Keep this', extra:{reviewer:'Uma',selectedText:'old heading'} });
  const path = 'annotations/' + a.id;
  const fields = {elementPath:'#new',element:'h2',x:30,y:50,comment:'ignored'};
  const move = (patch={},remote=false) => handle(new Request('http://127.0.0.1:55930/__ag/' + path, {
    method:'PATCH',headers:{'content-type':'application/json',origin:ORIGIN},
    body:JSON.stringify({reattach:fields,sessionId:a.sessionId,reviewer:'Uma',expectedUpdatedAt:a.updatedAt,...patch})
  }),name,path,{remote});
  assert.equal((await move({reviewer:'Someone else'})).status,403);
  assert.equal((await move({},true)).status,403);
  assert.equal((await move({expectedUpdatedAt:'old'})).status,409);
  assert.equal((await move({sessionId:'another'})).status,409);
  assert.equal((await move({reattach:{}})).status,422);
  assert.equal((await readNote(name,a.id)).elementPath,a.elementPath);
  const response = await move();
  assert.equal(response.status,200);
  const saved = await response.json();
  assert.equal(saved.id,a.id);
  assert.equal(saved.elementPath,'#new');
  assert.equal(saved.reviewer,'Uma');
  assert.equal(saved.comment,'Keep this');
  assert.ok(!saved.selectedText);
  assert.equal((await move()).status,409);
});
