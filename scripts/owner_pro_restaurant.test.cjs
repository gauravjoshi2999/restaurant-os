'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path'),{randomUUID}=require('node:crypto');
const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/owner_pro_restaurant_data.json'),'utf8'));
const code=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-restaurant.js'),'utf8');
const copy=v=>JSON.parse(JSON.stringify(v));
function harness({readTimeout}={}){
 const tables=copy(fixture.tables),scope={...fixture._meta.scope,key:'qa-scope',version:1},calls=[];let factory,permitted=true,stale=false,restaurantRole='owner',rpcOverride=null;const E=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function query(name){let filters=[],single=false,range=null,mutation=null,payload;const q={select(){return q;},eq(k,v){filters.push(x=>x[k]===v);return q;},is(k,v){filters.push(x=>(x[k]??null)===v);return q;},in(k,vs){filters.push(x=>vs.includes(x[k]));return q;},gte(k,v){filters.push(x=>/T/.test(v)?Date.parse(x[k])>=Date.parse(v):x[k]>=v);return q;},lt(k,v){filters.push(x=>/T/.test(v)?Date.parse(x[k])<Date.parse(v):x[k]<v);return q;},order(){return q;},limit(n){range=[0,n-1];return q;},range(a,b){range=[a,b];return q;},single(){single=true;return q;},update(p){mutation='update';payload=p;return q;},insert(p){mutation='insert';payload=p;return q;},then(resolve){calls.push({table:name,mutation,payload});if(!tables[name])return Promise.resolve({data:null,error:{message:'Missing QA table '+name}}).then(resolve);let result=tables[name].filter(x=>filters.every(f=>f(x)));if(mutation==='update')result.forEach(x=>Object.assign(x,payload));if(range)result=result.slice(range[0],range[1]+1);return Promise.resolve({data:single?copy(result[0]):copy(result),error:null}).then(resolve);}};return q;}
 const A={s:{mode:'hybrid',role:'owner',property:{name:'BITE QA property',city:'Synthetic city'},settings:{}},routes:{},actions:{},forms:{},p:{},view:'pos',today:'2026-11-30',dom:{getElementById(){return null;},querySelector(){return null;}},ctx:{sb:{from:query},getAccess:()=>({memberships:restaurantRole?[{restaurant_id:scope.restaurantId,role:restaurantRole}]:[]})},can:()=>permitted,scope:()=>({...scope}),assertCurrent:s=>{if(stale||s.key!==scope.key)throw Object.assign(Error('stale scope'),{code:'BITE_STALE_SCOPE'});},current:s=>!stale&&s.key===scope.key,
 route(id,meta,render){A.routes[id]={...meta,render};},on(id,fn){A.actions[id]=fn;},form(id,fn){A.forms[id]=fn;},e:E,moneyPaise:n=>Number.isSafeInteger(n)?'₹'+(n/100).toFixed(2):'—',money:n=>'₹'+n,paise:v=>{const x=String(v);if(!/^-?\d+(?:\.\d{1,2})?$/.test(x))throw Error('money');return Math.round(Number(x)*100);},uid:()=>randomUUID(),date:v=>v||'—',icon:n=>'<svg>'+n+'</svg>',badge:(v,t)=>'<span>'+E(v)+'</span>',note:t=>'<aside>'+E(t)+'</aside>',empty:(t,b,a='')=>'<p>'+E(t)+E(b)+a+'</p>',btn:(l,act,args={})=>'<button data-act="'+act+'" data-args="'+E(JSON.stringify(args))+'">'+E(l)+'</button>',nav:(l,id,p={})=>'<button data-route="'+id+'">'+E(l)+'</button>',field:(label,name,value='',o={})=>'<label>'+E(label)+'<input name="'+E(name)+'" value="'+E(value)+'"></label>',panel:(t,b,a='')=>'<section><h2>'+E(t)+'</h2>'+b+a+'</section>',metric:(l,v,n)=>'<div>'+E(l)+E(v)+E(n)+'</div>',tabs:items=>items.map(i=>'<button>'+E(i.label)+'</button>').join(''),csv:rows=>JSON.stringify(rows),toast:t=>A.lastToast=t,unavailable:(t,r)=>A.lastUnavailable={t,r},modal:o=>A.lastModal=o,confirm:o=>A.lastConfirm=o,close:()=>A.lastModal=null,refresh:()=>{},go:async(id,p={})=>{A.view=id;A.p=p;},invalidate:()=>{},reload:async()=>resource.load(scope),print:(t,h)=>A.printed={t,h},download:(n,c)=>A.downloaded={n,c},copy:async t=>t,
 idempotent:async(name,payload,send)=>send(randomUUID()),mutate:async(key,fn,options={})=>{const r=await fn();if(options.close)A.close();if(options.reload)await A.reload(options.reload);return r;},
 rpc:async(name,args)=>{calls.push({rpc:name,args:copy(args)});if(rpcOverride){const result=await rpcOverride(name,args);if(result!==undefined)return result;}if(name==='respond_customer_order_request'){const r=tables.restaurant_customer_order_requests.find(r=>r.id===args.p_request_id);if(!r||r.status!=='Pending')throw Error('This request has already been handled.');r.status=args.p_decision;r.response=args.p_response;r.responded_at='2026-11-30T07:00:00Z';if(args.p_decision==='Approved')tables.orders.find(o=>o.id===r.order_id).status='Cancelled';return true;}if(name==='bite_owner_pos_quote_v1'){const lines=args.p_lines.map(l=>{const item=tables.menu_items.find(m=>m.id===l.menu_item_id),options=l.option_choice_ids.map(id=>{const c=tables.menu_option_choices.find(x=>x.id===id),g=tables.menu_option_groups.find(x=>x.id===c.option_group_id);return{choice_id:c.id,group_id:g.id,group_name:g.name,name:c.name,price_delta:c.price_delta};}),extra=options.reduce((n,x)=>n+Number(x.price_delta),0),price=Number(item.price)+extra;return{...l,item_name:item.name,note:l.note||'',base_unit_price:item.price,options,option_unit_total:extra,unit_price:price,final_unit_price:price,line_total:price*l.quantity,line_key:l.menu_item_id+'|'+l.option_choice_ids.join(',')+'|'+(l.note||'')};});return{restaurant_id:scope.restaurantId,currency:'INR',quote_only:true,authorizes_payment:false,lines,food_subtotal:lines.reduce((n,l)=>n+l.line_total,0),quote_token:'synthetic-token'};}if(name in fixture.rpcs)return copy(fixture.rpcs[name]);throw Error('Unmocked mutation '+name);}
 };
 const root={BiteOwnerProfessional:{register(n,f){assert.equal(n,'restaurant');factory=f;}},BiteOwner:{day:d=>d?new Date(d).toISOString().slice(0,10):'2026-11-30'},crypto:{randomUUID},...(readTimeout===undefined?{}:{setTimeout:fn=>setTimeout(fn,readTimeout),clearTimeout}),location:{href:'https://example.test/index.html'}};
 vm.runInNewContext(code,{window:root,FormData,URL,Date,Math,Set,Map,JSON,Number,String,Array,Object,Error,Intl,Uint8Array});const resource=factory(A);
 return{A,resource,scope,calls,tables,setAllowed:v=>permitted=v,setStale:()=>stale=true,setRole:v=>restaurantRole=v,setRPC:fn=>rpcOverride=fn};
}
test('actual loader maps production-shaped fixture; every approved route renders without sample seed',async()=>{const h=harness();await h.resource.load(h.scope);assert.equal(Object.keys(h.A.routes).length,15);assert.equal(h.A.s.restaurant.menu.length,13);assert.equal(h.A.s.restaurant.bills.length,3);assert.equal(h.A.s.restaurant.held.length,2);assert.equal(h.A.s.restaurant.archive.length,2);assert.equal(h.A.s.restaurant.orders.length,3);for(const [id,r]of Object.entries(h.A.routes)){h.A.view=id;h.A.p=fixture._meta.routeIds[id]?{id:fixture._meta.routeIds[id]}:{};const html=r.render();assert.equal(typeof html,'string',id);assert.ok(html.length>20,id);assert.doesNotMatch(html,/NaN|undefined|Online paid sample|2026-10.*अक्टूबर 2026/);}assert.equal(h.A.s.restaurant.ledger.filter(x=>x.kind==='sale').reduce((n,x)=>n+x.amountPaise,0),285000);assert.equal(h.A.s.restaurant.ledger.filter(x=>x.kind==='collection').reduce((n,x)=>n+x.amountPaise,0),205000);});
test('reference 54 actions and 21 forms are registered; extra real workflows are explicit',async()=>{const h=harness();await h.resource.load(h.scope);const expected=['r-filter-category','r-filter-menuCategory','r-filter-menuChannel','r-filter-billStatus','r-filter-orderStatus','r-filter-orderType','r-filter-tableArea','r-filter-heldType','r-filter-archiveMonth','r-filter-reviewFilter','r-filter-reportSource','r-close','r-search','r-start','r-show-cart','r-context','r-item','r-item-total','r-qty','r-remove-line','r-discount','r-hold','r-resume','r-void-held','r-split-items','r-payment','r-payment-mode','r-tender-total','r-print','r-download-receipt','r-export-bills','r-archive-view','r-refund','r-refund-review','r-menu-category','r-menu-availability','r-variant-add','r-variant-remove','r-photo-file','r-photo-remove','r-addon-edit','r-addon-toggle','r-table-open','r-table-start','r-table-reserve','r-table-edit','r-table-move','r-order-next','r-order-cancel','r-order-create','r-order-export','r-filter-qrCategory','r-review-reply','r-report-export'];for(const id of expected)assert.equal(typeof h.A.actions[id],'function',id);assert.equal(Object.keys(h.A.forms).length,26);assert.equal(typeof h.A.forms['r-quick-create-save'],'function');assert.equal(typeof h.A.actions['r-quick-add'],'function');assert.equal(typeof h.A.actions['r-quick-create'],'function');assert.equal(typeof h.A.forms['r-gst-settings'],'function');assert.equal(typeof h.A.forms['r-archive-correct-save'],'function');assert.equal(typeof h.A.actions['r-archive-correct'],'function');assert.equal(typeof h.A.actions['r-review-publish'],'function');});
test('cart options are server quoted and distinct lines include notes; no client ledger posting',async()=>{const h=harness();await h.resource.load(h.scope);await h.A.startPOS({channel:'takeaway'});const p=h.A.s.restaurant.menu[0];await h.A.forms['r-item-save']({menuId:p.id,variant:p.variants[0].id,qty:'2',note:'less spice'});const d=h.A.s.restaurant.draft;assert.equal(d.lines.length,1);assert.equal(d.lines[0].qty,2);assert.equal(d.lines[0].unitPricePaise,24000);assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_pos_quote_v1').length,1);assert.ok(!('post'in h.A));await h.A.actions['r-payment']();assert.match(h.A.lastModal.body,/confirmed/);assert.doesNotMatch(h.A.lastModal.body,/DEMO|1234|नमूना/);});
test('role change after opening a form blocks business mutation',async()=>{const h=harness();await h.resource.load(h.scope);h.A.actions['r-addon-edit']({});h.setAllowed(false);const before=h.calls.length;const outcome=await h.A.forms['r-addon-save']({name:'New',price:'5',available:'yes'});assert.equal(outcome,false);assert.equal(h.calls.length,before);});
test('stale scope response never becomes visible property data',async()=>{const h=harness();h.setStale();await assert.rejects(()=>h.resource.load(h.scope),/stale scope/);assert.equal(h.A.s.restaurant.menu.length,0);});
test('no fake prepaid order, fixed handover code or automatic review publish',async()=>{const h=harness();await h.resource.load(h.scope);h.A.actions['r-order-create']();assert.ok(h.A.lastModal);const before=h.calls.length;assert.equal(await h.A.forms['r-order-create']({}),false);assert.equal(h.calls.length,before);const delivery=h.A.s.restaurant.orders.find(x=>x.type==='Delivery');h.A.actions['r-order-next']({id:delivery.id});assert.match(h.A.lastModal.body,/r-delivery-link/);assert.doesNotMatch(h.A.lastModal.body,/1234|name="code"/);h.A.actions['r-review-reply']({id:h.A.s.restaurant.reviews[0].id});assert.match(h.A.lastModal.title,/निजी/);assert.ok(!h.calls.some(c=>c.rpc==='respond_restaurant_review'));});
test('reports include dated receipts and sale adjustments from older source bills',async()=>{
 const h=harness(),id=randomUUID(),old={...h.tables.orders.find(o=>o.channel.startsWith('POS - ')),id,order_code:'OLD-SOURCE',order_date:'2026-10-01T06:30:00Z',status:'Completed'};
 h.tables.orders.push(old);
 h.tables.restaurant_order_payments.push({id:randomUUID(),order_id:id,restaurant_id:h.scope.restaurantId,amount:'100',payment_method:'Cash',payment_date:'2026-11-30'});
 h.tables.restaurant_order_refunds.push({id:randomUUID(),order_id:id,restaurant_id:h.scope.restaurantId,refund_amount:'10.05',cancelled_sale_amount:'10.05',payment_method:'Cash',refund_date:'2026-11-30'});
 h.A.view='restaurant-reports';h.A.s.restaurant.filters.reportFrom='2026-11-30';h.A.s.restaurant.filters.reportTo='2026-11-30';
 await h.resource.load(h.scope);
 const facts=h.A.s.restaurant.ledger.filter(x=>x.sourceId===id);
 assert(facts.some(x=>x.kind==='collection'&&x.day==='2026-11-30'&&x.amountPaise===10000));
 assert(facts.some(x=>x.kind==='sale-adjustment'&&x.day==='2026-11-30'&&x.amountPaise===-1005));
 assert(facts.some(x=>x.kind==='sale'&&x.day==='2026-10-01'));
});
test('online report separates food basis/provider money and uses 11AM sales day',async()=>{
 const h=harness(),order=h.tables.orders.find(o=>o.channel==='Own Platform'),f=h.tables.order_financials.find(x=>x.order_id===order.id);
 order.order_date='2026-12-01T04:00:00Z';// Dec1 09:30 IST is Nov30 business day.
 Object.assign(f,{food_subtotal:'100',restaurant_discount:'10',commissionable_food_value:'90',customer_payable_amount:'120',payment_status:'partially_refunded',refund_amount_actual:'5',created_at:order.order_date});
 h.tables.bite_refund_jobs.push({id:randomUUID(),restaurant_id:h.scope.restaurantId,order_id:order.id,amount:'5',status:'succeeded',provider_status:'SUCCESS',provider_checked_at:'2026-12-01T04:15:00Z',created_at:'2026-12-01T04:10:00Z'});
 h.A.view='restaurant-reports';h.A.s.restaurant.filters.reportFrom='2026-11-30';h.A.s.restaurant.filters.reportTo='2026-11-30';
 await h.resource.load(h.scope);
 const facts=h.A.s.restaurant.ledger.filter(x=>x.sourceId===order.id);
 assert(facts.some(x=>x.kind==='sale'&&x.day==='2026-11-30'&&x.amountPaise===9000));
 assert(facts.some(x=>x.kind==='collection'&&x.day==='2026-11-30'&&x.amountPaise===12000&&x.method==='provider'));
 assert(facts.some(x=>x.kind==='refund'&&x.day==='2026-11-30'&&x.amountPaise===500));
 assert(!facts.some(x=>x.kind==='sale-adjustment'),'No guessed allocation of provider refund to food');
 assert.equal(h.A.s.restaurant.orders.find(x=>x.id===order.id).day,'2026-12-01','Receipt keeps actual date');
});
test('selected old receipt loads outside date range and QR has real permanent public links',async()=>{
 const h=harness(),id=randomUUID();h.tables.orders.push({...h.tables.orders[0],id,order_code:'EXACT-OLD',order_date:'2025-01-01T06:30:00Z',status:'Completed'});
 await h.resource.load(h.scope,{view:'bill-detail',params:{id}});
 assert(h.A.s.restaurant.bills.some(x=>x.id===id));
 const html=h.A.routes['qr-menu'].render();
 assert.match(html,/menu-qr\.html\?restaurant=/);assert.match(html,/menu-qr-card\.html\?restaurant=/);
});
test('customer request inbox retrieves older source orders with tenant scope and keeps request history separate',async()=>{
 const h=harness(),source=h.tables.orders.find(o=>o.channel==='Own Platform'),id=randomUUID(),requestId=randomUUID();
 h.tables.orders.push({...source,id,order_code:'OLDER-COMPLAINT',status:'Completed',order_date:'2025-01-01T06:30:00Z'});
 h.tables.restaurant_customer_order_requests.push({id:requestId,restaurant_id:h.scope.restaurantId,order_id:id,request_type:'complaint',status:'Pending',message:'Food arrived cold <script>unsafe()</script>',created_at:'2026-11-30T06:50:00Z'});
 h.tables.restaurant_customer_order_requests.push({id:randomUUID(),restaurant_id:randomUUID(),order_id:id,request_type:'complaint',status:'Pending',message:'OTHER RESTAURANT',created_at:'2026-11-30T06:55:00Z'});
 h.A.view='orders';await h.resource.load(h.scope);
 assert(h.A.s.restaurant.orders.some(o=>o.id===id),'source order is loaded even outside current 30-day range');
 assert.equal(h.A.s.restaurant.customerRequests.length,2);
 const html=h.A.routes.orders.render();assert.match(html,/OLDER-COMPLAINT/);assert.match(html,/&lt;script&gt;/);assert.doesNotMatch(html,/<script>|OTHER RESTAURANT/);
 h.A.p={id};assert.match(h.A.routes['order-detail'].render(),/Food arrived cold/);
 const notice=h.resource.notices().find(n=>n.id==='restaurant-customer-request:'+requestId);assert.equal(notice.route,'orders');assert.equal(notice.params.requestId,requestId);
 h.A.p={requestId};assert.doesNotMatch(h.A.routes.orders.render(),/Synthetic QA request: plan changed/,'focused notification opens its own request');
 h.resource.clear();assert.equal(h.A.s.restaurant.customerRequests.length,0);assert.equal(h.resource.notices().length,0);
});
test('Owner cancellation response uses existing RPC once, saves only confirmed decision, and claims no completed provider refund',async()=>{
 const h=harness();h.A.view='orders';await h.resource.load(h.scope);const request=h.A.s.restaurant.customerRequests[0];
 h.A.actions['r-order-request-review']({id:request.id,decision:'Approved'});
 assert.match(h.A.lastModal.body,/r-order-request-respond/);assert.match(h.A.lastModal.body,/provider/);
 await h.A.forms['r-order-request-respond']({id:request.id,decision:'Approved',response:'  Your request has been reviewed.  '});
 const calls=h.calls.filter(c=>c.rpc==='respond_customer_order_request');assert.equal(calls.length,1);
 assert.deepEqual(calls[0].args,{p_request_id:request.id,p_decision:'Approved',p_response:'Your request has been reviewed.'});
 assert.equal(h.A.s.restaurant.customerRequests.find(r=>r.id===request.id).status,'Approved');
 assert.equal(h.A.s.restaurant.orders.find(o=>o.id===request.orderId).originalStatus,'Cancelled');
 assert.equal(h.A.lastModal,null);assert(!h.calls.some(c=>c.rpc&&/refund|payment|checkout/.test(c.rpc)));
 h.A.actions['r-order-request-status']({value:'history'});assert.match(h.A.routes.orders.render(),/Your request has been reviewed/);
});
test('Manager may resolve a complaint but cannot approve OR reject a cancellation request',async()=>{
 const h=harness();h.setRole('manager');await h.resource.load(h.scope);const cancel=h.A.s.restaurant.customerRequests[0],before=h.calls.length;
 for(const decision of ['Approved','Rejected']){
  assert.equal(h.A.actions['r-order-request-review']({id:cancel.id,decision}),false);
  assert.equal(await h.A.forms['r-order-request-respond']({id:cancel.id,decision,response:'Manager response'}),false);
 }
 assert.equal(h.calls.length,before);
 const id=randomUUID();h.tables.restaurant_customer_order_requests.push({...h.tables.restaurant_customer_order_requests[0],id,request_type:'complaint',message:'Review the completed order issue'});
 await h.resource.load(h.scope);h.A.actions['r-order-request-review']({id,decision:'Resolved'});assert.match(h.A.lastModal.body,/r-order-request-respond/);
 await h.A.forms['r-order-request-respond']({id,decision:'Resolved',response:'We reviewed and resolved the reported issue.'});
 assert.equal(h.calls.filter(c=>c.rpc==='respond_customer_order_request').length,1);assert.equal(h.A.s.restaurant.customerRequests.find(r=>r.id===id).status,'Resolved');
});
test('request decision validates type, reply length, current eligibility and handled state before sending',async()=>{
 const h=harness();await h.resource.load(h.scope);const r=h.A.s.restaurant.customerRequests[0],before=h.calls.length;
 for(const response of ['', 'ab', ' '.repeat(4), 'a'.repeat(501)])assert.throws(()=>h.A.forms['r-order-request-respond']({id:r.id,decision:'Approved',response}),/3–500/);
 assert.throws(()=>h.A.forms['r-order-request-respond']({id:r.id,decision:'Resolved',response:'Valid response'}),/सही निर्णय/);
 assert.equal(h.calls.length,before);
 h.tables.orders.find(o=>o.id===r.orderId).status='Completed';await h.resource.load(h.scope);const beforeInvalid=h.calls.length;
 assert.throws(()=>h.A.forms['r-order-request-respond']({id:r.id,decision:'Approved',response:'Valid response'}),/वर्तमान स्थिति/);
 assert.equal(h.calls.length,beforeInvalid);
 await h.A.forms['r-order-request-respond']({id:r.id,decision:'Rejected',response:'This order has already completed.'});
 const after=h.calls.length;assert.equal(await h.A.forms['r-order-request-respond']({id:r.id,decision:'Rejected',response:'Repeated response'}),false);assert.equal(h.calls.length,after);
});
test('revoked restaurant role, revoked orders permission and changed scope block stale customer response callbacks',async()=>{
 for(const revoke of [h=>h.setRole('cashier'),h=>h.setRole(null),h=>h.setAllowed(false),h=>{h.scope.key='new-property';}]){
  const h=harness();await h.resource.load(h.scope);const r=h.A.s.restaurant.customerRequests[0];h.A.actions['r-order-request-review']({id:r.id,decision:'Rejected'});revoke(h);
  const before=h.calls.length;assert.equal(await h.A.forms['r-order-request-respond']({id:r.id,decision:'Rejected',response:'Response after permission changed'}),false);assert.equal(h.calls.length,before);
 }
});
test('unconfirmed or failed customer request response preserves pending record and open dialog',async()=>{
 for(const response of [false,'failure']){
  const h=harness();await h.resource.load(h.scope);const r=h.A.s.restaurant.customerRequests[0];h.A.actions['r-order-request-review']({id:r.id,decision:'Rejected'});
  h.setRPC(async(name)=>{if(name==='respond_customer_order_request'){if(response==='failure')throw Error('Server connection failed');return false;}});
  await assert.rejects(()=>h.A.forms['r-order-request-respond']({id:r.id,decision:'Rejected',response:'A reviewed response'}),response==='failure'?/Server connection failed/:/पुष्टि नहीं मिली/);
  assert.equal(h.A.s.restaurant.customerRequests[0].status,'Pending');assert(h.A.lastModal);assert.equal(h.A.s.restaurant.customerRequests[0].response,'');
 }
});

test('response-local restaurant indexes preserve menu options, source order rows and dated payments',async()=>{
 const h=harness();await h.resource.load(h.scope);
 const R=h.A.s.restaurant,raw=R.raw,cents=v=>Math.round(Number(v)*100);
 for(const m of R.menu){
  const original=raw.menu.find(x=>x.id===m.id);
  const linked=(raw.groups||[]).filter(g=>(raw.links||[]).some(l=>l.menu_item_id===m.id&&l.option_group_id===g.id&&l.is_available));
  const variant=linked.find(g=>g.id===original.owner_variant_group_id);
  assert.equal(m.pricePaise,cents(original.price));
  assert.equal(m.variantGroupId,variant?.id);
  assert.deepEqual(copy(m.optionGroups.map(g=>g.id)),copy(linked.filter(g=>g.id!==variant?.id).map(g=>g.id)));
  for(const g of m.optionGroups)assert.deepEqual(copy(g.choices.map(x=>x.id)),copy(raw.choices.filter(x=>x.option_group_id===g.id).map(x=>x.id)));
 }
 for(const bill of R.bills){
  const receiptRows=(raw.payments||[]).filter(x=>x.order_id===bill.id);
  assert.deepEqual(copy(bill.payments.map(p=>[p.id,p.amountPaise,p.date])),copy(receiptRows.map(x=>[x.id,cents(x.amount),x.payment_date])));
  assert.equal(bill.refundPaise,(raw.refunds||[]).filter(x=>x.order_id===bill.id).reduce((n,x)=>n+cents(x.refund_amount),0));
  const snapshot=(raw.roomSnapshots||[]).find(x=>x.order_id===bill.id);
  const lines=snapshot?(snapshot.quote?.lines||[]):(raw.items||[]).filter(x=>x.order_id===bill.id);
  assert.deepEqual(copy(bill.lines.map(x=>[x.menuId,x.qty,x.unitPricePaise])),copy(lines.map(x=>[x.menu_item_id,Number(x.quantity),cents(x.unit_price)])));
 }
 for(const order of R.orders){
  const history=(raw.history||[]).filter(x=>x.order_id===order.id).sort((a,b)=>String(a.changed_at).localeCompare(b.changed_at));
  assert.deepEqual(copy(order.history.map(x=>x.text)),copy(history.map(x=>x.to_status+(x.note?' · '+x.note:''))));
 }
 assert.equal(R.menu.length,13);
 h.resource.clear();assert.equal(R.menu.length,0);assert.equal(R.bills.length,0);assert.equal(R.orders.length,0);
});


test('cold New POS Bill reads only editor data and defers full ledger/history/reviews',async()=>{
 const h=harness(),request={view:'new-bill',params:{}};
 h.A.view='new-bill';
 await h.resource.load(h.scope,request);
 const names=h.calls.map(c=>c.table).filter(Boolean);
 assert.deepEqual([...new Set(names)].sort(),['menu_categories','menu_items','menu_option_groups','menu_option_choices','menu_item_option_groups','restaurant_tables','restaurant_pos_drafts','restaurant_customers'].sort());
 assert.deepEqual(h.calls.filter(c=>c.rpc).map(c=>c.rpc).sort(),['bite_owner_restaurant_contract_v1','bite_room_charge_targets'].sort());
 assert.equal(h.A.s.restaurant.menu.length,13);
 assert.equal(h.A.s.restaurant.held.length,2);
 assert.equal(h.A.s.restaurant.bills.length,0);
 assert.match(h.A.routes['new-bill'].render(),/r-menu-grid/);
 const p=h.A.s.restaurant.menu.find(x=>x.available&&x.channels.pos);
 await h.A.startPOS({channel:'takeaway'});
 await h.A.forms['r-item-save']({menuId:p.id,variant:p.variants[0].id,qty:'1'});
 assert.equal(h.A.s.restaurant.draft.lines.length,1);
 assert.ok(h.calls.some(c=>c.rpc==='bite_owner_pos_quote_v1'),'item is still server quoted');
 await h.A.actions['r-payment']();
 assert.match(h.A.lastModal.body,/confirmed/);
 assert.ok(h.calls.filter(c=>c.rpc==='bite_owner_pos_quote_v1').length>=2,'final review requotes');
 h.A.view='pos-history';await h.resource.load(h.scope,{view:'pos-history',params:{}});
 assert.equal(h.A.s.restaurant.bills.length,3);assert.ok(h.calls.some(c=>c.table==='restaurant_order_payments'));
});
test('a full read covers the POS editor only for matching dates, not the reverse',()=>{
 const {resource}=harness(),full=resource.readKey({view:'pos',params:{}}),editor=resource.readKey({view:'new-bill',params:{}});
 assert.equal(resource.readCovers(full,editor),true);
 assert.equal(resource.readCovers(editor,full),false);
 assert.equal(resource.readCovers(full,['editor','1900-01-01','1900-01-01']),false);
 assert.equal(resource.readCovers([...full.slice(0,7),false],editor),false);
});
test('editor refresh retains the last complete financial/order projection and refuses stale property responses',async()=>{
 const h=harness();await h.resource.load(h.scope,{view:'pos',params:{}});
 const before=JSON.stringify({bills:h.A.s.restaurant.bills,orders:h.A.s.restaurant.orders,ledger:h.A.s.restaurant.ledger});
 await h.resource.load(h.scope,{view:'new-bill',params:{}});
 assert.equal(JSON.stringify({bills:h.A.s.restaurant.bills,orders:h.A.s.restaurant.orders,ledger:h.A.s.restaurant.ledger}),before);
 const stale=harness();stale.setStale();
 await assert.rejects(()=>stale.resource.load(stale.scope,{view:'new-bill',params:{}}),/stale scope/);
 assert.equal(stale.A.s.restaurant.menu.length,0);
});


test('cold online queue avoids POS and finance history, keeps trusted payment evidence and request source records',async()=>{
 const h=harness(),r=h.A.s.restaurant;
 await h.resource.load(h.scope,{view:'new-bill',params:{}});
 const menu=JSON.stringify(r.menu),held=JSON.stringify(r.held),start=h.calls.length;
 h.A.view='orders';await h.resource.load(h.scope,{view:'orders',params:{}});
 const reads=h.calls.slice(start),tables=new Set(reads.map(c=>c.table).filter(Boolean));
 for(const name of ['menu_items','menu_categories','restaurant_pos_drafts','restaurant_order_payments','restaurant_order_refunds','restaurant_tables','restaurant_reviews','bite_owner_historical_entries','bite_folio_entries','bite_owner_room_pos_snapshots'])assert.ok(!tables.has(name),name+' not required for online queue');
 for(const name of ['orders','order_items','order_financials','order_status_history','bite_order_confirmations','restaurant_customer_order_requests','bite_refund_jobs'])assert.ok(tables.has(name),name+' must be read');
 assert.ok(reads.some(c=>c.rpc==='bite_owner_order_signals_v1'),'trusted order payment signals remain');
 assert.equal(JSON.stringify(r.menu),menu);assert.equal(JSON.stringify(r.held),held);
 assert.equal(r.orders.length,3);assert.equal(r.bills.length,0);
 assert.match(h.A.routes.orders.render(),/r-order-board/);
 const queue=h.resource.readKey({view:'orders',params:{}}),known=h.resource.readKey({view:'order-detail',params:{id:r.orders[0].id}}),missing=h.resource.readKey({view:'order-detail',params:{id:randomUUID()}});
 assert.ok(h.resource.readCovers(queue,known));assert.equal(h.resource.readCovers(queue,missing),false);
 assert.equal(h.resource.readCovers(queue,h.resource.readKey({view:'new-bill',params:{}})),false);
 assert.equal(h.resource.readCovers(queue,h.resource.readKey({view:'pos-history',params:{}})),false);
});
test('online queue and full receipt history retain distinct coverage; stale online scope never applies rows',async()=>{
 const h=harness();await h.resource.load(h.scope,{view:'orders',params:{}});
 await h.resource.load(h.scope,{view:'pos-history',params:{}});assert.equal(h.A.s.restaurant.bills.length,3);
 const ledger=JSON.stringify(h.A.s.restaurant.ledger);
 await h.resource.load(h.scope,{view:'orders',params:{}});assert.equal(JSON.stringify(h.A.s.restaurant.ledger),ledger);
 const stale=harness();stale.setStale();await assert.rejects(()=>stale.resource.load(stale.scope,{view:'orders',params:{}}),/stale scope/);
 assert.equal(stale.A.s.restaurant.orders.length,0);
});

test('a stalled online payment-signal read produces recoverable timeout without applying or accepting unverified records',async()=>{
 const h=harness({readTimeout:10});let finish;
 h.setRPC(name=>name==='bite_owner_order_signals_v1'?new Promise(resolve=>finish=resolve):undefined);
 await assert.rejects(()=>h.resource.load(h.scope,{view:'orders',params:{}}),{code:'BITE_READ_TIMEOUT'});
 assert.equal(h.A.s.restaurant.orders.length,0);
 finish([]);await new Promise(resolve=>setImmediate(resolve));assert.equal(h.A.s.restaurant.orders.length,0,'late read does not apply stale data');
 h.setRPC(()=>undefined);await h.resource.load(h.scope,{view:'orders',params:{}});
 assert.equal(h.A.s.restaurant.orders.length,3,'retry restores verified queue');
});

test('an order queue with 10,000 historical decisions still reads the current approvals in one page',async()=>{
 const h=harness(),restaurant_id=h.scope.restaurantId;
 const future=new Date(Date.now()+3600000).toISOString();
 h.tables.bite_order_confirmations=Array.from({length:10000},(_,i)=>({
  restaurant_id,intent_id:'past-'+i,state:'approved',expires_at:future
 }));
 h.tables.bite_order_confirmations.push(
  {restaurant_id,intent_id:'expired',state:'pending',expires_at:'2020-01-01T00:00:00Z'},
  {restaurant_id:'another-outlet',intent_id:'foreign',state:'pending',expires_at:future},
  {restaurant_id,intent_id:'current',state:'pending',expires_at:future}
 );
 await h.resource.load(h.scope,{view:'orders',params:{}});
 assert.deepEqual(Array.from(h.A.s.restaurant.confirmations,row=>row.intent_id),['current']);
 assert.equal(h.calls.filter(call=>call.table==='bite_order_confirmations').length,1);
 assert.ok(h.A.s.restaurant.orders.length>0);
});

test('POS quantity callback rejects fractional and invalid changes before mutating cart',async()=>{
 const h=harness();await h.resource.load(h.scope);await h.A.startPOS({channel:'takeaway'});
 const p=h.A.s.restaurant.menu.find(x=>x.available&&x.channels.pos);
 await h.A.forms['r-item-save']({menuId:p.id,variant:p.variants[0].id,qty:'1'});
 const line=h.A.s.restaurant.draft.lines[0],id=line.id;
 for(const delta of ['bad',0.5,-0.5,Infinity]){assert.throws(()=>h.A.actions['r-qty']({id,delta}),/quantity|मात्रा/i);assert.equal(line.qty,1);}
 for(let i=0;i<9;i++)h.A.actions['r-qty']({id,delta:1});
 assert.equal(h.A.s.restaurant.draft.lines.length,1);assert.equal(line.qty,10);assert.equal(line.totalPaise,line.unitPricePaise*10);
});
test('negative split tender must fail before any bill issue RPC, never be silently dropped',async()=>{
 const h=harness();await h.resource.load(h.scope);await h.A.startPOS({channel:'takeaway'});
 const p=h.A.s.restaurant.menu.find(x=>x.available&&x.channels.pos);
 await h.A.forms['r-item-save']({menuId:p.id,variant:p.variants[0].id,qty:'1'});await h.A.actions['r-payment']();
 const amount=(h.A.s.restaurant.draft.lines[0].unitPricePaise/100).toFixed(2);
 let issued=0;h.setRPC((name)=>{if(name==='bite_owner_pos_issue_v1'){issued++;return{order_id:randomUUID()};}});
 await assert.rejects(()=>h.A.forms['r-issue']({confirmed:'yes',method:'split',cash:amount,upi:'-1.00',card:'0'}),/negative|ऋणात्मक|नकारात्मक/i);
 assert.equal(issued,0);assert.equal(h.A.s.restaurant.draft.lines.length,1);
});

test('L087 re-quotes a changing menu, shows both prices and retains the cart until the exact new price is accepted',async()=>{
 const h=harness();
 await h.resource.load(h.scope);
 await h.A.startPOS({channel:'takeaway'});
 const item=h.A.s.restaurant.menu.find(item=>item.available&&item.channels.pos);
 await h.A.forms['r-item-save']({menuId:item.id,variant:item.variants[0].id,qty:'1'});
 const cart=h.A.s.restaurant.draft;
 const before=cart.lines[0].unitPricePaise;
 const menuRow=h.tables.menu_items.find(row=>row.id===item.id);
 menuRow.price=Number(menuRow.price)+10;
 await h.A.actions['r-payment']();
 assert.ok(h.A.lastConfirm);
 assert.ok(h.A.lastConfirm.body.includes(h.A.moneyPaise(before)));
 assert.ok(h.A.lastConfirm.body.includes(h.A.moneyPaise(before+1000)));
 assert.equal(cart.lines[0].unitPricePaise,before);
 assert.equal(h.A.s.restaurant.quote,null);
 const firstConfirmation=h.A.lastConfirm;
 menuRow.price+=5;
 await firstConfirmation.onConfirm();
 assert.notEqual(h.A.lastConfirm,firstConfirmation);
 assert.ok(h.A.lastConfirm.body.includes(h.A.moneyPaise(before+1500)));
 assert.equal(cart.lines[0].unitPricePaise,before);
 await h.A.lastConfirm.onConfirm();
 assert.equal(cart.lines[0].unitPricePaise,before+1500);
 assert.match(h.A.lastModal.body,/data-form="r-issue"/);
 assert.equal(h.calls.filter(call=>call.rpc==='bite_owner_pos_issue_v1').length,0);
});

async function workbookPOS(){
 const h=harness();
 await h.resource.load(h.scope);
 await h.A.startPOS({channel:'takeaway'});
 const item=h.A.s.restaurant.menu.find(item=>item.available&&item.channels.pos);
 const add=()=>h.A.forms['r-item-save']({menuId:item.id,variant:item.variants[0].id,qty:'1'});
 return {h,item,add,cart:h.A.s.restaurant.draft};
}

for(const [id,count] of [['L067',1],['L068',2],['L069',5]]){
 test(id+' combines repeated identical POS selections at the exact quantity and subtotal',async()=>{
  const {cart,add}=await workbookPOS();
  for(let index=0;index<count;index++)await add();
  assert.equal(cart.lines.length,1);
  assert.equal(cart.lines[0].qty,count);
  assert.equal(cart.lines[0].totalPaise,cart.lines[0].unitPricePaise*count);
 });
}
test('L066 unavailable dish cannot enter an empty cart',async()=>{
 const {h,cart,item,add}=await workbookPOS();
 item.available=false;
 await assert.rejects(add);
 assert.equal(cart.lines.length,0);
 assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_pos_quote_v1').length,0);
});
test('L070 last quantity removed after review; L071 missing line does not alter a draft',async()=>{
 const {h,cart,add}=await workbookPOS();
 await add();
 h.A.actions['r-qty']({id:'missing',delta:-1});
 assert.equal(cart.lines[0].qty,1);
 const line=cart.lines[0];
 h.A.actions['r-qty']({id:line.id,delta:-1});
 assert.match(h.A.lastModal.body,/r-line-remove/);
 h.A.forms['r-line-remove']({id:line.id,reason:'Guest changed selection'});
 assert.equal(cart.lines.length,0);
});
test('L072 empty cart cannot reach payment review or issue a bill',async()=>{
 const {h}=await workbookPOS();
 assert.equal(await h.A.actions['r-payment'](),false);
 assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_pos_issue_v1').length,0);
});
for(const [id,method] of [['L073','cash'],['L074','upi']]){
 test(id+' one confirmed tender issues once and clears the draft; L083 rejects repeated submit',async()=>{
  const {h,cart,add}=await workbookPOS();
  await add();
  await h.A.actions['r-payment']();
  const value={confirmed:'yes',method,received:(cart.lines[0].totalPaise/100).toFixed(2),reference:'SYNTHETIC'};
  let issued=0;
  h.setRPC(name=>{if(name==='bite_owner_pos_issue_v1'){issued++;return {order_id:randomUUID()};}});
  await h.A.forms['r-issue'](value);
  assert.equal(issued,1);
  assert.equal(h.A.s.restaurant.draft,null);
  await assert.rejects(()=>h.A.forms['r-issue'](value));
  assert.equal(issued,1);
 });
}
for(const [id,room] of [['L075','103'],['L076','104'],['L077','201'],['L078','203']]){
 test(id+' POS refuses an unlisted room '+room+' and retains the cart',async()=>{
  const {h,cart,add}=await workbookPOS();await add();await h.A.actions['r-payment']();
  await assert.rejects(()=>h.A.forms['r-issue']({method:'room',confirmed:'yes',roomId:room}));
  assert.equal(cart.lines.length,1);
  assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_room_issue_v1').length,0);
 });
}
test('L081 unknown debtor and L085 unknown tender are refused before a POS write',async()=>{
 const {h,cart,add}=await workbookPOS();await add();await h.A.actions['r-payment']();
 for(const input of [{method:'credit',customerId:'missing'},{method:'unavailable-tender'}]){
  await assert.rejects(()=>h.A.forms['r-issue']({...input,confirmed:'yes'}));
  assert.equal(cart.lines.length,1);
 }
 assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_pos_issue_v1').length,0);
});
test('L084 POS navigation back retains the same draft',async()=>{
 const {h,cart,add}=await workbookPOS();await add();
 await h.A.go('pos-history');
 await h.A.go('new-bill');
 assert.equal(h.A.s.restaurant.draft,cart);
 assert.equal(cart.lines[0].qty,1);
});
test('L086 final quote refusal keeps the cart and invalidates the earlier review',async()=>{
 const {h,cart,add}=await workbookPOS();await add();await h.A.actions['r-payment']();
 h.setRPC(name=>{if(name==='bite_owner_pos_quote_v1')throw Error('Dish unavailable');});
 await assert.rejects(()=>h.A.actions['r-payment'](),/Dish unavailable/);
 assert.equal(cart.lines.length,1);assert.equal(h.A.s.restaurant.quote,null);
 await assert.rejects(()=>h.A.forms['r-issue']({method:'cash',confirmed:'yes',received:'999'}));
 assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_pos_issue_v1').length,0);
});

for(const [id,status,label] of [['L088','preparing','बन रहा है'],['L089','ready','तैयार'],['L090','completed','पूरा']]){
 test(id+' order detail renders its current '+status+' stage',async()=>{
  const h=harness();await h.resource.load(h.scope);
  const order=h.A.s.restaurant.orders[0];order.status=status;
  h.A.p={id:order.id};
  assert.ok(h.A.routes['order-detail'].render().includes(label));
 });
}

function recoveryFixture(h,{missing='',wrongActor=false}={}){
 const req=randomUUID(),id=randomUUID(),code='QA-RECOVER-'+req;
 h.tables.bite_owner_restaurant_requests=missing==='request'?[]:[{request_id:req,restaurant_id:h.scope.restaurantId,property_id:h.scope.propertyId,actor_id:wrongActor?randomUUID():h.scope.userId,kind:'pos.issue',result:missing==='result'?null:{order_id:id,order_code:code}}];
 h.tables.bite_owner_pos_issue_details=missing==='detail'?[]:[{order_id:id,request_id:req,restaurant_id:h.scope.restaurantId,property_id:h.scope.propertyId}];
 if(missing!=='order')h.tables.orders.push({...h.tables.orders.find(o=>o.channel.startsWith('POS - ')),id,order_code:code,channel:'POS - Takeaway'});
 let pending=true;
 h.A.hasPendingRequest=action=>{assert.equal(action,'restaurant.bite_owner_pos_issue_v1');return pending;};
 h.A.recoverRequest=async(action,verify)=>{assert.equal(action,'restaurant.bite_owner_pos_issue_v1');if(!pending)return false;const ok=await verify(req);if(ok)pending=false;return ok;};
 return {req,id,code,pending:()=>pending};
}
test('P135 read-only recovery opens the original canonical receipt and preserves another draft',async()=>{
 const h=harness();await h.resource.load(h.scope);h.A.s.uiLanguage='en';const p=recoveryFixture(h);
 assert.match(h.A.routes.pos.render(),/Check previous receipt/);
 const draft={orderCode:'DIFFERENT-UNISSUED-DRAFT',lines:[]};h.A.s.restaurant.draft=draft;
 const n=h.calls.length;const result=await h.A.actions['r-recover-issued-receipt']({});
 assert.equal(result.id,p.id);assert.equal(p.pending(),false);assert.equal(h.A.view,'bill-detail');assert.equal(h.A.p.id,p.id);assert.equal(h.A.s.restaurant.draft,draft);
 assert.deepEqual(h.calls.slice(n).filter(x=>x.table).map(x=>x.table),['bite_owner_restaurant_requests','bite_owner_pos_issue_details','orders']);
 assert.equal(h.calls.slice(n).some(x=>x.rpc||x.mutation),false);
 assert.doesNotMatch(h.A.routes.pos.render(),/Check previous receipt/);
});
test('P135 unknown, foreign, incomplete or missing canonical receipt never clears uncertain request',async()=>{
 for(const opts of [{missing:'request'},{missing:'result'},{missing:'detail'},{missing:'order'},{wrongActor:true}]){
  const h=harness();await h.resource.load(h.scope);h.A.s.uiLanguage='en';const p=recoveryFixture(h,opts),n=h.calls.length;
  assert.equal(await h.A.actions['r-recover-issued-receipt']({}),false);assert.equal(p.pending(),true);assert.notEqual(h.A.view,'bill-detail');
  assert.match(h.A.lastModal.body,/Do not collect again/);assert.equal(h.calls.slice(n).some(x=>x.rpc||x.mutation),false);
 }
});
test('P135 receipt recovery clears only the already issued draft and refuses revoked UI permission',async()=>{
 const h=harness();await h.resource.load(h.scope);const p=recoveryFixture(h);h.A.s.restaurant.draft={orderCode:p.code,lines:[]};
 await h.A.actions['r-recover-issued-receipt']({});assert.equal(h.A.s.restaurant.draft,null);
 const denied=harness();await denied.resource.load(denied.scope);const d=recoveryFixture(denied),n=denied.calls.length;denied.setAllowed(false);
 assert.equal(await denied.A.actions['r-recover-issued-receipt']({}),false);assert.equal(d.pending(),true);assert.equal(denied.calls.length,n);
});

test('P055 last-line removal and starting another bill require review; failed Hold cannot clear the unsaved cart',async()=>{
 const h=harness();await h.resource.load(h.scope);await h.A.startPOS({channel:'takeaway'});
 const p=h.A.s.restaurant.menu.find(x=>x.available&&x.channels.pos);
 await h.A.forms['r-item-save']({menuId:p.id,variant:p.variants[0].id,qty:'1'});
 const original=copy(h.A.s.restaurant.draft),id=original.lines[0].id;
 const writes=()=>h.calls.filter(c=>['bite_owner_pos_issue_v1','bite_owner_room_issue_v1'].includes(c.rpc)||c.mutation==='insert').length;
 const before=writes();
 await h.A.actions['r-qty']({id,delta:-1});
 assert.match(h.A.lastModal.body,/r-line-remove/);assert.deepEqual(copy(h.A.s.restaurant.draft),original);
 h.A.close();assert.deepEqual(copy(h.A.s.restaurant.draft),original);
 await h.A.startPOS({channel:'takeaway'});assert(h.A.lastConfirm);assert.deepEqual(copy(h.A.s.restaurant.draft),original);
 h.setRPC(name=>{if(name==='bite_owner_pos_draft_v1')throw Error('Synthetic Hold network failure');});
 await assert.rejects(()=>h.A.lastConfirm.onConfirm(),/Hold network failure/);assert.deepEqual(copy(h.A.s.restaurant.draft),original);
 assert.equal(writes(),before);
 await h.A.actions['r-remove-line']({id});await h.A.forms['r-line-remove']({id,reason:'Synthetic owner-confirmed removal'});
 assert.equal(h.A.s.restaurant.draft.lines.length,0);assert.equal(writes(),before);
});

test('P081 handover and completion hide direct cancel and reject stale UI calls without mutation',async()=>{
 const h=harness();await h.resource.load(h.scope);
 const o=h.A.s.restaurant.orders.find(x=>x.type==='Delivery');assert(o);
 h.A.view='order-detail';h.A.p={id:o.id};
 const calls=()=>h.calls.filter(x=>x.rpc==='bite_owner_order_action_v1').length;
 const before=calls();
 for(const [status,originalStatus] of [['handed-over','Handed Over'],['completed','Completed']]){
  Object.assign(o,{status,originalStatus});
  const html=h.A.routes['order-detail'].render();
  assert.doesNotMatch(html,/data-act="r-order-cancel"/);
  assert.match(html,/refund review \/ support/);
  await h.A.actions['r-order-cancel']({id:o.id});assert(h.A.lastUnavailable);
  await assert.rejects(async()=>h.A.forms['r-order-cancel']({id:o.id,reason:'Synthetic stale cancellation'}),/refund review \/ support/);
  assert.equal(calls(),before);
 }
 Object.assign(o,{status:'preparing',originalStatus:'Preparing'});
 assert.match(h.A.routes['order-detail'].render(),/data-act="r-order-cancel"/);
 await h.A.actions['r-order-cancel']({id:o.id});assert.match(h.A.lastModal.body,/r-order-cancel/);assert.equal(calls(),before);
});
test('P053 unavailable item from stale draft cannot enter payment review and remains editable',async()=>{
 const h=harness();await h.resource.load(h.scope);await h.A.startPOS({channel:'takeaway'});
 const p=h.A.s.restaurant.menu.find(x=>x.available&&x.channels.pos);
 await h.A.forms['r-item-save']({menuId:p.id,variant:p.variants[0].id,qty:'1'});
 const before=copy(h.A.s.restaurant.draft);
 h.setRPC(name=>{if(name==='bite_owner_pos_quote_v1')throw Error('Item unavailable');});
 await assert.rejects(()=>h.A.actions['r-payment'](),/unavailable/);
 assert.deepEqual(copy(h.A.s.restaurant.draft),before);assert.equal(h.A.s.restaurant.quote,null);
 assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_pos_issue_v1').length,0);
 await h.A.actions['r-remove-line']({id:before.lines[0].id});
 assert.match(h.A.lastModal.body,/r-line-remove/);
 await h.A.forms['r-line-remove']({id:before.lines[0].id,reason:'Item unavailable'});
 assert.equal(h.A.s.restaurant.draft.lines.length,0);
 assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_pos_issue_v1').length,0);
});


test('P065 blocked printer or download can retry the same loaded POS receipt without new transactions',async()=>{
 const h=harness();await h.resource.load(h.scope);const R=h.A.s.restaurant,b=R.bills[0],original=copy(b),data=copy(h.tables),n=h.calls.length;
 assert(b?.id);const p=h.A.print,d=h.A.download;
 h.A.print=()=>{throw Error('Synthetic printer blocked');};h.A.download=()=>{throw Error('Synthetic download blocked');};
 assert.throws(()=>h.A.actions['r-print']({id:b.id}),/printer blocked/);
 assert.throws(()=>h.A.actions['r-download-receipt']({id:b.id}),/download blocked/);
 assert.equal(h.A.printed,undefined);assert.equal(h.A.downloaded,undefined);
 h.A.print=p;h.A.download=d;h.A.actions['r-print']({id:b.id});h.A.actions['r-download-receipt']({id:b.id});
 const printed=copy(h.A.printed),downloaded=copy(h.A.downloaded);
 assert(printed.t.includes(b.code||b.id));assert(printed.h.includes(b.code||b.id));assert(downloaded.n.includes(b.code||b.id));assert(downloaded.c.includes(printed.h));
 h.A.actions['r-print']({id:b.id});h.A.actions['r-download-receipt']({id:b.id});
 assert.deepEqual(h.A.printed,printed);assert.deepEqual(h.A.downloaded,downloaded);
 assert.deepEqual(copy(R.bills[0]),original);assert.deepEqual(h.tables,data);assert.equal(h.calls.length,n);
});
test('P065 stale or unloaded POS receipt and revoked permission never expose a cached bill',async()=>{
 for(const invalidate of [h=>{h.scope.key='another-property';},h=>h.setStale(),h=>{h.A.s.restaurant.loaded=false;},h=>{h.scope.restaurantId=null;}]){
  const h=harness();await h.resource.load(h.scope);const id=h.A.s.restaurant.bills[0].id,n=h.calls.length;invalidate(h);
  for(const action of ['r-print','r-download-receipt'])assert.throws(()=>h.A.actions[action]({id}));
  assert.equal(h.A.printed,undefined);assert.equal(h.A.downloaded,undefined);assert.equal(h.calls.length,n);
 }
 const h=harness();await h.resource.load(h.scope);const id=h.A.s.restaurant.bills[0].id,n=h.calls.length;
 for(const action of ['r-print','r-download-receipt'])assert.throws(()=>h.A.actions[action]({id:'unknown-receipt'}));
 h.setAllowed(false);for(const action of ['r-print','r-download-receipt'])assert.equal(h.A.actions[action]({id}),false);
 assert.equal(h.A.printed,undefined);assert.equal(h.A.downloaded,undefined);assert.equal(h.calls.length,n);
});

/* P0 room-bound POS and quick billing regressions. Synthetic fixtures only. */
const quickRoomTargets=fixture.rpcs.bite_room_charge_targets;
const legacyQuickRoomTargets=quickRoomTargets.map(({room_id,...row})=>row);
const quickRoomContext={roomId:quickRoomTargets[0].room_id,stayId:quickRoomTargets[0].stay_id,folioId:quickRoomTargets[0].folio_id,number:quickRoomTargets[0].room,guestName:quickRoomTargets[0].guest,channel:'room-service'};
const quickSimple=(h,channel)=>h.A.s.restaurant.menu.find(p=>p.available&&p.channels[channel]&&p.variants.length===1&&!p.optionGroups.some(g=>g.is_available));
async function quickRoomReview(){
 const h=harness();h.setRPC(name=>name==='bite_room_charge_targets'?copy(legacyQuickRoomTargets):undefined);await h.resource.load(h.scope);await h.A.startPOS(quickRoomContext);
 const p=quickSimple(h,'room');assert.ok(p);
 await h.A.forms['r-item-save']({menuId:p.id,variant:p.variants[0].id,qty:'1'});await h.A.actions['r-payment']();return h;
}
test('P0 guest-origin POS: legacy room target without room UUID binds exact guest, hides other rooms',async()=>{
 const h=await quickRoomReview();assert.ok(h.A.lastModal.body.includes(quickRoomTargets[0].guest));assert.ok(!h.A.lastModal.body.includes(quickRoomTargets[1].guest));assert.ok(h.A.lastModal.body.includes(quickRoomContext.folioId));
 h.A.actions['r-context']();assert.ok(!h.A.lastModal.body.includes(quickRoomTargets[1].guest));
});
test('P0 guest-origin POS: substituted room and cash method denied before issue',async()=>{
 const h=await quickRoomReview();
 await assert.rejects(()=>h.A.forms['r-issue']({method:'room',confirmed:'yes',roomId:quickRoomTargets[1].folio_id}));
 await assert.rejects(()=>h.A.forms['r-issue']({method:'cash',confirmed:'yes',received:'999'}));
 assert.equal(h.calls.filter(c=>['bite_owner_pos_issue_v1','bite_owner_room_issue_v1'].includes(c.rpc)).length,0);
});
test('P0 guest-origin POS: exact legacy folio issues once without collection',async()=>{
 const h=await quickRoomReview();let issued=0;
 h.setRPC((name,args)=>{if(name==='bite_owner_room_issue_v1'){issued++;assert.equal(args.p_payload.folio_id,quickRoomContext.folioId);assert.ok(!args.p_payload.tenders);return {order_id:randomUUID()};}});
 await h.A.forms['r-issue']({method:'room',confirmed:'yes',roomId:quickRoomContext.folioId});assert.equal(issued,1);assert.equal(h.A.s.restaurant.draft,null);
});
test('P0 guest-origin POS: verified empty target list cannot fall back to a stale hotel stay',async()=>{
 const h=await quickRoomReview();h.A.hotelRooms=()=>[{id:quickRoomContext.roomId,...quickRoomContext}];h.setRPC(name=>name==='bite_room_charge_targets'?[]:undefined);await h.resource.load(h.scope);
 await assert.rejects(()=>h.A.actions['r-payment']());assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_room_issue_v1').length,0);
});
test('P0 quick search crosses selected category, renders compact matching rows and quotes simple item',async()=>{
 const h=harness();await h.resource.load(h.scope);await h.A.startPOS({channel:'takeaway'});const p=quickSimple(h,'pos');assert.ok(p);
 h.A.s.restaurant.filters.category='not-the-item-category';h.A.s.restaurant.filters.posSearch=p.name;
 const rendered=h.A.routes['new-bill'].render();assert.ok(rendered.includes(p.name)&&rendered.includes('r-quick-add'));
 await h.A.actions['r-quick-add']({id:p.id});assert.ok(h.A.s.restaurant.draft.lines.some(l=>l.menuId===p.id));assert.ok(h.calls.some(c=>c.rpc==='bite_owner_pos_quote_v1'));
});
test('P0 quick create saves canonical internal-only menu item then quotes exact quantity without issuing sale',async()=>{
 const h=harness();await h.resource.load(h.scope);await h.A.startPOS({channel:'takeaway'});h.A.actions['r-quick-create']();
 const token=h.A.lastModal.body.match(/name="token" value="([^"]+)"/)?.[1],cat=h.A.s.restaurant.quickCategories[0],id=randomUUID(),g=randomUUID(),v=randomUUID();assert.ok(token);
 h.setRPC((name,args)=>{if(name!=='bite_owner_menu_save_v1')return;const p=args.p_payload;assert.ok(p.channels.pos&&!p.channels.online&&!p.channels.qr&&!p.channels.room);
  h.tables.menu_items.push({id,restaurant_id:h.scope.restaurantId,category_id:cat.id,name:p.name,price:55,dietary_type:'veg',is_available:true,owner_pos:true,owner_online:false,owner_qr:false,owner_room:false,owner_variant_group_id:g});
  h.tables.menu_option_groups.push({id:g,restaurant_id:h.scope.restaurantId,name:'Serving',owner_kind:'variant',is_available:true,min_select:1,max_select:1});
  h.tables.menu_option_choices.push({id:v,restaurant_id:h.scope.restaurantId,option_group_id:g,name:'Regular',price_delta:0,is_available:true});
  h.tables.menu_item_option_groups.push({restaurant_id:h.scope.restaurantId,menu_item_id:id,option_group_id:g,is_available:true});return {id};
 });
 await h.A.forms['r-quick-create-save']({token,name:'Synthetic new dish',price:'55',qty:'2',dietary:'veg',category:cat.id,confirmed:'yes'});
 const line=h.A.s.restaurant.draft.lines.find(l=>l.menuId===id);assert.ok(line&&line.qty===2&&line.totalPaise===11000);
 assert.equal(h.calls.filter(c=>['bite_owner_pos_issue_v1','bite_owner_room_issue_v1'].includes(c.rpc)).length,0);
});
test('P0 quick create denies staff and existing dish name before menu write',async()=>{
 const h=harness();await h.resource.load(h.scope);await h.A.startPOS({channel:'takeaway'});
 h.setRole('staff');h.A.actions['r-quick-create']();assert.ok(!h.A.lastModal);
 h.setRole('owner');h.A.actions['r-quick-create']();const token=h.A.lastModal.body.match(/name="token" value="([^"]+)"/)?.[1];
 await assert.rejects(()=>h.A.forms['r-quick-create-save']({token,name:h.A.s.restaurant.menu[0].name,price:'10',qty:'1',dietary:'veg',category:h.A.s.restaurant.quickCategories[0].id,confirmed:'yes'}));
 assert.equal(h.calls.filter(c=>c.rpc==='bite_owner_menu_save_v1').length,0);
});
