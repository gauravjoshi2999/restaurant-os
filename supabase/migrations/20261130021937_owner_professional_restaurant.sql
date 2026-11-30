-- BITE Owner Professional restaurant contract, additive and replay-safe.
-- No seed records, provider money movement, KOT/KDS or hotel capability changes.
-- Apply only after isolated PostgreSQL/security regression tests and reviewed rollout.
begin;

create table public.bite_owner_restaurant_requests (
 restaurant_id uuid not null references public.restaurants(id),
 request_id uuid not null,
 property_id uuid not null references public.bite_properties(id),
 actor_id uuid not null references auth.users(id),
 kind text not null,
 payload jsonb not null,
 result jsonb,
 transaction_id bigint not null default txid_current(),
 created_at timestamptz not null default now(),
 primary key(restaurant_id,request_id),
 check(jsonb_typeof(payload)='object' and octet_length(payload::text)<=131072)
);
create table public.bite_owner_restaurant_events (
 id uuid primary key default gen_random_uuid(),
 restaurant_id uuid not null references public.restaurants(id),
 property_id uuid not null references public.bite_properties(id),
 request_id uuid not null,
 actor_id uuid not null references auth.users(id),
 event text not null,
 entity_id uuid,
 details jsonb not null default '{}',
 created_at timestamptz not null default now(),
 foreign key(restaurant_id,request_id) references public.bite_owner_restaurant_requests(restaurant_id,request_id)
);
alter table public.bite_owner_restaurant_requests enable row level security;
alter table public.bite_owner_restaurant_events enable row level security;
revoke all on public.bite_owner_restaurant_requests,public.bite_owner_restaurant_events from public,anon,authenticated;
grant select on public.bite_owner_restaurant_requests,public.bite_owner_restaurant_events to authenticated;
grant all on public.bite_owner_restaurant_requests,public.bite_owner_restaurant_events to service_role;
-- New property-bearing rows require the active property/outlet intersection,
-- even if a legacy restaurant Owner helper alone would otherwise return true.
create function private.bite_owner_restaurant_read_scope(p_restaurant uuid,p_property uuid)returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.is_platform_admin()
 and public.has_restaurant_role(p_restaurant,array['owner','manager','staff'])
 and exists(select 1 from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id
  where o.property_id=p_property and o.restaurant_id=p_restaurant and m.user_id=auth.uid() and m.active)
$$;
revoke all on function private.bite_owner_restaurant_read_scope(uuid,uuid)from public,anon,authenticated;
grant execute on function private.bite_owner_restaurant_read_scope(uuid,uuid)to authenticated;
create policy owner_restaurant_request_read on public.bite_owner_restaurant_requests for select to authenticated
 using(private.bite_owner_restaurant_read_scope(restaurant_id,property_id) and actor_id=auth.uid() and public.has_restaurant_role(restaurant_id,array['owner','manager','staff']) and private.bite_restaurant_staff_can(restaurant_id,'restaurant_pos'));
create policy owner_restaurant_event_read on public.bite_owner_restaurant_events for select to authenticated
 using(private.bite_owner_restaurant_read_scope(restaurant_id,property_id) and public.has_restaurant_role(restaurant_id,array['owner']) and private.bite_restaurant_staff_can(restaurant_id,'reporting'));

create function private.bite_owner_restaurant_assert(p_restaurant uuid,p_property uuid,p_permission text,p_capability text)
returns void language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.is_platform_admin() or not public.has_restaurant_role(p_restaurant,array['owner','manager','staff']) then
  raise exception 'Restaurant team access required' using errcode='42501';
 end if;
 -- Same property lock as access changes/module and closing commands. A stale UI
 -- cannot retain a permission through a concurrent revocation.
 perform 1 from public.bite_properties p join public.bite_property_outlets o on o.property_id=p.id
 join public.bite_property_members m on m.property_id=p.id and m.user_id=auth.uid() and m.active
 where p.id=p_property and o.restaurant_id=p_restaurant for update of p;
 if not found or not public.has_restaurant_role(p_restaurant,array['owner','manager','staff']) or not private.bite_restaurant_staff_can(p_restaurant,p_permission)
 or not private.bite_outlet_enabled(p_restaurant,p_capability) then
  raise exception 'This property, outlet, or operation is not permitted' using errcode='42501';
 end if;
end $$;
revoke all on function private.bite_owner_restaurant_assert(uuid,uuid,text,text) from public,anon,authenticated;

create function private.bite_owner_restaurant_begin(p_restaurant uuid,p_property uuid,p_request uuid,p_kind text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare r public.bite_owner_restaurant_requests;
begin
 if p_request is null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Request identity and details required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('bite-owner-request:'||p_restaurant::text||':'||p_request::text,0));
 select * into r from public.bite_owner_restaurant_requests where restaurant_id=p_restaurant and request_id=p_request for update;
 if found then
  if r.actor_id<>auth.uid() or r.property_id<>p_property or r.kind<>p_kind or r.payload<>p_payload then raise exception 'Request identity reused with different details' using errcode='23505';end if;
  if r.result is null then raise exception 'Request still pending; reconcile before retry' using errcode='40001';end if;
  return r.result;
 end if;
 insert into public.bite_owner_restaurant_requests(restaurant_id,request_id,property_id,actor_id,kind,payload)
 values(p_restaurant,p_request,p_property,auth.uid(),p_kind,p_payload);
 perform set_config('bite.owner_restaurant_request',p_request::text,true);
 return null;
end $$;
create function private.bite_owner_restaurant_finish(p_restaurant uuid,p_property uuid,p_request uuid,p_kind text,p_entity uuid,p_result jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
begin
 update public.bite_owner_restaurant_requests set result=p_result where restaurant_id=p_restaurant and request_id=p_request and actor_id=auth.uid() and transaction_id=txid_current() and result is null;
 if not found then raise exception 'Mutation request scope changed' using errcode='40001';end if;
 insert into public.bite_owner_restaurant_events(restaurant_id,property_id,request_id,actor_id,event,entity_id,details)
 values(p_restaurant,p_property,p_request,auth.uid(),p_kind,p_entity,p_result);
 return p_result;
end $$;
revoke all on function private.bite_owner_restaurant_begin(uuid,uuid,uuid,text,jsonb),private.bite_owner_restaurant_finish(uuid,uuid,uuid,text,uuid,jsonb) from public,anon,authenticated;

-- Legacy rows preserve current visibility. Owner-only items must also be denied
-- by public reads and trusted quotes, not merely hidden in the new presentation.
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
create function public.bite_owner_menu_team(p_restaurant uuid) returns boolean
language plpgsql stable security definer set search_path='' as $$
begin if auth.uid() is null then return false;end if;return public.has_restaurant_role(p_restaurant,array['owner','manager','staff']);end $$;
create function public.bite_owner_option_public(p_restaurant uuid,p_group uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.is_restaurant_public(p_restaurant) and exists(select 1 from public.menu_item_option_groups l
 join public.menu_items m on m.id=l.menu_item_id and m.restaurant_id=l.restaurant_id
 where l.restaurant_id=p_restaurant and l.option_group_id=p_group and l.is_available and m.is_available and m.owner_online)
$$;
create function public.bite_owner_item_public(p_restaurant uuid,p_item uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select public.is_restaurant_public(p_restaurant) and exists(select 1 from public.menu_items m where m.id=p_item and m.restaurant_id=p_restaurant and m.is_available and m.owner_online)
$$;
revoke all on function public.bite_owner_menu_team(uuid),public.bite_owner_option_public(uuid,uuid),public.bite_owner_item_public(uuid,uuid) from public;
grant execute on function public.bite_owner_menu_team(uuid),public.bite_owner_option_public(uuid,uuid),public.bite_owner_item_public(uuid,uuid) to anon,authenticated;
create policy bite_owner_public_menu_channel on public.menu_items as restrictive for select to anon,authenticated
 using(owner_online or public.bite_owner_menu_team(restaurant_id));
create policy bite_owner_public_option_group_channel on public.menu_option_groups as restrictive for select to anon,authenticated
 using(public.bite_owner_menu_team(restaurant_id) or public.bite_owner_option_public(restaurant_id,id));
create policy bite_owner_public_option_choice_channel on public.menu_option_choices as restrictive for select to anon,authenticated
 using(public.bite_owner_menu_team(restaurant_id) or public.bite_owner_option_public(restaurant_id,option_group_id));
create policy bite_owner_public_option_link_channel on public.menu_item_option_groups as restrictive for select to anon,authenticated
 using(public.bite_owner_menu_team(restaurant_id) or public.bite_owner_item_public(restaurant_id,menu_item_id));

create function public.bite_public_menu_v1(p_restaurant_id uuid,p_channel text default 'qr') returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if p_channel not in('qr','online') or not public.is_restaurant_public(p_restaurant_id)
 or not private.bite_outlet_enabled(p_restaurant_id,'restaurant_menu') then raise exception 'Public menu is unavailable' using errcode='42501';end if;
 return jsonb_build_object('categories',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'sort_order',c.sort_order) order by c.sort_order,c.name)
 from public.menu_categories c where c.restaurant_id=p_restaurant_id and c.is_active),'[]'::jsonb),
 'items',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'category_id',m.category_id,'name',m.name,'description',m.description,'price',m.price,'image_url',m.image_url,'dietary_type',m.dietary_type,'is_vegetarian',m.is_vegetarian,'is_kids_choice',m.is_kids_choice,'sort_order',m.sort_order,'is_available',true) order by m.sort_order,m.name)
 from public.menu_items m where m.restaurant_id=p_restaurant_id and m.is_available and case p_channel when 'qr' then m.owner_qr else m.owner_online end),'[]'::jsonb));
