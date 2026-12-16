-- Existing isolated website staging only; not for production.
-- Read-only authorization and entitlement projections. Never enroll, grant a role,
-- create a property, copy personal data, activate a sale, or change a plan.
begin;
do $pre$
begin
 if to_regclass('bite_partner_stage_private.website_owner_identity') is null
 or to_regprocedure('bite_partner_stage_private.website_secondary_role(text)') is null
 or to_regprocedure('bite_partner_stage_private.website_issue_entitlement(uuid,boolean)') is null
 or to_regprocedure('bite_partner_stage_private.website_hotel_scope(uuid)') is null
 or to_regprocedure('public.bite_property_trial_usage(uuid)') is not null
 or to_regprocedure('public.bite_website_role_status_v1()') is not null
 or (select count(*) from auth.users)<>3
 or exists(select 1 from bite_partner_stage_private.website_secondary_identity)
 or exists(select 1 from public.platform_admins)
 or exists(select 1 from public.bite_properties)
 or exists(select 1 from public.bite_property_outlets)
 or exists(select 1 from private.bite_property_trials)
 or exists(select 1 from private.bite_paid_subscription_terms)
 or exists(select 1 from private.bite_paid_subscription_attempts)
 or exists(select 1 from private.bite_paid_subscription_receipts)
 then raise exception 'Expected isolated authorization baseline changed';end if;
end $pre$;

create function bite_partner_stage_private.website_role_status()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v_role text:='unassigned'; v_ctx jsonb;
begin
 if auth.uid() is null or coalesce(auth.jwt()->>'role','')<>'authenticated'
 or not exists(select 1 from auth.users u join auth.sessions s on s.user_id=u.id
 where u.id=auth.uid() and s.id::text=coalesce(auth.jwt()->>'session_id','')
 and u.email_confirmed_at is not null and u.deleted_at is null and not coalesce(u.is_anonymous,true)
 and coalesce(u.banned_until,'-infinity'::timestamptz)<=now() and (s.not_after is null or s.not_after>now()))
 then raise exception 'Confirmed active session required' using errcode='42501';end if;
 if exists(select 1 from bite_partner_stage_private.website_owner_identity i where i.user_id=auth.uid()) then
  if exists(select 1 from public.platform_admins where user_id=auth.uid())
  or exists(select 1 from bite_partner_stage_private.website_secondary_identity where user_id=auth.uid())
  then raise exception 'Conflicting role assignment' using errcode='42501';end if;
  v_ctx:=bite_partner_stage_private.website_owner_context();
  v_role:='owner';
 elsif bite_partner_stage_private.website_secondary_role('admin') then v_role:='admin';
 elsif bite_partner_stage_private.website_secondary_role('customer') then v_role:='customer';
 end if;
 return jsonb_build_object('version',1,'role',v_role,'authorized',v_role<>'unassigned','staging_only',true);
end $fn$;
create function public.bite_website_role_status_v1()
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select bite_partner_stage_private.website_role_status()
$fn$;

