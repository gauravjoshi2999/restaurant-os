-- P028 review candidate; apply only to disposable QA until production recovery is verified.
begin;
do $patch$
declare
 target regprocedure:='private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)'::regprocedure;
 definition text:=pg_get_functiondef(target);
 old_values text[]:=array[$a$   entity:=nullif(spec->>'stay_id','')::uuid;
   if entity is not null then$a$,$a$'booking_source',coalesce(p_payload->>'source','walk_in'),'compliance_note',left(coalesce(p_payload->>'notes',''),250)$a$,$a$expected_checkout_at,arrival_time,booking_source,compliance_note,registration,register_number)$a$,$a$coalesce(p_payload->>'source','walk_in'),left(coalesce(p_payload->>'notes',''),250),case when mode='checkin'$a$];
 new_values text[]:=array[$a$   entity:=nullif(spec->>'stay_id','')::uuid;
   if entity is null and p_payload->>'source'='external_booking' and length(btrim(coalesce(p_payload->>'booking_reference',''))) not between 3 and 120 then raise exception 'Record the external booking reference (3-120 characters)' using errcode='22023';end if;
   if entity is not null then$a$,$a$'booking_source',coalesce(p_payload->>'source','walk_in'),'booking_reference',case when p_payload->>'source'='external_booking' then btrim(p_payload->>'booking_reference') else '' end,'compliance_note',left(coalesce(p_payload->>'notes',''),250)$a$,$a$expected_checkout_at,arrival_time,booking_source,booking_reference,compliance_note,registration,register_number)$a$,$a$coalesce(p_payload->>'source','walk_in'),case when p_payload->>'source'='external_booking' then btrim(p_payload->>'booking_reference') else '' end,left(coalesce(p_payload->>'notes',''),250),case when mode='checkin'$a$];
 i integer;
begin
 if strpos(definition,new_values[1])>0 then
  for i in 1..4 loop if strpos(definition,new_values[i])=0 then raise exception 'Incomplete manual OTA patch';end if;end loop;
  return;
 end if;
 for i in 1..4 loop
  if length(definition)-length(replace(definition,old_values[i],''))<>length(old_values[i]) then raise exception 'Manual OTA patch anchor mismatch %',i;end if;
  definition:=replace(definition,old_values[i],new_values[i]);
 end loop;
 execute definition;
end;
$patch$;
commit;
