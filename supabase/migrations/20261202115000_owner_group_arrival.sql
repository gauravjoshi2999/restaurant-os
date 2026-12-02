-- Check in all pending rooms in an existing group in one transaction.
create or replace function private.bite_owner_pro_group_arrival(
 p_property uuid,p_group uuid,p_rooms jsonb,p_request uuid
) returns jsonb
language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid();
 property public.bite_properties;
 prior public.bite_property_commands;
 member public.bite_stays;
 guest public.bite_guests;
 room_input jsonb;
 room_registration jsonb;
 specification jsonb;
 reviewed jsonb;
 converted jsonb;
 arrivals jsonb:='[]';
 response jsonb;
 fingerprint jsonb;
 pending_count integer;
begin
 if actor is null or p_property is null or p_group is null or p_request is null
  or not private.bite_can(p_property,'reservations')
  or not private.bite_can(p_property,'guest_register')
  or not private.bite_staff_can(p_property,'reservation_entry')
  or not private.bite_staff_can(p_property,'guest_entry')
  or not private.bite_staff_can(p_property,'checkin') then
  raise exception 'Group check-in access denied' using errcode='42501';
 end if;
 if jsonb_typeof(p_rooms) is distinct from 'object' or octet_length(p_rooms::text)>131072 then
  raise exception 'Review each room before confirming group check-in' using errcode='22023';
 end if;

 -- The shared property lock serializes this batch with ordinary hotel commands.
 -- Any failed room rolls back the preceding child commands and their ledger entries.
 select * into strict property from public.bite_properties where id=p_property for update;
 if not exists(select 1 from public.bite_booking_groups where property_id=p_property and id=p_group) then
  raise exception 'Group reservation unavailable' using errcode='P0002';
 end if;
 fingerprint:=jsonb_build_object('group_id',p_group,'room_review_hash',encode(sha256(convert_to(p_rooms::text,'UTF8')),'hex'));
 select * into prior from public.bite_property_commands where property_id=p_property and request_id=p_request;
 if found then
  if prior.created_by is distinct from actor or prior.action<>'owner_pro_group_arrival' or prior.payload<>fingerprint then
   raise exception 'Request ID already used for different details' using errcode='22023';
  end if;
  return prior.result;
 end if;

 select count(*) into pending_count from public.bite_stays
 where property_id=p_property and group_id=p_group and status='reserved';
 if pending_count not between 2 and 15 or (select count(*) from jsonb_object_keys(p_rooms))<>pending_count then
  raise exception 'Group rooms changed. Reopen the reservation.' using errcode='40001';
 end if;
 for member in
  select * from public.bite_stays
  where property_id=p_property and group_id=p_group and status='reserved'
  order by room_id,id
 loop
  room_input:=p_rooms->member.id::text;
  if jsonb_typeof(room_input) is distinct from 'object'
   or (room_input->>'version')::bigint is distinct from member.owner_pro_version
   or member.arrival<>(now() at time zone property.timezone)::date then
   raise exception 'Group room or arrival date changed. Reopen the reservation.' using errcode='40001';
  end if;
  if jsonb_typeof(room_input->'registration') is distinct from 'object' then
   raise exception 'Complete every room registration' using errcode='22023';
  end if;
  select * into strict guest from public.bite_guests where property_id=p_property and id=member.guest_id;
  select coalesce(jsonb_object_agg(key,value),'{}') into room_registration
  from jsonb_each(room_input->'registration')
  where key in('female','arrived_from','next_destination','transport','vehicle_number',
   'foreign_details','id_front','id_back','additional_ids','room_occupants');
  room_registration:=room_registration||jsonb_build_object(
   'flow_version',3,'guest_snapshot',jsonb_build_object('full_name',guest.full_name,'phone',guest.phone,
    'address',guest.address,'country',guest.country,'email',guest.email,'id_type',guest.id_type,'id_last4',guest.id_last4));

  -- Each existing stay reuses canonical quote, check-in, private ID, closing
  -- and folio rules. The batch never submits payment or deposit instructions.
  specification:=jsonb_build_object('mode','checkin','stay_id',member.id,'arrival',member.arrival,'departure',member.departure,
   'arrival_time',coalesce(member.arrival_time,property.checkin_time),
   'departure_time',coalesce((member.expected_checkout_at at time zone property.timezone)::time,
    (member.standard_checkout_at at time zone property.timezone)::time,property.checkout_time),
   'rooms',jsonb_build_array(jsonb_build_object('room_id',member.room_id,'nightly_rate',member.nightly_rate,
    'adults',member.adults,'children',member.children,'female',(room_registration->>'female')::integer,
    'note',left(coalesce(room_registration->>'room_occupants',''),120))));
  reviewed:=private.bite_owner_pro_hotel_quote(p_property,specification);
  converted:=private.bite_owner_pro_hotel_command(p_property,'book',
   jsonb_build_object('quote',specification,'quote_hash',reviewed->>'hash','guest_id',member.guest_id,
    'registration',room_registration,'expected_version',member.owner_pro_version),
   md5(p_request::text||':group-arrival:'||member.id::text)::uuid);
  if converted->'confirmed' is distinct from 'true'::jsonb
   or converted->'stays'->0->>'id' is distinct from member.id::text then
   raise exception 'A room check-in did not confirm';
  end if;
  arrivals:=arrivals||(converted->'stays');
 end loop;
 response:=jsonb_build_object('id',p_group,'group_id',p_group,'stays',arrivals,'confirmed',true);
 insert into public.bite_property_commands(property_id,request_id,action,payload,result,created_by)
 values(p_property,p_request,'owner_pro_group_arrival',fingerprint,response,actor);
 insert into public.bite_property_audit(property_id,request_id,action,entity_id,actor_id)
 values(p_property,p_request,'owner_pro_group_arrival',p_group,actor);
 return response;
end $fn$;

create or replace function public.bite_owner_pro_group_arrival(
 p_property uuid,p_group uuid,p_rooms jsonb,p_request uuid
) returns jsonb language sql security invoker set search_path='' as $fn$
 select private.bite_owner_pro_group_arrival(p_property,p_group,p_rooms,p_request)
$fn$;
revoke all on function private.bite_owner_pro_group_arrival(uuid,uuid,jsonb,uuid),
 public.bite_owner_pro_group_arrival(uuid,uuid,jsonb,uuid) from public,anon,authenticated;
grant execute on function private.bite_owner_pro_group_arrival(uuid,uuid,jsonb,uuid),
 public.bite_owner_pro_group_arrival(uuid,uuid,jsonb,uuid) to authenticated;
