-- H15 same-day historical room record candidate. Run only on isolated QA until
-- recovery, existing-data review and coordinated UI/RPC deployment gates pass.
-- No live room/stay/payment/order writes. Existing register rows are retained.
begin;
alter table public.bite_owner_historical_entries
 drop constraint bite_historical_scope,
 add constraint bite_historical_scope check (
   (entry_kind='room' and property_id is not null and restaurant_id is null
    and departure_date is not null and
    (departure_date>record_date or
     (departure_date=record_date and
      coalesce(guest_details->>'arrival_time','') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and coalesce(guest_details->>'departure_time','') ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and (guest_details->>'departure_time')>(guest_details->>'arrival_time'))))
   or (entry_kind='pos' and restaurant_id is not null and property_id is null and departure_date is null)
 ) not valid;

create or replace function public.bite_historical_room_overlap_guard()
returns trigger language plpgsql security invoker set search_path='' as $fn$
declare room_key text;
begin
 if new.entry_kind<>'room' then return new;end if;
 if auth.uid() is null or new.created_by is distinct from auth.uid() or not exists(
  select 1 from public.bite_property_members m where m.property_id=new.property_id and m.user_id=auth.uid() and m.active and m.role in ('owner','manager')) then
  raise exception 'Historical register access denied' using errcode='42501';end if;
 room_key:=lower(btrim(new.room_number));
 if room_key='' then raise exception 'Historical room number required' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(new.property_id::text||':'||room_key,0));
 if exists(select 1 from public.bite_owner_historical_entries e
  where e.entry_kind='room' and e.property_id=new.property_id and lower(btrim(e.room_number))=room_key
  and e.request_id<>new.request_id and (
   case
    -- Two explicitly timed same-day records may meet but must not overlap.
    when e.record_date=e.departure_date and new.record_date=new.departure_date then
     e.record_date=new.record_date and (
      not (coalesce(e.guest_details->>'arrival_time','')~'^([01][0-9]|2[0-3]):[0-5][0-9]$'
           and coalesce(e.guest_details->>'departure_time','')~'^([01][0-9]|2[0-3]):[0-5][0-9]$')
      or (e.guest_details->>'arrival_time')<(new.guest_details->>'departure_time')
         and (new.guest_details->>'arrival_time')<(e.guest_details->>'departure_time'))
    -- A date-only overnight record cannot prove the time of arrival or departure.
    -- Be conservative on both boundary dates when a same-day record is involved.
    when new.record_date=new.departure_date then new.record_date between e.record_date and e.departure_date
    when e.record_date=e.departure_date then e.record_date between new.record_date and new.departure_date
    else e.record_date<new.departure_date and new.record_date<e.departure_date
   end)) then
  raise exception 'H15_ROOM_OVERLAP: Review the existing historical room record before saving.' using errcode='P0001';
 end if;
 return new;
end
$fn$;
revoke all on function public.bite_historical_room_overlap_guard() from public,anon,authenticated;
commit;
