'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
// Exercise the actual dialog registration and form payload guards against synthetic HR rows.
// No backend, real employee records, or payroll mutations are used.
const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-operations.js'),'utf8').split('\n');
const pick=prefix=>{const matches=source.filter(l=>l.startsWith(prefix));assert.equal(matches.length,1,prefix);return matches[0];};
const dialogs=["  A.on('op-staff-status',","  A.on('op-attendance',","  A.on('op-leave-detail',"].map(pick);
const guards=["    if(name==='op-staff-status-save')","    if(name==='op-attendance-save')","    if(name==='op-leave-review'||name==='op-leave-cancel')"].map(pick);
const day='2026-12-01',v1='2026-12-01T01:00:00Z',v2='2026-12-01T02:00:00Z';
function setup(){
 const O={staff:[{id:'staff-a',name:'Synthetic employee',active:true}],attendance:[{staffId:'staff-a',day,status:'Present',updatedAt:v1}],leaves:[{id:'leave-a',staffId:'staff-a',status:'Pending',from:day,to:day,updatedAt:v1}]};
 const actions={},hidden={};
 const A={on:(n,fn)=>actions[n]=fn,modal:()=>{},note:()=>'',panel:()=>'',date:String};
 const form=(n,b,l,h)=>{hidden[n]=Object.fromEntries(Object.entries(h).map(([k,v])=>[k,String(v)]));return '';};
 const ctx={A,O,form,F:()=>'',grid:x=>x,detail:()=>'',table:()=>'',E:String,statusBadge:String,token:()=> 'synthetic-token',staff:id=>O.staff.find(x=>x.id===id),attendance:(id,d)=>O.attendance.find(x=>x.staffId===id&&x.day===d),leaveOn:()=>null,leaveConflict:()=>false};
 const submit=vm.runInNewContext(dialogs.join('\n')+'\n(name,d)=>{const payload={...d};'+guards.join('\n')+'\nreturn payload;}',ctx);
 const open=(action,args,name)=>{actions[action](args);assert(hidden[name]);return {...hidden[name]};};
 return {O,submit,staff:()=>open('op-staff-status',{id:'staff-a'},'op-staff-status-save'),attendance:()=>open('op-attendance',{id:'staff-a',day},'op-attendance-save'),leave:(status='Pending')=>{O.leaves[0].status=status;return open('op-leave-detail',{id:'leave-a'},status==='Pending'?'op-leave-review':'op-leave-cancel');}};
}
test('P122 normal reviewed staff deactivation sends inactive explicitly',()=>{const h=setup(),d=h.staff();assert.equal(h.submit('op-staff-status-save',d).active,false);});
test('P122 normal reviewed staff activation sends active explicitly',()=>{const h=setup();h.O.staff[0].active=false;const d=h.staff();assert.equal(h.submit('op-staff-status-save',d).active,true);});
test('P122 stale deactivation must not reactivate a departed employee',()=>{const h=setup(),d=h.staff();h.O.staff[0].active=false;assert.throws(()=>h.submit('op-staff-status-save',d),/Staff status changed/);});
test('P122 stale activation must not deactivate an active employee',()=>{const h=setup();h.O.staff[0].active=false;const d=h.staff();h.O.staff[0].active=true;assert.throws(()=>h.submit('op-staff-status-save',d),/Staff status changed/);});
test('P122 missing current employee cannot be submitted',()=>{const h=setup(),d=h.staff();h.O.staff=[];assert.throws(()=>h.submit('op-staff-status-save',d),/Staff status changed/);});
test('P122 missing reviewed active state cannot be submitted',()=>{const h=setup(),d=h.staff();delete d.expectedActive;assert.throws(()=>h.submit('op-staff-status-save',d),/Staff status changed/);});
test('P120 unchanged attendance forwards the reviewed version',()=>{const h=setup(),d=h.attendance();assert.equal(h.submit('op-attendance-save',d).expectedUpdated,v1);});
test('P120 new attendance uses null expected version',()=>{const h=setup();h.O.attendance=[];const d=h.attendance();assert.equal(h.submit('op-attendance-save',d).expectedUpdated,null);});
test('P120 refreshed attendance cannot replace the reviewed version',()=>{const h=setup(),d=h.attendance();h.O.attendance[0].updatedAt=v2;assert.throws(()=>h.submit('op-attendance-save',d),/Attendance changed/);});
test('P120 new attendance cannot silently overwrite concurrent entry',()=>{const h=setup(),row=h.O.attendance.pop(),d=h.attendance();h.O.attendance.push(row);assert.throws(()=>h.submit('op-attendance-save',d),/Attendance changed/);});
test('P120 removed attendance cannot silently become new entry',()=>{const h=setup(),d=h.attendance();h.O.attendance=[];assert.throws(()=>h.submit('op-attendance-save',d),/Attendance changed/);});
test('P120 missing version on existing attendance cannot be submitted',()=>{const h=setup();delete h.O.attendance[0].updatedAt;const d=h.attendance();assert.throws(()=>h.submit('op-attendance-save',d),/Attendance changed/);});
test('P120 missing reviewed attendance version cannot be submitted',()=>{const h=setup(),d=h.attendance();delete d.expectedUpdated;assert.throws(()=>h.submit('op-attendance-save',d),/Attendance changed/);});
test('P123 unchanged pending leave forwards reviewed version',()=>{const h=setup(),d=h.leave();assert.equal(h.submit('op-leave-review',d).expectedUpdated,v1);});
test('P123 unchanged approved leave cancellation forwards reviewed version',()=>{const h=setup(),d=h.leave('Approved');assert.equal(h.submit('op-leave-cancel',d).expectedUpdated,v1);});
test('P123 changed pending leave requires a fresh review',()=>{const h=setup(),d=h.leave();h.O.leaves[0].updatedAt=v2;assert.throws(()=>h.submit('op-leave-review',d),/Leave changed/);});
test('P123 changed approved leave requires a fresh cancellation review',()=>{const h=setup(),d=h.leave('Approved');h.O.leaves[0].updatedAt=v2;assert.throws(()=>h.submit('op-leave-cancel',d),/Leave changed/);});
test('P123 already approved leave cannot be reviewed as pending',()=>{const h=setup(),d=h.leave();h.O.leaves[0].status='Approved';assert.throws(()=>h.submit('op-leave-review',d),/Leave changed/);});
test('P123 missing current leave cannot be submitted',()=>{const h=setup(),d=h.leave();h.O.leaves=[];assert.throws(()=>h.submit('op-leave-review',d),/Leave changed/);});
test('P123 missing reviewed leave version cannot be submitted',()=>{const h=setup(),d=h.leave();delete d.expectedUpdated;assert.throws(()=>h.submit('op-leave-review',d),/Leave changed/);});
