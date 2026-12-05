-- Synthetic, isolated QA. No real guest records.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
declare
 p uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 other_p uuid:='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 d date:=(now() at time zone 'Asia/Kolkata')::date;
 b uuid:=gen_random_uuid(); b2 uuid:=gen_random_uuid();
 rows jsonb; changed jsonb; result jsonb; rejected boolean; conflict_index text;
begin
 result:=public.bite_historical_room_bulk_ready(p);
 if result->>'ready'<>'true' or result->>'register_only'<>'true' or result->>'same_day'<>'true' then raise exception 'Invalid import capability';end if;
 rejected:=false;begin perform public.bite_historical_room_bulk_ready(other_p);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Cross-property capability accepted';end if;
 rows:=jsonb_build_array(
 jsonb_build_object('source_ref','BULK-QA-01','arrival_date',d-12,'departure_date',d-10,'room_number','BULK-101','guest_name','Synthetic A','guest_count',2,'bill_amount','1000.05','received_amount','500.05','received_date',d-2,'payment_method','UPI'),
 jsonb_build_object('source_ref','BULK-QA-02','arrival_date',d-10,'departure_date',d-9,'room_number','BULK-101','guest_name','Synthetic B','guest_count',1,'bill_amount','700','received_amount','0'));
 result:=public.bite_historical_room_bulk_import(p,b,'paper-2026',rows,true);
 if result->>'replayed'<>'false' or (result->>'count')::int<>2 or (result->>'billed')::numeric<>1700.05 or (result->>'written_received')::numeric<>500.05 then raise exception 'Unexpected batch summary';end if;
 if (select count(*) from public.bite_owner_historical_entries where property_id=p and guest_details->>'import_batch'=b::text)<>2 then raise exception 'Batch rows missing';end if;
 result:=public.bite_historical_room_bulk_import(p,b,'paper-2026',rows,true);
 if result->>'replayed'<>'true' then raise exception 'Retry did not return existing batch';end if;
 -- Another writer must not create a second row at the same property/batch/line
 -- with a different original reference and a different room (so overlap/ref checks cannot mask the test).
 rejected:=false;conflict_index:=null;
 begin
  insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,room_number,customer_name,guest_count,amount,received_amount,guest_details,notes,created_by)
  select gen_random_uuid(),'room',p,record_date,departure_date,'BULK-UNIQUE-ROOM','Synthetic duplicate line',guest_count,amount,0,
   guest_details||jsonb_build_object('original_serial','BULK-UNIQUE-LINE','import_ref','BULK-UNIQUE-LINE'),
   'Synthetic duplicate batch line test',auth.uid()
  from public.bite_owner_historical_entries where property_id=p and guest_details->>'import_batch'=b::text and guest_details->>'import_line'='1';
 exception when unique_violation then
  get stacked diagnostics conflict_index=constraint_name;
  if conflict_index='bite_history_room_batch_line_uidx' then rejected:=true;else raise;end if;
 end;
 if not rejected then raise exception 'Duplicate room batch line accepted';end if;
 if (select count(*) from public.bite_owner_historical_entries where property_id=p and guest_details->>'import_batch'=b::text)<>2 then raise exception 'Duplicate line changed stored batch';end if;
 changed:=jsonb_set(rows,'{0,bill_amount}','"1001.05"');
 rejected:=false;begin perform public.bite_historical_room_bulk_import(p,b,'paper-2026',changed,true);exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Changed replay accepted';end if;
 rejected:=false;begin perform public.bite_historical_room_bulk_import(p,b,'paper-2026',jsonb_build_array(rows->0),true);exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Partial replay accepted';end if;
 rejected:=false;begin perform public.bite_historical_room_bulk_import(p,b2,'paper-2026',rows,true);exception when unique_violation then rejected:=true;end;
 if not rejected then raise exception 'Duplicate original reference accepted';end if;
 -- First row is valid and sorts before the second conflicting room; whole call must roll back.
 changed:=jsonb_build_array(
 jsonb_set(jsonb_set(jsonb_set(rows->0,'{source_ref}','"BULK-QA-03"'),'{room_number}','"BULK-000"'),'{guest_name}','"Synthetic C"'),
 jsonb_set(jsonb_set(rows->0,'{source_ref}','"BULK-QA-04"'),'{guest_name}','"Synthetic D"'));
 rejected:=false;begin perform public.bite_historical_room_bulk_import(p,b2,'paper-2026',changed,true);exception when sqlstate 'P0001' then if sqlerrm like 'H15_ROOM_OVERLAP:%' then rejected:=true;else raise;end if;end;
 if not rejected then raise exception 'Overlapping import accepted';end if;
 if exists(select 1 from public.bite_owner_historical_entries where property_id=p and guest_details->>'import_batch'=b2::text) then raise exception 'Partial batch survived failure';end if;
 changed:=jsonb_set(rows,'{1,received_amount}','"0.001"');
 rejected:=false;begin perform public.bite_historical_room_bulk_import(p,b2,'paper-2026',changed,true);exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Invalid money accepted';end if;
 rejected:=false;begin perform public.bite_historical_room_bulk_import(p,b2,'paper-2026',rows,false);exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Unconfirmed batch accepted';end if;
 rejected:=false;begin perform public.bite_historical_room_bulk_import(other_p,b2,'paper-2026',rows,true);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Cross property import accepted';end if;
 -- A canonical stay touches the requested arrival day. Do not create a historical duplicate.
 changed:=jsonb_build_array(
 jsonb_set(jsonb_set(rows->0,'{source_ref}','"BULK-QA-LIVE-OK"'),'{room_number}','"BULK-000"'),
 jsonb_set(jsonb_set(rows->0,'{source_ref}','"BULK-QA-LIVE-CONFLICT"'),'{room_number}','" bulk-live-1 "'));
 rejected:=false;begin perform public.bite_historical_room_bulk_import(p,b2,'paper-2026',changed,true);
 exception when sqlstate 'P0001' then if sqlerrm like 'H15_CANONICAL_STAY_CONFLICT:%' then rejected:=true;else raise;end if;end;
 if not rejected then raise exception 'Canonical stay conflict accepted';end if;
 if exists(select 1 from public.bite_owner_historical_entries where property_id=p and guest_details->>'import_batch'=b2::text) then raise exception 'Partial canonical conflict batch survived';end if;
 -- A different property has a matching room number/date but cannot block this owner's batch.
 result:=public.bite_historical_room_bulk_import(p,b2,'paper-2026',jsonb_build_array(changed->0),true);
 if (result->>'count')::int<>1 then raise exception 'Foreign canonical stay affected owner import';end if;

 if (select count(*) from public.bite_owner_historical_entries where property_id=p and guest_details->>'import_batch'=b::text)<>2 then raise exception 'Retry duplicated rows';end if;
 -- Completed timed stays may meet on the same calendar date but cannot overlap.
 rows:=jsonb_build_array(
 jsonb_build_object('source_ref','TIMED-QA-01','arrival_date',d-6,'departure_date',d-6,'arrival_time','08:00','departure_time','10:30','room_number','TIMED-101','guest_name','Synthetic timed A','guest_count',1,'bill_amount','200','received_amount','0'),
 jsonb_build_object('source_ref','TIMED-QA-02','arrival_date',d-6,'departure_date',d-6,'arrival_time','10:30','departure_time','12:00','room_number','TIMED-101','guest_name','Synthetic timed B','guest_count',2,'bill_amount','300','received_amount','0'));
 b:=gen_random_uuid();b2:=gen_random_uuid();
 result:=public.bite_historical_room_bulk_import(p,b,'paper-timed',rows,true);
 if (result->>'count')::int<>2 or (result->>'billed')::numeric<>500 then raise exception 'Timed batch summary mismatch';end if;
 result:=public.bite_historical_room_bulk_import(p,b,'paper-timed',rows,true);
 if result->>'replayed'<>'true' then raise exception 'Timed batch replay failed';end if;
 changed:=jsonb_build_array(jsonb_set(jsonb_set(rows->0,'{source_ref}','"TIMED-QA-03"'),'{departure_time}','"08:00"'));
 rejected:=false;begin perform public.bite_historical_room_bulk_import(p,b2,'paper-timed',changed,true);exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Zero duration stay accepted';end if;
 changed:=jsonb_build_array(jsonb_set(jsonb_set(rows->0,'{source_ref}','"TIMED-QA-04"'),'{arrival_time}','"09:00"'));
 rejected:=false;begin perform public.bite_historical_room_bulk_import(p,b2,'paper-timed',changed,true);exception when sqlstate 'P0001' then if sqlerrm like 'H15_ROOM_OVERLAP:%' then rejected:=true;else raise;end if;end;
 if not rejected then raise exception 'Overlapping timed stay accepted';end if;
 if exists(select 1 from public.bite_owner_historical_entries where property_id=p and guest_details->>'import_batch'=b2::text) then raise exception 'Timed invalid batch survived';end if;
 raise notice 'PASS atomic historical room import, exact retry, changed/partial replay, duplicate reference, rollback, money validation, confirmation, tenant isolation and timed same-day stays';
end$$;
reset role;
rollback;
