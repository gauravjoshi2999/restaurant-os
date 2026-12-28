-- One synthetic fixture, no provider network access, no transaction initiation.
begin;
set local role authenticated;
do $$begin
 begin
  perform public.bite_record_verified_refund_observation(
   '60000000-0000-0000-0000-000000000001',
   'bite_rf_60000000000000000000000000000001','SUCCESS',174,'INR');
  raise exception 'authenticated browser bypassed service-only grant';
 exception when insufficient_privilege then null; end;
end$$;
reset role;
select set_config('request.jwt.claim.role','service_role',true);
do $$
declare rid uuid:='60000000-0000-0000-0000-000000000001';
        ref text:='bite_rf_60000000000000000000000000000001';
        second uuid:='60000000-0000-0000-0000-000000000002';
        s text;blocked boolean;
begin
 blocked:=false;
 begin perform public.bite_record_verified_refund_observation(rid,ref,'SUCCESS',173,'INR');
 exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'Mismatched refund amount accepted';end if;
 blocked:=false;
 begin perform public.bite_record_verified_refund_observation(rid,ref,'UNKNOWN',174,'INR');
 exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'Unknown refund status accepted';end if;
 -- An independently verified empty Cashfree refund list is NOT a refund,
 -- and must retain the internal request/approval status and zero money.
 s:=public.bite_record_verified_refund_observation(rid,ref,'NOT_INITIATED',174,'INR');
 if s<>'pending_approval' then raise exception 'Not initiated changed internal request state';end if;
 if not exists(select 1 from public.bite_refund_jobs
               where id=rid and provider_status='NOT_INITIATED' and provider_checked_at is not null)
 then raise exception 'No-refund provider evidence was not recorded';end if;
 if (select refund_amount_actual from public.order_financials where order_id='10000000-0000-0000-0000-000000000001')<>0
 then raise exception 'Not initiated incorrectly changed financials';end if;
 s:=public.bite_record_verified_refund_observation(rid,ref,'PENDING',174,'INR');
 if s<>'pending_approval' then raise exception 'Observed pending wrong state';end if;
 if not exists(select 1 from public.bite_refund_jobs
               where id=rid and provider_status='PENDING' and provider_checked_at is not null)
 then raise exception 'Provider pending evidence not saved';end if;
 if (select refund_amount_actual from public.order_financials where order_id='10000000-0000-0000-0000-000000000001')<>0
 then raise exception 'Provider pending incorrectly moved ledger';end if;
 s:=public.bite_record_verified_refund_observation(rid,ref,'NOT_INITIATED',174,'INR');
 if s<>'provider_status_unchanged' then raise exception 'Late no-refund changed previously observed provider pending';end if;
 if (select provider_status from public.bite_refund_jobs where id=rid)<>'PENDING'
 then raise exception 'Previously recorded provider status was lost';end if;
 s:=public.bite_record_verified_refund_observation(rid,ref,'SUCCESS',174,'INR');
 if s<>'succeeded' then raise exception 'Successful externally observed refund failed';end if;
 if not exists(select 1 from public.order_financials where order_id='10000000-0000-0000-0000-000000000001'
               and payment_status='refunded' and refund_amount_actual=174)
 then raise exception 'Refund not reflected in financial ledger';end if;
 -- Retry, out-of-order and repeated webhook must never double count or reverse.
 s:=public.bite_record_verified_refund_observation(rid,ref,'SUCCESS',174,'INR');
 if s<>'succeeded' then raise exception 'Retry not idempotent';end if;
 s:=public.bite_record_verified_refund_observation(rid,ref,'PENDING',174,'INR');
 if s<>'succeeded' then raise exception 'Late event reverted confirmed refund';end if;
 s:=public.bite_record_verified_refund_observation(rid,ref,'NOT_INITIATED',174,'INR');
 if s<>'succeeded' then raise exception 'Late no-refund event reverted SUCCESS';end if;
 if (select refund_amount_actual from public.order_financials where order_id='10000000-0000-0000-0000-000000000001')<>174
 then raise exception 'Duplicate counted refund twice';end if;
 -- Cashfree FAILED is an observed external status, not a new debit.
 update public.bite_refund_jobs set status='submitted' where id=second;
 s:=public.bite_record_verified_refund_observation(
  second,'bite_rf_60000000000000000000000000000002','FAILED',50,'INR');
 if s<>'failed' then raise exception 'Provider FAILED status was not recorded';end if;
 if (select refund_amount_actual from public.order_financials
    where order_id='10000000-0000-0000-0000-000000000002')<>0
 then raise exception 'Failed refund changed financial totals';end if;
 -- Suspicious preexisting ledger balance never receives a guessed second refund.
 update public.order_financials set refund_amount_actual=1
 where order_id='10000000-0000-0000-0000-000000000002';
 blocked:=false;
 begin perform public.bite_record_verified_refund_observation(
  second,'bite_rf_60000000000000000000000000000002','SUCCESS',50,'INR');
 exception when raise_exception then blocked:=true;end;
 if not blocked then raise exception 'Existing refund amount was double counted';end if;
 if (select refund_amount_actual from public.order_financials where order_id='10000000-0000-0000-0000-000000000002')<>1
 then raise exception 'Rejected update changed financials';end if;
 raise notice 'PASS: verified refund is idempotent and preserves provider evidence and no double ledger';
