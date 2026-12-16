'use strict';
// P100: exercise the actual hotel notice and inbox preference projection.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const hotel=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-hotel.js'),'utf8');
const settings=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-settings.js'),'utf8');
const start=hotel.indexOf('function notices(){'),end=hotel.indexOf('\nreturn {load,queueEnabled',start);
assert(start>=0&&end>start);
const clockStart=hotel.indexOf('function frontDeskTimestamp('),clockEnd=hotel.indexOf('function frontDeskQueue(',clockStart);
assert(clockStart>=0&&clockEnd>clockStart);
const projection=settings.split('\n').filter(l=>/const saved=S.preferences.*reads=new Set|A.s.inbox=\(saved.notifications/.test(l)).join('\n');
assert.equal(projection.split('\n').length,2);
function fixture(){
 const state={scope:'current',preferences:{},assistance:[],food:[]};
 const A={today:'2026-12-05',scope:()=>({key:state.scope}),can:()=>true,allowed:()=>true,s:{inbox:[]}};
 const ctx={A,H:{stays:[]},frontDeskClock:{server:Date.parse('2026-12-05T08:00:00+05:30'),read:Date.now()},currentProperty:()=>({timezone:'Asia/Kolkata'}),T:(hi,en)=>en,loadedScope:'current',guestAssistanceRows:[],guestFoodRows:[],serviceName:x=>x,S:{preferences:{preferences:{}}}};
 vm.createContext(ctx);vm.runInContext(hotel.slice(clockStart,clockEnd)+'\n'+hotel.slice(start,end),ctx);
 A.notices=()=>{ctx.guestAssistanceRows=state.assistance;ctx.guestFoodRows=state.food;return ctx.notices();};
 const refresh=()=>{ctx.S.preferences.preferences=state.preferences;vm.runInContext('(function(){'+projection+'})()',ctx);return A.s.inbox;};
 const row=(id,overdue=false)=>({id,overdue,service:'water',status:'requested',room_number:'101'});
 return {state,refresh,row};
}
test('P100 normal request read stays read',()=>{const {state,refresh,row}=fixture();state.assistance=[row('a')];state.preferences={notificationReads:['guest-service:a']};const n=refresh();assert.equal(n.length,1);assert.equal(n[0].read,true);});
test('P100 prior read does not suppress overdue escalation',()=>{const {state,refresh,row}=fixture();state.assistance=[row('a',true)];state.preferences={notificationReads:['guest-service:a']};const n=refresh();assert.equal(n.length,1);assert.equal(n[0].id,'guest-service:a:overdue');assert.equal(n[0].read,false);assert.match(n[0].title,/Overdue/);});
test('P100 acknowledgement of overdue alert remains read on next poll',()=>{const {state,refresh,row}=fixture();state.assistance=[row('a',true)];state.preferences={notificationReads:['guest-service:a','guest-service:a:overdue']};assert.equal(refresh()[0].read,true);assert.equal(refresh().length,1);assert.equal(refresh()[0].read,true);});
test('P100 overdue tasks have independent acknowledgement',()=>{const {state,refresh,row}=fixture();state.assistance=[row('a',true),row('b',true)];state.preferences={notificationReads:['guest-service:a:overdue']};const n=refresh();assert.equal(n.length,2);assert.equal(n[0].read,true);assert.equal(n[1].read,false);assert.notEqual(n[0].id,n[1].id);});
test('P100 completed request disappears from canonical inbox',()=>{const {state,refresh,row}=fixture();state.assistance=[row('a',true)];assert.equal(refresh().length,1);state.assistance=[];assert.equal(refresh().length,0);});
test('P100 guest notification preference respected',()=>{const {state,refresh,row}=fixture();state.assistance=[row('a',true)];state.preferences={guestAlerts:false};assert.equal(refresh().length,0);});
test('P100 switched property cannot project stale guest service notice',()=>{const {state,refresh,row}=fixture();state.assistance=[row('a',true)];state.scope='other';assert.equal(refresh().length,0);});
