// New integration only; production data/provider calls prohibited.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile,writeFile,unlink } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { root,loadLocalConfig,connect,api,rpc,expectOK,evidence } from './owner_pro_supabase_lib.mjs';
const config=await loadLocalConfig(process.argv[2]);
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const db=await connect(config),checks=[];
const remainingOnly=process.env.BITE_COMBINED_FOOD_REMAINING_ONLY==='1';
const done=n=>{checks.push(n);console.log('PASS '+n)};
const call=(a,n,b)=>rpc(config,a,n,b);
const command=(a,p,action,payload)=>call(a,'bite_property_command',{p_property:p,p_action:action,p_payload:payload,p_request:randomUUID()});
const tmp=join(process.env.RUNNER_TEMP,'bite-combined-food-'+randomUUID()+'.json');
async function account(label){
 const email='combined-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 const u=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Synthetic '+label}}}),'create synthetic user');
 const s=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'native login');
 assert.equal(s.user.id,u.id);return {id:u.id,email,password,token:s.access_token};
}
async function browser(phase,state){
 await writeFile(tmp,JSON.stringify({api:config.API_URL,anon:config.ANON_KEY,...state}),{mode:0o600});
 execFileSync('python',['scripts/v1_combined_food_browser.py',tmp,phase],{cwd:root,stdio:'inherit',timeout:120000});
}
async function patch(a,path,body){return expectOK(await api(config,a,'/rest/v1/'+path,{method:'PATCH',body,headers:{Prefer:'return=representation'}}),path)}
async function outlet(owner,admin,name,publish){
 const p=await call(owner,'bite_create_property',{p_name:name,p_type:'restaurant',p_request:randomUUID()});
 const rid=(await command(owner,p,'outlet_application',{name,city:'Synthetic City',address:'Synthetic test address',phone:'9000000000',contact_person:'Synthetic Owner'})).id;
 await patch(owner,'restaurants?id=eq.'+rid,{accepts_pickup:true,accepts_delivery:false,minimum_order_amount:0,opening_time:'00:00',closing_time:'00:00',is_temporarily_closed:false});
 const menu=expectOK(await api(config,owner,'/rest/v1/menu_items',{method:'POST',body:{restaurant_id:rid,name:name+' Meal',price:125,is_available:true,dietary_type:'veg',is_vegetarian:true},headers:{Prefer:'return=representation'}}),'synthetic menu')[0].id;
 const review=async action=>{const row=expectOK(await api(config,admin,'/rest/v1/restaurants?id=eq.'+rid+'&select=updated_at'),'exact review revision')[0];return call(admin,'bite_super_admin_review_v1',{p_restaurant_id:rid,p_action:action,p_note:'Synthetic combined test',p_expected_updated_at:row.updated_at})};
 await review('approve');
 if(publish){await call(owner,'bite_property_listing_command_v1',{p_property:p,p_channel:'restaurant',p_outlet:rid,p_action:'consent',p_expected:0,p_note:''});await review('publish')}
 return {p,rid,menu,name};
}
try{
 const sources=[
 ['docs/sql/universal_property_directory_candidate.sql','c27b8b7740f009a5682a727ee8afa5fd1c64811b'],
 ['docs/sql/property_public_presence_candidate.sql','5e232facd06c52b39bc0ae9d3296947963a39563'],
 ['docs/sql/property_stay_preview_mapping_candidate.sql','5aefd2f11723003a41a574fb5780adf183f2ede1'],
 ['docs/sql/live_checkout_durable_guard_candidate.sql','1bee0a4246781b63cf53be949d8503d98da86967']];
 await db.query('BEGIN');try{
  for(const [path,expected] of sources){const bytes=await readFile(root+path);assert.equal(createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex'),expected);let sql=bytes.toString('utf8');if(path.includes('durable_guard'))sql=sql.replace(/^begin;$/mi,'').replace(/^commit;$/mi,'');await db.query(sql);console.log('DEPENDENCY',path,expected)}
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e}
 await db.query("notify pgrst, 'reload schema'");
 console.log('RETAINED_PUBLICATION_PP11_AND_PRIOR_SCOPED_CHECKS; dependency installation only');
 if(!remainingOnly){
 const acl=(await db.query("select has_function_privilege('authenticated','public.bite_claim_live_checkout_v1(uuid,uuid,timestamp with time zone,text)','EXECUTE') u,has_function_privilege('anon','public.bite_claim_live_checkout_v1(uuid,uuid,timestamp with time zone,text)','EXECUTE') a,has_function_privilege('service_role','public.bite_claim_live_checkout_v1(uuid,uuid,timestamp with time zone,text)','EXECUTE') s")).rows[0];
 assert.deepEqual(acl,{u:false,a:false,s:true});
 done('Combined publication and durable checkout SQL installs together; payment claim remains service-only');
 }else console.log('RETAINED_1_COMBINED_SQL_GROUP; no prior group assertions re-executed');
 const owner=await account('owner'),other=await account('other-owner'),admin=await account('admin'),customer=await account('customer');
 await db.query('insert into public.platform_admins(user_id) values($1)',[admin.id]);
 const visible=await outlet(owner,admin,'Synthetic Combined Kitchen',true);
 const second=await outlet(other,admin,'Synthetic Other Kitchen',true);
 const hidden=await outlet(owner,admin,'Synthetic Approved Hidden Kitchen',false);
 const store=await call(null,'bite_storefront',{p_postal_code:null});
 assert.deepEqual(store.restaurants.map(r=>r.id).sort(),[visible.rid,second.rid].sort());
 const menu=expectOK(await api(config,null,'/rest/v1/menu_items?restaurant_id=in.('+visible.rid+','+hidden.rid+')&select=id'),'native anon menu');
 assert.deepEqual(menu.map(x=>x.id),[visible.menu]);
 // Probe the exact projection consumed by the full shell, not only an ID.
 // This separates Data API column/permission failures from browser transport.
 const projection=expectOK(await api(config,null,'/rest/v1/menu_items?select=restaurant_id,name,description,price,is_vegetarian,dietary_type,image_url&is_available=eq.true&limit=1000'),'exact customer storefront menu projection');
 assert.deepEqual(projection.map(x=>x.restaurant_id).sort(),[visible.rid,second.rid].sort());
 console.log('NATIVE_STOREFRONT_SETUP_EXACT_PROJECTION_OK');
 // The actual Customer shell is exercised against native Auth/PostgREST, with readiness
 // response isolated and no payment-session/provider endpoint allowed.
 await browser('request',{customer,visible,second,hidden});
 const rows=(await db.query("select i.id,i.restaurant_id,i.customer_id,i.amount,i.status,i.provider_attempted_at,i.provider_order_id,i.activated_order_id,c.state from public.bite_live_checkout_intents i join public.bite_order_confirmations c on c.intent_id=i.id where i.customer_id=$1",[customer.id])).rows;
 assert.equal(rows.length,1);const intent=rows[0];assert.equal(intent.restaurant_id,visible.rid);assert.equal(Number(intent.amount),125);assert.equal(intent.status,'awaiting_payment');assert.equal(intent.state,'pending');assert.equal(intent.provider_attempted_at,null);assert.equal(intent.provider_order_id,null);assert.equal(intent.activated_order_id,null);
 done('Actual full customer shell: public listing and direct-menu scope, native authenticated pickup checkout creates one pending confirmation with correct amount, no payment attempt');
 const cross=await api(config,other,'/rest/v1/rpc/bite_review_order_confirmation',{method:'POST',body:{p_intent_id:intent.id,p_decision:'approved'}});assert.equal(cross.ok,false);
 const approved=await call(owner,'bite_review_order_confirmation',{p_intent_id:intent.id,p_decision:'approved'});assert.equal(approved.state,'approved');
 await browser('approved',{customer,visible,second,hidden,intent:intent.id});
 assert.equal((await db.query('select count(*)::int n from public.orders where restaurant_id=$1',[visible.rid])).rows[0].n,0);
 done('Actual native owner approval and cross-outlet denial; customer sees approved status without activating or charging an order');
 await call(owner,'bite_property_listing_command_v1',{p_property:visible.p,p_channel:'restaurant',p_outlet:visible.rid,p_action:'pause',p_expected:1,p_note:''});
 const after=await call(null,'bite_storefront',{p_postal_code:null});
 assert.deepEqual(after.restaurants.map(r=>r.id),[second.rid]);
 const stale=await api(config,customer,'/rest/v1/rpc/bite_prepare_checkout_v2',{method:'POST',body:{p_restaurant_id:visible.rid,p_delivery_type:'pickup',p_address_id:null,p_customer_note:null,p_items:[{menu_item_id:visible.menu,quantity:1}],p_coupon_code:null,p_checkout_key:randomUUID()}});
 assert.equal(stale.ok,false);assert.match(stale.data?.message||'',/Restaurant unavailable/);
 await browser('paused',{customer,visible,second,hidden});
 assert.equal((await db.query('select count(*)::int n from public.bite_live_checkout_intents where customer_id=$1',[customer.id])).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from public.orders where restaurant_id=$1',[visible.rid])).rows[0].n,0);
 done('Paused outlet removed from real storefront and direct link; fresh stale-cart checkout rejected server-side, old pending intent preserved');
 assert.equal(checks.length,remainingOnly?3:4);
 await evidence('v1-combined-food-native',{status:'passed',checks,scope:'full customer shell with native Auth/REST; readiness stub only; no provider payment',oldTestsRerun:0});
 console.log(remainingOnly?'V1_COMBINED_FOOD_REMAINING_3_PASS':'V1_COMBINED_FOOD_NATIVE_4_PASS');
}catch(e){await evidence('v1-combined-food-native',{status:'failed',checks,oldTestsRerun:0});throw e}finally{await unlink(tmp).catch(()=>{});await db.end()}
