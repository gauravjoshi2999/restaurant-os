-- Disposable acceptance. The transaction rolls back both the fixtures and enabled sale flags.
begin;

insert into auth.users(id) values
 ('21210000-0000-4000-8000-000000000001'),('21210000-0000-4000-8000-000000000002');
insert into public.bite_property_members(property_id,user_id,role) values
 ('f7130000-0000-4000-8000-000000000001','21210000-0000-4000-8000-000000000001','owner'),
 ('f7130000-0000-4000-8000-000000000001','21210000-0000-4000-8000-000000000002','receptionist'),
 ('f7130000-0000-4000-8000-000000000002','21210000-0000-4000-8000-000000000002','owner');

do $$
begin
 if has_function_privilege('authenticated','public.bite_prepare_paid_subscription(uuid,uuid,uuid,integer,text)','EXECUTE')
  or has_function_privilege('authenticated','public.bite_record_paid_subscription(uuid,uuid,uuid,text,integer,text)','EXECUTE')
  or has_function_privilege('anon','public.bite_close_unpaid_subscription(uuid,uuid,uuid)','EXECUTE')
  or has_table_privilege('service_role','private.bite_paid_subscription_receipts','INSERT') then
  raise exception 'Paid ledger permission boundary is too broad';
 end if;
 begin
  perform public.bite_prepare_paid_subscription('f7130000-0000-4000-8000-000000000001',
   '21210000-0000-4000-8000-000000000001',gen_random_uuid(),1,'starter_year');
  raise exception 'A disabled offer allowed production checkout';
 exception when invalid_parameter_value then null;
 end;
end;
$$;

update private.bite_subscription_offers set sale_enabled=true where catalog_version=1;

do $$
declare
 property uuid:='f7130000-0000-4000-8000-000000000001';
 other_property uuid:='f7130000-0000-4000-8000-000000000002';
 owner_id uuid:='21210000-0000-4000-8000-000000000001';
 other_owner uuid:='21210000-0000-4000-8000-000000000002';
 request_id uuid:=gen_random_uuid();
 checkout jsonb;
 receipt jsonb;
 attempt_id uuid;
 recharge_id uuid;
 renewal_id uuid;
 closed_id uuid;
 outlet uuid:=gen_random_uuid();
 issued_order uuid:=gen_random_uuid();