end $$;
revoke all on function public.bite_public_menu_v1(uuid,text) from public;
grant execute on function public.bite_public_menu_v1(uuid,text) to anon,authenticated;

-- Deployed service metadata is preserved. These CREATE IF NOT EXISTS statements
-- make the repository repeatable in an isolated baseline missing its old migration.
create table if not exists public.bite_pos_bill_service (
 order_id uuid primary key references public.orders(id),restaurant_id uuid not null references public.restaurants(id),
 service_type text not null check(service_type in('dine_in','takeaway')),guest_count integer,table_id uuid references public.restaurant_tables(id),created_at timestamptz not null default now(),
 check((service_type='dine_in' and guest_count between 1 and 100) or (service_type='takeaway' and guest_count is null and table_id is null))
);
alter table public.bite_pos_bill_service enable row level security;
revoke all on public.bite_pos_bill_service from public,anon;
grant select on public.bite_pos_bill_service to authenticated;
grant all on public.bite_pos_bill_service to service_role;
do $$begin
 if not exists(select 1 from pg_policy where polrelid='public.bite_pos_bill_service'::regclass and polname='bite_pos_bill_service_read') then
  create policy bite_pos_bill_service_read on public.bite_pos_bill_service for select to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager','staff']));
 end if;
 if not exists(select 1 from pg_policy where polrelid='public.bite_pos_bill_service'::regclass and polname='bite_staff_read_boundary') then
  create policy bite_staff_read_boundary on public.bite_pos_bill_service as restrictive for select to authenticated using(private.bite_restaurant_staff_can(restaurant_id,'restaurant_pos'));
 end if;
end $$;

alter table public.restaurant_pos_drafts
 add column owner_revision bigint not null default 0,
 add column owner_status text not null default 'held' check(owner_status in('held','void','merged','issued')),
 add column owner_issued_order_id uuid references public.orders(id);
create function private.bite_owner_draft_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare authorized boolean;
begin
 select exists(select 1 from public.bite_owner_restaurant_requests r where r.restaurant_id=old.restaurant_id
  and r.request_id::text=current_setting('bite.owner_restaurant_request',true) and r.actor_id=auth.uid()
  and r.transaction_id=txid_current() and r.result is null) into authorized;
 if not authorized and old.owner_status<>'held' then raise exception 'Closed draft history cannot be changed' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;
 if not authorized and (new.owner_status<>old.owner_status or new.owner_issued_order_id is distinct from old.owner_issued_order_id) then
  raise exception 'Draft transitions require the guarded command' using errcode='42501';end if;
 new.owner_revision:=old.owner_revision+1;
 return new;
end $$;
revoke all on function private.bite_owner_draft_guard() from public,anon,authenticated;
create trigger bite_owner_draft_guard before update or delete on public.restaurant_pos_drafts for each row execute function private.bite_owner_draft_guard();

create table public.bite_owner_pos_issue_details (
 order_id uuid primary key references public.orders(id),restaurant_id uuid not null references public.restaurants(id),
 request_id uuid not null,property_id uuid not null references public.bite_properties(id),
 discount_reason text,original_subtotal numeric(14,2) not null,discount_amount numeric(14,2) not null,
 due_at_issue numeric(14,2) not null,customer_id uuid references public.restaurant_customers(id),
 quote_token text not null,created_at timestamptz not null default now(),
 foreign key(restaurant_id,request_id) references public.bite_owner_restaurant_requests(restaurant_id,request_id)
);
alter table public.bite_owner_pos_issue_details enable row level security;
revoke all on public.bite_owner_pos_issue_details from public,anon,authenticated;
grant select on public.bite_owner_pos_issue_details to authenticated;
grant all on public.bite_owner_pos_issue_details to service_role;
create policy owner_pos_issue_read on public.bite_owner_pos_issue_details for select to authenticated
 using(private.bite_owner_restaurant_read_scope(restaurant_id,property_id) and public.has_restaurant_role(restaurant_id,array['owner','manager','staff']) and private.bite_restaurant_staff_can(restaurant_id,'restaurant_pos'));

-- Existing Customer V2 price contract, with explicit online-channel denial.
CREATE OR REPLACE FUNCTION public.bite_quote_menu_options_v2(p_restaurant_id uuid, p_lines jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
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
   where m.id=id_item and m.restaurant_id=p_restaurant_id and m.is_available and m.owner_online;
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

-- Same canonical selection validator for the guarded Owner POS service.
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

revoke all on function private.bite_owner_menu_quote(uuid,jsonb,text) from public,anon,authenticated;

create function public.bite_owner_pos_quote_v1(p_restaurant_id uuid,p_property_id uuid,p_lines jsonb,p_service text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare q jsonb;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'pos_entry','restaurant_pos');
 if p_service is null or p_service not in('dine-in','takeaway','room-service') then raise exception 'Choose a valid POS service';end if;
 if not private.bite_outlet_enabled(p_restaurant_id,case p_service when 'dine-in' then 'dine_in' when 'takeaway' then 'takeaway' else 'room_service' end) then raise exception 'Service is disabled' using errcode='42501';end if;
 q:=private.bite_owner_menu_quote(p_restaurant_id,p_lines,case when p_service='room-service' then 'room' else 'pos' end);
 return q||jsonb_build_object('quote_token',md5(q::text));
end $$;
revoke all on function public.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text) from public,anon;
grant execute on function public.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text) to authenticated;

