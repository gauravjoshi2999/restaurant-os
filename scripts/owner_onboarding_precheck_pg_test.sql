-- Include only from the isolated internal POS harness, after its rollback.
do $$begin
 if current_database()<>'bite_owner_internal_pos_qa' or to_regclass('pg_temp.cases') is null
 then raise exception 'Expected disposable owner onboarding harness'; end if;
end$$;
\ir ../supabase/migrations/20261116170330_owner_housekeeping_ui_preferences_20261116.sql
\ir ../supabase/migrations/20261130021943_owner_professional_preferences.sql
\ir ../docs/sql/owner_workspace_auto_assignment.sql
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
-- Owner-only adapter in this reduced fixture. Native reception permissions
-- and document restrictions are exercised in owner_pro_hotel_pg_test.cjs.
create function private.bite_staff_can(uuid,text) returns boolean language sql stable as
 $$select private.bite_property_role($1)='owner'$$;
\ir ../docs/sql/bite_precheck_v1.sql
\ir ../docs/sql/bite_precheck_auto_onboarding.sql
begin;
do $test$
declare k text; actor uuid; pid uuid; outlet uuid; doc jsonb; req uuid;
begin
 foreach k in array array['hotel','hybrid','restaurant'] loop
  actor:=gen_random_uuid();req:=gen_random_uuid();
  insert into auth.users(id,email,role,aud,email_confirmed_at) values(actor,actor::text||'@example.invalid','authenticated','authenticated',now());
  perform set_config('request.jwt.claim.sub',actor::text,true);
  perform set_config('request.jwt.claim.role','authenticated',true);
  doc:=jsonb_build_object('name','Fixture '||k,'type',k,'owner','Synthetic','city','Test','address','Test address','phone','9000000000',
   'rooms',case when k='restaurant' then '[]' else '[{"number":"101","type":"Double","adults":2,"children":1,"rate":1200}]' end::jsonb,
   'menu',case when k='hotel' then '[]' else '[{"name":"Tea","price":20,"diet":"veg"}]' end::jsonb,'tables',0);
  pid:=public.bite_start_owner_v1(actor,req,doc);
  begin
   perform public.bite_start_owner_v1(actor,req,doc);
   raise exception 'Duplicate registration succeeded' using errcode='P9999';
  exception when raise_exception then if sqlerrm not like 'Account already linked%' then raise; end if;end;
  select restaurant_id into outlet from public.bite_outlet_applications where property_id=pid;
  insert into cases values(k,pid,actor,outlet);
 end loop;
