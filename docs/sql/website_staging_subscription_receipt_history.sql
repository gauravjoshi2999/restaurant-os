-- Isolated website staging only; never apply this staging envelope to production.
-- Derived from production review candidate blob 0d0a01e3919d53a61df69efd108bb4d78a7f300c.
-- Read existing immutable verified receipts. No provider call, checkout, receipt
-- issuance, entitlement change, accounting mutation or raw ledger privileges.
begin;
do $stage$
begin
 if to_regclass('bite_partner_stage_private.website_owner_identity') is null
 or to_regprocedure('bite_partner_stage_private.website_booking_scope(uuid)') is null
 or exists(select 1 from public.bite_properties)
 or exists(select 1 from private.bite_paid_subscription_receipts)
 or exists(select 1 from private.bite_paid_subscription_attempts)
 or exists(select 1 from private.bite_paid_subscription_terms)
 then raise exception 'Not the expected isolated website staging baseline';end if;
end $stage$;
create schema bite_subscription_history_private;
revoke all on schema bite_subscription_history_private from public,anon,authenticated,service_role;
grant usage on schema bite_subscription_history_private to authenticated;

create function bite_subscription_history_private.read_receipts(
 p_property uuid,p_before_at timestamptz,p_before_id uuid
) returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare v_actor uuid:=auth.uid();
begin
 if p_property is null or v_actor is null
 or coalesce(auth.jwt()->>'role','')<>'authenticated'
 or not exists(
   select 1 from auth.users u join auth.sessions s on s.user_id=u.id
   where u.id=v_actor and s.id::text=coalesce(auth.jwt()->>'session_id','')
   and u.deleted_at is null and u.email_confirmed_at is not null
   and not coalesce(u.is_anonymous,true)
   and coalesce(u.banned_until,'-infinity'::timestamptz)<=now()
   and (s.not_after is null or s.not_after>now())
 )
 or not exists(select 1 from public.bite_property_members m
  where m.property_id=p_property and m.user_id=v_actor and m.role='owner' and m.active)
 or exists(select 1 from public.platform_admins a where a.user_id=v_actor)
 then raise exception 'Active property Owner session required' using errcode='42501';end if;
 -- Preserve the existing narrow staging Owner enrollment and hotel scope.
 perform bite_partner_stage_private.website_booking_scope(p_property);
 if (p_before_at is null)<>(p_before_id is null)
 then raise exception 'Invalid receipt history cursor' using errcode='22023';end if;
 return (
  with matched as (
   select r.attempt_id as receipt_id,r.verified_at,a.offer_code,
    a.amount_paise,a.currency,t.starts_at,t.ends_at
   from private.bite_paid_subscription_receipts r
   join private.bite_paid_subscription_attempts a on a.id=r.attempt_id
   left join private.bite_paid_subscription_terms t
    on t.receipt_id=r.attempt_id and t.property_id=a.property_id
   where a.property_id=p_property and a.status='paid'
     and a.currency='INR' and a.amount_paise>0
     and (p_before_at is null or (r.verified_at,r.attempt_id)<(p_before_at,p_before_id))
   order by r.verified_at desc,r.attempt_id desc limit 21
  ), page as (
   select * from matched order by verified_at desc,receipt_id desc limit 20
  )
  select jsonb_build_object('version',1,'property_id',p_property,
   'receipts',coalesce((select jsonb_agg(to_jsonb(page) order by verified_at desc,receipt_id desc) from page),'[]'::jsonb),
   'has_more',(select count(*)>20 from matched))
 );
end $fn$;

create function public.bite_owner_subscription_receipt_history_v1(
 p_property uuid,p_before_at timestamptz,p_before_id uuid
) returns jsonb language sql stable security invoker set search_path='' as $fn$
 select bite_subscription_history_private.read_receipts(p_property,p_before_at,p_before_id)
$fn$;

revoke all on function bite_subscription_history_private.read_receipts(uuid,timestamptz,uuid),
 public.bite_owner_subscription_receipt_history_v1(uuid,timestamptz,uuid)
 from public,anon,authenticated,service_role;
grant execute on function bite_subscription_history_private.read_receipts(uuid,timestamptz,uuid),
 public.bite_owner_subscription_receipt_history_v1(uuid,timestamptz,uuid) to authenticated;

do $check$
begin
 if has_schema_privilege('anon','bite_subscription_history_private','usage')
 or has_schema_privilege('service_role','bite_subscription_history_private','usage')
 or has_schema_privilege('authenticated','bite_subscription_history_private','create')
 or has_function_privilege('anon','public.bite_owner_subscription_receipt_history_v1(uuid,timestamptz,uuid)','execute')
 or has_function_privilege('service_role','public.bite_owner_subscription_receipt_history_v1(uuid,timestamptz,uuid)','execute')
 or not has_function_privilege('authenticated','public.bite_owner_subscription_receipt_history_v1(uuid,timestamptz,uuid)','execute')
 or exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='private' and c.relname in ('bite_paid_subscription_receipts','bite_paid_subscription_attempts','bite_paid_subscription_terms')
  and (not c.relrowsecurity or has_table_privilege('anon',c.oid,'select') or has_table_privilege('authenticated',c.oid,'select')))
 then raise exception 'Unexpected receipt history access';end if;
end $check$;
commit;
