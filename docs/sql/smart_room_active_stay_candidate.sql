-- STAGING CANDIDATE ONLY: active-stay Smart Room authorization.
-- Separate from the existing receipt/folio bearer link. No production activation.
-- All guest access uses a random stay-specific token, never a room number or QR ID.
begin;
create table if not exists private.bite_room_guest_sessions(
 stay_id uuid primary key,
 property_id uuid not null,
 room_id uuid not null,
 token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
 issued_at timestamptz not null default now(),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 issued_by uuid not null references auth.users(id),
 foreign key(property_id,stay_id) references public.bite_stays(property_id,id),
 foreign key(property_id,room_id) references public.bite_rooms(property_id,id),
 check(expires_at>issued_at)
);
alter table private.bite_room_guest_sessions enable row level security;
revoke all on private.bite_room_guest_sessions from public,anon,authenticated;

-- Staff-issued token. Property lock is the same lock used by hotel mutations.
create or replace function private.bite_room_guest_issue_v1(p_property uuid,p_stay uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare p public.bite_properties;s public.bite_stays;token text;expiry timestamptz;issued timestamptz:=clock_timestamp();
begin
 if auth.uid() is null or not private.bite_can(p_property,'hotel_rooms')
 or not (private.bite_staff_can(p_property,'checkin') or private.bite_staff_can(p_property,'stay_manage'))
 or private.bite_property_role(p_property) not in('owner','manager','receptionist') then
  raise exception 'Room guest access denied' using errcode='42501';end if;
 select * into p from public.bite_properties where id=p_property for update;
 if not found then raise exception 'Room guest access denied' using errcode='42501';end if;
 select * into s from public.bite_stays where property_id=p_property and id=p_stay and status='in_house' for update;
 if not found or not exists(select 1 from public.bite_rooms where property_id=p_property and id=s.room_id and active)
 or not exists(select 1 from public.bite_folios where property_id=p_property and stay_id=s.id and status='open') then
  raise exception 'Active stay required' using errcode='42501';end if;
 expiry:=least(issued+interval '72 hours',coalesce(s.expected_checkout_at,(s.departure+p.checkout_time) at time zone p.timezone));
 if expiry<=issued then raise exception 'Stay access expired; review expected checkout first' using errcode='42501';end if;
 token:=encode(sha256(convert_to(gen_random_uuid()::text||gen_random_uuid()::text,'UTF8')),'hex');
 insert into private.bite_room_guest_sessions(stay_id,property_id,room_id,token_hash,issued_at,expires_at,revoked_at,issued_by)
 values(s.id,p_property,s.room_id,encode(sha256(convert_to(token,'UTF8')),'hex'),issued,expiry,null,auth.uid())
 on conflict(stay_id) do update set room_id=excluded.room_id,token_hash=excluded.token_hash,issued_at=excluded.issued_at,expires_at=excluded.expires_at,revoked_at=null,issued_by=excluded.issued_by;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,auth.uid(),'room_guest_session_issued',s.id,gen_random_uuid());
 return jsonb_build_object('token',token,'expires_at',expiry);
end $fn$;

-- Automatic revocation even when checkout/transfer is performed by old UI.
-- Moving back to the original room does not reactivate an old token.
create or replace function private.bite_room_guest_revoke_on_stay_change_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if old.room_id is distinct from new.room_id or old.property_id is distinct from new.property_id or new.status<>'in_house' then
  update private.bite_room_guest_sessions set revoked_at=clock_timestamp() where stay_id=old.id and revoked_at is null;
 end if;
 return new;
end $fn$;
drop trigger if exists bite_room_guest_revoke_on_stay_change_v1 on public.bite_stays;
create trigger bite_room_guest_revoke_on_stay_change_v1 after update of room_id,property_id,status on public.bite_stays
for each row execute function private.bite_room_guest_revoke_on_stay_change_v1();

