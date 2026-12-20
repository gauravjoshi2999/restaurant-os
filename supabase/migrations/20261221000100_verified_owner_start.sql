-- Record only new registrations. Limit the legacy order check to these outlets.
set local lock_timeout = '2s';
create table private.bite_owner_registrations (
 property_id uuid primary key references public.bite_properties(id) on delete cascade,
 restaurant_id uuid unique references public.restaurants(id) on delete set null,
 contact_person text not null,
 created_at timestamptz not null default now()
);
alter table private.bite_owner_registrations enable row level security;
revoke all on private.bite_owner_registrations from public,anon,authenticated;

-- Membership is required by the existing approval process. The legacy POS also
-- accepts membership alone. Enforce the approved attachment before any new order.
create function private.bite_registration_order_guard() returns trigger
language plpgsql security definer set search_path = '' as $guard$
begin
 if exists (
   select 1 from private.bite_owner_registrations s
    where s.restaurant_id=new.restaurant_id
      and not exists (
         select 1 from public.bite_property_outlets o
         join public.restaurants r on r.id=o.restaurant_id
         where o.property_id=s.property_id and o.restaurant_id=s.restaurant_id
           and r.onboarding_status='approved' and r.status='Active'
      )
 ) then
   raise exception 'Restaurant approval required' using errcode='42501';
 end if;
 return new;
end
$guard$;
revoke all on function private.bite_registration_order_guard() from public,anon,authenticated;
create trigger bite_registration_order_guard before insert or update of restaurant_id on public.orders
 for each row execute function private.bite_registration_order_guard();

-- First-use only. Reuse the property command log, room registry and trial meter.
-- No changes to existing assignments, public listings, sales flags or dashboard.
create function public.bite_start_owner_v1(p_actor uuid, p_request uuid, p_setup jsonb)
returns uuid language plpgsql security definer set search_path = ''
as $function$
declare
  actor uuid := auth.uid();
  prop uuid;
  outlet uuid;
  kind text := p_setup->>'type';
  title text := btrim(p_setup->>'name');
  owner_name text := btrim(p_setup->>'owner');
  city text := btrim(p_setup->>'city');
  address text := btrim(p_setup->>'address');
  phone text := p_setup->>'phone';
  rooms jsonb := p_setup->'rooms';
  dishes jsonb := p_setup->'menu';
  table_count integer;
  entry jsonb;
  category uuid;
  cap text[];