create function public.bite_owner_pos_issue_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;q jsonb;ln jsonb;tender jsonb;ord uuid;gross numeric(14,2);discount numeric;total numeric(14,2);paid numeric(14,2):=0;amount numeric;due numeric(14,2);
 cid uuid;customer public.restaurant_customers;service text;tableid uuid;guestcount integer;code text;draftid uuid;d public.restaurant_pos_drafts;payday date;stock jsonb;notes text;final_status text:='Received';
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'pos_entry','restaurant_pos');
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'pos.issue',p_payload);if prior is not null then return prior;end if;
 service:=p_payload->>'service';
 if service is null or service not in('dine-in','takeaway') then raise exception 'Room bills must use the protected folio command';end if;
 if not private.bite_outlet_enabled(p_restaurant_id,case service when 'dine-in' then 'dine_in' else 'takeaway' end) then raise exception 'Service is disabled' using errcode='42501';end if;
 code:=nullif(btrim(p_payload->>'order_code'),'');
 if code is null or length(code)>100 then raise exception 'Bill reference required';end if;
 draftid:=nullif(p_payload->>'draft_id','')::uuid;
 if draftid is not null then
  select * into d from public.restaurant_pos_drafts where id=draftid and restaurant_id=p_restaurant_id and created_by=auth.uid() for update;
  if not found or d.owner_status<>'held' or d.owner_revision is distinct from (p_payload->>'draft_revision')::bigint then raise exception 'Held bill changed; reload it before issuing' using errcode='40001';end if;
 end if;
 tableid:=nullif(p_payload->>'table_id','')::uuid;guestcount:=nullif(p_payload->>'guest_count','')::integer;
 if service='dine-in' and (guestcount is null or guestcount not between 1 and 100) then raise exception 'Dine-in needs 1–100 guests';end if;
 if service='takeaway' and (tableid is not null or guestcount is not null) then raise exception 'Takeaway cannot have a table or guest count';end if;
 if tableid is not null then
  perform pg_advisory_xact_lock(hashtextextended(tableid::text,0));
  if not exists(select 1 from public.restaurant_tables where id=tableid and restaurant_id=p_restaurant_id and is_active) then raise exception 'Active table in this outlet required';end if;
  if exists(select 1 from public.restaurant_pos_drafts h where h.restaurant_id=p_restaurant_id and h.owner_status='held' and h.id is distinct from draftid and h.payload->>'tableId'=tableid::text) then raise exception 'Another held bill uses this table';end if;
 end if;
 -- Lock catalog rows before repricing; edits cannot race the confirmed snapshot.
 perform 1 from public.menu_items where restaurant_id=p_restaurant_id and id in(select (x->>'menu_item_id')::uuid from jsonb_array_elements(p_payload->'lines') x) order by id for share;
 perform 1 from public.menu_option_groups where restaurant_id=p_restaurant_id order by id for share;
 perform 1 from public.menu_option_choices where restaurant_id=p_restaurant_id order by id for share;
 q:=private.bite_owner_menu_quote(p_restaurant_id,p_payload->'lines','pos');
 if p_payload->>'quote_token' is distinct from md5(q::text) then raise exception 'Menu price or options changed; review the bill again' using errcode='40001';end if;
 gross:=(q->>'food_subtotal')::numeric;
 discount:=coalesce((p_payload->>'discount_amount')::numeric,0);
 if discount<0 or discount>=gross or discount<>round(discount,2) then raise exception 'Invalid discount';end if;
 if discount>0 and (not private.bite_restaurant_staff_can(p_restaurant_id,'discount') or length(btrim(coalesce(p_payload->>'discount_reason','')))<3) then raise exception 'Authorized discount and reason required' using errcode='42501';end if;
 total:=gross-discount;
 if total<=0 or total>1000000 then raise exception 'Bill total must be between 0 and 1,000,000';end if;
 if jsonb_typeof(p_payload->'tenders') is distinct from 'array' or jsonb_array_length(p_payload->'tenders')>8 then raise exception 'Valid payment parts required';end if;
 for tender in select value from jsonb_array_elements(p_payload->'tenders') loop
  amount:=(tender->>'amount')::numeric;
  if amount is null or amount::text in('NaN','Infinity','-Infinity') or amount<=0 or amount<>round(amount,2) or amount>total then raise exception 'Payment amount must be positive exact currency';end if;
  if tender->>'method' not in('Cash','UPI','Card','Bank Transfer','Other') then raise exception 'Invalid payment method';end if;
  payday:=(tender->>'date')::date;
  if payday is null or payday<>(now() at time zone 'Asia/Kolkata')::date then raise exception 'New POS payments use the current business date';end if;
  if tender->>'method'<>'Cash' and length(btrim(coalesce(tender->>'reference','')))<2 then raise exception 'Payment reference required';end if;
  paid:=paid+amount;
 end loop;
 if paid>total then raise exception 'Payments exceed bill total';end if;
 due:=total-paid;
 if paid>0 and not private.bite_restaurant_staff_can(p_restaurant_id,'payment_entry') then raise exception 'Payment entry permission required' using errcode='42501';end if;
 cid:=nullif(p_payload->>'customer_id','')::uuid;
 if cid is not null then
  select * into customer from public.restaurant_customers where id=cid and restaurant_id=p_restaurant_id and status='Active' for share;
  if not found then raise exception 'Active customer in this outlet required';end if;
 end if;
 if due>0 and cid is null then raise exception 'Select the customer who owes the remaining amount';end if;
 -- Canonical sources only: exactly one order, exact priced lines, separate receipts.
 -- The canonical delivery field distinguishes courier delivery from pickup.
 -- POS service remains in channel/service rows; never inherit the online
 -- 'delivery' default and accidentally require a courier handoff/OTP for POS.
 insert into public.orders(restaurant_id,order_code,channel,delivery_type,amount,waived_off_amount,status,customer_name,customer_phone,restaurant_customer_id,created_by,table_id)
 values(p_restaurant_id,code,case service when 'dine-in' then 'POS - Dine-in' else 'POS - Takeaway' end,'pickup',gross,discount,'Received',
 coalesce(customer.full_name,nullif(btrim(p_payload->>'guest'),''),'Walk-in'),customer.phone,cid,auth.uid(),tableid) returning id into ord;
 for ln in select value from jsonb_array_elements(q->'lines') loop
  insert into public.order_items(order_id,item_name,quantity,unit_price,menu_item_id,option_choices_snapshot,base_unit_price_snapshot,option_unit_total_snapshot,cart_line_key_snapshot,cooking_request_snapshot,base_unit_price,option_unit_total,selected_options_snapshot,variant_line_key,cooking_request)
  values(ord,ln->>'item_name',(ln->>'quantity')::numeric,(ln->>'unit_price')::numeric,(ln->>'menu_item_id')::uuid,ln->'options',(ln->>'base_unit_price')::numeric,(ln->>'option_unit_total')::numeric,ln->>'line_key',ln->>'note',(ln->>'base_unit_price')::numeric,(ln->>'option_unit_total')::numeric,ln->'options',ln->>'line_key',ln->>'note');
 end loop;
 perform public.create_order_financial_snapshot(ord);
 for tender in select value from jsonb_array_elements(p_payload->'tenders') loop
  insert into public.restaurant_order_payments(order_id,restaurant_id,amount,payment_method,payment_date,reference,created_by)
  values(ord,p_restaurant_id,(tender->>'amount')::numeric,tender->>'method',(tender->>'date')::date,nullif(btrim(tender->>'reference'),''),auth.uid());
 end loop;
 insert into public.bite_pos_bill_service(order_id,restaurant_id,service_type,guest_count,table_id)
 values(ord,p_restaurant_id,case service when 'dine-in' then 'dine_in' else 'takeaway' end,guestcount,tableid);
 insert into public.restaurant_pos_visit_details(order_id,restaurant_id,visit_type,guest_count,recorded_by)
 values(ord,p_restaurant_id,case service when 'dine-in' then 'dine_in' else 'takeaway' end,guestcount,auth.uid());
 insert into public.bite_owner_pos_issue_details(order_id,restaurant_id,request_id,property_id,discount_reason,original_subtotal,discount_amount,due_at_issue,customer_id,quote_token)
 values(ord,p_restaurant_id,p_request_id,p_property_id,nullif(btrim(p_payload->>'discount_reason'),''),gross,discount,due,cid,md5(q::text));
 if draftid is not null then update public.restaurant_pos_drafts set owner_status='issued',owner_issued_order_id=ord where id=draftid;end if;
 -- Preserve current status guards. Owner-confirmed counter billing can close
 -- through the existing legal transitions; staff-issued bills retain Received.
 if public.has_restaurant_role(p_restaurant_id,array['owner']) then
  foreach final_status in array array['Accepted','Preparing','Ready','Handed Over','Completed'] loop
   update public.orders set status=final_status,status_note='POS bill confirmed at counter' where id=ord and restaurant_id=p_restaurant_id;
  end loop;
 end if;
 if to_regprocedure('private.owner_consume_recipe_order(uuid,uuid)') is not null then
  execute 'select private.owner_consume_recipe_order($1,$2)' into stock using ord,auth.uid();
 else stock:=jsonb_build_object('status','not_configured');end if;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'pos.issue',ord,
 jsonb_build_object('order_id',ord,'order_code',code,'total',total,'subtotal',gross,'discount',discount,'paid',paid,'due',due,'status',final_status,'stock',stock));
end $$;
revoke all on function public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb) to authenticated;

