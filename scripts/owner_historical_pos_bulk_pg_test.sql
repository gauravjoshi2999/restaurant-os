-- Isolated synthetic regression; no real customer data or live order writes.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$
declare
 r uuid:='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 other_r uuid:='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
 d date:=(now() at time zone 'Asia/Kolkata')::date;
 b uuid:=gen_random_uuid(); b2 uuid:=gen_random_uuid();
 original jsonb; rows jsonb; changed jsonb; result jsonb; rejected boolean; live_count int;
begin
 if (public.bite_historical_pos_bulk_ready(r)->>'itemized') is distinct from 'true' then raise exception 'Capability missing';end if;
 select count(*) into live_count from public.orders where restaurant_id=r;
 original:=jsonb_build_object('source_ref','POS-QA-01','bill_date',d-10,'customer_name','Synthetic bill label','visit_type','takeaway','guest_count',null,'bill_amount','100.05','received_amount','80.05','received_date',d-2,'payment_method','UPI','items',jsonb_build_array(jsonb_build_object('name','Synthetic tea','quantity',2,'unit_price','30.00'),jsonb_build_object('name','Synthetic snack','quantity',1,'unit_price','40.05')));
 rows:=jsonb_build_array(original,jsonb_set(original,'{source_ref}','"POS-QA-02"'));
 -- P069: missing/empty/whitespace references must be rejected even when
 -- another row in the same batch is valid; never persist a partial batch.
 foreach changed in array array[original-'source_ref',jsonb_set(original,'{source_ref}','""'),jsonb_set(original,'{source_ref}','"   "')] loop
  rejected:=false;begin
   perform public.bite_historical_pos_bulk_import(r,b2,'paper-pos',jsonb_build_array(jsonb_set(original,'{source_ref}','"P069-VALID"'),changed),true);
  exception when invalid_parameter_value then rejected:=true;end;
  if not rejected then raise exception 'P069 missing source identity accepted';end if;
  if exists(select 1 from public.bite_owner_historical_entries where restaurant_id=r and guest_details->>'pos_import_batch'=b2::text) then raise exception 'P069 partial batch persisted';end if;
 end loop;
 if (select count(*) from public.orders where restaurant_id=r)<>live_count then raise exception 'P069 changed live orders';end if;
 raise notice 'PASS P069 missing, empty and whitespace source identity reject entire historical batch; no new live order';

 result:=public.bite_historical_pos_bulk_import(r,b,'paper-pos',rows,true);
 if (result->>'count')::int<>2 or (result->>'billed')::numeric<>200.10 or (result->>'written_received')::numeric<>160.10 or result->>'replayed'<>'false' then raise exception 'Incorrect original batch totals';end if;
 if (select count(*) from public.bite_owner_historical_entries where restaurant_id=r and guest_details->>'pos_import_batch'=b::text and jsonb_array_length(items)=2)<>2 then raise exception 'Original line items missing';end if;
 result:=public.bite_historical_pos_bulk_import(r,b,'paper-pos',rows,true);
 if result->>'replayed'<>'true' then raise exception 'Exact replay failed';end if;
 changed:=jsonb_set(rows,'{0,customer_name}','"Changed original"');
 rejected:=false;begin perform public.bite_historical_pos_bulk_import(r,b,'paper-pos',changed,true);exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Changed replay accepted';end if;
 rejected:=false;begin perform public.bite_historical_pos_bulk_import(r,b,'paper-pos',jsonb_build_array(original),true);exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Partial replay accepted';end if;
 rejected:=false;begin perform public.bite_historical_pos_bulk_import(r,b2,'another-source',rows,true);exception when unique_violation then rejected:=true;end;
 if not rejected then raise exception 'Duplicate source reference accepted';end if;
 changed:=jsonb_build_array(jsonb_set(jsonb_set(original,'{source_ref}','"POS-QA-03"'),'{bill_amount}','"101.05"'));
 rejected:=false;begin perform public.bite_historical_pos_bulk_import(r,b2,'paper-pos',changed,true);exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Unreconciled item total accepted';end if;
 changed:=jsonb_build_array(jsonb_set(original,'{source_ref}','"POS-QA-04"'),jsonb_build_object('source_ref','POS-QA-LIVE','bill_date',d-7,'customer_name','Synthetic conflict','visit_type','takeaway','guest_count',null,'bill_amount','220','received_amount','0','items',jsonb_build_array(jsonb_build_object('name','Synthetic original item','quantity',1,'unit_price','220'))));
 rejected:=false;begin perform public.bite_historical_pos_bulk_import(r,b2,'paper-pos',changed,true);exception when unique_violation then if sqlerrm like 'CANONICAL_POS_CONFLICT:%' then rejected:=true;else raise;end if;end;
 if not rejected then raise exception 'Canonical POS conflict accepted';end if;
 if exists(select 1 from public.bite_owner_historical_entries where restaurant_id=r and guest_details->>'pos_import_batch'=b2::text) then raise exception 'Partial conflicting batch persisted';end if;
 rejected:=false;begin perform public.bite_historical_pos_bulk_import(other_r,b2,'paper-pos',rows,true);exception when insufficient_privilege then rejected:=true;end;
 if not rejected then raise exception 'Cross-restaurant import accepted';end if;
 rejected:=false;begin perform public.bite_historical_pos_bulk_import(r,b2,'paper-pos',rows,false);exception when invalid_parameter_value then rejected:=true;end;
 if not rejected then raise exception 'Unconfirmed import accepted';end if;
 if (select count(*) from public.orders where restaurant_id=r)<>live_count then raise exception 'Canonical order records changed';end if;
 if (select count(*) from public.bite_owner_historical_entries where restaurant_id=r and guest_details->>'pos_import_batch'=b::text)<>2 then raise exception 'Replay duplicated bills';end if;
 raise notice 'PASS itemized POS snapshot totals, exact retry, duplicate refs, canonical 11AM conflict, atomic rejection and tenant isolation';
end$$;
reset role;
rollback;
