'use strict';
const assert=require('node:assert/strict'),test=require('node:test'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.resolve(__dirname,'..');
const owner=fs.readFileSync(path.join(root,'assets/owner-pro-restaurant.js'),'utf8');
const customer=fs.readFileSync(path.join(root,'customer.html'),'utf8');
function helper(source,marker,exported){
 const block=source.match(new RegExp('// BEGIN '+marker+'\\n([\\s\\S]*?)// END '+marker));
 assert.ok(block,'Missing actual source section '+marker);
 const ctx=vm.createContext({});vm.runInContext(block[1]+'\nthis.api={'+exported+'};',ctx);return ctx.api;
}
const o=helper(owner,'BITE ETA ADJUSTMENT','canAdjustEta,etaAdjustmentPayload');
const c=helper(customer,'BITE CUSTOMER PREPARATION','bitePreparationEstimate');
const order={id:'a',paid:true,originalStatus:'Preparing',eta:20,etaRevision:'2026-12-10T07:00:00.000123Z',preparationStartedAt:Date.parse('2026-12-10T06:58:00Z')};
const json=x=>JSON.parse(JSON.stringify(x));
test('owner update retains exact revision and total ETA from canonical start',()=>{assert.deepEqual(json(o.etaAdjustmentPayload(order,order.etaRevision,'25')),{id:'a',status:'Preparing',eta:25,expected_updated_at:order.etaRevision});assert.equal(o.etaAdjustmentPayload(order,order.etaRevision,15).eta,15);});
test('owner rejects stale revision, no-op, invalid values, missing history and non-paid/non-preparing',()=>{for(const x of [null,'',undefined,20,0,121,6.5])assert.equal(o.etaAdjustmentPayload(order,order.etaRevision,x),null);assert.equal(o.etaAdjustmentPayload(order,'wrong',25),null);for(const p of [{paid:false},{originalStatus:'Ready'},{etaRevision:null},{preparationStartedAt:null}])assert.equal(o.etaAdjustmentPayload({...order,...p},order.etaRevision,25),null);});
const ready={order_id:'a',eta_minutes:25,ready_at:'2026-12-10T07:23:00Z'};
test('customer only renders scoped valid server estimate and hides terminal state',()=>{assert.deepEqual(json(c.bitePreparationEstimate({id:'a',status:'Preparing'},ready)),{minutes:25,readyAt:Date.parse(ready.ready_at)});for(const p of [{...ready,order_id:'b'},{...ready,eta_minutes:0},{...ready,ready_at:'unknown'},{...ready,ready_at:'2026-12-10T07:23:00'}])assert.equal(c.bitePreparationEstimate({id:'a',status:'Preparing'},p),null);assert.equal(c.bitePreparationEstimate({id:'a',status:'Ready'},ready),null);});
test('real source connects capability, exact revision, current customer scope and existing refresh',()=>{assert.equal(owner.split('\${etaAdjustMarkup(o)}').length-1,2);assert.match(owner,/R\.features\.order_eta_adjustment/);assert.match(owner,/actualRPC\('bite_owner_adjust_preparation_v1',payload\)/);assert.match(customer,/sb\.rpc\('bite_customer_preparation_v1',\{p_order_id:orderId\}\)/);assert.match(customer,/if\(!current\(\)\)return;\s*if\(!result\.error\)preparation=result\.data/);assert.match(customer,/setInterval\(biteRefreshVisibleFinancialStatus,30000\)/);});