create function private.bite_owner_validate_draft(p_restaurant uuid,p_payload jsonb) returns void
language plpgsql security definer set search_path='' as $$
declare ln jsonb;ids text[]:=array[]::text[];subtotal bigint:=0;qty integer;price bigint;service text;tid uuid;
begin
 if jsonb_typeof(p_payload) is distinct from 'object' or jsonb_typeof(p_payload->'lines') is distinct from 'array'
 or jsonb_array_length(p_payload->'lines') not between 1 and 30 or octet_length(p_payload::text)>60000 then raise exception 'Draft needs 1–30 valid item lines';end if;
 service:=p_payload->>'service';
 if service is null or service not in('dine-in','takeaway','room-service') then raise exception 'Invalid draft service';end if;
 for ln in select value from jsonb_array_elements(p_payload->'lines') loop
  qty:=(ln->>'qty')::integer;price:=(ln->>'unitPricePaise')::bigint;
  if nullif(ln->>'id','') is null or (ln->>'id')=any(ids) or qty is null or qty not between 1 and 99 or price is null or price<0 or price>100000000 then raise exception 'Invalid draft quantity, price or identity';end if;
  ids:=array_append(ids,ln->>'id');subtotal:=subtotal+qty*price;
  if not exists(select 1 from public.menu_items where id=(ln->>'menuId')::uuid and restaurant_id=p_restaurant) then raise exception 'Draft item belongs to another outlet';end if;
 end loop;
 if coalesce((p_payload->>'discountPaise')::bigint,0)<0 or coalesce((p_payload->>'discountPaise')::bigint,0)>subtotal then raise exception 'Invalid draft discount';end if;
 tid:=nullif(p_payload->>'tableId','')::uuid;
 if tid is not null and (service<>'dine-in' or not exists(select 1 from public.restaurant_tables where id=tid and restaurant_id=p_restaurant and is_active)) then raise exception 'Invalid draft table';end if;
end $$;
revoke all on function private.bite_owner_validate_draft(uuid,jsonb) from public,anon,authenticated;

create function public.bite_owner_pos_draft_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;d public.restaurant_pos_drafts;target public.restaurant_pos_drafts;v_id uuid;newid uuid;body jsonb;line jsonb;leftlines jsonb:='[]';movedlines jsonb:='[]';qty integer;whole bigint:=0;moved bigint:=0;discount bigint;share bigint;tid uuid;targetid uuid;result jsonb;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'pos_entry','restaurant_pos');
 -- Preserve current owner-only cloud draft authority; role simulation grants nothing.
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then raise exception 'Only the restaurant Owner can save cloud drafts' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'draft.'||p_action,p_payload);if prior is not null then return prior;end if;
 v_id:=nullif(p_payload->>'id','')::uuid;
 if v_id is not null then
  select * into d from public.restaurant_pos_drafts where restaurant_id=p_restaurant_id and created_by=auth.uid() and restaurant_pos_drafts.id=v_id for update;
  if not found or d.owner_status<>'held' or d.owner_revision is distinct from (p_payload->>'revision')::bigint then raise exception 'This held bill changed; reload before continuing' using errcode='40001';end if;
 end if;
 if p_action='save' then
  body:=p_payload->'draft';perform private.bite_owner_validate_draft(p_restaurant_id,body);
  if v_id is null then v_id:=gen_random_uuid();insert into public.restaurant_pos_drafts(id,restaurant_id,created_by,payload)values(v_id,p_restaurant_id,auth.uid(),body);
  else update public.restaurant_pos_drafts set payload=body where restaurant_pos_drafts.id=v_id;end if;
 elsif p_action='void' then
  if v_id is null or length(btrim(coalesce(p_payload->>'reason','')))<3 then raise exception 'Held bill and reason required';end if;
  update public.restaurant_pos_drafts set owner_status='void',payload=payload||jsonb_build_object('voidReason',p_payload->>'reason') where restaurant_pos_drafts.id=v_id;
 elsif p_action='split' then
  if v_id is null or jsonb_typeof(p_payload->'quantities') is distinct from 'object' then raise exception 'Held source and selected quantities required';end if;
  for line in select value from jsonb_array_elements(d.payload->'lines') loop
   qty:=coalesce((p_payload->'quantities'->>(line->>'id'))::integer,0);
   if qty<0 or qty>(line->>'qty')::integer then raise exception 'Split quantity exceeds source';end if;
   whole:=whole+(line->>'qty')::bigint*(line->>'unitPricePaise')::bigint;
   moved:=moved+qty*(line->>'unitPricePaise')::bigint;
   if qty>0 then movedlines:=movedlines||jsonb_build_array(line||jsonb_build_object('qty',qty));end if;
   if qty<(line->>'qty')::integer then leftlines:=leftlines||jsonb_build_array(line||jsonb_build_object('qty',(line->>'qty')::integer-qty));end if;
  end loop;
  if jsonb_array_length(leftlines)=0 or jsonb_array_length(movedlines)=0 then raise exception 'Both split bills must have items';end if;
  discount:=coalesce((d.payload->>'discountPaise')::bigint,0);share:=case when whole>0 then round(discount::numeric*moved/whole)::bigint else 0 end;
  body:=d.payload||jsonb_build_object('lines',leftlines,'discountPaise',discount-share);perform private.bite_owner_validate_draft(p_restaurant_id,body);
  update public.restaurant_pos_drafts set payload=body where restaurant_pos_drafts.id=v_id;
  newid:=gen_random_uuid();body:=d.payload||jsonb_build_object('id',newid,'name',coalesce(nullif(p_payload->>'name',''),'Split bill'),'lines',movedlines,'discountPaise',share,'tableId','','service','takeaway','guestCount',null,'splitFrom',v_id);
  perform private.bite_owner_validate_draft(p_restaurant_id,body);
  insert into public.restaurant_pos_drafts(id,restaurant_id,created_by,payload)values(newid,p_restaurant_id,auth.uid(),body);
 elsif p_action='move' then
  if v_id is null then raise exception 'Choose the held bill to move';end if;
  tid:=(p_payload->>'table_id')::uuid;
  perform pg_advisory_xact_lock(hashtextextended(tid::text,0));
  if not exists(select 1 from public.restaurant_tables where restaurant_tables.id=tid and restaurant_id=p_restaurant_id and is_active) then raise exception 'Choose an active table in this outlet';end if;
  if exists(select 1 from public.orders where restaurant_id=p_restaurant_id and table_id=tid and status not in('Completed','Rejected','Cancelled')) then raise exception 'An active posted order occupies this table';end if;
  targetid:=nullif(p_payload->>'merge_id','')::uuid;
  if targetid is not null then
   if targetid=v_id then raise exception 'Cannot merge a bill into itself';end if;
   select * into target from public.restaurant_pos_drafts where restaurant_pos_drafts.id=targetid and restaurant_id=p_restaurant_id and created_by=auth.uid() for update;
   if not found or target.owner_status<>'held' or target.owner_revision is distinct from (p_payload->>'merge_revision')::bigint or target.payload->>'tableId'<>tid::text then raise exception 'Destination bill changed' using errcode='40001';end if;
   -- Preserve both line/discount amounts exactly. Client normalizes equivalent
   -- selections before final quote; no posted source record is rewritten here.
   body:=target.payload||jsonb_build_object('lines',(target.payload->'lines')||(select jsonb_agg(x||jsonb_build_object('id',gen_random_uuid())) from jsonb_array_elements(d.payload->'lines') x),'discountPaise',coalesce((target.payload->>'discountPaise')::bigint,0)+coalesce((d.payload->>'discountPaise')::bigint,0));
   perform private.bite_owner_validate_draft(p_restaurant_id,body);
   update public.restaurant_pos_drafts set payload=body where restaurant_pos_drafts.id=targetid;
   update public.restaurant_pos_drafts set owner_status='merged',payload=payload||jsonb_build_object('mergedInto',targetid) where restaurant_pos_drafts.id=v_id;
  else
   if exists(select 1 from public.restaurant_pos_drafts x where x.restaurant_id=p_restaurant_id and x.owner_status='held' and x.id<>v_id and x.payload->>'tableId'=tid::text) then raise exception 'Destination table has another held bill; select explicit merge';end if;
   body:=d.payload||jsonb_build_object('tableId',tid,'service','dine-in','guestCount',coalesce((d.payload->>'guestCount')::integer,1));
   perform private.bite_owner_validate_draft(p_restaurant_id,body);
   update public.restaurant_pos_drafts set payload=body where restaurant_pos_drafts.id=v_id;
  end if;
 else raise exception 'Unknown draft command';end if;
 select jsonb_build_object('id',x.id,'revision',x.owner_revision,'status',x.owner_status,'payload',x.payload,'split_id',newid,'merge_id',targetid) into result from public.restaurant_pos_drafts x where x.id=v_id;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'draft.'||p_action,v_id,result);
