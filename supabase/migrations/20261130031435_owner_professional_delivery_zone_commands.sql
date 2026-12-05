-- Owner presentation adapter for the existing canonical PIN-zone operations.
-- No parallel serviceability model; canonical save/delete preserve PIN and fee rules.
begin;
create table public.bite_owner_delivery_zone_requests(
 request_id uuid primary key,
 property_id uuid not null references public.bite_properties(id),
 restaurant_id uuid not null references public.restaurants(id),
 actor_id uuid not null references auth.users(id),
 action text not null check(action in('save','delete')),
 zone_id uuid,
 expected_updated_at timestamptz,
 payload jsonb not null check(jsonb_typeof(payload)='object'),
 result jsonb not null check(jsonb_typeof(result)='object'),
 created_at timestamptz not null default now()
);
create index bite_owner_delivery_zone_actor on public.bite_owner_delivery_zone_requests(property_id,actor_id,created_at desc);
alter table public.bite_owner_delivery_zone_requests enable row level security;
revoke all on public.bite_owner_delivery_zone_requests from public,anon,authenticated;
grant select on public.bite_owner_delivery_zone_requests to authenticated;
create policy owner_delivery_request_read on public.bite_owner_delivery_zone_requests for select to authenticated using(
 actor_id=(select auth.uid())and not public.is_platform_admin()
 and private.bite_property_role(property_id)='owner'and private.bite_can(property_id,'manage_modules')
 and public.has_restaurant_role(restaurant_id,array['owner'])
 and exists(select 1 from public.bite_property_outlets o where o.property_id=bite_owner_delivery_zone_requests.property_id and o.restaurant_id=bite_owner_delivery_zone_requests.restaurant_id)
);
create function private.owner_delivery_request_immutable()returns trigger language plpgsql set search_path='' as $$begin
 raise exception 'Delivery-zone request receipts are immutable'using errcode='23514';end$$;
create trigger owner_delivery_request_immutable before update or delete on public.bite_owner_delivery_zone_requests for each row execute function private.owner_delivery_request_immutable();
revoke all on function private.owner_delivery_request_immutable()from public,anon,authenticated;

-- Keep the existing timestamp a reliable version for both this adapter and
-- the original canonical save RPC, including repeated edits in one transaction.
create function private.owner_delivery_zone_version_guard()returns trigger
language plpgsql set search_path='' as $$begin
 new.updated_at:=greatest(clock_timestamp(),old.updated_at+'1 microsecond'::interval);return new;
end$$;
create trigger zz_owner_delivery_zone_version before update on public.restaurant_delivery_zones for each row execute function private.owner_delivery_zone_version_guard();
revoke all on function private.owner_delivery_zone_version_guard()from public,anon,authenticated;

create function public.bite_owner_delivery_zone_command(
 p_property uuid,p_restaurant uuid,p_action text,p_zone uuid,p_expected timestamptz,p_payload jsonb,p_request uuid
)returns jsonb language plpgsql security definer set search_path='' as $$
declare prior public.bite_owner_delivery_zone_requests;before_value jsonb;after_value jsonb;result jsonb;
 v_zone_id uuid;stamp timestamptz;old_stamp timestamptz;fee numeric;minimum numeric;codes text[];