end$$;
rollback;

-- Extend only the isolated CI database with the canonical weekly draft RPC.
do $$begin
  if current_database()<>'bite_refund_sync_qa' then raise exception 'Disposable CI database only'; end if;
end$$;
create schema private;
create function auth.uid() returns uuid language sql stable as
  $$select '90000000-0000-0000-0000-000000000001'::uuid$$;
create function public.is_platform_admin() returns boolean language sql stable as
  $$select current_setting('test.fee_admin',true) is not distinct from 'yes'$$;
alter table public.orders add status text default 'Completed',
  add order_date timestamptz default '2022-02-02 09:00+00';
alter table public.order_financials add channel text default 'Own Platform',
  add is_demo boolean default false,add settlement_status text default 'not_ready',
  add provider_fee_actual numeric(14,2),add food_subtotal numeric default 50,
  add restaurant_discount numeric default 0, add commission_amount numeric default 3;
alter table public.bite_refund_jobs add attempts integer default 0;
create table private.bite_refund_no_reissue_v1(order_id uuid primary key);
create table public.bite_owner_refund_requests(order_id uuid,status text);
create table public.restaurant_order_refunds(order_id uuid);
create table public.restaurant_payout_profiles(restaurant_id uuid primary key,approval_status text);
create table public.restaurant_settlements(
 amount_paid numeric default 0,paid_at timestamptz,provider_reference text,
 id uuid primary key default gen_random_uuid(),restaurant_id uuid,period_start date,period_end date,
 currency text default 'INR',gross_order_value numeric,commission_total numeric,
 provider_fees_actual numeric,refunds_actual numeric,other_adjustments numeric default 0,net_payable numeric,status text,created_by uuid);
create table public.restaurant_settlement_items(
 settlement_id uuid,order_financial_id uuid unique,order_amount numeric,commission_amount numeric,refund_amount numeric);
\ir ../supabase/weekly_settlement_drafts.sql
begin;
\ir ../supabase/merchant_settlement_review_guard_v1.sql
\ir ../supabase/merchant_payout_profile_guard_v1.sql
do $$
declare
 a uuid:='10000000-0000-0000-0000-000000000001';
 b uuid:='10000000-0000-0000-0000-000000000002';
 shop uuid:='20000000-0000-0000-0000-000000000001';
 sid uuid; st text;
