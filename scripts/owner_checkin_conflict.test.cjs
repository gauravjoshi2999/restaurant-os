'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
// Exact adapter source, isolated fixture. No real guest or financial record.
const source=fs.readFileSync(process.env.BITE_CONFLICT_SOURCE||path.join(__dirname,'../assets/owner-pro-hotel.js'),'utf8');
const end=source.indexOf('function finishCheckin('),start=source.indexOf('function blockedArrival('),send=source.indexOf('async function sendPreparedCheckin(');
const excerpt=source.slice(start>=0?start:send,end>send?end:undefined);
assert(send>=0&&excerpt.includes('async function sendPreparedCheckin('));
function fixture({code='P0001',after='inhouse',pending=false,changeScope=false,changeView=false,failReload=false,booking=true,permitted=true,quoteFailure=false}={}){
 const draft={bookingId:booking?'stay-1':'',step:3,quote:{total:100},quoteSpec:{mode:'checkin'}},H={draft},scope={key:'property-1'},err=Object.assign(Error('Synthetic arrival conflict'),{code});
 let liveScope=scope.key,status='reserved',reloads=0,sends=0,quotes=0,steps=0;
 const A={view:'checkin',scope:()=>scope,current:s=>s.key===liveScope,assertCurrent(s){assert(this.current(s));},can:()=>permitted,note:(m,k)=>({m,k}),async reload(name){assert.equal(name,'hotel');reloads++;if(failReload)throw Error('Read failed');status=after;if(changeScope)liveScope='other';if(changeView)this.view='hotel';}};
 const ctx={A,H,structuredClone,checkinAttempt:null,T:(h,e)=>e,stay:id=>id==='stay-1'&&status?{id,status}:undefined,b:(label,action,args)=>({label,action,args}),nav:(label,route)=>({label,route}),pendingHotelBook:()=>pending,requireHotelBookResult(){},async proCommand(){sends++;throw err;},async reviewQuote(){quotes++;if(quoteFailure)throw err;return {total:100};},showCheckinStep(d,step){steps++;d.step=step;}};
 vm.createContext(ctx);vm.runInContext(excerpt,ctx);
 return {draft,ctx,err,submit:()=>ctx.sendPreparedCheckin(draft,{quote:{mode:'checkin'}}),quote:()=>ctx.reviewCheckinQuote(draft,{mode:'checkin'}),counts:()=>({reloads,sends,quotes,steps})};
}
test('P038 rejected competing arrival refreshes the canonical stay and blocks its stale form',async()=>{const f=fixture();await assert.rejects(f.submit(),e=>e===f.err);assert.equal(f.counts().reloads,1);assert.equal(f.ctx.blockedArrival(f.draft),true);assert.equal(f.draft.quote,undefined);assert.equal(f.counts().sends,1);assert.equal(f.ctx.checkinAttempt,null);});
test('P038 changed but still reserved arrival requires a new reviewed quote',async()=>{const f=fixture({after:'reserved',code:'40001'});await assert.rejects(f.submit(),e=>e===f.err);assert.equal(f.counts().reloads,1);assert.equal(f.draft.step,2);assert.equal(f.draft.quoteSpec,undefined);assert.equal(f.counts().steps,1);});
test('P038 definitive quote conflict refreshes before a new command can be sent',async()=>{const f=fixture({quoteFailure:true});await assert.rejects(f.quote(),e=>e===f.err);assert.equal(f.counts().reloads,1);assert.equal(f.counts().sends,0);assert.equal(f.ctx.blockedArrival(f.draft),true);});
test('P038 ambiguous request and revoked permission do not trigger stale-arrival recovery',async()=>{for(const options of [{code:'NETWORK',pending:true},{code:'42501',permitted:false},{booking:false}]){const f=fixture(options);await assert.rejects(f.submit(),e=>e===f.err);assert.equal(f.counts().reloads,0);assert.equal(f.counts().steps,0);}});
test('P038 changed property or view during canonical reload cannot change old draft step or quote',async()=>{for(const option of ['changeScope','changeView']){const f=fixture({after:'reserved',[option]:true});await assert.rejects(f.submit(),e=>e===f.err);assert.equal(f.counts().reloads,1);assert.equal(f.draft.step,3);assert.equal(f.draft.quote.total,100);assert.equal(f.counts().steps,0);}});
test('P038 failed refresh preserves original server error and review state',async()=>{const f=fixture({failReload:true});await assert.rejects(f.submit(),e=>e===f.err);assert.equal(f.counts().reloads,1);assert.equal(f.draft.step,3);assert.equal(f.draft.quote.total,100);});
test('P038 missing reservation blocks arrival rather than presenting an empty form',async()=>{const f=fixture({after:null});await assert.rejects(f.submit(),e=>e===f.err);assert.equal(f.ctx.blockedArrival(f.draft),true);assert.equal(f.counts().steps,0);});
