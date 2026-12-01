'use strict';
// Pure registry/render verification. No browser, network, production data or mutations.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto').webcrypto;
const root=path.resolve(__dirname,'..'),fixture=JSON.parse(fs.readFileSync(path.join(root,'scripts/fixtures/owner_pro_operations_data.json'),'utf8'));
const E=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let opsModule,lastModal;const day=fixture.ledger[0]?.day||new Date().toISOString().slice(0,10);
const A={_module:'operations',routes:{},actions:{},forms:{},today:day,p:{},view:'daily-book',s:{mode:'hybrid',settings:{inventory:true},period:{from:day.slice(0,7)+'-01',to:day}},e:E,uid:()=>crypto.randomUUID(),moneyPaise:n=>n==null?'—':'₹'+n/100,date:x=>x||'—',icon:()=>'',field:(l,n,v='',o={})=>`<label>${E(l)}<input name="${E(n)}" value="${E(v)}"></label>`,btn:(l,a,d={},k)=>`<button data-act="${E(a)}">${E(l)}</button>`,nav:(l,a)=>`<a>${E(l)}</a>`,badge:E,metric:(l,v,n)=>`<div>${E(l)} ${E(v)} ${E(n)}</div>`,panel:(l,b,a='')=>`<section><h2>${E(l)}</h2>${a}${b}</section>`,empty:(l,b,a='')=>`<div>${E(l)}${E(b)}${a}</div>`,note:E,tabs:(xs)=>xs.map(x=>E(x.label)).join(' '),can:()=>true,route(id,meta,render){this.routes[id]={...meta,module:'operations',render};},on(id,fn){this.actions[id]=fn;},form(id,fn){this.forms[id]=fn;},modal:o=>{lastModal=o;return o;},close(){},refresh(){},unavailable:(t,b)=>{lastModal={title:t,body:b};return false;},scope:()=>({propertyId:'fixture',restaurantId:'fixture',userId:'fixture',key:'fixture'}),assertCurrent(){},rpc:async()=>fixture,ctx:{sb:{storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'https://example.invalid/private-receipt'}})})}}},dom:{querySelector:()=>null,getElementById:()=>null},csv:()=>'',download(){},toast(){},go(){},reload:async()=>{},mutate:async()=>{throw Error('Mutation is not part of this read-only UI check');}};
const context={window:{BiteOwnerProfessional:{register(name,factory){assert.equal(name,'operations');opsModule=factory(A);}}},crypto,Date,JSON,Number,Math,Set,Map,String,Object,Array,TextEncoder,sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}}};
A.recoverRequest=async()=>false;
A._modalSequence=0;A.current=()=>true;A.modal=o=>{A._modalSequence++;lastModal=o;return o;};
A.businessDay=new Date(new Date(day+'T12:00:00Z').getTime()-86400000).toISOString().slice(0,10);let lastLoad;A.rpc=async(name,args)=>{lastLoad=args;return fixture;};
vm.runInNewContext(fs.readFileSync(path.join(root,'assets/owner-pro-operations.js'),'utf8'),context,{filename:'owner-pro-operations.js'});
async function main(){
 await opsModule.load(A.scope());
 assert.equal(lastLoad.p_cash_day,A.businessDay,'cash defaults to 11AM business bucket');assert.equal(lastLoad.p_attendance_day,A.today,'attendance retains calendar date');
 const originalMin=fixture.stock[0].min;fixture.stock[0].min=fixture.stock[0].quantity+1;assert(opsModule.notices().some(x=>x.id==='ops-stock-low:'+fixture.stock[0].id&&x.route==='stock-ledger'));A.s.settings.inventory=false;assert.equal(opsModule.notices().length,0);A.s.settings.inventory=true;fixture.stock[0].min=originalMin;
 const expected=['daily-book','expenses','khata','customer-ledger','cashbook','settlements','suppliers','purchases','inventory','stock-ledger','recipes','wastage','staff','staff-profile','attendance','leave','payroll','reports','expense-entry'];
 assert.deepEqual(Object.keys(A.routes).sort(),expected.sort());assert.equal(Object.keys(A.forms).length,35);assert.equal(Object.keys(A.actions).length,67);
 for(const id of expected){A.view=id;A.p={};const html=A.routes[id].render();assert.equal(typeof html,'string');assert(html.length>20,id);assert(!/\bundefined\b|NaN/.test(html),id+' contains invalid value');}
 const cases=[['op-ledger-detail',{id:fixture.ledger[0].id}],['op-expense-detail',{id:fixture.expenses[0].id}],['op-expense-edit',{}],['op-customer-edit',{id:fixture.customers[0].id}],['op-customer-collect',{id:fixture.customers[0].id}],['op-customer-due',{id:fixture.customers[0].id}],['op-cash-count',{day}],['op-cash-view',{id:fixture.cashClosings[0].id}],['op-cash-reopen',{id:fixture.cashClosings[0].id}],['op-settlement-detail',{id:fixture.settlements[0].id}],['op-supplier-detail',{id:fixture.suppliers[0].id}],['op-supplier-edit',{id:fixture.suppliers[0].id}],['op-supplier-pay',{id:fixture.suppliers[0].id}],['op-purchase-detail',{id:fixture.purchases[0].id}],['op-purchase-edit',{}],['op-stock-edit',{id:fixture.stock[0].id}],['op-stock-count',{id:fixture.stock[0].id}],['op-recipe-detail',{id:fixture.recipes[0].id}],['op-recipe-edit',{id:fixture.recipes[0].id}],['op-recipe-use',{id:fixture.recipes[0].id}],['op-recipe-use-detail',{id:fixture.recipeUses[0].id}],['op-waste-add',{id:fixture.stock[0].id}],['op-waste-detail',{id:fixture.wastes[0].id}],['op-staff-edit',{id:fixture.staff[0].id}],['op-staff-status',{id:fixture.staff[0].id}],['op-advance',{id:fixture.staff[0].id}],['op-attendance',{id:fixture.staff[0].id,day}],['op-leave-add',{}],['op-leave-detail',{id:fixture.leaves[0].id}],['op-report-preset',{}]];
 for(const [action,args]of cases){lastModal=null;await A.actions[action](args);assert(lastModal,action+' missing dialog');assert(!/\bundefined\b|NaN/.test(lastModal.body||''),action+' invalid dialog value');}

 // The added report uses only the authenticated RPC, checks group identity/counts, and never invents a profit.
 A.view='reports';A.s.uiLanguage='en';
 assert.match(A.routes.reports.render(),/Open accounting review/);
 const priorPeriod={...A.s.period},review={version:1,basis:'source_classification_review_only',from:priorPeriod.from,to:priorPeriod.to,record_count:2,classified_count:2,manual_or_unclassified_count:1,ledger_posted:false,profit_verified:false,bank_reconciled:false,groups:[{classification:'opening_balance',count:1,amount_paise:'100000'},{classification:'manual_in_review',count:1,amount_paise:'5000'}]};

 const evidenceKeys=['hotel_billed','pos_billed','online_food_billed','expense_bills_incurred','selected_bills_paid_asof','selected_bills_due_asof','legacy_restaurant_expense','legacy_hotel_expense','manual_expense','manual_salary_accrued'];
 review.period_components={basis:'period_source_evidence_only',scope:'combined_property',full_payroll_months:false,invalid_expense_allocations:0,net_profit:null,profit_verified:false,rows:evidenceKeys.map(key=>({key,count:['expense_bills_incurred','selected_bills_paid_asof','selected_bills_due_asof'].includes(key)?1:0,amount_paise:({expense_bills_incurred:'20000',selected_bills_paid_asof:'5000',selected_bills_due_asof:'15000'})[key]||'0'}))};
 const supplementalKeys=['hotel_invoice_gst','standalone_pos_tax_missing','online_recorded_tax','online_recorded_commission','online_provider_fee','online_provider_refund','recipe_recorded_cost','waste_recorded_cost','other_stock_out_cost','settlement_recorded_commission','settlement_recorded_provider_fee','settlement_expected_net','settlement_owner_matched_receipt'];
 review.supplemental_evidence={basis:'recorded_source_evidence_only',external_ota_reconciled:false,inventory_valuation_verified:false,statutory_tax_verified:false,settlement_historical_asof_verified:false,profit_verified:false,rows:supplementalKeys.map(key=>({key,count:key==='online_provider_fee'?2:0,known_count:key==='online_provider_fee'?1:0,amount_paise:key==='online_provider_fee'?'1234':null}))};
 review.monthly_preparation={basis:'monthly_preparation_only',from:priorPeriod.from,to:priorPeriod.to,single_calendar_month:false,period_ended:false,days:(Date.parse(priorPeriod.to+'T00:00:00Z')-Date.parse(priorPeriod.from+'T00:00:00Z'))/86400000+1,cash_activity_days:1,locked_days:0,cash_days_without_current_close:1,changed_locked_days:0,variance_days:0,reopened_days:0,legacy_record_days:0,pending_receipts:1,history_room_bills:0,history_pos_bills:0,history_dated_receipts:0,history_undated_receipts:0,review_days:[{day:priorPeriod.from,missing_close:true,changed_source:false,variance:false,reopened:false,legacy_record:false,pending_receipts:1}],bank_reconciled:false,historical_postings_verified:false,profit_verified:false,month_locked:false,final_close_available:false};
 let reviewCalls=0;
 A.rpc=async(name,args)=>{reviewCalls++;assert.equal(name,'owner_accounting_review');assert.equal(args.p_property,'fixture');assert.equal(args.p_from,priorPeriod.from);assert.equal(args.p_to,priorPeriod.to);return review;};
 await A.actions['op-accounting-review']();
 assert.match(lastModal.body,/Monthly closing preparation/);assert.match(lastModal.body,/Cash closing missing/);assert.match(lastModal.body,/Final monthly closing is not available/);assert.match(lastModal.body,/Income and cost evidence/);assert.match(lastModal.body,/Tax, stock and settlement evidence/);assert.match(lastModal.body,/Known amount/);assert.match(lastModal.body,/Partial/);assert.match(lastModal.body,/Not available/);assert.match(lastModal.body,/Outstanding on these bills at period end/);assert.match(lastModal.body,/Profit and loss is not verified/);assert.match(lastModal.body,/Opening balance/);assert.match(lastModal.body,/1000/);assert.match(lastModal.body,/Manual inflows requiring review/);assert.match(lastModal.body,/not verified profit/);
 for(const invalid of [{...review,monthly_preparation:{...review.monthly_preparation,cash_days_without_current_close:0}},{...review,monthly_preparation:{...review.monthly_preparation,month_locked:true}},{...review,monthly_preparation:{...review.monthly_preparation,review_days:[]}},{...review,supplemental_evidence:{...review.supplemental_evidence,rows:review.supplemental_evidence.rows.slice(1)}},{...review,supplemental_evidence:{...review.supplemental_evidence,rows:review.supplemental_evidence.rows.map(x=>x.key==='standalone_pos_tax_missing'?{...x,amount_paise:'0'}:x)}},{...review,period_components:{...review.period_components,rows:review.period_components.rows.filter(x=>x.key!=='selected_bills_due_asof')}},{...review,period_components:{...review.period_components,rows:review.period_components.rows.map(x=>x.key==='selected_bills_due_asof'?{...x,amount_paise:'16000'}:x)}},{...review,classified_count:1},{...review,to:'2020-01-01'},{...review,groups:[review.groups[0],review.groups[0]]},{...review,groups:[{...review.groups[0],amount_paise:'9007199254740992'},review.groups[1]]}]){
  A.rpc=async()=>invalid;await A.actions['op-accounting-review']();assert.match(lastModal.body,/No estimated zero or profit/);assert.doesNotMatch(lastModal.body,/Opening balance/);
 }
 A.rpc=async()=>{throw Error('Not deployed');};await A.actions['op-accounting-review']();assert.match(lastModal.body,/No estimated zero or profit/);
 A.rpc=async()=>{A._modalSequence++;lastModal={title:'Other dialog'};return review;};await A.actions['op-accounting-review']();assert.equal(lastModal.title,'Other dialog');
 A.can=()=>false;A.rpc=async()=>{throw Error('Denied actions must not read');};await A.actions['op-accounting-review']();assert.equal(lastModal.title,'इस काम की अनुमति चाहिए');
 A.can=()=>true;A.s.uiLanguage='hi';A.rpc=async()=>fixture;
 const base=new Date(A.businessDay+'T12:00:00Z'),expectedEnd=new Date(base);expectedEnd.setUTCDate(0);base.setUTCDate(1);base.setUTCMonth(base.getUTCMonth()-1);
 await A.actions['op-quick-period']({value:'last-month'});assert.equal(A.s.period.from,base.toISOString().slice(0,10));assert.equal(A.s.period.to,expectedEnd.toISOString().slice(0,10));
 A.s.period=priorPeriod;
 // Inventory staff need no reporting permission to use their permitted filters.
 A.can=permission=>permission==='cap:inventory';A.view='inventory';
 for(const [action,args]of [['op-filter-inventory',{value:'low'}],['op-export',{kind:'stock'}],['op-quick-period',{value:'today'}]]){lastModal=null;await A.actions[action](args);assert.equal(lastModal,null,action+' incorrectly requires finance');}
 assert.equal(A.s.period.to,A.businessDay,'financial quick-period uses business date');
 lastModal=null;await A.actions['op-search']({key:'inventory'},{value:'Synthetic',selectionStart:9});assert.equal(lastModal,null);
 await A.actions['op-period']({});assert.equal(lastModal.title,'रिपोर्ट की तारीख');
 lastModal=null;await A.forms['op-period-save']({from:day,to:day});assert.equal(lastModal,null);
 await A.actions['op-ledger-detail']({id:fixture.ledger[0].id});assert.equal(lastModal.title,'इस काम की अनुमति चाहिए');A.can=()=>true;
 const legacyDay=A.businessDay,legacyFixture={...fixture,legacyCashLocks:[{id:'legacy-a',day:legacyDay,source:'Restaurant cashbook',countedPaise:10000,expectedPaise:10000},{id:'legacy-b',day:legacyDay,source:'Property shift',countedPaise:10000,expectedPaise:10000}],legacyCashReview:{day:legacyDay,sourceHash:'verified-source-hash',canReopen:true},legacyCashReopens:[]};
 A.rpc=async()=>legacyFixture;await opsModule.load(A.scope());A.view='cashbook';assert.match(A.routes.cashbook.render(),/दिन दोबारा खोलें/);await A.actions['op-cash-reopen']({legacyDay});assert.match(lastModal.body,/legacy-a/);assert.match(lastModal.body,/legacy-b/);assert.match(lastModal.body,/reviewed/);
 let mutation,idempotency;A.mutate=async(key,fn)=>fn();A.idempotent=async(key,payload,fn)=>{idempotency={key,payload};return fn('synthetic-request-uuid');};A.rpc=async(name,args)=>{mutation={name,args};return {id:'saved-legacy-reopen'};};
 await A.forms['op-cash-reopen-save']({legacy:'true',day:legacyDay,legacySourceHash:'verified-source-hash',reason:'Checked missed receipt',reviewed:'on',token:'discarded'});
 assert.equal(idempotency.key,'operations:legacy_cash_reopen');assert.equal(mutation.name,'owner_operations_command');assert.equal(mutation.args.p_request,'synthetic-request-uuid');assert.equal(mutation.args.p_action,'legacy_cash_reopen');assert.deepEqual(JSON.parse(JSON.stringify(mutation.args.p_payload)),{day:legacyDay,legacySourceHash:'verified-source-hash',reason:'Checked missed receipt',reviewed:'on'});
 legacyFixture.legacyCashLocks=[];legacyFixture.cashSnapshots={...legacyFixture.cashSnapshots,[legacyDay]:{sourceHash:'reviewed-close-hash',legacyReopenId:'saved-legacy-reopen',closingVersion:3}};A.rpc=async()=>legacyFixture;await opsModule.load(A.scope());A.rpc=async(name,args)=>{mutation={name,args};return {id:'new-close'};};
 await A.forms['op-cash-save']({day:legacyDay,counted:'100',opening:'100',reviewed:'on'});assert.equal(mutation.args.p_action,'cash_close');assert.equal(mutation.args.p_payload.sourceHash,'reviewed-close-hash');assert.equal(mutation.args.p_payload.legacyReopenId,'saved-legacy-reopen');assert.equal(mutation.args.p_payload.expectedClosingVersion,3,'reclose carries the reviewed version, not only unchanged source totals');
 A.rpc=async()=>fixture;await opsModule.load(A.scope());
 opsModule.clear();assert.equal(opsModule.notices().length,0);for(const id of expected){A.view=id;assert(A.routes[id].render().length>0);}
 A.rpc=async()=>({version:1,rights:{finance:true,inventory:true,staff:true,payroll:true,customers:true,settlements:true}});await opsModule.load(A.scope());for(const id of expected){A.view=id;assert(A.routes[id].render().length>0,id+' empty state');}
 // Independent reference calculations for the indexed read-only Accounts snapshot.
 const sum=(rows,fn)=>rows.reduce((n,x)=>n+fn(x),0);
 const due=x=>Math.max(0,x.amountPaise-sum(x.payments,p=>p.amountPaise));
 const purchaseDue=x=>x.status==='cancelled'?0:Math.max(0,(x.totalPaise??Math.round(sum(x.lines,l=>l.quantity*l.ratePaise)))-sum(x.payments,p=>p.amountPaise));
 const supplierDue=(db,id)=>Math.max(0,(db.suppliers.find(x=>x.id===id)?.openingPaise||0)-sum(db.supplierPayments.filter(x=>x.supplierId===id&&x.billId==='opening'),x=>x.amountPaise))+sum(db.purchases.filter(x=>x.supplierId===id&&x.status!=='cancelled'),purchaseDue)+sum(db.expenses.filter(x=>x.supplierId===id),due);
 const direction=x=>x.depositApplied?0:['collection','deposit-in'].includes(x.kind)?1:['expense','refund','deposit-out'].includes(x.kind)?-1:x.kind==='transfer'?(x.direction==='in'?1:-1):0;
 const db=JSON.parse(JSON.stringify(fixture)),supplier=db.suppliers[0],customer=db.customers[0];
 const otherSupplier={...supplier,id:'synthetic-second-supplier',openingPaise:25000},otherCustomer={...customer,id:'synthetic-second-customer',balancePaise:32000};
 db.suppliers.push(otherSupplier);db.customers.push(otherCustomer);
 db.purchases.push({...db.purchases[0],id:'cancelled-test',supplierId:supplier.id,status:'cancelled'});
 db.expenses.push({...db.expenses[0],id:'other-expense',supplierId:otherSupplier.id,amountPaise:50000,payments:[]});
 db.supplierPayments.push({id:'other-opening',supplierId:otherSupplier.id,billId:'opening',amountPaise:10000});
 db.customerLedger.push({id:'second-receipt',customerId:otherCustomer.id,day,debit:0,credit:2500});
 db.ledger.push({id:'indexed-cash',day,kind:'collection',method:'cash',amountPaise:4500},{id:'not-cash',day,kind:'collection',method:'upi',amountPaise:9000},{id:'deposit-not-new-cash',day,kind:'collection',method:'cash',amountPaise:6000,depositApplied:true});
 A.rpc=async()=>db;await opsModule.load(A.scope());
 for(const c of db.customers){
  assert.equal(A.ops.customerBalance(c.id),c.balancePaise);
  assert.deepEqual(JSON.parse(JSON.stringify(A.ops.customerEntries(c.id))),db.customerLedger.filter(x=>x.customerId===c.id).sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id)));
 }
 for(const s of db.suppliers)assert.equal(A.ops.supplierDue(s.id),supplierDue(db,s.id));
 for(const d of new Set(db.ledger.map(x=>x.day)))assert.equal(A.ops.cashExpected(d),Number(db.cashSnapshots?.[d]?.openingPaise||0)+sum(db.ledger.filter(x=>x.day===d&&x.method==='cash'),x=>x.amountPaise*direction(x)));
 // Reload replaces all buckets and clear removes every reference to a previous workspace.
 A.rpc=async()=>fixture;await opsModule.load(A.scope());
 assert.equal(A.ops.customerBalance(otherCustomer.id),0);assert.equal(A.ops.customerEntries(otherCustomer.id).length,0);assert.equal(A.ops.supplierDue(otherSupplier.id),0);
 opsModule.clear();assert.equal(A.ops.customerBalance(customer.id),0);assert.equal(A.ops.customerEntries(customer.id).length,0);assert.equal(A.ops.supplierDue(supplier.id),0);assert.equal(A.ops.cashExpected(day),0);
 console.log('PASS indexed accounts: customer statements, supplier dues, cash methods, deposit exclusion and scope reset.');
 console.log('PASS operations: 19 routes, 67 actions, 35 forms, 30 detail/editor dialogs, accounting review, empty/loading states.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