-- Restore the exact usage interface already called by Owner Subscription.
-- Extend it with explicit staging property/entitlement readiness, while using
-- the existing entitlement predicate for the decision. No enrollment write.
create function bite_partner_stage_private.website_trial_usage(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare pr public.bite_properties; tr private.bite_property_trials; v_count integer; v_rooms integer;
 v_mapped integer; v_restaurant uuid; v_mapping text:='not_mapped'; v_mode text;
 v_status text; v_entitlement text; v_result jsonb;
begin
 perform bite_partner_stage_private.website_owner_context();
 select p.* into pr from public.bite_properties p join public.bite_businesses b on b.id=p.business_id and b.owner_id=auth.uid()
 join public.bite_property_members m on m.property_id=p.id and m.user_id=auth.uid() and m.active and m.role='owner'
 where p.id=p_property;
 if not found or exists(select 1 from public.platform_admins where user_id=auth.uid()) then raise exception 'Owned property required' using errcode='42501';end if;
 select count(*) into v_mapped from public.bite_property_outlets where property_id=p_property;
 if pr.business_type='hotel' and v_mapped=0 then
  perform bite_partner_stage_private.website_hotel_scope(p_property);v_mapping:='not_required';
 elsif pr.business_type in ('restaurant','hybrid') and v_mapped=1 then
  select restaurant_id into v_restaurant from public.bite_property_outlets where property_id=p_property;
  begin
   perform bite_partner_stage_private.website_operational_scope(p_property,v_restaurant);v_mapping:='approved';
  exception when insufficient_privilege then v_mapping:='review_required';end;
 elsif v_mapped<>0 then v_mapping:='review_required';
 elsif exists(select 1 from public.bite_outlet_applications a where a.property_id=p_property and a.submitted_by=auth.uid())
 then v_mapping:='pending_review';end if;
 select * into tr from private.bite_property_trials where property_id=p_property;
 if not found then v_result:=jsonb_build_object('status','not_enrolled');
 else
  select count(*) into v_count from private.bite_trial_pos_bills where property_id=p_property;
  select count(*) into v_rooms from public.bite_rooms where property_id=p_property and active;
  v_status:=case when statement_timestamp()<tr.starts_at then 'not_started' when statement_timestamp()>=tr.ends_at then 'expired' else 'trial' end;
  v_result:=jsonb_build_object('status',v_status,'starts_at',tr.starts_at,'ends_at',tr.ends_at,
   'pos_bills_used',v_count,'pos_bill_limit',tr.pos_bill_limit,'pos_bills_remaining',greatest(0,tr.pos_bill_limit-v_count),
   'active_rooms',v_rooms,'room_limit',tr.room_limit,'rooms_remaining',greatest(0,tr.room_limit-v_rooms));
 end if;
 v_mode:=bite_partner_stage_private.website_issue_entitlement(p_property,pr.business_type='hotel');
 v_entitlement:=case when v_mode in ('paid','trial') then v_mode
 when exists(select 1 from private.bite_paid_subscription_terms where property_id=p_property and ends_at>statement_timestamp()) then 'review_required'
 when exists(select 1 from private.bite_paid_subscription_terms where property_id=p_property) then 'expired'
 when v_result->>'status'='trial' then 'limit_reached'
 else v_result->>'status' end;
 return v_result||jsonb_build_object('staging_setup',jsonb_build_object('version',1,'property_id',p_property,'mapping',v_mapping,
 'entitlement',v_entitlement,'new_pos_entitlement',coalesce(pr.business_type<>'hotel' and v_mapping='approved' and v_mode in ('paid','trial'),false),
 'purchase_enabled',false,'existing_checkout_entitlement_independent',true));
end $fn$;
create function public.bite_property_trial_usage(p_property uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select bite_partner_stage_private.website_trial_usage(p_property)
$fn$;
revoke all on function bite_partner_stage_private.website_role_status(),public.bite_website_role_status_v1(),
 bite_partner_stage_private.website_trial_usage(uuid),public.bite_property_trial_usage(uuid) from public,anon,authenticated,service_role;
grant execute on function bite_partner_stage_private.website_role_status(),public.bite_website_role_status_v1(),
 bite_partner_stage_private.website_trial_usage(uuid),public.bite_property_trial_usage(uuid) to authenticated;

do $post$
begin
 if exists(select 1 from pg_proc p where p.oid in('public.bite_website_role_status_v1()'::regprocedure,'public.bite_property_trial_usage(uuid)'::regprocedure) and
 (p.prosecdef or not has_function_privilege('authenticated',p.oid,'execute') or has_function_privilege('anon',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute')))
 or has_schema_privilege('authenticated','private','usage')
 or exists(select 1 from public.bite_properties)
 or exists(select 1 from public.bite_property_outlets)
 or exists(select 1 from bite_partner_stage_private.website_secondary_identity)
 or exists(select 1 from public.platform_admins)
 or exists(select 1 from private.bite_property_trials)
 or exists(select 1 from private.bite_paid_subscription_terms)
 or exists(select 1 from private.bite_paid_subscription_attempts)
 or exists(select 1 from private.bite_paid_subscription_receipts)
 or (select count(*) from auth.users)<>3
 then raise exception 'Authorization projection changed protected state';end if;
end $post$;
set local role authenticated;
set local request.jwt.claims='{}';
do $deny$
begin
 begin
  perform public.bite_website_role_status_v1();
  raise exception 'Missing session role projection allowed';
 exception when insufficient_privilege then null;end;
 begin
  perform public.bite_property_trial_usage('00000000-0000-0000-0000-000000000000'::uuid);
  raise exception 'Missing session usage projection allowed';
 exception when insufficient_privilege then null;end;
end $deny$;
reset role;
notify pgrst,'reload schema';
commit;
