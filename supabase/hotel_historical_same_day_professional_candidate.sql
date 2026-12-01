-- Isolated QA candidate: patch ONLY the existing historical_room action.
-- Do not apply to production without backup/recovery, exact deployed source review, and coordinated release.
-- Never replace the entire Hotel Command: later Cash Closing migrations patch other actions.
begin;
do $patch$
declare
  target regprocedure:=to_regprocedure('private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)');
  before_def text; after_def text; installed_def text;
  old_section constant text:=$old$elsif p_action='historical_room' then
  if not private.bite_can(p_property,'guest_register')then raise exception 'Guest register access required'using errcode='42501';end if;
  if coalesce((p_payload->>'guest_count')::integer,0)not between 1 and 200 then raise exception 'Enter original guest count';end if;
  a:=(p_payload->>'record_date')::date;z:=(p_payload->>'departure_date')::date;amount:=(p_payload->>'amount')::numeric;paid_amount:=(p_payload->>'received_amount')::numeric;
  if a is null or z is null or a<'2000-01-01' or a>=(now()at time zone p.timezone)::date or z<=a or z>(now()at time zone p.timezone)::date then raise exception 'Choose completed historical stay dates';end if;
  if amount is null or paid_amount is null or amount<0 or paid_amount<0 or paid_amount>amount or amount<>round(amount,2) or paid_amount<>round(paid_amount,2) then raise exception 'Enter original bill and received amounts';end if;
  if length(btrim(coalesce(p_payload->>'room_number','')))not between 1 and 60 or length(btrim(coalesce(p_payload->>'customer_name','')))not between 1 and 120 or length(reason)not between 3 and 500 then raise exception 'Original room, guest name and source note required';end if;
  if paid_amount>0 and (coalesce(p_payload->>'payment_method','')not in('Cash','UPI','Card','Bank Transfer','Other')or nullif(p_payload->>'received_date','')is null or (p_payload->>'received_date')::date<'2000-01-01' or (p_payload->>'received_date')::date>(now()at time zone p.timezone)::date)then raise exception 'Actual original receipt date and method required';end if;
  spec:=coalesce(p_payload->'guest_details','{}'::jsonb);
  if jsonb_typeof(spec)<>'object' or coalesce(spec->>'id_last4','')!~'^[a-zA-Z0-9]{0,4}$' then raise exception 'Keep only the masked ID last four characters';end if;
  select coalesce(jsonb_object_agg(k,left(coalesce(spec->>k,''),500)),'{}')into spec from unnest(array['original_serial','country','address','email','id_type','id_last4','arrived_from','next_destination','transport','vehicle_number','booking_reference','booking_source','male','female','children','arrival_time'])k;
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,customer_phone,room_number,guest_count,amount,received_amount,received_date,payment_method,guest_details,notes,created_by)
  values(p_request,'room',p_property,a,z,btrim(p_payload->>'customer_name'),left(coalesce(p_payload->>'customer_phone',''),24),btrim(p_payload->>'room_number'),(p_payload->>'guest_count')::integer,amount,paid_amount,case when paid_amount>0 then (p_payload->>'received_date')::date end,case when paid_amount>0 then p_payload->>'payment_method' end,spec,reason,actor)returning id into entity;
  result:=jsonb_build_object('id',entity,'record_type','historical_register_only','confirmed',true);after_value:=result;
 $old$;
  new_section constant text:=$new$elsif p_action='historical_room' then
  if not private.bite_can(p_property,'guest_register')then raise exception 'Guest register access required'using errcode='42501';end if;
  if coalesce((p_payload->>'guest_count')::integer,0)not between 1 and 200 then raise exception 'Enter original guest count';end if;
  a:=(p_payload->>'record_date')::date;z:=(p_payload->>'departure_date')::date;amount:=(p_payload->>'amount')::numeric;paid_amount:=(p_payload->>'received_amount')::numeric;
  if a is null or z is null or a<'2000-01-01' or a>=(now()at time zone p.timezone)::date or z<a or z>(now()at time zone p.timezone)::date then raise exception 'Choose completed historical stay dates';end if;
  if amount is null or paid_amount is null or amount<0 or paid_amount<0 or paid_amount>amount or amount<>round(amount,2) or paid_amount<>round(paid_amount,2) then raise exception 'Enter original bill and received amounts';end if;
  if length(btrim(coalesce(p_payload->>'room_number','')))not between 1 and 60 or length(btrim(coalesce(p_payload->>'customer_name','')))not between 1 and 120 or length(reason)not between 3 and 500 then raise exception 'Original room, guest name and source note required';end if;
  if paid_amount>0 and (coalesce(p_payload->>'payment_method','')not in('Cash','UPI','Card','Bank Transfer','Other')or nullif(p_payload->>'received_date','')is null or (p_payload->>'received_date')::date<'2000-01-01' or (p_payload->>'received_date')::date>(now()at time zone p.timezone)::date)then raise exception 'Actual original receipt date and method required';end if;
  spec:=coalesce(p_payload->'guest_details','{}'::jsonb);
  if jsonb_typeof(spec)<>'object' or coalesce(spec->>'id_last4','')!~'^[a-zA-Z0-9]{0,4}$' then raise exception 'Keep only the masked ID last four characters';end if;
  if (coalesce(spec->>'arrival_time','')<>'' and (spec->>'arrival_time')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$') or
     (coalesce(spec->>'departure_time','')<>'' and (spec->>'departure_time')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$') then
   raise exception 'Enter original times in HH:MM format';
  end if;
  if a=z and (coalesce(spec->>'arrival_time','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' or
     coalesce(spec->>'departure_time','')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$' or
     (spec->>'arrival_time')>=(spec->>'departure_time')) then
   raise exception 'Same-day historical stay requires actual arrival and later departure times';
  end if;
  select coalesce(jsonb_object_agg(k,left(coalesce(spec->>k,''),500)),'{}')into spec from unnest(array['original_serial','country','address','email','id_type','id_last4','arrived_from','next_destination','transport','vehicle_number','booking_reference','booking_source','male','female','children','arrival_time','departure_time'])k;
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,customer_phone,room_number,guest_count,amount,received_amount,received_date,payment_method,guest_details,notes,created_by)
  values(p_request,'room',p_property,a,z,btrim(p_payload->>'customer_name'),left(coalesce(p_payload->>'customer_phone',''),24),btrim(p_payload->>'room_number'),(p_payload->>'guest_count')::integer,amount,paid_amount,case when paid_amount>0 then (p_payload->>'received_date')::date end,case when paid_amount>0 then p_payload->>'payment_method' end,spec,reason,actor)returning id into entity;
  result:=jsonb_build_object('id',entity,'record_type','historical_register_only','confirmed',true);after_value:=result;
 $new$;
  hits integer;
begin
  if target is null then raise exception 'Reviewed Hotel Command is missing';end if;
  select pg_get_functiondef(target) into before_def;
  if before_def is null then raise exception 'Reviewed Hotel Command source unavailable';end if;
  hits:=(length(before_def)-length(replace(before_def,old_section,'')))/length(old_section);
  if hits<>1 then
    raise exception 'Historical action does not match the reviewed source exactly; do not replace the Hotel Command';
  end if;
  if position(new_section in before_def)>0 then raise exception 'Historical action already patched';end if;
  after_def:=replace(before_def,old_section,new_section);
  if replace(after_def,new_section,old_section) is distinct from before_def then
    raise exception 'Unrelated Hotel Command source would change';
  end if;
  execute after_def;
  select pg_get_functiondef(target) into installed_def;
  if installed_def is distinct from after_def then raise exception 'Installed Hotel Command source did not match the reviewed patch';end if;
end
$patch$;
commit;
