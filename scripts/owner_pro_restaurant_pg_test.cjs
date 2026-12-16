/* Disposable PostgreSQL only. PG* must point to an explicitly provisioned test runner. */
'use strict';
const fs=require('node:fs');const path=require('node:path');const assert=require('node:assert/strict');const {randomUUID}=require('node:crypto');
const {Client}=require(process.env.BITE_QA_PG_MODULE||'pg');
const ROOT=path.resolve(__dirname,'..'),DB='bite_pro_restaurant_qa';
const ids={owner:'11111111-1111-4111-8111-111111111111',other:'22222222-2222-4222-8222-222222222222',staff:'33333333-3333-4333-8333-333333333333',rid:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',rid2:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',pid:'cccccccc-cccc-4ccc-8ccc-cccccccccccc',pid2:'dddddddd-dddd-4ddd-8ddd-dddddddddddd'};
const report=[];
let c,admin;
async function auth(client,id=ids.owner){await client.query('set role authenticated');await client.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);}
async function rpc(name,args,client=c){const keys=Object.keys(args);return (await client.query(`select public.${name}(${keys.map((k,i)=>`${k}=>$${i+1}`).join(',')}) as value`,Object.values(args).map((v,i)=>Array.isArray(v)&&keys[i]!=='p_order_ids'?JSON.stringify(v):v))).rows[0].value;}
async function expectFail(fn,pattern){let error;try{await fn();}catch(e){error=e;}assert.ok(error,'Expected rejection');if(pattern)assert.match(error.message,pattern);return error;}
const read=f=>fs.readFileSync(path.join(ROOT,f),'utf8');
const args=(request,payload)=>({p_restaurant_id:ids.rid,p_property_id:ids.pid,p_request_id:request,p_payload:payload});
async function main(){
 if(!process.env.BITE_QA_PG_MODULE&&!process.env.BITE_ALLOW_DISPOSABLE_PG)throw Error('Use the disposable PG runner; never run against production.');
 admin=new Client({database:'postgres'});await admin.connect();await admin.query(`drop database if exists ${DB} with (force)`);await admin.query(`create database ${DB}`);await admin.end();admin=new Client({database:DB});await admin.connect();
 for(const f of ['scripts/fixtures/owner_pro_restaurant_base.sql','supabase/migrations/20261113135056_bite_priced_options_foundation_guarded.sql','scripts/fixtures/owner_pro_restaurant_legacy_guards.sql','supabase/migrations/20261113212500_cashbook_day_serialization.sql','supabase/migrations/20261113142518_bite_v3_option_snapshot_immutable_guard.sql','supabase/migrations/20261130021937_owner_professional_restaurant.sql']){try{await admin.query(read(f));}catch(e){console.error('SQL file failed:',f,'position',e.position,'context',e.where);throw e;}}
 await admin.query('create trigger calculate_cashbook_closing before insert on public.restaurant_cashbook_closings for each row execute function public.calculate_cashbook_closing()');
 report.push('Migration applies over synthetic canonical tables + current real guards on PostgreSQL');
 await admin.query('insert into auth.users(id) values($1),($2),($3)',[ids.owner,ids.other,ids.staff]);
 await admin.query("insert into restaurants(id,name) values($1,'Synthetic A'),($2,'Synthetic B')",[ids.rid,ids.rid2]);
 await admin.query("insert into restaurant_members(restaurant_id,user_id,role)values($1,$2,'owner'),($3,$4,'owner'),($1,$5,'staff')",[ids.rid,ids.owner,ids.rid2,ids.other,ids.staff]);
 const caps=['restaurant_pos','restaurant_menu','dine_in','takeaway','online_food_orders','room_service','charge_to_room'];
 await admin.query('insert into bite_properties(id,capabilities)values($1,$3),($2,$3)',[ids.pid,ids.pid2,caps]);
 await admin.query('insert into bite_property_outlets(property_id,restaurant_id)values($1,$2),($3,$4)',[ids.pid,ids.rid,ids.pid2,ids.rid2]);
 await admin.query("insert into bite_property_members(property_id,user_id,role,permissions)values($1,$2,'owner','{}'),($3,$4,'owner','{}'),($1,$5,'cashier',array['pos_entry','payment_entry','restaurant_pos'])",[ids.pid,ids.owner,ids.pid2,ids.other,ids.staff]);
 c=new Client({database:DB});await c.connect();await auth(c);
 const menuRequest=randomUUID(),variantTmp=randomUUID();
 const menuPayload={id:null,name:'Synthetic Paneer',category_name:'Synthetic mains',dietary_type:'veg',available:true,code:'P01',description:'Synthetic fixture',favourite:true,channels:{pos:true,online:true,qr:true,room:true},variants:[{id:variantTmp,name:'Regular',price:'100.05'},{id:randomUUID(),name:'Family',price:'200.05'}],addon_ids:[]};
 const created=await rpc('bite_owner_menu_save_v1',args(menuRequest,menuPayload));assert.ok(created.id);
 assert.deepEqual(await rpc('bite_owner_menu_save_v1',args(menuRequest,menuPayload)),created);
 let item=(await admin.query('select * from menu_items where id=$1',[created.id])).rows[0];
 let variants=(await admin.query('select * from menu_option_choices where option_group_id=$1 order by price_delta',[item.owner_variant_group_id])).rows;
 assert.equal(variants.length,2);report.push('Atomic menu/variant creation and exact request replay');
 const selection=[{menu_item_id:item.id,quantity:2,option_choice_ids:[variants[0].id],note:'Less spice'}];
 let quote=await rpc('bite_owner_pos_quote_v1',{p_restaurant_id:ids.rid,p_property_id:ids.pid,p_lines:selection,p_service:'takeaway'});
 assert.equal(Number(quote.food_subtotal),200.10);
 const today=(await admin.query("select (now() at time zone 'Asia/Kolkata')::date::text as day")).rows[0].day;
 const issueRequest=randomUUID();const issue={order_code:'QA-'+issueRequest,service:'takeaway',guest:'Synthetic guest',guest_count:null,table_id:null,lines:selection,quote_token:quote.quote_token,discount_amount:'10.10',discount_reason:'Owner approved fixture discount',customer_id:null,tenders:[{method:'Cash',amount:'90.00',date:today},{method:'UPI',amount:'100.00',date:today,reference:'synthetic-reference'}]};
 const issued=await rpc('bite_owner_pos_issue_v1',args(issueRequest,issue));assert.equal(Number(issued.total),190);assert.equal(Number(issued.paid),190);assert.equal(issued.due,0);assert.equal(issued.status,'Completed');
 assert.deepEqual(await rpc('bite_owner_pos_issue_v1',args(issueRequest,issue)),issued);
 assert.equal((await admin.query('select count(*)::int n from orders where order_code=$1',[issue.order_code])).rows[0].n,1);
 assert.equal((await admin.query('select count(*)::int n from restaurant_order_payments where order_id=$1',[issued.order_id])).rows[0].n,2);
 assert.equal((await admin.query('select selected_options_snapshot->0->>\'name\' as name from order_items where order_id=$1',[issued.order_id])).rows[0].name,'Regular');
 assert.deepEqual((await admin.query('select channel,delivery_type,status from orders where id=$1',[issued.order_id])).rows[0],{channel:'POS - Takeaway',delivery_type:'pickup',status:'Completed'});
 const dineRequest=randomUUID(),dineIssue={...issue,order_code:'DINE-'+dineRequest,service:'dine-in',guest_count:2};
 const dine=await rpc('bite_owner_pos_issue_v1',args(dineRequest,dineIssue));
 assert.deepEqual((await admin.query('select channel,delivery_type,status from orders where id=$1',[dine.order_id])).rows[0],{channel:'POS - Dine-in',delivery_type:'pickup',status:'Completed'});
 assert.deepEqual((await admin.query('select service_type,guest_count from bite_pos_bill_service where order_id=$1',[dine.order_id])).rows[0],{service_type:'dine_in',guest_count:2});
 assert.equal((await admin.query('select count(*)::int n from restaurant_delivery_handoffs where order_id=any($1::uuid[])',[[issued.order_id,dine.order_id]])).rows[0].n,0);
 report.push('Takeaway and dine-in explicitly use non-delivery pickup, retain exact service metadata and complete without courier handoff rows');
 report.push('Atomic exact split tender, discount, immutable selected-options snapshot and replay create one sale / two receipts');
 await expectFail(()=>rpc('bite_owner_pos_issue_v1',args(issueRequest,{...issue,guest:'Changed'})),/different details/);
 await expectFail(()=>rpc('bite_owner_pos_issue_v1',{...args(randomUUID(),{...issue,order_code:'BAD-SCOPE'}),p_property_id:ids.pid2}),/not permitted/);
 await admin.query("update menu_items set price=price+1 where id=$1",[item.id]);
 await expectFail(()=>rpc('bite_owner_pos_issue_v1',args(randomUUID(),{...issue,order_code:'STALE-PRICE'})),/changed/);
 await admin.query("update menu_items set price=price-1 where id=$1",[item.id]);
 report.push('Changed replay payload, wrong property and stale server price rejected');

 // P053: the item was valid when the draft/review was made but became unavailable
 // before issuance. Never create a sale, payment or item snapshot from that quote.
 const staleCount=async()=> (await admin.query("select (select count(*)::int from orders) orders,(select count(*)::int from order_items) items,(select count(*)::int from restaurant_order_payments) payments,(select count(*)::int from order_financials) financials")).rows[0];
 const staleBefore=await staleCount(),staleRequest=randomUUID(),staleIssue={...issue,order_code:'STALE-AVAIL-'+staleRequest};
 await admin.query('update menu_items set is_available=false where id=$1',[item.id]);
 await expectFail(()=>rpc('bite_owner_pos_issue_v1',args(staleRequest,staleIssue)),/unavailable|not available|changed/i);
 assert.deepEqual(await staleCount(),staleBefore);
 await expectFail(()=>rpc('bite_owner_pos_quote_v1',{p_restaurant_id:ids.rid,p_property_id:ids.pid,p_lines:selection,p_service:'takeaway'}),/unavailable|not available/i);
 await admin.query('update menu_items set is_available=true where id=$1',[item.id]);
 report.push('P053 stale draft unavailable item rejected at quote and atomic issue; no order, lines, payment or financial snapshot created');

 await runMore({admin,c,rpc,args,expectFail,ids,item,variants,selection,quote,today,issued,issue,report});
 await runWeekly({item,selection});
 console.log(JSON.stringify({passed:report.length,checks:report},null,2));
}
async function runMore(ctx){
 const {admin,c,rpc,args,expectFail,ids,item,variants,selection,quote,today,issued,issue,report}=ctx;
 // Real roles/ACL and a concurrent repeat of the SAME receipt request.
 const peer=new Client({database:DB,application_name:'bite-pro-restaurant-peer'});await peer.connect();await auth(peer);
 try{
  const concurrentId=randomUUID(),concurrentIssue={...issue,order_code:'CONCURRENT-'+concurrentId};
  const [a,b]=await Promise.all([rpc('bite_owner_pos_issue_v1',args(concurrentId,concurrentIssue)),rpc('bite_owner_pos_issue_v1',args(concurrentId,concurrentIssue),peer)]);assert.deepEqual(a,b);
  assert.equal((await admin.query('select count(*)::int n from orders where order_code=$1',[concurrentIssue.order_code])).rows[0].n,1);
  report.push('Two concurrent retrying connections produce exactly one canonical order and one tender set');
  await auth(peer,ids.other);await expectFail(()=>rpc('bite_owner_pos_quote_v1',{p_restaurant_id:ids.rid,p_property_id:ids.pid,p_lines:selection,p_service:'takeaway'},peer),/access|required|permitted/);
  await peer.query('reset role');await peer.query('set role anon');await expectFail(()=>rpc('bite_owner_pos_quote_v1',{p_restaurant_id:ids.rid,p_property_id:ids.pid,p_lines:selection,p_service:'takeaway'},peer),/permission denied/);await auth(peer,ids.staff);
  await expectFail(()=>rpc('bite_owner_menu_save_v1',args(randomUUID(),{name:'Unauthorized'}),peer),/permitted/);
  const staffIssue={...issue,order_code:'STAFF-'+randomUUID(),discount_amount:'0.00',discount_reason:'',tenders:[{method:'Cash',amount:'200.10',date:today}]};
  const staff=await rpc('bite_owner_pos_issue_v1',args(randomUUID(),staffIssue),peer);assert.equal(staff.status,'Received');assert.equal((await admin.query('select delivery_type from orders where id=$1',[staff.order_id])).rows[0].delivery_type,'pickup');
  await expectFail(()=>rpc('bite_owner_pos_draft_v1',{...args(randomUUID(),{}),p_action:'save'},peer),/Only.*Owner/);
  report.push('Anonymous/wrong-tenant/unauthorized menu and held writes denied; permitted cashier issue retains canonical Received status');
  // Exact partial payment + real customer debt, no browser/manual duplicate debit.
  const cid=randomUUID();await admin.query("insert into restaurant_customers(id,restaurant_id,full_name,phone)values($1,$2,'Synthetic debtor','9000000011')",[cid,ids.rid]);
  const debt=await rpc('bite_owner_pos_issue_v1',args(randomUUID(),{...issue,order_code:'CREDIT-'+randomUUID(),discount_amount:'0.00',customer_id:cid,tenders:[{method:'Cash',amount:'50.05',date:today}]}));assert.equal(Number(debt.due),150.05);
  const creditRequest=randomUUID();
  const creditBill={...issue,order_code:'BOOK-CREDIT-'+creditRequest,discount_amount:'0.00',customer_id:cid,tenders:[]};
  const credit=await rpc('bite_owner_pos_issue_v1',args(creditRequest,creditBill));
  const replay=await rpc('bite_owner_pos_issue_v1',args(creditRequest,creditBill));
  assert.equal(replay.order_id,credit.order_id);
  assert.equal(Number(credit.due),200.10);
  const posted=(await admin.query('select o.restaurant_customer_id,d.due_at_issue,(select count(*)::int from restaurant_order_payments p where p.order_id=o.id) receipts from orders o join bite_owner_pos_issue_details d on d.order_id=o.id where o.order_code=$1 and o.restaurant_id=$2',[creditBill.order_code,ids.rid])).rows;
  assert.equal(posted.length,1);assert.equal(posted[0].restaurant_customer_id,cid);assert.equal(Number(posted[0].due_at_issue),200.10);assert.equal(posted[0].receipts,0);
  console.log('PASS workflow L082');
  const debtRow=(await admin.query('select o.restaurant_customer_id,d.due_at_issue from orders o join bite_owner_pos_issue_details d on d.order_id=o.id where o.id=$1',[debt.order_id])).rows[0];assert.equal(debtRow.restaurant_customer_id,cid);assert.equal(Number(debtRow.due_at_issue),150.05);
  await expectFail(()=>rpc('bite_owner_pos_issue_v1',args(randomUUID(),{...issue,order_code:'NO-CUSTOMER',tenders:[]})),/customer/);
  await expectFail(()=>rpc('bite_owner_pos_issue_v1',args(randomUUID(),{...issue,order_code:'OVERPAY',tenders:[{method:'Cash',amount:'191.00',date:today}]})),/exceed|Invalid|positive/);
  await expectFail(()=>rpc('bite_owner_pos_issue_v1',args(randomUUID(),{...issue,order_code:'MILLI',tenders:[{method:'Cash',amount:'190.001',date:today}]})),/exact currency/);
  report.push('Exact partial tender preserves original customer debt; missing debtor, excess and fractional-paise tender rejected');
  // Hook runs inside the issuing transaction. This probe checks atomicity; the
  // operations agent tests the actual recipe computation and staff marker guards.
  await admin.query("create table qa_recipe_hook(order_id uuid primary key);create function private.owner_consume_recipe_order(p_order uuid,p_actor uuid)returns jsonb language plpgsql as $$begin insert into public.qa_recipe_hook values(p_order);if current_setting('qa.recipe_fail',true)='yes' then raise exception 'Synthetic recipe failure';end if;return jsonb_build_object('status','applied');end$$;");
  const hookIssue={...issue,order_code:'STOCK-'+randomUUID()},hookId=randomUUID(),hook=await rpc('bite_owner_pos_issue_v1',args(hookId,hookIssue));assert.equal(hook.stock.status,'applied');await rpc('bite_owner_pos_issue_v1',args(hookId,hookIssue));assert.equal((await admin.query('select count(*)::int n from qa_recipe_hook where order_id=$1',[hook.order_id])).rows[0].n,1);
  await c.query("select set_config('qa.recipe_fail','yes',false)");const rollbackId=randomUUID(),rollbackIssue={...issue,order_code:'ROLLBACK-'+rollbackId};await expectFail(()=>rpc('bite_owner_pos_issue_v1',args(rollbackId,rollbackIssue)),/Synthetic recipe failure/);await c.query("select set_config('qa.recipe_fail','no',false)");assert.equal((await admin.query('select count(*)::int n from orders where order_code=$1',[rollbackIssue.order_code])).rows[0].n,0);assert.equal((await admin.query('select count(*)::int n from bite_owner_restaurant_requests where request_id=$1',[rollbackId])).rows[0].n,0);
  report.push('Recipe hook shares issue transaction: exactly once on replay; hook failure rolls back sale, receipts and request');
  // Immutable option snapshots: catalog changes never rewrite an issued receipt.
  await expectFail(()=>admin.query("update order_items set unit_price=1 where order_id=$1",[issued.order_id]),/cannot be changed/);
  const original=(await admin.query('select item_name,unit_price,option_choices_snapshot from order_items where order_id=$1',[issued.order_id])).rows[0];await admin.query("update menu_option_choices set name='New menu label' where id=$1",[variants[0].id]);const unchanged=(await admin.query('select item_name,unit_price,option_choices_snapshot from order_items where order_id=$1',[issued.order_id])).rows[0];assert.deepEqual(unchanged,original);await admin.query("update menu_option_choices set name='Regular' where id=$1",[variants[0].id]);
  report.push('Issued selected-option snapshot rejects mutation and survives later menu label edits');
  // Versioned held operations use actual table rows and conserve all paise/items.
  const table1=await rpc('bite_owner_table_v1',args(randomUUID(),{id:null,name:'QA 01',seats:4,area:'QA',reserved:false}));
  const table2=await rpc('bite_owner_table_v1',args(randomUUID(),{id:null,name:'QA 02',seats:4,area:'QA',reserved:false}));
  const lineId=randomUUID(),draftBody={id:randomUUID(),name:'Split source',guest:'Synthetic',service:'dine-in',tableId:table1.id,guestCount:2,roomId:'',discountPaise:101,discountReason:'Synthetic split',lines:[{id:lineId,menuId:item.id,name:'Synthetic Paneer',qty:4,unitPricePaise:10005,optionChoiceIds:[variants[0].id],note:''}]};
  const saved=await rpc('bite_owner_pos_draft_v1',{...args(randomUUID(),{id:null,draft:draftBody}),p_action:'save'});
  const split=await rpc('bite_owner_pos_draft_v1',{...args(randomUUID(),{id:saved.id,revision:saved.revision,quantities:{[lineId]:1},name:'Split target'}),p_action:'split'});assert.ok(split.split_id);
  const splitRows=(await admin.query('select id,payload,owner_revision from restaurant_pos_drafts where id=any($1::uuid[])',[ [saved.id,split.split_id] ])).rows;assert.equal(splitRows.reduce((n,d)=>n+Number(d.payload.discountPaise),0),101);assert.equal(splitRows.reduce((n,d)=>n+d.payload.lines.reduce((sum,l)=>sum+l.qty,0),0),4);
  await expectFail(()=>rpc('bite_owner_pos_draft_v1',{...args(randomUUID(),{id:saved.id,revision:0,reason:'Stale void'}),p_action:'void'}),/changed/);
  const moved=await rpc('bite_owner_pos_draft_v1',{...args(randomUUID(),{id:saved.id,revision:split.revision,table_id:table2.id}),p_action:'move'});
  const splitTarget=splitRows.find(x=>x.id===split.split_id);const targetMoved=await rpc('bite_owner_pos_draft_v1',{...args(randomUUID(),{id:split.split_id,revision:splitTarget.owner_revision,table_id:table1.id}),p_action:'move'});
  const merged=await rpc('bite_owner_pos_draft_v1',{...args(randomUUID(),{id:saved.id,revision:moved.revision,table_id:table1.id,merge_id:split.split_id,merge_revision:targetMoved.revision}),p_action:'move'});assert.equal(merged.status,'merged');
  const mergedRow=(await admin.query('select * from restaurant_pos_drafts where id=$1',[split.split_id])).rows[0];assert.equal(Number(mergedRow.payload.discountPaise),101);assert.equal(mergedRow.payload.lines.reduce((n,l)=>n+l.qty,0),4);
  await rpc('bite_owner_pos_draft_v1',{...args(randomUUID(),{id:mergedRow.id,revision:mergedRow.owner_revision,reason:'Owner discarded draft'}),p_action:'void'});
  await expectFail(()=>admin.query('delete from restaurant_pos_drafts where id=$1',[mergedRow.id]),/history cannot be changed/);
  report.push('Held save/split/move/merge/void persists with revisions, source audit and exact discount/quantity conservation');
  // Shared addon mutation and existing item compare-and-set.
  const addon=await rpc('bite_owner_addon_save_v1',args(randomUUID(),{id:null,name:'Synthetic butter',price:'15.10',available:true}));assert.ok(addon.id);
  const ad=(await admin.query('select * from menu_option_choices where id=$1',[addon.id])).rows[0];await rpc('bite_owner_addon_save_v1',args(randomUUID(),{id:ad.id,revision:ad.owner_revision,name:ad.name,price:'15.10',available:false}));await expectFail(()=>rpc('bite_owner_addon_save_v1',args(randomUUID(),{id:ad.id,revision:ad.owner_revision,name:ad.name,price:'15.10',available:true})),/changed/);
  report.push('Shared addon save/toggle uses actual group/choice rows and rejects stale revision');
  const freshItem=(await admin.query('select * from menu_items where id=$1',[item.id])).rows[0],freshGroup=(await admin.query('select owner_revision from menu_option_groups where id=$1',[freshItem.owner_variant_group_id])).rows[0];
  const editMenu={id:item.id,revision:freshItem.owner_revision,variant_revision:freshGroup.owner_revision,name:'Synthetic Paneer',category_id:freshItem.category_id,category_name:'Synthetic mains',dietary_type:'veg',available:true,code:'P01',description:'Updated real canonical item',favourite:true,channels:{pos:true,online:true,qr:true,room:true},variants:variants.map(v=>({id:v.id,name:v.name,price:String(Number(freshItem.price)+Number(v.price_delta))})),addon_ids:[]};
  await rpc('bite_owner_menu_save_v1',args(randomUUID(),editMenu));
  assert.equal((await admin.query('select description from menu_items where id=$1',[item.id])).rows[0].description,editMenu.description);
  await expectFail(()=>rpc('bite_owner_menu_save_v1',args(randomUUID(),editMenu)),/Dish changed/);
  const liveTable=(await admin.query('select * from restaurant_tables where id=$1',[table1.id])).rows[0];
  await rpc('bite_owner_table_v1',args(randomUUID(),{id:liveTable.id,revision:liveTable.owner_revision,name:liveTable.table_name,seats:6,area:'QA terrace',reserved:true}));
  const revisedTable=(await admin.query('select * from restaurant_tables where id=$1',[table1.id])).rows[0];assert.equal(revisedTable.seats,6);assert.equal(revisedTable.owner_reserved,true);
  await expectFail(()=>rpc('bite_owner_table_v1',args(randomUUID(),{id:liveTable.id,revision:liveTable.owner_revision,name:liveTable.table_name,seats:4,area:'QA',reserved:false})),/changed/);
  report.push('Full existing menu/serving edit and table reservation update use canonical rows and reject stale revisions');

  // Public direct SELECT and actual quote respect channel rules. QR gets a
  // dedicated explicit read, never a new customer-ordering route.
  await admin.query('update menu_items set owner_online=false,owner_qr=true where id=$1',[item.id]);await peer.query('reset role');await peer.query('set role anon');await peer.query("select set_config('request.jwt.claim.sub','',false)");
  assert.equal((await peer.query('select id from menu_items where id=$1',[item.id])).rows.length,0);
  assert.equal((await peer.query('select id from menu_option_choices where id=$1',[variants[0].id])).rows.length,0);
  await expectFail(()=>rpc('bite_quote_menu_options_v2',{p_restaurant_id:ids.rid,p_lines:selection},peer),/unavailable/);
  const qr=await rpc('bite_public_menu_v1',{p_restaurant_id:ids.rid,p_channel:'qr'},peer);assert.ok(qr.items.some(x=>x.id===item.id));
  await admin.query('update menu_items set owner_qr=false,owner_pos=false,owner_room=true where id=$1',[item.id]);const roomHidden=await rpc('bite_public_menu_v1',{p_restaurant_id:ids.rid,p_channel:'qr'},peer);assert.ok(!roomHidden.items.some(x=>x.id===item.id));await auth(peer);await expectFail(()=>rpc('bite_owner_pos_quote_v1',{p_restaurant_id:ids.rid,p_property_id:ids.pid,p_lines:selection,p_service:'takeaway'}),/unavailable/);assert.ok(await rpc('bite_owner_pos_quote_v1',{p_restaurant_id:ids.rid,p_property_id:ids.pid,p_lines:selection,p_service:'room-service'}));
  await admin.query('update menu_items set owner_online=true,owner_qr=true,owner_pos=true where id=$1',[item.id]);
  report.push('Anonymous direct menu/options and online quote hide room/QR-only data; explicit QR read and authorized room quote remain correct');
  // POS refunds record actual money returned; no provider transfer code exists.
  const requested=await rpc('bite_owner_refund_v1',{...args(randomUUID(),{order_id:issued.order_id,amount:'25.50',reason:'Synthetic item return'}),p_action:'request'});
  await expectFail(()=>rpc('bite_owner_refund_v1',{...args(randomUUID(),{id:requested.id,method:'Cash',date:today,money_returned:'no'}),p_action:'approve'}),/actually been returned/);
  const refundId=randomUUID(),refundArgs={...args(refundId,{id:requested.id,method:'Cash',date:today,money_returned:'yes',note:'Cash returned to customer'}),p_action:'approve'},returned=await rpc('bite_owner_refund_v1',refundArgs);assert.ok(returned.refund_id);assert.deepEqual(await rpc('bite_owner_refund_v1',refundArgs),returned);
  const refundRow=(await admin.query('select * from restaurant_order_refunds where id=$1',[returned.refund_id])).rows[0];assert.equal(Number(refundRow.refund_amount),25.50);assert.equal(Number(refundRow.cancelled_sale_amount),25.50);
  await expectFail(()=>rpc('bite_owner_refund_v1',{...args(randomUUID(),{order_id:issued.order_id,amount:'190.00',reason:'Over refund'}),p_action:'request'}),/actually collected/);
  report.push('Refund request/Owner approval records bounded actual returned money and separate sale cancellation exactly once');
  // Online paid gate + metadata and actual delivery guard.
  const online=randomUUID();await admin.query("insert into orders(id,restaurant_id,order_code,channel,amount,status,delivery_type,created_by)values($1,$2,$3,'Own Platform',100,'Received','pickup',$4)",[online,ids.rid,'ONLINE-'+online,ids.owner]);await admin.query("insert into order_financials(order_id,restaurant_id,channel,customer_payable_amount,payment_status)values($1,$2,'Own Platform',100,'unpaid')",[online,ids.rid]);
  await expectFail(()=>rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:online,status:'Received',eta:20,note:'Prepare'}),p_action:'accept'}),/Verified paid/);
  await admin.query("update order_financials set payment_status='paid' where order_id=$1",[online]);await rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:online,status:'Received',eta:20,note:'Less spice'}),p_action:'accept'});assert.equal((await admin.query('select status from orders where id=$1',[online])).rows[0].status,'Preparing');
  await expectFail(()=>rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:online,status:'Received'}),p_action:'ready'}),/changed/);
  await rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:online,status:'Preparing'}),p_action:'ready'});await rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:online,status:'Ready',receiver:'Synthetic Guest',confirmed:'yes'}),p_action:'handover'});assert.equal((await admin.query('select status from orders where id=$1',[online])).rows[0].status,'Completed');
  const delivery=randomUUID();await admin.query("insert into orders(id,restaurant_id,order_code,channel,amount,status,delivery_type,created_by)values($1,$2,$3,'Own Platform',100,'Received','delivery',$4)",[delivery,ids.rid,'DELIVERY-'+delivery,ids.owner]);await admin.query("insert into order_financials(order_id,restaurant_id,channel,customer_payable_amount,payment_status)values($1,$2,'Own Platform',100,'paid')",[delivery,ids.rid]);await rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:delivery,status:'Received',eta:15}),p_action:'accept'});await rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:delivery,status:'Preparing'}),p_action:'ready'});await expectFail(()=>rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:delivery,status:'Ready',receiver:'Synthetic courier',confirmed:'yes'}),p_action:'handover'}),/handoff link/);
  report.push('Online actions enforce verified paid gate, exact expected status, persistent ETA and actual delivery handoff requirement');

  {
  // P077/P078: exact same request replay after a discarded response and competing
  // independent authorized Owner sessions; do not weaken the Owner-only guard.
  const retryOrder=randomUUID();
  await admin.query("insert into orders(id,restaurant_id,order_code,channel,amount,status,delivery_type,created_by)values($1,$2,$3,'Own Platform',100,'Received','pickup',$4)",[retryOrder,ids.rid,'RETRY-ACCEPT-'+retryOrder,ids.owner]);
  await admin.query("insert into order_financials(order_id,restaurant_id,channel,customer_payable_amount,payment_status)values($1,$2,'Own Platform',100,'paid')",[retryOrder,ids.rid]);
  const acceptArgs={...args(randomUUID(),{id:retryOrder,status:'Received',eta:20,note:'Synthetic single preparation'}),p_action:'accept'};
  const replay=await rpc('bite_owner_order_action_v1',acceptArgs); // simulate committed response lost on transport
  const readPrep=async id=>(await admin.query('select * from bite_owner_order_preparation where order_id=$1',[id])).rows;
  const readOrder=async id=>(await admin.query('select status,status_note from orders where id=$1',[id])).rows[0];
  const prepBefore=await readPrep(retryOrder);
  assert.equal(prepBefore.length,1);assert.equal(replay.status,'Preparing');
  assert.deepEqual(await rpc('bite_owner_order_action_v1',acceptArgs,peer),replay);
  assert.deepEqual(await readPrep(retryOrder),prepBefore);assert.equal((await readOrder(retryOrder)).status,'Preparing');
  report.push('P077 exact request replay after simulated lost acceptance response retains one preparation and Preparing state');
  const race=randomUUID();
  await admin.query("insert into orders(id,restaurant_id,order_code,channel,amount,status,delivery_type,created_by)values($1,$2,$3,'Own Platform',100,'Received','pickup',$4)",[race,ids.rid,'RACE-ACCEPT-'+race,ids.owner]);
  await admin.query("insert into order_financials(order_id,restaurant_id,channel,customer_payable_amount,payment_status)values($1,$2,'Own Platform',100,'paid')",[race,ids.rid]);
  const raceArgs=eta=>({...args(randomUUID(),{id:race,status:'Received',eta,note:'Synthetic competing accept'}),p_action:'accept'});
  const raced=await Promise.allSettled([rpc('bite_owner_order_action_v1',raceArgs(15)),rpc('bite_owner_order_action_v1',raceArgs(25),peer)]);
  assert.equal(raced.filter(x=>x.status==='fulfilled').length,1);
  const denied=raced.find(x=>x.status==='rejected');assert.match(denied.reason.message,/status changed|reload/i);
  assert.equal((await readOrder(race)).status,'Preparing');assert.equal((await readPrep(race)).length,1);
  report.push('P078 two concurrent authorized Owner sessions with independent request keys commit only one acceptance and preparation');
  // P081: use the synthetic delivery link fixture only; test that a real
  // Handed Over order cannot be cancelled via the ordinary online action.
  await admin.query("insert into restaurant_delivery_handoffs(order_id,restaurant_id,is_active,expires_at)values($1,$2,true,now()+interval '10 minutes')",[delivery,ids.rid]);
  await rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:delivery,status:'Ready',receiver:'Synthetic courier',confirmed:'yes'}),p_action:'handover'});
  const deliveryBefore=await readOrder(delivery),deliveryPrep=await readPrep(delivery),financialBefore=(await admin.query('select * from order_financials where order_id=$1',[delivery])).rows;
  const refundBefore=(await admin.query('select count(*)::int n from restaurant_order_refunds where order_id=$1',[delivery])).rows[0].n;
  assert.equal(deliveryBefore.status,'Handed Over');
  await expectFail(()=>rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:delivery,status:'Handed Over',note:'Synthetic late cancellation'}),p_action:'cancel'}),/active order|cancellation/i);
  await expectFail(()=>rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:online,status:'Completed',note:'Synthetic late cancellation'}),p_action:'cancel'}),/active order|cancellation/i);
  assert.deepEqual(await readOrder(delivery),deliveryBefore);assert.deepEqual(await readPrep(delivery),deliveryPrep);
  assert.deepEqual((await admin.query('select * from order_financials where order_id=$1',[delivery])).rows,financialBefore);
  assert.equal((await admin.query('select count(*)::int n from restaurant_order_refunds where order_id=$1',[delivery])).rows[0].n,refundBefore);
  report.push('P081 late cancel after handover or completed pickup rejected; delivery status, preparation, financial snapshot and refund rows unchanged');
  }

  await admin.query('alter table order_financials enable row level security');
  await admin.query("create policy qa_finance_owner_read on order_financials for select to authenticated using(public.has_restaurant_role(restaurant_id,array['owner']))");
  await admin.query("update bite_property_members set permissions=array_append(permissions,'orders_manage') where property_id=$1 and user_id=$2",[ids.pid,ids.staff]);
  await auth(peer,ids.staff);assert.equal((await peer.query('select * from order_financials where order_id=$1',[online])).rows.length,0);
  const signals=await rpc('bite_owner_order_signals_v1',{p_restaurant_id:ids.rid,p_property_id:ids.pid,p_order_ids:[online,delivery]},peer);
  assert.equal(signals.length,2);assert(signals.every(x=>x.payment_confirmed===true));assert.deepEqual(Object.keys(signals[0]).sort(),['order_id','payment_confirmed']);
  await expectFail(()=>rpc('bite_owner_order_action_v1',{...args(randomUUID(),{id:delivery,status:'Handed Over',receiver:'Synthetic',confirmed:'yes'}),p_action:'handover'},peer),/Owner/);
  await admin.query("update order_financials set payment_status='partially_refunded' where order_id=$1",[online]);
  const refundedSignal=await rpc('bite_owner_order_signals_v1',{p_restaurant_id:ids.rid,p_property_id:ids.pid,p_order_ids:[online]},peer);assert.equal(refundedSignal[0].payment_confirmed,false,'Signal matches paid-only accept guard');
  await admin.query("update order_financials set payment_status='paid' where order_id=$1",[online]);
  await admin.query('update bite_property_members set active=false where property_id=$1 and user_id=$2',[ids.pid,ids.staff]);
  await expectFail(()=>rpc('bite_owner_order_signals_v1',{p_restaurant_id:ids.rid,p_property_id:ids.pid,p_order_ids:[online]},peer),/not permitted/);
  await admin.query('update bite_property_members set active=true where property_id=$1 and user_id=$2',[ids.pid,ids.staff]);await auth(peer);
  report.push('Order staff receive only scoped paid signals while full finance remains RLS-denied; revoked scope and existing Owner-only status guard remain enforced');

  const review=randomUUID();await admin.query("insert into restaurant_reviews(id,restaurant_id,order_id,rating,review,status)values($1,$2,$3,5,'Synthetic review','Published')",[review,ids.rid,online]);const dr=await rpc('bite_owner_review_draft_v1',args(randomUUID(),{id:review,revision:null,response:'Private reply draft'}));assert.equal(dr.published,false);assert.equal((await admin.query('select response from restaurant_reviews where id=$1',[review])).rows[0].response,null);assert.equal((await admin.query('select response from bite_owner_review_drafts where review_id=$1',[review])).rows[0].response,'Private reply draft');
  report.push('Review draft persists privately and does not call or simulate public publication');
  // Real source-day advisory serialization: closing holds the lock while a
  // simultaneous POS issue waits, then the issue rejects and rolls back fully.
  await auth(peer);await peer.query('begin');const totals=(await admin.query("select coalesce(sum(case direction when 'in' then amount else -amount end),0) amount from restaurant_cashbook_entries where restaurant_id=$1 and entry_date=$2 and payment_method='Cash'",[ids.rid,today])).rows[0].amount;
  await rpc('close_restaurant_cashbook_day',{p_restaurant_id:ids.rid,p_close_date:today,p_opening_cash:'0',p_counted_cash:totals,p_notes:null},peer);
  const raceId=randomUUID(),raceIssue={...issue,order_code:'CLOSE-RACE-'+raceId};let settled=false;const pending=rpc('bite_owner_pos_issue_v1',args(raceId,raceIssue)).then(v=>{settled=true;return{v};},e=>{settled=true;return{e};});
  await new Promise(r=>setTimeout(r,50));assert.equal(settled,false,'POS must wait for closing transaction');await peer.query('commit');const race=await pending;assert.match(race.e?.message||'',/closed/);assert.equal((await admin.query('select count(*)::int n from orders where order_code=$1',[raceIssue.order_code])).rows[0].n,0);assert.equal((await admin.query('select count(*)::int n from bite_owner_restaurant_requests where request_id=$1',[raceId])).rows[0].n,0);
  report.push('Concurrent real cashbook closing wins the shared lock; late split issue rolls back order, receipts and request');
  const issuedReq=(await admin.query('select request_id from bite_owner_pos_issue_details where order_id=$1',[issued.order_id])).rows[0].request_id;
  await admin.query('insert into bite_owner_room_pos_snapshots(order_id,restaurant_id,property_id,request_id,folio_id,quote) values($1,$2,$3,$4,$5,$6)',[issued.order_id,ids.rid,ids.pid,issuedReq,randomUUID(),{lines:[]}]);
  const scopedTables=['bite_owner_restaurant_requests','bite_owner_restaurant_events','bite_owner_pos_issue_details','bite_owner_refund_requests','bite_owner_room_pos_snapshots'];
  for(const table of scopedTables)assert((await c.query(`select count(*)::int n from public.${table} where property_id=$1`,[ids.pid])).rows[0].n>0,table+' visible with active membership');
  await admin.query('update bite_property_members set active=false where property_id=$1 and user_id=$2',[ids.pid,ids.owner]);
  assert.equal((await c.query("select private.bite_restaurant_staff_can($1,'restaurant_pos') ok",[ids.rid])).rows[0].ok,true,'Legacy restaurant Owner shortcut is deliberately preserved in fixture');
  for(const table of scopedTables)assert.equal((await c.query(`select count(*)::int n from public.${table} where property_id=$1`,[ids.pid])).rows[0].n,0,table+' denied after property revocation');
  await expectFail(()=>rpc('bite_owner_pos_issue_v1',args(issuedReq,issue)),/not permitted/);
  await admin.query('update bite_property_members set active=true where property_id=$1 and user_id=$2',[ids.pid,ids.owner]);
  report.push('All five new property-bearing read policies and prior-command replay reject revoked property membership even while restaurant Owner remains');

 }finally{await peer.end();}
}