end $$;
revoke all on function public.bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb) to authenticated;

alter table public.menu_items add column owner_revision bigint not null default 0;
alter table public.menu_option_groups add column owner_revision bigint not null default 0;
alter table public.menu_option_choices add column owner_revision bigint not null default 0;
alter table public.restaurant_tables add column owner_revision bigint not null default 0,add column owner_reserved boolean not null default false;
create function private.bite_owner_revision() returns trigger language plpgsql set search_path='' as $$
begin new.owner_revision:=old.owner_revision+1;new.updated_at:=now();return new;end $$;
revoke all on function private.bite_owner_revision() from public,anon,authenticated;
create trigger bite_owner_revision before update on public.menu_items for each row execute function private.bite_owner_revision();
create trigger bite_owner_revision before update on public.menu_option_groups for each row execute function private.bite_owner_revision();
create trigger bite_owner_revision before update on public.menu_option_choices for each row execute function private.bite_owner_revision();
create trigger bite_owner_revision before update on public.restaurant_tables for each row execute function private.bite_owner_revision();
create function private.bite_owner_option_touch() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update public.menu_option_groups set updated_at=now() where id=case when tg_op='DELETE' then old.option_group_id else new.option_group_id end;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
revoke all on function private.bite_owner_option_touch() from public,anon,authenticated;
create trigger bite_owner_option_touch after insert or update or delete on public.menu_option_choices for each row execute function private.bite_owner_option_touch();

create function public.bite_owner_menu_save_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;m public.menu_items;g public.menu_option_groups;cid uuid;mid uuid;gid uuid;v jsonb;vid uuid;ids uuid[]:=array[]::uuid[];base numeric;price numeric;groupid uuid;chosen uuid[]:=array[]::uuid[];name text;diet text;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'menu_manage','restaurant_menu');
 if not public.has_restaurant_role(p_restaurant_id,array['owner','manager']) then raise exception 'Menu manager membership required' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'menu.save',p_payload);if prior is not null then return prior;end if;
 mid:=nullif(p_payload->>'id','')::uuid;
 if mid is not null then
  select * into m from public.menu_items where id=mid and restaurant_id=p_restaurant_id for update;
  if not found or m.owner_revision is distinct from (p_payload->>'revision')::bigint then raise exception 'Dish changed; reload before saving' using errcode='40001';end if;
 end if;
 name:=btrim(p_payload->>'name');diet:=p_payload->>'dietary_type';
 if name is null or length(name) not between 1 and 160 or diet is null or diet not in('veg','egg','non_veg') then raise exception 'Valid dish name and dietary type required';end if;
 if jsonb_typeof(p_payload->'variants') is distinct from 'array' or jsonb_array_length(p_payload->'variants') not between 1 and 12 then raise exception 'Add 1–12 servings';end if;
 select min((x->>'price')::numeric) into base from jsonb_array_elements(p_payload->'variants') x;
 if base is null or base<0 or base>1000000 or base<>round(base,2) then raise exception 'Invalid dish price';end if;
 cid:=nullif(p_payload->>'category_id','')::uuid;
 if cid is null then
  if length(btrim(coalesce(p_payload->>'category_name','')))<1 then raise exception 'Category required';end if;
  select c.id into cid from public.menu_categories c where c.restaurant_id=p_restaurant_id and lower(c.name)=lower(btrim(p_payload->>'category_name')) order by c.created_at limit 1 for update;
  if cid is null then insert into public.menu_categories(restaurant_id,name,is_active)values(p_restaurant_id,btrim(p_payload->>'category_name'),true)returning id into cid;end if;
 elsif not exists(select 1 from public.menu_categories where id=cid and restaurant_id=p_restaurant_id) then raise exception 'Category belongs to another outlet';end if;
 if mid is null then
  insert into public.menu_items(restaurant_id,category_id,name,description,price,dietary_type,is_vegetarian,is_available,owner_code,owner_favourite,owner_pos,owner_online,owner_qr,owner_room)
  values(p_restaurant_id,cid,name,left(coalesce(p_payload->>'description',''),2000),base,diet,diet='veg',coalesce((p_payload->>'available')::boolean,true),left(coalesce(p_payload->>'code',''),30),coalesce((p_payload->>'favourite')::boolean,false),(p_payload->'channels'->>'pos')::boolean,(p_payload->'channels'->>'online')::boolean,(p_payload->'channels'->>'qr')::boolean,(p_payload->'channels'->>'room')::boolean) returning id into mid;
 else
  update public.menu_items set category_id=cid,name=p_payload->>'name',description=left(coalesce(p_payload->>'description',''),2000),price=base,dietary_type=diet,is_vegetarian=diet='veg',is_available=(p_payload->>'available')::boolean,owner_code=left(coalesce(p_payload->>'code',''),30),owner_favourite=(p_payload->>'favourite')::boolean,owner_pos=(p_payload->'channels'->>'pos')::boolean,owner_online=(p_payload->'channels'->>'online')::boolean,owner_qr=(p_payload->'channels'->>'qr')::boolean,owner_room=(p_payload->'channels'->>'room')::boolean where id=mid and restaurant_id=p_restaurant_id;
 end if;
 gid:=m.owner_variant_group_id;
 if gid is null then
  insert into public.menu_option_groups(restaurant_id,name,min_select,max_select,is_available,owner_kind)values(p_restaurant_id,left(name||' · Serving',80),1,1,true,'variant') returning id into gid;
  update public.menu_items set owner_variant_group_id=gid where id=mid;
 else
  select * into g from public.menu_option_groups where id=gid and restaurant_id=p_restaurant_id for update;
  if g.owner_revision is distinct from (p_payload->>'variant_revision')::bigint then raise exception 'Serving options changed; reload before saving' using errcode='40001';end if;
 end if;
 for v in select value from jsonb_array_elements(p_payload->'variants') loop
  price:=(v->>'price')::numeric;
  if price is null or price<base or price-base>10000 or price>1000000 or price<>round(price,2) or length(btrim(coalesce(v->>'name','')))<1 then raise exception 'Invalid serving name or price';end if;
  vid:=nullif(v->>'id','')::uuid;
  if vid is not null and exists(select 1 from public.menu_option_choices where id=vid) then
   if not exists(select 1 from public.menu_option_choices where id=vid and option_group_id=gid and restaurant_id=p_restaurant_id) then raise exception 'Serving belongs to another dish';end if;
   update public.menu_option_choices set name=btrim(v->>'name'),price_delta=price-base,is_available=true where id=vid and restaurant_id=p_restaurant_id;
  else
   insert into public.menu_option_choices(restaurant_id,option_group_id,name,price_delta,is_available)values(p_restaurant_id,gid,btrim(v->>'name'),price-base,true)returning id into vid;
  end if;
  if vid=any(ids) then raise exception 'Duplicate serving selection';end if;ids:=array_append(ids,vid);
 end loop;
 update public.menu_option_choices set is_available=false where restaurant_id=p_restaurant_id and option_group_id=gid and not(id=any(ids)) and is_available;
 insert into public.menu_item_option_groups(restaurant_id,menu_item_id,option_group_id,is_available)values(p_restaurant_id,mid,gid,true)
 on conflict(restaurant_id,menu_item_id,option_group_id)do update set is_available=true;
 -- Existing non-owned required groups are retained. Shared addon groups remain
 -- canonical groups; choosing any member attaches its entire selection group.
 for v in select value from jsonb_array_elements(coalesce(p_payload->'addon_ids','[]')) loop
  select option_group_id into groupid from public.menu_option_choices where id=(v#>>'{}')::uuid and restaurant_id=p_restaurant_id;
  if groupid is null or groupid=gid then raise exception 'Invalid addon selection';end if;
  chosen:=array_append(chosen,groupid);
 end loop;
 update public.menu_item_option_groups l set is_available=false where l.restaurant_id=p_restaurant_id and l.menu_item_id=mid
 and l.option_group_id<>gid and exists(select 1 from public.menu_option_groups mg where mg.id=l.option_group_id and mg.owner_kind='addon') and not(l.option_group_id=any(chosen));
 foreach groupid in array chosen loop
  insert into public.menu_item_option_groups(restaurant_id,menu_item_id,option_group_id,is_available)values(p_restaurant_id,mid,groupid,true)
  on conflict(restaurant_id,menu_item_id,option_group_id)do update set is_available=true;
 end loop;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'menu.save',mid,jsonb_build_object('id',mid));
