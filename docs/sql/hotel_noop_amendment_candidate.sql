-- Apply in disposable QA. Production activation needs the existing hotel recovery gates.
begin;
do $patch$
declare
 target regprocedure:='private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)'::regprocedure;
 definition text:=pg_get_functiondef(target);
 anchor constant text:=$anchor$  if s.status='in_house' and rid<>s.room_id then$anchor$;
 guard constant text:=$guard$  if p_action='stay_amend' and rid=s.room_id and a=s.arrival and z=s.departure
   and rate=s.nightly_rate and starts=s.scheduled_arrival_at and ends=s.expected_checkout_at
   and (u->>'adults')::integer=s.adults and coalesce((u->>'children')::integer,0)=s.children then
   raise exception 'No stay terms changed' using errcode='22023';
  end if;
$guard$;
begin
 if strpos(definition,guard)>0 then return; end if;
 if length(definition)-length(replace(definition,anchor,''))<>length(anchor)
    or strpos(definition,'No stay terms changed')>0 then
  raise exception 'Stay amendment guard must match the existing hotel command';
 end if;
 execute replace(definition,anchor,guard||anchor);
end;
$patch$;
commit;
