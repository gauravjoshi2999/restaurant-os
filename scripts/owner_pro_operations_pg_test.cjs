'use strict';
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');
const {Client}=require(process.env.BITE_QA_PG_MODULE||'pg');
const root=path.resolve(__dirname,'..');
if(!process.env.BITE_QA_PG_MODULE&&process.env.BITE_ALLOW_DISPOSABLE_PG!=='1')throw Error('Explicit disposable PostgreSQL opt-in required.');
const database=process.env.BITE_QA_DATABASE||'bite_pro_operations';
if(!/^bite_pro_[a-z0-9_]+$/.test(database))throw Error('Only a bite_pro_ disposable database name is allowed.');
const quotedDatabase='"'+database.replace(/"/g,'""')+'"';
async function connect(name=database){const c=new Client({database:name});await c.connect();return c;}
async function main(){
 const admin=await connect('postgres');await admin.query(`DROP DATABASE IF EXISTS ${quotedDatabase} WITH (FORCE)`);await admin.query(`CREATE DATABASE ${quotedDatabase}`);await admin.end();
 const c=await connect();
 try{
  await c.query(fs.readFileSync(path.join(root,'scripts/owner_pro_operations_pg_fixture.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/migrations/20261130022055_owner_professional_operations.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/migrations/20261118130000_owner_historical_date_entries.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/hotel_historical_receipt_dates.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_accounting_review_candidate.sql'),'utf8'));
  console.log('PASS schema + additive migration and read-only accounting projection compiled');
  const ids={owner:randomUUID(),manager:randomUUID(),cashier:randomUUID(),other:randomUUID(),p:randomUUID(),p2:randomUUID(),r:randomUUID(),r2:randomUUID()};
  const dates=(await c.query("select (now()at time zone 'Asia/Kolkata')::date::text as day, ((now()at time zone 'Asia/Kolkata')::date-1)::text yesterday, (date_trunc('month',now()at time zone 'Asia/Kolkata')-interval '1 month')::date::text as month")).rows[0];
  await c.query('insert into auth.users(id)select unnest($1::uuid[])',[[ids.owner,ids.manager,ids.cashier,ids.other]]);
  await c.query("insert into restaurants(id,name,created_by)values($1,'Synthetic outlet A',$3),($2,'Synthetic outlet B',$4)",[ids.r,ids.r2,ids.owner,ids.other]);
  const caps=['reporting','inventory','staff_management','expenses','restaurant_pos','restaurant_menu'];
  await c.query("insert into bite_properties(id,business_id,name,business_type,capabilities)values($1,$1,'Synthetic property A','hybrid',$3),($2,$2,'Synthetic property B','hybrid',$3)",[ids.p,ids.p2,caps]);
  await c.query('insert into bite_property_outlets values($1,$2),($3,$4)',[ids.p,ids.r,ids.p2,ids.r2]);
  await c.query("insert into bite_property_members(property_id,user_id,role)values($1,$2,'owner'),($1,$3,'manager'),($1,$4,'cashier'),($5,$6,'owner')",[ids.p,ids.owner,ids.manager,ids.cashier,ids.p2,ids.other]);
  await c.query("insert into restaurant_members(restaurant_id,user_id,role)values($1,$2,'owner'),($1,$3,'manager'),($1,$4,'staff'),($5,$6,'owner')",[ids.r,ids.owner,ids.manager,ids.cashier,ids.r2,ids.other]);
  await c.query("insert into bite_property_staff_permissions(property_id,user_id,permissions,updated_by)values($1,$2,$3,$4),($1,$5,$6,$4)",[ids.p,ids.manager,['inventory','stock_entry','staff_management','staff_entry'],ids.owner,ids.cashier,['pos_entry','payment_entry','expense_entry']]);
  const sign=async(client,user=ids.owner)=>{await client.query('reset role');await client.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);await client.query('set role authenticated');};
  await sign(c);
  const call=async(action,payload,request=randomUUID(),client=c,prop=ids.p,rest=ids.r)=>(await client.query('select public.owner_operations_command($1,$2,$3,$4::jsonb,$5) result',[prop,rest,action,JSON.stringify(payload),request])).rows[0].result;
  const ws=async(client=c,user=ids.owner)=>{await sign(client,user);return(await client.query('select public.owner_operations_workspace($1,$2,$3::date,$4::date,$4::date,$4::date,$5::date) result',[ids.p,ids.r,dates.month,dates.day,dates.month])).rows[0].result;};
  const reject=async(fn,pattern)=>{await assert.rejects(fn,pattern);};
  let workspace=await ws();assert.equal(workspace.version,1);assert.deepEqual(workspace.stock,[]);assert(workspace.rights.payroll);
  // Isolated regression: report classification must not mutate original cash-closing hash/ledger.
  const accountingReview=async(prop=ids.p,rest=ids.r,from=dates.day,to=dates.day)=> (await c.query(
   'select public.owner_accounting_review($1,$2,$3::date,$4::date) result',[prop,rest,from,to])).rows[0].result;
  const components=review=>Object.fromEntries(review.period_components.rows.map(x=>[x.key,x.amount_paise]));
  const extra=review=>Object.fromEntries(review.supplemental_evidence.rows.map(x=>[x.key,x]));
  await c.query('begin');
  try {
   await c.query('reset role');
   for(const [kind,amount,method] of [['opening',1000,'Cash'],['income',200,'UPI'],['transfer_in',300,'Cash'],['transfer_out',300,'UPI'],['salary_expense',800,'Non-cash'],['salary_payment',600,'Cash'],['staff_advance',100,'Cash']]){
    await c.query('insert into public.bite_daily_book_entries(property_id,entry_date,kind,category,description,amount,method,created_by) values($1,$2::date,$3,$3,$3,$4,$5,$6)',[ids.p,dates.day,kind,amount,method,ids.owner]);
   }
   await c.query("insert into public.restaurant_cashbook_manual_entries(restaurant_id,entry_date,direction,category,description,amount,payment_method,created_by) values($1,$2::date,'in','Ambiguous original source','Synthetic opening-like manual entry',400,'Cash',$3),($1,$2::date,'out','Unmapped transfer','Synthetic manual payout',50,'UPI',$3)",[ids.r,dates.day,ids.owner]);
   await sign(c);
   const before=await ws(),review=await accountingReview(),after=await ws();
   const groups=Object.fromEntries(review.groups.map(x=>[x.classification,x.amount_paise]));
   assert.equal(review.record_count,9);
   assert.equal(review.classified_count,9);
   assert.equal(review.manual_or_unclassified_count,2);
   assert.equal(groups.opening_balance,'100000');
   assert.equal(groups.other_recorded_income,'20000');
   assert.equal(groups.transfer_in,'30000');
   assert.equal(groups.transfer_out,'30000');
   assert.equal(groups.salary_accrued,'80000');
   assert.equal(groups.salary_paid,'60000');
   assert.equal(groups.staff_advance_paid,'10000');
   assert.equal(groups.manual_in_review,'40000');
   assert.equal(groups.manual_out_review,'5000');
   assert.equal(groups.customer_receipt,undefined);
   assert.equal(review.profit_verified,false);
   assert.equal(review.ledger_posted,false);
   assert.equal(review.period_components.net_profit,null);
   assert.equal(components(review).manual_salary_accrued,'80000');
   assert.deepEqual(before.ledger,after.ledger);
   assert.equal(before.cashSnapshots[dates.day].sourceHash,after.cashSnapshots[dates.day].sourceHash);
  } finally {await c.query('rollback');await sign(c);}
  await reject(()=>accountingReview(ids.p2,ids.r2),/membership|required|permission/i);
  await sign(c,ids.cashier);
  await reject(()=>accountingReview(),/Reporting permission required/i);
  await sign(c);
  assert.equal((await accountingReview()).record_count,0);
  console.log('PASS accounting source review: opening/transfers/manual movements, payroll cost/payment, tenant and finance permission, no mutation or closing hash change');

  const stock=(await call('stock_save',{name:'Synthetic Rice',category:'Pantry',unit:'kg',min:'5',rate:'100',opening:'10',day:dates.day})).id;
  const supplier=(await call('supplier_save',{name:'Synthetic Supplier',category:'Pantry',contact:'',note:'Fixture',opening:'0'})).id;
  const purchase=(await call('purchase_save',{supplierId:supplier,day:dates.day,reference:'SYNTH-PUR-1',note:'Partial delivery test',lines:[{stockId:stock,quantity:10,ratePaise:10000}]})).id;
  workspace=await ws();assert.equal(workspace.stock[0].quantity,10,'purchase alone must not receive goods');
  let line=workspace.purchases.find(x=>x.id===purchase).lines[0];
  const receiptPayload={id:purchase,day:dates.day,note:'Checked four kg',items:[{lineId:line.id,stockId:stock,quantity:4,expectedReceived:0}]},receiptRequest=randomUUID();
  const first=await call('purchase_receive',receiptPayload,receiptRequest);assert.deepEqual(await call('purchase_receive',receiptPayload,receiptRequest),first);assert.equal((await ws()).stock[0].quantity,14);
  const confirmed=async(action='purchase_receive',request=receiptRequest)=>(await c.query('select owner_operations_request_status($1,$2,$3,$4)confirmed',[ids.p,ids.r,action,request])).rows[0].confirmed;
  assert.equal(await confirmed(),true);assert.equal(await confirmed('supplier_payment'),false);assert.equal(await confirmed('purchase_receive',randomUUID()),false);await sign(c,ids.cashier);assert.equal(await confirmed(),false,'another actor cannot clear a request');await sign(c,ids.other);await reject(()=>confirmed(),/membership/);await sign(c);
  await reject(()=>call('purchase_receive',{...receiptPayload,note:'Changed payload'},receiptRequest),/different details/);
  await reject(()=>call('purchase_receive',{...receiptPayload,items:[{lineId:line.id,stockId:stock,quantity:7,expectedReceived:4}]}),/remaining/);
  const c2=await connect();await sign(c2);
  const concurrentPayload={...receiptPayload,items:[{lineId:line.id,stockId:stock,quantity:3,expectedReceived:4}]};
  const conc=await Promise.allSettled([call('purchase_receive',concurrentPayload),call('purchase_receive',concurrentPayload,randomUUID(),c2)]);
  assert.equal(conc.filter(x=>x.status==='fulfilled').length,1,'one concurrent review wins');assert.equal((await ws()).stock[0].quantity,17);await c2.end();
  await call('purchase_receive',{...receiptPayload,items:[{lineId:line.id,stockId:stock,quantity:3,expectedReceived:7}]});assert.equal((await ws()).stock[0].quantity,20);
  await reject(()=>call('purchase_cancel',{id:purchase,reason:'Attempt after receiving'}),/paid\/received/);
  const payReq=randomUUID(),pay={id:supplier,billId:purchase,amount:'600',day:dates.day,method:'cash',reference:'SYNTH-CASH-1'};
  await call('supplier_payment',pay,payReq);await call('supplier_payment',pay,payReq);await reject(()=>call('supplier_payment',{...pay,amount:'500'}),/exceeds/);
  workspace=await ws();assert.equal(workspace.purchases.find(x=>x.id===purchase).payments.length,1);assert.equal(workspace.ledger.filter(x=>x.description==='Synthetic Supplier').length,1);
  console.log('PASS partial receiving, legacy separation, concurrent stale guard, supplier cap and replay');
  const beforeExpenses=workspace.ledger.filter(x=>x.kind==='expense').length;
  const bill=(await call('expense_save',{title:'Synthetic service bill',amount:'200',day:dates.day,category:'Other',workspace:'restaurant',supplierId:supplier,note:'Pay later test',initialMethod:'unpaid'})).id;
  assert.equal((await ws()).ledger.filter(x=>x.kind==='expense').length,beforeExpenses,'payable bill is not cash');
  const expReq=randomUUID(),exp={id:bill,amount:'50',day:dates.day,method:'cash',reference:'SYNTH-EXP-1'};await call('expense_payment',exp,expReq);await call('expense_payment',exp,expReq);
  workspace=await ws();let expense=workspace.expenses.find(x=>x.id===bill);assert.equal(expense.payments.length,1);assert.equal(expense.payments[0].amountPaise,5000);
  await reject(()=>call('expense_payment',{...exp,amount:'151'}),/exceeds/);
  await reject(()=>call('expense_save',{id:bill,title:expense.title,amount:'40',day:dates.day,category:'Other',workspace:'restaurant',supplierId:supplier,note:'Cannot erase paid',expectedUpdated:expense.updatedAt}),/immutable|below payments/);

  // The ₹200 bill is incurred once. Its ₹50 allocation is a payment, not another ₹50 expense.
  let evidence=await accountingReview(),parts=components(evidence);
  assert.equal(parts.expense_bills_incurred,'20000');
  assert.equal(parts.selected_bills_paid_asof,'5000');
  assert.equal(parts.selected_bills_due_asof,'15000');
  assert.equal(parts.legacy_restaurant_expense,'0','linked payment must not appear as another incurred expense');
  assert.equal(parts.legacy_hotel_expense,'0');
  assert.equal(evidence.period_components.net_profit,null);
  // Later payments must not reduce the historical as-of outstanding amount.
  const priorBill=(await call('expense_save',{title:'Synthetic prior month expense',amount:'300',day:dates.month,category:'Other',workspace:'restaurant',supplierId:supplier,note:'Later payment',initialMethod:'unpaid'})).id;
  await call('expense_payment',{id:priorBill,amount:'100',day:dates.day,method:'cash',reference:'SYNTH-PRIOR-EXP-2'});
  const monthEnd=new Date(dates.month+'T12:00:00Z');monthEnd.setUTCMonth(monthEnd.getUTCMonth()+1);monthEnd.setUTCDate(0);
  const endOfPrior=monthEnd.toISOString().slice(0,10);
  evidence=await accountingReview(ids.p,ids.r,dates.month,endOfPrior);parts=components(evidence);
  assert.equal(parts.expense_bills_incurred,'30000');assert.equal(parts.selected_bills_paid_asof,'0');assert.equal(parts.selected_bills_due_asof,'30000');
  assert.equal(parts.legacy_restaurant_expense,'0');
  console.log('PASS period expense evidence: bill once, as-of payment, historical payable, no fabricated profit');
  console.log('PASS payable expense separates bill/receipt/cash and caps duplicate payments');
  const countReq=randomUUID();await call('stock_count',{id:stock,before:20,after:18,day:dates.day,reason:'Physical count',note:'Two kg count difference'},countReq);await reject(()=>call('stock_count',{id:stock,before:20,after:19,day:dates.day,reason:'Physical count',note:'Stale review input'}),/Stock changed/);
  await call('stock_waste',{stockId:stock,expected:18,quantity:1,day:dates.day,reason:'Damage',note:'Bag damage confirmed'});assert.equal((await ws()).stock[0].quantity,17);
  await c.query('reset role');const menu=randomUUID();await c.query("insert into menu_items(id,restaurant_id,name,price)values($1,$2,'Synthetic dish',200)",[menu,ids.r]);await sign(c);
  const recipe=(await call('recipe_save',{name:'Synthetic recipe',menuId:menu,servings:1,ingredients:[{stockId:stock,quantity:.5}],note:'One ingredient'})).id;
  const useReq=randomUUID();await call('recipe_use',{id:recipe,portions:2,reference:'SYNTH-BATCH-1'},useReq);await call('recipe_use',{id:recipe,portions:2,reference:'SYNTH-BATCH-1'},useReq);assert.equal((await ws()).stock[0].quantity,16);
  const blocked=await call('recipe_use',{id:recipe,portions:100,reference:'SYNTH-BATCH-SHORT'});assert.equal(blocked.status,'blocked');assert.equal((await ws()).stock[0].quantity,16);
  const stockEvidence=extra(await accountingReview());
  assert.equal(stockEvidence.recipe_recorded_cost.amount_paise,'10000');
  assert.equal(stockEvidence.recipe_recorded_cost.count,1);
  assert.equal(stockEvidence.waste_recorded_cost.amount_paise,'10000');
  assert.equal(stockEvidence.other_stock_out_cost.amount_paise,'20000');
  assert.equal(stockEvidence.online_provider_fee.amount_paise,null);
  console.log('PASS original recipe, waste, other stock-out valuation evidence without purchase/opening duplication');
  console.log('PASS physical count stale review, wastage and recipe atomic shortage/replay');
  // Exercise exact deployed staff guard. Only the server-created, transaction-bound
  // authorization marker permits a cashier's canonical recipe consumption.
  await c.query('reset role');
  await c.query("create function public.fixture_order_recipe(uuid)returns jsonb language sql security definer set search_path='' as $$select private.owner_consume_recipe_order($1,auth.uid())$$;grant execute on function public.fixture_order_recipe(uuid)to authenticated;grant insert on public.restaurant_stock_movements to authenticated");
  const order=randomUUID(),roomOrder=randomUUID(),offOrder=randomUUID(),rollbackOrder=randomUUID();
  for(const oid of [order,roomOrder,offOrder,rollbackOrder]){
   await c.query("insert into orders(id,restaurant_id,order_code,channel,amount,status,created_by)values($1,$2,$3,'POS - Counter',400,'Completed',$4)",[oid,ids.r,'SYNTH-'+oid.slice(0,8),ids.cashier]);
   if(oid!==roomOrder)await c.query("insert into order_items(order_id,item_name,quantity,unit_price,line_total,menu_item_id)values($1,'Synthetic dish',2,200,400,$2)",[oid,menu]);
  }
  await c.query('insert into bite_owner_room_pos_snapshots values($1,$2,$3,$4)',[roomOrder,ids.r,ids.p,{lines:[{menu_item_id:menu,quantity:2}]}]);
  await sign(c,ids.cashier);
  const hook=async oid=>(await c.query('select fixture_order_recipe($1) r',[oid])).rows[0].r;
  assert.equal((await hook(order)).status,'applied');assert.equal((await hook(order)).status,'applied');
  assert.equal((await hook(roomOrder)).status,'applied');
  await c.query("select set_config('bite.owner_recipe_use',$1,true)",[blocked.id]);
  await reject(()=>c.query("insert into restaurant_stock_movements(restaurant_id,inventory_item_id,movement_type,quantity,movement_date,reference,created_by,owner_recipe_use_id)values($1,$2,'adjustment_out',50,$3,'Forged Recipe source',$4,$5)",[ids.r,stock,dates.day,ids.cashier,blocked.id]),/not allowed|permission/);
  await reject(()=>c.query('insert into private.owner_recipe_write_authorizations(movement_id,use_id,item_id,quantity,actor_id,transaction_id,backend_pid)values($1,$2,$3,1,$4,txid_current(),pg_backend_pid())',[randomUUID(),blocked.id,stock,ids.cashier]),/permission denied/);
  await c.query('begin');await hook(rollbackOrder);await c.query('rollback');
  workspace=await ws();assert.equal(workspace.stock[0].quantity,14,'POS + room each once; aborted hook rolled back');
  await c.query('reset role');await c.query("update bite_properties set capabilities=array_remove(capabilities,'inventory')where id=$1",[ids.p]);await sign(c,ids.cashier);assert.equal((await hook(offOrder)).status,'skipped');
  await c.query('reset role');await c.query("update bite_properties set capabilities=array_append(capabilities,'inventory')where id=$1",[ids.p]);await sign(c,ids.cashier);assert.equal((await hook(offOrder)).status,'skipped');workspace=await ws();assert.equal(workspace.stock[0].quantity,14);
  await c.query('reset role');assert.equal((await c.query('select count(*)::int n from private.owner_recipe_write_authorizations')).rows[0].n,0);
  // Legacy full receipt remains one full posting. New deferred receipt headers cannot
  // be edited by a legacy API or an arbitrary direct update after receiving.
  const legacy=randomUUID();await c.query("insert into restaurant_purchases(id,restaurant_id,supplier_id,purchase_date,total_amount,payment_method,created_by)values($1,$2,$3,$4,200,'Unpaid',$5)",[legacy,ids.r,supplier,dates.day,ids.owner]);
  await c.query("insert into restaurant_purchase_items(purchase_id,restaurant_id,item_name,quantity,unit,unit_cost,inventory_item_id)values($1,$2,'Legacy Rice',2,'kg',100,$3)",[legacy,ids.r,stock]);
  await reject(()=>c.query('update restaurant_purchases set total_amount=999 where id=$1',[purchase]),/linked to stock/);
  await reject(()=>c.query('update restaurant_expenses set amount=1 where id=(select restaurant_expense_id from private.owner_expense_allocations where bill_id=$1 limit 1)',[bill]),/immutable/);
  workspace=await ws();assert.equal(workspace.stock[0].quantity,16);
  console.log('PASS cashier/room recipe hooks, forged marker/GUC denial, rollback, OFF skip and legacy immutable sources');

  const employee=(await call('staff_save',{name:'Synthetic Staff',role:'Chef',joined:dates.month,salary:'1000',note:'Fixture only'})).id;
  await call('attendance_save',{id:employee,day:dates.day,status:'Present',inTime:'09:00',outTime:'17:00',note:'Recorded shift',expectedUpdated:null});
  workspace=await ws();let att=workspace.attendance[0];await reject(()=>call('attendance_save',{id:employee,day:dates.day,status:'Absent',inTime:'',outTime:'',note:'Correction after review',expectedUpdated:null}),/changed/);
  const leave=(await call('leave_save',{staffId:employee,from:dates.day,to:dates.day,type:'Paid',reason:'Personal leave request'})).id;
  let leaveRow=(await ws()).leaves.find(x=>x.id===leave);await reject(()=>call('leave_review',{id:leave,decision:'Approved',note:'Review full day leave',expectedUpdated:leaveRow.updatedAt}),/conflicts/);
  await call('attendance_save',{id:employee,day:dates.day,status:'Absent',inTime:'',outTime:'',note:'Corrected from shift sheet',expectedUpdated:att.updatedAt});
  await call('leave_review',{id:leave,decision:'Approved',note:'Approved after correction',expectedUpdated:leaveRow.updatedAt});leaveRow=(await ws()).leaves.find(x=>x.id===leave);await call('leave_cancel',{id:leave,reason:'Employee resumed duty',expectedUpdated:leaveRow.updatedAt});assert.equal((await ws()).leaves.find(x=>x.id===leave).status,'Cancelled');
  const month=dates.month.slice(0,7);await call('payroll_prepare',{month});await call('payroll_line',{staffId:employee,month,earned:'1000',bonus:'0',deduction:'0',note:'Attendance and salary reviewed'});
  const payrollReq=randomUUID();await call('payroll_approve',{month,confirmed:'on'},payrollReq);await call('payroll_approve',{month,confirmed:'on'},payrollReq);
  workspace=await ws();assert.equal(workspace.payrolls[0].status,'approved');assert.equal(workspace.payrolls[0].payments.length,0,'approval is not transfer');
  const recallReq=randomUUID();await call('payroll_recall',{month,reason:'Correct calculation before payment'},recallReq);await call('payroll_recall',{month,reason:'Correct calculation before payment'},recallReq);
  workspace=await ws();assert.equal(workspace.payrolls[0].status,'draft');assert.equal(workspace.payrolls[0].lines[0].reviewed,false);assert.equal((await c.query('select count(*)::int n from restaurant_employee_salary_closings')).rows[0].n,0,'legacy reads hide recalled approval');
  await call('payroll_line',{staffId:employee,month,earned:'1000',bonus:'0',deduction:'0',note:'Second approval fully reviewed'});await call('payroll_approve',{month,confirmed:'on'});

  const salaryReq=randomUUID(),salary={staffId:employee,month,amount:'600',day:dates.day,method:'cash',reference:'SYNTH-SALARY-1'};await call('salary_payment',salary,salaryReq);await call('salary_payment',salary,salaryReq);await reject(()=>call('salary_payment',{...salary,amount:'401'}),/balance|due|approved/i);
  await reject(()=>call('payroll_recall',{month,reason:'Cannot recall after payment'}),/Paid payroll/);

  evidence=await accountingReview(ids.p,ids.r,dates.month,endOfPrior);parts=components(evidence);
  assert.equal(evidence.period_components.full_payroll_months,true);
  assert.equal(parts.approved_salary_gross,'100000');assert.equal(parts.approved_salary_bonus,'0');
  assert.equal(parts.approved_salary_deductions,'0');
  assert.equal(components(await accountingReview()).approved_salary_gross,undefined,'partial month must not report approved salary as zero');
  console.log('PASS period payroll evidence: approved earned month, later payment independent');
  console.log('PASS attendance conflict/correction, leave cancel, payroll recall/reapprove/payment cap');
  const cust=(await call('customer_save',{name:'Synthetic Customer',note:'Opening debt fixture',opening:'100',day:dates.day})).id;
  const custReq=randomUUID();await call('customer_receipt',{id:cust,amount:'30',day:dates.day,method:'cash',reference:'SYNTH-CUST-1'},custReq);await call('customer_receipt',{id:cust,amount:'30',day:dates.day,method:'cash',reference:'SYNTH-CUST-1'},custReq);assert.equal((await ws()).customers[0].balancePaise,7000);
  await call('report_preset',{name:'Synthetic sales filter',kind:'sales',period:{from:dates.month,to:dates.day},query:''});assert.equal((await ws()).presets.length,1);
  await reject(()=>call('supplier_save',{name:'Foreign supplier',opening:'0'},randomUUID(),c,ids.p,ids.r2),/outside selected property/);
  const mgr=await ws(c,ids.manager);assert.equal(mgr.rights.inventory,true);assert.equal(mgr.rights.payroll,false);assert.equal(mgr.expenses,undefined);await reject(()=>call('supplier_payment',pay),/permission denied/);
  const cashier=await ws(c,ids.cashier);assert.equal(cashier.ledger,undefined);assert.equal(cashier.stock,undefined);assert.equal(cashier.rights.expenseEntry,true);await reject(()=>call('stock_count',{id:stock,before:16,after:0,note:'Malicious test',reason:'Test'}),/permission denied|permission required/);
  await c.query('reset role');const settlement=randomUUID();await c.query("insert into restaurant_settlements(id,restaurant_id,period_start,period_end,currency,gross_order_value,commission_total,provider_fees_actual,refunds_actual,other_adjustments,net_payable,amount_paid,status,created_by)values($1,$2,$3,$3,'INR',500,50,0,0,0,450,0,'draft',$4)",[settlement,ids.r,dates.day,ids.owner]);
  await sign(c,ids.cashier);assert.equal((await c.query('select count(*)::int n from restaurant_settlements')).rows[0].n,0);
  await sign(c);await call('settlement_review',{id:settlement,amount:'449',day:dates.day,reference:'SYNTH-SET-1',mismatchNote:'One rupee mismatch review'});let set=(await ws()).settlements[0];assert.equal(set.status,'Pending');assert.equal(set.providerStatus,'draft');await call('settlement_review',{id:settlement,amount:'450',day:dates.day,reference:'SYNTH-SET-1',mismatchNote:''});assert.equal((await ws()).settlements[0].status,'Matched');
  console.log('PASS customer receipt replay, presets, tenant denial, role scoping, provider-neutral review');
  // Online customer payment can contain delivery and both discount sponsors.
  // Food sales use the immutable restaurant food basis; no provider cash is invented.
  await c.query('reset role');const online=randomUUID();
  await c.query("insert into orders(id,restaurant_id,order_code,channel,amount,status,created_by,order_date)values($1,$2,'SYNTH-ONLINE-FOOD','Own Platform',910,'Completed',$3,$4::date+interval '12 hours')",[online,ids.r,ids.owner,dates.day]);
  await c.query("insert into order_financials(order_id,restaurant_id,channel,food_subtotal,restaurant_discount,platform_discount,commissionable_food_value,commission_rate,commission_amount,delivery_fee,customer_payable_amount,payment_status,created_by)values($1,$2,'Own Platform',1000,100,50,900,10,90,60,910,'paid',$3)",[online,ids.r,ids.owner]);
  workspace=await ws();assert.equal(workspace.ledger.find(x=>x.id==='sale:'+online).amountPaise,90000);assert(!workspace.ledger.some(x=>x.ref===online&&x.kind==='collection'));
  await c.query('reset role');await c.query("update order_financials set payment_status='partially_refunded',refund_amount_actual=100 where order_id=$1",[online]);assert.equal((await ws()).ledger.find(x=>x.id==='sale:'+online).amountPaise,90000,'provider refund cannot erase the verified food basis');
  await c.query('reset role');await c.query("update order_financials set payment_status='pending' where order_id=$1",[online]);assert(!(await ws()).ledger.some(x=>x.id==='sale:'+online));
  await c.query('reset role');await c.query("update order_financials set payment_status='paid',refund_amount_actual=0 where order_id=$1",[online]);await sign(c);
  let onlineEvidence=extra(await accountingReview());
  assert.equal(onlineEvidence.online_recorded_commission.amount_paise,'9000');
  assert.equal(onlineEvidence.online_recorded_tax.amount_paise,'0');
  assert.equal(onlineEvidence.online_provider_fee.known_count,0);
  assert.equal(onlineEvidence.online_provider_fee.amount_paise,null);
  assert.equal(onlineEvidence.settlement_recorded_commission.amount_paise,'5000');
  assert.equal(onlineEvidence.settlement_owner_matched_receipt.amount_paise,'45000');
  assert.equal(onlineEvidence.standalone_pos_tax_missing.amount_paise,null);
  await c.query('reset role');
  await c.query("update order_financials set provider_fee_actual=12.34,tax_amount=45 where order_id=$1",[online]);
  await sign(c);onlineEvidence=extra(await accountingReview());
  assert.equal(onlineEvidence.online_provider_fee.amount_paise,'1234');
  assert.equal(onlineEvidence.online_recorded_tax.amount_paise,'4500');
  assert.equal((await accountingReview()).supplemental_evidence.profit_verified,false);
  console.log('PASS recorded online tax/commission/actual fees and settlement evidence separated; unknown not zero');
  console.log('PASS online food value excludes delivery/platform payment and keeps provider receipts separate');
  await sign(c,ids.cashier);for(const table of ['order_financials','restaurant_settlements','restaurant_suppliers','restaurant_supplier_payments'])assert.equal((await c.query(`select count(*)::int n from public.${table} where restaurant_id=$1`,[ids.r])).rows[0].n,0,'cashier direct finance denied: '+table);
  await sign(c,ids.manager);for(const table of ['order_financials','restaurant_settlements','restaurant_supplier_payments'])assert.equal((await c.query(`select count(*)::int n from public.${table} where restaurant_id=$1`,[ids.r])).rows[0].n,0,'inventory-only manager finance denied: '+table);
  assert((await c.query('select count(*)::int n from restaurant_suppliers where restaurant_id=$1',[ids.r])).rows[0].n>0,'inventory manager retains supplier directory');
  await c.query('reset role');await c.query("select set_config('fixture.admin','true',false)");await sign(c);assert.equal((await c.query('select count(*)::int n from order_financials where restaurant_id=$1',[ids.r])).rows[0].n,1,'platform admin finance access retained');await c.query("select set_config('fixture.admin','false',false)");
  await c.query('reset role');await c.query("insert into restaurant_members(restaurant_id,user_id,role)values($1,$2,'manager')",[ids.r,ids.other]);await sign(c,ids.other);assert.equal((await c.query('select count(*)::int n from order_financials where restaurant_id=$1',[ids.r])).rows[0].n,1,'independent legacy restaurant membership is deliberately preserved');await sign(c);
  console.log('PASS direct SELECT finance boundaries for cashier/inventory manager; Admin and independent legacy membership preserved');
  workspace=await ws();let snap=workspace.cashSnapshots[dates.day];const cash=workspace.ledger.filter(x=>x.day===dates.day&&x.method==='cash'&&!x.depositApplied).reduce((n,x)=>n+(x.direction==='in'?1:x.direction==='out'?-1:0)*x.amountPaise,0);const openingCash=5000,expected=openingCash*100+cash;
  await reject(()=>call('cash_close',{day:dates.day,opening:String(openingCash),countedPaise:expected,expectedPaise:expected,sourceHash:'stale',reviewed:'on',note:'Closing check'}),/changed/);
  const closeReq=randomUUID(),close={day:dates.day,opening:String(openingCash),countedPaise:expected,expectedPaise:expected,sourceHash:snap.sourceHash,reviewed:'on',note:'Count and source reviewed'};
  await call('cash_close',close,closeReq);await call('cash_close',close,closeReq);assert.equal((await ws()).cashClosings.length,1);
  await reject(()=>call('customer_receipt',{id:cust,amount:'10',day:dates.day,method:'cash',reference:'AFTER-CLOSE'}),/locked/);

  let readiness=(await accountingReview()).monthly_preparation;
  assert.equal(readiness.locked_days,1);assert.equal(readiness.cash_days_without_current_close,0);assert.equal(readiness.changed_locked_days,0);
  assert.equal(readiness.final_close_available,false);assert.equal(readiness.month_locked,false);
  assert.equal(readiness.single_calendar_month,false);
  await c.query('begin');
  try{
   await c.query('reset role');
   await c.query("update private.owner_cash_closings set source_hash='synthetic_stale_hash' where property_id=$1 and day=$2 and locked",[ids.p,dates.day]);
   await sign(c);readiness=(await accountingReview()).monthly_preparation;
   assert.equal(readiness.changed_locked_days,1);
   assert(readiness.review_days.some(x=>x.day===dates.day&&x.changed_source));
  }finally{await c.query('rollback');await sign(c);}
  const originalClosing=(await ws()).cashClosings.find(x=>x.status==='closed');const reopenReq=randomUUID();await call('cash_reopen',{id:originalClosing.id,reason:'Reopen to record missed receipt'},reopenReq);await call('cash_reopen',{id:originalClosing.id,reason:'Reopen to record missed receipt'},reopenReq);
  readiness=(await accountingReview()).monthly_preparation;
  assert.equal(readiness.locked_days,0);assert.equal(readiness.cash_days_without_current_close,1);assert.equal(readiness.reopened_days,1);
  await call('customer_receipt',{id:cust,amount:'10',day:dates.day,method:'cash',reference:'AFTER-REOPEN'});
  workspace=await ws();snap=workspace.cashSnapshots[dates.day];await call('cash_close',{...close,sourceHash:snap.sourceHash,countedPaise:expected+1000,expectedPaise:expected+1000});
  workspace=await ws();assert.equal(workspace.cashClosings.length,2);assert.equal(workspace.cashClosings.filter(x=>x.status==='closed').length,1);assert.equal(workspace.cashClosings.find(x=>x.id===originalClosing.id).countedPaise,originalClosing.countedPaise,'original snapshot retained');
  await c.query('reset role');await c.query('insert into restaurant_cashbook_closings(restaurant_id,close_date,opening_cash,cash_in,cash_out,expected_cash,counted_cash,difference,closed_by)values($1,$2,0,0,0,0,0,0,$3)',[ids.r,dates.yesterday,ids.owner]);await sign(c);
  const legacyDay=(await c.query('select owner_operations_workspace($1,$2,$3::date,$4::date,$5::date,$4::date,$3::date)r',[ids.p,ids.r,dates.month,dates.day,dates.yesterday])).rows[0].r;assert.equal(legacyDay.legacyCashLocks.length,1);assert.equal(legacyDay.legacyCashLocks[0].source,'Restaurant cashbook');

  await reject(()=>call('cash_close',{...close,day:dates.yesterday}),/Legacy day closing is locked/);
  await c.query('begin');
  try{
   await c.query('reset role');
   await c.query("insert into bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,received_amount,created_by) values($1,'room',$2,$3,$4,'Synthetic history','Synthetic R',100,50,$5)",[randomUUID(),ids.p,dates.yesterday,dates.day,ids.owner]);
   await c.query("insert into bite_owner_historical_entries(request_id,entry_kind,restaurant_id,record_date,customer_name,amount,received_amount,received_date,payment_method,visit_type,items,created_by) values($1,'pos',$2,$3,'Synthetic history',75,75,$4,'UPI','takeaway',$5,$6)",[randomUUID(),ids.r,dates.yesterday,dates.day,JSON.stringify([{name:'Synthetic item',quantity:1,unit_price:75}]),ids.owner]);
   await sign(c);
   readiness=(await accountingReview(ids.p,ids.r,dates.yesterday,dates.day)).monthly_preparation;
   assert.equal(readiness.legacy_record_days,1);assert.equal(readiness.reopened_days,1);
   assert.equal(readiness.history_room_bills,1);assert.equal(readiness.history_pos_bills,1);
   assert.equal(readiness.history_dated_receipts,1);assert.equal(readiness.history_undated_receipts,1);
   assert.equal(readiness.final_close_available,false);assert.equal(readiness.historical_postings_verified,false);
   assert.equal((await accountingReview(ids.p,ids.r,dates.day,dates.day)).monthly_preparation.history_pos_bills,0);
   assert.equal((await accountingReview(ids.p,ids.r,dates.day,dates.day)).monthly_preparation.history_dated_receipts,1);
  }finally{await c.query('rollback');await sign(c);}
  console.log('PASS monthly readiness detects missing/reopened/current stale closing, legacy records and historical receipt date coverage without closing any period');
  const fixtureDir=path.join(root,'scripts/fixtures');fs.mkdirSync(fixtureDir,{recursive:true});fs.writeFileSync(path.join(fixtureDir,'owner_pro_operations_data.json'),JSON.stringify({...workspace,_fixture:'SYNTHETIC ONLY: isolated PostgreSQL regression data; no real business/person records'},null,2)+'\n');

  await c.query('reset role');const before=(await c.query("select private.owner_ops_business_day('2026-11-30 05:29:59+00')::text d")).rows[0].d,after=(await c.query("select private.owner_ops_business_day('2026-11-30 05:30:00+00')::text d")).rows[0].d;assert.equal(before,'2026-11-29');assert.equal(after,'2026-11-30');
  assert.equal((await c.query('select count(*)::int n from private.owner_operation_requests where request_id=$1',[receiptRequest])).rows[0].n,1);
  assert.equal((await c.query("select count(*)::int n from bite_operation_audit where detail->>'request_id'=$1",[receiptRequest])).rows[0].n,1);
  console.log('PASS immutable cash closing, source hash, closed-day rejection, 11AM cutoff, audit once');
  const summary={status:'passed',postgres:'17.11',checks:['migration compile','canonical legacy-compatible schema','partial receipt','same-request exact replay','concurrent stale receive','supplier cap','pay later no cash','partial expense once','stock stale review','nonnegative wastage','recipe shortage atomicity','attendance correction','leave overlap and working conflict','payroll prepare/review/approve/pay','approval noncash','salary cap','Khata replay','report presets','cross-tenant denial','role scoped projection','restrictive finance RLS','settlement review preserves provider','cash stale hash','closed-day guard','11AM boundary','audit exactly once','cash reopen retains snapshot and permits new version','payroll unpaid recall and reapproval','paid payroll recall denied','cashier recipe server delegation','forged GUC and marker denial','room recipe snapshot','recipe rollback','inventory OFF no catch-up','legacy source immutability']};
  summary.checks.push('online food value excludes delivery and provider collection','verified partially-refunded food basis retained','pending online orders omitted');
  summary.checks.push('four direct SELECT finance boundaries','inventory manager finance denied with supplier directory retained','platform Admin finance retained','independent legacy restaurant membership compatibility explicit');
  summary.checks.push('legacy cash lock projected and conflicting new close denied');
  summary.checks.push('confirmed lost-response status scoped to original actor property outlet action');
  fs.writeFileSync(path.join(root,'docs/owner-professional/operations-test-evidence.json'),JSON.stringify(summary,null,2)+'\n');

 }finally{await c.end();}
}
main().catch(e=>{console.error(e.message,e.detail||'',e.where||'',e.position||'');process.exitCode=1;});