-- Staff can revoke a misplaced QR/link without ending a stay or altering a bill.
create or replace function private.bite_room_guest_revoke_v1(p_property uuid,p_stay uuid)
returns boolean language plpgsql security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not private.bite_can(p_property,'hotel_rooms')
 or not (private.bite_staff_can(p_property,'checkin') or private.bite_staff_can(p_property,'stay_manage'))
 or private.bite_property_role(p_property) not in('owner','manager','receptionist') then
  raise exception 'Room guest access denied' using errcode='42501';end if;
 perform 1 from public.bite_properties where id=p_property for update;
 update private.bite_room_guest_sessions set revoked_at=clock_timestamp() where property_id=p_property and stay_id=p_stay and revoked_at is null;
 if found then
  insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,auth.uid(),'room_guest_session_revoked',p_stay,gen_random_uuid());
  return true;
 end if;
 return false;
end $fn$;

-- Internal context, never exposed as a guest RPC. Recheck stay, current room,
-- property and open folio on each request; possession alone is insufficient.
create or replace function private.bite_room_guest_assert_v1(p_token text)
returns private.bite_room_guest_sessions language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;s public.bite_stays;p public.bite_properties;
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'Guest session invalid or expired' using errcode='42501';end if;
 select * into g from private.bite_room_guest_sessions where token_hash=encode(sha256(convert_to(p_token,'UTF8')),'hex') and revoked_at is null and expires_at>now();
 if not found then raise exception 'Guest session invalid or expired' using errcode='42501';end if;
 select * into p from public.bite_properties where id=g.property_id;
 select * into s from public.bite_stays where id=g.stay_id and property_id=g.property_id and room_id=g.room_id and status='in_house';
 if not found or not coalesce('hotel_rooms'=any(p.capabilities),false)
 or coalesce(s.expected_checkout_at,(s.departure+p.checkout_time) at time zone p.timezone)<=now()
 or not exists(select 1 from public.bite_rooms where id=g.room_id and property_id=g.property_id and active)
 or not exists(select 1 from public.bite_folios where property_id=g.property_id and stay_id=g.stay_id and status='open') then
  raise exception 'Guest session invalid or expired' using errcode='42501';end if;
 return g;
end $fn$;

-- Read-only guest surface. Exposes no guest identity, document, folio IDs,
-- financial data, staff roster, unrelated outlets or competitor menus.
-- Nonpublic outlet quote eligibility remains off until a verified private-menu
-- authorization contract is added to the canonical pricing engine.
create or replace function private.bite_room_guest_view_v1(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;p public.bite_properties;outlets jsonb:='[]'::jsonb;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 select * into strict p from public.bite_properties where id=g.property_id;
 if p.business_type='hybrid' and array['room_service','charge_to_room']::text[] <@ p.capabilities then
  select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'name',r.name,'menu',
   (select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'price',m.price,'variant_group_id',m.owner_variant_group_id,'option_groups',
     (select coalesce(jsonb_agg(jsonb_build_object('id',og.id,'name',og.name,'min_select',og.min_select,'max_select',og.max_select,'choices',
        (select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'price_delta',c.price_delta) order by c.sort_order,c.id),'[]'::jsonb)
         from public.menu_option_choices c where c.restaurant_id=m.restaurant_id and c.option_group_id=og.id and c.is_available)) order by link.sort_order,og.id),'[]'::jsonb)
      from public.menu_item_option_groups link join public.menu_option_groups og on og.id=link.option_group_id and og.restaurant_id=link.restaurant_id
      where link.restaurant_id=m.restaurant_id and link.menu_item_id=m.id and link.is_available and og.is_available)) order by m.sort_order,m.id),'[]'::jsonb)
    from public.menu_items m where m.restaurant_id=r.id and m.is_available and m.owner_room)) order by r.id),'[]'::jsonb)
  into outlets from public.bite_property_outlets o join public.restaurants r on r.id=o.restaurant_id
  where o.property_id=g.property_id and public.is_restaurant_public(r.id) and private.bite_outlet_enabled(r.id,'room_service');
 end if;
 return jsonb_build_object('property',jsonb_build_object('name',p.name,'phone',p.phone),
  'room_number',(select number from public.bite_rooms where id=g.room_id and property_id=g.property_id),
  'expires_at',g.expires_at,'food_enabled',jsonb_array_length(outlets)>0,'outlets',outlets,
  'services',jsonb_build_array('water','assistance','checkout')||
  case when 'housekeeping'=any(p.capabilities) and coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p.id),false) then '["housekeeping"]'::jsonb else '[]'::jsonb end);