begin
 if exists(select from pg_proc p where p.pronamespace='private'::regnamespace
   and (p.proname like 'bite%merchant%' or p.proname='bite_payout_approval_required_v1') and (has_function_privilege('authenticated',p.oid,'execute')
   or has_function_privilege('anon',p.oid,'execute') or has_function_privilege('service_role',p.oid,'execute')))
 then raise exception 'A trigger helper was exposed';end if;
 begin
  perform public.record_order_payment_reconciliation(b,0,0);
  raise exception 'Admin required';
 exception when raise_exception then
  if sqlerrm not like 'Only a signed-in%' then raise;end if;
 end;
 perform set_config('test.fee_admin','yes',true);
 update public.orders set status='Cancelled' where id=a;
 foreach st in array array['approved','pending_approval','processing','submitted','failed','succeeded','rejected'] loop
  update public.bite_refund_jobs set status=st where order_id=b;
  begin
   perform public.record_order_payment_reconciliation(b,0,0);
   raise exception 'Unresolved refund allowed fee entry %',st;
  exception when check_violation then null; end;
 end loop;
 update public.bite_refund_jobs set status='rejected',provider_status='NOT_INITIATED',provider_checked_at=now() where order_id=b;
 insert into private.bite_refund_no_reissue_v1 values (b);
 begin
  perform public.record_order_payment_reconciliation(b,0,0);
  raise exception 'Hold ignored';
 exception when check_violation then null; end;
 delete from private.bite_refund_no_reissue_v1;
 update public.order_financials set payment_status='unpaid' where order_id=b;
 begin
  perform public.record_order_payment_reconciliation(b,0,0);
  raise exception 'Manual fee marked unpaid order paid';
 exception when check_violation then null; end;
 update public.order_financials set payment_status='paid' where order_id=b;
 begin
  perform public.record_order_payment_reconciliation(b,0,1);
  raise exception 'Manual fee injected a refund';
 exception when check_violation then null; end;
 begin
  perform public.record_order_payment_reconciliation(b,'NaN',0);
  raise exception 'Non-finite fee accepted';
 exception when check_violation then null; end;
 insert into public.bite_owner_refund_requests values(b,'pending');
 begin
  perform public.record_order_payment_reconciliation(b,0,0);
  raise exception 'Pending owner request ignored';
 exception when check_violation then null; end;
 delete from public.bite_owner_refund_requests;
 perform public.record_order_payment_reconciliation(b,0,0);
 perform public.record_order_payment_reconciliation(b,0,0);
 begin
  perform public.record_order_payment_reconciliation(b,2,0);
  raise exception 'Existing fee overwritten';
 exception when check_violation then null; end;
 update public.bite_refund_jobs set status='pending_approval' where order_id=b;
 begin
  perform public.create_weekly_settlement_draft(shop,'2022-02-01','2022-02-07');
  raise exception 'Refund in weekly draft';
 exception when check_violation then null; end;
 if exists(select from public.restaurant_settlements) or exists(select from public.restaurant_settlement_items)
 then raise exception 'Partial weekly draft retained';end if;
 update public.bite_refund_jobs set status='rejected' where order_id=b;
 sid:=public.create_weekly_settlement_draft(shop,'2022-02-01','2022-02-07');
 if not exists(select from public.restaurant_settlements where id=sid and net_payable=47)
 then raise exception 'Valid weekly draft failed';end if;
 -- A different restaurant's approval must never count for this draft.
 insert into public.restaurant_payout_profiles values('20000000-0000-0000-0000-000000000002','Approved');
 foreach st in array array['missing','Pending','Rejected'] loop
  if st<>'missing' then
   insert into public.restaurant_payout_profiles values(shop,st)
    on conflict(restaurant_id) do update set approval_status=excluded.approval_status;
  end if;
  begin
   update public.restaurant_settlements set status='pending' where id=sid;
   raise exception 'Unapproved payout destination accepted';
  exception when check_violation then
   if sqlerrm not like 'An approved restaurant%' then raise;end if;
  end;
 end loop;
 update public.restaurant_payout_profiles set approval_status='Approved' where restaurant_id=shop;
 begin
  update public.restaurant_settlements set amount_paid=47 where id=sid;
  raise exception 'Payment amount set without release';
 exception when check_violation then null; end;
 begin
  update public.restaurant_settlements set restaurant_id='20000000-0000-0000-0000-000000000002' where id=sid;
  raise exception 'Draft moved to another restaurant';
 exception when check_violation then null; end;
 begin
  update public.restaurant_settlements set status='pending',net_payable=net_payable+1 where id=sid;
  raise exception 'Incorrect draft total was accepted';
 exception when check_violation then null; end;
 update public.restaurant_settlements set status='pending' where id=sid;
 update public.restaurant_payout_profiles set approval_status='Rejected' where restaurant_id=shop;
 begin
  update public.restaurant_settlements set status='processing' where id=sid;
  raise exception 'Revoked profile accepted';
 exception when check_violation then
  if sqlerrm not like 'An approved restaurant%' then raise;end if;
 end;
 update public.restaurant_payout_profiles set approval_status='Approved' where restaurant_id=shop;
 begin
  update public.restaurant_settlements set status='processing' where id=sid;
  begin
   update public.restaurant_settlements set status='paid',amount_paid=46,provider_reference='fixture',paid_at=now() where id=sid;
   raise exception 'Wrong transfer amount accepted';
  exception when check_violation then null; end;
  begin
   update public.restaurant_settlements set status='paid',amount_paid=47,provider_reference=' ',paid_at=now() where id=sid;
   raise exception 'Missing transfer reference accepted';
  exception when check_violation then null; end;
  update public.restaurant_settlements set status='paid',amount_paid=47,provider_reference='fixture',paid_at=now() where id=sid;
  if not found then raise exception 'Valid synthetic release missing';end if;
  begin
   update public.restaurant_settlements set provider_reference='other' where id=sid;
   raise exception 'Paid transfer reference overwritten';
  exception when check_violation then null; end;
  raise exception sqlstate 'QA001' using message='Undo synthetic release';
 exception when sqlstate 'QA001' then null; end;
 update public.bite_refund_jobs set status='approved' where order_id=b;
 begin
  update public.restaurant_settlements set status='processing' where id=sid;
  raise exception 'Late refund bypassed settlement review';
 exception when check_violation then null; end;
 -- Verified refund observation still works and cannot be reversed by the fee RPC.
 perform set_config('request.jwt.claim.role','service_role',true);
 perform public.bite_record_verified_refund_observation(
   '60000000-0000-0000-0000-000000000001','bite_rf_60000000000000000000000000000001','SUCCESS',174,'INR');
 begin
  perform public.record_order_payment_reconciliation(a,0,0);
  raise exception 'Recorded refund erased';
 exception when check_violation then null; end;
 if not exists(select from public.order_financials where order_id=a and payment_status='refunded'
      and refund_amount_actual=174 and provider_fee_actual is null) then raise exception 'Provider truth lost';end if;
 raise notice 'PASS: merchant fee, draft rollback, late refund, provider observation, release and permissions';
end$$;
rollback;
