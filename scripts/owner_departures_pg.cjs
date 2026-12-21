'use strict';
// Invoked only by the isolated, loopback-only room integration suite in a rolled-back savepoint.
const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto');
module.exports=async({pid,stay,admin,sign,rpc,owner,other,rejected,pass,day,room,q})=>{
 const id=stay.id,board=()=>rpc('bite_owner_pro_hotel_workspace',[pid]);
 const action=(op,payload,request=randomUUID())=>rpc('bite_departure_command',[pid,op,payload,request]);
 const version=async()=>Number((await admin('select owner_pro_version v from bite_stays where id=$1',[id]))[0].v);
 const run=async()=>Number((await admin('select private.bite_departure_run($1) n',[pid]))[0].n);
 const state=(await board()).departures;
 assert.equal(state.auto_extend,false);assert.equal(await run(),0);
 const acl=(await admin(`select has_function_privilege('anon','public.bite_departure_command(uuid,text,jsonb,uuid)','execute') a,
 has_function_privilege('authenticated','private.bite_departure_run(uuid)','execute') b,
 has_table_privilege('authenticated','private.bite_departure_events','select') c`))[0];
 assert.deepEqual(acl,{a:false,b:false,c:false});
 await sign(other);await rejected('P025 outsider cannot amend',()=>action('hold',{id}),/access|authorized|permission/i);await sign(owner);
 const data={previous:state.policy,previous_time:state.checkout,revision:null,checkout:'11:00',audit_time:'02:00',approved:true,
   grace:30,owner_delay:30,hourly:100,half_after:4,full_after:8,half_fee:600,full_fee:1000,auto:false,smart:true};
 await rejected('Auto needs confirmation',()=>action('settings',{...data,auto:true}),/automatic rent/i);
 await action('settings',data);
 await rejected('Policy stale writer',()=>action('settings',data),/policy changed/i);
 const fees=await admin('select private.bite_departure_fee(hotel_policy,m) fee from bite_properties cross join unnest(array[0,1,60,61,240,480]) m where id=$1 order by m',[pid]);
 assert.deepEqual(fees.map(x=>+x.fee),[0,100,100,200,600,1000]);
 pass('P026 grace, hourly and flat tiers do not stack. Owner opt in and version checks enforced');
 await admin('savepoint late_decision');
 await admin(`update public.bite_stays set day_use=false,arrival=$2::date-1,departure=$2::date+1,
   standard_checkout_at=($2::date+1+time '11:00') at time zone 'Asia/Kolkata',
   expected_checkout_at=($2::date+1+time '11:00') at time zone 'Asia/Kolkata',
   policy_snapshot=(select hotel_policy from bite_properties where id=$3)
   where id=$1`,[id,day,pid]);
 const newDate=(await admin('select departure::text as departure_date from bite_stays where id=$1',[id]))[0].departure_date;
 const liveLink=await rpc('bite_room_guest_issue_v1',[pid,id]);
 const approvedLate={id,version:await version(),until:newDate+'T13:30',waive:false,reason:'Guest agreed'};
 await action('late',approvedLate);
 const renewed=await rpc('bite_room_guest_view_v1',[liveLink.token]);
 assert.equal(Date.parse(renewed.checkout_at)-Date.parse(liveLink.expires_at),9000000);
 assert.equal(renewed.expires_at,renewed.checkout_at);
 const later={...approvedLate,version:await version(),until:newDate+'T14:30'};
 await admin("update private.bite_room_guest_sessions set revoked_at=now() where stay_id=$1",[id]);
 await action('late',later);
 await rejected('P088 extension never revives revoked tokens',()=>rpc('bite_room_guest_view_v1',[liveLink.token]),/expired|invalid/i);
 await admin('rollback to late_decision');
 await admin('savepoint tiered_fee');
 await admin(`update public.bite_stays set day_use=false,arrival=$2::date-1,departure=$2::date,
   scheduled_arrival_at=now()-interval '16 hours',room_occupied_from=now()-interval '16 hours',checked_in_at=now()-interval '16 hours',
   standard_checkout_at=now()-interval '5 hours',expected_checkout_at=now()-interval '5 hours',
   policy_snapshot=(select hotel_policy from bite_properties where id=$3) where id=$1`,[id,day,pid]);
 const fee=(await board()).checkout_quotes[id];assert.equal(+fee.late_fee,600);
 const applyFee=()=>rpc('bite_property_command',[pid,'apply_checkout_policy',{folio_id:stay.folio_id,quote_hash:fee.quote_hash},randomUUID()]);
 await applyFee();await applyFee();
 assert.equal((await admin("select count(*)::int n from public.bite_folio_entries where folio_id=$1 and policy_tag='late_checkout' and amount=600",[stay.folio_id]))[0].n,1);
 await admin('rollback to tiered_fee');
 pass('P026/P088 late extension respects a live private link, revoked link stays invalid, reviewed half-day fee posts once');
 const token=(await rpc('bite_room_guest_issue_v1',[pid,id])).token;
 assert.ok((await rpc('bite_room_guest_view_v1',[token])).checkout_at);
 const now=(await admin("select to_char(now() at time zone 'Asia/Kolkata','YYYY-MM-DD\"T\"HH24:MI') t"))[0].t;
 await admin("update bite_stays set checked_in_at=now()-interval '1 hour' where id=$1",[id]);
 const payload={id,version:await version(),actual:now,reason:'Confirmed departure'};
 const request=randomUUID(),a=await action('unpaid',payload,request);
 assert.deepEqual(await action('unpaid',payload,request),a);
 await rejected('P088 no guest re-entry after reported departure',()=>rpc('bite_room_guest_issue_v1',[pid,id]),/departure recorded/i);
 await rejected('P088 prior session revoked',()=>rpc('bite_room_guest_view_v1',[token]),/invalid|expired/i);
 await rejected('P045 stale departure',()=>action('hold',payload),/stay changed/i);
 await action('undo_left',{id,version:await version(),reason:'Manager correction'});
 assert.equal((await board()).departures.rooms[id].actual,null);
 // Synthetic overnight dates avoid a dependency on the CI machine clock.
 await admin(`update bite_stays set arrival=$2::date-2,departure=$2::date-1,day_use=false,
   checked_in_at=now()-interval '36 hours',scheduled_arrival_at=now()-interval '36 hours',room_occupied_from=now()-interval '36 hours',
   policy_snapshot=jsonb_build_object('reviewed',true,'late_fee_per_hour',100,'max_late_hours',1,'grace_minutes',0,'checkout_time',to_char((now() at time zone 'Asia/Kolkata')+interval '3 hours','HH24:MI')),
   standard_checkout_at=now()-interval '4 hours',expected_checkout_at=now()-interval '4 hours' where id=$1`,[id,day]);
 assert.equal((await board()).checkout_quotes[id].requires_review,true);
 await rejected('Night review blocks overdue',()=>action('review',{}),/resolve all overdue/i);
 const tomorrow=(await admin("select ($1::date+1)::text d",[day]))[0].d;
 const ext={id,version:await version(),rate:1000,departure:tomorrow,reason:'Confirmed stay extension'};
 await admin('savepoint extend_case');
 const key=randomUUID(),r=await action('extend',ext,key);
 assert.deepEqual(await action('extend',ext,key),r);
 await rejected('P025 stale version',()=>action('extend',ext),/stay changed/i);
 assert.equal((await admin("select count(*)::int n from bite_folio_entries where folio_id=$1 and description like '%extra nights'",[stay.folio_id]))[0].n,1);
 await action('review',{});
 await admin('rollback to extend_case');
 pass('P025/P045 atomic manual extend and retry, strict legacy quote does not disable workspace');
 // Simulate a prior enabled rule without installing cron in the synthetic runner.
 await admin(`update private.bite_departure_settings set auto_extend=true,enabled_from=now()-interval '2 days',
 audit_time=(now() at time zone 'Asia/Kolkata'-interval '30 minutes')::time where property_id=$1`,[pid]);
 // Choose checkout near now (local calendar day), then test the audit and turnover guard.
 await admin(`update bite_stays set departure=((now() at time zone 'Asia/Kolkata')-interval '4 hours')::date,
 policy_snapshot=policy_snapshot||jsonb_build_object('checkout_time',to_char((now() at time zone 'Asia/Kolkata')-interval '4 hours','HH24:MI')) where id=$1`,[id]);
 await admin('savepoint conflict_case');
 await admin(`insert into public.bite_stays(property_id,guest_id,room_id,arrival,departure,adults,children,nightly_rate,room_tax_rate,status,scheduled_arrival_at,expected_checkout_at)
 select property_id,guest_id,room_id,departure+1,departure+2,1,0,nightly_rate,room_tax_rate,'reserved',now()+interval '20 hours',now()+interval '44 hours' from public.bite_stays where id=$1`,[id]);
 const conflictVersion=await version();await rejected('P025 conflicting turnover prevents extension',()=>action('extend',{...ext,version:conflictVersion}),/conflict/i);
 assert.equal(await run(),0);
 assert.equal((await board()).departures.rooms[id].event,'blocked');
 await admin('rollback to conflict_case');
 await admin('savepoint blocked_case');
 await admin("update bite_rooms set housekeeping='blocked' where id=$1",[room]);assert.equal(await run(),0);
 assert.equal((await board()).departures.rooms[id].event,'blocked');await admin('rollback to blocked_case');
 await admin('savepoint held_case');await action('hold',{id,version:await version(),reason:'Guest unreachable'});assert.equal(await run(),0);
 await admin('rollback to held_case');
 await admin("update bite_folio_entries set service_from=(select departure-1 from bite_stays where id=$2),service_to=(select departure from bite_stays where id=$2),policy_tag=null where folio_id=$1 and category='room'",[stay.folio_id,id]);
 assert.equal(await run(),1);assert.equal(await run(),0);
 assert.equal((await admin("select count(*)::int n from bite_folio_entries where folio_id=$1 and description like 'Auto extend%'",[stay.folio_id]))[0].n,1);
 pass('P025/P026 optional automatic extra night, no duplicate rent, no ledger entry on hold or block');
};