end $$;
revoke all on function public.bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb) to authenticated;

create function public.bite_owner_addon_save_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;v public.menu_option_choices;v_id uuid;gid uuid;price numeric;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'menu_manage','restaurant_menu');
 if not public.has_restaurant_role(p_restaurant_id,array['owner','manager']) then raise exception 'Menu manager membership required' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'addon.save',p_payload);if prior is not null then return prior;end if;
 v_id:=nullif(p_payload->>'id','')::uuid;price:=(p_payload->>'price')::numeric;
 if price is null or price<0 or price>10000 or price<>round(price,2) or length(btrim(coalesce(p_payload->>'name','')))<1 then raise exception 'Valid addon name and price required';end if;
 if v_id is null then
  insert into public.menu_option_groups(restaurant_id,name,min_select,max_select,is_available,owner_kind)values(p_restaurant_id,btrim(p_payload->>'name'),0,1,true,'addon')returning menu_option_groups.id into gid;
  insert into public.menu_option_choices(restaurant_id,option_group_id,name,price_delta,is_available)values(p_restaurant_id,gid,btrim(p_payload->>'name'),price,(p_payload->>'available')::boolean)returning menu_option_choices.id into v_id;
 else
  select * into v from public.menu_option_choices where menu_option_choices.id=v_id and restaurant_id=p_restaurant_id for update;
  if not found or v.owner_revision is distinct from (p_payload->>'revision')::bigint then raise exception 'Addon changed; reload before saving' using errcode='40001';end if;
  update public.menu_option_choices set name=btrim(p_payload->>'name'),price_delta=price,is_available=(p_payload->>'available')::boolean where menu_option_choices.id=v_id and restaurant_id=p_restaurant_id;
 end if;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'addon.save',v_id,jsonb_build_object('id',v_id));
end $$;
revoke all on function public.bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb) to authenticated;

create function public.bite_owner_table_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;t public.restaurant_tables;v_id uuid;seats integer;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'pos_entry','dine_in');
 if not public.has_restaurant_role(p_restaurant_id,array['owner','manager']) then raise exception 'Table manager membership required' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'table.save',p_payload);if prior is not null then return prior;end if;
 v_id:=nullif(p_payload->>'id','')::uuid;seats:=(p_payload->>'seats')::integer;
 if seats is null or seats not between 1 and 50 or length(btrim(coalesce(p_payload->>'name','')))<1 then raise exception 'Table name and 1–50 seats required';end if;
 if v_id is null then
  insert into public.restaurant_tables(restaurant_id,table_name,area,seats,is_active,created_by,owner_reserved)
  values(p_restaurant_id,btrim(p_payload->>'name'),nullif(btrim(p_payload->>'area'),''),seats,true,auth.uid(),coalesce((p_payload->>'reserved')::boolean,false))returning restaurant_tables.id into v_id;
 else
  perform pg_advisory_xact_lock(hashtextextended(v_id::text,0));
  select * into t from public.restaurant_tables where restaurant_tables.id=v_id and restaurant_id=p_restaurant_id for update;
  if not found or t.owner_revision is distinct from (p_payload->>'revision')::bigint then raise exception 'Table changed; reload before saving' using errcode='40001';end if;
  update public.restaurant_tables set table_name=btrim(p_payload->>'name'),area=nullif(btrim(p_payload->>'area'),''),seats=(p_payload->>'seats')::integer,owner_reserved=(p_payload->>'reserved')::boolean where restaurant_tables.id=v_id and restaurant_id=p_restaurant_id;
 end if;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'table.save',v_id,jsonb_build_object('id',v_id));
end $$;
revoke all on function public.bite_owner_table_v1(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.bite_owner_table_v1(uuid,uuid,uuid,jsonb) to authenticated;

create table public.bite_owner_refund_requests (
 id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),property_id uuid not null references public.bite_properties(id),order_id uuid not null references public.orders(id),
 requested_by uuid not null references auth.users(id),amount numeric(14,2) not null check(amount>0),reason text not null check(length(btrim(reason))>=3),
 status text not null default 'pending' check(status in('pending','approved','rejected')),reviewed_by uuid references auth.users(id),reviewed_at timestamptz,decision_note text,refund_id uuid references public.restaurant_order_refunds(id),created_at timestamptz not null default now()
);
alter table public.bite_owner_refund_requests enable row level security;
revoke all on public.bite_owner_refund_requests from public,anon,authenticated;
grant select on public.bite_owner_refund_requests to authenticated;
grant all on public.bite_owner_refund_requests to service_role;
create policy owner_refund_request_read on public.bite_owner_refund_requests for select to authenticated
 using(private.bite_owner_restaurant_read_scope(restaurant_id,property_id) and public.has_restaurant_role(restaurant_id,array['owner','manager','staff']) and private.bite_restaurant_staff_can(restaurant_id,'restaurant_pos'));

create function public.bite_owner_refund_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;r public.bite_owner_refund_requests;o public.orders;rid uuid;oid uuid;fid uuid;amount numeric;paid numeric(14,2);returned numeric(14,2);cancelled numeric(14,2);cancelamount numeric(14,2);next_status text;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,case when p_action='request' then 'pos_entry' else 'refund' end,'restaurant_pos');
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'refund.'||p_action,p_payload);if prior is not null then return prior;end if;
 if p_action='request' then oid:=(p_payload->>'order_id')::uuid;
 else
  if not public.has_restaurant_role(p_restaurant_id,array['owner']) then raise exception 'Only the Owner can decide a refund' using errcode='42501';end if;
  rid:=(p_payload->>'id')::uuid;
  select * into r from public.bite_owner_refund_requests where id=rid and restaurant_id=p_restaurant_id and property_id=p_property_id for update;
  if not found or r.status<>'pending' then raise exception 'Refund request was already reviewed' using errcode='40001';end if;
  oid:=r.order_id;
 end if;
 select * into o from public.orders where id=oid and restaurant_id=p_restaurant_id and channel in('POS - Counter','POS - Takeaway','POS - Dine-in') and not is_demo for update;
 if not found then raise exception 'Actual POS order in this outlet required';end if;
 if exists(select 1 from public.bite_folio_entries where source_order_id=oid) then raise exception 'Handle this room charge through the original hotel folio';end if;
 select coalesce(sum(p.amount),0) into paid from public.restaurant_order_payments p where p.order_id=oid and p.restaurant_id=p_restaurant_id;
 select coalesce(sum(f.refund_amount),0),coalesce(sum(f.cancelled_sale_amount),0) into returned,cancelled from public.restaurant_order_refunds f where f.order_id=oid and f.restaurant_id=p_restaurant_id;
 if p_action='request' then
  amount:=(p_payload->>'amount')::numeric;
  if amount is null or amount<=0 or amount<>round(amount,2) or amount>paid-returned or length(btrim(coalesce(p_payload->>'reason','')))<3 then raise exception 'Refund must not exceed the amount actually collected';end if;
  insert into public.bite_owner_refund_requests(restaurant_id,property_id,order_id,requested_by,amount,reason)values(p_restaurant_id,p_property_id,oid,auth.uid(),amount,btrim(p_payload->>'reason'))returning id into rid;
 elsif p_action='reject' then
  if length(btrim(coalesce(p_payload->>'note','')))<3 then raise exception 'Decision note required';end if;
  update public.bite_owner_refund_requests set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),decision_note=p_payload->>'note' where id=rid;
 elsif p_action='approve' then
  if p_payload->>'money_returned' is distinct from 'yes' then raise exception 'Confirm the money has actually been returned; this records no bank transfer';end if;
  if r.amount>paid-returned then raise exception 'Another refund changed the available amount' using errcode='40001';end if;
  if p_payload->>'method' not in('Cash','UPI','Card','Bank Transfer','Other') then raise exception 'Valid actual return method required';end if;
  if nullif(p_payload->>'date','') is null or (p_payload->>'date')::date>(now() at time zone 'Asia/Kolkata')::date then raise exception 'Actual return date required';end if;
  if p_payload->>'method'<>'Cash' and length(btrim(coalesce(p_payload->>'reference','')))<2 then raise exception 'Actual return reference required';end if;
  if o.status not in('Completed','Rejected','Cancelled') then
   if p_payload->>'close_bill' is distinct from 'yes' then raise exception 'Close this issued POS bill before recording a return';end if;
   -- Explicit Owner confirmation closes only a POS bill through current legal
   -- statuses; no online acceptance or delivery verification is bypassed.
   foreach next_status in array array['Accepted','Preparing','Ready','Handed Over','Completed'] loop
    if (o.status='Received' and next_status='Accepted') or (o.status='Accepted' and next_status='Preparing') or (o.status='Preparing' and next_status='Ready') or (o.status='Ready' and next_status='Handed Over') or (o.status='Handed Over' and next_status='Completed') then
     update public.orders set status=next_status,status_note='Owner closed POS bill for return recording' where id=oid;o.status:=next_status;
    end if;
   end loop;
  end if;
  cancelamount:=case when o.status='Completed' then r.amount else 0 end;
  if cancelamount+cancelled>o.amount then raise exception 'Cancelled sale exceeds original amount';end if;
  insert into public.restaurant_order_refunds(restaurant_id,order_id,refund_date,cancelled_sale_amount,refund_amount,payment_method,reason,reference,created_by)
  values(p_restaurant_id,oid,(p_payload->>'date')::date,cancelamount,r.amount,p_payload->>'method',r.reason,nullif(btrim(p_payload->>'reference'),''),auth.uid())returning id into fid;
  update public.bite_owner_refund_requests set status='approved',reviewed_by=auth.uid(),reviewed_at=now(),decision_note=nullif(btrim(p_payload->>'note'),''),refund_id=fid where id=rid;
 else raise exception 'Unknown refund action';end if;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'refund.'||p_action,rid,jsonb_build_object('id',rid,'order_id',oid,'refund_id',fid));
