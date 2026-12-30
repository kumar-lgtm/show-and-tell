import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {uniqueName,cleanup} from './_seed.mjs';
import {direction} from '../server/direction.js';
import {studioAssistant} from '../server/studio-assistant.js';
after(()=>cleanup());
const selected={selector:'#title',text:'Sample',html:'private markup',image:'private image',width:120,height:40};

test('one small structured call covers three options, and repeat and budget stops avoid more calls',async()=>{
  const name=uniqueName('studio');
  direction(name).save({tokens:100,profile:'economy'});
  let calls=0;
  const agent=studioAssistant({name,agent:'codex',run:async({input,onUsage})=>{
    calls++;
    assert.doesNotMatch(input,/private/);
    onUsage({input:80,output:25});
    return {variants:['12px','16px','20px'].map(value=>[{property:'gap',value,selector:'body'}])};
  }});
  const result=await agent.suggest(selected,'More space',3);
  assert.equal(result.variants[0][0].selector,'#title');
  assert.equal((await agent.suggest(selected,'More space',3)).cached,true);
  await assert.rejects(agent.suggest(selected,'More space please',3),/token limit/);
  assert.equal(calls,1);
  assert.equal(agent.status().usage.tokens,105);
  agent.approved();
  assert.equal(direction(name).perApproval(0).tokensPerApproval,105);
});
test('failure is counted, isolated and never automatically retried or routed elsewhere',async()=>{
  const name=uniqueName('unsafe');
  const agent=studioAssistant({name,agent:'claude',run:async()=>({variants:[[{property:'text',value:'<img>'}]]})});
  await assert.rejects(agent.suggest(selected,'Copy',1),/unsupported/);
  await assert.rejects(agent.suggest(selected,'Copy',1),/last time/);
  agent.pause();
  await assert.rejects(agent.suggest(selected,'New copy',1),/active/);
  assert.equal(agent.status().used,1);
  assert.equal(studioAssistant({name}).status().enabled,false);
});
