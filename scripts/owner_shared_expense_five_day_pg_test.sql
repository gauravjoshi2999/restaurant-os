-- Run only on a disposable database after owner_pro_operations_pg_fixture.sql
-- and 20261130022055_owner_professional_operations.sql. Test uses actual RPCs.
-- Caller owns the disposable database; never run against production.
do $seed$
declare
  u uuid := 'e5010000-0000-4000-8000-000000000001';
  p uuid := 'e5010000-0000-4000-8000-000000000002';
  r uuid := 'e5010000-0000-4000-8000-000000000003';
  d date := (now() at time zone 'Asia/Kolkata')::date-4;
  s1 uuid; s2 uuid; dairy uuid; repair uuid; z jsonb; b record; key uuid; payload jsonb;
  w jsonb; actual bigint; day_offset integer; cash numeric:=10000; cash_out numeric;
  day_paid bigint[]:=array[300000,45000,310000,655000,224900];
  day_cash bigint[]:=array[120000,45000,160000,0,145000];
begin
  insert into auth.users(id) values(u);
  insert into public.restaurants(id,name,created_by) values(r,'QA five-day expense outlet',u);
  insert into public.bite_properties(id,business_id,name,business_type,capabilities)
    values(p,p,'QA five-day expense property','hybrid',array['reporting','inventory','staff_management','expenses','restaurant_pos','restaurant_menu']);
  insert into public.bite_property_outlets values(p,r);
  insert into public.bite_property_members(property_id,user_id,role) values(p,u,'owner');
  insert into public.restaurant_members(restaurant_id,user_id,role) values(r,u,'owner');
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  s1 := (public.owner_operations_command(p,r,'supplier_save',jsonb_build_object('name','QA Dairy','opening','0','day',d),gen_random_uuid())->>'id')::uuid;
  s2 := (public.owner_operations_command(p,r,'supplier_save',jsonb_build_object('name','QA Repair','opening','0','day',d),gen_random_uuid())->>'id')::uuid;
  for b in select * from (values
    (0,'Vegetables',1200,'restaurant','Kitchen','cash',null::uuid),
    (0,'LPG',1800,'restaurant','Utilities','upi',null::uuid),
    (1,'Dairy',2400,'restaurant','Kitchen','unpaid',s1),
    (1,'Housekeeping',450,'hotel','Housekeeping','cash',null::uuid),
    (2,'Plumbing repairs',3500,'hotel','Repairs','unpaid',s2),
    (2,'Tea supplies',600,'restaurant','Kitchen','cash',null::uuid),
    (3,'Electricity',4200,'shared','Utilities','bank',null::uuid),
    (3,'Laundry',850,'hotel','Housekeeping','upi',null::uuid),
    (4,'Internet',799,'shared','Utilities','bank',null::uuid),
    (4,'Cleaning',550,'hotel','Housekeeping','cash',null::uuid)
  ) as v(n,title,amount,workspace,category,method,supplier) loop
    key:=gen_random_uuid();
    payload:=jsonb_build_object('day',d+b.n,'title',b.title,'amount',b.amount,'workspace',b.workspace,'category',b.category,'initialMethod',b.method,'supplierId',b.supplier,'note','Synthetic five-day QA');
    z:=public.owner_operations_command(p,r,'expense_save',payload,key);
    if public.owner_operations_command(p,r,'expense_save',payload,key) is distinct from z then raise exception 'Expense replay mismatch';end if;
    if b.title='Dairy' then dairy:=(z->>'id')::uuid; end if;
    if b.title='Plumbing repairs' then repair:=(z->>'id')::uuid; end if;
  end loop;
  w:=public.owner_operations_workspace(p,r,d,d+4,d+4,d+4,date_trunc('month',d)::date);
  if jsonb_array_length(w->'ledger')<>8 then raise exception 'Unpaid bills incorrectly created money movements: %',w->'ledger';end if;
  key:=gen_random_uuid();payload:=jsonb_build_object('id',repair,'day',d+2,'amount','1000','method','cash','reference','QA repair 1');
  z:=public.owner_operations_command(p,r,'expense_payment',payload,key);
  if public.owner_operations_command(p,r,'expense_payment',payload,key) is distinct from z then raise exception 'Payment replay mismatch';end if;
  perform public.owner_operations_command(p,r,'supplier_payment',jsonb_build_object('id',s1,'billId',dairy,'day',d+2,'amount','1500','method','bank','reference','QA dairy 1'),gen_random_uuid());
  perform public.owner_operations_command(p,r,'supplier_payment',jsonb_build_object('id',s2,'billId',repair,'day',d+3,'amount','1500','method','upi','reference','QA repair 2'),gen_random_uuid());
  perform public.owner_operations_command(p,r,'expense_payment',jsonb_build_object('id',dairy,'day',d+4,'amount','900','method','cash','reference','QA dairy 2'),gen_random_uuid());
  begin
    perform public.owner_operations_command(p,r,'expense_payment',jsonb_build_object('id',repair,'day',d+4,'amount','1000.01','method','cash','reference','QA overpay'),gen_random_uuid());
    raise exception 'Overpayment unexpectedly accepted';
  exception when others then if sqlerrm not like '%Payment exceeds remaining expense%' then raise;end if;end;
  w:=public.owner_operations_workspace(p,r,d,d+4,d+4,d+4,date_trunc('month',d)::date);
  if jsonb_array_length(w->'expenses')<>10 or jsonb_array_length(w->'ledger')<>12
     or (select sum((x->>'amountPaise')::bigint) from jsonb_array_elements(w->'expenses') x)<>1634900
     or (select sum((x->>'amountPaise')::bigint) from jsonb_array_elements(w->'ledger') x where x->>'kind'='expense')<>1534900 then raise exception 'Five-day bill/payment totals or source-once count mismatch';end if;
  if (select sum((pay->>'amountPaise')::bigint) from jsonb_array_elements(w->'expenses') x cross join lateral jsonb_array_elements(x->'payments') pay where x->>'id'=repair::text)<>250000 then raise exception 'Repair outstanding mismatch';end if;
  select sum((x->>'amountPaise')::bigint) into actual from jsonb_array_elements(w->'ledger') x
  where x->>'kind'='expense' and coalesce(x->>'workspace',case when x->>'source'='hotel' then 'hotel' when x->>'source' in ('pos','online','supplier') then 'restaurant' else 'shared' end) in ('restaurant','shared');
  if actual<>600000 then raise exception 'Before-fix reproduction expected 600000 paise, got %',actual;end if;
  for day_offset in 0..4 loop
    w:=public.owner_operations_workspace(p,r,d,d+4,d+day_offset,d+day_offset,date_trunc('month',d)::date);
    if (select sum((x->>'amountPaise')::bigint) from jsonb_array_elements(w->'ledger') x where x->>'kind'='expense' and x->>'day'=(d+day_offset)::text)<>day_paid[day_offset+1] then raise exception 'Daily payment mismatch on %',day_offset;end if;
    select coalesce(sum((x->>'amountPaise')::numeric),0)/100 into cash_out from jsonb_array_elements(w->'ledger') x where x->>'kind'='expense' and x->>'day'=(d+day_offset)::text and x->>'method'='cash';
    if cash_out*100<>day_cash[day_offset+1] then raise exception 'Daily cash mismatch';end if;
    if day_offset>0 and (w->'cashSnapshots'->(d+day_offset)::text->>'openingPaise')::numeric<>cash*100 then raise exception 'Opening carry-forward mismatch';end if;
    perform public.owner_operations_command(p,r,'cash_close',jsonb_build_object('day',d+day_offset,'reviewed','on','sourceHash',w->'cashSnapshots'->(d+day_offset)::text->>'sourceHash','opening',cash,'countedPaise',(cash-cash_out)*100,'expectedPaise',(cash-cash_out)*100,'note','QA actual count'),gen_random_uuid());
    cash:=cash-cash_out;
  end loop;
  if cash<>5300 then raise exception 'Final cash mismatch';end if;
  execute 'reset role';
