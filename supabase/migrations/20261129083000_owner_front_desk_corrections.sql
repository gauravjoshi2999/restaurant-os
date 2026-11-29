-- Audited correction/cancellation of a single hotel stay. No guest, folio or
-- source payment is deleted. The property lock matches existing hotel writes.
create function private.bite_front_desk_command(
 p_property uuid, p_action text, p_payload jsonb, p_request uuid
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 actor uuid:=auth.uid();
 property public.bite_properties;
 stay public.bite_stays;
 folio public.bite_folios;
 prior public.bite_property_commands;
 reason text:=btrim(coalesce(p_payload->>'reason',''));
 guest_details jsonb:=p_payload->'guest';
 previous jsonb;
 result jsonb;
 business_day date;
begin
 if actor is null or p_request is null or coalesce(jsonb_typeof(p_payload),'')<>'object'
 or p_action is null or p_action not in ('correct_guest','cancel_checkin') then
  raise exception 'Invalid front desk request' using errcode='22023';
 end if;

 select * into property from public.bite_properties where id=p_property for update;
 if not found or not private.bite_can(p_property,'guest_register')
 or (p_action='correct_guest' and not private.bite_staff_can(p_property,'guest_entry'))
 or (p_action='cancel_checkin' and (
  private.bite_property_role(p_property) not in ('owner','manager')
  or not private.bite_staff_can(p_property,'stay_manage')
  or not private.bite_can(p_property,'folios')
 )) then
  raise exception 'Front desk action is unavailable for this account' using errcode='42501';
 end if;

 select * into prior from public.bite_property_commands where property_id=p_property and request_id=p_request;
 if found then
  if prior.created_by is distinct from actor or prior.action<>'front_desk_'||p_action or prior.payload<>p_payload then
   raise exception 'Request ID already used for different details';
  end if;
  return prior.result;
 end if;

 if length(reason) not between 3 and 250 then raise exception 'Enter a correction reason (3–250 characters)'; end if;
 select * into stay from public.bite_stays where property_id=p_property and id=(p_payload->>'id')::uuid for update;
 if not found then raise exception 'Stay is unavailable' using errcode='P0002'; end if;

 if p_action='correct_guest' then
  previous:=coalesce(stay.registration->'guest_snapshot','null'::jsonb);
  if not (p_payload ? 'expected_snapshot') or p_payload->'expected_snapshot' is distinct from previous then
   raise exception 'Guest details changed. Reopen the current register record.';
  end if;
  if coalesce(jsonb_typeof(guest_details),'')<>'object' or exists(
   select 1 from jsonb_each(guest_details) as detail(key,value)
   where key not in ('full_name','phone','address','country','email','id_type','id_last4') or jsonb_typeof(value)<>'string'
  ) or not guest_details ?& array['full_name','phone','address','country','email','id_type','id_last4']
  or coalesce(length(btrim(guest_details->>'full_name')),0) not between 1 and 120
  or coalesce(btrim(guest_details->>'phone'),'') !~ '^[+0-9][0-9 ()-]{6,19}$'
  or coalesce(length(btrim(guest_details->>'country')),0) not between 1 and 60
  or length(guest_details->>'address')>500 or length(guest_details->>'email')>120
  or length(guest_details->>'id_type')>40 or length(guest_details->>'id_last4')>4 then
   raise exception 'Enter valid guest details' using errcode='22023';
  end if;
  update public.bite_stays
  set registration=coalesce(registration,'{}'::jsonb)||jsonb_build_object('guest_snapshot',guest_details)
  where id=stay.id;
  result:=jsonb_build_object('id',stay.id,'confirmed',true);
 else
  business_day:=(now() at time zone property.timezone)::date;
  if stay.status<>'in_house' or (stay.checked_in_at at time zone property.timezone)::date is distinct from business_day then
   raise exception 'Only a check-in made today can be cancelled here. Use early checkout for a stay that has started.';
  end if;
  if stay.booking_source='external_booking' then
   raise exception 'Review the platform booking and settlement before using early checkout.';
  end if;
  if exists(select 1 from public.bite_property_shift_closings
   where property_id=p_property and shift_date=business_day and locked) then
   raise exception 'This business day is locked. Review the stay with accounts.';
  end if;
  select * into folio from public.bite_folios where property_id=p_property and stay_id=stay.id for update;
  if not found or folio.status<>'open' or folio.invoice_number is not null or folio.invoice_snapshot is not null then
   raise exception 'Open, unissued guest bill required';
  end if;
  if exists(select 1 from public.bite_folio_entries
   where property_id=p_property and folio_id=folio.id and
    (status<>'confirmed' or category<>'room' or kind not in ('charge','reversal') or source_order_id is not null))
  or exists(select 1 from public.bite_folio_refund_requests where property_id=p_property and folio_id=folio.id)
  or exists(select 1 from public.bite_service_tasks where property_id=p_property and stay_id=stay.id and kind='room_service') then
   raise exception 'This stay has bill activity. Review charges, payments and deposits under Guest Bill and use early checkout.';
  end if;

  insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,tax_rate,reversal_of,created_by)
  select p_property,folio.id,'reversal','room','Cancelled check-in',e.amount,e.tax_amount,e.tax_rate,e.id,actor
  from public.bite_folio_entries e
  where e.property_id=p_property and e.folio_id=folio.id and e.kind='charge'
   and not exists(select 1 from public.bite_folio_entries reversal where reversal.reversal_of=e.id);

  if (private.bite_folio_totals(folio.id)->>'balance')::numeric<>0 then
   raise exception 'Guest bill needs review before cancellation';
  end if;
  update public.bite_folios set status='settled',settled_at=now() where id=folio.id;
  update public.bite_stays set status='cancelled',
   registration=coalesce(registration,'{}'::jsonb)||
    jsonb_build_object('front_desk_cancellation',jsonb_build_object('reason',reason,'at',now()))
   where id=stay.id;
  update public.bite_rooms set housekeeping='dirty',do_not_disturb=false,cleaning_requested=false
   where id=stay.room_id and property_id=p_property;
  update public.bite_service_tasks set status='cancelled',updated_at=now()
   where property_id=p_property and stay_id=stay.id and kind='cleaning' and status not in ('completed','cancelled');
  perform private.bite_ensure_cleaning(p_property,stay.room_id,null,'Cancelled check-in: inspect room');
  result:=jsonb_build_object('id',stay.id,'folio_id',folio.id,'status','cancelled','confirmed',true);
 end if;

 insert into public.bite_property_commands(property_id,request_id,action,payload,result,created_by)
 values(p_property,p_request,'front_desk_'||p_action,p_payload,result,actor);
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
 values(p_property,actor,'front_desk_'||p_action,stay.id,p_request);
 return result;
end
$$;

create function public.bite_front_desk_command(p_property uuid,p_action text,p_payload jsonb,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select private.bite_front_desk_command(p_property,p_action,p_payload,p_request)
$$;

revoke all on function public.bite_front_desk_command(uuid,text,jsonb,uuid),
 private.bite_front_desk_command(uuid,text,jsonb,uuid) from public,anon,authenticated;
grant execute on function public.bite_front_desk_command(uuid,text,jsonb,uuid),
 private.bite_front_desk_command(uuid,text,jsonb,uuid) to authenticated;