end $$;
revoke all on function public.bite_owner_refund_v1(uuid,uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.bite_owner_refund_v1(uuid,uuid,uuid,text,jsonb) to authenticated;

create table public.bite_owner_order_preparation (
 order_id uuid primary key references public.orders(id),restaurant_id uuid not null references public.restaurants(id),
 eta_minutes smallint check(eta_minutes between 5 and 120),internal_note text not null default '' check(length(internal_note)<=500),receiver_name text,
 updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);
create table public.bite_owner_review_drafts (
 review_id uuid not null references public.restaurant_reviews(id),restaurant_id uuid not null references public.restaurants(id),actor_id uuid not null references auth.users(id),
 response text not null check(length(response)<=500),revision bigint not null default 0,updated_at timestamptz not null default now(),primary key(review_id,actor_id)
);
alter table public.bite_owner_order_preparation enable row level security;
alter table public.bite_owner_review_drafts enable row level security;
revoke all on public.bite_owner_order_preparation,public.bite_owner_review_drafts from public,anon,authenticated;
grant select on public.bite_owner_order_preparation,public.bite_owner_review_drafts to authenticated;
grant all on public.bite_owner_order_preparation,public.bite_owner_review_drafts to service_role;
create policy owner_order_preparation_read on public.bite_owner_order_preparation for select to authenticated
 using(public.has_restaurant_role(restaurant_id,array['owner','manager','staff']) and private.bite_restaurant_staff_can(restaurant_id,'online_food_orders'));
create policy owner_review_draft_read on public.bite_owner_review_drafts for select to authenticated
 using(actor_id=auth.uid() and public.has_restaurant_role(restaurant_id,array['owner']) and private.bite_restaurant_staff_can(restaurant_id,'online_food_orders'));

create function public.bite_owner_order_action_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;o public.orders;oid uuid;target text;note text;eta integer;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'orders_manage','online_food_orders');
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then raise exception 'Restaurant Owner must review online orders' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'online.'||p_action,p_payload);if prior is not null then return prior;end if;
 oid:=(p_payload->>'id')::uuid;
 select * into o from public.orders where id=oid and restaurant_id=p_restaurant_id and channel='Own Platform' and not is_demo for update;
 if not found or o.status is distinct from p_payload->>'status' then raise exception 'Order status changed; reload before continuing' using errcode='40001';end if;
 note:=left(btrim(coalesce(p_payload->>'note','')),500);
 if p_action='accept' then
  if o.status not in('Received','Accepted') or not exists(select 1 from public.order_financials where order_id=oid and restaurant_id=p_restaurant_id and channel='Own Platform' and payment_status='paid' and not is_demo) then raise exception 'Verified paid incoming order required';end if;
  eta:=(p_payload->>'eta')::integer;if eta is null or eta not between 5 and 120 then raise exception 'Choose 5–120 minutes';end if;
  if o.status='Received' then update public.orders set status='Accepted',status_note='Owner accepted paid order' where id=oid;end if;
  update public.orders set status='Preparing',status_note=coalesce(nullif(note,''),'Preparation started') where id=oid;
  insert into public.bite_owner_order_preparation(order_id,restaurant_id,eta_minutes,internal_note,updated_by)values(oid,p_restaurant_id,eta,note,auth.uid())
  on conflict(order_id)do update set eta_minutes=excluded.eta_minutes,internal_note=excluded.internal_note,updated_by=excluded.updated_by,updated_at=now();
 elsif p_action='ready' then
  if o.status<>'Preparing' then raise exception 'Order is not preparing';end if;
  update public.orders set status='Ready',status_note='Items and packing checked' where id=oid;
 elsif p_action='handover' then
  if o.status<>'Ready' or p_payload->>'confirmed' is distinct from 'yes' or length(btrim(coalesce(p_payload->>'receiver','')))<2 then raise exception 'Verify the receiver and ready order';end if;
  -- Existing trigger enforces a real unexpired delivery handoff for delivery.
  update public.orders set status='Handed Over',status_note='Handed to '||left(btrim(p_payload->>'receiver'),80) where id=oid;
  if o.delivery_type is distinct from 'delivery' then update public.orders set status='Completed',status_note='Pickup receiver verified by Owner' where id=oid;end if;
  insert into public.bite_owner_order_preparation(order_id,restaurant_id,internal_note,receiver_name,updated_by)values(oid,p_restaurant_id,note,left(btrim(p_payload->>'receiver'),80),auth.uid())
  on conflict(order_id)do update set receiver_name=excluded.receiver_name,updated_by=excluded.updated_by,updated_at=now();
 elsif p_action='cancel' then
  if o.status not in('Received','Accepted','Preparing','Ready') or length(note)<3 then raise exception 'Active order and cancellation reason required';end if;
  target:=case when o.status='Received' then 'Rejected' else 'Cancelled' end;
  update public.orders set status=target,status_note=left(note,250) where id=oid;
  -- Existing trusted cancellation/refund trigger alone creates the provider job.
 else raise exception 'Unknown online order action';end if;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'online.'||p_action,oid,
 jsonb_build_object('id',oid,'status',(select status from public.orders where id=oid)));
end $$;
revoke all on function public.bite_owner_order_action_v1(uuid,uuid,uuid,text,jsonb) from public,anon;
grant execute on function public.bite_owner_order_action_v1(uuid,uuid,uuid,text,jsonb) to authenticated;

create function public.bite_owner_review_draft_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;rid uuid;d public.bite_owner_review_drafts;text_value text;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'orders_manage','online_food_orders');
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then raise exception 'Only Owner can draft a review response' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'review.draft',p_payload);if prior is not null then return prior;end if;
 rid:=(p_payload->>'id')::uuid;text_value:=btrim(coalesce(p_payload->>'response',''));
 if length(text_value)>500 or not exists(select 1 from public.restaurant_reviews where id=rid and restaurant_id=p_restaurant_id and status='Published') then raise exception 'Published review and response of at most 500 characters required';end if;
 select * into d from public.bite_owner_review_drafts where review_id=rid and actor_id=auth.uid() for update;
 if found and d.revision is distinct from (p_payload->>'revision')::bigint then raise exception 'Reply draft changed; reload before saving' using errcode='40001';end if;
 insert into public.bite_owner_review_drafts(review_id,restaurant_id,actor_id,response)values(rid,p_restaurant_id,auth.uid(),text_value)
 on conflict(review_id,actor_id)do update set response=excluded.response,revision=bite_owner_review_drafts.revision+1,updated_at=now();
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'review.draft',rid,jsonb_build_object('id',rid,'published',false));
end $$;
revoke all on function public.bite_owner_review_draft_v1(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.bite_owner_review_draft_v1(uuid,uuid,uuid,jsonb) to authenticated;

-- Operational staff need the paid-order accept signal, not commission,
-- provider-fee or settlement columns from order_financials. Full finance RLS stays.
create function public.bite_owner_order_signals_v1(p_restaurant_id uuid,p_property_id uuid,p_order_ids uuid[])returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'orders_manage','online_food_orders');
 if p_order_ids is null or cardinality(p_order_ids)>10000 then raise exception 'A bounded order list is required';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('order_id',o.id,'payment_confirmed',coalesce(f.payment_status='paid' and not f.is_demo,false))order by o.id)
 from public.orders o left join public.order_financials f on f.order_id=o.id and f.restaurant_id=o.restaurant_id
 where o.restaurant_id=p_restaurant_id and o.id=any(p_order_ids) and o.channel='Own Platform' and not o.is_demo),'[]'::jsonb);
