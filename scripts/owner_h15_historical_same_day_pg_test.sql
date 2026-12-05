-- Isolated synthetic same-day historical room QA. Never use production records.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
declare p uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';d date:=(now() at time zone 'Asia/Kolkata')::date-10;
  first_id uuid:=gen_random_uuid();failed boolean; bad jsonb; ready jsonb;
begin
 ready:=public.bite_historical_same_day_ready(p);
 if ready->>'same_day' is distinct from 'true' or ready->>'property_id' is distinct from p::text or ready->>'version' is distinct from '1' then raise exception 'Missing timed readiness capability';end if;
 insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,guest_details)
 values(first_id,'room',p,d,d,'Synthetic day use morning','QA-DAY-1',500,'{"arrival_time":"08:00","departure_time":"11:00"}'),
 (gen_random_uuid(),'room',p,d,d,'Synthetic adjacent day use',' qa-day-1 ',500,'{"arrival_time":"11:00","departure_time":"14:00"}'),
 (gen_random_uuid(),'room',p,d,d,'Synthetic separate room','QA-DAY-2',500,'{"arrival_time":"09:00","departure_time":"13:00"}');
 failed:=false;
 begin
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,guest_details)
  values(gen_random_uuid(),'room',p,d,d,'Synthetic overlap','QA-DAY-1',500,'{"arrival_time":"10:00","departure_time":"12:00"}');
 exception when sqlstate 'P0001' then if sqlerrm like 'H15_ROOM_OVERLAP:%' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'Same-day overlap accepted';end if;
 for bad in select value from jsonb_array_elements('[{},{"arrival_time":"08:00"},{"arrival_time":"24:00","departure_time":"23:00"},{"arrival_time":"13:00","departure_time":"12:00"},{"arrival_time":"12:00","departure_time":"12:00"}]'::jsonb) loop
  failed:=false;
  begin
   insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,guest_details)
   values(gen_random_uuid(),'room',p,d,d,'Invalid original time','QA-INVALID',1,bad);
  exception when check_violation then failed:=true;end;
  if not failed then raise exception 'Missing, malformed or reversed time accepted';end if;
 end loop;
 insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount)
 values(gen_random_uuid(),'room',p,d-2,d,'Synthetic legacy overnight','QA-DAY-3',1000);
 failed:=false;
 begin
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,guest_details)
  values(gen_random_uuid(),'room',p,d,d,'Ambiguous boundary','QA-DAY-3',100,'{"arrival_time":"11:00","departure_time":"12:00"}');
 exception when sqlstate 'P0001' then if sqlerrm like 'H15_ROOM_OVERLAP:%' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'Unverified date-only boundary was accepted';end if;
 failed:=false;
 begin
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount)
  values(gen_random_uuid(),'room',p,d,d+1,'Ambiguous new overnight','QA-DAY-1',100);
 exception when sqlstate 'P0001' then if sqlerrm like 'H15_ROOM_OVERLAP:%' then failed:=true;else raise;end if;end;
 if not failed then raise exception 'New overnight overlaps timed same-day history';end if;
 failed:=false;
 begin
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,guest_details)
  values(first_id,'room',p,d,d,'Duplicate retry','QA-DAY-1',500,'{"arrival_time":"08:00","departure_time":"11:00"}');
 exception when unique_violation then failed:=true;end;
 if not failed then raise exception 'Duplicate request accepted';end if;
 if (select count(*) from public.bite_owner_historical_entries where property_id=p and lower(btrim(room_number))='qa-day-1')<>2 then raise exception 'Unexpected record count';end if;
 perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
 failed:=false;
 begin
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,guest_details)
  values(gen_random_uuid(),'room',p,d,d,'Cross property','QA-DAY-1',1,'{"arrival_time":"14:00","departure_time":"15:00"}');
 exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'Cross property room write accepted';end if;
 failed:=false;begin perform public.bite_historical_same_day_ready(p);exception when insufficient_privilege then failed:=true;end;
 if not failed then raise exception 'Cross property timed readiness accepted';end if;
 raise notice 'PASS same-day original times, adjacent use, overlap, invalid times, ambiguous boundary, idempotency and tenant isolation';
end$$;
reset role;
rollback;
