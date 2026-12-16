'use strict';
// Run the script resolved from the Pages ZIP. The fixture uses no auth or network.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const day = '2026-12-01';
const scope = {propertyId:'fixture', restaurantId:'fixture'};
let ops, modal, csv, finance=true, current=true, staged=false;
const A = {
  dom:{}, ctx:{getAccess:()=>({stagingVerifiedOwner:staged})}, today:day,
  s:{settings:{inventory:true},mode:'hybrid',uiLanguage:'en',period:{from:day,to:day}},
  view:'reports', actions:{}, forms:{}, routes:{}, _modalSequence:0,
  route(id,meta,render){this.routes[id]={...meta,module:'operations',render}}, form(id,fn){this.forms[id]=fn}, on(id,fn){this.actions[id]=fn},
  localize:v=>require('../assets/owner-pro-i18n.js').translate(v,'en'), e:String, field:String, btn:(_,id)=>id, nav:String, note:String,
  panel:(name,body)=>name+body, moneyPaise:v=>'INR'+v, icon:()=>'', badge:String,
  can:key=>key==='finance' && finance, current:()=>current,
  scope:()=>scope, assertCurrent:s=>assert.equal(s,scope), recoverRequest:async()=>false,
  modal(v){modal=v;this._modalSequence++}, csv:rows=>rows, download:(_,rows)=>{csv=rows},
  async rpc(name){
    assert.equal(name,'owner_operations_workspace');
    return {version:1,accountingReviewVersion:1,rights:{finance:true}};
  }
};
const register=(name,factory)=>{assert.equal(name,'operations');ops=factory(A)};
vm.runInNewContext(fs.readFileSync(0,'utf8'),{window:{BiteOwnerProfessional:{register}}},{timeout:3000});

const production = fs.readFileSync('supabase/owner_accounting_review_candidate.sql','utf8')
  .match(/select unnest\(array\[('hotel_invoice_gst'[^\]]+)\]\) key/)[1].replaceAll("'","").split(',');
assert.equal(production.length,13);
const missing='standalone_pos_tax_missing', recorded='standalone_pos_tax_recorded';
const rows=production.map(key=>({key,count:key===missing?1:0,known_count:0,amount_paise:null}));
const tax={key:recorded,count:2,known_count:1,amount_paise:'375'};
const components=['hotel_billed','pos_billed','online_food_billed','expense_bills_incurred',
 'selected_bills_paid_asof','selected_bills_due_asof','legacy_restaurant_expense',
 'legacy_hotel_expense','manual_expense','manual_salary_accrued'];
const report={
  version:1,basis:'source_classification_review_only',from:day,to:day,
  record_count:0,classified_count:0,manual_or_unclassified_count:0,groups:[],
  ledger_posted:false,profit_verified:false,bank_reconciled:false,
  period_components:{basis:'period_source_evidence_only',scope:'combined_property',full_payroll_months:false,
    invalid_expense_allocations:0,net_profit:null,profit_verified:false,
    rows:components.map(key=>({key,count:0,amount_paise:'0'}))},
  monthly_preparation:{basis:'monthly_preparation_only',from:day,to:day,single_calendar_month:true,
    period_ended:true,days:1,cash_activity_days:0,locked_days:0,cash_days_without_current_close:0,
    changed_locked_days:0,variance_days:0,reopened_days:0,legacy_record_days:0,pending_receipts:0,
    history_room_bills:0,history_pos_bills:0,history_dated_receipts:0,history_undated_receipts:0,
    history_room_billed_paise:'0',history_pos_billed_paise:'0',history_dated_received_paise:'0',
    history_undated_received_paise:'0',review_days:[],bank_reconciled:false,historical_postings_verified:false,
    profit_verified:false,month_locked:false,final_close_available:false}
};
const exportId='op-accounting-review-export';
async function review(values){
  modal=null;csv=null;
  A.rpc=async(name,args)=>{
    assert.equal(name,'owner_accounting_review');
    assert.equal(args.p_property,scope.propertyId);
    return {...report,supplemental_evidence:{basis:'recorded_source_evidence_only',external_ota_reconciled:false,
      inventory_valuation_verified:false,statutory_tax_verified:false,settlement_historical_asof_verified:false,
      profit_verified:false,rows:values}};
  };
  await A.actions['op-accounting-review']({});
  return modal.body.includes(exportId);
}
async function test(){
  await ops.load(scope);
  assert.ok(await review(rows),'13-row production contract unavailable');
  A.actions[exportId]({});
  assert.equal(csv.find(r=>r[1]===missing)[4],'');
  assert.ok(!csv.some(r=>r[1]===recorded));
  assert.ok(await review([tax,...rows]),'14-row taxable contract unavailable');
  assert.match(modal.body,/GST recorded on original POS bill/);
  A.actions[exportId]({});
  assert.deepEqual(Array.from(csv.find(r=>r[1]===recorded).slice(2)),[2,1,'375','Partial']);
  staged=true;
  for(const bad of [rows,[...rows,rows[0]],[{...tax,amount_paise:'9007199254740992'},...rows],
    [tax,...rows.map(r=>r.key===missing?{...r,known_count:1,amount_paise:'0'}:r)]]){
    assert.equal(await review(bad),false);
    assert.throws(()=>A.actions[exportId]({}),/Open the current accounting review again/);
    assert.equal(csv,null);
  }
  assert.ok(await review([...rows,{...tax,known_count:2,amount_paise:'0'}]));
  A.actions[exportId]({});
  assert.equal(csv.find(r=>r[1]===recorded)[4],'0');
  assert.ok(await review([...rows,tax]));
  finance=false;A.actions[exportId]({});assert.equal(csv,null);
  finance=true;
  assert.ok(await review([...rows,tax]));
  current=false;
  assert.throws(()=>A.actions[exportId]({}),/Open the current accounting review again/);
  assert.equal(csv,null);
  console.log(process.argv[2], 'PASS production 13, taxable 14, unknown/zero/partial, invalid data, permission and scope');
}
test().catch(error=>{console.error(error);process.exitCode=1});
