-- Synthetic isolated historical QA only. The workflow runs on disposable Postgres.
-- A committed synthetic timed record proves pause preserves saved data.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,guest_details)
values('dddddddd-dddd-4ddd-8ddd-dddddddddddd','room','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',current_date-30,current_date-30,'Synthetic retained timed record','QA-PAUSE-1',10,'{"arrival_time":"08:00","departure_time":"11:00"}');
commit;
\ir ../supabase/historical_import_pause_candidate.sql
-- Exact reapplication is idempotent.
\ir ../supabase/historical_import_pause_candidate.sql
begin;
do $$
declare name text; f regprocedure;
begin
 foreach name in array array[
 'public.bite_historical_room_bulk_ready(uuid)','public.bite_historical_room_bulk_import(uuid,uuid,text,jsonb,boolean)',
 'public.bite_historical_pos_bulk_ready(uuid)','public.bite_historical_pos_bulk_import(uuid,uuid,text,jsonb,boolean)',
 'public.bite_historical_same_day_ready(uuid)'] loop
 f:=to_regprocedure(name);
 if f is null or has_function_privilege('authenticated',f,'execute') or has_function_privilege('anon',f,'execute') then raise exception 'Historical pause did not revoke %',name;end if;
 end loop;
end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
declare p uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; d date:=current_date-30; refused boolean:=false;
begin
 if not exists(select 1 from public.bite_owner_historical_entries where request_id='dddddddd-dddd-4ddd-8ddd-dddddddddddd' and amount=10 and record_date=departure_date and guest_details->>'arrival_time'='08:00') then raise exception 'Saved original timed record lost';end if;
 begin
 insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,guest_details)
 values(gen_random_uuid(),'room',p,d,d,'Synthetic denied timed record','QA-PAUSE-2',10,'{"arrival_time":"08:00","departure_time":"11:00"}');
 exception when object_not_in_prerequisite_state then refused:=true;end;
 if not refused then raise exception 'Paused same-day write accepted';end if;
 insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount)
 values(gen_random_uuid(),'room',p,d-2,d-1,'Synthetic ordinary overnight record','QA-PAUSE-3',10);
 refused:=false;
 begin
 insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount)
 values(gen_random_uuid(),'room',p,d-1,d+1,'Synthetic overlap attempt','QA-PAUSE-1',10);
 exception when sqlstate 'P0001' then if sqlerrm like 'H15_ROOM_OVERLAP:%' then refused:=true;else raise;end if;end;
 if not refused then raise exception 'Pause removed overlap protection for existing timed history';end if;
 raise notice 'PASS pause twice, all historical bulk privileges revoked, saved timed record retained, direct new timed records denied, ordinary overnight and overlap behavior preserved';
end$$;
rollback;
