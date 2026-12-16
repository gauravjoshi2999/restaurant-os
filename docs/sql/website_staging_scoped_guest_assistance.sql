-- Isolated website staging only. Never apply to production.
-- Existing canonical locked #9/#10 implementation is retained. No new provider
-- or food issuance, no staff role elevation, no synthetic business rows.
begin;
do $pre$
begin
 if to_regclass('bite_partner_stage_private.website_owner_identity') is null
 or to_regprocedure('bite_partner_stage_private.website_booking_scope(uuid)') is null
 or to_regnamespace('bite_website_guest_private') is null
 then raise exception 'Not the scoped website staging baseline';end if;
 if exists(select 1 from public.bite_properties) or exists(select 1 from private.bite_room_guest_sessions)
 or exists(select 1 from private.bite_guest_assistance_requests) or exists(select 1 from private.bite_guest_food_requests)
 then raise exception 'Staging baseline changed; require independent review';end if;
 if (select count(*) from pg_trigger where not tgisinternal and tgenabled='O'
 and tgname in ('bite_guest_food_task_guard_v1','bite_guest_food_stay_guard_v1','bite_guest_assistance_guard_v1','bite_guest_assistance_close_v1'))<>4
 then raise exception 'Missing canonical guest request guards';end if;
 if not (select relrowsecurity from pg_class where oid='private.bite_guest_assistance_requests'::regclass)
 or has_schema_privilege('anon','private','usage') or has_schema_privilege('authenticated','private','usage')
 or has_schema_privilege('anon','bite_website_guest_private','create') or has_schema_privilege('authenticated','bite_website_guest_private','create')
 then raise exception 'Unexpected staging ACL';end if;
 if exists(select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public'
 and (p.proname like 'bite_guest_assistance_%' or p.proname like 'bite_guest_food_%' or p.proname='bite_guest_service_inbox_v1')
 and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute')))
 then raise exception 'Guest request access already changed';end if;
end $pre$;

-- Token entry points retain the canonical active-stay checks and property lock;
-- only unlinked hotel-only properties may use these staging assistance paths.
create or replace function bite_website_guest_private.assistance_submit(p_token text,p_request uuid,p_service text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_guest_food_lock_v1(p_token);
 if not exists(select 1 from public.bite_properties p where p.id=g.property_id and p.business_type='hotel')
 or exists(select 1 from public.bite_property_outlets o where o.property_id=g.property_id)
 then raise exception 'Guest service unavailable' using errcode='42501';end if;
 return private.bite_guest_assistance_create_v1(g.property_id,g.stay_id,p_request,p_service,p_note,null);
end $fn$;
create or replace function bite_website_guest_private.assistance_list(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 if not exists(select 1 from public.bite_properties p where p.id=g.property_id and p.business_type='hotel')
 or exists(select 1 from public.bite_property_outlets o where o.property_id=g.property_id)
 then raise exception 'Guest service unavailable' using errcode='42501';end if;
 return private.bite_guest_assistance_list_v1(p_token);
end $fn$;

-- Existing confirmed Owner and current auth.sessions checks stay mandatory.
create or replace function bite_partner_stage_private.website_assistance_manual(p_property uuid,p_stay uuid,p_request uuid,p_service text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
begin
 perform bite_partner_stage_private.website_booking_scope(p_property);
 return private.bite_guest_assistance_manual_v1(p_property,p_stay,p_request,p_service,p_note);
end $fn$;
create or replace function bite_partner_stage_private.website_assistance_staff(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
begin
 perform bite_partner_stage_private.website_booking_scope(p_property);
 return private.bite_guest_assistance_staff_v1(p_property,p_task,p_action,p_expected,p_reason);
end $fn$;
create or replace function bite_partner_stage_private.website_assistance_queue(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 perform bite_partner_stage_private.website_booking_scope(p_property);
 return private.bite_guest_assistance_queue_v1(p_property);
end $fn$;
create or replace function bite_partner_stage_private.website_assistance_inbox(p_property uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select jsonb_build_object('food','[]'::jsonb,'assistance',bite_partner_stage_private.website_assistance_queue(p_property))
$fn$;

-- Preserve browser contract and argument names. Public entry points are invoker
-- wrappers; the non-exposed helper schemas own the narrow authorization.
create or replace function public.bite_guest_assistance_submit_v1(p_token text,p_request uuid,p_service text,p_note text)
returns jsonb language sql security invoker set search_path='' as $fn$select bite_website_guest_private.assistance_submit(p_token,p_request,p_service,p_note)$fn$;
create or replace function public.bite_guest_assistance_list_v1(p_token text)
returns jsonb language sql stable security invoker set search_path='' as $fn$select bite_website_guest_private.assistance_list(p_token)$fn$;
create or replace function public.bite_guest_assistance_manual_v1(p_property uuid,p_stay uuid,p_request uuid,p_service text,p_note text)
returns jsonb language sql security invoker set search_path='' as $fn$select bite_partner_stage_private.website_assistance_manual(p_property,p_stay,p_request,p_service,p_note)$fn$;
create or replace function public.bite_guest_assistance_staff_v1(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text)
returns jsonb language sql security invoker set search_path='' as $fn$select bite_partner_stage_private.website_assistance_staff(p_property,p_task,p_action,p_expected,p_reason)$fn$;
create or replace function public.bite_guest_assistance_queue_v1(p_property uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$select bite_partner_stage_private.website_assistance_queue(p_property)$fn$;
create or replace function public.bite_guest_service_inbox_v1(p_property uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$select bite_partner_stage_private.website_assistance_inbox(p_property)$fn$;
revoke all on function bite_website_guest_private.assistance_submit(text,uuid,text,text),bite_website_guest_private.assistance_list(text),public.bite_guest_assistance_submit_v1(text,uuid,text,text),public.bite_guest_assistance_list_v1(text) from public,anon,authenticated,service_role;
grant execute on function bite_website_guest_private.assistance_submit(text,uuid,text,text),bite_website_guest_private.assistance_list(text),public.bite_guest_assistance_submit_v1(text,uuid,text,text),public.bite_guest_assistance_list_v1(text) to anon,authenticated;
revoke all on function bite_partner_stage_private.website_assistance_manual(uuid,uuid,uuid,text,text),bite_partner_stage_private.website_assistance_staff(uuid,uuid,text,text,text),bite_partner_stage_private.website_assistance_queue(uuid),bite_partner_stage_private.website_assistance_inbox(uuid),public.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text),public.bite_guest_assistance_staff_v1(uuid,uuid,text,text,text),public.bite_guest_assistance_queue_v1(uuid),public.bite_guest_service_inbox_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function bite_partner_stage_private.website_assistance_manual(uuid,uuid,uuid,text,text),bite_partner_stage_private.website_assistance_staff(uuid,uuid,text,text,text),bite_partner_stage_private.website_assistance_queue(uuid),bite_partner_stage_private.website_assistance_inbox(uuid),public.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text),public.bite_guest_assistance_staff_v1(uuid,uuid,text,text,text),public.bite_guest_assistance_queue_v1(uuid),public.bite_guest_service_inbox_v1(uuid) to authenticated;
do $post$
declare n int;
begin
 select count(*) into n from pg_proc p join pg_namespace s on s.oid=p.pronamespace
 where s.nspname='public' and p.proname in ('bite_guest_assistance_submit_v1','bite_guest_assistance_list_v1','bite_guest_assistance_manual_v1','bite_guest_assistance_staff_v1','bite_guest_assistance_queue_v1','bite_guest_service_inbox_v1')
 and not p.prosecdef and has_function_privilege('authenticated',p.oid,'execute') and not has_function_privilege('service_role',p.oid,'execute')
 and has_function_privilege('anon',p.oid,'execute')=(p.proname in ('bite_guest_assistance_submit_v1','bite_guest_assistance_list_v1'));
 if n<>6 then raise exception 'Assistance wrapper ACL mismatch';end if;
 if exists(select 1 from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public'
 and (p.proname like 'bite_guest_food_%' or p.proname='bite_guest_assistance_assign_v1')
 and (has_function_privilege('anon',p.oid,'execute') or has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute')))
 then raise exception 'Food or staff-assignment gate changed';end if;
 if exists(select 1 from private.bite_guest_assistance_requests) or exists(select 1 from private.bite_guest_food_requests) then raise exception 'Unexpected business rows';end if;
end $post$;
commit;