begin
 begin
  perform public.bite_prepare_paid_subscription(property,other_owner,gen_random_uuid(),1,'starter_year');
  raise exception 'Reception could open a paid checkout';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.bite_prepare_paid_subscription(property,owner_id,gen_random_uuid(),1,'pos_recharge_500');
  raise exception 'Recharge was accepted without Starter';
 exception when invalid_parameter_value then null;
 end;

 checkout:=public.bite_prepare_paid_subscription(property,owner_id,request_id,1,'starter_year');
 attempt_id:=(checkout->>'attempt_id')::uuid;
 if attempt_id is null or not (checkout @> '{"amount_paise":149900,"currency":"INR","status":"pending"}') then
  raise exception 'Starter price was not frozen';
 end if;
 if checkout is distinct from public.bite_prepare_paid_subscription(property,owner_id,request_id,1,'starter_year') then
  raise exception 'Request retry did not recover the original checkout';
 end if;
 begin
  perform public.bite_prepare_paid_subscription(property,owner_id,gen_random_uuid(),1,'plus_month');
  raise exception 'A second payable order opened before reconciliation';
 exception when invalid_parameter_value then null;
 end;
 begin
  perform public.bite_record_paid_subscription(other_property,other_owner,attempt_id,'10001',149900,'INR');
  raise exception 'Wrong property recorded the checkout';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.bite_record_paid_subscription(property,owner_id,attempt_id,'10001',100,'INR');
  raise exception 'Mismatched amount issued an entitlement';
 exception when invalid_parameter_value then null;
 end;

 -- Closing sales or changing the catalog must not strand a valid earlier payment.
 update private.bite_subscription_offers set amount_paise=150000,sale_enabled=false
 where catalog_version=1 and offer_code='starter_year';
 receipt:=public.bite_record_paid_subscription(property,owner_id,attempt_id,'10001',149900,'INR');
 if receipt is distinct from public.bite_record_paid_subscription(property,owner_id,attempt_id,'10001',149900,'INR')
  or not (receipt->'offer' @> '{"amount_paise":149900,"pos_bill_limit":1000,"room_limit":15}')
  or (select count(*) from private.bite_paid_subscription_terms where receipt_id=attempt_id)<>1
  or public.bite_close_unpaid_subscription(property,owner_id,attempt_id) then
  raise exception 'Saved payment was duplicated, closed or repriced';
 end if;

 insert into public.bite_property_outlets(property_id,restaurant_id) values(property,outlet);
 insert into public.bite_rooms(property_id) select property from generate_series(1,15);
 begin
  insert into public.bite_rooms(property_id) values(property);
  raise exception 'Plan created an additional active room' using errcode='P9999';
 exception when raise_exception then
  if sqlerrm<>'Active room limit reached for this plan.' then raise; end if;
 end;
 insert into public.bite_rooms(property_id,active) values(property,false);
 update public.bite_rooms set active=true where id=(
  select id from public.bite_rooms where property_id=property and active limit 1
 );

 insert into private.bite_paid_subscription_bill_usage(order_id,property_id,term_id,bucket)
  select gen_random_uuid(),property,attempt_id,'included' from generate_series(1,1000);
 begin
  insert into public.orders(restaurant_id,channel) values(outlet,'POS - Counter');
  raise exception 'POS issued a bill past the paid allowance' using errcode='P9999';
 exception when raise_exception then
  if sqlerrm<>'POS bill limit reached. Recharge to issue another counter bill.' then raise; end if;
 end;
 insert into public.orders(restaurant_id,channel,is_demo) values(outlet,'POS - Counter',true);
 insert into public.orders(restaurant_id,channel) values(outlet,'Website');
 perform set_config('bite.staff_room_charge_scope',property::text,true);
 insert into public.orders(restaurant_id,channel,order_code) values(outlet,'POS - Counter','POS-ROOM-TEST');
 perform set_config('bite.staff_room_charge_scope','',true);
 if (select count(*) from private.bite_paid_subscription_bill_usage where term_id=attempt_id)<>1000 then
  raise exception 'Demo, website or room charges consumed POS quota';
 end if;

 recharge_id:=(public.bite_prepare_paid_subscription(property,owner_id,gen_random_uuid(),1,'pos_recharge_500')->>'attempt_id')::uuid;
 begin
  perform public.bite_record_paid_subscription(property,owner_id,recharge_id,'10001',19900,'INR');
  raise exception 'Provider payment was reused on a separate recharge';
 exception when invalid_parameter_value then null;
 end;
 receipt:=public.bite_record_paid_subscription(property,owner_id,recharge_id,'10002',19900,'INR');
 if receipt is distinct from public.bite_record_paid_subscription(property,owner_id,recharge_id,'10002',19900,'INR')
  or not (receipt->'offer' @> '{"extra_pos_bills":500}')
  or exists(select from private.bite_paid_subscription_terms where receipt_id=recharge_id) then
  raise exception 'Recharge receipt duplicated, or recharge changed the term';
 end if;

 insert into public.orders(id,restaurant_id,channel) values(issued_order,outlet,'POS - Takeaway');
 update public.orders as o set order_code='REPRINT' where o.id=issued_order;
 if private.bite_paid_recharge_balance(property)<>499
  or (select count(*) from private.bite_paid_subscription_bill_usage u where u.order_id=issued_order and u.bucket='recharge')<>1 then
  raise exception 'Paid recharge did not count the new bill once';
 end if;

 renewal_id:=(public.bite_prepare_paid_subscription(property,owner_id,gen_random_uuid(),1,'plus_month')->>'attempt_id')::uuid;
 perform public.bite_record_paid_subscription(property,owner_id,renewal_id,'10003',39900,'INR');
 if (select starts_at from private.bite_paid_subscription_terms where receipt_id=renewal_id)
  is distinct from (select ends_at from private.bite_paid_subscription_terms where receipt_id=attempt_id) then
  raise exception 'A future plan changed the current paid term';
 end if;
 begin
  perform public.bite_prepare_paid_subscription(property,owner_id,gen_random_uuid(),1,'pro_month');
  raise exception 'Another new plan overlapped the scheduled change';
 exception when invalid_parameter_value then null;
 end;

 closed_id:=(public.bite_prepare_paid_subscription(other_property,other_owner,gen_random_uuid(),1,'plus_month')->>'attempt_id')::uuid;
 if not public.bite_close_unpaid_subscription(other_property,other_owner,closed_id) then
  raise exception 'Provider-closed checkout could not be retired';
 end if;
 begin
  perform public.bite_record_paid_subscription(other_property,other_owner,closed_id,'10004',39900,'INR');
  raise exception 'A closed attempt accepted new evidence';
 exception when invalid_parameter_value then null;
 end;
 if (select count(*) from private.bite_paid_subscription_receipts)<>3 then
  raise exception 'Paid ledger receipt count did not reconcile';
 end if;
 raise notice 'PASS: disabled sales, tenant privileges, frozen prices, one receipt, recharge, queued term, bill allowance and room limit';
end;
$$;
rollback;
