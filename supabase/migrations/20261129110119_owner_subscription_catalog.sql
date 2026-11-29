-- Read the same approved prices that will back checkout. Catalog reads do not create
-- a checkout or enable a sale. Access is scoped to active Owners.
create function private.bite_owner_subscription_catalog(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.bite_property_role(p_property) is distinct from 'owner' then
  raise exception 'Only the property Owner can view the subscription catalog' using errcode='42501';
 end if;
 return (
  select jsonb_build_object('version',1,'offers',coalesce(jsonb_agg(
   jsonb_build_object(
    'offer_code',offer_code,'amount_paise',amount_paise,'currency',currency,
    'billing_months',billing_months,'pos_bill_limit',pos_bill_limit,
    'room_limit',room_limit,'extra_pos_bills',extra_pos_bills,
    'hotel_checkout_unlimited',hotel_checkout_unlimited
   ) order by offer_code
  ),'[]'::jsonb))
  from private.bite_subscription_offers where catalog_version=1
 );
end;
$$;
revoke all on function private.bite_owner_subscription_catalog(uuid) from public,anon,authenticated,service_role;
grant execute on function private.bite_owner_subscription_catalog(uuid) to authenticated;

create function public.bite_owner_subscription_catalog(p_property uuid) returns jsonb
language sql stable security invoker set search_path='' as $$
 select private.bite_owner_subscription_catalog(p_property);
$$;
revoke all on function public.bite_owner_subscription_catalog(uuid) from public,anon,authenticated,service_role;
grant execute on function public.bite_owner_subscription_catalog(uuid) to authenticated;
