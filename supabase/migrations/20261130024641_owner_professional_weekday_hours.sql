-- Weekly online opening days extend the existing daily restaurant hours.
-- ISO weekday 1=Monday ... 7=Sunday; [] is closed every day. An overnight
-- interval belongs to the day on which it opens. No payment/finalization change.
begin;

create function private.bite_owner_weekdays_valid(p_days smallint[]) returns boolean
language sql immutable set search_path='' as $$
 select p_days is not null
 and (cardinality(p_days)=0 or (array_ndims(p_days)=1 and array_lower(p_days,1)=1))
 and cardinality(p_days)<=7
 and not exists(select 1 from unnest(p_days) d where d is null or d not between 1 and 7)
 and cardinality(p_days)=(select count(distinct d) from unnest(p_days) d)
$$;
revoke all on function private.bite_owner_weekdays_valid(smallint[]) from public,anon,authenticated;
grant execute on function private.bite_owner_weekdays_valid(smallint[]) to authenticated,service_role;

alter table public.restaurants add column owner_open_weekdays smallint[] not null default array[1,2,3,4,5,6,7]::smallint[];
alter table public.restaurants add constraint owner_open_weekdays_valid
 check(private.bite_owner_weekdays_valid(owner_open_weekdays));

create function private.bite_owner_weekday_open(p_days smallint[],p_open time,p_close time,p_at timestamptz)
returns boolean language sql immutable set search_path='' as $$
 select coalesce(extract(isodow from (
  (p_at at time zone 'Asia/Kolkata')::date-
  case when p_open>p_close and (p_at at time zone 'Asia/Kolkata')::time<p_close then 1 else 0 end
 ))::smallint=any(p_days),false)
$$;
revoke all on function private.bite_owner_weekday_open(smallint[],time,time,timestamptz) from public,anon,authenticated;

-- A narrowly scoped additional trigger protects the new operational field even
-- when an older restaurant UPDATE grant is broad. Existing triggers still apply.
create function private.bite_owner_weekdays_authority()returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.owner_open_weekdays is distinct from old.owner_open_weekdays
 and auth.uid() is not null
 and not (public.has_restaurant_role(old.id,array['owner'])
   and private.bite_restaurant_staff_can(old.id,'menu_manage'))
 then raise exception 'Only the restaurant Owner can change opening weekdays' using errcode='42501';end if;
 return new;
end $$;
revoke all on function private.bite_owner_weekdays_authority() from public,anon,authenticated;
create trigger bite_owner_weekdays_authority before update on public.restaurants
 for each row execute function private.bite_owner_weekdays_authority();

-- Preserve complete deployed function bodies/ACLs. Refuse a changed body instead
-- of guessing at a replacement or silently installing an unenforced setting.
do $migration$
declare definition text;anchor text;
begin
 select pg_get_functiondef('public.bite_prepare_live_checkout(uuid,text,uuid,text,jsonb)'::regprocedure) into definition;
 anchor:='v_local_time:=(now() at time zone ''Asia/Kolkata'')::time;';
 if position(anchor in definition)=0 or position('v_scheduled_for timestamptz' in definition)=0
 or position('perform public.bite_validate_scheduled_delivery_v1(p_restaurant_id,v_scheduled_for)' in definition)=0
 then raise exception 'Live checkout hours contract changed; weekly hours not installed';end if;
 definition:=replace(definition,anchor,anchor||$guard$
 if not private.bite_owner_weekday_open(v_restaurant.owner_open_weekdays,v_restaurant.opening_time,v_restaurant.closing_time,coalesce(v_scheduled_for,now()))
 then raise exception 'Restaurant is closed on the selected business day';end if;
$guard$);
 execute definition;

 select pg_get_functiondef('public.bite_validate_scheduled_delivery_v1(uuid,timestamptz)'::regprocedure) into definition;
 anchor:='t:=(p_scheduled_for at time zone ''Asia/Kolkata'')::time;';
 if position(anchor in definition)=0 or position('r.scheduled_lead_minutes' in definition)=0
 then raise exception 'Scheduled-delivery hours contract changed; weekly hours not installed';end if;
 definition:=replace(definition,anchor,anchor||$guard$
 if not private.bite_owner_weekday_open(r.owner_open_weekdays,r.opening_time,r.closing_time,p_scheduled_for)
 then raise exception 'Restaurant is closed on the selected business day';end if;
$guard$);
 execute definition;

 select pg_get_functiondef('public.bite_prepare_checkout_v3_priced_candidate(uuid,text,uuid,text,jsonb,text,uuid)'::regprocedure) into definition;
 anchor:='v_time:=(now() at time zone ''Asia/Kolkata'')::time;';
 if position(anchor in definition)=0 or position('perform public.bite_assert_customer_can_order()' in definition)=0
 then raise exception 'Priced-checkout hours contract changed; weekly hours not installed';end if;
 definition:=replace(definition,anchor,anchor||$guard$
 if not private.bite_owner_weekday_open(v_restaurant.owner_open_weekdays,v_restaurant.opening_time,v_restaurant.closing_time,now())
 then raise exception 'Restaurant is closed on the selected business day';end if;
$guard$);
 execute definition;

 select pg_get_functiondef('public.bite_storefront(text)'::regprocedure) into definition;
 anchor:='''price_from'',(select min(m.price)';
 if position(anchor in definition)=0 then raise exception 'Public storefront contract changed; weekday data not exposed';end if;
 definition:=replace(definition,anchor,$safe$'owner_open_weekdays',(select x.owner_open_weekdays from public.restaurants x where x.id=r.id),
 'price_from',(select min(m.price)$safe$);
 execute definition;
end $migration$;
commit;
