-- Review candidate. Generate the versioned migration via Supabase CLI in isolated QA.
-- Existing preparation record is authoritative; no changes to orders, financials or status history.
create function private.bite_adjust_preparation_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb; oid uuid; o public.orders; prep public.bite_owner_order_preparation; eta integer; revision timestamptz; started timestamptz; result jsonb;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'orders_manage','online_food_orders');
 if auth.uid() is null or not public.has_restaurant_role(p_restaurant_id,array['owner']) then
  raise exception 'Restaurant Owner required' using errcode='42501';
 end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'online.adjust_eta',p_payload);
 if prior is not null then return prior; end if;
 oid:=(p_payload->>'id')::uuid;
 select * into o from public.orders where id=oid and restaurant_id=p_restaurant_id and channel='Own Platform' and not is_demo for update;
 if not found or o.status is distinct from 'Preparing' or p_payload->>'status' is distinct from 'Preparing' then
  raise exception 'Order is no longer preparing; refresh' using errcode='40001';
 end if;
 if not exists(select 1 from public.order_financials where order_id=oid and restaurant_id=p_restaurant_id and channel='Own Platform' and payment_status='paid' and not is_demo) then
  raise exception 'Verified paid order required';
 end if;
 if jsonb_typeof(p_payload->'eta') is distinct from 'number' or coalesce(p_payload->>'eta','') !~ '^[0-9]{1,3}$' then raise exception 'Choose whole 5-120 minutes'; end if;
 eta:=(p_payload->>'eta')::integer;
 if eta not between 5 and 120 then raise exception 'Choose whole 5-120 minutes'; end if;
 revision:=(p_payload->>'expected_updated_at')::timestamptz;
 select * into prep from public.bite_owner_order_preparation where order_id=oid and restaurant_id=p_restaurant_id for update;
 if not found or prep.eta_minutes is null or revision is null or prep.updated_at is distinct from revision then
  raise exception 'Preparation changed; refresh' using errcode='40001';
 end if;
 select max(h.changed_at) into started from public.order_status_history h where h.order_id=oid and h.restaurant_id=p_restaurant_id and h.to_status='Preparing';
 if started is null or started>clock_timestamp() then raise exception 'Preparation start unavailable'; end if;
 -- Total minutes remain anchored to canonical Preparing history, not time of edit.
 update public.bite_owner_order_preparation set eta_minutes=eta,updated_by=auth.uid(),
  updated_at=greatest(clock_timestamp(),prep.updated_at+interval '1 microsecond')
 where order_id=oid and restaurant_id=p_restaurant_id returning * into prep;
 result:=jsonb_build_object('id',oid,'status','Preparing','eta_minutes',prep.eta_minutes,'updated_at',prep.updated_at,'ready_at',started+make_interval(mins=>eta));
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'online.adjust_eta',oid,result);
end $$;

create function public.bite_owner_adjust_preparation_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language sql security invoker set search_path='' as $$
 select private.bite_adjust_preparation_v1(p_restaurant_id,p_property_id,p_request_id,p_payload)
$$;
revoke all on function private.bite_adjust_preparation_v1(uuid,uuid,uuid,jsonb),public.bite_owner_adjust_preparation_v1(uuid,uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function private.bite_adjust_preparation_v1(uuid,uuid,uuid,jsonb),public.bite_owner_adjust_preparation_v1(uuid,uuid,uuid,jsonb) to authenticated;

-- Customer sees only the derived timing for their own verified paid Preparing order.
-- No grants/policy changes to private preparation records or financials.
create function private.bite_customer_preparation_projection_v1(p_order_id uuid)
returns jsonb language sql stable security definer set search_path='' as $$
 select jsonb_build_object('order_id',o.id,'eta_minutes',p.eta_minutes,'ready_at',h.started+make_interval(mins=>p.eta_minutes))
 from public.orders o join public.bite_owner_order_preparation p on p.order_id=o.id and p.restaurant_id=o.restaurant_id
 cross join lateral (select max(s.changed_at) as started from public.order_status_history s where s.order_id=o.id and s.restaurant_id=o.restaurant_id and s.to_status='Preparing') h
 where auth.uid() is not null and o.customer_id=auth.uid() and o.id=p_order_id and o.channel='Own Platform'
  and not o.is_demo and o.status='Preparing' and p.eta_minutes between 5 and 120 and h.started is not null and h.started<=now()
  and exists(select 1 from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and f.channel='Own Platform' and f.payment_status='paid' and not f.is_demo)
$$;
create function public.bite_customer_preparation_v1(p_order_id uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.bite_customer_preparation_projection_v1(p_order_id)
$$;
revoke all on function private.bite_customer_preparation_projection_v1(uuid),public.bite_customer_preparation_v1(uuid) from public,anon,authenticated;
grant execute on function private.bite_customer_preparation_projection_v1(uuid),public.bite_customer_preparation_v1(uuid) to authenticated;

-- Add capability to the unchanged existing owner contract. Older deployments do not advertise it.
create or replace function public.bite_owner_restaurant_contract_v1(p_restaurant_id uuid,p_property_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff']) or not exists(select 1 from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id where o.property_id=p_property_id and o.restaurant_id=p_restaurant_id and m.user_id=auth.uid() and m.active) then raise exception 'Verified restaurant/property membership required' using errcode='42501';end if;
 return jsonb_build_object('version',1,'atomic_pos',true,'menu_channels',true,'draft_commands',true,'refund_review',true,'review_drafts',true,'order_preparation',true,'order_signals',true,'order_eta_adjustment',true);
end $$;
revoke all on function public.bite_owner_restaurant_contract_v1(uuid,uuid) from public,anon;
grant execute on function public.bite_owner_restaurant_contract_v1(uuid,uuid) to authenticated;