end $fn$;

-- Reuse the existing exact menu pricing and option validation. Quote only:
-- no sale, no stock movement, no receipt, and no folio posting at this stage.
create or replace function private.bite_room_food_quote_scoped_v1(p_property uuid,p_restaurant uuid,p_lines jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare p public.bite_properties;q jsonb;
begin
 select * into strict p from public.bite_properties where id=p_property;
 if p.business_type<>'hybrid' or not (array['room_service','charge_to_room']::text[] <@ p.capabilities)
 or not exists(select 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=p_restaurant)
 or not public.is_restaurant_public(p_restaurant) or not private.bite_outlet_enabled(p_restaurant,'room_service') then
  raise exception 'Room food service unavailable' using errcode='42501';end if;
 -- Guard guest-specific quantities; canonical pricing validates choices and prices.
 if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 30 then
  raise exception 'Invalid room food selection' using errcode='22023';end if;
 if exists(select 1 from jsonb_array_elements(p_lines) l where jsonb_typeof(l) is distinct from 'object'
 or coalesce(l->>'quantity','') !~ '^[0-9]{1,2}

-- Public RPC wrappers expose only the bounded contract. Keep private helpers and
-- tables inaccessible to API clients; explicitly restrict issue/revoke.
create or replace function public.bite_room_guest_issue_v1(p_property uuid,p_stay uuid)
returns jsonb language sql security definer set search_path='' as $$select private.bite_room_guest_issue_v1(p_property,p_stay)$$;
create or replace function public.bite_room_guest_revoke_v1(p_property uuid,p_stay uuid)
returns boolean language sql security definer set search_path='' as $$select private.bite_room_guest_revoke_v1(p_property,p_stay)$$;
create or replace function public.bite_room_guest_view_v1(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_room_guest_view_v1(p_token)$$;
create or replace function public.bite_room_guest_quote_v1(p_token text,p_restaurant uuid,p_lines jsonb)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_room_guest_quote_v1(p_token,p_restaurant,p_lines)$$;
revoke all on function private.bite_room_guest_issue_v1(uuid,uuid),private.bite_room_guest_revoke_v1(uuid,uuid),private.bite_room_guest_assert_v1(text),private.bite_room_guest_view_v1(text),private.bite_room_guest_quote_v1(text,uuid,jsonb),private.bite_room_guest_revoke_on_stay_change_v1() from public,anon,authenticated;
revoke all on function public.bite_room_guest_issue_v1(uuid,uuid),public.bite_room_guest_revoke_v1(uuid,uuid),public.bite_room_guest_view_v1(text),public.bite_room_guest_quote_v1(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.bite_room_guest_issue_v1(uuid,uuid),public.bite_room_guest_revoke_v1(uuid,uuid) to authenticated;
grant execute on function public.bite_room_guest_view_v1(text),public.bite_room_guest_quote_v1(text,uuid,jsonb) to anon,authenticated;
commit;

 or case when coalesce(l->>'quantity','') ~ '^[0-9]{1,2}

-- Public RPC wrappers expose only the bounded contract. Keep private helpers and
-- tables inaccessible to API clients; explicitly restrict issue/revoke.
create or replace function public.bite_room_guest_issue_v1(p_property uuid,p_stay uuid)
returns jsonb language sql security definer set search_path='' as $$select private.bite_room_guest_issue_v1(p_property,p_stay)$$;
create or replace function public.bite_room_guest_revoke_v1(p_property uuid,p_stay uuid)
returns boolean language sql security definer set search_path='' as $$select private.bite_room_guest_revoke_v1(p_property,p_stay)$$;
create or replace function public.bite_room_guest_view_v1(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_room_guest_view_v1(p_token)$$;
create or replace function public.bite_room_guest_quote_v1(p_token text,p_restaurant uuid,p_lines jsonb)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_room_guest_quote_v1(p_token,p_restaurant,p_lines)$$;
revoke all on function private.bite_room_guest_issue_v1(uuid,uuid),private.bite_room_guest_revoke_v1(uuid,uuid),private.bite_room_guest_assert_v1(text),private.bite_room_guest_view_v1(text),private.bite_room_guest_quote_v1(text,uuid,jsonb),private.bite_room_guest_revoke_on_stay_change_v1() from public,anon,authenticated;
revoke all on function public.bite_room_guest_issue_v1(uuid,uuid),public.bite_room_guest_revoke_v1(uuid,uuid),public.bite_room_guest_view_v1(text),public.bite_room_guest_quote_v1(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.bite_room_guest_issue_v1(uuid,uuid),public.bite_room_guest_revoke_v1(uuid,uuid) to authenticated;
grant execute on function public.bite_room_guest_view_v1(text),public.bite_room_guest_quote_v1(text,uuid,jsonb) to anon,authenticated;
commit;
 then (l->>'quantity')::integer not between 1 and 20 else true end) then
  raise exception 'Room food quantity must be 1 to 20' using errcode='22023';end if;
 q:=private.bite_owner_menu_quote(p_restaurant,p_lines,'room');
 return jsonb_build_object('lines',q->'lines','food_subtotal',q->'food_subtotal','quote_token',md5(q::text),'status','quote_only');
end $fn$;
create or replace function private.bite_room_guest_quote_v1(p_token text,p_restaurant uuid,p_lines jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 return private.bite_room_food_quote_scoped_v1(g.property_id,p_restaurant,p_lines);
end $fn$;
revoke all on function private.bite_room_food_quote_scoped_v1(uuid,uuid,jsonb) from public,anon,authenticated;

-- Public RPC wrappers expose only the bounded contract. Keep private helpers and
-- tables inaccessible to API clients; explicitly restrict issue/revoke.
create or replace function public.bite_room_guest_issue_v1(p_property uuid,p_stay uuid)
returns jsonb language sql security definer set search_path='' as $$select private.bite_room_guest_issue_v1(p_property,p_stay)$$;
create or replace function public.bite_room_guest_revoke_v1(p_property uuid,p_stay uuid)
returns boolean language sql security definer set search_path='' as $$select private.bite_room_guest_revoke_v1(p_property,p_stay)$$;
create or replace function public.bite_room_guest_view_v1(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_room_guest_view_v1(p_token)$$;
create or replace function public.bite_room_guest_quote_v1(p_token text,p_restaurant uuid,p_lines jsonb)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_room_guest_quote_v1(p_token,p_restaurant,p_lines)$$;
revoke all on function private.bite_room_guest_issue_v1(uuid,uuid),private.bite_room_guest_revoke_v1(uuid,uuid),private.bite_room_guest_assert_v1(text),private.bite_room_guest_view_v1(text),private.bite_room_guest_quote_v1(text,uuid,jsonb),private.bite_room_guest_revoke_on_stay_change_v1() from public,anon,authenticated;
revoke all on function public.bite_room_guest_issue_v1(uuid,uuid),public.bite_room_guest_revoke_v1(uuid,uuid),public.bite_room_guest_view_v1(text),public.bite_room_guest_quote_v1(text,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.bite_room_guest_issue_v1(uuid,uuid),public.bite_room_guest_revoke_v1(uuid,uuid) to authenticated;
grant execute on function public.bite_room_guest_view_v1(text),public.bite_room_guest_quote_v1(text,uuid,jsonb) to anon,authenticated;
commit;
