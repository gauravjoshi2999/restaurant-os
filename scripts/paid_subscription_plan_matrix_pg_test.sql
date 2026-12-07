-- Disposable PostgreSQL only. No production credentials or provider calls.
\set ON_ERROR_STOP on
begin;
do $$begin
 if current_database()<>'bite_subscription_matrix_qa' or to_regclass('public.bite_properties') is not null then
  raise exception 'This test requires a fresh disposable matrix database';
 end if;
end$$;
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create table auth.users(id uuid primary key);
create schema private;
create table public.bite_properties(id uuid primary key,phone text);
create table public.bite_property_members(property_id uuid references public.bite_properties,user_id uuid references auth.users,role text not null,active boolean not null default true,primary key(property_id,user_id));
create table public.platform_admins(user_id uuid primary key references auth.users);
create table public.bite_property_outlets(property_id uuid references public.bite_properties,restaurant_id uuid unique not null);
create table public.bite_rooms(id uuid primary key default gen_random_uuid(),property_id uuid references public.bite_properties,active boolean not null default true);
create table public.orders(id uuid primary key default gen_random_uuid(),restaurant_id uuid not null,channel text,is_demo boolean,order_code text);
\ir ../supabase/migrations/20261128154000_paid_subscription_offers.sql
\ir ../supabase/migrations/20261129163630_paid_subscription_ledger.sql
\ir ../docs/sql/paid_subscription_attempt_lookup_staging.sql
\ir ../docs/sql/paid_subscription_checkout_staging.sql
\ir ../docs/sql/paid_subscription_status_staging.sql
do $qa$
declare v record; p uuid; u uuid; o uuid; request_key uuid; a uuid; recharge uuid; q jsonb; r jsonb; s jsonb;
 starts timestamptz; ends timestamptz; blocked boolean; payid text; first_payment text; serial_id int:=90001; plan_count int:=0;
