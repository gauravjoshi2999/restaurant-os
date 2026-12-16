-- Existing isolated bite-partner-staging only.
-- Canonical Professional Restaurant source 6f11a1593261c14beb49279c74b65c49f6c48f18; original 23-source lock 2d0455f99349a527ac1d2b111e0c7cdcb7c4414e unchanged.
-- Scoped Owner-only menu/draft and internal operations activation. No new business fixtures or provider calls.
BEGIN;
SET LOCAL search_path=pg_catalog,public,extensions;
DO $pre$
BEGIN
 IF EXISTS(SELECT 1 FROM public.bite_properties) OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
 OR EXISTS(SELECT 1 FROM public.bite_outlet_applications)
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM bite_partner_stage_private.website_secondary_identity)
 OR EXISTS(SELECT 1 FROM public.bite_owner_restaurant_requests)
 OR EXISTS(SELECT 1 FROM private.owner_operation_requests)
 OR to_regclass('public.bite_owner_pos_issue_details') IS NOT NULL
 OR to_regprocedure('public.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text)') IS NOT NULL
 OR (SELECT count(*) FROM public.restaurants)<>1
 OR has_schema_privilege('authenticated','private','USAGE')
 THEN RAISE EXCEPTION 'Unexpected staging state; do not apply operational activation'; END IF;
END $pre$;
CREATE TEMP TABLE bite_operational_preserve_qa ON COMMIT DROP AS
 SELECT (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o) AS order_digest,
 (SELECT md5(coalesce(string_agg(to_jsonb(f)::text,'|' ORDER BY f.id),'')) FROM public.order_financials f) AS financial_digest,
 (SELECT count(*) FROM auth.users) AS users;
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


