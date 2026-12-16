'use strict';
// Exact production remove handler and identity-step prefix, with synthetic DOM/guest data only.
// Full adapter regressions and native Auth/Storage are separate existing suites.
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-hotel.js'),'utf8');
const removeStart=source.indexOf("actionHotel('h-checkin-id-remove'"),removeEnd=source.indexOf("actionHotel('h-id-file'",removeStart);
const stepStart=source.indexOf("formHotel('h-checkin','guest_entry',async v=>{"),stepEnd=source.indexOf("if(d.step===2)",stepStart);
assert(removeStart>=0&&removeEnd>removeStart&&stepStart>=0&&stepEnd>stepStart,'production handlers required');
const removeSource=source.slice(removeStart,removeEnd),stepSource=source.slice(stepStart,stepEnd);
function fixture(){
 const H={draft:{step:1,guestId:'current',guestName:'Current',front:'saved:front',back:'saved:back',frontId:'front-id',backId:'back-id',maskedConfirmed:true}},identityPicks=new Map(),activeForm={isConnected:true,values:{guestName:'Current'}};let remove,submit,saves=0,discards=0,syncs=0;
 const A={view:'checkin',values:f=>f.values,dom:{getElementById:id=>id==='h-checkin-form'?activeForm:null}};
 const context={H,A,identityPicks,checkinIdSides:['front','back','companionFront','companionBack'],draft:()=>H.draft,syncDraft:v=>{syncs++;Object.assign(H.draft,v);return H.draft;},discardCheckinCopy:side=>{discards++;identityPicks.delete(side);},save:()=>{saves++;},actionHotel:(id,perm,fn)=>{remove=fn;},formHotel:(id,perm,fn)=>{submit=fn;},pendingHotelBook:()=>false,validateGuest(){},showCheckinStep:(d,step)=>{d.step=step;},T:(hi,en)=>en};
 vm.runInNewContext(removeSource+stepSource+'});',context);
 const el=(form=activeForm,connected=true)=>({isConnected:connected,closest:()=>form});
 return {H,A,identityPicks,activeForm,el,remove:(side,element)=>remove({side},element),submit:()=>submit({maskedConfirmed:'yes'}),counts:()=>({saves,discards,syncs})};
}
test('P035 detached remove event cannot mutate current guest',()=>{const f=fixture();f.remove('front',f.el({isConnected:false,values:{guestName:'Old'}},false));assert.equal(f.H.draft.guestName,'Current');assert.equal(f.H.draft.front,'saved:front');assert.equal(f.counts().discards,0);});
test('P035 connected superseded form cannot remove active ID',()=>{const f=fixture();f.remove('front',f.el({isConnected:true,values:{guestName:'Old'}}));assert.equal(f.H.draft.front,'saved:front');assert.equal(f.counts().syncs,0);});
test('P035 event outside check-in cannot alter draft',()=>{const f=fixture();f.A.view='hotel';f.remove('front',f.el());assert.equal(f.H.draft.front,'saved:front');assert.equal(f.counts().discards,0);});
test('P031 current remove cancels its retake and preserves other side',()=>{const f=fixture();f.identityPicks.set('front',{draft:f.H.draft});f.identityPicks.set('back',{draft:f.H.draft});f.remove('front',f.el());assert.equal(f.H.draft.front,'');assert.equal(f.H.draft.frontId,null);assert.equal(f.H.draft.back,'saved:back');assert.equal(f.H.draft.maskedConfirmed,false);assert(!f.identityPicks.has('front'));assert(f.identityPicks.has('back'));});
test('P031 cannot advance with saved ID while current retake is preparing',async()=>{const f=fixture();f.identityPicks.set('front',{draft:f.H.draft});await assert.rejects(f.submit(),/finish preparing/);assert.equal(f.H.draft.step,1);f.identityPicks.delete('front');assert.equal(await f.submit(),false);assert.equal(f.H.draft.step,2);});
test('P031 stale prior draft retake does not block current guest',async()=>{const f=fixture();f.identityPicks.set('back',{draft:{step:1,guestId:'old'}});assert.equal(await f.submit(),false);assert.equal(f.H.draft.step,2);});
