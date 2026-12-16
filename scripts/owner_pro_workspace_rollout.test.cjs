const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readWorkspacePreference,transientPreferenceFailure}=require('../assets/owner-pro-core.js');
function fixture(responses){
 let calls=0,waits=0,active=true;
 const ctx={getAccess:()=>({property:{id:'authorized-property'}}),sb:{from(table){assert.equal(table,'bite_property_ui_preferences');return {select(fields){assert.equal(fields,'owner_workspace');return {eq(key,value){assert.equal(key,'property_id');assert.equal(value,'authorized-property');return {maybeSingle:async()=>{const r=responses[calls++];if(r instanceof Error)throw r;return r;}}}}}}}}};
 return {ctx,read:()=>readWorkspacePreference(ctx,()=>active,async()=>{waits++;}),deactivate:()=>{active=false},stats:()=>({calls,waits})};
}
const professional={data:{owner_workspace:'professional'},error:null,status:200};
const legacy={data:{owner_workspace:'legacy'},error:null,status:200};
test('professional property mounts on first authorized read',async()=>{const f=fixture([professional]);assert.equal(await f.read(),'professional');assert.deepEqual(f.stats(),{calls:1,waits:0});});
test('known transient failure recovers professional selection exactly once',async()=>{const f=fixture([{error:{message:'gateway unavailable'},status:503},professional]);assert.equal(await f.read(),'professional');assert.deepEqual(f.stats(),{calls:2,waits:1});});
test('thrown network error retries boundedly',async()=>{const f=fixture([Error('Failed to fetch'),professional]);assert.equal(await f.read(),'professional');assert.equal(f.stats().calls,2);});
test('persistent transient failure is explicitly unavailable',async()=>{const err={status:503,error:{message:'temporary'}};const f=fixture([err,err]);assert.equal(await f.read(),'unavailable');assert.deepEqual(f.stats(),{calls:2,waits:1});});
test('authorization denial is never overridden or retried',async()=>{for(const err of [{status:403,error:{message:'network error'}},{status:401,error:{message:'jwt denied'}},{status:400,error:{code:'42501',message:'permission denied'}}]){const f=fixture([err,professional]);assert.equal(await f.read(),'unavailable');assert.equal(f.stats().calls,1);}});
test('legacy or absent preference does not switch to professional',async()=>{for(const [res,expected] of [[legacy,'legacy'],[{data:null,error:null,status:200},'not_configured'],[{data:{owner_workspace:'unexpected'},error:null,status:200},'not_configured']]){const f=fixture([res]);assert.equal(await f.read(),expected);assert.equal(f.stats().calls,1);}});
test('old account/property response cannot apply after identity changes',async()=>{const f=fixture([professional]);const read=f.read();f.deactivate();assert.equal(await read,'stale');});
test('old account/property cannot retry after scope changed while waiting',async()=>{let active=true;const g=fixture([{error:{message:'temporary'},status:503},professional]);assert.equal(await readWorkspacePreference(g.ctx,()=>active,async()=>{active=false}),'stale');assert.equal(g.stats().calls,1);});
test('unknown and schema errors fail closed without retry',async()=>{assert.equal(transientPreferenceFailure({status:400,error:{code:'42P01',message:'table missing'}}),false);const f=fixture([{status:400,error:{code:'42P01',message:'missing'}},professional]);assert.equal(await f.read(),'unavailable');assert.equal(f.stats().calls,1);});