-- Keep the exact canonical bodies but move callable raw commands to non-exposed private.
REVOKE ALL ON FUNCTION public.owner_operations_command(uuid,uuid,text,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.owner_operations_command(uuid,uuid,text,jsonb,uuid) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.owner_operations_command(uuid,uuid,text,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.owner_operations_workspace(uuid,uuid,date,date,date,date,date) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.owner_operations_workspace(uuid,uuid,date,date,date,date,date) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.owner_operations_workspace(uuid,uuid,date,date,date,date,date) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.owner_operations_request_status(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.owner_operations_request_status(uuid,uuid,text,uuid) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.owner_operations_request_status(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bite_owner_table_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
ALTER FUNCTION public.bite_owner_table_v1(uuid,uuid,uuid,jsonb) SET SCHEMA private;
REVOKE ALL ON FUNCTION private.bite_owner_table_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON TABLE public.bite_owner_pos_issue_details FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb),private.bite_owner_validate_draft(uuid,jsonb),private.bite_owner_revision(),private.bite_owner_option_touch() FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION bite_partner_stage_private.website_operational_scope(p_property uuid,p_restaurant uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $scope$
BEGIN
 PERFORM bite_partner_stage_private.website_owner_context();
 IF p_property IS NULL OR public.is_platform_admin() THEN
  RAISE EXCEPTION 'Verified staging property Owner required' USING errcode='42501';
 END IF;
 IF p_restaurant IS NULL THEN
  PERFORM bite_partner_stage_private.website_booking_scope(p_property);
  RETURN;
 END IF;
 IF NOT EXISTS(
 SELECT 1 FROM public.bite_properties p
 JOIN public.bite_businesses b ON b.id=p.business_id AND b.owner_id=auth.uid()
 JOIN public.bite_property_members pm ON pm.property_id=p.id AND pm.user_id=auth.uid() AND pm.active AND pm.role='owner'
 JOIN public.bite_property_outlets o ON o.property_id=p.id AND o.restaurant_id=p_restaurant
 JOIN public.bite_outlet_applications a ON a.property_id=p.id AND a.restaurant_id=o.restaurant_id AND a.submitted_by=auth.uid()
 JOIN public.restaurants r ON r.id=o.restaurant_id AND r.status='Active' AND r.onboarding_status='approved' AND NOT r.is_published
 JOIN public.restaurant_members rm ON rm.restaurant_id=r.id AND rm.user_id=auth.uid() AND rm.role='owner'
 WHERE p.id=p_property AND p.business_type IN('restaurant','hybrid')
 AND r.onboarding_reviewed_by IS NOT NULL AND r.onboarding_reviewed_by<>auth.uid()
 AND NOT EXISTS(SELECT 1 FROM bite_partner_stage_private.website_owner_identity i WHERE i.restaurant_id=r.id)
 ) THEN RAISE EXCEPTION 'Separately approved, unpublished, owned and linked outlet required' USING errcode='42501'; END IF;
END $scope$;
CREATE FUNCTION bite_partner_stage_private.website_operational_write_scope(p_property uuid,p_restaurant uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $scope$
BEGIN
 PERFORM bite_partner_stage_private.website_operational_scope(p_property,p_restaurant);
 PERFORM 1 FROM public.bite_properties WHERE id=p_property FOR UPDATE;
 IF p_restaurant IS NOT NULL THEN
  PERFORM 1 FROM public.restaurants WHERE id=p_restaurant FOR UPDATE;
 END IF;
 PERFORM bite_partner_stage_private.website_operational_scope(p_property,p_restaurant);
END $scope$;
CREATE FUNCTION bite_partner_stage_private.website_operational_read(p_restaurant uuid,p_area text)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $scope$
DECLARE pid uuid;
BEGIN
 IF auth.uid() IS NULL OR p_area IS NULL OR p_area NOT IN('menu','draft','table') THEN RETURN false; END IF;
 SELECT property_id INTO pid FROM public.bite_property_outlets WHERE restaurant_id=p_restaurant;
 IF pid IS NULL THEN RETURN false; END IF;
 BEGIN
  PERFORM bite_partner_stage_private.website_operational_scope(pid,p_restaurant);
 EXCEPTION WHEN insufficient_privilege THEN RETURN false;
 END;
 IF p_area='menu' THEN RETURN coalesce(private.bite_can(pid,'restaurant_menu'),false) OR coalesce(private.bite_can(pid,'restaurant_pos'),false); END IF;
 RETURN coalesce(private.bite_can(pid,'restaurant_pos'),false) AND coalesce(private.bite_restaurant_staff_can(p_restaurant,'restaurant_pos'),false);
END $scope$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_operational_scope(uuid,uuid),bite_partner_stage_private.website_operational_write_scope(uuid,uuid),bite_partner_stage_private.website_operational_read(uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_operational_read(uuid,text) TO authenticated;

-- Approved menu writes go through the canonical request journal, never direct-table bypass.
-- Preserve the existing pending application's full guard body and deny direct approved writes.
DO $patch$
DECLARE src text;a text:=$old$ IF current_setting('role',true) IS DISTINCT FROM 'authenticated' THEN RETURN new; END IF;$old$;b text;
BEGIN
 src:=pg_get_functiondef('bite_partner_stage_private.website_pending_menu_guard()'::regprocedure);
 IF (length(src)-length(replace(src,a,'')))/length(a)<>1 THEN RAISE EXCEPTION 'Pending menu guard anchor changed'; END IF;
 b:=a||$new$
 SELECT r.property_id INTO pid FROM public.bite_owner_restaurant_requests r
 WHERE r.restaurant_id=new.restaurant_id AND r.actor_id=auth.uid() AND r.kind='menu.save'
 AND r.transaction_id=txid_current() AND r.result IS NULL
 AND r.request_id::text=current_setting('bite.owner_restaurant_request',true);
 IF pid IS NOT NULL THEN
  PERFORM bite_partner_stage_private.website_operational_scope(pid,new.restaurant_id);
  IF TG_OP='UPDATE' AND new.restaurant_id IS DISTINCT FROM old.restaurant_id THEN
   RAISE EXCEPTION 'Restaurant scope is immutable' USING errcode='42501';
  END IF;
  IF TG_TABLE_NAME='menu_items' AND NOT EXISTS(SELECT 1 FROM public.menu_categories c WHERE c.id=(to_jsonb(new)->>'category_id')::uuid AND c.restaurant_id=new.restaurant_id) THEN
   RAISE EXCEPTION 'Menu category scope denied' USING errcode='42501';
  END IF;
  RETURN new;
 END IF;
 $new$;
 EXECUTE replace(src,a,b);
END $patch$;

CREATE FUNCTION bite_partner_stage_private.website_operational_owner_operations_command(p_property uuid,p_restaurant uuid,p_action text,p_payload jsonb,p_request uuid) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM bite_partner_stage_private.website_operational_write_scope(p_property,p_restaurant);

 IF p_action IS NULL OR p_action NOT IN
 ('expense_save','expense_delete','report_preset','cash_close','cash_reopen','legacy_cash_reopen',
  'supplier_save','purchase_save','purchase_receive','purchase_cancel','stock_save','stock_count','stock_waste',
  'recipe_save','recipe_use','recipe_retry','staff_save','staff_status','attendance_save','leave_save','leave_review','leave_cancel',
  'payroll_prepare','payroll_line','payroll_approve','payroll_recall','customer_save') THEN
  RAISE EXCEPTION 'Payment recording, financial correction, settlement and unsupported operations remain gated' USING errcode='42501';
 END IF;
 IF p_request IS NULL OR jsonb_typeof(p_payload) IS DISTINCT FROM 'object' OR octet_length(p_payload::text)>131072 THEN
  RAISE EXCEPTION 'Valid operation request and bounded details required' USING errcode='22023';
 END IF;
 IF p_restaurant IS NULL AND p_action NOT IN ('expense_save','expense_delete','report_preset','cash_close','cash_reopen','legacy_cash_reopen') THEN
  RAISE EXCEPTION 'Operation requires an approved linked outlet' USING errcode='42501';
 END IF;
 IF p_action='expense_save' AND (coalesce(p_payload->>'initialMethod','unpaid')<>'unpaid' OR nullif(p_payload->>'receiptPath','') IS NOT NULL
  OR (p_restaurant IS NULL AND (p_payload->>'workspace' IS DISTINCT FROM 'hotel' OR nullif(p_payload->>'supplierId','') IS NOT NULL))) THEN
  RAISE EXCEPTION 'Only unpaid scoped expenses; private receipt upload and payment recording remain gated' USING errcode='42501';
 END IF;
 -- Purchase creation must not synthesize a supplier payment. Canonical
 -- purchase saving is deferred receiving; no external transfer is permitted.
 IF p_action='purchase_save' AND (coalesce((p_payload->>'paid')::numeric,0)<>0 OR coalesce((p_payload->>'paidAmount')::numeric,0)<>0
  OR coalesce(p_payload->>'initialMethod','unpaid')<>'unpaid') THEN
  RAISE EXCEPTION 'Only unpaid purchase creation is available' USING errcode='42501';
 END IF;
 RETURN private.owner_operations_command(p_property,p_restaurant,p_action,p_payload,p_request);
END $fn$;
CREATE FUNCTION public.owner_operations_command(p_property uuid,p_restaurant uuid,p_action text,p_payload jsonb,p_request uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_owner_operations_command(p_property,p_restaurant,p_action,p_payload,p_request) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_owner_operations_workspace(p_property uuid,p_restaurant uuid,p_from date,p_to date,p_cash_day date DEFAULT NULL,p_attendance_day date DEFAULT NULL,p_month date DEFAULT NULL) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM bite_partner_stage_private.website_operational_scope(p_property,p_restaurant);

 RETURN private.owner_operations_workspace(p_property,p_restaurant,p_from,p_to,p_cash_day,p_attendance_day,p_month);
END $fn$;
CREATE FUNCTION public.owner_operations_workspace(p_property uuid,p_restaurant uuid,p_from date,p_to date,p_cash_day date DEFAULT NULL,p_attendance_day date DEFAULT NULL,p_month date DEFAULT NULL) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_owner_operations_workspace(p_property,p_restaurant,p_from,p_to,p_cash_day,p_attendance_day,p_month) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_owner_operations_request_status(p_property uuid,p_restaurant uuid,p_action text,p_request uuid) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM bite_partner_stage_private.website_operational_scope(p_property,p_restaurant);

 RETURN private.owner_operations_request_status(p_property,p_restaurant,p_action,p_request);
END $fn$;
CREATE FUNCTION public.owner_operations_request_status(p_property uuid,p_restaurant uuid,p_action text,p_request uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_owner_operations_request_status(p_property,p_restaurant,p_action,p_request) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_bite_owner_pos_quote_v1(p_restaurant_id uuid,p_property_id uuid,p_lines jsonb,p_service text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_restaurant_id IS NULL THEN RAISE EXCEPTION 'Approved outlet required' USING errcode='42501'; END IF;
 PERFORM bite_partner_stage_private.website_operational_write_scope(p_property_id,p_restaurant_id);
 RETURN private.bite_owner_pos_quote_v1(p_restaurant_id,p_property_id,p_lines,p_service);
END $fn$;
CREATE FUNCTION public.bite_owner_pos_quote_v1(p_restaurant_id uuid,p_property_id uuid,p_lines jsonb,p_service text) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_bite_owner_pos_quote_v1(p_restaurant_id,p_property_id,p_lines,p_service) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_bite_owner_pos_draft_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_restaurant_id IS NULL THEN RAISE EXCEPTION 'Approved outlet required' USING errcode='42501'; END IF;
 PERFORM bite_partner_stage_private.website_operational_write_scope(p_property_id,p_restaurant_id);
 RETURN private.bite_owner_pos_draft_v1(p_restaurant_id,p_property_id,p_request_id,p_action,p_payload);
END $fn$;
CREATE FUNCTION public.bite_owner_pos_draft_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_action text,p_payload jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_bite_owner_pos_draft_v1(p_restaurant_id,p_property_id,p_request_id,p_action,p_payload) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_bite_owner_menu_save_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_restaurant_id IS NULL THEN RAISE EXCEPTION 'Approved outlet required' USING errcode='42501'; END IF;
 PERFORM bite_partner_stage_private.website_operational_write_scope(p_property_id,p_restaurant_id);
 RETURN private.bite_owner_menu_save_v1(p_restaurant_id,p_property_id,p_request_id,p_payload);
END $fn$;
CREATE FUNCTION public.bite_owner_menu_save_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_bite_owner_menu_save_v1(p_restaurant_id,p_property_id,p_request_id,p_payload) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_bite_owner_addon_save_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_restaurant_id IS NULL THEN RAISE EXCEPTION 'Approved outlet required' USING errcode='42501'; END IF;
 PERFORM bite_partner_stage_private.website_operational_write_scope(p_property_id,p_restaurant_id);
 RETURN private.bite_owner_addon_save_v1(p_restaurant_id,p_property_id,p_request_id,p_payload);
END $fn$;
CREATE FUNCTION public.bite_owner_addon_save_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_bite_owner_addon_save_v1(p_restaurant_id,p_property_id,p_request_id,p_payload) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_bite_owner_table_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_restaurant_id IS NULL THEN RAISE EXCEPTION 'Approved outlet required' USING errcode='42501'; END IF;
 PERFORM bite_partner_stage_private.website_operational_write_scope(p_property_id,p_restaurant_id);
 RETURN private.bite_owner_table_v1(p_restaurant_id,p_property_id,p_request_id,p_payload);
END $fn$;
CREATE FUNCTION public.bite_owner_table_v1(p_restaurant_id uuid,p_property_id uuid,p_request_id uuid,p_payload jsonb) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_bite_owner_table_v1(p_restaurant_id,p_property_id,p_request_id,p_payload) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_owner_accounting_review(p_property uuid,p_restaurant uuid,p_from date,p_to date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM bite_partner_stage_private.website_operational_scope(p_property,p_restaurant);
 RETURN private.owner_accounting_review(p_property,p_restaurant,p_from,p_to);
END $fn$;
CREATE OR REPLACE FUNCTION public.owner_accounting_review(p_property uuid,p_restaurant uuid,p_from date,p_to date) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_owner_accounting_review(p_property,p_restaurant,p_from,p_to) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_owner_month_cash_integrity(p_property uuid,p_restaurant uuid,p_month date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM bite_partner_stage_private.website_operational_scope(p_property,p_restaurant);
 RETURN private.owner_month_cash_integrity(p_property,p_restaurant,p_month);
END $fn$;
CREATE OR REPLACE FUNCTION public.owner_month_cash_integrity(p_property uuid,p_restaurant uuid,p_month date) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_owner_month_cash_integrity(p_property,p_restaurant,p_month) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_owner_paid_payroll_review_v1(p_property uuid,p_restaurant uuid,p_closing uuid,p_gross_paise bigint,p_bonus_paise bigint,p_deduction_paise bigint) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 PERFORM bite_partner_stage_private.website_operational_scope(p_property,p_restaurant);
 RETURN private.owner_paid_payroll_review_v1(p_property,p_restaurant,p_closing,p_gross_paise,p_bonus_paise,p_deduction_paise);
END $fn$;
CREATE OR REPLACE FUNCTION public.owner_paid_payroll_review_v1(p_property uuid,p_restaurant uuid,p_closing uuid,p_gross_paise bigint,p_bonus_paise bigint,p_deduction_paise bigint) RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$ SELECT bite_partner_stage_private.website_operational_owner_paid_payroll_review_v1(p_property,p_restaurant,p_closing,p_gross_paise,p_bonus_paise,p_deduction_paise) $fn$;
CREATE FUNCTION bite_partner_stage_private.website_operational_restaurant_contract(p_restaurant_id uuid,p_property_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $fn$
BEGIN
 IF p_restaurant_id IS NULL THEN RAISE EXCEPTION 'Approved outlet required' USING errcode='42501'; END IF;
 PERFORM bite_partner_stage_private.website_operational_scope(p_property_id,p_restaurant_id);
 RETURN jsonb_build_object('version',1,'atomic_pos',false,'menu_channels',true,'draft_commands',true,
 'refund_review',false,'review_drafts',false,'order_preparation',false,'order_signals',false,'staged_owner_only',true);
END $fn$;
CREATE OR REPLACE FUNCTION public.bite_owner_restaurant_contract_v1(p_restaurant_id uuid,p_property_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $fn$
 SELECT bite_partner_stage_private.website_operational_restaurant_contract(p_restaurant_id,p_property_id)
$fn$;
REVOKE ALL ON FUNCTION public.owner_operations_command(uuid,uuid,text,jsonb,uuid),bite_partner_stage_private.website_operational_owner_operations_command(uuid,uuid,text,jsonb,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_operations_command(uuid,uuid,text,jsonb,uuid),bite_partner_stage_private.website_operational_owner_operations_command(uuid,uuid,text,jsonb,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.owner_operations_workspace(uuid,uuid,date,date,date,date,date),bite_partner_stage_private.website_operational_owner_operations_workspace(uuid,uuid,date,date,date,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_operations_workspace(uuid,uuid,date,date,date,date,date),bite_partner_stage_private.website_operational_owner_operations_workspace(uuid,uuid,date,date,date,date,date) TO authenticated;
REVOKE ALL ON FUNCTION public.owner_operations_request_status(uuid,uuid,text,uuid),bite_partner_stage_private.website_operational_owner_operations_request_status(uuid,uuid,text,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_operations_request_status(uuid,uuid,text,uuid),bite_partner_stage_private.website_operational_owner_operations_request_status(uuid,uuid,text,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text),bite_partner_stage_private.website_operational_bite_owner_pos_quote_v1(uuid,uuid,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text),bite_partner_stage_private.website_operational_bite_owner_pos_quote_v1(uuid,uuid,jsonb,text) TO authenticated;
REVOKE ALL ON FUNCTION public.bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb),bite_partner_stage_private.website_operational_bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb),bite_partner_stage_private.website_operational_bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb),bite_partner_stage_private.website_operational_bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb),bite_partner_stage_private.website_operational_bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb),bite_partner_stage_private.website_operational_bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb),bite_partner_stage_private.website_operational_bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.bite_owner_table_v1(uuid,uuid,uuid,jsonb),bite_partner_stage_private.website_operational_bite_owner_table_v1(uuid,uuid,uuid,jsonb) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_owner_table_v1(uuid,uuid,uuid,jsonb),bite_partner_stage_private.website_operational_bite_owner_table_v1(uuid,uuid,uuid,jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.owner_accounting_review(uuid,uuid,date,date),bite_partner_stage_private.website_operational_owner_accounting_review(uuid,uuid,date,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_accounting_review(uuid,uuid,date,date),bite_partner_stage_private.website_operational_owner_accounting_review(uuid,uuid,date,date) TO authenticated;
REVOKE ALL ON FUNCTION public.owner_month_cash_integrity(uuid,uuid,date),bite_partner_stage_private.website_operational_owner_month_cash_integrity(uuid,uuid,date) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_month_cash_integrity(uuid,uuid,date),bite_partner_stage_private.website_operational_owner_month_cash_integrity(uuid,uuid,date) TO authenticated;
REVOKE ALL ON FUNCTION public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint),bite_partner_stage_private.website_operational_owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint),bite_partner_stage_private.website_operational_owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint) TO authenticated;
REVOKE ALL ON FUNCTION public.bite_owner_restaurant_contract_v1(uuid,uuid),bite_partner_stage_private.website_operational_restaurant_contract(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.bite_owner_restaurant_contract_v1(uuid,uuid),bite_partner_stage_private.website_operational_restaurant_contract(uuid,uuid) TO authenticated;

-- Minimal read-only catalog/draft access for existing frontend; no direct write grants.
-- Existing pending menu and independent QA owner policies on existing catalog tables are unchanged.
CREATE POLICY website_operational_menu_category_read ON public.menu_categories FOR SELECT TO authenticated
 USING(bite_partner_stage_private.website_operational_read(restaurant_id,'menu'));
CREATE POLICY website_operational_menu_item_read ON public.menu_items FOR SELECT TO authenticated
 USING(bite_partner_stage_private.website_operational_read(restaurant_id,'menu'));
CREATE POLICY website_operational_table_read ON public.restaurant_tables FOR SELECT TO authenticated
 USING(bite_partner_stage_private.website_operational_read(restaurant_id,'table'));
DO $read$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['menu_option_groups','menu_option_choices','menu_item_option_groups'] LOOP
  EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC,anon,authenticated,service_role',t);
  EXECUTE format('CREATE POLICY website_operational_menu_read ON public.%I FOR SELECT TO authenticated USING(bite_partner_stage_private.website_operational_read(restaurant_id,''menu''))',t);
  EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
 END LOOP;
END $read$;
-- Previously locked draft table: replace legacy SELECT policies only, with a
-- strictly narrower confirmed-session + approved-outlet + original-creator boundary.
DROP POLICY "POS owner reads own drafts" ON public.restaurant_pos_drafts;
DROP POLICY bite_staff_read_boundary ON public.restaurant_pos_drafts;
DROP POLICY property_staff_draft_select ON public.restaurant_pos_drafts;
CREATE POLICY website_operational_own_draft_read ON public.restaurant_pos_drafts FOR SELECT TO authenticated
 USING(created_by=auth.uid() AND bite_partner_stage_private.website_operational_read(restaurant_id,'draft'));
REVOKE ALL ON public.restaurant_pos_drafts FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON public.restaurant_pos_drafts TO authenticated;

DO $post$
DECLARE f text;r text;t text;
BEGIN
 IF (SELECT order_digest FROM pg_temp.bite_operational_preserve_qa) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.orders o)
 OR (SELECT financial_digest FROM pg_temp.bite_operational_preserve_qa) IS DISTINCT FROM (SELECT md5(coalesce(string_agg(to_jsonb(o)::text,'|' ORDER BY o.id),'')) FROM public.order_financials o)
 OR (SELECT users FROM pg_temp.bite_operational_preserve_qa)<>(SELECT count(*) FROM auth.users)
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_property_outlets)
 OR EXISTS(SELECT 1 FROM public.bite_owner_restaurant_requests)
 OR EXISTS(SELECT 1 FROM private.owner_operation_requests)
 OR EXISTS(SELECT 1 FROM public.bite_owner_pos_issue_details)
 OR has_schema_privilege('authenticated','private','USAGE')
 OR (SELECT count(*) FROM pg_trigger WHERE NOT tgisinternal AND tgenabled='O' AND tgname IN('bite_owner_revision','bite_owner_option_touch'))<>5
 THEN RAISE EXCEPTION 'Operational staging preservation postcondition failed'; END IF;
 FOREACH f IN ARRAY ARRAY['public.owner_operations_command(uuid,uuid,text,jsonb,uuid)','public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)','public.owner_operations_request_status(uuid,uuid,text,uuid)','public.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text)','public.bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb)','public.bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb)','public.bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb)','public.bite_owner_table_v1(uuid,uuid,uuid,jsonb)','public.owner_accounting_review(uuid,uuid,date,date)','public.owner_month_cash_integrity(uuid,uuid,date)','public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint)','public.bite_owner_restaurant_contract_v1(uuid,uuid)']::text[] LOOP
  IF (SELECT prosecdef FROM pg_proc WHERE oid=f::regprocedure) OR NOT has_function_privilege('authenticated',f,'EXECUTE')
  OR has_function_privilege('anon',f,'EXECUTE') OR has_function_privilege('service_role',f,'EXECUTE') THEN RAISE EXCEPTION 'Incorrect public invoker grants: %',f; END IF;
 END LOOP;
 FOREACH f IN ARRAY ARRAY['private.owner_operations_command(uuid,uuid,text,jsonb,uuid)','private.owner_operations_workspace(uuid,uuid,date,date,date,date,date)','private.owner_operations_request_status(uuid,uuid,text,uuid)','private.bite_owner_pos_quote_v1(uuid,uuid,jsonb,text)','private.bite_owner_pos_draft_v1(uuid,uuid,uuid,text,jsonb)','private.bite_owner_menu_save_v1(uuid,uuid,uuid,jsonb)','private.bite_owner_addon_save_v1(uuid,uuid,uuid,jsonb)','private.bite_owner_table_v1(uuid,uuid,uuid,jsonb)','private.owner_accounting_review(uuid,uuid,date,date)','private.owner_month_cash_integrity(uuid,uuid,date)','private.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint)','public.bite_owner_pos_issue_v1(uuid,uuid,uuid,jsonb)','public.bite_owner_room_issue_v1(uuid,uuid,uuid,jsonb)','public.bite_owner_order_action_v1(uuid,uuid,uuid,text,jsonb)','public.bite_owner_adjust_preparation_v1(uuid,uuid,uuid,jsonb)','public.record_order_payment_reconciliation(uuid,numeric,numeric)','public.create_weekly_settlement_draft(uuid,date,date)']::text[] LOOP
  FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
   IF has_function_privilege(r,f,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected raw or held function execute: %',f; END IF;
  END LOOP;
 END LOOP;
 FOREACH t IN ARRAY ARRAY['public.menu_option_groups','public.menu_option_choices','public.menu_item_option_groups','public.restaurant_pos_drafts']::text[] LOOP
  IF NOT (SELECT relrowsecurity FROM pg_class WHERE oid=to_regclass(t))
  OR NOT has_table_privilege('authenticated',t,'SELECT')
  OR has_table_privilege('authenticated',t,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  OR has_any_column_privilege('authenticated',t,'INSERT,UPDATE,REFERENCES')
  OR has_table_privilege('anon',t,'SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'Unexpected read-only catalog permission: %',t; END IF;
 END LOOP;
END $post$;
-- Fresh denial verification on the new surface only. No account impersonation,
-- property, guest, order, money, employee, or other fixture is created.
SET LOCAL ROLE authenticated;
DO $deny$
BEGIN
 BEGIN
  PERFORM public.owner_operations_workspace(gen_random_uuid(),NULL,current_date,current_date,NULL,NULL,NULL);
  RAISE EXCEPTION 'Unverified operations caller unexpectedly allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
  PERFORM public.bite_owner_pos_quote_v1(gen_random_uuid(),gen_random_uuid(),'[]'::jsonb,'takeaway');
  RAISE EXCEPTION 'Unverified POS caller unexpectedly allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $deny$;
RESET ROLE;
NOTIFY pgrst,'reload schema';
COMMIT;
