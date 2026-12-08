-- Synthetic source fixtures with actual candidate accounting and closing RPCs.
-- This verifies seven-day ledger integration, not actual operator/provider acceptance.
\set ON_ERROR_STOP on
begin;
set local timezone='Asia/Kolkata';
do $test$
declare
 u uuid:=gen_random_uuid(); p uuid:=gen_random_uuid(); r uuid:=gen_random_uuid(); cust uuid:=gen_random_uuid();
 fs uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 pos uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()];
 room_order uuid:=gen_random_uuid(); online_order uuid:=gen_random_uuid(); pending_id uuid:=gen_random_uuid();
 d date:=private.owner_ops_business_day(now())-7;
 n integer; b record; w jsonb; z jsonb; review jsonb; payload jsonb; req uuid; shared_bill uuid;
 opening_cash numeric:=5000; closing_cash numeric; sales numeric; cash_in numeric; cash_out numeric; elec_in numeric; elec_out numeric; hotel_due numeric; pos_due numeric;
 sale_expected numeric[]:=array[800,2300,500,1400,900,2100,550];
 ci numeric[]:=array[1400,700,0,900,1100,1400,0]; co numeric[]:=array[150,200,0,250,0,0,0];
 ei numeric[]:=array[200,900,1100,0,300,300,500]; eo numeric[]:=array[0,120,0,200,200,350,0];
 deposits numeric[]:=array[300,0,200,0,0,0,0];
 pos_amounts numeric[]:=array[800,700,500,400,900,600,300];
 pos_cash numeric[]:=array[500,700,0,300,600,600,0]; pos_elec numeric[]:=array[200,0,500,0,300,0,300];
