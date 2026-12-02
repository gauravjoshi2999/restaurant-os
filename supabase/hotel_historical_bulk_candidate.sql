-- P0 candidate only. Isolated QA; do not apply to production before release gates.
-- Historical room snapshots only, never current stays, folios, cash, tax or inventory.
begin;
create unique index if not exists bite_history_room_import_ref_uidx
 on public.bite_owner_historical_entries(property_id,lower(btrim(guest_details->>'import_source')),lower(btrim(guest_details->>'import_ref')))
 where entry_kind='room' and guest_details ? 'import_source' and guest_details ? 'import_ref';
-- A batch line must identify exactly one stored row even if another writer supplies a different original reference.
create unique index if not exists bite_history_room_batch_line_uidx
 on public.bite_owner_historical_entries(property_id,(guest_details->>'import_batch'),(guest_details->>'import_line'))
 where entry_kind='room' and guest_details ? 'import_batch' and guest_details ? 'import_line';

create or replace function public.bite_historical_room_bulk_import(
 p_property uuid,p_batch uuid,p_source text,p_rows jsonb,p_confirm boolean
) returns jsonb
language plpgsql security invoker set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); today date:=(now() at time zone 'Asia/Kolkata')::date;
 source_key text:=lower(btrim(coalesce(p_source,'')));
 n integer; existing_count integer; i integer:=0;
 r jsonb; normalized jsonb:='[]'::jsonb; details jsonb;
 original_ref text; ref_key text; refs text[]:='{}';
 a date; d date; rd date; atime text; dtime text;
 guest_name text; room_name text; people integer; billed numeric; received numeric; method text;
 total_billed numeric:=0; total_received numeric:=0;
 stored public.bite_owner_historical_entries%rowtype;
