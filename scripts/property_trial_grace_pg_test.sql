-- Run only after the existing onboarding harness finishes and rolls back.
do $$begin
 if current_database()<>'bite_owner_internal_pos_qa' or to_regclass('pg_temp.cases') is null
 then raise exception 'Expected isolated synthetic QA database';end if;
end$$;
create temporary table grace_original_functions as
 select p.oid,pg_get_functiondef(p.oid) definition from pg_proc p
 where p.oid in ('private.bite_registration_order_guard()'::regprocedure,
                 'private.bite_meter_trial_pos_bill()'::regprocedure,
                 'public.bite_property_trial_usage(uuid)'::regprocedure,
                 'private.bite_pc_eligible(uuid)'::regprocedure);
\ir ../docs/sql/property_trial_grace_candidate.sql
begin;
create temporary table grace_cases(kind text primary key,actor uuid,property_id uuid);
do $fixture$
declare k text; actor uuid; pid uuid;
begin
 foreach k in array array['pending','approved'] loop
  actor:=gen_random_uuid();
  insert into auth.users(id,email,role,aud,email_confirmed_at) values(actor,actor::text||'@example.invalid','authenticated','authenticated',now());
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  pid:=public.bite_start_owner_v1(actor,gen_random_uuid(),jsonb_build_object('name','Synthetic grace hotel','type','hybrid','owner','Synthetic','city','Test','address','Test address','phone','9000000000',
    'rooms','[{"number":"101","type":"Double","adults":2,"children":1,"rate":1200},{"number":"102","type":"Double","adults":2,"children":1,"rate":1200}]'::jsonb,'menu','[{"name":"Tea","price":20,"diet":"veg"}]'::jsonb,'tables',0));
  insert into grace_cases values(k,actor,pid);
 end loop;
