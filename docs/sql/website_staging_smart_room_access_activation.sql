-- CLOSED BITE HOSTED QA STAGING ONLY. Never production or recovery.
-- Reviewed #8 active stay authorization and exact canonical menu pricing dependencies.
-- No real guest, identity document, check-in, checkout invoice, food order, payment, dispatch or public listing.
BEGIN;
SET LOCAL lock_timeout='3s';
SET LOCAL statement_timeout='120s';
SET LOCAL search_path=public,pg_catalog;
SET LOCAL check_function_bodies=true;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.website_pending_menu_scope(uuid,uuid)') IS NULL
 OR to_regprocedure('bite_partner_stage_private.website_booking_scope(uuid)') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR (SELECT count(*) FROM auth.users)<>1
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_stays)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets) OR EXISTS(SELECT 1 FROM public.bite_outlet_applications)
 OR EXISTS(SELECT 1 FROM public.bite_guest_documents) OR EXISTS(SELECT 1 FROM storage.objects)
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published OR (status='Active' AND onboarding_status='approved'))
 OR to_regclass('private.bite_room_guest_sessions') IS NOT NULL
 OR to_regclass('public.menu_option_groups') IS NOT NULL OR to_regclass('public.menu_option_choices') IS NOT NULL
 OR to_regclass('public.menu_item_option_groups') IS NOT NULL
 OR to_regprocedure('private.bite_owner_menu_quote(uuid,jsonb,text)') IS NOT NULL
 OR to_regprocedure('public.bite_room_guest_issue_v1(uuid,uuid)') IS NOT NULL
 OR has_schema_privilege('authenticated','private','USAGE') OR has_schema_privilege('anon','private','USAGE')
 OR has_any_column_privilege('authenticated','public.orders','INSERT,UPDATE')
 OR (SELECT count(*) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal AND t.tgenabled='O')<>43
 THEN RAISE EXCEPTION 'Not exact isolated staging predecessor'; END IF;