begin
 if current_database()<>'bite_p142_seven_day_qa' then raise exception 'Disposable QA database required';end if;
 insert into auth.users(id) values(u);
 insert into public.restaurants(id,name,created_by) values(r,'Synthetic P142 outlet',u);
 insert into public.bite_properties(id,business_id,name,business_type,capabilities) values(p,p,'Synthetic P142 hotel','hybrid',array['reporting','inventory','staff_management','expenses','restaurant_pos','restaurant_menu','hotel_rooms','folios']);
 insert into public.bite_property_outlets values(p,r);
 insert into public.bite_property_members(property_id,user_id,role) values(p,u,'owner');
 insert into public.restaurant_members(restaurant_id,user_id,role) values(r,u,'owner');
 perform set_config('request.jwt.claim.sub',u::text,true);
 insert into public.restaurant_customers(id,restaurant_id,full_name,created_by) values(cust,r,'Synthetic credit customer',u);
 -- Representative canonical source rows. Do not rerun already-passed check-in/POS suites.
 insert into public.bite_folios(id,property_id,stay_id,status,invoice_number,invoice_snapshot,settled_at)
 select fs[v.i],p,gen_random_uuid(),case when v.i<4 then 'settled' else 'open' end,
 case when v.i<4 then 'SYNTH-P142-'||v.i end,
 case when v.i<4 then jsonb_build_object('totals',jsonb_build_object('charges',v.amount)) end,
 case when v.i=1 then ((d+2)+time '10:59') at time zone 'Asia/Kolkata'
      when v.i<4 then ((d+v.off)+time '14:00') at time zone 'Asia/Kolkata' end
 from (values(1,1600,1),(2,1000,3),(3,1500,5),(4,700,6))v(i,amount,off);
 for n in 1..7 loop
  insert into public.orders(id,restaurant_id,order_code,channel,amount,status,order_date,created_by,restaurant_customer_id)
  values(pos[n],r,'SYNTH-P142-POS-'||n,'POS - Counter',pos_amounts[n],'Completed',((d+n-1)+time '11:00') at time zone 'Asia/Kolkata',u,case when n in(1,4) then cust end);
  if pos_cash[n]>0 then
   insert into public.restaurant_order_payments(order_id,restaurant_id,amount,payment_method,payment_date,created_by) values(pos[n],r,pos_cash[n],'Cash',d+n-1,u);
  end if;
  if pos_elec[n]>0 then
   insert into public.restaurant_order_payments(order_id,restaurant_id,amount,payment_method,payment_date,created_by) values(pos[n],r,pos_elec[n],case when n=5 then 'Card' else 'UPI' end,d+n-1,u);
  end if;
 end loop;
 -- Earlier POS credit received on Day 6; Day 4 credit remains outstanding.
 insert into public.restaurant_order_payments(order_id,restaurant_id,amount,payment_method,payment_date,created_by) values(pos[1],r,100,'Cash',d+5,u);
 insert into public.orders(id,restaurant_id,order_code,channel,amount,status,order_date,created_by)
 values(room_order,r,'SYNTH-P142-ROOM-FOOD','POS - Counter',200,'Completed',((d+1)+time '14:00') at time zone 'Asia/Kolkata',u),
 (online_order,r,'SYNTH-P142-ONLINE','Own Platform',275,'Completed',((d+6)+time '14:00') at time zone 'Asia/Kolkata',u);
 -- Online marketplace food revenue only; no invented payout or cash receipt.
 insert into public.order_financials(order_id,restaurant_id,channel,food_subtotal,commissionable_food_value,commission_rate,commission_amount,delivery_fee,customer_payable_amount,payment_status)
 values(online_order,r,'Own Platform',250,250,10,25,25,275,'paid');
 for b in select * from (values
 (1,0,'charge','room',1400,null::text,false),(1,0,'advance','payment',600,'Cash',false),(1,0,'deposit_hold','deposit',300,'Cash',false),
 (1,1,'charge','food',200,null,true),(1,1,'deposit_apply','deposit',100,'Cash',false),(1,1,'deposit_return','deposit',200,'Cash',false),(1,1,'payment','payment',900,'UPI',false),
 (2,2,'charge','room',1000,null,false),(2,2,'advance','payment',400,'UPI',false),(2,2,'deposit_hold','deposit',200,'UPI',false),
 (2,3,'payment','payment',600,'Cash',false),(2,3,'deposit_return','deposit',200,'UPI',false),
 (3,4,'charge','room',1500,null,false),(3,4,'advance','payment',500,'Cash',false),
 (3,5,'payment','payment',700,'Cash',false),(3,5,'payment','payment',300,'UPI',false),
 (4,6,'charge','room',700,null,false),(4,6,'advance','payment',200,'UPI',false)
 )v(i,off,kind,cat,amount,method,linked) loop
  insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,source_order_id,created_by,created_at)
  values(p,fs[b.i],b.kind,b.cat,'Synthetic '||b.kind,b.amount,b.method,case when b.linked then room_order end,u,((d+b.off)+time '14:00') at time zone 'Asia/Kolkata');
 end loop;
 insert into public.bite_folio_entries(id,property_id,folio_id,kind,category,description,amount,method,status,created_by,created_at)
 values(pending_id,p,fs[4],'payment','payment','Synthetic pending receipt',500,'UPI','pending',u,((d+6)+time '14:00') at time zone 'Asia/Kolkata');
 execute 'set local role authenticated';
 for b in select * from(values (0,'Kitchen',150,'restaurant','cash'),(1,'Housekeeping',120,'hotel','upi'),(2,'Shared utility',600,'shared','unpaid'),(4,'Restaurant supplies',200,'restaurant','bank'),(6,'Hotel repair due',180,'hotel','unpaid'))v(off,title,amount,scope,method) loop
  z:=public.owner_operations_command(p,r,'expense_save',jsonb_build_object('day',d+b.off,'title',b.title,'amount',b.amount,'workspace',b.scope,'category','Other','initialMethod',b.method,'note','Synthetic integrated week'),gen_random_uuid());
  if b.scope='shared' then shared_bill:=(z->>'id')::uuid;end if;
 end loop;
 perform public.owner_operations_command(p,r,'expense_payment',jsonb_build_object('id',shared_bill,'day',d+3,'amount','250','method','cash','reference','Synthetic part 1'),gen_random_uuid());
 perform public.owner_operations_command(p,r,'expense_payment',jsonb_build_object('id',shared_bill,'day',d+5,'amount','350','method','bank','reference','Synthetic part 2'),gen_random_uuid());
 for n in 1..7 loop
  w:=public.owner_operations_workspace(p,r,d,d+n-1,d+n-1,d+n-1,date_trunc('month',d+n-1)::date);
  select coalesce(sum((x->>'amountPaise')::numeric) filter(where x->>'kind'='sale'),0)/100,
   coalesce(sum((x->>'amountPaise')::numeric) filter(where x->>'direction'='in' and x->>'method'='cash'),0)/100,
   coalesce(sum((x->>'amountPaise')::numeric) filter(where x->>'direction'='out' and x->>'method'='cash' and not (x->>'depositApplied')::boolean),0)/100,
   coalesce(sum((x->>'amountPaise')::numeric) filter(where x->>'direction'='in' and x->>'method' in('upi','card','bank')),0)/100,
   coalesce(sum((x->>'amountPaise')::numeric) filter(where x->>'direction'='out' and x->>'method' in('upi','card','bank') and not (x->>'depositApplied')::boolean),0)/100
  into sales,cash_in,cash_out,elec_in,elec_out
  from jsonb_array_elements(w->'ledger') x where x->>'day'=(d+n-1)::text;
  if row(sales,cash_in,cash_out,elec_in,elec_out) is distinct from row(sale_expected[n],ci[n],co[n],ei[n],eo[n]) then raise exception 'Day % amount mismatch: sale/cash in/out/electronic in/out %/%/%/%/%',n,sales,cash_in,cash_out,elec_in,elec_out;end if;
  if (w->>'depositHeldPaise')::numeric is distinct from deposits[n]*100 then raise exception 'Day % deposit balance mismatch',n;end if;
  if n>1 and (w->'cashSnapshots'->(d+n-1)::text->>'openingPaise')::numeric is distinct from opening_cash*100 then raise exception 'Day % opening carry-forward mismatch',n;end if;
  closing_cash:=opening_cash+cash_in-cash_out;req:=gen_random_uuid();
  payload:=jsonb_build_object('day',d+n-1,'reviewed','on','sourceHash',w->'cashSnapshots'->(d+n-1)::text->>'sourceHash','opening',opening_cash,'countedPaise',closing_cash*100,'expectedPaise',closing_cash*100,'note','Synthetic counted drawer');
  if n=7 then
   begin perform public.owner_operations_command(p,r,'cash_close',payload,req);raise exception 'FAIL pending receipt accepted';
   exception when others then if sqlerrm not like '%Confirm or resolve pending receipts%' then raise;end if;end;
   execute 'reset role';update public.bite_folio_entries set status='void' where id=pending_id and status='pending';execute 'set local role authenticated';
   raise notice 'PASS day 7 pending receipt blocks closing; voided fixture creates no money';
  end if;
  z:=public.owner_operations_command(p,r,'cash_close',payload,req);
  if public.owner_operations_command(p,r,'cash_close',payload,req) is distinct from z then raise exception 'Closing replay mismatch day %',n;end if;
  raise notice 'PASS day %: sale %, opening %, cash in %, cash out %, electronic in %, electronic out %, closing %, deposit held %',n,sales,opening_cash,cash_in,cash_out,elec_in,elec_out,closing_cash,deposits[n];
  opening_cash:=closing_cash;
 end loop;
 review:=public.owner_accounting_review(p,r,d,d+6);
 if (review->'monthly_preparation'->>'locked_days')::int is distinct from 7
 or (review->'monthly_preparation'->>'changed_locked_days')::int is distinct from 0
 or (review->'monthly_preparation'->>'variance_days')::int is distinct from 0
 or (review->'monthly_preparation'->>'pending_receipts')::int is distinct from 0
 or (review->>'manual_or_unclassified_count')::int is distinct from 0
 or (review->>'record_count')::int is distinct from (review->>'classified_count')::int
 or (review->>'bank_reconciled')::boolean is distinct from false then raise exception 'Seven-day source review mismatch: %',review;end if;
 for b in select * from(values ('hotel_billed',410000),('pos_billed',420000),('online_food_billed',25000),('expense_bills_incurred',125000),('selected_bills_paid_asof',107000),('selected_bills_due_asof',18000))v(key,paise) loop
  if (select (x->>'amount_paise')::numeric from jsonb_array_elements(review->'period_components'->'rows')x where x->>'key'=b.key) is distinct from b.paise::numeric then raise exception 'Period component mismatch: %',b.key;end if;
 end loop;
 for b in select * from(values ('guest_advance_received',170000),('customer_receipt',660000),('deposit_received',50000),('deposit_returned',40000),('deposit_applied_noncash',10000),('expense_paid',107000),('recorded_billed_sale',855000))v(key,paise) loop
  if (select (x->>'amount_paise')::numeric from jsonb_array_elements(review->'groups')x where x->>'classification'=b.key) is distinct from b.paise::numeric then raise exception 'Accounting group mismatch: %',b.key;end if;
 end loop;
 execute 'reset role';
 if opening_cash<>9900 or (select count(*) from private.owner_cash_closings c where c.property_id=p and c.locked and c.difference=0)<>7
 or exists(select 1 from private.owner_cash_closings c where c.property_id=p and c.source_hash is distinct from (select md5(coalesce(string_agg(to_jsonb(l)::text,'|' order by l.id),'')) from private.owner_ops_ledger(p,c.day,c.day) l)) then raise exception 'Final cash/closing evidence mismatch';end if;
 select balance into pos_due from public.restaurant_customer_balances where customer_id=cust and restaurant_id=r;
 select sum(case when kind='charge' then amount when kind in('payment','advance','deposit_apply') then -amount else 0 end) into hotel_due from public.bite_folio_entries where property_id=p and status='confirmed';
 if row(pos_due,hotel_due) is distinct from row(100::numeric,500::numeric) then raise exception 'Dues mismatch: %/%',pos_due,hotel_due;end if;
 raise notice 'PASS seven-day combined source review: 8550 sales, 8300 customer receipts incl advance, 500 deposit received / 400 returned / 100 applied, 1250 expenses / 1070 paid / 180 due, 100 POS due / 500 hotel due, 9900 closing cash, seven immutable zero-variance closings';
end
$test$;
rollback;
do $cleanup$
begin
 if exists(select 1 from auth.users) or exists(select 1 from public.bite_properties) or exists(select 1 from private.owner_cash_closings) then raise exception 'Synthetic fixture rows retained';end if;
 raise notice 'PASS rollback: zero retained fixture users, properties and closings';
end
$cleanup$;
