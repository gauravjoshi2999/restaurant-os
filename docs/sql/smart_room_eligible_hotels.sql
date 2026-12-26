-- Upgrade an existing one-hotel deployment in one transaction.
-- Leave automatic rollout OFF until the reviewed web build is ready.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';

create table private.bite_room_rollout (
 singleton boolean primary key default true check (singleton),
 pilot uuid not null references public.bite_properties(id),
 enabled boolean not null default false,
 excluded uuid[] not null default '{}' check (array_position(excluded,null::uuid) is null)
);
alter table private.bite_room_rollout enable row level security;
revoke all on private.bite_room_rollout from public,anon,authenticated,service_role;

-- Discover the original property from all three validated constraints, never a GUC.
do $scope$
declare r record; candidate uuid; original uuid; n integer:=0;
begin
 for r in select c.conrelid,pg_get_constraintdef(c.oid) as def from pg_constraint c
  join pg_class t on t.oid=c.conrelid
  where c.conname='smart_room_enabled_property' and c.contype='c' and c.convalidated and t.relrowsecurity
    and c.conrelid in ('private.bite_room_guest_sessions'::regclass,'private.bite_guest_assistance_requests'::regclass,'private.bite_guest_food_requests'::regclass)
 loop
  candidate:=substring(r.def from '''([0-9a-f-]{36})''')::uuid;
  if candidate is null or r.def<>format('CHECK ((property_id = %L::uuid))',candidate)
   or (original is not null and original<>candidate) then raise exception 'Unexpected previous scope';end if;
  original:=candidate;n:=n+1;
 end loop;
 if n<>3 or not coalesce(private.bite_pc_eligible(original),false) then
  raise exception 'Stop before modifying the active pilot';
 end if;
 insert into private.bite_room_rollout(pilot) values(original);
end $scope$;

-- Reuse the verified owner, capability, trial and paid-receipt test.
-- This function neither enrols pre-check-in nor grants subscriptions.
create function private.bite_smart_room_enabled(p_property uuid) returns boolean
language sql stable security invoker set search_path='' as $fn$
 select exists(select from private.bite_room_rollout r where (r.enabled or r.pilot=p_property)
  and not (p_property=any(r.excluded)) and private.bite_pc_eligible(p_property))
$fn$;
revoke all on function private.bite_smart_room_enabled(uuid) from public,anon,authenticated,service_role;

-- Return intake and drain status only to existing room staff. Existing orders
-- must remain resolvable even if a trial expires in the middle of a shift.
create function private.bite_smart_room_visible(p_property uuid) returns integer
language sql stable security definer set search_path='' as $fn$
 select case when auth.uid() is not null and private.bite_can(p_property,'hotel_rooms')
  then case when private.bite_smart_room_enabled(p_property) then 2
   when exists(select from private.bite_guest_food_requests where property_id=p_property and phase in ('requested','in_progress','ready'))
     or exists(select from private.bite_guest_assistance_requests where property_id=p_property and phase in ('requested','in_progress')) then 1
   else 0 end
  else 0 end
$fn$;
revoke all on function private.bite_smart_room_visible(uuid) from public,anon,authenticated,service_role;
grant execute on function private.bite_smart_room_visible(uuid) to authenticated;

-- Stable historical rows must remain revocable and pending tasks resolvable on expiry.
-- Require current eligibility on every insert, tenant change and token replacement.
create function private.bite_smart_room_write_guard() returns trigger
language plpgsql security invoker set search_path='' as $fn$
begin
 if (tg_op='UPDATE' and old.property_id is distinct from new.property_id)
  or not private.bite_smart_room_enabled(new.property_id) then
  raise exception 'Smart Room permission denied' using errcode='42501';
 end if;
 return new;
end $fn$;
revoke all on function private.bite_smart_room_write_guard() from public,anon,authenticated,service_role;
create trigger bite_smart_room_write_guard before insert or update of property_id,token_hash,issued_at,expires_at
 on private.bite_room_guest_sessions for each row execute function private.bite_smart_room_write_guard();
