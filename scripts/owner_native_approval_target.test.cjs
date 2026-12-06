'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require('node:path').join(__dirname,'../index.html'),'utf8');
const start=html.indexOf('let ownerApprovalOpenBusy=false;'),end=html.indexOf("window.addEventListener('focus'",start);
assert(start>=0&&end>start,'native approval handler missing');
const source=html.slice(start,end);
const restaurantId='22222222-2222-4222-8222-222222222222',intent='11111111-1111-4111-8111-111111111111';
function setup(){
 const calls=[],messages=[],scope={key:'synthetic-scope',restaurantId},request={intent_id:intent,restaurant_id:restaurantId};
 let active, current=true;
 const app={scope:()=>scope,current:s=>current&&s===scope,allowed:()=>true,busy:false,modalOptions:null,_navigationSequence:0,_modalSequence:0,view:'home',ready:()=>true,
  s:{restaurant:{loaded:true,scopeKey:scope.key,confirmations:[{...request,state:'pending',expires_at:'2099-01-01T00:00:00Z'}]}},
  invalidate:n=>calls.push(['invalidate',n]),async go(view){this._navigationSequence++;this.view=view;calls.push(['go',view]);},
  async dispatch(...args){calls.push(['dispatch',...args]);}};
 active=app;
 const ctx={window:{Capacitor:{Plugins:{BiteOwnerPush:{consumeApprovalOpen:async()=>{calls.push(['consume']);return request;}}}},BiteOwnerProfessional:{getApp:()=>active},BiteOwnerConfirmations:{refresh:async()=>calls.push(['legacyRefresh'])}},
  access:{role:'owner',restaurantId},currentUser:{id:'synthetic-owner'},nativeOwnerNotificationScope(){return ctx.currentUser?.id&&ctx.access.role==='owner'?ctx.currentUser.id+':'+ctx.access.restaurantId:'';},
  loadCloudData:async()=>calls.push(['legacyLoad']),showPage:async view=>calls.push(['legacyPage',view]),setOrderStatus:s=>calls.push(['legacyStatus',s]),showOrderLiveToast:m=>messages.push(m),console:{warn(){}}};
 vm.createContext(ctx);vm.runInContext(source,ctx);
 return{app,ctx,calls,messages,run:()=>ctx.handlePendingNativeApprovalOpen(),replace(){active=null;current=false;},request};
}
const operations=t=>t.calls.filter(x=>x[0]==='dispatch');
test('P082 professional native approval opens the exact pending request after login and fresh scoped read',async()=>{const t=setup(),user=t.ctx.currentUser;t.ctx.currentUser=null;await t.run();assert.equal(t.calls.length,0);t.ctx.currentUser=user;await t.run();assert.equal(JSON.stringify(t.calls),JSON.stringify([['consume'],['invalidate','restaurant'],['go','orders'],['dispatch','action','r-confirmation-view',{id:intent}]]));});
test('P082 professional busy or modal leaves native request unconsumed',async()=>{for(const prop of ['busy','modalOptions']){const t=setup();t.app[prop]=true;await t.run();assert.equal(t.calls.length,0);}});
test('P082 professional expired, foreign, absent and stale rows never open a review',async()=>{for(const problem of ['expired','foreign','absent','stale']){const t=setup(),r=t.app.s.restaurant;if(problem==='expired')r.confirmations[0].expires_at='2000-01-01';if(problem==='foreign')r.confirmations[0].restaurant_id='other';if(problem==='absent')r.confirmations=[];if(problem==='stale')r.scopeKey='other';await t.run();assert.equal(operations(t).length,0);assert.equal(t.messages.length,1);}});
test('P082 professional changed scope or navigation during native read never opens or changes a record',async()=>{for(const problem of ['scope','navigation','modal']){const t=setup();t.ctx.window.Capacitor.Plugins.BiteOwnerPush.consumeApprovalOpen=async()=>{if(problem==='scope')t.replace();if(problem==='navigation')t.app._navigationSequence++;if(problem==='modal')t.app._modalSequence++;return t.request;};await t.run();assert.equal(t.calls.length,0);}});
test('P082 professional changed navigation, permission, failed read or replacement during queue load suppresses review',async()=>{for(const problem of ['navigation','permission','read','replace','modal']){const t=setup(),go=t.app.go;t.app.go=async function(view){await go.call(this,view);if(problem==='navigation')this._navigationSequence++;if(problem==='permission')this.allowed=()=>false;if(problem==='read')this.ready=()=>false;if(problem==='replace')t.replace();if(problem==='modal')this.modalOptions={};};await t.run();assert.equal(operations(t).length,0);assert(t.calls.some(x=>x[0]==='go'));assert.equal(t.calls.some(x=>x[0]==='legacyLoad'),false);}});
test('P082 legacy approved scope still opens queue without payment mutation',async()=>{const t=setup();t.replace();await t.run();assert.equal(JSON.stringify(t.calls),JSON.stringify([['consume'],['legacyLoad'],['legacyPage','orders'],['legacyStatus','new'],['legacyRefresh']]));});
