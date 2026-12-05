-- Isolated candidate, NOT a production migration.
-- Import only original itemized, register-only POS snapshots. No live order, receipt, tax, or stock posting.
begin;
create unique index if not exists bite_history_pos_import_ref_uidx
 on public.bite_owner_historical_entries(restaurant_id,lower(btrim(guest_details->>'pos_import_ref')))
 where entry_kind='pos' and guest_details ? 'pos_import_ref';
create unique index if not exists bite_history_pos_batch_line_uidx
 on public.bite_owner_historical_entries(restaurant_id,(guest_details->>'pos_import_batch'),(guest_details->>'pos_import_line'))
 where entry_kind='pos' and guest_details ? 'pos_import_batch' and guest_details ? 'pos_import_line';

create or replace function public.bite_historical_pos_bulk_ready(p_restaurant uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
begin
 if auth.uid() is null or p_restaurant is null or not exists(
  select 1 from public.restaurant_members m where m.restaurant_id=p_restaurant and m.user_id=auth.uid() and m.role='owner'
 ) then raise exception 'Current restaurant owner required' using errcode='42501';end if;
 return jsonb_build_object('version',1,'restaurant_id',p_restaurant,'ready',true,'register_only',true,'max_rows',100,'itemized',true);
end
$fn$;
revoke all on function public.bite_historical_pos_bulk_ready(uuid) from public,anon,authenticated;
grant execute on function public.bite_historical_pos_bulk_ready(uuid) to authenticated;

create or replace function public.bite_historical_pos_bulk_import(
 p_restaurant uuid,p_batch uuid,p_source text,p_rows jsonb,p_confirm boolean
) returns jsonb language plpgsql security invoker set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Kolkata')::date;
 source_key text:=lower(btrim(coalesce(p_source,'')));
 n integer; existing_count integer; i integer:=0;
 r jsonb; it jsonb; normalized jsonb:='[]'::jsonb; details jsonb; item_list jsonb;
 original_ref text; refs text[]:='{}'; customer text; visit text; people integer;
 bd date; rd date; billed numeric; received numeric; method text; qty integer; price numeric; sum_items numeric;
 total_billed numeric:=0;total_received numeric:=0;
 stored public.bite_owner_historical_entries%rowtype;
begin
 perform public.bite_historical_pos_bulk_ready(p_restaurant);
 if p_confirm is distinct from true or p_batch is null or source_key!~'^[a-z0-9][a-z0-9_-]{0,59}$' then
  raise exception 'Confirm the reviewed batch and original source key' using errcode='22023';end if;
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Choose original itemized bills' using errcode='22023';end if;
 n:=jsonb_array_length(p_rows);
 if n not between 1 and 100 or octet_length(p_rows::text)>300000 then raise exception 'Choose 1-100 bills (max 300 KB)' using errcode='22023';end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  i:=i+1;
  if jsonb_typeof(r) is distinct from 'object' or (r-array['source_ref','bill_date','customer_name','visit_type','guest_count','bill_amount','received_amount','received_date','payment_method','items'])<>'{}'::jsonb
  then raise exception 'Unexpected bill fields at row %',i using errcode='22023';end if;
  original_ref:=btrim(coalesce(r->>'source_ref',''));customer:=btrim(coalesce(r->>'customer_name',''));visit:=r->>'visit_type';
  if original_ref!~'^[A-Za-z0-9][A-Za-z0-9._/# -]{0,119}$' or lower(original_ref)=any(refs) or length(customer) not between 1 and 120 or coalesce(visit,'') not in('dine_in','takeaway')
   then raise exception 'Invalid or duplicate original reference, customer or visit type at row %',i using errcode='22023';end if;
  refs:=array_append(refs,lower(original_ref));people:=null;
  if visit='dine_in' then
   if coalesce(r->>'guest_count','')!~'^[0-9]{1,3}$' then raise exception 'Original dine-in guest count required' using errcode='22023';end if;
   people:=(r->>'guest_count')::integer;
   if people not between 1 and 200 then raise exception 'Invalid original guest count' using errcode='22023';end if;
  elsif r->>'guest_count' is not null then raise exception 'Takeaway must leave guest count blank' using errcode='22023';end if;
  if coalesce(r->>'bill_date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Original ISO bill date required' using errcode='22023';end if;
  bd:=(r->>'bill_date')::date;
  if bd<'2000-01-01'::date or bd>=today then raise exception 'Original bill date must be before today' using errcode='22023';end if;
  if coalesce(r->>'bill_amount','')!~'^[0-9]{1,10}(\.[0-9]{1,2})?$' or coalesce(r->>'received_amount','')!~'^[0-9]{1,10}(\.[0-9]{1,2})?$' then
   raise exception 'Original amounts must have at most two decimals' using errcode='22023';end if;
  billed:=(r->>'bill_amount')::numeric;received:=(r->>'received_amount')::numeric;
  if received>billed then raise exception 'Received exceeds original bill' using errcode='22023';end if;
  method:=nullif(btrim(coalesce(r->>'payment_method','')),'');rd:=null;
  if received>0 then
   if coalesce(r->>'received_date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(method,'') not in('Cash','UPI','Card','Bank Transfer','Other')
   then raise exception 'Actual receipt date and method required' using errcode='22023';end if;
   rd:=(r->>'received_date')::date;
   if rd<'2000-01-01'::date or rd>today then raise exception 'Invalid original receipt date' using errcode='22023';end if;
  elsif nullif(btrim(coalesce(r->>'received_date','')),'') is not null or method is not null then
   raise exception 'Unpaid bill must leave receipt details blank' using errcode='22023';end if;
  if jsonb_typeof(r->'items') is distinct from 'array' then raise exception 'Actual original items required' using errcode='22023';end if;
  if jsonb_array_length(r->'items') not between 1 and 150 then raise exception 'Choose 1-150 original items per bill' using errcode='22023';end if;
  sum_items:=0;item_list:='[]'::jsonb;
  for it in select value from jsonb_array_elements(r->'items') loop
   if jsonb_typeof(it) is distinct from 'object' or (it-array['name','quantity','unit_price'])<>'{}'::jsonb
    or length(btrim(coalesce(it->>'name',''))) not between 1 and 120
    or coalesce(it->>'quantity','')!~'^[0-9]{1,5}$' or coalesce(it->>'unit_price','')!~'^[0-9]{1,10}(\.[0-9]{1,2})?$'
   then raise exception 'Invalid original item name, quantity or price' using errcode='22023';end if;
   qty:=(it->>'quantity')::integer;price:=(it->>'unit_price')::numeric;
   if qty not between 1 and 10000 then raise exception 'Whole item quantity must be 1-10000' using errcode='22023';end if;
   sum_items:=sum_items+qty*price;
   item_list:=item_list||jsonb_build_array(jsonb_build_object('name',btrim(it->>'name'),'quantity',qty,'unit_price',price));
  end loop;
  if sum_items<>billed or octet_length(item_list::text)>25000 then raise exception 'Original item total differs from bill or exceeds size limit; no synthetic adjustment is allowed' using errcode='22023';end if;
  details:=jsonb_build_object('pos_import_ref',original_ref,'pos_import_source',source_key,'pos_import_batch',p_batch::text,'pos_import_line',i);
  normalized:=normalized||jsonb_build_array(jsonb_build_object('record_date',bd,'customer_name',customer,'visit_type',visit,'guest_count',people,'amount',billed,'received_amount',received,'received_date',rd,'payment_method',method,'items',item_list,'guest_details',details));
  total_billed:=total_billed+billed;total_received:=total_received+received;
 end loop;
 perform pg_advisory_xact_lock(hashtextextended('bite-pos-history-bulk:'||p_restaurant::text,0));
 -- Recheck permission after the lock; ordinary INSERT RLS still applies.
 perform public.bite_historical_pos_bulk_ready(p_restaurant);
 select count(*) into existing_count from public.bite_owner_historical_entries h
  where h.restaurant_id=p_restaurant and h.entry_kind='pos' and h.guest_details->>'pos_import_batch'=p_batch::text;
 if existing_count>0 and existing_count<>n then raise exception 'Batch ID already used for different rows' using errcode='22023';end if;
 -- Check all rows against pre-existing records before any insertion, so legitimately distinct
 -- original references with equal amount/date in a single file are not mistaken for duplicates.
 for r in select value from jsonb_array_elements(normalized) loop
  details:=r->'guest_details';bd:=(r->>'record_date')::date;billed:=(r->>'amount')::numeric;
  if existing_count>0 then
   select * into stored from public.bite_owner_historical_entries h where h.restaurant_id=p_restaurant and h.entry_kind='pos'
    and h.guest_details->>'pos_import_batch'=p_batch::text and h.guest_details->>'pos_import_line'=details->>'pos_import_line';
   if not found or stored.created_by is distinct from actor or stored.guest_details is distinct from details
    or stored.record_date is distinct from bd or stored.customer_name is distinct from r->>'customer_name'
    or stored.visit_type is distinct from r->>'visit_type' or stored.guest_count is distinct from (r->>'guest_count')::integer
    or stored.amount is distinct from billed or stored.received_amount is distinct from (r->>'received_amount')::numeric
    or stored.received_date is distinct from (r->>'received_date')::date or stored.payment_method is distinct from r->>'payment_method'
    or stored.items is distinct from r->'items' then raise exception 'Batch ID already used for different details' using errcode='22023';end if;
   continue;
  end if;
  if exists(select 1 from public.bite_owner_historical_entries h where h.restaurant_id=p_restaurant and h.entry_kind='pos'
   and (lower(btrim(coalesce(h.guest_details->>'pos_import_ref','')))=lower(details->>'pos_import_ref')
    or (not(h.guest_details?'pos_import_ref') and h.record_date=bd and h.amount=billed)))
   then raise exception 'HISTORICAL_POS_CONFLICT: Existing original reference or ambiguous legacy bill' using errcode='23505';end if;
  if exists(select 1 from public.orders o where o.restaurant_id=p_restaurant and not o.is_demo
   and (lower(btrim(o.order_code))=lower(details->>'pos_import_ref')
    or (o.channel like 'POS - %' and o.amount=billed and
        ((o.order_date at time zone 'Asia/Kolkata')::date=bd or ((o.order_date at time zone 'Asia/Kolkata')-interval '11 hours')::date=bd))))
   then raise exception 'CANONICAL_POS_CONFLICT: Review existing live POS records before import' using errcode='23505';end if;
 end loop;
 if existing_count=0 then
  for r in select value from jsonb_array_elements(normalized) loop
   insert into public.bite_owner_historical_entries(request_id,entry_kind,restaurant_id,record_date,customer_name,visit_type,guest_count,amount,received_amount,received_date,payment_method,items,guest_details,notes,created_by)
    values(gen_random_uuid(),'pos',p_restaurant,(r->>'record_date')::date,r->>'customer_name',r->>'visit_type',(r->>'guest_count')::integer,(r->>'amount')::numeric,(r->>'received_amount')::numeric,(r->>'received_date')::date,r->>'payment_method',r->'items',r->'guest_details','Original itemized historical POS snapshot only; no live financial posting',actor);
  end loop;
 end if;
 return jsonb_build_object('batch_id',p_batch,'record_type','historical_register_only','count',n,'billed',total_billed,'written_received',total_received,'replayed',existing_count>0);
end
$fn$;
revoke all on function public.bite_historical_pos_bulk_import(uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.bite_historical_pos_bulk_import(uuid,uuid,text,jsonb,boolean) to authenticated;
commit;