function exactFunction(file,name){
 const source=read(file),match=new RegExp('create(?: or replace)? function public\\.'+name+'\\s*\\(','i').exec(source);
 assert(match,'Missing canonical fixture function '+name);
 const start=match.index,tail=source.slice(start),body=/\bas\s+(\$[a-z0-9_]*\$)/i.exec(tail);
 assert(body,'Missing function body '+name);
 const close=tail.indexOf(body[1],body.index+body[0].length);
 assert(close>0,'Missing function end '+name);
 return tail.slice(0,close+body[1].length)+';';
}
async function runWeekly({item,selection}){
 await admin.query(read('scripts/fixtures/owner_pro_restaurant_hours.sql'));
 for(const [file,name]of [
  ['supabase/migrations/20261109152400_bite_deep_qa_owner_checkout_guards.sql','bite_prepare_live_checkout'],
  ['supabase/migrations/20261109201541_bite_launch_completion.sql','bite_prepare_checkout_v2'],
  ['supabase/migrations/20261115180752_bite_scheduled_delivery_opt_in_snapshot_v1.sql','bite_validate_scheduled_delivery_v1'],
  ['supabase/migrations/20261115180752_bite_scheduled_delivery_opt_in_snapshot_v1.sql','bite_prepare_scheduled_checkout_v1'],
  ['supabase/migrations/20261109201541_bite_launch_completion.sql','bite_storefront']
 ])await admin.query(exactFunction(file,name));
 await admin.query(read('supabase/migrations/20261113142750_bite_checkout_v3_priced_candidate_locked.sql'));
 await admin.query(read('supabase/migrations/20261115213814_bite_scheduled_future_hours_v1.sql'));
 await admin.query(read('supabase/migrations/20261130024641_owner_professional_weekday_hours.sql'));
 const w=async(days,open,close,at)=>(await admin.query('select private.bite_owner_weekday_open($1::smallint[],$2::time,$3::time,$4::timestamptz) as open',[days,open,close,at])).rows[0].open;
 assert.equal(await w([1],'18:00','02:00','2026-11-30T18:00:00Z'),true);// Monday 23:30 IST
 assert.equal(await w([1],'18:00','02:00','2026-11-30T19:00:00Z'),true);// Tuesday 00:30 belongs to Monday
 assert.equal(await w([1],'18:00','02:00','2026-12-01T14:00:00Z'),false);// Tuesday evening
 assert.equal(await w([1],'18:00','02:00','2026-11-29T19:00:00Z'),false);// Monday 00:30 belongs to Sunday
 assert.equal(await w([7],'18:00','02:00','2026-11-29T19:00:00Z'),true);
 assert.equal(await w([],'00:00','24:00','2026-11-30T12:00:00Z'),false);
 assert.equal(await w([1],null,null,'2026-11-30T12:00:00Z'),true);
 report.push('Weekly schedule validates ISO weekdays and overnight previous-opening-day semantics, including Sunday/Monday rollover');
 await expectFail(()=>c.query('update restaurants set owner_open_weekdays=$1::smallint[] where id=$2',[[1,1],ids.rid]),/check constraint/);
 await expectFail(()=>c.query('update restaurants set owner_open_weekdays=$1::smallint[] where id=$2',[[8],ids.rid]),/check constraint/);
 await expectFail(()=>c.query('update restaurants set owner_open_weekdays=$1::smallint[] where id=$2',[[1,null],ids.rid]),/check constraint/);
 await auth(c,ids.staff);await expectFail(()=>c.query('update restaurants set owner_open_weekdays=$1::smallint[] where id=$2',[[1],ids.rid]),/Only.*Owner/);await auth(c);
 await c.query('update restaurants set owner_open_weekdays=$1::smallint[] where id=$2',[[],ids.rid]);
 const cart=[{menu_item_id:item.id,quantity:1}],live={p_restaurant_id:ids.rid,p_delivery_type:'pickup',p_address_id:null,p_customer_note:'',p_items:cart};
 await expectFail(()=>rpc('bite_prepare_live_checkout',live),/closed on the selected business day/);
 await expectFail(()=>rpc('bite_prepare_live_checkout',{...live,p_delivery_type:'delivery'}),/closed on the selected business day/);
 await admin.query("insert into customer_contact_profiles values($1,'Synthetic customer','9000000000')",[ids.owner]);
 const candidate={p_restaurant_id:ids.rid,p_delivery_type:'pickup',p_address_id:null,p_customer_note:'',p_lines:selection,p_coupon_code:null,p_checkout_key:randomUUID()};
 await expectFail(()=>rpc('bite_prepare_checkout_v3_priced_candidate',candidate),/permission denied/);
 await admin.query("select set_config('request.jwt.claim.sub',$1,false)",[ids.owner]);
 await expectFail(()=>rpc('bite_prepare_checkout_v3_priced_candidate',candidate,admin),/closed on the selected business day/);
 await admin.query("select set_config('request.jwt.claim.sub','',false)");
 const future=(await admin.query("select (((now() at time zone 'Asia/Kolkata')::date+1)+time '12:00') at time zone 'Asia/Kolkata' as at")).rows[0].at;
 await expectFail(()=>rpc('bite_validate_scheduled_delivery_v1',{p_restaurant_id:ids.rid,p_scheduled_for:future}),/closed on the selected business day/);
 assert.equal((await admin.query('select count(*)::int n from bite_live_checkout_intents')).rows[0].n,0);
 await c.query('update restaurants set owner_open_weekdays=$1::smallint[] where id=$2',[[1,2,3,4,5,6,7],ids.rid]);
 assert.equal(await rpc('bite_validate_scheduled_delivery_v1',{p_restaurant_id:ids.rid,p_scheduled_for:future}),true);
 assert.ok(await rpc('bite_prepare_live_checkout',live));
 const storefront=await rpc('bite_storefront',{p_postal_code:null});
 assert.deepEqual(storefront.restaurants.find(x=>x.id===ids.rid).owner_open_weekdays,[1,2,3,4,5,6,7]);
 const defined=(await admin.query("select pg_get_functiondef('public.bite_prepare_live_checkout(uuid,text,uuid,text,jsonb)'::regprocedure) source")).rows[0].source;
 assert.match(defined,/v_scheduled_for is null and v_restaurant\.is_temporarily_closed/);
 assert.match(defined,/v_scheduled_for is null and v_restaurant\.opening_time is not null/);
 report.push('Closed-all weekdays block actual ASAP, delivery, scheduled and priced-candidate guards before intent creation; Owner ACL, unchanged daily guard and public data verified');
}

main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{await c?.end().catch(()=>{});await admin?.end().catch(()=>{});});
