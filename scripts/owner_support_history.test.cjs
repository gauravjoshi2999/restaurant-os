'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const api=require('../assets/owner-support-tickets.js');
const makeClient=(result)=>{
 const calls=[];
 const q={select(...x){calls.push(['select',...x]);return q;},eq(...x){calls.push(['eq',...x]);return q;},order(...x){calls.push(['order',...x]);return q;},async limit(n){calls.push(['limit',n]);return result;}};
 return {calls,from(table){calls.push(['from',table]);return q;}};
};
test('case history queries only the exact ticket, preserves newest first and reports actual count',async()=>{
 const event={id:1,ticket_id:'ticket1',event_kind:'Opened',status:'Open'};
 const db=makeClient({data:[event],count:103});
 assert.deepEqual(await api.readHistory(db,'ticket1'),{events:[event],count:103});
 assert.deepEqual(db.calls.slice(2),[['eq','ticket_id','ticket1'],['order','id',{ascending:false}],['limit',100]]);
});
test('unavailable or cross-ticket history fails closed',async()=>{
 for(const result of [{error:{}},{data:null},{data:[{ticket_id:'ticket2'}]}])await assert.rejects(api.readHistory(makeClient(result),'ticket1'),/could not be verified/);
});
test('history UI uses text content and ignores stale results',()=>{
 const js=fs.readFileSync('assets/owner-support-tickets.js','utf8');
 assert.match(js,/sequence===historyVersion/);
 assert.match(js,/history\.open&&sequence===historyVersion/);
 assert.doesNotMatch(js,/\.innerHTML\s*=/);
});
const threadClient=results=>({from(table){const result=results[table]||{data:[]};const q={select(){return q;},eq(){return q;},order(){return q;},async limit(){return result;}};return q;}});
test('support thread includes actual scoped owner replies and private attachments',async()=>{
 const message={id:'message',ticket_id:'t1',message:'Owner details'},attachment={id:'attachment',ticket_id:'t1',object_path:'t1/private.png'};
 const result=await api.readThread(threadClient({owner_support_ticket_events:{data:[]},owner_support_messages:{data:[message],count:101},owner_support_attachments:{data:[attachment],count:1}}),'t1');
 assert.deepEqual(result.messages,[message]);assert.deepEqual(result.attachments,[attachment]);assert.equal(result.messageCount,101);assert.deepEqual(result.warnings,[]);
});
test('support thread rejects mixed-ticket or unverified replies and reports only missing schema fallback',async()=>{
 for(const result of [{data:[{ticket_id:'t2'}]},{error:{code:'42501'}}])await assert.rejects(()=>api.readThread(threadClient({owner_support_messages:result}),'t1'),/could not be verified/);
 const result=await api.readThread(threadClient({owner_support_messages:{error:{code:'42P01'}},owner_support_attachments:{error:{code:'PGRST205'}}}),'t1');assert.deepEqual(result.messages,[]);assert.deepEqual(result.attachments,[]);assert.equal(result.warnings.length,2);
});