begin
 if p_property is null or p_restaurant is null or p_request is null or p_action is null or p_action not in('save','delete')
 or p_payload is null or jsonb_typeof(p_payload)<>'object'then raise exception 'Valid scoped delivery-zone request required'using errcode='22023';end if;
 if auth.uid()is null or public.is_platform_admin()or private.bite_property_role(p_property)is distinct from'owner'
 or not private.bite_can(p_property,'manage_modules')or not public.has_restaurant_role(p_restaurant,array['owner'])
 or not exists(select 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=p_restaurant)
 then raise exception 'Property settings and assigned outlet Owner access required'using errcode='42501';end if;
 -- The property lock is shared with permission/settings commands. Membership
 -- share locks also serialize a direct assignment revocation before commit.
 perform 1 from public.bite_properties where id=p_property for update;
 perform 1 from public.restaurants where id=p_restaurant for update;
 perform 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=p_restaurant for share;
 if not found then raise exception 'Outlet no longer belongs to the selected property'using errcode='42501';end if;
 perform 1 from public.bite_property_members where property_id=p_property and user_id=auth.uid()and active and role='owner'for share;
 if not found then raise exception 'Active property Owner membership required'using errcode='42501';end if;
 perform 1 from public.restaurant_members where restaurant_id=p_restaurant and user_id=auth.uid()and role='owner'for share;
 if not found or public.is_platform_admin()or not private.bite_can(p_property,'manage_modules')then raise exception 'Owner access changed; reload current scope'using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('bite.owner.delivery.zone.v1|'||p_request::text,0));
 select * into prior from public.bite_owner_delivery_zone_requests where request_id=p_request;
 if found then
  if prior.property_id<>p_property or prior.restaurant_id<>p_restaurant or prior.actor_id<>auth.uid()or prior.action<>p_action
  or prior.zone_id is distinct from p_zone or prior.expected_updated_at is distinct from p_expected or prior.payload<>p_payload
  then raise exception 'Request ID already used for different delivery-zone details'using errcode='23505';end if;
  return prior.result;
 end if;
 if p_zone is null then
  if p_action<>'save'or p_expected is not null then raise exception 'New zone requires save with no previous version'using errcode='22023';end if;
 else
  select to_jsonb(z),z.updated_at into before_value,old_stamp from public.restaurant_delivery_zones z where z.id=p_zone and z.restaurant_id=p_restaurant for update;
  if not found then raise exception 'Delivery zone is unavailable in the selected outlet'using errcode='42501';end if;
  if p_expected is null or p_expected is distinct from old_stamp then raise exception 'Delivery zone changed; reload and review its current version'using errcode='40001';end if;
 end if;
 if p_action='save'then
  if not(p_payload?&array['name','postal_codes','delivery_fee_paise','minimum_order_paise','is_active'])
  or exists(select 1 from jsonb_object_keys(p_payload)k where k not in('name','postal_codes','delivery_fee_paise','minimum_order_paise','is_active'))
  or jsonb_typeof(p_payload->'name')<>'string'or jsonb_typeof(p_payload->'postal_codes')<>'array'
  or jsonb_typeof(p_payload->'is_active')<>'boolean'or jsonb_typeof(p_payload->'delivery_fee_paise')<>'number'
  or jsonb_typeof(p_payload->'minimum_order_paise')<>'number'then raise exception 'Zone name, PIN list, exact paise amounts and availability are required'using errcode='22023';end if;
  if jsonb_array_length(p_payload->'postal_codes')not between 1 and 50
  or exists(select 1 from jsonb_array_elements(p_payload->'postal_codes')p where jsonb_typeof(p)<>'string')then raise exception 'Add 1–50 PIN codes as text'using errcode='22023';end if;
  fee:=(p_payload->>'delivery_fee_paise')::numeric;minimum:=(p_payload->>'minimum_order_paise')::numeric;
  if fee not between 0 and 999999999999 or minimum not between 0 and 999999999999 or fee<>trunc(fee)or minimum<>trunc(minimum)
  then raise exception 'Delivery fee and minimum must be non-negative integer paise within the supported range'using errcode='22023';end if;
  select array_agg(value order by ordinality)into codes from jsonb_array_elements_text(p_payload->'postal_codes')with ordinality;
  v_zone_id:=public.save_restaurant_delivery_zone(p_restaurant,p_zone,p_payload->>'name',codes,fee/100,minimum/100,(p_payload->>'is_active')::boolean);
  select to_jsonb(z),z.updated_at into after_value,stamp from public.restaurant_delivery_zones z where z.id=v_zone_id and z.restaurant_id=p_restaurant;
  if old_stamp is not null and stamp<=old_stamp then raise exception 'Delivery-zone version did not advance'using errcode='40001';end if;
  result:=jsonb_build_object('id',v_zone_id,'updated_at',stamp,'deleted',false);
 else
  if p_payload<>'{}'::jsonb then raise exception 'Delete request must contain only the reviewed zone identity'using errcode='22023';end if;
  perform public.delete_restaurant_delivery_zone(p_restaurant,p_zone);v_zone_id:=p_zone;result:=jsonb_build_object('id',v_zone_id,'deleted',true);
 end if;
 insert into public.bite_owner_delivery_zone_requests(request_id,property_id,restaurant_id,actor_id,action,zone_id,expected_updated_at,payload,result)
 values(p_request,p_property,p_restaurant,auth.uid(),p_action,p_zone,p_expected,p_payload,result);
 insert into public.bite_operation_audit(actor_id,action,entity_id,detail)values(auth.uid(),'owner_pro_delivery_zone_'||p_action,v_zone_id,
 jsonb_build_object('table','restaurant_delivery_zones','property_id',p_property,'restaurant_id',p_restaurant,'request_id',p_request,'before',before_value,'after',after_value));
 return result;
end$$;
revoke all on function public.bite_owner_delivery_zone_command(uuid,uuid,text,uuid,timestamptz,jsonb,uuid)from public,anon;
grant execute on function public.bite_owner_delivery_zone_command(uuid,uuid,text,uuid,timestamptz,jsonb,uuid)to authenticated;
comment on function public.bite_owner_delivery_zone_command(uuid,uuid,text,uuid,timestamptz,jsonb,uuid)is 'Owner-scoped exact-replay and optimistic-version adapter over the existing canonical PIN delivery-zone save/delete functions.';
commit;
