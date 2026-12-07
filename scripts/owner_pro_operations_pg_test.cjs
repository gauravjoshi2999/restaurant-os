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
  // Minimal historical-register scope fixture for this disposable Operations database.
  // Production supplies the established historical register through its normal migrations.
  await c.query(fs.readFileSync(path.join(root,'supabase/migrations/20261118130000_owner_historical_date_entries.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/hotel_historical_receipt_dates.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_accounting_review_candidate.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_month_cash_integrity_candidate.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_initial_money_opening_candidate.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_expense_delete_candidate.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_manual_cashbook_correction_candidate.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_expense_payment_correction_candidate.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_staff_payment_correction_candidate.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_shared_expense_projection_candidate.sql'),'utf8'));
  console.log('PASS schema + additive migration + initial opening and expense correction candidates compiled');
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
  assert.equal(workspace.accountingReviewVersion,1,'scoped finance workspace advertises installed review RPC');
  const noFinance=await ws(c,ids.cashier);
  assert.equal(noFinance.accountingReviewVersion,undefined,'cashier workspace does not advertise finance review');
  await sign(c);

  // Isolated regression: report classification must not mutate original cash-closing hash/ledger.
  const accountingReview=async(prop=ids.p,rest=ids.r,from=dates.day,to=dates.day)=> (await c.query(
   'select public.owner_accounting_review($1,$2,$3::date,$4::date) result',[prop,rest,from,to])).rows[0].result;
  // Distinct co-installation check: all accounting workspace extensions + shared scope.
  // Rollback synthetic row; previous standalone five-day regression is unchanged.
  await c.query('begin');
  try{
   await call('expense_save',{title:'Integrated shared projection',amount:'7.01',day:dates.day,category:'Utilities',workspace:'shared',initialMethod:'bank'});
   const sharedBefore=await ws(),review=await accountingReview(),sharedAfter=await ws();
   assert.equal(sharedAfter.accountingReviewVersion,1);
   const rows=sharedAfter.ledger.filter(x=>x.kind==='expense'&&x.workspace==='shared');
   assert.equal(rows.length,1);assert.equal(Number(rows[0].amountPaise),701);
   assert.equal(review.record_count,1);
   assert.deepEqual(sharedBefore.ledger,sharedAfter.ledger);
   assert.equal(sharedBefore.cashSnapshots[dates.day].sourceHash,sharedAfter.cashSnapshots[dates.day].sourceHash);
   console.log('PASS co-installed accounting review and Shared Expense projection; one canonical payment and unchanged source hash');
  }finally{await c.query('rollback');await sign(c);}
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
  // Completed-month integrity: exact source values, not only IDs. Synthetic transaction only.
  await c.query('reset role');
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_month_cash_integrity_candidate.sql'),'utf8'));
  await sign(c);
  const integrity=async(prop=ids.p,rest=ids.r,month='2020-02-01')=>(await c.query('select public.owner_month_cash_integrity($1,$2,$3::date) result',[prop,rest,month])).rows[0].result;
  const completedMonth=(await integrity());assert.equal(completedMonth.days,29);assert.equal(completedMonth.missing_days,29);
  assert.equal(completedMonth.month_lock_available,false);assert.equal(completedMonth.review_only,true);
  await reject(()=>integrity(ids.p,ids.r,'2020-02-02'),/completed business month/);
  await reject(()=>integrity(ids.p,ids.r,'2099-01-01'),/completed business month/);
  await sign(c,ids.manager);await reject(()=>integrity(),/owner financial review/);
  await sign(c,ids.other);await reject(()=>integrity(),/membership|required/);await sign(c);
  await reject(()=>integrity(ids.p,ids.r2),/outside selected property/);
  await c.query('begin');
  try{
   await c.query('reset role');
   const day='2020-02-10';
   await c.query("insert into bite_daily_book_entries(property_id,entry_date,kind,category,description,amount,method,created_by) values($1,$2,'income','Other income','Synthetic integrity source',50,'Cash',$3)",[ids.p,day,ids.owner]);
   const canonical=(await c.query("select md5(coalesce(string_agg(to_jsonb(l)::text,'|' order by l.id),'')) hash from private.owner_ops_ledger($1,$2,$2)l",[ids.p,day])).rows[0].hash;
   await sign(c);
   const closing=await call('cash_close',{day,opening:'0',countedPaise:5000,expectedPaise:5000,sourceHash:canonical,reviewed:'on',note:'Synthetic month integrity'});
   let review=await integrity();assert.equal(review.consistent_days,1);assert.equal(review.changed_days,0);assert.equal(review.missing_days,28);
   assert.equal(review.rows.find(x=>x.day===day).snapshot_matches,true);
   const preparation=async()=>(await accountingReview(ids.p,ids.r,'2020-02-01','2020-02-29')).monthly_preparation;
   const assertClosingEvidence=async(expected)=>{
    const p=await preparation();assert.equal(p.locked_days,1);assert.equal(p.changed_locked_days,expected?1:0);
    assert.equal(p.review_days.some(x=>x.day===day&&x.changed_source),expected);
    assert.equal(p.final_close_available,false);
   };
   await assertClosingEvidence(false);
   await c.query('reset role');
   const original=(await c.query('select snapshot,source_hash from private.owner_cash_closings where id=$1',[closing.id])).rows[0];
   // Corrupt only a synthetic saved amount, leaving the original source IDs intact.
   await c.query("update private.owner_cash_closings set snapshot=jsonb_set(snapshot,'{0,amount_paise}','5001'::jsonb) where id=$1",[closing.id]);
   await sign(c);review=await integrity();assert.equal(review.changed_days,1);
   assert.equal(review.rows.find(x=>x.day===day).snapshot_matches,false);assert.equal(review.rows.find(x=>x.day===day).hash_matches,true);
   await assertClosingEvidence(true);
   await c.query('reset role');
   await c.query("update private.owner_cash_closings set snapshot=$2::jsonb,source_hash='incorrect' where id=$1",[closing.id,JSON.stringify(original.snapshot)]);
   await sign(c);review=await integrity();assert.equal(review.rows.find(x=>x.day===day).hash_matches,false);await assertClosingEvidence(true);
   await c.query('reset role');await c.query('update private.owner_cash_closings set source_hash=$2,expected_cash=expected_cash+1 where id=$1',[closing.id,original.source_hash]);
   await sign(c);review=await integrity();assert.equal(review.rows.find(x=>x.day===day).arithmetic_matches,false);await assertClosingEvidence(true);
   await c.query('reset role');await c.query('update private.owner_cash_closings set expected_cash=expected_cash-1,difference=difference+1 where id=$1',[closing.id]);
   await sign(c);review=await integrity();assert.equal(review.rows.find(x=>x.day===day).arithmetic_matches,false);await assertClosingEvidence(true);
   await c.query('reset role');await c.query('update private.owner_cash_closings set difference=difference-1 where id=$1',[closing.id]);
   await sign(c);await assertClosingEvidence(false);await call('cash_reopen',{id:closing.id,reason:'Synthetic reopen integrity'});
   console.log('PASS P110/P142 monthly preparation flags saved snapshot, hash, expected cash and difference corruption independently; restored fixture matches');
   review=await integrity();assert.equal(review.reopened_days,1);assert.equal(review.consistent_days,0);
  }finally{await c.query('rollback');await sign(c);}
  console.log('PASS month cash snapshot/hash integrity, same-ID changed amount detection, completed month and owner scope');

  // Run the opening flow on a disposable transaction, leaving all existing fixture checks unchanged.
  const openingId=randomUUID(), openingRows=[{kind:'cash',label:'Cash drawer',amount:'1500.05'},{kind:'bank',label:'Synthetic bank A',amount:'8000.10'},{kind:'bank',label:'Synthetic bank B',amount:'0'}];
  const open=async(request=openingId,rows=openingRows,confirm=true,prop=ids.p,rest=ids.r)=>
   (await c.query('select public.owner_initial_money_opening($1,$2,$3,$4::date,$5::jsonb,$6,$7) result',[prop,rest,request,dates.month,JSON.stringify(rows),'Synthetic count and statement',confirm])).rows[0].result;
  // Each expected failure uses a savepoint so an error never aborts the surrounding fixture.
  const rejectedOpening=async(fn,pattern)=>{await c.query('savepoint opening_test');try{await assert.rejects(fn,pattern);}finally{await c.query('rollback to savepoint opening_test');await c.query('release savepoint opening_test');}};
  await c.query('begin');
  try {
   await rejectedOpening(()=>open(openingId,openingRows,false),/confirm actual balances/);
   await rejectedOpening(()=>open(openingId,[...openingRows,{kind:'bank',label:'synthetic bank a',amount:'1'}]),/unique cash or bank/);
   await rejectedOpening(()=>open(openingId,[{kind:'cash',label:'Cash drawer',amount:'1.001'}]),/two decimals/);
   await rejectedOpening(()=>open(openingId,[{kind:'bank',label:'Bank only',amount:'100'}]),/Include the actual cash/);
   await rejectedOpening(()=>open(openingId,[{kind:'cash',label:'Cash drawer',amount:'100000000.00'}]),/canonical accounting limit/);
   await c.query('reset role');await c.query("update restaurant_members set role='manager' where restaurant_id=$1 and user_id=$2",[ids.r,ids.owner]);await sign(c);
   await rejectedOpening(()=>open(),/current reporting-enabled property owner/);
   await c.query('reset role');await c.query("update restaurant_members set role='owner' where restaurant_id=$1 and user_id=$2",[ids.r,ids.owner]);await sign(c);
   await rejectedOpening(()=>open(openingId,openingRows,true,ids.p2,ids.r2),/membership|required|permission/i);
   await sign(c,ids.cashier);await rejectedOpening(()=>open(),/current reporting-enabled property owner/);await sign(c);
   const result=await open();
   assert.equal(result.posted_count,2);assert.equal(Number(result.cash_opening),1500.05);assert.equal(Number(result.bank_opening),8000.1);
   assert.equal(result.balanced_journal_posted,false);assert.equal(result.profit_verified,false);
   const replay=await open(openingId,[...openingRows].reverse());assert.equal(replay.replayed,true);assert.deepEqual(replay.posted_entries,result.posted_entries);
   await rejectedOpening(()=>open(openingId,[{...openingRows[0],amount:'1501'},...openingRows.slice(1)]),/already used/);
   await rejectedOpening(()=>open(randomUUID()),/already recorded/);
   await c.query('reset role');
   const saved=(await c.query("select kind,amount::text,method,account_note from bite_daily_book_entries where property_id=$1 order by method",[ids.p])).rows;
   assert.equal(saved.length,2);assert(saved.every(x=>x.kind==='opening'));assert(saved.some(x=>x.amount==='1500.05'&&x.method==='Cash'));
   assert(saved.some(x=>x.amount==='8000.10'&&x.method==='Bank Transfer'&&x.account_note==='Synthetic bank A'));
   assert.equal((await c.query("select count(*)::int n from orders where restaurant_id=$1",[ids.r])).rows[0].n,0);
  } finally {await c.query('rollback');await sign(c);}
  await c.query('begin');
  try {
   await c.query('reset role');
   await c.query("insert into bite_daily_book_entries(property_id,entry_date,kind,category,description,amount,method,created_by) values($1,$2,'income','Other income','Synthetic existing business record',50,'Cash',$3)",[ids.p,dates.day,ids.owner]);
   await sign(c);await rejectedOpening(()=>open(),/Existing financial records require a reconciled historical cutover/);
   await c.query('reset role');assert.equal((await c.query("select count(*)::int n from bite_daily_book_entries where property_id=$1 and kind='opening'",[ids.p])).rows[0].n,0);
  } finally {await c.query('rollback');await sign(c);}
  for(const historicalScope of ['property_id','restaurant_id']){
   await c.query('begin');
   try{
    await c.query('reset role');if(historicalScope==='property_id')await c.query("insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,created_by) values($1,'room',$2,$3::date-2,$3::date-1,'Synthetic cutover','Fixture room',100,$4)",[randomUUID(),ids.p,dates.day,ids.owner]);else await c.query("insert into public.bite_owner_historical_entries(request_id,entry_kind,restaurant_id,record_date,customer_name,amount,visit_type,items,created_by) values($1,'pos',$2,$3::date-1,'Synthetic cutover',100,'takeaway','[{\"name\":\"Fixture\",\"quantity\":1,\"unit_price\":100}]'::jsonb,$4)",[randomUUID(),ids.r,dates.day,ids.owner]);await sign(c);
    await rejectedOpening(()=>open(),/Existing financial records require a reconciled historical cutover/);
    await c.query('reset role');assert.equal((await c.query("select count(*)::int n from bite_daily_book_entries where property_id=$1 and kind='opening'",[ids.p])).rows[0].n,0);
   } finally{await c.query('rollback');await sign(c);}
  }
  console.log('PASS initial operational cash/bank opening, explicit zero, atomic request, retry, permission and existing-business cutover guard');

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
  const monthEnd=new Date(dates.month+'T12:00:00Z');monthEnd.setUTCMonth(monthEnd.getUTCMonth()+1);monthEnd.setUTCDate(0);
  const endOfPrior=monthEnd.toISOString().slice(0,10);
  await c.query('begin');try{
  const priorBill=(await call('expense_save',{title:'Synthetic prior month expense',amount:'300',day:dates.month,category:'Other',workspace:'restaurant',supplierId:supplier,note:'Later payment',initialMethod:'unpaid'})).id;
  await call('expense_payment',{id:priorBill,amount:'100',day:dates.day,method:'cash',reference:'SYNTH-PRIOR-EXP-2'});
  evidence=await accountingReview(ids.p,ids.r,dates.month,endOfPrior);parts=components(evidence);
  assert.equal(parts.expense_bills_incurred,'30000');assert.equal(parts.selected_bills_paid_asof,'0');assert.equal(parts.selected_bills_due_asof,'30000');
  assert.equal(parts.legacy_restaurant_expense,'0');
  }finally{await c.query('rollback');await sign(c);}
  console.log('PASS period expense evidence: bill once, as-of payment, historical payable, no fabricated profit');
  console.log('PASS payable expense separates bill/receipt/cash and caps duplicate payments');
  // Disposable demo-data correction: independently created unpaid manual bill.
  const demoBill=(await call('expense_save',{title:'Synthetic mistaken expense',amount:'125.05',day:dates.yesterday,category:'Other',workspace:'restaurant',initialMethod:'unpaid'})).id;
  workspace=await ws();const demoExpense=workspace.expenses.find(x=>x.id===demoBill);
  assert.equal(workspace.expenseDeleteVersion,1);assert(workspace.expenseDeleteIds.includes(demoBill));assert(!workspace.expenseDeleteIds.includes(bill));
  const deletion={id:demoBill,expectedUpdated:demoExpense.updatedAt,reason:'Synthetic mistaken duplicate',reviewed:'on'};
  const deleteReq=randomUUID();
  await reject(()=>call('expense_delete',{...deletion,reviewed:'off'}),/Confirm deletion/);
  await reject(()=>call('expense_delete',{...deletion,expectedUpdated:'2000-01-01T00:00:00Z'}),/Expense changed/);
  await reject(()=>call('expense_delete',{...deletion,id:bill,expectedUpdated:expense.updatedAt}),/paid, linked, imported|Expense changed/);
  await sign(c,ids.manager);await reject(()=>call('expense_delete',deletion),/owner required|permission denied/i);
  await sign(c,ids.other);await reject(()=>call('expense_delete',deletion,randomUUID(),c,ids.p2,ids.r2),/not found|permission/i);
  await sign(c);
  const removed=await call('expense_delete',deletion,deleteReq);
  assert.equal(removed.deleted,true);assert.equal(removed.payment_changed,false);
  assert.deepEqual(await call('expense_delete',deletion,deleteReq),removed);
  await reject(()=>call('expense_delete',{...deletion,reason:'Changed reason'},deleteReq),/different details/);
  assert(!(await ws()).expenses.some(x=>x.id===demoBill));
  await c.query('reset role');
  const audit=(await c.query("select detail from public.bite_operation_audit where entity_id=$1 and action='owner_pro_expense_delete'",[demoBill])).rows;
  assert.equal(audit.length,1);assert.equal(audit[0].detail.before.amount,125.05);assert.equal(audit[0].detail.reason,'Synthetic mistaken duplicate');
  assert.equal((await c.query('select count(*)::int n from private.owner_expense_allocations where bill_id=$1',[demoBill])).rows[0].n,0);
  await sign(c);
  console.log('PASS owner-only audited unpaid expense deletion, exact retry, stale and paid denial, tenant isolation');
  // Disposable manual cashbook corrections: both canonical source tables.
  const hotelManual=randomUUID(),restaurantManual=randomUUID();
  await c.query('reset role');
  await c.query("insert into bite_daily_book_entries(id,property_id,entry_date,kind,category,description,amount,method,created_by) values($1,$2,$3,'income','Synthetic','Mistaken hotel entry',123.05,'Cash',$4)",[hotelManual,ids.p,dates.yesterday,ids.owner]);
  await c.query("insert into restaurant_cashbook_manual_entries(id,restaurant_id,entry_date,direction,category,description,amount,payment_method,created_by) values($1,$2,$3,'out','Synthetic','Mistaken restaurant entry',234.05,'Cash',$4)",[restaurantManual,ids.r,dates.yesterday,ids.owner]);
  await sign(c);
  for(const [source,manualId,ledgerId] of [['hotel',hotelManual,'daybook:'+hotelManual],['restaurant',restaurantManual,'cashbook:'+restaurantManual]]){
   let state=await ws(),entry=state.manualCorrectionRows.find(x=>x.ledgerId===ledgerId);
   assert.equal(state.manualCorrectionVersion,1);assert(entry);assert.equal(entry.source,source);
   const edit={id:manualId,source,expectedVersion:entry.version,reviewed:'on',reason:'Synthetic corrected cashbook',day:dates.yesterday,amount:'345.09',category:'Synthetic review',description:'Reviewed manual entry',method:'Bank Transfer',accountNote:source==='hotel'?'Synthetic account':''};
   await reject(()=>call('manual_cashbook_edit',{...edit,reviewed:'off'}),/Confirm the manual/);
   await reject(()=>call('manual_cashbook_edit',{...edit,amount:'1.001'}),/valid amount/);
   await sign(c,ids.manager);await reject(()=>call('manual_cashbook_edit',edit),/owner required|permission denied/i);
   await sign(c,ids.other);await reject(()=>call('manual_cashbook_edit',edit,randomUUID(),c,ids.p2,ids.r2),/not found|permission|owner required/i);
   await sign(c);
   const editReq=randomUUID(),changed=await call('manual_cashbook_edit',edit,editReq);
   assert.equal(changed.ledger_changed,true);assert.equal(changed.payment_changed,false);
   assert.deepEqual(await call('manual_cashbook_edit',edit,editReq),changed);
   state=await ws();entry=state.manualCorrectionRows.find(x=>x.ledgerId===ledgerId);assert.equal(entry.amountPaise,34509);assert.equal(state.ledger.find(x=>x.id===ledgerId).amountPaise,34509);
   await reject(()=>call('manual_cashbook_edit',edit),/entry changed/);
   const deletion={id:manualId,source,expectedVersion:entry.version,reviewed:'on',reason:'Synthetic duplicate entry'};
   await c.query('reset role');
   await c.query("insert into restaurant_cashbook_closings(restaurant_id,close_date,opening_cash,cash_in,cash_out,expected_cash,counted_cash,difference,closed_by)values($1,$2,0,0,0,0,0,0,$3)",[ids.r,dates.yesterday,ids.owner]);
   await sign(c);
   assert(!(await ws()).manualCorrectionRows.some(x=>x.id===manualId));
   await reject(()=>call('manual_cashbook_delete',deletion),/open, valid business day|locked/);
   await c.query('reset role');await c.query("delete from restaurant_cashbook_closings where restaurant_id=$1 and close_date=$2",[ids.r,dates.yesterday]);await sign(c);
   const deleteReq=randomUUID(),voided=await call('manual_cashbook_delete',deletion,deleteReq);
   assert.equal(voided.ledger_changed,true);assert.equal(voided.payment_changed,false);assert.deepEqual(await call('manual_cashbook_delete',deletion,deleteReq),voided);
   assert(!(await ws()).ledger.some(x=>x.id===ledgerId));
   await c.query('reset role');const original=(await c.query("select action,detail from bite_operation_audit where entity_id=$1 and action in('owner_pro_manual_cashbook_edit','owner_pro_manual_cashbook_delete') order by created_at",[manualId])).rows;
   assert.equal(original.length,2);assert(original.some(x=>x.action==='owner_pro_manual_cashbook_edit'&&Number(x.detail.before.amount)!==345.09));assert(original.some(x=>x.action==='owner_pro_manual_cashbook_delete'&&Number(x.detail.before.amount)===345.09));await sign(c);
  }
  console.log('PASS both manual cashbook sources: audited edit/delete, canonical ledger recalculation, closed-day/tenant/stale rejection and exact retry');
  // Disposable recorded-payment correction, rolled back to preserve the other fixtures.
  await c.query('begin');
  try{
   const deny=async(fn,pattern)=>{await c.query('savepoint payment_deny');try{await assert.rejects(fn,pattern);}finally{await c.query('rollback to savepoint payment_deny');await c.query('release savepoint payment_deny');}};
   for(const dept of ['restaurant','hotel']){
    const correctedBill=(await call('expense_save',{title:'Synthetic erroneous payment '+dept,amount:'200',day:dates.yesterday,category:'Other',workspace:dept,supplierId:dept==='restaurant'?supplier:'',initialMethod:'unpaid'})).id;
    const payReq=randomUUID(),old=(await call('expense_payment',{id:correctedBill,amount:'50',day:dates.yesterday,method:'cash',reference:'Synthetic incorrect payment'},payReq)).paymentId;
    let current=await ws(),row=current.expensePaymentCorrectionRows.find(x=>x.id===old);
    assert.equal(current.expensePaymentCorrectionVersion,1);assert(row);
    const beforeDue=current.expenses.find(x=>x.id===correctedBill);assert.equal(beforeDue.payments[0].amountPaise,5000);
    const edit={id:correctedBill,paymentId:old,correctionKind:'edit',expectedVersion:row.version,reason:'Synthetic incorrect recorded payment',reviewed:'on',mistakenRecord:'on',day:dates.yesterday,amount:'35.05',method:'bank',reference:'Actual synthetic payment'};
    await deny(()=>call('expense_payment_correct',{...edit,mistakenRecord:'off'}),/incorrectly recorded/);
    await deny(()=>call('expense_payment_correct',{...edit,amount:'201'}),/exceeds remaining/);
    await deny(()=>call('expense_payment_correct',{...edit,expectedVersion:'stale'}),/Payment changed/);
    await sign(c,ids.manager);await deny(()=>call('expense_payment_correct',edit),/owner required|permission denied/i);await sign(c);
    await c.query('reset role');
    await c.query("insert into restaurant_cashbook_closings(restaurant_id,close_date,opening_cash,cash_in,cash_out,expected_cash,counted_cash,difference,closed_by)values($1,$2,0,0,0,0,0,0,$3)",[ids.r,dates.yesterday,ids.owner]);await sign(c);
    await deny(()=>call('expense_payment_correct',edit),/open business days|locked/);
    await c.query('reset role');await c.query("delete from restaurant_cashbook_closings where restaurant_id=$1 and close_date=$2",[ids.r,dates.yesterday]);await sign(c);
    const correctionReq=randomUUID(),corrected=await call('expense_payment_correct',edit,correctionReq);
    assert.equal(corrected.original_retained,true);assert.equal(corrected.payment_changed,false);assert(corrected.replacementPaymentId);assert.notEqual(corrected.replacementPaymentId,old);
    assert.deepEqual(await call('expense_payment_correct',edit,correctionReq),corrected);
    current=await ws();const updated=current.expenses.find(x=>x.id===correctedBill);assert.equal(updated.payments.length,1);assert.equal(updated.payments[0].amountPaise,3505);assert.equal(updated.payments[0].method,'bank');
    assert(!current.expensePaymentCorrectionRows.some(x=>x.id===old));row=current.expensePaymentCorrectionRows.find(x=>x.id===corrected.replacementPaymentId);assert(row);
    // A retry of the original recording cannot recreate an already corrected source.
    assert.equal((await call('expense_payment',{id:correctedBill,amount:'50',day:dates.yesterday,method:'cash',reference:'Synthetic incorrect payment'},payReq)).paymentId,old);
    const remove={id:correctedBill,paymentId:row.id,correctionKind:'void',expectedVersion:row.version,reason:'Synthetic duplicate paid record',reviewed:'on',mistakenRecord:'on'};
    const voidReq=randomUUID(),voided=await call('expense_payment_correct',remove,voidReq);assert.equal(voided.replacementPaymentId,null);assert.deepEqual(await call('expense_payment_correct',remove,voidReq),voided);
    assert.equal((await ws()).expenses.find(x=>x.id===correctedBill).payments.length,0);
    await c.query('reset role');const audit=(await c.query("select before_record,after_record,replacement_allocation_id from private.owner_expense_payment_corrections where bill_id=$1 order by created_at",[correctedBill])).rows;
    assert.equal(audit.length,2);assert(audit.some(x=>Number(x.before_record.allocation.amount)===50&&Number(x.after_record.allocation.amount)===35.05));
    assert(audit.some(x=>Number(x.before_record.allocation.amount)===35.05&&x.after_record===null));
    assert.equal((await c.query('select count(*)::int n from private.owner_expense_allocations where bill_id=$1',[correctedBill])).rows[0].n,0);
    for(const a of audit){const sid=a.before_record.source.id;const table=dept==='restaurant'?'restaurant_expenses':'bite_property_expenses';assert.equal((await c.query('select count(*)::int n from public.'+table+' where id=$1',[sid])).rows[0].n,0);}
    await sign(c);
   }
   console.log('PASS recorded expense payment correction for both source tables; retained originals, actual payable recalculation, stale/permission/closing/overpayment denial and replay');
  }finally{await c.query('rollback');await sign(c);}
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
  // P117: the actual customer request and Owner decision must retain cooked stock consumption.
  await c.query('begin');try{
   for(const file of ['supabase/20261107155000_customer_order_requests.sql','supabase/20261108071820_bite_owner_only_cancellation_decisions.sql','supabase/migrations/20261109164846_bite_customer_order_null_ownership_guard.sql']){
    await c.query(fs.readFileSync(path.join(root,file),'utf8'));
   }
   const cancelled=randomUUID(),customer=randomUUID();
   await c.query('insert into auth.users(id)values($1)',[customer]);
   await c.query("insert into orders(id,restaurant_id,order_code,channel,amount,status,created_by,customer_id)values($1,$2,$3,'Own Platform',400,'Preparing',$4,$5)",[cancelled,ids.r,'SYNTH-CANCEL-'+cancelled.slice(0,8),ids.owner,customer]);
   await c.query("insert into order_items(order_id,item_name,quantity,unit_price,line_total,menu_item_id)values($1,'Synthetic cooked dish',2,200,400,$2)",[cancelled,menu]);
   await sign(c);const before=(await ws()).stock[0].quantity;
   const applied=await hook(cancelled);assert.equal(applied.status,'applied');
   assert.equal((await ws()).stock[0].quantity,before-1);
   await c.query('reset role');
   const movementsBefore=(await c.query('select count(*)::int n from public.restaurant_stock_movements where owner_recipe_use_id=$1',[applied.id])).rows[0].n;
   assert(movementsBefore>0);
   await sign(c,customer);
   const request=(await c.query("select public.create_customer_order_request($1,'cancel_request','Please cancel this order') as id",[cancelled])).rows[0].id;
   const approve=()=>c.query("select public.respond_customer_order_request($1,'Approved','Order cancelled after cooking') as approved",[request]);
   await sign(c,ids.manager);
   await c.query('savepoint cancel_decision');
   await assert.rejects(approve,/Only the restaurant Owner/);
   await c.query('rollback to savepoint cancel_decision');
   await sign(c);
   assert.equal((await approve()).rows[0].approved,true);
   await c.query('savepoint cancel_replay');
   await assert.rejects(approve,/already been handled/);
   await c.query('rollback to savepoint cancel_replay');
   await c.query('reset role');
   const decision=(await c.query('select o.status as order_status,r.status as decision,r.responded_by from orders o join restaurant_customer_order_requests r on r.order_id=o.id where r.id=$1',[request])).rows[0];
   assert.deepEqual(decision,{order_status:'Cancelled',decision:'Approved',responded_by:ids.owner});
   await sign(c);await c.query('savepoint cancelled_retry');
   try{await reject(()=>hook(cancelled),/Eligible order required/);}finally{await c.query('rollback to savepoint cancelled_retry');await c.query('release savepoint cancelled_retry');}
   assert.equal((await ws()).stock[0].quantity,before-1,'cooked consumption must not be blindly reversed');
   await c.query('reset role');
   assert.equal((await c.query('select count(*)::int n from public.restaurant_stock_movements where owner_recipe_use_id=$1',[applied.id])).rows[0].n,movementsBefore);
   assert.equal((await c.query('select status from private.owner_recipe_uses where id=$1',[applied.id])).rows[0].status,'applied');
  }finally{await c.query('rollback');await sign(c);}
  console.log('PASS P117: customer cancellation and Owner approval after cooking preserve the single recipe deduction; manager approval and decision replay denied');
  await c.query('reset role');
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
  // Stress P123: overlapping pending requests may coexist, but only one approval
  // may become effective. Savepoint keeps expected failures isolated.
  await c.query('begin');try{
   const deny=async(fn,pattern)=>{await c.query('savepoint leave_deny');try{await assert.rejects(fn,pattern);}finally{await c.query('rollback to savepoint leave_deny');await c.query('release savepoint leave_deny');}};
   const staffId=(await call('staff_save',{name:'Synthetic Leave Overlap',role:'Chef',joined:dates.month,salary:'1000',note:'Isolated overlap test'})).id;
   const payload={staffId,from:dates.day,to:dates.day,type:'Unpaid',reason:'Synthetic requested leave'};
   const first=(await call('leave_save',payload)).id,second=(await call('leave_save',{...payload,reason:'Second overlapping request'})).id;
   const firstRow=(await ws()).leaves.find(x=>x.id===first),secondRow=(await ws()).leaves.find(x=>x.id===second);
   await call('leave_review',{id:first,decision:'Approved',note:'Review first request',expectedUpdated:firstRow.updatedAt});
   await deny(()=>call('leave_review',{id:second,decision:'Approved',note:'Review overlapping request',expectedUpdated:secondRow.updatedAt}),/overlap/i);
   await deny(()=>call('leave_save',payload),/overlap/i);
   const rows=(await ws()).leaves.filter(x=>x.staffId===staffId);
   assert.equal(rows.filter(x=>x.status==='Approved').length,1);
   assert.equal(rows.find(x=>x.id===second).status,'Pending');
  }finally{await c.query('rollback');await sign(c);}
  console.log('PASS P123 overlapping leave approval and new request denied; one effective approved leave');
  // Stress P122: an employment record may become inactive without deleting
  // existing attendance or approved salary. Login membership revocation is a
  // distinct access-control operation, not implied by an employee row status.
  await c.query('begin');try{
   const before=(await ws()),oldAttendance=before.attendance.filter(x=>x.staffId===employee),oldPayroll=before.payrolls.find(x=>x.month===month);
   assert(oldPayroll&&oldPayroll.status==='approved');
   await call('staff_status',{id:employee,active:false,reason:'Synthetic employee departed',note:'Synthetic employee departed'});
   const inactive=await ws();assert.equal(inactive.staff.find(x=>x.id===employee).active,false);
   assert.deepEqual(inactive.attendance.filter(x=>x.staffId===employee),oldAttendance);
   assert.deepEqual(inactive.payrolls.find(x=>x.month===month),oldPayroll);
   await call('salary_payment',{...salary,amount:'400',reference:'SYNTH-FINAL-DUE'});
   const final=(await ws()).payrolls.find(x=>x.month===month);
   assert.equal(final.payments.filter(x=>x.staffId===employee).reduce((n,x)=>n+x.amountPaise,0),100000);
  }finally{await c.query('rollback');await sign(c);}
  console.log('PASS P122 inactive employment preserves approved salary/attendance and permits remaining due settlement; membership revocation separate');

  // Isolated salary/advance correction; roll back all changes to shared fixtures.
  await c.query('begin');
  try{
   const deny=async(fn,pattern)=>{await c.query('savepoint staff_payment_deny');try{await assert.rejects(fn,pattern);}finally{await c.query('rollback to savepoint staff_payment_deny');await c.query('release savepoint staff_payment_deny');}};
   // Read the internal business-day helper as the disposable fixture administrator, not the app client.
   await c.query('reset role');
   const businessDay=(await c.query("select private.owner_ops_business_day(now())::text d")).rows[0].d;
   await sign(c);
   const freshStaff=(await call('staff_save',{name:'Synthetic Advance Correction',role:'Chef',joined:businessDay,salary:'1000',note:'Isolated test'})).id;
   const advanceReq=randomUUID(),advanceArgs={id:freshStaff,month:businessDay.slice(0,7),amount:'100',day:businessDay,method:'cash',reference:'SYNTH ADVANCE'};
   // P119 original advance replay, separate from subsequent correction replay.
   const originalAdvance=await call('staff_advance',advanceArgs,advanceReq);
   assert.equal(originalAdvance.id,advanceReq);
   assert.deepEqual(await call('staff_advance',advanceArgs,advanceReq),originalAdvance);
   await deny(()=>call('staff_advance',{...advanceArgs,amount:'101'},advanceReq),/different details/i);
   const replayState=await ws();
   const originalAdvances=replayState.advances.filter(x=>x.staffId===freshStaff);
   assert.equal(originalAdvances.length,1);assert.equal(originalAdvances[0].id,advanceReq);
   assert.equal(originalAdvances[0].amountPaise,10000);
   const advanceLedger=replayState.ledger.filter(x=>x.ref===advanceReq&&x.source==='payroll');
   assert.equal(advanceLedger.length,1);assert.equal(advanceLedger[0].amountPaise,10000);
   assert.equal(advanceLedger[0].direction,'out');
   console.log('PASS P119 original staff advance exact replay, changed request denied, one 100 INR advance and one payroll outflow');
   // Salary payment may have a calendar date ahead of the 11AM business date
   // on an early runner; normalize only the isolated fixture, preserving the
   // original approved payment identity. This is not production modification.
   if(dates.day>businessDay){await c.query('reset role');await c.query('update public.restaurant_employee_payments set payment_date=$1 where id=$2',[businessDay,salaryReq]);await sign(c);}
   for(const [paymentId,kind,amount] of [[salaryReq,'Salary','400.05'],[advanceReq,'Advance','80.05']]){
    let state=await ws(),row=state.staffPaymentCorrectionRows.find(x=>x.id===paymentId);assert.equal(state.staffPaymentCorrectionVersion,1);assert(row);assert.equal(row.kind,kind);
    const edit={id:paymentId,correctionKind:'edit',expectedVersion:row.version,reviewed:'on',mistakenRecord:'on',reason:'Synthetic incorrect staff payment',day:businessDay,amount,method:'bank',reference:'Synthetic corrected staff payment'};
    await deny(()=>call('staff_payment_correct',{...edit,mistakenRecord:'off'}),/Confirm an incorrect/);
    await deny(()=>call('staff_payment_correct',{...edit,expectedVersion:'stale'}),/Staff payment changed/);
    await sign(c,ids.manager);await deny(()=>call('staff_payment_correct',edit),/owner required|permission denied/i);await sign(c);
    if(kind==='Salary')await deny(()=>call('staff_payment_correct',{...edit,amount:'1001'}),/balance|due/i);
    const request=randomUUID(),corrected=await call('staff_payment_correct',edit,request);
    assert.equal(corrected.original_retained,true);assert.equal(corrected.payment_changed,false);assert.equal(corrected.replacementId,request);
    assert.deepEqual(await call('staff_payment_correct',edit,request),corrected);
    state=await ws();row=state.staffPaymentCorrectionRows.find(x=>x.id===request);assert(row);assert.equal(row.amountPaise,Math.round(Number(amount)*100));assert(!state.staffPaymentCorrectionRows.some(x=>x.id===paymentId));
    const remove={id:request,correctionKind:'void',expectedVersion:row.version,reviewed:'on',mistakenRecord:'on',reason:'Synthetic mistaken duplicate'};
    const voidRequest=randomUUID(),voided=await call('staff_payment_correct',remove,voidRequest);
    assert.equal(voided.replacementId,null);assert.deepEqual(await call('staff_payment_correct',remove,voidRequest),voided);
    assert(!(await ws()).staffPaymentCorrectionRows.some(x=>x.id===request));
    await c.query('reset role');
    const retained=(await c.query('select before_record,after_record from private.owner_staff_payment_corrections where original_payment_id in($1,$2)',[paymentId,request])).rows;
    assert.equal(retained.length,2);assert(retained.some(x=>x.after_record&&Number(x.after_record.amount)===Number(amount)));assert(retained.some(x=>x.after_record===null));
    assert.equal((await c.query('select count(*)::int n from public.restaurant_employee_payments where id in($1,$2)',[paymentId,request])).rows[0].n,0);
    await sign(c);
   }
   console.log('PASS mistaken professional salary and unallocated advance correction, canonical cap, original archive, no actual transfer, stale/role and exact retry');
  }finally{await c.query('rollback');await sign(c);}
  // P119: isolate two completed salary months in the second synthetic outlet.
  // Roll back every record; no provider transfer or production database access.
  await c.query('begin');
  try {
   await c.query('reset role');
   const months=(await c.query("select (date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '2 months')::date::text first_day,(date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '1 month')::date::text second_day")).rows[0];
   const firstMonth=months.first_day.slice(0,7),secondMonth=months.second_day.slice(0,7);
   await sign(c,ids.other);
   const command=(action,payload,request=randomUUID())=>call(action,payload,request,c,ids.p2,ids.r2);
   const worker=(await command('staff_save',{name:'Synthetic P119 deduction',role:'Chef',joined:months.first_day,salary:'1000',note:'Disposable replay fixture'})).id;
   const advanceRequest=randomUUID(),advance={id:worker,month:firstMonth,day:months.first_day,amount:'100',method:'cash',reference:'P119-SYNTH-ADVANCE'};
   const original=await command('staff_advance',advance,advanceRequest);
   assert.equal(original.id,advanceRequest);
   assert.deepEqual(await command('staff_advance',advance,advanceRequest),original);
   for(const month of [firstMonth,secondMonth]){
    await command('payroll_prepare',{month});
    await command('payroll_line',{staffId:worker,month,earned:'1000',bonus:'0',deduction:'0',note:'Synthetic salary deduction review'});
    const approvalRequest=randomUUID(),approval={month,confirmed:'on'};
    const approved=await command('payroll_approve',approval,approvalRequest);
    assert.deepEqual(await command('payroll_approve',approval,approvalRequest),approved);
   }
   await c.query('reset role');
   const payments=(await c.query("select id,amount::text from public.restaurant_employee_payments where restaurant_id=$1 and employee_id=$2 and payment_type='Advance'",[ids.r2,worker])).rows;
   assert.equal(payments.length,1);assert.equal(payments[0].id,advanceRequest);assert.equal(Number(payments[0].amount),100);
   const closings=(await c.query('select period_month::text,advance_applied::text,due_at_close::text from public.restaurant_employee_salary_closings where restaurant_id=$1 and employee_id=$2 and owner_recalled_at is null order by period_month',[ids.r2,worker])).rows;
   assert.deepEqual(closings.map(x=>[x.period_month,Number(x.advance_applied),Number(x.due_at_close)]),[[months.first_day,100,900],[months.second_day,0,1000]]);
   const ledger=(await c.query("select amount_paise::text,direction from private.owner_ops_ledger($1,$2::date,$2::date) where ref=$3 and source='payroll'",[ids.p2,months.first_day,advanceRequest])).rows;
   assert.deepEqual(ledger,[{amount_paise:'10000',direction:'out'}]);
   console.log('PASS P119 original advance and approval replay: one payout, one 100 INR deduction, next month zero deduction, one cash outflow');
  }finally{await c.query('rollback');await sign(c);}
  const cust=(await call('customer_save',{name:'Synthetic Customer',note:'Opening debt fixture',opening:'100',day:dates.day})).id;
  const custReq=randomUUID();await call('customer_receipt',{id:cust,amount:'30',day:dates.day,method:'cash',reference:'SYNTH-CUST-1'},custReq);await call('customer_receipt',{id:cust,amount:'30',day:dates.day,method:'cash',reference:'SYNTH-CUST-1'},custReq);assert.equal((await ws()).customers[0].balancePaise,7000);
  await require('./owner_pro_workflow_boundaries.cjs')({db:c,call,workspace:ws,dates,stock,supplierPayment:pay,customer:cust});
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
  await c.query('begin');try{await c.query('reset role');
  await c.query("update order_financials set provider_fee_actual=12.34,tax_amount=45 where order_id=$1",[online]);
  await sign(c);onlineEvidence=extra(await accountingReview());
  assert.equal(onlineEvidence.online_provider_fee.amount_paise,'1234');
  assert.equal(onlineEvidence.online_recorded_tax.amount_paise,'4500');
  assert.equal((await accountingReview()).supplemental_evidence.profit_verified,false);
  }finally{await c.query('rollback');await sign(c);}
  console.log('PASS recorded online tax/commission/actual fees and settlement evidence separated; unknown not zero');
  console.log('PASS online food value excludes delivery/platform payment and keeps provider receipts separate');
  await sign(c,ids.cashier);for(const table of ['order_financials','restaurant_settlements','restaurant_suppliers','restaurant_supplier_payments'])assert.equal((await c.query(`select count(*)::int n from public.${table} where restaurant_id=$1`,[ids.r])).rows[0].n,0,'cashier direct finance denied: '+table);
  await sign(c,ids.manager);for(const table of ['order_financials','restaurant_settlements','restaurant_supplier_payments'])assert.equal((await c.query(`select count(*)::int n from public.${table} where restaurant_id=$1`,[ids.r])).rows[0].n,0,'inventory-only manager finance denied: '+table);
  assert((await c.query('select count(*)::int n from restaurant_suppliers where restaurant_id=$1',[ids.r])).rows[0].n>0,'inventory manager retains supplier directory');
  await c.query('reset role');await c.query("select set_config('fixture.admin','true',false)");await sign(c);assert.equal((await c.query('select count(*)::int n from order_financials where restaurant_id=$1',[ids.r])).rows[0].n,1,'platform admin finance access retained');await c.query("select set_config('fixture.admin','false',false)");
  await c.query('reset role');await c.query("insert into restaurant_members(restaurant_id,user_id,role)values($1,$2,'manager')",[ids.r,ids.other]);await sign(c,ids.other);assert.equal((await c.query('select count(*)::int n from order_financials where restaurant_id=$1',[ids.r])).rows[0].n,1,'independent legacy restaurant membership is deliberately preserved');await sign(c);
  console.log('PASS direct SELECT finance boundaries for cashier/inventory manager; Admin and independent legacy membership preserved');
  // P130: keep one authenticated manager connection open while the independent
  // fixture administrator revokes its membership. Do not refresh its JWT.
  const openManager=await connect();
  try{
   await sign(openManager,ids.manager);
   const managerRead=async()=>(await openManager.query('select public.owner_operations_workspace($1,$2,$3::date,$4::date,$4::date,$4::date,$5::date) result',[ids.p,ids.r,dates.month,dates.day,dates.month])).rows[0].result;
   const visible=await managerRead();assert.equal(visible.rights.inventory,true);assert.equal(visible.rights.finance,false);
   const claimBefore=(await openManager.query("select current_setting('request.jwt.claim.sub',true) sub")).rows[0].sub;
   await c.query('reset role');
   await c.query('update public.bite_property_members set active=false where property_id=$1 and user_id=$2',[ids.p,ids.manager]);
   try{
    await reject(managerRead,/Active property membership required/i);
    await reject(()=>call('stock_save',{name:'Denied stale manager',category:'Pantry',unit:'kg',min:'0',rate:'0',opening:'0',day:dates.day},randomUUID(),openManager),/membership|required|permission/i);
    assert.equal((await openManager.query("select current_setting('request.jwt.claim.sub',true) sub")).rows[0].sub,claimBefore);
    assert.equal((await c.query("select count(*)::int n from public.restaurant_inventory_items where restaurant_id=$1 and name='Denied stale manager'",[ids.r])).rows[0].n,0);
   }finally{await c.query('update public.bite_property_members set active=true where property_id=$1 and user_id=$2',[ids.p,ids.manager]);}
   assert.equal((await managerRead()).rights.inventory,true);
  }finally{await openManager.end();await sign(c);}
  console.log('PASS P130 same authenticated manager connection rejects next workspace read and stock mutation after membership revocation; no new stock row');

  workspace=await ws();let snap=workspace.cashSnapshots[dates.day];const cash=workspace.ledger.filter(x=>x.day===dates.day&&x.method==='cash'&&!x.depositApplied).reduce((n,x)=>n+(x.direction==='in'?1:x.direction==='out'?-1:0)*x.amountPaise,0);const openingCash=5000,expected=openingCash*100+cash;
  await reject(()=>call('cash_close',{day:dates.day,opening:String(openingCash),countedPaise:expected,expectedPaise:expected,sourceHash:'stale',reviewed:'on',note:'Closing check'}),/changed/);
  const closeReq=randomUUID(),close={day:dates.day,opening:String(openingCash),countedPaise:expected,expectedPaise:expected,sourceHash:snap.sourceHash,reviewed:'on',note:'Count and source reviewed'};
  const closingCount=(await ws()).cashClosings.length;
  await reject(()=>call('cash_close',{...close,countedPaise:expected+100,note:''}),/reason|variance|difference|note/i);
  assert.equal((await ws()).cashClosings.length,closingCount);
  console.log('PASS workflow L018');
  await call('cash_close',close,closeReq);await call('cash_close',close,closeReq);assert.equal((await ws()).cashClosings.length,1);
  await reject(()=>call('customer_receipt',{id:cust,amount:'10',day:dates.day,method:'cash',reference:'AFTER-CLOSE'}),/locked/);
  const originalClosing=(await ws()).cashClosings.find(x=>x.status==='closed');const reopenReq=randomUUID();await call('cash_reopen',{id:originalClosing.id,reason:'Reopen to record missed receipt'},reopenReq);await call('cash_reopen',{id:originalClosing.id,reason:'Reopen to record missed receipt'},reopenReq);
  await call('customer_receipt',{id:cust,amount:'10',day:dates.day,method:'cash',reference:'AFTER-REOPEN'});
  workspace=await ws();snap=workspace.cashSnapshots[dates.day];await call('cash_close',{...close,sourceHash:snap.sourceHash,countedPaise:expected+1000,expectedPaise:expected+1000});
  workspace=await ws();assert.equal(workspace.cashClosings.length,2);assert.equal(workspace.cashClosings.filter(x=>x.status==='closed').length,1);assert.equal(workspace.cashClosings.find(x=>x.id===originalClosing.id).countedPaise,originalClosing.countedPaise,'original snapshot retained');
  await c.query('reset role');await c.query('insert into restaurant_cashbook_closings(restaurant_id,close_date,opening_cash,cash_in,cash_out,expected_cash,counted_cash,difference,closed_by)values($1,$2,0,0,0,0,0,0,$3)',[ids.r,dates.yesterday,ids.owner]);await sign(c);
  const legacyDay=(await c.query('select owner_operations_workspace($1,$2,$3::date,$4::date,$5::date,$4::date,$3::date)r',[ids.p,ids.r,dates.month,dates.day,dates.yesterday])).rows[0].r;assert.equal(legacyDay.legacyCashLocks.length,1);assert.equal(legacyDay.legacyCashLocks[0].source,'Restaurant cashbook');
  await reject(()=>call('cash_close',{...close,day:dates.yesterday}),/Legacy day closing is locked/);
  // Read-only historical date-basis regression, separate from live occupancy and postings.
  await c.query('begin');try{
   await c.query('reset role');
   await c.query("insert into bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,received_amount,created_by) values($1,'room',$2,$3,$4,'Synthetic history','Synthetic R',100,50,$5)",[randomUUID(),ids.p,dates.yesterday,dates.day,ids.owner]);
   await c.query("insert into bite_owner_historical_entries(request_id,entry_kind,restaurant_id,record_date,customer_name,amount,received_amount,received_date,payment_method,visit_type,items,created_by) values($1,'pos',$2,$3,'Synthetic history',75,75,$4,'UPI','takeaway',$5,$6)",[randomUUID(),ids.r,dates.yesterday,dates.day,JSON.stringify([{name:'Synthetic item',quantity:1,unit_price:75}]),ids.owner]);
   await sign(c);
   const readiness=(await accountingReview(ids.p,ids.r,dates.yesterday,dates.day)).monthly_preparation;
   assert.equal(readiness.history_room_bills,1);assert.equal(readiness.history_pos_bills,1);
   assert.equal(readiness.history_dated_receipts,1);assert.equal(readiness.history_undated_receipts,1);
   assert.equal(readiness.history_room_billed_paise,'10000');assert.equal(readiness.history_pos_billed_paise,'7500');
   assert.equal(readiness.history_dated_received_paise,'7500');assert.equal(readiness.history_undated_received_paise,'5000');
   const service=(await accountingReview(ids.p,ids.r,dates.yesterday,dates.yesterday)).monthly_preparation;
   assert.equal(service.history_room_billed_paise,'10000');assert.equal(service.history_pos_billed_paise,'7500');assert.equal(service.history_dated_received_paise,'0');assert.equal(service.history_undated_received_paise,'5000');
   const receipt=(await accountingReview(ids.p,ids.r,dates.day,dates.day)).monthly_preparation;
   assert.equal(receipt.history_room_billed_paise,'0');assert.equal(receipt.history_pos_billed_paise,'0');assert.equal(receipt.history_dated_received_paise,'7500');assert.equal(receipt.history_undated_received_paise,'0');
   assert.equal(readiness.final_close_available,false);assert.equal(readiness.historical_postings_verified,false);
   assert.equal((await accountingReview(ids.p,ids.r,dates.day,dates.day)).monthly_preparation.history_pos_bills,0);
   assert.equal((await accountingReview(ids.p,ids.r,dates.day,dates.day)).monthly_preparation.history_dated_receipts,1);
  }finally{await c.query('rollback');await sign(c);}
  console.log('PASS P111/P125 historical register bill and receipt dates AND exact amount bases remain independent in read-only accounting review');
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

  // Historical unpaid bill import: isolated fixture only, canonical expense rows.
  await c.query('reset role');
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_historical_unpaid_expenses_candidate.sql'),'utf8'));
  await sign(c);
  const readyResult=(await c.query('select public.owner_historical_unpaid_expenses_ready($1,$2) result',[ids.p,ids.r])).rows[0].result;assert.equal(readyResult.ready,true);assert.equal(readyResult.unpaid_only,true);
  const source='synthetic-2020',historicDate='2020-01-10',batch=randomUUID();
  const billRow=(ref,amount='25.05',date=historicDate)=>({source_ref:ref,expense_date:date,department:'restaurant',category:'Other',description:'Synthetic historical service',expense_amount:amount,paid_amount:'0'});
  const importExpenses=async(rows,request=randomUUID(),confirm=true,property=ids.p,outlet=ids.r)=>(await c.query('select public.owner_historical_unpaid_expenses($1,$2,$3,$4,$5::jsonb,$6) result',[property,outlet,request,source,JSON.stringify(rows),confirm])).rows[0].result;
  const bills=[billRow('OLD-EXP-1'),billRow('OLD-EXP-2','30.10')];
  await reject(()=>importExpenses(bills,batch,false),/Confirm reviewed/);
  await reject(()=>importExpenses([{...bills[0],paid_amount:'1'}]),/unpaid expense/);
  const imported=await importExpenses(bills,batch);
  assert.equal(imported.count,2);assert.equal(Number(imported.billed),55.15);assert.equal(Number(imported.paid),0);assert.equal(imported.record_type,'canonical_unpaid_expenses');
  const replay=await importExpenses([...bills].reverse(),batch);assert.equal(replay.replayed,true);assert.deepEqual(replay.bill_ids,imported.bill_ids);
  await reject(()=>importExpenses([billRow('NEW-UNIQUE','88.88'),bills[0]]),/Original expense reference already used/);
  await reject(()=>importExpenses([billRow('NEW-AMBIGUOUS','25.05')]),/Possible existing expense/);
  await reject(()=>importExpenses([billRow('NEW-CONFLICT','70')],batch),/different details/);
  await sign(c,ids.manager);await reject(()=>importExpenses([billRow('MANAGER')]),/Owner financial permission/);
  await sign(c,ids.other);await reject(()=>importExpenses([billRow('WRONG-SCOPE')]),/membership|permission/);
  await sign(c);
  await reject(()=>importExpenses([billRow('WRONG-OUTLET')],randomUUID(),true,ids.p,ids.r2),/outside selected property/);
  await c.query('reset role');
  assert.equal((await c.query('select count(*)::int n from private.owner_expense_bills where property_id=$1 and bill_date=$2',[ids.p,historicDate])).rows[0].n,2);
  assert.equal((await c.query('select count(*)::int n from private.owner_expense_allocations where bill_id=any($1::uuid[])',[imported.bill_ids])).rows[0].n,0);
  assert.equal((await c.query('select count(*)::int n from public.restaurant_expenses where restaurant_id=$1 and expense_date=$2',[ids.r,historicDate])).rows[0].n,0);
  await c.query("insert into public.bite_property_shift_closings(property_id,shift_date,opening_cash,counted_cash,expected_cash,difference,snapshot,created_by,locked) values($1,'2020-01-11',0,0,0,0,'[]',$2,true)",[ids.p,ids.owner]);
  await sign(c);await reject(()=>importExpenses([billRow('LOCKED-OLD','12','2020-01-11')]),/Legacy day closing exists/);
  await c.query('reset role');
  summary.checks.push('historical unpaid bills: canonical atomic import, no cash, exact replay, source conflicts, scope and legacy lock');
  console.log('PASS canonical historical unpaid expense posting, atomic rejection, replay, and no cash movement');
  await c.query(fs.readFileSync(path.join(root,'supabase/historical_import_pause_candidate.sql'),'utf8'));
  await c.query(fs.readFileSync(path.join(root,'supabase/historical_import_pause_candidate.sql'),'utf8'));
  const pausePrivileges=(await c.query("select has_function_privilege('authenticated','public.owner_historical_unpaid_expenses(uuid,uuid,uuid,text,jsonb,boolean)','execute') as write_allowed,has_function_privilege('authenticated','public.owner_historical_unpaid_expenses_ready(uuid,uuid)','execute') as ready_allowed,has_function_privilege('authenticated','private.owner_historical_unpaid_expenses(uuid,uuid,uuid,text,jsonb,boolean)','execute') as private_write_allowed")).rows[0];
  assert.deepEqual(pausePrivileges,{write_allowed:false,ready_allowed:false,private_write_allowed:false});
  assert.equal((await c.query('select count(*)::int n from private.owner_expense_bills where id=any($1::uuid[])',[imported.bill_ids])).rows[0].n,2);
  await sign(c);await reject(()=>importExpenses([billRow('AFTER-PAUSE','99.01')]),/permission denied/);await c.query('reset role');
  summary.checks.push('historical release pause retains posted expense bills and revokes both direct private and public import execution');
  console.log('PASS unpaid expense posting paused without deleting canonical bills');


  // P120/P123 candidate, exercised only in this disposable operations database.
  // Install production's existing tenant trigger (fixture contains its exact body).
  await c.query('create schema if not exists extensions');
  await c.query('create trigger restaurant_employee_attendance_tenant_guard before insert or update on public.restaurant_employee_attendance for each row execute function public.guard_employee_record_tenant()');
  await c.query('create trigger restaurant_employee_leaves_tenant_guard before insert or update on public.restaurant_employee_leaves for each row execute function public.guard_employee_record_tenant()');
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_hr_integrity_candidate.sql'),'utf8'));
  // Both existing candidate extensions must survive installation and accounting reapplication.
  const combinedOwnerWorkspace=await ws(c,ids.owner);
  assert.equal(combinedOwnerWorkspace.accountingReviewVersion,1);
  assert.equal(combinedOwnerWorkspace.paidPayrollAdjustmentVersion,1);
  assert.ok(Array.isArray(combinedOwnerWorkspace.paidPayrollAdjustmentRows));
  const combinedCashierWorkspace=await ws(c,ids.cashier);
  assert.equal(combinedCashierWorkspace.accountingReviewVersion,undefined);
  assert.equal(combinedCashierWorkspace.paidPayrollAdjustmentVersion,undefined);
  await c.query('reset role');
  await c.query(fs.readFileSync(path.join(root,'supabase/owner_accounting_review_candidate.sql'),'utf8'));
  const combinedReapplied=await ws(c,ids.owner);
  assert.equal(combinedReapplied.accountingReviewVersion,1);
  assert.equal(combinedReapplied.paidPayrollAdjustmentVersion,1);
  assert.deepEqual(combinedReapplied.paidPayrollAdjustmentRows,combinedOwnerWorkspace.paidPayrollAdjustmentRows);
  await c.query('reset role');
  console.log('PASS integrated Accounting + HR capabilities, cashier denial and accounting reapplication preserve both workspace extensions');
  // Paid payroll review uses the existing approved closing and real recorded
  // partial payment from above, not a parallel salary or inferred transfer.
  const paidClosing=(await c.query('select id from public.restaurant_employee_salary_closings where restaurant_id=$1 and employee_id=$2 and period_month=$3 and owner_recalled_at is null',[ids.r,employee,dates.month])).rows[0].id;
  const payrollSnapshot=async()=>({
   closings:(await c.query('select to_jsonb(x) row from public.restaurant_employee_salary_closings x where employee_id=$1 order by id',[employee])).rows,
   payments:(await c.query('select to_jsonb(x) row from public.restaurant_employee_payments x where employee_id=$1 order by id',[employee])).rows,
   cash:(await c.query('select to_jsonb(x) row from private.owner_cash_closings x where property_id=$1 order by id',[ids.p])).rows
  });
  const beforePaidReview=await payrollSnapshot();
  const paidPreview=async(gross=120000,bonus=0,deduction=0,closing=paidClosing,property=ids.p)=>(await c.query('select public.owner_paid_payroll_review_v1($1,$2,$3,$4,$5,$6) result',[property,ids.r,closing,gross,bonus,deduction])).rows[0].result;
  await sign(c);
  const higher=await paidPreview();
  assert.equal(higher.recorded_paid_paise,'60000');assert.equal(higher.original_due_paise,'40000');
  assert.equal(higher.proposed_due_paise,'60000');assert.equal(higher.net_change_paise,'20000');
  assert.equal(typeof higher.apply_available,'boolean');assert.equal(higher.approval_changed,false);assert.equal(higher.payment_changed,false);
  const lower=await paidPreview(40000);
  assert.equal(lower.apply_available,false);assert.equal(lower.apply_blocker,'excess_payment_review');assert.equal(lower.proposed_due_paise,'0');assert.equal(lower.proposed_excess_paise,'20000');assert.equal(lower.requires_overpayment_review,true);assert.equal(lower.source_version,higher.source_version);
  const adjusted=await paidPreview(100000,25000,10000);assert.equal(adjusted.proposed_net_paise,'115000');assert.equal(adjusted.proposed_due_paise,'55000');
  await reject(()=>paidPreview(-1),/nonnegative/);
  await reject(()=>paidPreview(1000,0,2000),/deductions/);
  await reject(()=>paidPreview(120000,0,0,randomUUID()),/approved salary unavailable/);
  await reject(()=>paidPreview(120000,0,0,paidClosing,randomUUID()),/owner required/);
  await sign(c,ids.manager);await reject(()=>paidPreview(),/owner required/);
  await c.query('reset role');
  assert.deepEqual(await payrollSnapshot(),beforePaidReview);
  const paidReviewAcl=(await c.query("select has_function_privilege('anon','public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint)','execute') a,has_function_privilege('authenticated','private.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint)','execute') b")).rows[0];assert.deepEqual(paidReviewAcl,{a:false,b:false});
  console.log('PASS P120/P121 paid payroll recalculation preview: actual recorded partial payment, increased due, explicit excess, bonus/deduction, owner scope, no approval/payment/cash mutation');
  summary.checks.push('P120/P121 paid payroll review-only projection of revised earnings versus canonical recorded pay; immutable original and cash history');
  await sign(c);

  // Exercise the journal, stale proof, exact replay, and canonical replacement
  // in a rolled-back synthetic transaction, never rewriting the shared fixture.
  await c.query('begin');
  try{
   const deny=async(fn,pattern)=>{await c.query('savepoint paid_review_deny');try{await assert.rejects(fn,pattern);}finally{await c.query('rollback to savepoint paid_review_deny');await c.query('release savepoint paid_review_deny');}};
   await sign(c);
   const reviewPayload={id:paidClosing,grossPaise:40000,bonusPaise:0,deductionPaise:0,sourceVersion:lower.source_version,reason:'Synthetic reviewed excess payment',reviewed:'on',decision:'record_review'};
   await deny(()=>call('paid_payroll_adjustment',{...reviewPayload,sourceVersion:'stale'}),/sources changed/);
   await deny(()=>call('paid_payroll_adjustment',{...reviewPayload,decision:'apply_open'}),/excess_payment_review/);
   const reviewRequest=randomUUID(),recorded=await call('paid_payroll_adjustment',reviewPayload,reviewRequest);
   assert.equal(recorded.status,'review_recorded_not_applied');assert.equal(recorded.approval_changed,false);assert.equal(recorded.new_closing_id,null);
   assert.deepEqual(await call('paid_payroll_adjustment',reviewPayload,reviewRequest),recorded);
   await deny(()=>call('paid_payroll_adjustment',{...reviewPayload,reason:'Changed replay should fail'},reviewRequest),/Request ID already used/);
   await c.query('reset role');assert.deepEqual(await payrollSnapshot(),beforePaidReview);
   assert.equal((await c.query("select count(*)::int n from private.owner_operation_requests where request_id=$1 and action='paid_payroll_adjustment'",[reviewRequest])).rows[0].n,1);
   assert.equal((await c.query("select count(*)::int n from public.bite_operation_audit where detail->>'request_id'=$1",[reviewRequest])).rows[0].n,1);
   // Remove only synthetic period closings in this rolled-back QA transaction
   // to exercise the explicitly open-period replacement branch.
   await c.query('update private.owner_cash_closings set locked=false where property_id=$1 and day>=$2::date and day<($2::date+interval \'1 month\')::date',[ids.p,dates.month]);
   await c.query('update public.bite_property_shift_closings set locked=false where property_id=$1 and shift_date>=$2::date and shift_date<($2::date+interval \'1 month\')::date',[ids.p,dates.month]);
   await c.query('delete from public.restaurant_cashbook_closings where restaurant_id=$1 and close_date>=$2::date and close_date<($2::date+interval \'1 month\')::date',[ids.r,dates.month]);
   const openSnapshot=await payrollSnapshot();
   await sign(c);
   const fresh=await paidPreview();assert.equal(fresh.apply_available,true,fresh.apply_blocker);
   const apply={...reviewPayload,grossPaise:120000,sourceVersion:fresh.source_version,reason:'Synthetic corrected earned salary',decision:'apply_open'};
   await sign(c,ids.manager);await deny(()=>call('paid_payroll_adjustment',apply),/owner required|permission denied/i);await sign(c);
   const applyRequest=randomUUID(),replacement=await call('paid_payroll_adjustment',apply,applyRequest);
   assert.equal(replacement.status,'approved_replacement');assert.ok(replacement.new_closing_id);assert.notEqual(replacement.new_closing_id,paidClosing);
   assert.deepEqual(await call('paid_payroll_adjustment',apply,applyRequest),replacement);
   await deny(()=>call('paid_payroll_adjustment',apply),/Current approved salary unavailable|changed/);
   const refreshed=await ws(),run=refreshed.payrolls.find(x=>x.month===month),staffLine=run.lines.find(x=>x.staffId===employee);
   assert.equal(staffLine.earnedPaise,120000);assert.equal(run.payments.filter(x=>x.staffId===employee).reduce((n,x)=>n+x.amountPaise,0),60000);
   assert.ok(refreshed.paidPayrollAdjustmentRows.some(x=>x.id===replacement.new_closing_id));
   assert.ok(refreshed.paidPayrollAdjustmentHistory.some(x=>x.request_id===applyRequest));
   await c.query('reset role');
   const end=await payrollSnapshot();assert.deepEqual(end.payments,openSnapshot.payments);assert.deepEqual(end.cash,openSnapshot.cash);
   const old=end.closings.find(x=>x.row.id===paidClosing).row;assert.ok(old.owner_recalled_at);assert.equal(Number(old.approved_gross),1000);
   const active=end.closings.filter(x=>x.row.owner_recalled_at===null);assert.equal(active.length,1);assert.equal(active[0].row.id,replacement.new_closing_id);assert.equal(Number(active[0].row.due_at_close),600);
   assert.equal((await c.query("select count(*)::int n from private.owner_payroll_recall_events where closing_id=$1 and request_id=$2",[paidClosing,applyRequest])).rows[0].n,1);
   await sign(c);await deny(()=>call('salary_payment',{...salary,amount:'600.01',reference:'Synthetic over revised due'}),/balance|due|approved/i);
  }finally{await c.query('rollback');await sign(c);}
  console.log('PASS P120/P121 audited paid payroll review/excess denial, exact replay, stale proof, owner scope, canonical replacement and revised cap; original pay/cash retained');
  summary.checks.push('P120/P121 actual isolated audited paid salary open-period replacement and review-only excess, immutable payment/cash, exact replay and stale denial');

  const raceStaff=(await call('staff_save',{name:'Synthetic HR race',role:'Chef',joined:dates.month,salary:'1000',note:'Disposable candidate tests'})).id;
  const raceDay=dates.month;
  const raceAttendance=(await call('attendance_save',{id:raceStaff,day:raceDay,status:'Present',inTime:'09:00',outTime:'17:00',note:'Initial owner shift',expectedUpdated:null})).id;
  await c.query('reset role');
  const initial=(await c.query('select updated_at::text as updated_at,recorded_by from restaurant_employee_attendance where id=$1',[raceAttendance])).rows[0];
  await sign(c,ids.manager);
  await call('attendance_save',{id:raceStaff,day:raceDay,status:'Absent',inTime:'',outTime:'',note:'Manager correction with reason',expectedUpdated:initial.updated_at});
  await c.query('reset role');
  const corrected=(await c.query('select status,recorded_by,updated_at::text as updated_at from restaurant_employee_attendance where id=$1',[raceAttendance])).rows[0];
  assert.equal(corrected.status,'Absent');assert.equal(corrected.recorded_by,ids.owner);
  assert.equal((await c.query('select actor_id from private.owner_attendance_history where attendance_id=$1 order by created_at desc limit 1',[raceAttendance])).rows[0].actor_id,ids.manager);
  await sign(c);
  const lv={staffId:raceStaff,from:dates.day,to:dates.day,type:'Unpaid',reason:'Synthetic race leave'};
  const l1=(await call('leave_save',lv)).id,l2=(await call('leave_save',{...lv,reason:'Second pending leave'})).id;
  const priorDays=(await c.query("select ($1::date+1)::text approved_day,($1::date+2)::text pending_day,($1::date+3)::text decline_day",[raceDay])).rows[0];
  const approvedLeave=(await call('leave_save',{staffId:raceStaff,from:priorDays.approved_day,to:priorDays.approved_day,type:'Unpaid',reason:'Before salary approval'})).id;
  const pendingLeave=(await call('leave_save',{staffId:raceStaff,from:priorDays.pending_day,to:priorDays.pending_day,type:'Unpaid',reason:'Pending leave in salary month'})).id;
  const declinedLeave=(await call('leave_save',{staffId:raceStaff,from:priorDays.decline_day,to:priorDays.decline_day,type:'Unpaid',reason:'Can still decline pending leave'})).id;
  await c.query('reset role');
  const leaveVersion=async id=>(await c.query('select updated_at::text updated_at from restaurant_employee_leaves where id=$1',[id])).rows[0].updated_at;
  const approvedVersion=await leaveVersion(approvedLeave),pendingVersion=await leaveVersion(pendingLeave),declineVersion=await leaveVersion(declinedLeave);
  await sign(c);
  await call('leave_review',{id:approvedLeave,decision:'Approved',expectedUpdated:approvedVersion,reason:'Reviewed before payroll'});
  await c.query('reset role');
  const beforeApprovedLeave=(await c.query('select to_jsonb(l) j from restaurant_employee_leaves l where id=$1',[approvedLeave])).rows[0].j;
  const beforeApprovedVersion=await leaveVersion(approvedLeave);
  await sign(c);
  const leaveRaceStaff=(await call('staff_save',{name:'Synthetic payroll leave race',role:'Chef',joined:dates.month,salary:'1000',note:'Disposable lock test'})).id;
  const leaveRace=(await call('leave_save',{staffId:leaveRaceStaff,from:priorDays.approved_day,to:priorDays.approved_day,type:'Unpaid',reason:'Pending until payroll lock'})).id;
  await c.query('reset role');
  // No external credentials: independent local PostgreSQL sessions; observe actual lock blocking.
  const writer=await connect(),contender=await connect();
  const waitBlocked=async(pid,blocker)=>{
   for(let i=0;i<100;i++){
    const q=await c.query('select $2::int=any(pg_blocking_pids($1::int)) blocked',[pid,blocker]);
    if(q.rows[0].blocked)return;
    await new Promise(r=>setTimeout(r,30));
   }
   throw Error('Expected simultaneous database lock was not observed');
  };
  const race=async(first,second,expectedCode)=>{
   let p;
   try{
    await writer.query('begin');await writer.query("set local statement_timeout='8s'");
    await contender.query('begin');await contender.query("set local statement_timeout='8s'");
    await writer.query("select set_config('request.jwt.claim.sub',$1,true)",[ids.owner]);
    await contender.query("select set_config('request.jwt.claim.sub',$1,true)",[ids.owner]);
    await first(writer);
    p=second(contender).then(()=>({ok:true}),e=>({ok:false,code:e.code,message:e.message}));
    await waitBlocked(contender.processID,writer.processID);
    await writer.query('commit');
    const actual=await p;assert.equal(actual.ok,false,JSON.stringify(actual));assert.equal(actual.code,expectedCode,actual.message);
   }finally{
    await writer.query('rollback').catch(()=>{});await contender.query('rollback').catch(()=>{});
    if(p)await p.catch(()=>{});
   }
  };
  try{
   await race(w=>w.query("update public.restaurant_employee_leaves set status='Approved' where id=$1",[l1]),s=>s.query("update public.restaurant_employee_leaves set status='Approved' where id=$1",[l2]),'23P01');
   const leaves=(await c.query('select id,status from restaurant_employee_leaves where id=any($1::uuid[])',[[l1,l2]])).rows;
   assert.equal(leaves.find(x=>x.id===l1).status,'Approved');assert.equal(leaves.find(x=>x.id===l2).status,'Pending');
   // Use the actual legacy payroll RPC; the candidate shares its employee lock.
   await race(w=>w.query("select public.owner_close_employee_salary_month($1,$2,$3,1000,0,0,0,0,0,$4,'Synthetic race approval')",[ids.r,raceStaff,dates.month,randomUUID()]),s=>s.query("update public.restaurant_employee_attendance set status='Present' where id=$1",[raceAttendance]),'23514');
   assert.equal((await c.query('select status from restaurant_employee_attendance where id=$1',[raceAttendance])).rows[0].status,'Absent');
   await sign(c);
   await reject(()=>call('attendance_save',{id:raceStaff,day:raceDay,status:'Present',inTime:'09:00',outTime:'17:00',note:'Approved month must stay locked',expectedUpdated:corrected.updated_at}),/Attendance locked by approved salary/);
   await c.query('reset role');
   assert.equal((await c.query('select count(*)::int n from restaurant_employee_salary_closings where employee_id=$1 and owner_recalled_at is null',[raceStaff])).rows[0].n,1);
   console.log('PASS P120/P123 actual two-session lock overlap: one leave approval, payroll versus attendance, original recorder and Professional audit actor');
   // Effective leave changes must be blocked by the same completed salary
   // period in both canonical Professional and legacy/direct paths.
   await sign(c);
   await reject(()=>call('leave_review',{id:pendingLeave,decision:'Approved',expectedUpdated:pendingVersion,reason:'Cannot change approved salary basis'}),/Leave locked by approved salary/);
   await reject(()=>call('leave_cancel',{id:approvedLeave,expectedUpdated:beforeApprovedVersion,reason:'Cannot cancel after salary approval'}),/Leave locked by approved salary/);
   await call('leave_review',{id:declinedLeave,decision:'Declined',expectedUpdated:declineVersion,reason:'No change to approved payroll'});
   await c.query('reset role');
   await reject(()=>c.query('delete from restaurant_employee_leaves where id=$1',[approvedLeave]),/Leave locked by approved salary/);
   await reject(()=>c.query("update restaurant_employee_leaves set leave_type='Other' where id=$1",[approvedLeave]),/Leave locked by approved salary/);
   await reject(()=>c.query('update restaurant_employee_leaves set start_date=$2,end_date=$2 where id=$1',[approvedLeave,dates.day]),/Leave locked by approved salary/);
   assert.deepEqual((await c.query('select to_jsonb(l) j from restaurant_employee_leaves l where id=$1',[approvedLeave])).rows[0].j,beforeApprovedLeave);
   assert.equal((await c.query('select status from restaurant_employee_leaves where id=$1',[pendingLeave])).rows[0].status,'Pending');
   assert.equal((await c.query('select status from restaurant_employee_leaves where id=$1',[declinedLeave])).rows[0].status,'Rejected');
   // Open current-month leave remains unaffected by closing a prior month.
   // Use exact server timestamp from the canonical row, not display precision.
   const openUpdated=await leaveVersion(l1);await sign(c);
   await call('leave_cancel',{id:l1,expectedUpdated:openUpdated,reason:'Open current month cancellation'});
   await c.query('reset role');
   await race(w=>w.query("select public.owner_close_employee_salary_month($1,$2,$3,1000,0,0,0,0,0,$4,'Synthetic leave race approval')",[ids.r,leaveRaceStaff,dates.month,randomUUID()]),s=>s.query("update public.restaurant_employee_leaves set status='Approved' where id=$1",[leaveRace]),'23514');
   assert.equal((await c.query('select status from restaurant_employee_leaves where id=$1',[leaveRace])).rows[0].status,'Pending');
   const privileges=(await c.query("select has_function_privilege('anon','private.bite_guard_approved_leave_payroll()','execute') a,has_function_privilege('authenticated','private.bite_guard_approved_leave_payroll()','execute') b")).rows[0];assert.deepEqual(privileges,{a:false,b:false});
   console.log('PASS P120/P123 approved payroll preserves effective leave basis, allows decline/open month cancellation and concurrent salary wins safely');
   summary.checks.push('P120/P123 candidate actual concurrent lock overlap, legacy payroll RPC and Professional recorder compatibility','P120/P123 approved payroll protects effective leave basis; current open month and pending decline allowed; concurrent leave approval vs payroll tested');
  }finally{await writer.end();await contender.end();}

  fs.writeFileSync(path.join(root,'docs/owner-professional/operations-test-evidence.json'),JSON.stringify(summary,null,2)+'\n');

 }finally{await c.end();}
}
main().catch(e=>{console.error(e.message,e.detail||'',e.where||'',e.position||'');process.exitCode=1;});