END $guard$;
-- Exact original option tables, tenant FKs, channel columns and private price quote.
-- No new client grants and no new item/option records.
CREATE TABLE "public"."menu_option_groups" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "name" text NOT NULL,
  "min_select" smallint NOT NULL,
  "max_select" smallint NOT NULL,
  "is_available" boolean NOT NULL,
  "sort_order" integer NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."menu_option_choices" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "option_group_id" uuid NOT NULL,
  "name" text NOT NULL,
  "price_delta" numeric(12,2) NOT NULL,
  "is_available" boolean NOT NULL,
  "sort_order" integer NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."menu_item_option_groups" (
  "restaurant_id" uuid NOT NULL,
  "menu_item_id" uuid NOT NULL,
  "option_group_id" uuid NOT NULL,
  "is_available" boolean NOT NULL,
  "sort_order" integer NOT NULL
);
ALTER TABLE "public"."menu_option_groups" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."menu_option_groups" ALTER COLUMN "min_select" SET DEFAULT 0;
ALTER TABLE "public"."menu_option_groups" ALTER COLUMN "max_select" SET DEFAULT 1;
ALTER TABLE "public"."menu_option_groups" ALTER COLUMN "is_available" SET DEFAULT true;
ALTER TABLE "public"."menu_option_groups" ALTER COLUMN "sort_order" SET DEFAULT 0;
ALTER TABLE "public"."menu_option_groups" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."menu_option_groups" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."menu_option_groups" ADD CONSTRAINT "menu_option_group_limits" CHECK (min_select <= max_select);
ALTER TABLE "public"."menu_option_groups" ADD CONSTRAINT "menu_option_groups_max_select_check" CHECK (max_select >= 1 AND max_select <= 8);
ALTER TABLE "public"."menu_option_groups" ADD CONSTRAINT "menu_option_groups_min_select_check" CHECK (min_select >= 0 AND min_select <= 8);
ALTER TABLE "public"."menu_option_groups" ADD CONSTRAINT "menu_option_groups_name_check" CHECK (length(btrim(name)) >= 1 AND length(btrim(name)) <= 80);
ALTER TABLE "public"."menu_option_groups" ADD CONSTRAINT "menu_option_groups_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."menu_option_groups" ADD CONSTRAINT "menu_option_groups_restaurant_id_id_unique" UNIQUE (restaurant_id, id);
ALTER TABLE "public"."menu_option_choices" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."menu_option_choices" ALTER COLUMN "price_delta" SET DEFAULT 0;
ALTER TABLE "public"."menu_option_choices" ALTER COLUMN "is_available" SET DEFAULT true;
ALTER TABLE "public"."menu_option_choices" ALTER COLUMN "sort_order" SET DEFAULT 0;
ALTER TABLE "public"."menu_option_choices" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."menu_option_choices" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."menu_option_choices" ADD CONSTRAINT "menu_option_choices_name_check" CHECK (length(btrim(name)) >= 1 AND length(btrim(name)) <= 80);
ALTER TABLE "public"."menu_option_choices" ADD CONSTRAINT "menu_option_choices_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."menu_option_choices" ADD CONSTRAINT "menu_option_choices_price_delta_check" CHECK (price_delta >= 0::numeric AND price_delta <= 10000::numeric);
ALTER TABLE "public"."menu_item_option_groups" ALTER COLUMN "is_available" SET DEFAULT true;
ALTER TABLE "public"."menu_item_option_groups" ALTER COLUMN "sort_order" SET DEFAULT 0;
ALTER TABLE "public"."menu_item_option_groups" ADD CONSTRAINT "menu_item_option_groups_pk" PRIMARY KEY (restaurant_id, menu_item_id, option_group_id);
CREATE INDEX menu_option_groups_restaurant_idx ON public.menu_option_groups USING btree (restaurant_id, is_available, sort_order);
CREATE INDEX menu_option_choices_group_idx ON public.menu_option_choices USING btree (restaurant_id, option_group_id, is_available, sort_order);
CREATE INDEX menu_item_option_groups_group_idx ON public.menu_item_option_groups USING btree (restaurant_id, option_group_id);
ALTER TABLE "public"."menu_option_groups" ADD CONSTRAINT "menu_option_groups_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."menu_option_choices" ADD CONSTRAINT "menu_option_choices_group_tenant_fk" FOREIGN KEY (restaurant_id, option_group_id) REFERENCES menu_option_groups(restaurant_id, id) ON DELETE CASCADE;
ALTER TABLE "public"."menu_item_option_groups" ADD CONSTRAINT "menu_item_option_groups_group_tenant_fk" FOREIGN KEY (restaurant_id, option_group_id) REFERENCES menu_option_groups(restaurant_id, id) ON DELETE CASCADE;
ALTER TABLE "public"."menu_item_option_groups" ADD CONSTRAINT "menu_item_option_groups_item_tenant_fk" FOREIGN KEY (restaurant_id, menu_item_id) REFERENCES menu_items(restaurant_id, id) ON DELETE CASCADE;
ALTER TABLE "public"."menu_option_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."menu_option_groups" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."menu_option_choices" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."menu_option_choices" NO FORCE ROW LEVEL SECURITY;
ALTER TABLE "public"."menu_item_option_groups" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."menu_item_option_groups" NO FORCE ROW LEVEL SECURITY;
alter table public.menu_items
 add column owner_pos boolean not null default true,
 add column owner_online boolean not null default true,
 add column owner_qr boolean not null default true,
 add column owner_room boolean not null default true,
 add column owner_code text not null default '' check(length(owner_code)<=30),
 add column owner_favourite boolean not null default false,
 add column owner_variant_group_id uuid;
alter table public.menu_items add constraint menu_owner_variant_tenant_fk
 foreign key(restaurant_id,owner_variant_group_id) references public.menu_option_groups(restaurant_id,id);
alter table public.menu_option_groups add column owner_kind text check(owner_kind in('variant','addon'));