end $fixture$;
-- Registration intentionally links its outlet in a deferred trigger. Finish
-- the canonical registration transaction's deferred constraints before testing.
set constraints all immediate;
do $test$
declare c record; k text; actor uuid; pid uuid; outlet uuid; room_id_v uuid; room2 uuid; guest uuid; booked jsonb; booked_id uuid; folio uuid; attempt uuid; bill uuid; base timestamptz:=statement_timestamp(); u jsonb; req uuid; booking jsonb; before_count integer;
begin
 for c in select * from grace_cases order by kind loop
  k:=c.kind;actor:=c.actor;pid:=c.property_id;
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  select restaurant_id into strict outlet from public.bite_property_outlets where property_id=pid;
  if k='approved' then
   perform set_config('request.jwt.claim.sub','66666666-6666-4666-8666-666666666666',true);
   update public.restaurants set status='Active',onboarding_status='approved' where id=outlet;
   perform set_config('request.jwt.claim.sub',actor::text,true);
  end if;
  -- Exact boundaries: prior active trial, start of grace, final microsecond, expiry.
  update private.bite_property_trials set starts_at=base-interval '30 days',ends_at=base where property_id=pid;
  if private.bite_new_business_entitlement(pid,base-interval '1 microsecond')<>'trial'
   or private.bite_new_business_entitlement(pid,base)<>'grace'
   or private.bite_new_business_entitlement(pid,base+interval '168 hours'-interval '1 microsecond')<>'grace'
   or private.bite_new_business_entitlement(pid,base+interval '168 hours')<>'locked'
   then raise exception 'Incorrect exact expiry boundary (%)',k;end if;
  u:=public.bite_property_trial_usage(pid);
  if not (u @> '{"status":"expired","grace_active":true,"entitlement_status":"grace","new_operations_allowed":true}')
    or (u->>'grace_ends_at')::timestamptz<>base+interval '168 hours'
    or not private.bite_pc_eligible(pid) then raise exception 'Grace server status mismatch (%)',k;end if;

  -- Existing trial metering continues, not a new enrollment or a reset.
  insert into public.orders(restaurant_id,order_code,channel,amount) values(outlet,'GRACE-1','POS - Counter',20) returning id into bill;
  if not exists(select 1 from private.bite_trial_pos_bills where order_id=bill and property_id=pid) then raise exception 'Grace bill not metered (%)',k;end if;
  select count(*) into before_count from private.bite_trial_pos_bills where property_id=pid;
  if k='pending' then
   update private.bite_property_trials set pos_bill_limit=before_count where property_id=pid;
   begin
    insert into public.orders(restaurant_id,order_code,channel,amount) values(outlet,'GRACE-OVER-LIMIT','POS - Counter',20);
    raise exception 'Pending grace bypassed existing cap';
   exception when insufficient_privilege then null;end;
  end if;
  select id into strict room_id_v from public.bite_rooms where property_id=pid and number='101';
  select id into strict room2 from public.bite_rooms where property_id=pid and number='102';
  guest:=(public.bite_property_command(pid,'guest_save','{"full_name":"Synthetic Grace Guest","phone":"9000000000"}',gen_random_uuid())->>'id')::uuid;
  booking:=jsonb_build_object('room_id',room_id_v,'guest_id',guest,'adults',1,'children',0,'arrival',(now() at time zone 'Asia/Kolkata')::date,'departure',(now() at time zone 'Asia/Kolkata')::date+2,'nightly_rate',0);
  req:=gen_random_uuid();
  booked:=public.bite_property_command(pid,'reserve',booking,req);
  booked_id:=(booked->>'id')::uuid;
  select id into strict folio from public.bite_folios where stay_id=booked_id and property_id=pid;
  if booked_id is null then raise exception 'Grace booking missing';end if;
  -- Cross the deadline using ONLY synthetic trial dates in a rolled-back transaction.
  update private.bite_property_trials set starts_at=base-interval '40 days',ends_at=base-interval '168 hours' where property_id=pid;
  if private.bite_pc_eligible(pid) or not (public.bite_property_trial_usage(pid) @> '{"grace_active":false,"entitlement_status":"locked","new_operations_allowed":false}') then
   raise exception 'Grace did not close (%)',k;end if;
  begin
   perform public.bite_property_command(pid,'reserve',booking||jsonb_build_object('room_id',room2),gen_random_uuid());
   raise exception 'New reservation accepted after expiry (%)',k;
  exception when insufficient_privilege then if sqlerrm not like 'Trial and grace period ended%' then raise;end if;end;
  begin
   insert into public.orders(restaurant_id,order_code,channel,amount) values(outlet,'POS-ROOM-FAKE','POS - Counter',20);
   raise exception 'New POS accepted after expiry (%)',k;
  exception when insufficient_privilege then null;end;
  if exists(select 1 from public.orders where restaurant_id=outlet and order_code='POS-ROOM-FAKE')
   or (select count(*) from private.bite_trial_pos_bills where property_id=pid)<>before_count
   or not exists(select 1 from public.orders where id=bill) then raise exception 'Failed issuance changed old bill/usage';end if;

  -- Actual canonical checkout and repeat invoice retrieval; zero-rate synthetic
  -- stay has no balance, so there is no payment, refund or settlement charge.
  perform public.bite_property_command(pid,'checkin',jsonb_build_object('id',booked_id),gen_random_uuid());
  req:=gen_random_uuid();
  booked:=public.bite_property_command(pid,'checkout',jsonb_build_object('folio_id',folio),req);
  if booked->'invoice' is null or not exists(select 1 from public.bite_stays where id=booked_id and status='checked_out') or
   not exists(select 1 from public.bite_folios where id=folio and property_id=pid and status='settled' and invoice_snapshot=booked->'invoice') then raise exception 'Existing stay checkout blocked';end if;
  if public.bite_property_command(pid,'checkout',jsonb_build_object('folio_id',folio),req)->'invoice' is distinct from booked->'invoice'
   then raise exception 'Existing invoice retry changed';end if;
  begin
   update public.bite_stays set status='reserved' where id=booked_id;
   raise exception 'Expired closed stay reactivated';
  exception when insufficient_privilege then null;end;

  -- A verified paid term resumes future issuance. Fixture evidence below uses
  -- only the isolated schema, not provider APIs or real money.
  update private.bite_subscription_offers set sale_enabled=true where offer_code='starter_year';
  attempt:=(public.bite_prepare_paid_subscription(pid,actor,gen_random_uuid(),1,'starter_year')->>'attempt_id')::uuid;
  if private.bite_new_business_entitlement(pid,base)<>'locked' then raise exception 'Pending attempt unlocked entitlement';end if;
  perform public.bite_record_paid_subscription(pid,actor,attempt,case when k='pending' then '990001' else '990002' end,149900,'INR');
  update private.bite_subscription_offers set sale_enabled=false where offer_code='starter_year';
  if private.bite_new_business_entitlement(pid,statement_timestamp())<>'paid' then raise exception 'Verified term failed to unlock';end if;
  insert into public.orders(restaurant_id,order_code,channel,amount) values(outlet,'GRACE-PAID','POS - Counter',20) returning id into bill;
  if not exists(select from private.bite_paid_subscription_bill_usage where order_id=bill)
   or exists(select from private.bite_trial_pos_bills where order_id=bill) then raise exception 'Paid bill incorrectly metered';end if;
  update private.bite_paid_subscription_terms set starts_at=base-interval '2 years',ends_at=base-interval '1 day' where receipt_id=attempt;
  update private.bite_property_trials set starts_at=base-interval '30 days',ends_at=base+interval '1 day' where property_id=pid;
  if private.bite_new_business_entitlement(pid,base)<>'locked' or private.bite_pc_eligible(pid) then raise exception 'Expired paid term fell back to trial';end if;
 end loop;
 if has_function_privilege('authenticated','private.bite_new_business_entitlement(uuid,timestamptz)','EXECUTE')
  or has_function_privilege('anon','private.bite_guard_new_entitled_stay()','EXECUTE')
  or has_function_privilege('authenticated','private.bite_guard_new_entitled_pos()','EXECUTE')
  then raise exception 'Private entitlement ACL exposed';end if;
 if private.bite_new_business_entitlement(gen_random_uuid(),base)<>'legacy' then raise exception 'Legacy no-trial policy changed';end if;
end $test$;
rollback;
select 'Grace policy: exact time boundary, enrolled pending/approved POS, grace metering, prior stay transitions, new reservation denial, verified term and no fallback, ACL (synthetic only)' result;
\ir ../docs/sql/property_trial_grace_rollback_candidate.sql
do $$begin
 if exists(select 1 from grace_original_functions f where pg_get_functiondef(f.oid) is distinct from f.definition)
   or to_regprocedure('private.bite_new_business_entitlement(uuid,timestamptz)') is not null
   or exists(select 1 from pg_trigger where tgname in ('bite_new_entitled_pos','bite_new_entitled_stay'))
 then raise exception 'Candidate rollback did not restore original functions/trigger set';end if;
end$$;
