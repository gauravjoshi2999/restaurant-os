-- Isolated website staging only. Existing signed Admin Home read contract.
-- Canonical 20261118045931_super_admin_workspace.sql predicates, restricted
-- to the existing submitted-outlet Admin scope. No payment/provider actions.
-- Missing support source is explicitly unavailable, not a fabricated zero.
begin;
do $pre$
begin
 if to_regprocedure('public.bite_super_admin_overview_v1()') is not null
 or to_regprocedure('bite_partner_stage_private.website_admin_overview()') is not null
 or to_regprocedure('bite_partner_stage_private.website_admin_read_outlet(uuid)') is null
 or to_regprocedure('bite_partner_stage_private.website_secondary_role(text)') is null
 or (select count(*) from auth.users)<>3
 or (select count(*) from bite_partner_stage_private.website_owner_identity)<>1
 or (select count(*) from bite_partner_stage_private.website_secondary_identity)<>2
 or (select count(*) from public.platform_admins)<>1
 or to_regclass('public.customer_support_tickets') is not null
 then raise exception 'Unexpected isolated overview baseline';end if;
end $pre$;
create function bite_partner_stage_private.website_admin_overview()
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v_start timestamptz := (timezone('Asia/Kolkata',now())::date)::timestamp at time zone 'Asia/Kolkata';
        v_result jsonb;
begin
 if auth.uid() is null or not coalesce(bite_partner_stage_private.website_secondary_role('admin'),false)
 then raise exception 'Super Admin access required' using errcode='42501';end if;
 with scoped as materialized (
   select r.id,r.onboarding_status,r.estimated_prep_minutes from public.restaurants r
   where bite_partner_stage_private.website_admin_read_outlet(r.id)
 ), platform_orders as materialized (
   select o.id,o.restaurant_id,o.order_date,o.status from public.orders o join scoped r on r.id=o.restaurant_id
   where o.channel='Own Platform' and o.is_demo is not true
 )
 select jsonb_build_object(
 'business_date',timezone('Asia/Kolkata',now())::date,
 'orders_today',(select count(*) from platform_orders where order_date>=v_start and order_date<v_start+interval '1 day'),
 'collections_today',(select coalesce(sum(f.customer_payable_amount),0) from public.order_financials f join platform_orders o on o.id=f.order_id where f.channel='Own Platform' and f.is_demo is not true and f.payment_status in ('paid','partially_refunded','refunded') and o.order_date>=v_start and o.order_date<v_start+interval '1 day'),
 'pending_restaurants',(select count(*) from scoped where onboarding_status='pending'),
 'delayed_orders',(select count(*) from platform_orders o join scoped r on r.id=o.restaurant_id where ((o.status in ('Received','New') and o.order_date<now()-interval '5 minutes') or (o.status in ('Accepted','Preparing','Ready') and o.order_date<now()-make_interval(mins=>coalesce(r.estimated_prep_minutes,30)+15)))),
 'pending_settlements',(select count(*) from public.restaurant_settlements s join scoped r on r.id=s.restaurant_id where s.status<>'paid'),
 'refund_followups',(select count(*) from public.bite_refund_jobs j join platform_orders o on o.id=j.order_id where j.status not in ('refunded','rejected','cancelled')),
 'owner_unassigned',(select count(*) from scoped r where not exists(select 1 from public.restaurant_members m where m.restaurant_id=r.id and m.role='owner')),
 'open_support','Unavailable',
 'checked_at',now(),'staging_only',true
 ) into v_result;
 return v_result;
end $fn$;
create function public.bite_super_admin_overview_v1()
returns jsonb language sql stable security invoker set search_path='' as $fn$
 select bite_partner_stage_private.website_admin_overview()
$fn$;
revoke all on function bite_partner_stage_private.website_admin_overview(),public.bite_super_admin_overview_v1() from public,anon,authenticated,service_role;
grant execute on function bite_partner_stage_private.website_admin_overview(),public.bite_super_admin_overview_v1() to authenticated;
do $acl$
begin
 if not has_function_privilege('authenticated','public.bite_super_admin_overview_v1()','execute')
 or has_function_privilege('anon','public.bite_super_admin_overview_v1()','execute')
 or has_function_privilege('service_role','public.bite_super_admin_overview_v1()','execute')
 or (select prosecdef from pg_proc where oid='public.bite_super_admin_overview_v1()'::regprocedure)
 then raise exception 'Invalid overview ACL';end if;
end $acl$;
set local role authenticated;
set local request.jwt.claims='{}';
do $deny$
begin
 begin
  perform public.bite_super_admin_overview_v1();
  raise exception 'Missing-session overview unexpectedly allowed';
 exception when insufficient_privilege then null;end;
end $deny$;
reset role;
notify pgrst,'reload schema';
commit;