CREATE OR REPLACE FUNCTION private.bite_owner_menu_quote(p_restaurant_id uuid, p_lines jsonb, p_channel text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 line jsonb;
 choice_json jsonb;
 id_item uuid;
 qty integer;
 item_name text;
 base_price numeric;
 choice_ids uuid[];
 selected_count integer;
 distinct_count integer;
 valid_count integer;
 group_count integer;
 option_cost numeric;
 item_unit numeric;
 subtotal numeric := 0;
 total_qty integer := 0;
 details jsonb;
 line_data jsonb := '[]'::jsonb;
 line_key text;
 item_note text;
 used_keys text[] := array[]::text[];
 group_row record;
 group_picks integer;
begin
 if p_restaurant_id is null then
   raise exception 'Restaurant is not available for a menu quote' using errcode='22023';
 end if;
 -- Avoid invoking authenticated-only membership helpers for anonymous visitors.
 if not public.is_restaurant_public(p_restaurant_id) then
   if auth.uid() is null then
     raise exception 'Restaurant is not available for a menu quote' using errcode='22023';
   end if;
   if not (public.is_restaurant_member(p_restaurant_id) or public.is_platform_admin()) then
     raise exception 'Restaurant is not available for a menu quote' using errcode='22023';
   end if;
 end if;
 if p_lines is null or jsonb_typeof(p_lines) <> 'array'
    or jsonb_array_length(p_lines) not between 1 and 30 then
   raise exception 'Quote must contain 1 to 30 item lines' using errcode='22023';
 end if;
 for line in select x.value from jsonb_array_elements(p_lines) as x(value) loop
   if jsonb_typeof(line) <> 'object'
       or not (line ? 'menu_item_id')
       or not (line ? 'quantity')
       or line ?| array['price','unit_price','line_total','option_price','amount','base_unit_price','final_unit_price','food_subtotal','options','selected_options_snapshot'] then
      raise exception 'Invalid item shape: prices must be calculated by the server' using errcode='22023';
   end if;
   if (line ? 'note') and jsonb_typeof(line->'note')<>'string' then
     raise exception 'Cooking note must be text' using errcode='22023';
   end if;
   item_note := btrim(regexp_replace(regexp_replace(coalesce(line->>'note',''),'[[:cntrl:]]',' ','g'),'[[:space:]]+',' ','g'));
   if length(item_note)>100 then
     raise exception 'Cooking note exceeds 100 characters' using errcode='22023';
   end if;
   id_item := (line->>'menu_item_id')::uuid;
   qty := (line->>'quantity')::integer;
   if qty is null or qty not between 1 and 99 then
      raise exception 'Quantity must be between 1 and 99' using errcode='22023';
   end if;
   total_qty := total_qty + qty;
   if total_qty > 120 then
      raise exception 'Cart quantity limit exceeded' using errcode='22023';
   end if;
   select m.name,m.price into item_name,base_price
   from public.menu_items m
   where m.id=id_item and m.restaurant_id=p_restaurant_id and m.is_available and case p_channel when 'room' then m.owner_room when 'pos' then m.owner_pos else false end;
   if not found or base_price is null or base_price < 0 then
      raise exception 'Menu item is unavailable' using errcode='22023';
   end if;
   choice_json := coalesce(line->'option_choice_ids','[]'::jsonb);
   if jsonb_typeof(choice_json) <> 'array' or jsonb_array_length(choice_json)>24 then
      raise exception 'Invalid option choice list' using errcode='22023';
   end if;
   select coalesce(array_agg(x.val::uuid order by x.val),array[]::uuid[])
    into choice_ids from jsonb_array_elements_text(choice_json) as x(val);
   selected_count := cardinality(choice_ids);
   select count(distinct x.val) into distinct_count from unnest(choice_ids) as x(val);
   if selected_count <> distinct_count then
      raise exception 'Duplicate option choices are not allowed' using errcode='22023';
   end if;
   line_key := id_item::text || '|' || array_to_string(choice_ids,',') || '|' || item_note;
   if length(line_key)>900 then raise exception 'Too many selected options for a single dish';end if;
   if line_key = any(used_keys) then
      raise exception 'Duplicate menu selection: merge the quantities into one line' using errcode='22023';
   end if;
   used_keys := array_append(used_keys,line_key);
   select count(*),coalesce(sum(c.price_delta),0),
      coalesce(jsonb_agg(jsonb_build_object(
       'choice_id',c.id,'group_id',g.id,'group_name',g.name,
       'name',c.name,'price_delta',c.price_delta
      ) order by c.id::text),'[]'::jsonb)
   into valid_count,option_cost,details
   from public.menu_option_choices c
   join public.menu_option_groups g on g.restaurant_id=c.restaurant_id
      and g.id=c.option_group_id and g.is_available
   join public.menu_item_option_groups link on link.restaurant_id=c.restaurant_id
      and link.option_group_id=c.option_group_id
      and link.menu_item_id=id_item and link.is_available
   where c.restaurant_id=p_restaurant_id and c.is_available
      and c.id=any(choice_ids);
   if valid_count <> selected_count then
      raise exception 'One or more options are unavailable for this restaurant item'
        using errcode='22023';
   end if;
   for group_row in
     select g.id,g.min_select,g.max_select,g.name
     from public.menu_item_option_groups link
     join public.menu_option_groups g
       on g.restaurant_id=link.restaurant_id and g.id=link.option_group_id
     where link.restaurant_id=p_restaurant_id
       and link.menu_item_id=id_item
       and link.is_available and g.is_available
   loop
     select count(*) into group_picks
       from public.menu_option_choices c
       where c.restaurant_id=p_restaurant_id
         and c.option_group_id=group_row.id and c.id=any(choice_ids)
         and c.is_available;
     if group_picks < group_row.min_select or group_picks > group_row.max_select then
       raise exception 'Selection limit not met for option group %',group_row.name
         using errcode='22023';
     end if;
   end loop;
   item_unit := round(base_price+option_cost,2);
   subtotal := subtotal+round(item_unit*qty,2);
   if subtotal > 1000000 then
     raise exception 'Cart total limit exceeded' using errcode='22023';
   end if;
   line_data := line_data || jsonb_build_array(jsonb_build_object(
     'line_key',line_key,'menu_item_id',id_item,'item_name',item_name,'note',item_note,
     'quantity',qty,'base_unit_price',base_price,'options',details,
     'option_unit_total',option_cost,'final_unit_price',item_unit,'unit_price',item_unit,
     'line_total',round(item_unit*qty,2)
   ));
 end loop;
 return jsonb_build_object(
   'restaurant_id',p_restaurant_id,'currency','INR',
   'quote_only',true,'authorizes_payment',false,
   'lines',line_data,'food_subtotal',round(subtotal,2)
 );
end;
$function$;
-- Exact reviewed delta #8; outer transaction delimiters only removed.
-- STAGING CANDIDATE ONLY: active-stay Smart Room authorization.
-- Separate from the existing receipt/folio bearer link. No production activation.
-- All guest access uses a random stay-specific token, never a room number or QR ID.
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
-- unrelated financial data, staff roster, unrelated outlets or competitor menus.
-- Nonpublic outlet quote eligibility remains off until a verified private-menu
-- authorization contract is added to the canonical pricing engine.
-- Single menu projection used by guest and authenticated reception; not a public API.
create or replace function private.bite_room_food_outlets_v1(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $menu$
declare p public.bite_properties;outlets jsonb:='[]'::jsonb;
begin
 select * into strict p from public.bite_properties where id=p_property;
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
  where o.property_id=p_property and public.is_restaurant_public(r.id) and private.bite_outlet_enabled(r.id,'room_service');
 end if;
 return outlets;
end $menu$;
revoke all on function private.bite_room_food_outlets_v1(uuid) from public,anon,authenticated;

create or replace function private.bite_room_guest_view_v1(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;p public.bite_properties;outlets jsonb:='[]'::jsonb;bill jsonb;totals jsonb;fid uuid;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 select * into strict p from public.bite_properties where id=g.property_id;
 outlets:=private.bite_room_food_outlets_v1(g.property_id);
 -- Same canonical totals as Owner checkout, restricted to the current open
 -- folio. No raw folio identity, payment account, personal data or writes.
 if 'folios'=any(p.capabilities) then
  select id into strict fid from public.bite_folios where property_id=g.property_id and stay_id=g.stay_id and status='open';
  totals:=private.bite_folio_totals(fid);
  bill:=jsonb_build_object('charges',totals->'charges','paid',totals->'paid','balance',totals->'balance','deposit_held',totals->'deposit_held');
 end if;
 return jsonb_build_object('property',jsonb_build_object('name',p.name,'phone',p.phone),
  'room_number',(select number from public.bite_rooms where id=g.room_id and property_id=g.property_id),
  'bill',bill,'expires_at',g.expires_at,'food_enabled',jsonb_array_length(outlets)>0,'outlets',outlets,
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
 or coalesce(l->>'quantity','') !~ '^[0-9]{1,2}$'
 or case when coalesce(l->>'quantity','') ~ '^[0-9]{1,2}$' then (l->>'quantity')::integer not between 1 and 20 else true end) then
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
-- Printed room identity never authorizes a stay. Verify the supplied private token against its server-side room binding.
create or replace function private.bite_room_guest_entry_v1(p_room uuid,p_token text)
returns boolean language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 if p_room is null or g.room_id is distinct from p_room then
  raise exception 'Guest session invalid or expired' using errcode='42501';
 end if;
 return true;
end $fn$;
create or replace function public.bite_room_guest_entry_v1(p_room uuid,p_token text)
returns boolean language sql stable security definer set search_path='' as $$select private.bite_room_guest_entry_v1(p_room,p_token)$$;
revoke all on function private.bite_room_guest_entry_v1(uuid,text),public.bite_room_guest_entry_v1(uuid,text) from public,anon,authenticated;
grant execute on function public.bite_room_guest_entry_v1(uuid,text) to anon,authenticated;

REVOKE ALL ON TABLE public.menu_option_groups,public.menu_option_choices,public.menu_item_option_groups,private.bite_room_guest_sessions FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.bite_room_guest_issue_v1(uuid,uuid),
private.bite_room_guest_revoke_v1(uuid,uuid),
private.bite_room_guest_assert_v1(text),
private.bite_room_guest_view_v1(text),
private.bite_room_guest_quote_v1(text,uuid,jsonb),
private.bite_room_guest_revoke_on_stay_change_v1(),
private.bite_room_food_outlets_v1(uuid),
private.bite_room_food_quote_scoped_v1(uuid,uuid,jsonb),
private.bite_room_guest_entry_v1(uuid,text),
private.bite_owner_menu_quote(uuid,jsonb,text),
public.bite_room_guest_issue_v1(uuid,uuid),
public.bite_room_guest_revoke_v1(uuid,uuid),
public.bite_room_guest_view_v1(text),
public.bite_room_guest_quote_v1(text,uuid,jsonb),
public.bite_room_guest_entry_v1(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
-- Restrict staff issue/revoke to the already verified, mapped staging Owner.
-- Retain existing closed hotel-only scope; do not expose hybrid or public food.
CREATE FUNCTION bite_partner_stage_private.website_room_guest_issue(p_property uuid,p_stay uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 RETURN private.bite_room_guest_issue_v1(p_property,p_stay);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_room_guest_revoke(p_property uuid,p_stay uuid)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 RETURN private.bite_room_guest_revoke_v1(p_property,p_stay);
END $s$;
CREATE OR REPLACE FUNCTION public.bite_room_guest_issue_v1(p_property uuid,p_stay uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_room_guest_issue(p_property,p_stay) $s$;
CREATE OR REPLACE FUNCTION public.bite_room_guest_revoke_v1(p_property uuid,p_stay uuid)
RETURNS boolean LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_room_guest_revoke(p_property,p_stay) $s$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_room_guest_issue(uuid,uuid),bite_partner_stage_private.website_room_guest_revoke(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_room_guest_issue(uuid,uuid),bite_partner_stage_private.website_room_guest_revoke(uuid,uuid),public.bite_room_guest_issue_v1(uuid,uuid),public.bite_room_guest_revoke_v1(uuid,uuid) TO authenticated;
-- Original bounded public bearer functions validate a 256-bit token, active
-- stay, current room and open folio every call. No anonymous schema access.
GRANT EXECUTE ON FUNCTION public.bite_room_guest_view_v1(text),public.bite_room_guest_quote_v1(text,uuid,jsonb),public.bite_room_guest_entry_v1(uuid,text) TO anon,authenticated;

-- New isolated SQL-only verification of guest authorization. The active-stay
-- fixture is inserted by the migration verifier and rolled back; no fake ID
-- upload, no check-in/checkout business acceptance, no persistent test records.
DO $verify$
DECLARE actor uuid; sid uuid; qa uuid; claims jsonb; pid uuid; rid uuid; gid uuid; stayid uuid; fid uuid; wrong uuid:=gen_random_uuid(); d date:=(now() AT TIME ZONE 'Asia/Kolkata')::date; token1 text; token2 text; token3 text; v jsonb; orig_orders bigint;
BEGIN
 SELECT i.user_id,i.restaurant_id,s.id INTO STRICT actor,qa,sid FROM bite_partner_stage_private.website_owner_identity i
 JOIN LATERAL(SELECT a.id FROM auth.sessions a WHERE a.user_id=i.user_id AND (a.not_after IS NULL OR a.not_after>now()) ORDER BY a.created_at DESC LIMIT 1)s ON true;
 SELECT count(*) INTO orig_orders FROM public.orders;
 BEGIN
  claims:=jsonb_build_object('sub',actor::text,'role','authenticated','session_id',sid::text,'exp',floor(extract(epoch FROM now()+interval '5 minutes')));
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  PERFORM set_config('request.jwt.claim',claims::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT public.bite_create_property('ROLLBACK ONLY - Smart Room','hotel',gen_random_uuid()) INTO pid;
  SELECT (public.bite_property_command(pid,'room_save',jsonb_build_object('number','QA-SR1','room_type','QA','nightly_rate',100,'adults',2,'children',0),gen_random_uuid())->>'id')::uuid INTO rid;
  SELECT (public.bite_property_command(pid,'guest_save',jsonb_build_object('full_name','ROLLBACK ONLY','phone','0000000000','country','India'),gen_random_uuid())->>'id')::uuid INTO gid;
  EXECUTE 'SET LOCAL ROLE NONE';
  INSERT INTO public.bite_stays(property_id,guest_id,room_id,arrival,departure,adults,nightly_rate,status,checked_in_at,scheduled_arrival_at,room_occupied_from,expected_checkout_at)
  VALUES(pid,gid,rid,d,d+1,1,100,'in_house',now()-interval '1 hour',now()-interval '1 hour',now()-interval '1 hour',now()+interval '12 hours') RETURNING id INTO stayid;
  INSERT INTO public.bite_folios(property_id,stay_id) VALUES(pid,stayid) RETURNING id INTO fid;
  EXECUTE 'SET LOCAL ROLE authenticated';
  SELECT public.bite_room_guest_issue_v1(pid,stayid)->>'token' INTO token1;
  IF token1 IS NULL OR token1 !~ '^[a-f0-9]{64}$' THEN RAISE EXCEPTION 'Token issue failed'; END IF;
  SELECT public.bite_room_guest_issue_v1(pid,stayid)->>'token' INTO token2;
  IF token2 IS NULL OR token1=token2 THEN RAISE EXCEPTION 'Token rotation failed'; END IF;
  BEGIN PERFORM public.bite_room_guest_issue_v1(wrong,stayid); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Unknown property issue allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  IF (SELECT count(*) FROM private.bite_room_guest_sessions WHERE stay_id=stayid AND token_hash=encode(sha256(convert_to(token2,'UTF8')),'hex') AND token_hash<>token2 AND revoked_at IS NULL)<>1 THEN RAISE EXCEPTION 'Token not hashed/bound'; END IF;
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
  PERFORM set_config('request.jwt.claim','{"role":"anon"}',true);
  EXECUTE 'SET LOCAL ROLE anon';
  IF NOT public.bite_room_guest_entry_v1(rid,token2) THEN RAISE EXCEPTION 'Correct room entry denied'; END IF;
  SELECT public.bite_room_guest_view_v1(token2) INTO v;
  IF v->>'room_number' IS DISTINCT FROM 'QA-SR1' OR v->'property'->>'name' IS DISTINCT FROM 'ROLLBACK ONLY - Smart Room'
  OR v->>'food_enabled' IS DISTINCT FROM 'false' OR v->'outlets' IS DISTINCT FROM '[]'::jsonb
  OR v->'bill' IS DISTINCT FROM '{"charges":0,"paid":0,"balance":0,"deposit_held":0}'::jsonb
  OR v ?| ARRAY['guest_id','stay_id','folio_id','guest_documents','token_hash']
  THEN RAISE EXCEPTION 'Guest view scope or bill projection incorrect'; END IF;
  BEGIN PERFORM public.bite_room_guest_entry_v1(wrong,token2); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Wrong room accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.bite_room_guest_view_v1(token1); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Rotated token accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.bite_room_guest_quote_v1(token2,qa,'[]'); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Unrelated food quote allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.bite_room_guest_issue_v1(pid,stayid); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Anonymous staff issue allowed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  PERFORM set_config('request.jwt.claim.sub',actor::text,true);
  PERFORM set_config('request.jwt.claims',claims::text,true);
  PERFORM set_config('request.jwt.claim',claims::text,true);
  EXECUTE 'SET LOCAL ROLE authenticated';
  IF NOT public.bite_room_guest_revoke_v1(pid,stayid) THEN RAISE EXCEPTION 'Manual revoke failed'; END IF;
  BEGIN PERFORM public.bite_room_guest_view_v1(token2); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Revoked token accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  SELECT public.bite_room_guest_issue_v1(pid,stayid)->>'token' INTO token3;
  IF token3 IS NULL OR token3=token2 THEN RAISE EXCEPTION 'Reissue failed'; END IF;
  EXECUTE 'SET LOCAL ROLE NONE';
  UPDATE public.bite_stays SET status='checked_out',checked_out_at=now() WHERE id=stayid;
  IF NOT EXISTS(SELECT 1 FROM private.bite_room_guest_sessions WHERE stay_id=stayid AND revoked_at IS NOT NULL) THEN RAISE EXCEPTION 'Stay-change revocation failed'; END IF;
  PERFORM set_config('request.jwt.claim.sub','',true);
  PERFORM set_config('request.jwt.claims','{"role":"anon"}',true);
  PERFORM set_config('request.jwt.claim','{"role":"anon"}',true);
  EXECUTE 'SET LOCAL ROLE anon';
  BEGIN PERFORM public.bite_room_guest_view_v1(token3); RAISE EXCEPTION USING ERRCODE='BX001',MESSAGE='Post-checkout token accepted'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  EXECUTE 'SET LOCAL ROLE NONE';
  IF EXISTS(SELECT 1 FROM public.bite_folio_entries) OR EXISTS(SELECT 1 FROM public.bite_guest_documents) OR EXISTS(SELECT 1 FROM storage.objects) OR (SELECT count(*) FROM public.orders)<>orig_orders THEN RAISE EXCEPTION 'Unexpected money/order/document side effects'; END IF;
  RAISE EXCEPTION USING ERRCODE='BX008',MESSAGE='Scoped guest session SQL checks succeeded, rollback only';
 EXCEPTION WHEN SQLSTATE 'BX008' THEN NULL;
 END;
END $verify$;
DO $post$
DECLARE t text; r text; f text;
BEGIN
 IF EXISTS(SELECT 1 FROM private.bite_room_guest_sessions) OR EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_stays)
 OR EXISTS(SELECT 1 FROM public.bite_rooms) OR EXISTS(SELECT 1 FROM public.bite_guests) OR EXISTS(SELECT 1 FROM public.bite_folios)
 OR EXISTS(SELECT 1 FROM public.bite_folio_entries) OR EXISTS(SELECT 1 FROM public.bite_guest_documents) OR EXISTS(SELECT 1 FROM storage.objects)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets) OR EXISTS(SELECT 1 FROM public.restaurants WHERE is_published)
 OR EXISTS(SELECT 1 FROM public.menu_option_groups) OR EXISTS(SELECT 1 FROM public.menu_option_choices) OR EXISTS(SELECT 1 FROM public.menu_item_option_groups)
 OR has_any_column_privilege('authenticated','public.orders','INSERT,UPDATE')
 OR has_schema_privilege('anon','private','USAGE') OR has_schema_privilege('authenticated','private','USAGE')
 OR has_schema_privilege('anon','bite_partner_stage_private','USAGE')
 OR NOT has_function_privilege('anon','public.bite_room_guest_view_v1(text)','EXECUTE')
 OR NOT has_function_privilege('authenticated','public.bite_room_guest_issue_v1(uuid,uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'Unexpected retained state'; END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  FOREACH t IN ARRAY ARRAY['private.bite_room_guest_sessions','public.menu_option_groups','public.menu_option_choices','public.menu_item_option_groups'] LOOP
   IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=t::regclass) OR has_table_privilege(r,t,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(r,t,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unsafe guest/menu table ACL'; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['private.bite_room_guest_issue_v1(uuid,uuid)','private.bite_room_guest_revoke_v1(uuid,uuid)','private.bite_room_guest_assert_v1(text)','private.bite_room_guest_view_v1(text)','private.bite_room_guest_quote_v1(text,uuid,jsonb)','private.bite_room_guest_revoke_on_stay_change_v1()','private.bite_room_food_outlets_v1(uuid)','private.bite_room_food_quote_scoped_v1(uuid,uuid,jsonb)','private.bite_room_guest_entry_v1(uuid,text)','private.bite_owner_menu_quote(uuid,jsonb,text)'] LOOP
   IF has_function_privilege(r,f,'EXECUTE') THEN RAISE EXCEPTION 'Unsafe guest internal ACL'; END IF;
  END LOOP;
  IF r<>'authenticated' AND (has_function_privilege(r,'public.bite_room_guest_issue_v1(uuid,uuid)','EXECUTE') OR has_function_privilege(r,'public.bite_room_guest_revoke_v1(uuid,uuid)','EXECUTE')) THEN RAISE EXCEPTION 'Unsafe issue/revoke ACL'; END IF;
 END LOOP;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
