-- Isolated demonstration data; no real booking, sale, payment or stock writes.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
declare p uuid:='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'; r uuid:='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 d date:=(now() at time zone 'Asia/Kolkata')::date; k text; scope uuid; rec uuid; original uuid; req uuid; v jsonb; changes jsonb; rejected boolean;
begin
 for k in select unnest(array['room','pos']) loop
  original:=gen_random_uuid();req:=gen_random_uuid();scope:=case when k='room' then p else r end;
  if k='room' then
   insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount,received_amount,guest_count)
    values(original,k,p,d-44,d-43,'Synthetic mistaken label','QA-CORRECTION-900',1200,0,1) returning id into rec;
  else
   insert into public.bite_owner_historical_entries(request_id,entry_kind,restaurant_id,record_date,customer_name,amount,received_amount,visit_type,items)
    values(original,k,r,d-44,'Synthetic mistaken label',200,0,'takeaway','[{"name":"Synthetic Tea","quantity":2,"unit_price":100}]') returning id into rec;
  end if;
  changes:='{"customer_name":"Synthetic corrected label","customer_phone":"","notes":"Reviewed synthetic reference"}';
  rejected:=false;begin perform public.bite_historical_reference_correction(k,scope,rec,req,'edit',0,'Synthetic reason',changes||'{"amount":0}',true);exception when invalid_parameter_value then rejected:=true;end;
  if not rejected then raise exception 'Financial field mutation accepted';end if;
  v:=public.bite_historical_reference_correction(k,scope,rec,req,'edit',0,'Synthetic reason',changes,true);
  if v->>'revision'<>'1' or v->>'payment_changed'<>'false' then raise exception 'Edit result incorrect';end if;
  v:=public.bite_historical_reference_correction(k,scope,rec,req,'edit',0,'Synthetic reason',changes,true);
  if v->>'replayed'<>'true' then raise exception 'Edit replay failed';end if;
  if not exists(select 1 from public.bite_owner_historical_entries where id=rec and correction_revision=1 and customer_name='Synthetic corrected label' and amount>0) then raise exception 'Edit lost reference evidence';end if;
  rejected:=false;begin perform public.bite_historical_reference_correction(k,scope,rec,gen_random_uuid(),'void',0,'Synthetic stale action','{}',true);exception when invalid_parameter_value then rejected:=true;end;
  if not rejected then raise exception 'Stale void accepted';end if;
  perform set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
  rejected:=false;begin perform public.bite_historical_reference_correction(k,scope,rec,gen_random_uuid(),'void',1,'Synthetic manager','{}',true);exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Manager void accepted';end if;
  perform set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
  rejected:=false;begin perform public.bite_historical_reference_correction(k,scope,rec,gen_random_uuid(),'void',1,'Synthetic foreign owner','{}',true);exception when insufficient_privilege then rejected:=true;end;
  if not rejected then raise exception 'Cross tenant void accepted';end if;
  perform set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
  req:=gen_random_uuid();
  v:=public.bite_historical_reference_correction(k,scope,rec,req,'void',1,'Synthetic mistaken reference','{}',true);
  if v->>'action'<>'void' or exists(select 1 from public.bite_owner_historical_entries where id=rec) then raise exception 'Voided reference remains active';end if;
  v:=public.bite_historical_reference_correction(k,scope,rec,req,'void',1,'Synthetic mistaken reference','{}',true);
  if v->>'replayed'<>'true' then raise exception 'Void replay failed';end if;
  rejected:=false;begin
   if k='room' then insert into public.bite_owner_historical_entries(request_id,entry_kind,property_id,record_date,departure_date,customer_name,room_number,amount) values(original,k,p,d-44,d-43,'Retry','QA-CORRECTION-901',10);
   else insert into public.bite_owner_historical_entries(request_id,entry_kind,restaurant_id,record_date,customer_name,amount,visit_type,items) values(original,k,r,d-44,'Retry',10,'takeaway','[{"name":"Tea","quantity":1,"unit_price":10}]');end if;
  exception when unique_violation then rejected:=true;end;
  if not rejected then raise exception 'Voided original request was replayed';end if;
 end loop;
end$$;
reset role;
do $$begin
 if (select count(*) from private.owner_history_reference_corrections where action='void' and before_row->>'customer_name'='Synthetic corrected label')<>2 then raise exception 'Retained original records missing';end if;
 if (select count(*) from public.bite_operation_audit where action like 'owner_historical_reference_%')<>4 then raise exception 'Missing audited corrections';end if;
 if has_table_privilege('authenticated','private.owner_history_reference_corrections','select') or has_table_privilege('authenticated','public.bite_owner_historical_entries','update') or has_table_privilege('authenticated','public.bite_owner_historical_entries','delete') then raise exception 'Direct access expanded';end if;
end$$;
rollback;
select 'PASS historical room/POS reference edit, void, original retention, replay, stale and tenant denial' as result;