end
$seed$;
-- APPLY SHARED EXPENSE CANDIDATE HERE
do $verify$
declare
  u uuid := 'e5010000-0000-4000-8000-000000000001';
  p uuid := 'e5010000-0000-4000-8000-000000000002';
  r uuid := 'e5010000-0000-4000-8000-000000000003';
  d date := (now() at time zone 'Asia/Kolkata')::date-4;
  w jsonb; rest numeric; hotel numeric; total numeric; shared numeric; n integer;
begin
  perform set_config('request.jwt.claim.sub',u::text,true);
  execute 'set local role authenticated';
  w:=public.owner_operations_workspace(p,r,d,d+4,d+4,d+4,date_trunc('month',d)::date);
  with entries as (select (x->>'amountPaise')::numeric amount,coalesce(x->>'workspace',case when x->>'source'='hotel' then 'hotel' when x->>'source' in ('pos','online','supplier') then 'restaurant' else 'shared' end) scope from jsonb_array_elements(w->'ledger') x where x->>'kind'='expense')
  select sum(amount) filter(where scope in ('restaurant','shared')),sum(amount) filter(where scope in ('hotel','shared')),sum(amount),sum(amount) filter(where scope='shared'),count(*) into rest,hotel,total,shared,n from entries;
  if row(rest,hotel,total,shared,n) is distinct from row(1099900::numeric,934900::numeric,1534900::numeric,499900::numeric,12) then raise exception 'After-fix reconciliation mismatch: %, %, %, %, %',rest,hotel,total,shared,n;end if;
  if jsonb_array_length(w->'expenses')<>10 then raise exception 'Bill count changed';end if;
  execute 'reset role';
  if (select count(*) from private.owner_expense_allocations a join private.owner_expense_bills b on b.id=a.bill_id where b.property_id=p)<>12 then raise exception 'Allocation count changed';end if;
  if (select count(*) from private.owner_cash_closings c where c.property_id=p and c.locked and c.difference=0)<>5 then raise exception 'Closing count or variance mismatch';end if;
  if exists(select 1 from private.owner_cash_closings c where c.property_id=p and c.source_hash is distinct from (select md5(coalesce(string_agg(to_jsonb(l)::text,'|' order by l.id),'')) from private.owner_ops_ledger(p,c.day,c.day) l)) then raise exception 'Immutable closing source hash changed';end if;
  if has_function_privilege('anon','public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)','execute') then raise exception 'Anonymous workspace access unexpectedly granted';end if;
end
$verify$;
select 'PASS five-day expense RPC before/after, 10 bills, 12 payments, five actual closings, preserved source hashes' as result,6000 as before_restaurant,10999 as after_restaurant,9349 as after_hotel,15349 as hybrid,4999 as corrected,5300 as final_cash;
