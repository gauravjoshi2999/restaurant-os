/* Synthetic read-only browser harness. This directory is excluded by build_static_site.py. */
(async()=>{
'use strict';
const fail=error=>{const box=document.getElementById('qa-error');box.hidden=false;box.textContent+=String(error?.stack||error)+'\n';};
window.addEventListener('error',e=>fail(e.error||e.message));window.addEventListener('unhandledrejection',e=>fail(e.reason));
try{
 if(!new URLSearchParams(location.search).has('embedded')){
  const host=document.getElementById('qa-host'),frame=document.createElement('iframe');
  frame.id='qa-frame';frame.title='Owner workspace responsive test';frame.src='?embedded=1';frame.style.cssText='display:block;margin:0 auto;border:0;width:1280px;height:980px;max-width:none;background:white';host.replaceChildren(frame);
  document.getElementById('qa-width').value='1280';
  const current=()=>{if(!frame.contentWindow.qaOwner?.app)throw Error('Wait for the Owner fixture to load');return frame.contentWindow.qaOwner;};
  const evidence=results=>{let box=document.getElementById('qa-evidence');if(!box){box=document.createElement('pre');box.id='qa-evidence';document.body.append(box);}box.textContent=JSON.stringify(results,null,2);};
  document.getElementById('qa-size').onclick=()=>{const width=Number(document.getElementById('qa-width').value);if(width>=320&&width<=1600)frame.style.width=width+'px';};
  document.getElementById('qa-route-audit').onclick=async()=>{try{const results=await current().audit();evidence(results);document.getElementById('qa-result').textContent=results.length+' routes · '+results.filter(x=>x.issue.length||x.error||x.id!==x.actualRoute||x.missingActions?.length||x.missingForms?.length).length+' errors · '+results.filter(x=>x.overflow).length+' overflows';}catch(error){fail(error);}};
  document.getElementById('qa-responsive').onclick=async()=>{try{const all=[];for(const width of [320,360,390,430,768,820,1024,1280,1440,1600]){frame.style.width=width+'px';document.getElementById('qa-width').value=width;const rows=await current().audit();all.push({width,errors:rows.filter(x=>x.issue.length||x.error||x.id!==x.actualRoute||x.missingActions?.length||x.missingForms?.length),overflows:rows.filter(x=>x.overflow),routeCount:rows.length});document.getElementById('qa-result').textContent='Audited '+width+' px';await new Promise(resolve=>setTimeout(resolve,0));}evidence(all);document.getElementById('qa-result').textContent='10 widths · '+all.reduce((n,x)=>n+x.routeCount,0)+' route renders · '+all.reduce((n,x)=>n+x.errors.length,0)+' errors · '+all.reduce((n,x)=>n+x.overflows.length,0)+' overflows';frame.style.width='1280px';document.getElementById('qa-width').value='1280';}catch(error){fail(error);}};
  return;
 }
 document.querySelector('.qa-label').hidden=true;document.getElementById('qa-controls').hidden=true;
 const [hotel,restaurant,operations]=await Promise.all(['hotel','restaurant','operations'].map(async name=>{const r=await fetch('fixtures/owner_pro_'+name+'_data.json');if(!r.ok)throw Error('QA fixture missing '+name);return r.json();}));
 const scope=restaurant._meta.scope,property={...hotel._qa_property,name:'BITE · Synthetic QA Property',can_configure:true,configured_capabilities:[...hotel._qa_property.capabilities]};
 const user={id:scope.userId,email:'owner@example.invalid',user_metadata:{full_name:'QA Owner'},app_metadata:{}};
 const access={role:'owner',isPlatformAdmin:false,restaurantId:scope.restaurantId,property,properties:[property],memberships:[{restaurant_id:scope.restaurantId,role:'owner'}]};
 const day='2026-11-30',timestamp=day+'T12:00:00+05:30';
 // Link existing synthetic in-house stays into a QA-only group. This changes
 // no financial rows and does not alter the canonical PostgreSQL fixture file.
 const activeStays=hotel.stays.filter(stay=>stay.status==='in_house');
 const issuedFolio=hotel.folios.find(folio=>folio.invoice_snapshot?.number&&hotel.stays.some(stay=>stay.id===folio.stay_id&&stay.status==='checked_out'));
 if(activeStays.length<2||!issuedFolio||!hotel.guests[0])throw Error('QA requires two active stays, an issued checkout invoice and a guest.');
 const group={id:'63000000-0000-4000-8000-000000000001',property_id:property.id,name:'Synthetic QA family',payer_guest_id:activeStays[0].guest_id,created_at:timestamp};
 hotel.groups=[...(hotel.groups||[]),group];
 for(const stay of activeStays)stay.group_id=group.id;
 const pref={version:1,revision:0,housekeeping:true,preferences:{invoiceSize:'80mm',receiptFooter:'Thank you for visiting',language:'hi',notifications:true,sound:true,orderAlerts:true,guestAlerts:true,paymentAlerts:true,lowStock:true,pureVeg:true}};
 const offers=[['starter_year',299900,12,10,10000],['plus_month',99900,1,25,null],['plus_year',999900,12,25,null],['pro_month',199900,1,100,null],['pro_year',1999900,12,100,null]].map(([offer_code,amount_paise,billing_months,room_limit,pos_bill_limit])=>({offer_code,amount_paise,billing_months,room_limit,pos_bill_limit,currency:'INR',hotel_checkout_unlimited:true}));
 offers.push({offer_code:'pos_recharge_500',amount_paise:19900,currency:'INR',extra_pos_bills:500});
 const trial={status:'trial',starts_at:'2026-11-01T00:00:00Z',ends_at:'2026-12-01T00:00:00Z',pos_bills_used:136,pos_bill_limit:300,pos_bills_remaining:164,active_rooms:7,room_limit:10};
 const tables={...restaurant.tables,bite_property_ui_preferences:[{property_id:property.id,owner_workspace:'professional',show_housekeeping:true}],restaurants:[{id:scope.restaurantId,name:property.name,address:'Synthetic test address',city:'Synthetic city',phone:'',email:'owner@example.invalid',contact_person:'QA Owner',opening_time:'09:00:00',closing_time:'22:00:00',delivery_paused:false,is_temporarily_closed:false,accepts_delivery:true,accepts_pickup:true,default_delivery_fee:30,minimum_order_amount:100,estimated_prep_minutes:30,accepts_scheduled_delivery:true,scheduled_lead_minutes:90,scheduled_horizon_days:3,owner_open_weekdays:[1,2,3,4,5,6,7],updated_at:timestamp}],restaurant_delivery_zones:[{id:'61000000-0000-4000-8000-000000000001',restaurant_id:scope.restaurantId,name:'Synthetic central area',delivery_fee:30,minimum_order_amount:100,is_active:true,updated_at:timestamp}],restaurant_delivery_zone_pincodes:[{zone_id:'61000000-0000-4000-8000-000000000001',restaurant_id:scope.restaurantId,postal_code:'313001'}],bite_owner_delivery_zone_requests:[],bite_property_audit:hotel.audit||[],bite_owner_preference_events:[],restaurant_change_requests:[],owner_support_tickets:[{id:'62000000-0000-4000-8000-000000000001',restaurant_id:scope.restaurantId,owner_id:user.id,category:'Technical',subject:'Synthetic printer question',message:'This is a QA support ticket only.',status:'Open',admin_response:null,created_at:timestamp,updated_at:timestamp}],owner_support_ticket_events:[],owner_support_messages:[],owner_support_attachments:[]};
 class ReadQuery {
  constructor(table){this.table=table;this.filters=[];this.maximum=Infinity;this.one=false;}
  select(){return this;} eq(k,v){this.filters.push(row=>row[k]===v);return this;} neq(k,v){this.filters.push(row=>row[k]!==v);return this;} in(k,v){this.filters.push(row=>v.includes(row[k]));return this;} is(k,v){return this.eq(k,v);} gte(k,v){this.filters.push(row=>row[k]>=v);return this;} lte(k,v){this.filters.push(row=>row[k]<=v);return this;} lt(k,v){this.filters.push(row=>row[k]<v);return this;} gt(k,v){this.filters.push(row=>row[k]>v);return this;} order(){return this;} limit(n){this.maximum=n;return this;} range(from,to){this.offset=from;this.maximum=to-from+1;return this;} not(){return this;} or(){return this;} single(){this.one=true;return this;} maybeSingle(){this.one=true;return this;}
  insert(){throw Error('QA: mutations blocked; real transactions are tested in disposable PostgreSQL.');} update(){return this.insert();} upsert(){return this.insert();} delete(){return this.insert();}
  then(resolve,reject){return Promise.resolve().then(()=>{if(!Object.hasOwn(tables,this.table))throw Error('QA table fixture missing: '+this.table);let rows=structuredClone(tables[this.table]).filter(row=>this.filters.every(filter=>filter(row))).slice(this.offset||0,(this.offset||0)+this.maximum);return {data:this.one?(rows[0]||null):rows,error:null};}).then(resolve,reject);}
 }
 const rpcFixtures={...restaurant.rpcs,bite_owner_pro_hotel_workspace:hotel,bite_hotel_workspace:hotel,bite_guest_document_list:[],owner_operations_workspace:operations,bite_owner_professional_preferences:pref,bite_owner_context:[property],bite_owner_subscription_catalog:{version:1,offers},bite_property_trial_usage:trial,bite_owner_subscription_history:{version:1,receipts:[],usage:[],receipt_count:0,usage_count:0}};
 const calls=[];
 const sb={from:name=>new ReadQuery(name),rpc:async(name,args)=>{calls.push({name,args});if(!Object.hasOwn(rpcFixtures,name))throw Error('QA RPC fixture missing: '+name);return {data:structuredClone(rpcFixtures[name]),error:null};},functions:{invoke:async(name,{body})=>{if(name==='bite-paid-subscription-verify'&&body.action==='status')return {data:{environment:'production',sales_available:false,subscription:{status:'not_enrolled'}},error:null};throw Error('QA: external functions and payments blocked.');}},storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}}),createSignedUrl:async()=>({error:{message:'QA has no private files.'}}),upload:async()=>({error:{message:'QA upload blocked.'}})})}};
 window.BiteOwner={day:()=>day,businessDay:()=>day};window.BiteHospitality={prop:()=>property,getWorkspace:()=>hotel,command:async()=>{throw Error('QA: real writes are blocked.');}};
 for(const [name,methods]of Object.entries({BiteGuestDocuments:['init','prepare','readCopy','validate'],BiteHotelAccounts:['invoicePDF','printStatement','combinedBillHTML'],BiteHotelBilling:['shareNumber']}))for(const method of methods)if(typeof window[name]?.[method]!=='function')throw Error('QA required production helper missing: '+name+'.'+method);
 window.BiteGuestDocuments.init({sb,getUser:()=>user});
 window.qaOwner={hotel,restaurant,operations,calls,access,user,scope,tables,rpcFixtures};
 window.BiteOwnerProfessional.init({sb,getAccess:()=>access,getUser:()=>user,getState:()=>({}),switchProperty:async()=>{},logout:async()=>{window.BiteOwnerProfessional.clear();}});
 await window.BiteOwnerProfessional.sync();
 const app=window.BiteOwnerProfessional.getApp();if(!app)throw Error('QA Owner workspace failed to mount');
 window.qaOwner.app=app;
 const routeParams={...Object.fromEntries(Object.entries(restaurant._meta.routeIds).map(([key,id])=>[key,{id}])),'room-detail':{id:hotel.rooms[0]?.id},'hotel-stay':{id:activeStays[0].id},'hotel-folio':{id:activeStays[0].id},'hotel-invoice':{ids:[issuedFolio.stay_id]},'hotel-group':{id:group.id},'reservation-detail':{id:hotel.stays.find(stay=>stay.status==='reserved')?.id},'guest-profile':{id:hotel.guests[0].id},'guest-id':{id:hotel.guests[0].id},'customer-ledger':{id:operations.customers[0]?.id},'stock-ledger':{id:operations.stock[0]?.id},'staff-profile':{id:operations.staff[0]?.id}};
 window.qaOwner.routeParams=routeParams;
 window.qaOwner.requiredMarkup={'hotel-stay':['.h-stay-banner'],'hotel-folio':['.h-stay-banner','.h-ledger'],'hotel-invoice':['article.h-invoice','[data-act="h-invoice-print"]'],'hotel-group':['.h-stay-banner','.h-record-table .h-record:nth-child(2)'],'guest-id':['.h-stay-banner','[data-act="h-guest-documents"]']};
 window.qaOwner.requiredText={'hotel-invoice':issuedFolio.invoice_snapshot.number};
 window.qaOwner.audit=async()=>{
  const results=[];
  for(const id of Object.keys(app.routes)){await app.go(id,routeParams[id]||{});await Promise.resolve();const shadow=document.getElementById('biteOwnerProfessional').shadowRoot;const main=shadow.getElementById('main');results.push({id,actualRoute:app.view,issue:app.issues.filter(x=>x.startsWith(id+':')),error:app._errors[app.routes[id].module]||null,controls:main.querySelectorAll('button,input,select,textarea').length,overflow:main.scrollWidth>main.clientWidth+1||document.documentElement.scrollWidth>innerWidth+1,missingActions:[...shadow.querySelectorAll('[data-act]')].map(n=>n.dataset.act).filter(id=>!app.actions[id]),missingForms:[...shadow.querySelectorAll('form[data-form]')].map(n=>n.dataset.form).filter(id=>!app.forms[id])});}
  window.qaOwner.auditResults=results;let evidence=document.getElementById('qa-evidence');if(!evidence){evidence=document.createElement('pre');evidence.id='qa-evidence';document.body.append(evidence);}evidence.textContent=JSON.stringify(results,null,2);document.getElementById('qa-result').textContent=`${results.length} routes · ${results.filter(x=>x.issue.length||x.error||x.id!==x.actualRoute||x.missingActions?.length||x.missingForms?.length).length} errors · ${results.filter(x=>x.overflow).length} overflows`;await app.go('home');return results;
 };
 document.getElementById('qa-route-audit').onclick=()=>window.qaOwner.audit().catch(fail);
 document.getElementById('qa-size').onclick=()=>{const width=Number(document.getElementById('qa-width').value);if(width>=320&&width<=1600){document.getElementById('qa-host').style.width=width+'px';document.getElementById('qa-host').style.maxWidth='none';}};
}catch(error){fail(error);}
})();
