/* New scoped ETA tests only: GitHub disposable localhost PostgreSQL service. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {randomUUID}=require('node:crypto');
if(process.env.GITHUB_ACTIONS!=='true'||process.env.BITE_ALLOW_DISPOSABLE_PG!=='1'||process.env.PGHOST!=='127.0.0.1'||process.env.PGDATABASE!=='bite_smart_eta_qa')throw Error('Disposable GitHub localhost only');
const {Client}=require(process.env.BITE_QA_PG_MODULE);
const root=path.resolve(__dirname,'..');
const read=f=>fs.readFileSync(path.join(root,f),'utf8');
const ids={owner:randomUUID(),other:randomUUID(),staff:randomUUID(),customer:randomUUID(),stranger:randomUUID(),rid:randomUUID(),rid2:randomUUID(),pid:randomUUID(),pid2:randomUUID()};
const clients=[],passed=[];
async function connect(role,uid){
 const c=new Client();clients.push(c);await c.connect();
 if(role)await c.query('set role '+role);
 if(uid)await c.query("select set_config('request.jwt.claim.sub',$1,false)",[uid]);
 return c;
}
async function fail(fn,re){await assert.rejects(fn,re);}
async function value(c,sql,args=[]){return (await c.query(sql,args)).rows[0].value;}
const adjust=(c,p,id=randomUUID(),rid=ids.rid,pid=ids.pid)=>value(c,'select public.bite_owner_adjust_preparation_v1($1,$2,$3,$4) as value',[rid,pid,id,p]);
const projection=(c,id)=>value(c,'select public.bite_customer_preparation_v1($1) as value',[id]);
const action=(c,id,status,name,payload={})=>value(c,'select public.bite_owner_order_action_v1($1,$2,$3,$4,$5) as value',[ids.rid,ids.pid,randomUUID(),name,{id,status,...payload}]);
async function main(){
 const db=await connect();
 for(const f of ['scripts/fixtures/owner_pro_restaurant_base.sql','supabase/migrations/20261113135056_bite_priced_options_foundation_guarded.sql','scripts/fixtures/owner_pro_restaurant_legacy_guards.sql','supabase/migrations/20261113212500_cashbook_day_serialization.sql','supabase/migrations/20261113142518_bite_v3_option_snapshot_immutable_guard.sql','supabase/migrations/20261130021937_owner_professional_restaurant.sql'])await db.query(read(f));
 // Legacy restaurant fixture lacks the production history table. This minimal
 // synthetic table supplies only the three actual production projection fields.
 await db.query("create table if not exists public.order_status_history(id uuid primary key default gen_random_uuid(),order_id uuid not null references public.orders(id),restaurant_id uuid not null references public.restaurants(id),to_status text not null,changed_at timestamptz not null)");
 const migration=process.env.BITE_ETA_SQL;
 assert.ok(migration&&path.basename(migration).endsWith('_smart_order_eta.sql'));
 assert.equal(fs.readFileSync(migration,'utf8'),read('scripts/fixtures/smart_order_eta_candidate.sql'));
 await db.query(fs.readFileSync(migration,'utf8'));
 await db.query('insert into auth.users(id) values($1),($2),($3),($4),($5)',[ids.owner,ids.other,ids.staff,ids.customer,ids.stranger]);
 await db.query("insert into restaurants(id,name) values($1,'Synthetic A'),($2,'Synthetic B')",[ids.rid,ids.rid2]);
 await db.query("insert into restaurant_members(restaurant_id,user_id,role)values($1,$2,'owner'),($3,$4,'owner'),($1,$5,'staff')",[ids.rid,ids.owner,ids.rid2,ids.other,ids.staff]);
 await db.query("insert into bite_properties(id,capabilities) values($1,array['online_food_orders']),($2,array['online_food_orders'])",[ids.pid,ids.pid2]);
 await db.query('insert into bite_property_outlets(property_id,restaurant_id) values($1,$2),($3,$4)',[ids.pid,ids.rid,ids.pid2,ids.rid2]);
 await db.query("insert into bite_property_members(property_id,user_id,role,permissions)values($1,$2,'owner','{}'),($3,$4,'owner','{}'),($1,$5,'cashier',array['orders_manage','online_food_orders'])",[ids.pid,ids.owner,ids.pid2,ids.other,ids.staff]);
 const owner=await connect('authenticated',ids.owner),peer=await connect('authenticated',ids.owner),other=await connect('authenticated',ids.other),staff=await connect('authenticated',ids.staff),customer=await connect('authenticated',ids.customer),stranger=await connect('authenticated',ids.stranger),anon=await connect('anon');
 const flag=await value(owner,'select public.bite_owner_restaurant_contract_v1($1,$2) as value',[ids.rid,ids.pid]);assert.equal(flag.order_eta_adjustment,true);assert.equal(flag.atomic_pos,true);passed.push('Existing contract preserved and new ETA capability available');
 async function order({paid=true,history=true,preparation=true,demo=false}={}){
  const id=randomUUID();
  await db.query("insert into orders(id,restaurant_id,order_code,channel,amount,status,delivery_type,created_by,customer_id,is_demo)values($1,$2,$3,'Own Platform',100,$4,'pickup',$5,$6,$7)",[id,ids.rid,'ETA-'+id,'Received',ids.owner,ids.customer,demo]);
  await db.query("insert into order_financials(order_id,restaurant_id,channel,customer_payable_amount,payment_status,is_demo) values($1,$2,'Own Platform',100,$3,$4)",[id,ids.rid,paid?'paid':'unpaid',demo]);
  if(paid&&!demo&&preparation)await action(owner,id,'Received','accept',{eta:20,note:'private synthetic note'});
  else if(preparation)await db.query("insert into bite_owner_order_preparation(order_id,restaurant_id,eta_minutes,internal_note,updated_by) values($1,$2,20,'private synthetic note',$3)",[id,ids.rid,ids.owner]);
  if(history)await db.query("insert into order_status_history(order_id,restaurant_id,to_status,changed_at)values($1,$2,'Preparing',now()-interval '2 minutes')",[id,ids.rid]);
  return id;
 }
 async function payload(id,eta){const p=(await db.query('select updated_at::text rev from bite_owner_order_preparation where order_id=$1',[id])).rows[0];return {id,status:'Preparing',eta,expected_updated_at:p?.rev??null};}
 const id=await order();
 const first=await projection(customer,id);assert.equal(first.eta_minutes,20);assert.deepEqual(Object.keys(first).sort(),['eta_minutes','order_id','ready_at']);
 assert.equal(await projection(stranger,id),null);assert.equal(await projection(other,id),null);
 await fail(()=>projection(anon,id),/permission denied/);
 await fail(()=>customer.query('select private.bite_adjust_preparation_v1($1,$2,$3,$4)',[ids.rid,ids.pid,randomUUID(),{}]),/access|required|permitted/i);
 assert.equal((await customer.query('select count(*)::int n from bite_owner_order_preparation where order_id=$1',[id])).rows[0].n,0);
 passed.push('Customer owns projection, no private fields or direct preparation visibility; anon and other account denied');
 const moneyBefore=await value(db,'select to_jsonb(f) as value from order_financials f where order_id=$1',[id]);
 const p=await payload(id,30),req=randomUUID(),a=await adjust(owner,p,req);assert.equal(a.status,'Preparing');assert.equal(a.eta_minutes,30);
 const projected=await projection(customer,id);assert.equal(projected.eta_minutes,30);assert.equal(projected.ready_at,a.ready_at);assert.equal(Date.parse(a.ready_at)-Date.parse(first.ready_at),600000);
 assert.deepEqual(await value(db,'select to_jsonb(f) as value from order_financials f where order_id=$1',[id]),moneyBefore);
 assert.equal((await db.query('select internal_note from bite_owner_order_preparation where order_id=$1',[id])).rows[0].internal_note,'private synthetic note');
 passed.push('Canonical ETA extension anchored to original preparation start; customer reads same timestamp; no money/note mutation');
 assert.deepEqual(await adjust(peer,p,req),a);
 await fail(()=>adjust(owner,{...p,eta:31},req),/different details/i);
 await fail(()=>adjust(owner,p),/changed/i);
 assert.equal((await db.query("select count(*)::int n from bite_owner_restaurant_events where entity_id=$1 and event='online.adjust_eta'",[id])).rows[0].n,1);
 passed.push('Lost response exact replay is idempotent; changed payload and stale revision rejected');
 const latest=await payload(id,15),b=await adjust(owner,latest);assert.equal(Date.parse(a.ready_at)-Date.parse(b.ready_at),900000);assert.equal((await projection(customer,id)).eta_minutes,15);
 for(const eta of [0,121,5.5,'15',null])await fail(()=>adjust(owner,{...latest,eta}),/whole|changed/i);
 passed.push('Owner can reduce total ETA; invalid values rejected');
 const r=await payload(id,25);const out=await Promise.allSettled([adjust(owner,r),adjust(peer,{...r,eta:35})]);assert.equal(out.filter(x=>x.status==='fulfilled').length,1);assert.match(out.find(x=>x.status==='rejected').reason.message,/changed/);
 passed.push('Concurrent competing ETA changes serialize; one wins');
 const valid=await payload(id,40);
 await fail(()=>adjust(other,valid),/access|required|permitted/i);await fail(()=>adjust(staff,valid),/Owner|required|permitted/i);await fail(()=>adjust(owner,valid,randomUUID(),ids.rid,ids.pid2),/permitted/i);await fail(()=>adjust(anon,valid),/permission denied/i);
 await db.query('update bite_property_members set active=false where user_id=$1 and property_id=$2',[ids.owner,ids.pid]);await fail(()=>adjust(owner,valid),/permitted/i);await db.query('update bite_property_members set active=true where user_id=$1 and property_id=$2',[ids.owner,ids.pid]);
 passed.push('Wrong tenant, property, staff, anonymous and revoked membership rejected');
 // Produce Preparing using the actual canonical transition first. The negative
 // payment signal is changed only inside this disposable synthetic fixture.
 const unpaid=await order(),demo=await order({demo:true,preparation:false,history:false}),missing=await order({history:false});
 await db.query("update order_financials set payment_status='unpaid' where order_id=$1",[unpaid]);
 const unpaidPayload=await payload(unpaid,25);
 await fail(()=>adjust(owner,unpaidPayload),/paid/i);
 await fail(()=>adjust(owner,{id:demo,status:'Preparing',eta:25,expected_updated_at:null}),/no longer preparing/i);
 assert.equal(await projection(customer,unpaid),null);assert.equal(await projection(customer,demo),null);assert.equal(await projection(customer,missing),null);
 const miss=await payload(missing,25);await fail(()=>adjust(owner,miss),/start unavailable/);
 passed.push('Unpaid, demo and missing canonical history do not expose customer ETA');
 const late=await payload(id,35);await action(owner,id,'Preparing','ready');await fail(()=>adjust(owner,late),/no longer preparing/);assert.equal(await projection(customer,id),null);
 const cancelled=await order();const cancelPayload=await payload(cancelled,40);await action(owner,cancelled,'Preparing','cancel',{note:'Synthetic cancel'});await fail(()=>adjust(owner,cancelPayload),/no longer preparing/);assert.equal(await projection(customer,cancelled),null);
 passed.push('Ready and Cancel terminal transitions prevent ETA mutation and remove customer projection');
 console.log(JSON.stringify({passed:passed.length,checks:passed},null,2));
}
main().catch(e=>{console.error(e);process.exitCode=1;}).finally(async()=>{for(const c of clients.reverse())await c.end().catch(()=>{});});
