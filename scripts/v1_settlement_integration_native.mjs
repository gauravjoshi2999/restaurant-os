// New combined-candidate compatibility only. No provider calls, production data, or historical test execution.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {root,loadLocalConfig,connect,api,rpc,expectOK,evidence} from './owner_pro_supabase_lib.mjs';
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const config=await loadLocalConfig(process.argv[2]);
const db=await connect(config);
const checks=[];
const pass=name=>{checks.push(name);console.log('PASS '+name)};
const pinned=[
 ['docs/sql/universal_property_directory_candidate.sql','c27b8b7740f009a5682a727ee8afa5fd1c64811b'],
 ['docs/sql/property_public_presence_candidate.sql','5e232facd06c52b39bc0ae9d3296947963a39563'],
 ['docs/sql/property_stay_preview_mapping_candidate.sql','5aefd2f11723003a41a574fb5780adf183f2ede1'],
 ['docs/sql/live_checkout_durable_guard_candidate.sql','1bee0a4246781b63cf53be949d8503d98da86967'],
 ['supabase/verified_refund_observation_candidate.sql','fc36a3e7f78faeaee954c0b3fe951151c4350b43'],
 ['supabase/weekly_settlement_drafts.sql','9d8713fcadf90dd644332605bca8365a69f636ed'],
 ['scripts/weekly_settlement_atomic_pg_test.py','418863f1d5eb355112c6bfa6cf25d67794981d7f'],
 ['scripts/weekly_settlement_lock_pg_test.py','c7b474207987ebc92e9df64f9e51544ae952e661']
];
const contents=new Map();
for(const [path,expected] of pinned){
 const bytes=await readFile(root+path);
 const actual=createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex');
 assert.equal(actual,expected,'Changed reviewed blob: '+path);
 contents.set(path,bytes.toString('utf8'));
}
const unrelatedRoutines=async()=> (await db.query("select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) args,md5(pg_get_functiondef(p.oid)) body,p.proacl::text acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private','bite_private','auth','storage') and p.prokind in ('f','p','w') and not (n.nspname='public' and p.proname in ('record_order_payment_reconciliation','create_weekly_settlement_draft','bite_hold_draft_on_refund')) order by 1,2,3")).rows;
const unrelatedTriggers=async()=> (await db.query("select n.nspname,c.relname,t.tgname,pg_get_triggerdef(t.oid) definition,t.tgenabled from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private','bite_private','auth','storage') and not t.tgisinternal and not(n.nspname='public' and c.relname='bite_refund_jobs' and t.tgname='bite_hold_draft_on_refund') order by 1,2,3")).rows;
async function account(label){
 const email='settlement-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 const u=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Synthetic '+label}}}),'create disposable account');
 const session=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'disposable login');
 return {id:u.id,token:session.access_token};
}
try {
 // Install exact already-tested dependencies, without executing their prior assertions.
 await db.query('BEGIN');
 try{
  for(const [path] of pinned.slice(0,4)){
   let sql=contents.get(path);
   if(path.includes('durable_guard'))sql=sql.replace(/^begin;$/mi,'').replace(/^commit;$/mi,'');
   await db.query(sql);
  }
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e}
 await db.query(contents.get(pinned[4][0]));
 const functionsBefore=await unrelatedRoutines(), triggersBefore=await unrelatedTriggers();
 await db.query(contents.get(pinned[5][0]));
 assert.deepEqual(await unrelatedRoutines(),functionsBefore,'Settlement installation changed an unrelated routine or its grant');
 assert.deepEqual(await unrelatedTriggers(),triggersBefore,'Settlement installation changed unrelated triggers');
 const contract=(await db.query("select (select count(*)::int from pg_trigger where tgrelid='public.bite_refund_jobs'::regclass and tgname='bite_hold_draft_on_refund' and tgenabled='O' and tgfoid='public.bite_hold_draft_on_refund()'::regprocedure) trigger_count, has_function_privilege('anon','public.bite_hold_draft_on_refund()','EXECUTE') trigger_anon,has_function_privilege('authenticated','public.bite_hold_draft_on_refund()','EXECUTE') trigger_user,has_function_privilege('anon','public.bite_record_verified_refund_observation(uuid,text,text,numeric,text)','EXECUTE') refund_anon,has_function_privilege('authenticated','public.bite_record_verified_refund_observation(uuid,text,text,numeric,text)','EXECUTE') refund_user,has_function_privilege('service_role','public.bite_record_verified_refund_observation(uuid,text,text,numeric,text)','EXECUTE') refund_service")).rows[0];
 assert.deepEqual(contract,{trigger_count:1,trigger_anon:false,trigger_user:false,refund_anon:false,refund_user:false,refund_service:true});
 pass('Exact settlement candidate installs on full reviewed combined catalog; unrelated definitions, ACLs and triggers unchanged');
 await db.query("notify pgrst, 'reload schema'");
 // Fixture setup only: native accounts and a consented outlet. No old test groups invoked.
 const owner=await account('owner'),admin=await account('admin'),customer=await account('customer');
 await db.query('insert into public.platform_admins(user_id) values($1)',[admin.id]);
 const p=await rpc(config,owner,'bite_create_property',{p_name:'Synthetic Settlement Kitchen',p_type:'restaurant',p_request:randomUUID()});
 const rid=(await rpc(config,owner,'bite_property_command',{p_property:p,p_action:'outlet_application',p_payload:{name:'Synthetic Settlement Kitchen',city:'Synthetic City',address:'Synthetic address',phone:'9000000000',contact_person:'Synthetic Owner'},p_request:randomUUID()})).id;
 expectOK(await api(config,owner,'/rest/v1/restaurants?id=eq.'+rid,{method:'PATCH',body:{accepts_pickup:true,accepts_delivery:false,minimum_order_amount:0,opening_time:'00:00',closing_time:'00:00',is_temporarily_closed:false}}),'fixture outlet');
 expectOK(await api(config,owner,'/rest/v1/menu_items',{method:'POST',body:{restaurant_id:rid,name:'Synthetic Meal',price:200,is_available:true,dietary_type:'veg',is_vegetarian:true}}),'fixture menu');
 async function review(action){
  const row=expectOK(await api(config,admin,'/rest/v1/restaurants?id=eq.'+rid+'&select=updated_at'),'fixture revision')[0];
  return rpc(config,admin,'bite_super_admin_review_v1',{p_restaurant_id:rid,p_action:action,p_note:'Synthetic settlement integration',p_expected_updated_at:row.updated_at});
 }
 await review('approve');
 await rpc(config,owner,'bite_property_listing_command_v1',{p_property:p,p_channel:'restaurant',p_outlet:rid,p_action:'consent',p_expected:0,p_note:''});
 await review('publish');
 // Seed an existing completed, paid historical order and issued draft, strictly synthetic.
 // No real session, payment, refund, payout, or Cashfree request is made.
 const order=randomUUID(),intent=randomUUID(),financial=randomUUID(),settlement=randomUUID(),job=randomUUID();
 const ref='bite_rf_'+job.replaceAll('-','');
 await db.query('BEGIN');
 try{
  await db.query("select set_config('request.jwt.claim.role','service_role',true),set_config('request.jwt.claims','{\"role\":\"service_role\"}',true),set_config('app.verified_checkout_activation','true',true)");
  await db.query("insert into public.orders(id,restaurant_id,order_code,channel,amount,status,order_date,created_by,customer_id,delivery_type,is_demo) values($1,$2,$3,'Own Platform',200,'Received','2020-01-02 10:00:00+05:30',$4,$4,'pickup',false)",[order,rid,'SYN-'+order,customer.id]);
  for(const state of ['Accepted','Preparing','Ready','Handed Over','Completed'])await db.query('update public.orders set status=$2 where id=$1',[order,state]);
  await db.query("insert into public.bite_live_checkout_intents(id,customer_id,restaurant_id,amount,currency,status,provider_order_id,activated_order_id,delivery_type,provider_attempted_at) values($1,$2,$3,200,'INR','activated',$4,$5,'pickup','2020-01-02 10:00:00+05:30')",[intent,customer.id,rid,'bite_live_'+intent.replaceAll('-',''),order]);
  await db.query("insert into public.order_financials(id,order_id,restaurant_id,channel,food_subtotal,commissionable_food_value,commission_rate,commission_amount,customer_payable_amount,payment_status,provider_fee_actual,settlement_status,is_demo) values($1,$2,$3,'Own Platform',200,200,10,20,200,'paid',2,'included',false)",[financial,order,rid]);
  await db.query("insert into public.restaurant_settlements(id,restaurant_id,period_start,period_end,gross_order_value,commission_total,provider_fees_actual,net_payable,status) values($1,$2,'2020-01-01','2020-01-07',200,20,2,178,'draft')",[settlement,rid]);
  await db.query("insert into public.restaurant_settlement_items(settlement_id,order_financial_id,order_amount,commission_amount,provider_fee_actual,refund_amount) values($1,$2,200,20,2,0)",[settlement,financial]);
  await db.query("insert into public.bite_refund_jobs(id,order_id,restaurant_id,customer_id,amount,reason,status,provider_refund_id,provider_status) values($1,$2,$3,$4,25,'Synthetic historical refund','rejected',$5,'NOT_INITIATED')",[job,order,rid,customer.id,ref]);
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e}
 await rpc(config,owner,'bite_property_listing_command_v1',{p_property:p,p_channel:'restaurant',p_outlet:rid,p_action:'pause',p_expected:1,p_note:''});
 const snapshot=async()=> (await db.query("select to_jsonb(s)-'status' as header,to_jsonb(si) as item,s.status, f.payment_status,f.refund_amount_actual::text refund,j.status job_status,j.provider_status,i.status checkout_status,i.activated_order_id,r.is_published from public.restaurant_settlements s join public.restaurant_settlement_items si on si.settlement_id=s.id join public.order_financials f on f.id=si.order_financial_id join public.bite_refund_jobs j on j.order_id=f.order_id join public.bite_live_checkout_intents i on i.activated_order_id=f.order_id join public.restaurants r on r.id=s.restaurant_id where s.id=$1",[settlement])).rows[0];
 const before=await snapshot();
 assert.equal(before.status,'draft');assert.equal(before.is_published,false);assert.equal(before.refund,'0.00');
 // The service observation RPC is the actual integrated upstream writer of the new trigger.
 const result=await rpc(config,{token:config.SERVICE_ROLE_KEY},'bite_record_verified_refund_observation',{p_job_id:job,p_provider_refund_id:ref,p_status:'SUCCESS',p_amount:25,p_currency:'INR'});
 assert.equal(result,'succeeded');
 const after=await snapshot();
 assert.deepEqual(after.header,before.header);assert.deepEqual(after.item,before.item);
 assert.equal(after.status,'on_hold');assert.equal(after.payment_status,'partially_refunded');assert.equal(Number(after.refund),25);
 assert.equal(after.job_status,'succeeded');assert.equal(after.provider_status,'SUCCESS');
 assert.equal(after.checkout_status,'activated');assert.equal(after.activated_order_id,order);assert.equal(after.is_published,false);
 pass('Native service refund observation on paused outlet holds existing draft, preserves issued snapshot and activated checkout');
 assert.equal(checks.length,2);
 await evidence('v1-settlement-integration-native',{status:'passed',checks,scope:'new combined compatibility only; local native Auth/PostgREST and synthetic historical refund observation',oldTestsRerun:0,realProviderCalls:0});
 console.log('V1_SETTLEMENT_INTEGRATION_2_PASS');
}catch(e){await evidence('v1-settlement-integration-native',{status:'failed',checks,oldTestsRerun:0,realProviderCalls:0});throw e}finally{await db.end()}
