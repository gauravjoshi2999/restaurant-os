/* Scoped PP11: actual canonical hotel confirmation in an ephemeral loopback PostgreSQL 17 database.
 * No earlier PASS assertions run. Only schema/fixture setup from established Owner native suite.
 * Never run on production. No network/provider calls or real guest records. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),crypto=require('node:crypto');
if(process.env.BITE_ALLOW_DISPOSABLE_PG!=='1'||process.env.PGHOST!=='127.0.0.1')throw Error('Disposable local PostgreSQL only.');
const {Client}=require('pg');
const cfg={host:'127.0.0.1',port:Number(process.env.PGPORT||5432),user:process.env.PGUSER||'postgres',password:process.env.PGPASSWORD};
const database='bite_pro_public_presence_race_test',root=path.resolve(__dirname,'..');
const owner='11111111-1111-4111-8111-111111111111',customerA='22222222-2222-4222-8222-222222222222',reception='33333333-3333-4333-8333-333333333333',customerB='44444444-4444-4444-8444-444444444444',platformAdmin='66666666-6666-4666-8666-666666666666';
const files=[
  "scripts/universal_owner_pg_fixture.sql",
  "supabase/migrations/20261116094006_universal_owner_platform.sql",
  "scripts/owner_completion_fixture.sql",
  "supabase/migrations/20261116104349_owner_operational_completion.sql",
  "supabase/migrations/20261116105700_owner_room_discount_guard.sql",
  "scripts/owner_pos_guard_fixture.sql",
  "scripts/owner_remaining_fixture.sql",
  "supabase/migrations/20261116135719_owner_remaining_workflows.sql",
  "scripts/guest_documents_storage_fixture.sql",
  "supabase/migrations/20261116164724_guest_document_privacy.sql",
  "supabase/migrations/20261116165500_guest_document_storage_info.sql",
  "supabase/migrations/20261116170140_guest_document_proxy_download.sql",
  "scripts/hotel_accounts_fixture.sql",
  "supabase/hotel_guest_register_accounts.sql",
  "supabase/hotel_register_arrival_time.sql",
  "supabase/hotel_checkin_guest_flow.sql",
  "supabase/hotel_checkin_scenarios.sql",
  "supabase/hotel_checkin_room_guard.sql",
  "supabase/migrations/20261116170330_owner_housekeeping_ui_preferences_20261116.sql",
  "supabase/hotel_bill_workflow.sql",
  "supabase/migrations/20261118010000_atomic_family_multi_room_booking.sql",
  "supabase/migrations/20261118031835_owner_guest_controls.sql",
  "supabase/migrations/20261118035815_staff_entry_retry_guard.sql",
  "supabase/migrations/20261118040512_staff_room_charge_scope.sql",
  "supabase/migrations/20261128044500_staff_hotel_expense_entry.sql",
  "supabase/migrations/20261118130000_owner_historical_date_entries.sql",
  "supabase/migrations/20261128113352_staff_guest_entry_without_folios.sql",
  "supabase/migrations/20261121061528_owner_h10_checkin_deposit.sql",
  "supabase/hotel_family_selected_checkout.sql",
  "supabase/hotel_checkout_split_tender.sql",
  "supabase/hotel_credit_foundation.sql",
  "supabase/hotel_credit_recovery.sql",
  "supabase/hotel_credit_atomic_checkout.sql",
  "supabase/hotel_credit_command_routes.sql",
  "supabase/migrations/20261129083000_owner_front_desk_corrections.sql",
  "supabase/hotel_historical_receipt_dates.sql",
  "supabase/hotel_historical_overlap_guard.sql",
  "supabase/migrations/20261130021956_owner_professional_hotel_workflows.sql",
  "supabase/hotel_historical_same_day_candidate.sql",
  "supabase/hotel_historical_same_day_professional_candidate.sql",
  "supabase/migrations/20261202115000_owner_group_arrival.sql",
  "supabase/migrations/20261202153000_customer_stay_requests.sql",
  "docs/sql/hotel_noop_amendment_candidate.sql",
  "docs/sql/hotel_checkin_receivers_candidate.sql"
];
const clients=[];
async function connect(db=database){const c=new Client({...cfg,database:db});await c.connect();clients.push(c);await c.query("set timezone='Asia/Kolkata';set statement_timeout='30s'");return c;}
async function query(c,q,args=[]){return (await c.query(q,args)).rows;}
async function api(c,name,args=[]){return (await query(c,'select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+') value',args))[0].value;}
async function as(c,user){await c.query('reset role');await query(c,"select set_config('request.jwt.claim.sub',$1,false)",[user]);await c.query('set role authenticated');}
async function apply(c,file){let s=fs.readFileSync(path.join(root,file),'utf8').replace(/^\\.*$/gm,'').replace(/create role (authenticated|anon) nologin;/gi,(_,r)=>'do $$begin if not exists(select 1 from pg_roles where rolname=\''+r+'\') then create role '+r+' nologin;end if;end$$;');try{await c.query(s);}catch(e){throw Error(file+': '+e.message+' '+(e.where||''));}}
const ok=(label,condition)=>{assert.ok(condition,label);console.log('PASS '+label);};
async function lockWait(observer,client){
 for(let i=0;i<100;i++){const r=await query(observer,"select wait_event_type,wait_event,cardinality(pg_blocking_pids(pid)) blockers from pg_stat_activity where pid=$1",[client.processID]);if(r[0]?.wait_event_type==='Lock'&&r[0].blockers>0)return;await new Promise(r=>setTimeout(r,50));}
 throw Error('Second session did not wait on a real PostgreSQL lock');
}
async function race(observer,first,second,fn1,fn2){
 await first.query('begin');let result,pending;
 try{result=await fn1();pending=Promise.resolve().then(fn2).then(value=>({ok:true,value}),error=>({ok:false,error}));await lockWait(observer,second);await first.query('commit');return [result,await pending];}
 catch(e){await first.query('rollback').catch(()=>{});if(pending)await pending;throw e;}
}
(async()=>{
 const ctl=await connect('postgres');
 // No existing database is dropped. A pre-existing name is a safety failure.
 await ctl.query('create database '+database);
 const db=await connect(),owner1=await connect(),staff=await connect(),a=await connect(),b=await connect(),admin=await connect();
 for(const file of files)await apply(db,file);
 // Narrow public-restaurant approval dependency fixture, exact guard from prior staged SQL fixture.
 await db.query(`ALTER TABLE public.restaurants ADD COLUMN IF NOT EXISTS onboarding_status text DEFAULT 'pending', ADD COLUMN IF NOT EXISTS status text DEFAULT 'Lead added', ADD COLUMN IF NOT EXISTS is_published boolean DEFAULT false, ADD COLUMN IF NOT EXISTS updated_at timestamptz DEFAULT now(), ADD COLUMN IF NOT EXISTS onboarding_reviewed_at timestamptz, ADD COLUMN IF NOT EXISTS onboarding_reviewed_by uuid, ADD COLUMN IF NOT EXISTS onboarding_rejection_reason text;`);
 await db.query("CREATE OR REPLACE FUNCTION public.is_restaurant_public(p_restaurant_id uuid)\n RETURNS boolean\n LANGUAGE sql\n STABLE SECURITY DEFINER\n SET search_path TO ''\nAS $function$\n  select exists (\n    select 1\n    from public.restaurants r\n    where r.id = p_restaurant_id\n      and r.is_published = true\n      and r.status = 'Active'\n      and r.onboarding_status = 'approved'\n  );\n$function$\n;\nCREATE OR REPLACE FUNCTION public.guard_restaurant_approval_fields()\n RETURNS trigger\n LANGUAGE plpgsql\n SET search_path TO ''\nAS $function$\nbegin\n  if not public.is_platform_admin() then\n    if new.onboarding_status is distinct from old.onboarding_status\n       or new.onboarding_reviewed_at is distinct from old.onboarding_reviewed_at\n       or new.onboarding_reviewed_by is distinct from old.onboarding_reviewed_by\n       or new.onboarding_rejection_reason is distinct from old.onboarding_rejection_reason\n       or new.is_published is distinct from old.is_published\n       or new.status is distinct from old.status then\n      raise exception 'Only Bite platform administrators can change restaurant approval or publication status'\n        using errcode = '42501';\n    end if;\n  end if;\n  return new;\nend;\n$function$\n;\nDROP TRIGGER IF EXISTS restaurants_guard_approval_fields ON public.restaurants;\nCREATE TRIGGER restaurants_guard_approval_fields BEFORE UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION public.guard_restaurant_approval_fields();\n");
 await apply(db,'docs/sql/property_public_presence_candidate.sql');
 await apply(db,'docs/sql/property_stay_preview_mapping_candidate.sql');
 await as(owner1,owner);await as(staff,reception);await as(a,customerA);await as(b,customerB);await as(admin,platformAdmin);
 const p=await api(owner1,'bite_create_property',['Synthetic public stay race','hotel',crypto.randomUUID()]);
 await query(db,"update public.bite_properties set address='Synthetic public address' where id=$1",[p]);
 await api(owner1,'bite_save_staff_access',[p,reception,'','receptionist',true,['guest_entry','reservation_entry','checkin']]);
 const type='Synthetic race room',room=(await api(owner1,'bite_property_command',[p,'room_save',{number:'RACE-01',room_type:type,nightly_rate:1200,adults:2,children:1},crypto.randomUUID()])).id;
 await api(owner1,'bite_owner_publish_room_type',[p,type,1200]);
 await api(owner1,'bite_property_listing_command_v1',[p,'hotel',null,'submit',0,'']);
 await api(admin,'bite_property_listing_command_v1',[p,'hotel',null,'approve',1,'']);
 await api(owner1,'bite_property_listing_command_v1',[p,'hotel',null,'publish',2,'']);
 const day=async n=>(await query(db,"select ((now() at time zone 'Asia/Kolkata')::date+$1::int)::text d",[n]))[0].d;
 async function request(c,n,name,phone){return api(c,'bite_customer_stay_request',[crypto.randomUUID(),p,type,await day(n),await day(n+1),2,0,name,phone,1200]);}
 const confirm=(c,id)=>api(c,'bite_owner_decide_stay_request',[p,id,true]);
 async function invariant(n,expected){const rows=await query(db,"select s.id,s.booking_reference,s.status,s.nightly_rate,f.id folio_id,(select count(*) from public.bite_folio_entries e where e.folio_id=f.id) entries from public.bite_stays s join public.bite_folios f on f.stay_id=s.id where s.property_id=$1 and s.room_id=$2 and s.arrival=$3::date and s.departure=$4::date and s.status='reserved'",[p,room,await day(n),await day(n+1)]);assert.equal(rows.length,1);assert.ok(rows[0].folio_id);assert.equal(Number(rows[0].entries),0);assert.equal(Number(rows[0].nightly_rate),1200);if(expected)assert.equal(rows[0].booking_reference,'BITE-'+expected);return rows[0];}
 // Distinct requests, two authenticated operators; first locks until real second-session wait is observed.
 const r1=await request(a,20,'Synthetic A','7777777001'),r2=await request(b,20,'Synthetic B','7777777002');
 const [winner,loser]=await race(db,owner1,staff,()=>confirm(owner1,r1),()=>confirm(staff,r2));
 ok('distinct public requests contend for last room under an observed lock',!loser.ok&&/still available|unavailable|reserved|overlap/i.test(loser.error.message));
 ok('exactly one canonical stay and folio, no payment or charge fabricated',(await invariant(20,r1)).id===winner);
 const states=await query(db,"select id,status,stay_id from private.bite_customer_stay_requests where id=any($1::uuid[]) order by id",[[r1,r2]]);
 ok('winner confirmed, loser remains pending without orphan stay',states.some(x=>x.id===r1&&x.status==='confirmed'&&x.stay_id===winner)&&states.some(x=>x.id===r2&&x.status==='pending'&&x.stay_id===null));
 // Identical request from independent sessions: return same stay, not another booking.
 const same=await request(a,22,'Synthetic retry','7777777003');
 const [first,replay]=await race(db,owner1,staff,()=>confirm(owner1,same),()=>confirm(staff,same));
 ok('same-request concurrent confirmation returns same canonical stay',replay.ok&&replay.value===first&&(await invariant(22,same)).id===first);
 // Existing professional manual reservation vs public request.
 const other=await request(b,24,'Synthetic web guest','7777777004');
 const g=(await api(owner1,'bite_property_command',[p,'guest_save',{full_name:'Synthetic walk-in guest',phone:'7777777005'},crypto.randomUUID()])).id;
 const spec={mode:'reserve',arrival:await day(24),departure:await day(25),arrival_time:'12:00',departure_time:'11:00',rooms:[{room_id:room,nightly_rate:1200,adults:2,children:0}]};
 const quote=await api(staff,'bite_owner_pro_hotel_quote',[p,spec]),payload={quote:spec,quote_hash:quote.hash,guest_id:g};
 const [manual,web]=await race(db,staff,owner1,()=>api(staff,'bite_owner_pro_hotel_command',[p,'book',payload,crypto.randomUUID()]),()=>confirm(owner1,other));
 ok('manual professional reservation vs public confirmation contends on same property lock',!web.ok&&/still available|unavailable|reserved|overlap/i.test(web.error.message)&&!!manual.stays[0].id);
 ok('manual winner is sole canonical reservation and folio',(await invariant(24,null)).id===manual.stays[0].id);
 const pending=(await query(db,"select status,stay_id from private.bite_customer_stay_requests where id=$1",[other]))[0];
 ok('losing web request stays pending',pending.status==='pending'&&pending.stay_id===null);
 console.log('SCOPED_PUBLIC_BOOKING_RACE_PASS');
})().catch(e=>{console.error(e.stack||e);process.exitCode=1;}).finally(async()=>{await Promise.allSettled(clients.map(c=>c.end()));});