begin
  if actor is null or actor is distinct from p_actor or auth.role() is distinct from 'authenticated' or public.is_platform_admin() is distinct from false
     or not exists (select 1 from auth.users u where u.id=actor and u.email_confirmed_at is not null
        and u.email is not null and u.deleted_at is null and not coalesce(u.is_anonymous,false)
        and (u.banned_until is null or u.banned_until<=now())) then
    raise exception 'Verified owner sign-in required' using errcode='42501';
  end if;
  if p_request is null or jsonb_typeof(p_setup) is distinct from 'object' or pg_column_size(p_setup)>100000
     or (p_setup - array['type','name','owner','city','address','phone','rooms','menu','tables']) <> '{}'::jsonb
     or exists(select 1 from unnest(array['type','name','owner','city','address','phone']) k
                  where jsonb_typeof(p_setup->k) is distinct from 'string' or p_setup->>k !~ '[^[:space:]]')
     or coalesce(kind,'') not in ('hotel','restaurant','hybrid')
     or coalesce(length(title),0) not between 1 and 100 or coalesce(length(owner_name),0) not between 1 and 80
     or coalesce(length(city),0) not between 1 and 80 or coalesce(length(address),0) not between 3 and 300
     or coalesce(phone,'') !~ '^[6-9][0-9]{9}$'
     or jsonb_typeof(rooms) is distinct from 'array' or jsonb_typeof(dishes) is distinct from 'array'
     or coalesce(p_setup->>'tables','') !~ '^[0-9]{1,3}$' then
    raise exception 'Invalid property details' using errcode='22023';
  end if;
  table_count := (p_setup->>'tables')::int;
  if jsonb_array_length(rooms)>15 or jsonb_array_length(dishes)>250 or table_count>150
     or (kind='restaurant' and jsonb_array_length(rooms)>0)
     or (kind='hotel' and (jsonb_array_length(dishes)>0 or table_count>0))
     or exists(select 1 from jsonb_array_elements(rooms) r where
       jsonb_typeof(r->'number') is distinct from 'string' or jsonb_typeof(r->'type') is distinct from 'string'
       or coalesce(length(btrim(r->>'number')),0) not between 1 and 20
       or coalesce(length(btrim(r->>'type')),0) not between 1 and 60
       or coalesce(r->>'rate','') !~ '^[1-9][0-9]{0,6}([.][0-9]{1,2})?$'
       or coalesce(r->>'adults','') !~ '^([1-9]|1[0-9]|20)$'
       or coalesce(r->>'children','') !~ '^([0-9]|1[0-9]|20)$')
     or exists(select 1 from jsonb_array_elements(rooms) r group by lower(btrim(r->>'number')) having count(*)>1)
     or exists(select 1 from jsonb_array_elements(dishes) d where
       jsonb_typeof(d->'name') is distinct from 'string'
       or coalesce(length(btrim(d->>'name')),0) not between 1 and 100
       or coalesce(d->>'price','') !~ '^[1-9][0-9]{0,5}([.][0-9]{1,2})?$'
       or coalesce(d->>'diet','') not in ('veg','non_veg','egg'))
     or exists(select 1 from jsonb_array_elements(dishes) d group by lower(btrim(d->>'name')) having count(*)>1) then
    raise exception 'Invalid setup rows or duplicate room or menu' using errcode='22023';
  end if;

  -- Serialize all first-use requests for this identity, including different browser tabs.
  perform pg_advisory_xact_lock(hashtextextended('bite:first-owner:' || actor::text, 0));
  if exists(select 1 from public.bite_businesses where owner_id=actor)
     or exists(select 1 from public.bite_property_members where user_id=actor)
     or exists(select 1 from public.restaurant_members where user_id=actor) then
    raise exception 'Account already linked. Reopen your dashboard.' using errcode='P0001';
  end if;
  -- Reserve the existing unique owner key. Concurrent legacy provisioning must not
  -- be mistaken for an empty onboarding context.
  insert into public.bite_businesses(owner_id,name) values(actor,title);
  prop := private.bite_create_property(title,kind,p_request);
  if prop is null or private.bite_property_role(prop) is distinct from 'owner' then
    raise exception 'Property unavailable' using errcode='42501';
  end if;
  cap:=array_remove(private.bite_default_capabilities(kind),'online_food_orders');
  perform public.bite_property_command(prop,'config',jsonb_build_object(
    'name',title,'business_type',kind,'capabilities',cap,'address',address||', '||city,'phone',phone),gen_random_uuid());
  for entry in select value from jsonb_array_elements(rooms) loop
    perform public.bite_property_command(prop,'room_save',jsonb_build_object(
      'number',btrim(entry->>'number'),'room_type',btrim(entry->>'type'),'nightly_rate',(entry->>'rate')::numeric,
      'adults',(entry->>'adults')::int,'children',(entry->>'children')::int),gen_random_uuid());
  end loop;
  if kind in ('restaurant','hybrid') then
    outlet:=(public.bite_property_command(prop,'outlet_application',jsonb_build_object(
      'name',title,'address',address,'phone',phone,'city',city,'contact_person',owner_name),gen_random_uuid())->>'id')::uuid;
    if not exists (select 1 from public.bite_outlet_applications a join public.restaurants r on r.id=a.restaurant_id
       where a.restaurant_id=outlet and a.property_id=prop and a.submitted_by=actor and r.created_by=actor
       and not r.is_published and r.onboarding_status='pending' and r.status='Lead added')
       or exists(select 1 from public.bite_property_outlets where restaurant_id=outlet) then
      raise exception 'Pending outlet required' using errcode='42501';
    end if;
    -- Brand new, private application only. No public channel or order permissions.
    if jsonb_array_length(dishes)>0 then
      insert into public.menu_categories(restaurant_id,name,is_active) values(outlet,'Menu',true) returning id into category;
      insert into public.menu_items(restaurant_id,category_id,name,price,dietary_type,is_vegetarian,is_available,
         owner_pos,owner_qr,owner_online,owner_room,sort_order)
        select outlet,category,btrim(d->>'name'),(d->>'price')::numeric,d->>'diet',d->>'diet'='veg',true,
               true,false,false,kind='hybrid',i::int
        from jsonb_array_elements(dishes) with ordinality as a(d,i);
    end if;
    insert into public.restaurant_tables(restaurant_id,table_name,sort_order,created_by)
      select outlet,'Table '||i,i,actor from generate_series(1,table_count) i;
  end if;
  if kind in ('hotel','hybrid') then
    perform public.bite_enroll_property_trial(prop);
  end if;
  insert into private.bite_owner_registrations(property_id,restaurant_id,contact_person) values(prop,outlet,owner_name);
  return prop;
end
$function$;
revoke all on function public.bite_start_owner_v1(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.bite_start_owner_v1(uuid,uuid,jsonb) to authenticated;