create trigger bite_smart_room_write_guard before insert or update of property_id
 on private.bite_guest_food_requests for each row execute function private.bite_smart_room_write_guard();
create trigger bite_smart_room_write_guard before insert or update of property_id
 on private.bite_guest_assistance_requests for each row execute function private.bite_smart_room_write_guard();

do $patch$
declare
 target regprocedure; before_def text; after_def text; old_guard text; new_guard text;
 pilot_id uuid; privileges aclitem[]; tab regclass;
begin
 select pilot into strict pilot_id from private.bite_room_rollout;
 foreach target in array array[
  'private.bite_room_guest_issue_v1(uuid,uuid)'::regprocedure,
  'private.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text)'::regprocedure,
  'private.bite_guest_food_manual_authorize_v1(uuid)'::regprocedure,
  'public.bite_owner_pro_hotel_workspace(uuid)'::regprocedure,
  'private.bite_room_guest_assert_v1(text)'::regprocedure
 ] loop
  select pg_get_functiondef(oid),proacl into strict before_def,privileges from pg_proc where oid=target;
  if target='public.bite_owner_pro_hotel_workspace(uuid)'::regprocedure then
   old_guard:=format($old$case when p_property = %L::uuid and private.bite_can(p_property,'hotel_rooms') then jsonb_build_object('guest_service_inbox',public.bite_guest_service_inbox_v1(p_property))$old$,pilot_id);
   new_guard:=$new$case when private.bite_can(p_property,'hotel_rooms') and private.bite_smart_room_visible(p_property)>0 then
    jsonb_build_object('guest_service_inbox',public.bite_guest_service_inbox_v1(p_property) ||
      jsonb_build_object('intake_enabled',private.bite_smart_room_visible(p_property)=2))$new$;
  elsif target='private.bite_room_guest_assert_v1(text)'::regprocedure then
   old_guard:='select * into p from public.bite_properties where id=g.property_id;';
   new_guard:=$check$if not private.bite_smart_room_enabled(g.property_id) then
    raise exception 'Guest session invalid or expired' using errcode='42501';
   end if;
   $check$||old_guard;
  else
   old_guard:=format('if p_property is distinct from %L::uuid then raise exception ''Smart Room permission denied''',pilot_id);
   new_guard:='if not private.bite_smart_room_enabled(p_property) then raise exception ''Smart Room permission denied''';
  end if;
  if array_length(string_to_array(before_def,old_guard),1) is distinct from 2 then raise exception 'Unexpected guard in %',target;end if;
  after_def:=replace(before_def,old_guard,new_guard);
  execute after_def;
  if pg_get_functiondef(target) is distinct from after_def or privileges is distinct from (select proacl from pg_proc where oid=target)
   then raise exception 'Unexpected routine drift %',target;end if;
 end loop;
 if has_function_privilege('anon','public.bite_owner_pro_hotel_workspace(uuid)','execute')
 or not has_function_privilege('authenticated','public.bite_owner_pro_hotel_workspace(uuid)','execute')
 or not exists(select 1 from pg_trigger where tgrelid='public.bite_stays'::regclass and tgname='bite_room_guest_revoke_on_stay_change_v1' and tgenabled='O')
 then raise exception 'Check workspace and checkout security';end if;
 -- Only retire the obsolete literal equality after confirming the replacement guard.
 foreach tab in array array['private.bite_room_guest_sessions'::regclass,'private.bite_guest_assistance_requests'::regclass,'private.bite_guest_food_requests'::regclass] loop
  if not exists(select from pg_trigger where tgrelid=tab and tgname='bite_smart_room_write_guard' and tgenabled='O')
    or has_table_privilege('authenticated',tab,'INSERT') or has_table_privilege('anon',tab,'INSERT')
   then raise exception 'Missing Smart Room protection';end if;
  execute format('alter table %s drop constraint smart_room_enabled_property',tab);
 end loop;
end $patch$;
commit;