end $test$;
set constraints all immediate;
do $test$
declare c record; other_id uuid; guest_id_v uuid; room_id_v uuid; booking uuid; reply jsonb; summary jsonb; rev uuid; attempt uuid;
begin
 if has_table_privilege('authenticated','private.bite_pc_defaults','SELECT')
  or has_table_privilege('service_role','private.bite_pc_defaults','UPDATE')
  or has_function_privilege('anon','private.bite_pc_eligible(uuid)','EXECUTE')
  or has_function_privilege('authenticated','private.bite_pc_eligible(uuid)','EXECUTE')
  or exists(select from private.bite_pc_defaults where enabled) then raise exception 'Unsafe defaults';end if;
 select property into strict other_id from cases where kind='existing';
 for c in select * from cases where kind in ('hotel','hybrid','restaurant') order by kind loop
  perform set_config('request.jwt.claim.sub',c.actor::text,true);
  if not exists(select from public.bite_property_ui_preferences where property_id=c.property and owner_workspace='professional')
   or (exists(select from private.bite_property_trials where property_id=c.property)) is distinct from (c.kind<>'restaurant')
   or (exists(select from public.bite_property_outlets where property_id=c.property)) is distinct from (c.kind<>'hotel')
   then raise exception 'Workspace, trial or link mismatch %',c.kind; end if;
  if c.kind<>'hotel' and (not exists(select from public.menu_items where restaurant_id=c.outlet and owner_pos)
   or not (public.bite_owner_context() @> jsonb_build_array(jsonb_build_object('id',c.property,'outlets',jsonb_build_array(c.outlet))))
   or private.bite_outlet_enabled(c.outlet,'online_food_orders')) then raise exception 'Wrong POS context';end if;
  if c.kind='restaurant' then
   if private.bite_pc_eligible(c.property) then raise exception 'Restaurant eligible'; end if;
   begin perform public.bite_pc_staff(c.property,null,'list',null,null);
    raise exception 'Restaurant saw hotel workflow';
   exception when insufficient_privilege then null;end;
   continue;
  end if;
  update private.bite_pc_defaults set enabled=false;
  if public.bite_pc_staff(c.property,null,'list',null,null) is distinct from '{"enabled":false}'::jsonb then raise exception 'Unexpected rollout';end if;
  update private.bite_pc_defaults set enabled=true;
  if public.bite_pc_staff(c.property,null,'list',null,null) is distinct from '{"enabled":true,"rows":{}}'::jsonb then raise exception 'Missing option'; end if;
  begin perform public.bite_pc_staff(other_id,null,'list',null,null);
   raise exception 'Foreign hotel visible';
  exception when insufficient_privilege then null;end;
  begin perform public.bite_pc_staff(c.property,gen_random_uuid(),'issue',null,null);
   raise exception 'Missing reservation accepted';
  exception when insufficient_privilege then null;end;
  if exists(select from private.bite_pc_enabled where property_id=c.property) then raise exception 'Premature policy';end if;
  select id into strict room_id_v from public.bite_rooms where property_id=c.property;
  guest_id_v:=(public.bite_property_command(c.property,'guest_save','{"full_name":"Sample Guest","phone":"9000000000"}',gen_random_uuid())->>'id')::uuid;
  booking:=(public.bite_property_command(c.property,'reserve',jsonb_build_object('room_id',room_id_v,'guest_id',guest_id_v,'adults',1,'children',0,'arrival',(now() at time zone 'Asia/Kolkata')::date,'departure',current_date+3),gen_random_uuid())->>'id')::uuid;
  reply:=public.bite_pc_staff(c.property,booking,'issue',null,null);
  summary:=public.bite_pc_guest(reply->>'token',null,null,null,null);
  if summary->>'name' is distinct from 'Fixture '||c.kind or summary->>'terms' not like '%Aadhaar is optional%'
   or summary->>'privacy' not like '%Contact hotel reception%' or not exists(select from public.bite_stays where id=booking and status='reserved')
   then raise exception 'Policy, hotel or occupancy mismatch';end if;
  rev:=(reply->>'revision')::uuid;
  update private.bite_pc_enabled set terms='Synthetic custom property policy' where property_id=c.property;
  update private.bite_pc_defaults set excluded=array[c.property];
  begin perform public.bite_pc_staff(c.property,booking,'issue',rev,null);
   raise exception 'Excluded property issued';
  exception when insufficient_privilege then null;end;
  update private.bite_pc_defaults set excluded='{}';
  update private.bite_property_trials set starts_at=now()-interval '31 days',ends_at=now()-interval '1 day' where property_id=c.property;
  begin perform public.bite_pc_staff(c.property,booking,'issue',rev,null);
   raise exception 'Expired trial reissued';
  exception when insufficient_privilege then null;end;
  perform public.bite_pc_staff(c.property,booking,'revoke',rev,null);
  -- Isolated verified-receipt fixture only, no provider traffic or payment.
  update private.bite_subscription_offers set sale_enabled=true where offer_code='starter_year';
  attempt:=(public.bite_prepare_paid_subscription(c.property,c.actor,gen_random_uuid(),1,'starter_year')->>'attempt_id')::uuid;
  if private.bite_pc_eligible(c.property) then raise exception 'Pending checkout granted access';end if;
  perform public.bite_record_paid_subscription(c.property,c.actor,attempt,case when c.kind='hotel' then '111112' else '111113' end,149900,'INR');
  update private.bite_subscription_offers set sale_enabled=false where offer_code='starter_year';
  reply:=public.bite_pc_staff(c.property,booking,'issue',null,null);
  if (public.bite_pc_guest(reply->>'token',null,null,null,null)->>'terms') is distinct from 'Synthetic custom property policy' then raise exception 'Existing terms replaced';end if;
  perform public.bite_property_command(c.property,'cancel',jsonb_build_object('id',booking),gen_random_uuid());
  if exists(select from private.bite_pc where stay=booking) then raise exception 'Link survived cancellation'; end if;
 end loop;
end $test$;
rollback;
select 'Onboarding: verified signup to Professional, scoped outlet, trial, reservation, guest notice, exclusion, expired trial, paid receipt, cancellation passed' result;