end $$;
revoke all on function public.bite_owner_order_signals_v1(uuid,uuid,uuid[])from public,anon;
grant execute on function public.bite_owner_order_signals_v1(uuid,uuid,uuid[])to authenticated;

create function public.bite_owner_restaurant_contract_v1(p_restaurant_id uuid,p_property_id uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff']) or not exists(select 1 from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id where o.property_id=p_property_id and o.restaurant_id=p_restaurant_id and m.user_id=auth.uid() and m.active) then raise exception 'Verified restaurant/property membership required' using errcode='42501';end if;
 return jsonb_build_object('version',1,'atomic_pos',true,'menu_channels',true,'draft_commands',true,'refund_review',true,'review_drafts',true,'order_preparation',true,'order_signals',true);
end $$;
revoke all on function public.bite_owner_restaurant_contract_v1(uuid,uuid) from public,anon;
grant execute on function public.bite_owner_restaurant_contract_v1(uuid,uuid) to authenticated;

-- Immutable server-priced options attached to the ORIGINAL canonical room POS.
-- The existing room_pos command alone creates its sale and folio food source.
create table public.bite_owner_room_pos_snapshots (
 order_id uuid primary key references public.orders(id),restaurant_id uuid not null references public.restaurants(id),property_id uuid not null references public.bite_properties(id),
 request_id uuid not null,folio_id uuid not null,room_id uuid,stay_id uuid,quote jsonb not null,
 discount_amount numeric(14,2) not null default 0,discount_reason text,created_at timestamptz not null default now(),
 foreign key(restaurant_id,request_id) references public.bite_owner_restaurant_requests(restaurant_id,request_id)
);
alter table public.bite_owner_room_pos_snapshots enable row level security;
revoke all on public.bite_owner_room_pos_snapshots from public,anon,authenticated;
grant select on public.bite_owner_room_pos_snapshots to authenticated;
grant insert,select on public.bite_owner_room_pos_snapshots to service_role;
create policy owner_room_snapshot_read on public.bite_owner_room_pos_snapshots for select to authenticated
 using(private.bite_owner_restaurant_read_scope(restaurant_id,property_id) and public.has_restaurant_role(restaurant_id,array['owner','manager','staff']) and private.bite_restaurant_staff_can(restaurant_id,'restaurant_pos'));
create function private.bite_owner_room_snapshot_immutable()returns trigger language plpgsql set search_path='' as $$
begin raise exception 'Issued room item snapshots are immutable' using errcode='23514';end $$;
revoke all on function private.bite_owner_room_snapshot_immutable()from public,anon,authenticated;
create trigger owner_room_snapshot_immutable before update or delete on public.bite_owner_room_pos_snapshots for each row execute function private.bite_owner_room_snapshot_immutable();
create function public.bite_owner_room_issue_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare prior jsonb;q jsonb;target jsonb;items jsonb;result jsonb;ord uuid;discount numeric;draftrow public.restaurant_pos_drafts;draftid uuid;stock jsonb;
begin
 perform private.bite_owner_restaurant_assert(p_restaurant_id,p_property_id,'room_charge','charge_to_room');
 if p_payload->>'service' is null or p_payload->>'service' not in('room-service','dine-in','takeaway') then raise exception 'Choose a valid food service';end if;
 if not private.bite_outlet_enabled(p_restaurant_id,case p_payload->>'service' when 'room-service' then 'room_service' when 'dine-in' then 'dine_in' else 'takeaway' end) then raise exception 'Food service is disabled' using errcode='42501';end if;
 prior:=private.bite_owner_restaurant_begin(p_restaurant_id,p_property_id,p_request_id,'room.issue',p_payload);if prior is not null then return prior;end if;
 select x into target from jsonb_array_elements(public.bite_room_charge_targets(p_property_id)) x where x->>'folio_id'=p_payload->>'folio_id';
 if target is null then raise exception 'Choose a verified occupied room and guest';end if;
 draftid:=nullif(p_payload->>'draft_id','')::uuid;
 if draftid is not null then
  select * into draftrow from public.restaurant_pos_drafts where id=draftid and restaurant_id=p_restaurant_id and created_by=auth.uid() for update;
  if not found or draftrow.owner_status<>'held' or draftrow.owner_revision is distinct from (p_payload->>'draft_revision')::bigint then raise exception 'Held bill changed' using errcode='40001';end if;
 end if;
 perform 1 from public.menu_items where restaurant_id=p_restaurant_id and id in(select (x->>'menu_item_id')::uuid from jsonb_array_elements(p_payload->'lines')x) order by id for share;
 perform 1 from public.menu_option_groups where restaurant_id=p_restaurant_id order by id for share;
 perform 1 from public.menu_option_choices where restaurant_id=p_restaurant_id order by id for share;
 q:=private.bite_owner_menu_quote(p_restaurant_id,p_payload->'lines',case when p_payload->>'service'='room-service' then 'room' else 'pos' end);
 if p_payload->>'quote_token' is distinct from md5(q::text) then raise exception 'Prices or options changed; review again' using errcode='40001';end if;
 discount:=coalesce((p_payload->>'discount_amount')::numeric,0);
 if discount<0 or discount>=(q->>'food_subtotal')::numeric or discount<>round(discount,2) then raise exception 'Invalid room food discount';end if;
 select jsonb_agg(jsonb_build_object('name',(l->>'item_name')||coalesce((select ' · '||string_agg(o->>'name',', ')from jsonb_array_elements(l->'options')o),'')||case when coalesce(l->>'note','')<>'' then ' · '||(l->>'note') else '' end,'quantity',(l->>'quantity')::numeric,'unit_price',(l->>'unit_price')::numeric))into items from jsonb_array_elements(q->'lines')l;
 result:=public.bite_property_command(p_property_id,'room_pos',jsonb_build_object('folio_id',p_payload->>'folio_id','restaurant_id',p_restaurant_id,'items',items,'channel','POS - Counter','fulfilment',case when p_payload->>'service'='room-service' then 'room_service' else 'served' end,'service_note',left(coalesce(p_payload->>'note',''),250),'discount',discount,'discount_reason',coalesce(p_payload->>'discount_reason','')),p_request_id);
 ord:=(result->>'order_id')::uuid;if ord is null then raise exception 'Canonical room order identity missing';end if;
 insert into public.bite_owner_room_pos_snapshots(order_id,restaurant_id,property_id,request_id,folio_id,room_id,stay_id,quote,discount_amount,discount_reason)
 values(ord,p_restaurant_id,p_property_id,p_request_id,(p_payload->>'folio_id')::uuid,nullif(target->>'room_id','')::uuid,nullif(target->>'stay_id','')::uuid,q,discount,p_payload->>'discount_reason');
 if to_regprocedure('private.owner_consume_recipe_order(uuid,uuid)') is not null then execute 'select private.owner_consume_recipe_order($1,$2)' into stock using ord,auth.uid();else stock:=jsonb_build_object('status','not_configured');end if;
 if draftid is not null then update public.restaurant_pos_drafts set owner_status='issued',owner_issued_order_id=ord where id=draftid;end if;
 return private.bite_owner_restaurant_finish(p_restaurant_id,p_property_id,p_request_id,'room.issue',ord,result||jsonb_build_object('stock',stock,'order_id',ord,'quote_token',md5(q::text),'total',(q->>'food_subtotal')::numeric-discount,'folio_id',p_payload->>'folio_id'));
end $$;
revoke all on function public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)from public,anon;
grant execute on function public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)to authenticated;
commit;