begin
 if has_function_privilege('authenticated','public.bite_prepare_paid_subscription_checkout(uuid,uuid,uuid,integer,text)','EXECUTE')
 or has_function_privilege('anon','public.bite_record_paid_subscription(uuid,uuid,uuid,text,integer,text)','EXECUTE')
 or has_table_privilege('authenticated','private.bite_paid_subscription_receipts','INSERT') then
  raise exception 'Unsafe subscription client grants';
 end if;
 for v in select * from (values ('starter_year','starter',149900,15,12,1000),('plus_month','plus',39900,30,1,null),('plus_year','plus',399900,30,12,null),('pro_month','pro',69900,60,1,null),('pro_year','pro',699900,60,12,null)) as x(code,tier,paise,rooms,months,quota)
 loop
  p:=gen_random_uuid();u:=gen_random_uuid();o:=gen_random_uuid();request_key:=gen_random_uuid();
  insert into auth.users values(u);
  insert into public.bite_properties values(p,'9999999999');
  insert into public.bite_property_members(property_id,user_id,role) values(p,u,'owner');
  blocked:=false;
  begin perform public.bite_prepare_paid_subscription_checkout(p,u,request_key,1,v.code);
  exception when invalid_parameter_value then blocked:=true;end;
  if not blocked then raise exception 'Disabled plan accepted %',v.code;end if;
  update private.bite_subscription_offers set sale_enabled=true where offer_code=v.code;
  q:=public.bite_prepare_paid_subscription_checkout(p,u,request_key,1,v.code);
  a:=(q->>'attempt_id')::uuid;
  if a is null or (q->>'amount_paise')::int is distinct from v.paise or q->>'currency' is distinct from 'INR'
   or q->>'status' is distinct from 'pending' or q->'offer'->>'tier' is distinct from v.tier
   or (q->'offer'->>'room_limit')::int is distinct from v.rooms or (q->'offer'->>'billing_months')::int is distinct from v.months
   or (q->'offer'->>'pos_bill_limit')::int is distinct from v.quota or q->'offer'->>'hotel_checkout_unlimited' is distinct from 'true'
   or q->'billing_contact'->>'customer_phone' is distinct from '9999999999'
   or exists(select 1 from private.bite_paid_subscription_terms where property_id=p) then raise exception 'Quote/activation mismatch %',v.code;end if;
  update public.bite_properties set phone='8888888888' where id=p;
  if q is distinct from public.bite_prepare_paid_subscription_checkout(p,u,request_key,1,v.code) then raise exception 'Quote retry changed %',v.code;end if;
  s:=public.bite_paid_subscription_status(p,u);
  if s->'pending_checkout'->>'attempt_id' is distinct from a::text then raise exception 'Pending checkout lost %',v.code;end if;
  blocked:=false;
  begin perform public.bite_prepare_paid_subscription_checkout(p,u,gen_random_uuid(),1,v.code);
  exception when invalid_parameter_value then blocked:=true;end;
  if not blocked then raise exception 'Duplicate pending checkout %',v.code;end if;
  blocked:=false;
  begin perform public.bite_record_paid_subscription(p,u,a,'90000',v.paise-1,'INR');
  exception when invalid_parameter_value then blocked:=true;end;
  if not blocked then raise exception 'Wrong amount accepted %',v.code;end if;
  if first_payment is not null then
   blocked:=false;
   begin perform public.bite_record_paid_subscription(p,u,a,first_payment,v.paise,'INR');
   exception when invalid_parameter_value then blocked:=true;end;
   if not blocked then raise exception 'Reused provider payment %',v.code;end if;
  end if;
  payid:=serial_id::text;serial_id:=serial_id+1;
  if first_payment is null then first_payment:=payid;end if;
  -- Disable only this fixture offer after quote; previously started checkout must remain recoverable.
  update private.bite_subscription_offers set sale_enabled=false where offer_code=v.code;
  r:=public.bite_record_paid_subscription(p,u,a,payid,v.paise,'INR');
  if r is distinct from public.bite_record_paid_subscription(p,u,a,payid,v.paise,'INR')
   or (select count(*) from private.bite_paid_subscription_receipts where attempt_id=a)<>1
   or (public.bite_read_paid_subscription_attempt(p,u,a)->'receipt') is distinct from r then raise exception 'Receipt replay mismatch %',v.code;end if;
  select starts_at,ends_at into starts,ends from private.bite_paid_subscription_terms where receipt_id=a;
  if starts is null or ends is distinct from (((starts at time zone 'Asia/Kolkata')+make_interval(months=>v.months)) at time zone 'Asia/Kolkata') then raise exception 'Term expiry mismatch %',v.code;end if;
  s:=public.bite_paid_subscription_status(p,u);
  if s->>'status' is distinct from 'active' or s->'active_term'->>'term_id' is distinct from a::text or s->>'pending_checkout' is not null then raise exception 'Wrong active term %',v.code;end if;
  insert into public.bite_rooms(property_id) select p from generate_series(1,v.rooms);
  blocked:=false;
  begin insert into public.bite_rooms(property_id) values(p);
  exception when raise_exception then if sqlerrm='Active room limit reached for this plan.' then blocked:=true;else raise;end if;end;
  if not blocked then raise exception 'Room limit not enforced %',v.code;end if;
  insert into public.bite_property_outlets values(p,o);
  if v.tier='starter' then
   insert into public.orders(restaurant_id,channel) select o,'POS - Counter' from generate_series(1,1000);
   blocked:=false;
   begin insert into public.orders(restaurant_id,channel) values(o,'POS - Counter');
   exception when raise_exception then if sqlerrm='POS bill limit reached. Recharge to issue another counter bill.' then blocked:=true;else raise;end if;end;
   if not blocked or (select count(*) from private.bite_paid_subscription_bill_usage where term_id=a and bucket='included')<>1000 then raise exception 'Starter quota incorrect';end if;
   update private.bite_subscription_offers set sale_enabled=true where offer_code='pos_recharge_500';
   q:=public.bite_prepare_paid_subscription_checkout(p,u,gen_random_uuid(),1,'pos_recharge_500');
   recharge:=(q->>'attempt_id')::uuid;
   if recharge is null or (q->>'amount_paise')::int is distinct from 19900 or (q->'offer'->>'extra_pos_bills')::int is distinct from 500 or private.bite_paid_recharge_balance(p)<>0 then raise exception 'Recharge quote incorrect';end if;
   blocked:=false;
   begin perform public.bite_record_paid_subscription(p,u,recharge,payid,19900,'INR');
   exception when invalid_parameter_value then blocked:=true;end;
   if not blocked then raise exception 'Starter payment reused for recharge';end if;
   payid:=serial_id::text;serial_id:=serial_id+1;
   r:=public.bite_record_paid_subscription(p,u,recharge,payid,19900,'INR');
   if r is distinct from public.bite_record_paid_subscription(p,u,recharge,payid,19900,'INR')
    or private.bite_paid_recharge_balance(p)<>500 or exists(select from private.bite_paid_subscription_terms where receipt_id=recharge) then raise exception 'Recharge credit/term replay mismatch';end if;
   insert into public.orders(restaurant_id,channel) values(o,'POS - Takeaway');
   if private.bite_paid_recharge_balance(p)<>499 or (select count(*) from private.bite_paid_subscription_bill_usage where term_id=a and bucket='recharge')<>1 then raise exception 'Recharge consumption incorrect';end if;
   raise notice 'PASS pos_recharge_500: INR199 / 500 credits, replay unchanged, 499 after one bill';
  else
   insert into public.orders(restaurant_id,channel) select o,'POS - Counter' from generate_series(1,1001);
   if (select count(*) from private.bite_paid_subscription_bill_usage where term_id=a and bucket='unlimited')<>1001 then raise exception 'Unlimited plan usage mismatch %',v.code;end if;
   blocked:=false;
   begin perform public.bite_prepare_paid_subscription_checkout(p,u,gen_random_uuid(),1,'pos_recharge_500');
   exception when invalid_parameter_value then blocked:=true;end;
   if not blocked then raise exception 'Recharge allowed outside Starter %',v.code;end if;
  end if;
  plan_count:=plan_count+1;
  raise notice 'PASS %: exact INR paise %, % rooms, % months, single receipt, correct bill allowance',v.code,v.paise,v.rooms,v.months;
 end loop;
 if plan_count<>5 or (select count(*) from private.bite_paid_subscription_receipts)<>6 or (select count(*) from private.bite_paid_subscription_terms)<>5 or exists(select from private.bite_paid_subscription_attempts where status='pending') then raise exception 'Matrix total mismatch';end if;
 raise notice 'PASS all 6 offers: 6 receipts, 5 terms, zero pending checkout';
end $qa$;
rollback;
do $$begin
 if to_regclass('private.bite_paid_subscription_attempts') is not null or to_regclass('public.bite_properties') is not null then raise exception 'Fixture rollback failed';end if;
 raise notice 'PASS fixture rollback; no retained test data';
end$$;
