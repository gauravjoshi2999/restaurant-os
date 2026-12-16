'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(process.env.BITE_TEST_SOURCE||'index.html','utf8');
const start=html.indexOf('let ownerNativeActionBusy=false;');
const end=html.indexOf('// Notification taps for UNPAID',start);
assert(start>=0);
const source=html.slice(start,end<0?html.length:end);
const id='11111111-1111-4111-8111-111111111111',rid='22222222-2222-4222-8222-222222222222';
function setup(action='Open',professional=true){
 const calls=[],messages=[],prompts=[],scope={key:'current',restaurantId:rid};
 const order={id,restaurant:rid,status:'Received',code:'SYNTHETIC'};
 let active,valid=true;
 const app={scope:()=>scope,current:s=>valid&&s===scope,allowed:()=>true,busy:false,modalOptions:null,_navigationSequence:0,_modalSequence:0,
  invalidate:n=>calls.push(['invalidate',n]),go:async(view,args)=>{calls.push(['go',view,args.id]);}};
 active=professional?app:null;
 const other={dataset:{orderId:'other'},setAttribute(){},scrollIntoView(){calls.push(['wrong-card']);}};
 const target={dataset:{orderId:id},setAttribute(){},scrollIntoView(){calls.push(['focus',id]);},focus(){}};
 const request={order_id:id,restaurant_id:rid,action};
 const ctx={window:{Capacitor:{Plugins:{BiteOwnerPush:{consumeOrderAction:async()=>{calls.push(['consume']);return request;}}}},BiteOwnerProfessional:{getApp:()=>active},document:{querySelectorAll:()=>[other,target]}},
  access:{role:'owner',restaurantId:rid,property:{id:'property-a'}},currentUser:{id:'owner-a'},state:{orders:[order]},
  loadCloudData:async()=>calls.push(['load']),sb:{rpc:async(name,args)=>{calls.push(['rpc',name,args.p_order_id,args.p_action,args.p_reason]);return {data:{ok:true}};}},
  showPage:async view=>calls.push(['page',view]),setOrderStatus:s=>calls.push(['tab',s]),showOrderLiveToast:m=>messages.push(m),prompt:m=>{prompts.push(m);return 'reason';},console:{warn(){}}};
 vm.createContext(ctx);vm.runInContext(source,ctx);
 return {ctx,app,order,request,calls,messages,prompts,run:()=>ctx.handlePendingNativeOwnerAction(),replace(){active=null;valid=false;}};
}
const go=t=>t.calls.filter(x=>x[0]==='go'),rpc=t=>t.calls.filter(x=>x[0]==='rpc');
test('P082 paid body tap opens exact professional order after login without mutation',async()=>{const t=setup(),u=t.ctx.currentUser;t.ctx.currentUser=null;await t.run();assert.equal(t.calls.length,0);t.ctx.currentUser=u;await t.run();assert.deepEqual(go(t),[['go','order-detail',id]]);assert.equal(rpc(t).length,0);assert.equal(t.prompts.length,0);});
test('P082 explicit professional accept and reject preserve one server action and exact detail',async()=>{for(const action of ['Accepted','Rejected']){const t=setup(action);await t.run();assert.deepEqual(rpc(t),[['rpc','bite_owner_notification_order_action',id,action,action==='Rejected'?'reason':null]]);assert.deepEqual(go(t),[['go','order-detail',id]]);assert.equal(t.prompts.length,action==='Rejected'?1:0);}});
test('P082 handled order opens original detail without a second action',async()=>{const t=setup('Accepted');t.order.status='Preparing';await t.run();assert.deepEqual(go(t),[['go','order-detail',id]]);assert.equal(rpc(t).length,0);});
test('P082 pending notification is not consumed when professional workspace is busy or lacks permission',async()=>{for(const mode of ['busy','modal','permission']){const t=setup('Accepted');if(mode==='busy')t.app.busy=true;if(mode==='modal')t.app.modalOptions={};if(mode==='permission')t.app.allowed=()=>false;await t.run();assert.equal(t.calls.length,0);}});
test('P082 stale role/property/navigation/modal during native read cannot act or open',async()=>{for(const mode of ['role','property','navigation','modal','app']){const t=setup('Accepted');t.ctx.window.Capacitor.Plugins.BiteOwnerPush.consumeOrderAction=async()=>{if(mode==='role')t.ctx.access.role='staff';if(mode==='property')t.ctx.access.property.id='property-b';if(mode==='navigation')t.app._navigationSequence++;if(mode==='modal')t.app._modalSequence++;if(mode==='app')t.replace();return t.request;};await t.run();assert.equal(t.calls.length,0);}});
test('P082 changed property after committed RPC suppresses stale detail and success toast',async()=>{const t=setup('Accepted'),send=t.ctx.sb.rpc;t.ctx.sb.rpc=async(...args)=>{const result=await send(...args);t.ctx.access.property.id='property-b';return result;};await t.run();assert.equal(rpc(t).length,1);assert.equal(go(t).length,0);assert.equal(t.messages.length,0);});
test('P082 malformed or foreign paid target never opens or mutates',async()=>{for(const mode of ['bad-id','foreign']){const t=setup('Accepted');if(mode==='bad-id')t.request.order_id='bad';else t.request.restaurant_id='foreign';await t.run();assert.equal(go(t).length,0);assert.equal(rpc(t).length,0);assert.equal(t.messages.length,1);}});
test('P082 legacy body tap selects exact card and never approves',async()=>{const t=setup('Open',false);await t.run();assert.equal(rpc(t).length,0);assert.deepEqual(t.calls.filter(x=>['page','tab','focus','wrong-card'].includes(x[0])),[['page','orders'],['tab','all'],['focus',id]]);});
test('P082 legacy explicit accept retains Accepted tab and server authorization',async()=>{const t=setup('Accepted',false);await t.run();assert.equal(rpc(t).length,1);assert.deepEqual(t.calls.filter(x=>['page','tab'].includes(x[0])),[['page','orders'],['tab','Accepted']]);});