begin
 if actor is null or p_property is null or not exists(
  select 1 from public.bite_property_members m where m.property_id=p_property and m.user_id=actor and m.active and m.role='owner'
 ) then raise exception 'Historical import requires current property owner access' using errcode='42501';end if;
 if not coalesce(private.bite_can(p_property,'reservations'),false)
    or not coalesce(private.bite_can(p_property,'hotel_rooms'),false) then
  raise exception 'Historical import requires complete hotel stay and room review access' using errcode='42501';end if;
 if p_confirm is distinct from true or p_batch is null then raise exception 'Review and confirm this import batch first' using errcode='22023';end if;
 if source_key !~ '^[a-z0-9][a-z0-9_-]{0,59}$' then raise exception 'Use a stable source key of 1-60 letters, numbers, underscores or hyphens' using errcode='22023';end if;
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Choose valid historical rows' using errcode='22023';end if;
 n:=jsonb_array_length(p_rows);
 if n<1 or n>100 or octet_length(p_rows::text)>300000 then raise exception 'Choose 1-100 rows (max 300 KB) per reviewed batch' using errcode='22023';end if;

 -- Validate and normalize every row before taking write locks. No default money/date guesses.
 for r in select value from jsonb_array_elements(p_rows) loop
  i:=i+1;
  if jsonb_typeof(r) is distinct from 'object' or
     (r - array['source_ref','arrival_date','departure_date','arrival_time','departure_time','room_number','guest_name','guest_count','bill_amount','received_amount','received_date','payment_method']) <> '{}'::jsonb
   then raise exception 'Unexpected fields at import row %',i using errcode='22023';end if;
  original_ref:=btrim(coalesce(r->>'source_ref',''));ref_key:=lower(original_ref);
  room_name:=btrim(coalesce(r->>'room_number',''));guest_name:=btrim(coalesce(r->>'guest_name',''));
  if length(original_ref) not between 1 and 120 or length(room_name) not between 1 and 60 or length(guest_name) not between 1 and 120 or ref_key=any(refs)
   then raise exception 'Missing, oversized or duplicate reference/guest/room at import row %',i using errcode='22023';end if;
  refs:=array_append(refs,ref_key);
  if coalesce(r->>'arrival_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(r->>'departure_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
   then raise exception 'Use original ISO stay dates at import row %',i using errcode='22023';end if;
  a:=(r->>'arrival_date')::date;d:=(r->>'departure_date')::date;
  if a<'2000-01-01'::date or a>=today or d<a or d>today then
   raise exception 'Only completed past stays are supported (row %)',i using errcode='22023';end if;
  atime:=btrim(coalesce(r->>'arrival_time',''));dtime:=btrim(coalesce(r->>'departure_time',''));
  if (atime<>'' and atime !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') or (dtime<>'' and dtime !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') then
   raise exception 'Invalid original time at import row %',i using errcode='22023';end if;
  if a=d then
   if (public.bite_historical_room_bulk_ready(p_property)->>'same_day') is distinct from 'true' then raise exception 'Same-day import requires the timed historical guard' using errcode='22023';end if;
   if atime !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or dtime !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or dtime<=atime then raise exception 'Same-day stay requires actual arrival and later departure times at row %',i using errcode='22023';end if;
  end if;
  if coalesce(r->>'guest_count','') !~ '^[0-9]{1,3}$' then raise exception 'Original guest count required at row %',i using errcode='22023';end if;
  people:=(r->>'guest_count')::integer;
  if people not between 1 and 200 then raise exception 'Guest count out of range at row %',i using errcode='22023';end if;
  if coalesce(r->>'bill_amount','') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' or coalesce(r->>'received_amount','') !~ '^[0-9]{1,10}(\.[0-9]{1,2})?$' then
   raise exception 'Enter original amounts (explicit 0 where genuinely zero) at row %',i using errcode='22023';end if;
  billed:=(r->>'bill_amount')::numeric;received:=(r->>'received_amount')::numeric;
  if received>billed then raise exception 'Received amount exceeds original bill at row %',i using errcode='22023';end if;
  method:=nullif(btrim(coalesce(r->>'payment_method','')),'');rd:=null;
  if received>0 then
   if coalesce(r->>'received_date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or coalesce(method,'') not in('Cash','UPI','Card','Bank Transfer','Other') then
    raise exception 'Original receipt date and method required at row %',i using errcode='22023';end if;
   rd:=(r->>'received_date')::date;
   if rd<'2000-01-01'::date or rd>today then raise exception 'Invalid original receipt date at row %',i using errcode='22023';end if;
  elsif nullif(btrim(coalesce(r->>'received_date','')),'') is not null or method is not null then
   raise exception 'Unpaid rows must have no receipt date or method (row %)',i using errcode='22023';
  end if;
  details:=jsonb_build_object('original_serial',original_ref,'import_source',source_key,'import_ref',original_ref,'import_batch',p_batch::text,'import_line',i,'arrival_time',atime,'departure_time',dtime);
  normalized:=normalized||jsonb_build_array(jsonb_build_object('record_date',a,'departure_date',d,'room_number',room_name,'customer_name',guest_name,'guest_count',people,'amount',billed,'received_amount',received,'received_date',rd,'payment_method',method,'guest_details',details));
  total_billed:=total_billed+billed;total_received:=total_received+received;
 end loop;

 -- Serialize bulk calls per property; row insert trigger also locks and checks individual room histories.
 perform pg_advisory_xact_lock(hashtextextended('bite-history-bulk:'||p_property::text,0));
 if not exists(select 1 from public.bite_property_members m where m.property_id=p_property and m.user_id=actor and m.active and m.role='owner') or not coalesce(private.bite_can(p_property,'reservations'),false) or not coalesce(private.bite_can(p_property,'hotel_rooms'),false) then raise exception 'Historical import permission changed' using errcode='42501';end if;
 select count(*) into existing_count from public.bite_owner_historical_entries h
  where h.property_id=p_property and h.entry_kind='room' and h.guest_details->>'import_batch'=p_batch::text;
 if existing_count>0 and existing_count<>n then raise exception 'Batch ID already used for different rows' using errcode='22023';end if;
 for r in select value from jsonb_array_elements(normalized) order by lower(value->>'room_number'),value->>'record_date',value->'guest_details'->>'import_ref' loop
  details:=r->'guest_details';
  a:=(r->>'record_date')::date;d:=(r->>'departure_date')::date;rd:=(r->>'received_date')::date;
  room_name:=r->>'room_number';guest_name:=r->>'customer_name';people:=(r->>'guest_count')::integer;
  billed:=(r->>'amount')::numeric;received:=(r->>'received_amount')::numeric;method:=r->>'payment_method';
  if existing_count>0 then
   select * into stored from public.bite_owner_historical_entries h where h.entry_kind='room' and h.property_id=p_property
    and h.guest_details->>'import_batch'=p_batch::text and h.guest_details->>'import_line'=details->>'import_line';
   if not found or stored.created_by is distinct from actor or stored.guest_details is distinct from details or
    stored.record_date is distinct from a or stored.departure_date is distinct from d or stored.room_number is distinct from room_name or
    stored.customer_name is distinct from guest_name or stored.guest_count is distinct from people or stored.amount is distinct from billed or
    stored.received_amount is distinct from received or stored.received_date is distinct from rd or stored.payment_method is distinct from method
    then raise exception 'Batch ID already used for different details' using errcode='22023';end if;
   continue;
  end if;
  -- Existing canonical stays are a separate source; historical copies must never duplicate
  -- an already-recorded stay. Use an inclusive date boundary for conservative review,
  -- including canceled records whose original financial history may still exist.
  if exists(
   select 1 from public.bite_stays s
   join public.bite_rooms rm on rm.id=s.room_id and rm.property_id=s.property_id
   where s.property_id=p_property and lower(btrim(rm.number))=lower(btrim(room_name))
     and s.arrival<=d and s.departure>=a
  ) then raise exception 'H15_CANONICAL_STAY_CONFLICT: Review the existing hotel stay before import' using errcode='P0001';end if;
  -- Old manual serials may have no source namespace. Conservative block pending original-register review.
  if exists(select 1 from public.bite_owner_historical_entries h where h.entry_kind='room' and h.property_id=p_property
    and lower(btrim(coalesce(h.guest_details->>'original_serial','')))=lower(details->>'original_serial'))
   then raise exception 'Possible existing original register reference; review before import' using errcode='23505';end if;
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,room_number,customer_name,guest_count,amount,received_amount,received_date,payment_method,guest_details,notes,created_by)
   values(gen_random_uuid(),'room',p_property,a,d,room_name,guest_name,people,billed,received,rd,method,details,'Verified-source historical batch snapshot only',actor);
 end loop;
 return jsonb_build_object('batch_id',p_batch,'record_type','historical_register_only','count',n,'billed',total_billed,'written_received',total_received,'replayed',existing_count>0);
end
$fn$;
revoke all on function public.bite_historical_room_bulk_import(uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.bite_historical_room_bulk_import(uuid,uuid,text,jsonb,boolean) to authenticated;

-- A read-only capability probe for the existing Settings preview. No rows or personal details returned.
create or replace function public.bite_historical_room_bulk_ready(p_property uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $fn$
begin
 if auth.uid() is null or p_property is null or not exists(
  select 1 from public.bite_property_members m where m.property_id=p_property and m.user_id=auth.uid() and m.active and m.role='owner'
 ) or not coalesce(private.bite_can(p_property,'reservations'),false)
   or not coalesce(private.bite_can(p_property,'hotel_rooms'),false) then
  raise exception 'Historical import requires owner and hotel register access' using errcode='42501';
 end if;
 return jsonb_build_object('version',1,'property_id',p_property,'ready',true,'register_only',true,'max_rows',100,'same_day',
  exists(select 1 from pg_catalog.pg_constraint c
    where c.conrelid='public.bite_owner_historical_entries'::regclass and c.conname='bite_historical_scope'
      and pg_catalog.pg_get_constraintdef(c.oid) like '%departure_time%' and pg_catalog.pg_get_constraintdef(c.oid) like '%arrival_time%')
  and exists(select 1 from pg_catalog.pg_trigger t join pg_catalog.pg_proc f on f.oid=t.tgfoid
    where t.tgrelid='public.bite_owner_historical_entries'::regclass and not t.tgisinternal and t.tgenabled in ('O','A')
      and f.oid=to_regprocedure('public.bite_historical_room_overlap_guard()')
      and pg_catalog.pg_get_functiondef(f.oid) like '%Two explicitly timed same-day records%'));
end
$fn$;
revoke all on function public.bite_historical_room_bulk_ready(uuid) from public,anon,authenticated;
grant execute on function public.bite_historical_room_bulk_ready(uuid) to authenticated;
commit;
