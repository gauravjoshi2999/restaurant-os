"""P139: execute exact settlement RPC bodies against transaction-local synthetic tables.
Run only in the disposable CI cashbook database. No provider calls.
"""
import os
from pathlib import Path
import subprocess

if os.environ.get("PGDATABASE") != "bite_cashbook_ci" or os.environ.get("PGHOST") not in ("localhost", "127.0.0.1"):
    raise SystemExit("Disposable cashbook CI database only")

source = (Path(__file__).resolve().parents[1] / "supabase/weekly_settlement_drafts.sql").read_text()
def body(name):
    start = source.index("create or replace function public." + name)
    end = source.index("revoke execute on function public." + name, start)
    return (source[start:end].replace("public.is_platform_admin()", "pg_temp.fixture_admin()")
            .replace("auth.uid()", "pg_temp.fixture_uid()").replace("public.", "pg_temp."))

fixture = r"""begin;
create temp table orders(id uuid primary key,status text,order_date timestamptz) on commit drop;
create temp table order_financials(id uuid primary key,order_id uuid unique,restaurant_id uuid,channel text,food_subtotal numeric(14,2),restaurant_discount numeric(14,2),commission_amount numeric(14,2),provider_fee_actual numeric(14,2),refund_amount_actual numeric(14,2),customer_payable_amount numeric(14,2),payment_status text,settlement_status text) on commit drop;
create temp table restaurant_settlements(id uuid primary key default gen_random_uuid(),restaurant_id uuid,period_start date,period_end date,gross_order_value numeric(14,2),commission_total numeric(14,2),provider_fees_actual numeric(14,2),refunds_actual numeric(14,2),net_payable numeric(14,2),status text,created_by uuid,unique(restaurant_id,period_start,period_end)) on commit drop;
create temp table restaurant_settlement_items(settlement_id uuid,order_financial_id uuid unique,order_amount numeric(14,2),commission_amount numeric(14,2),provider_fee_actual numeric(14,2) not null,refund_amount numeric(14,2)) on commit drop;
create function pg_temp.fixture_uid() returns uuid language sql as $$select '00000000-0000-0000-0000-000000000139'::uuid$$;
create function pg_temp.fixture_admin() returns boolean language sql as $$select current_setting('bite.fixture_admin',true)='on'$$;
set local bite.fixture_admin='on';
create temp table bite_refund_jobs(order_id uuid primary key,status text,provider_status text,amount numeric) on commit drop;
create temp table settlement_results(test text primary key,result text) on commit drop;
"""
tests = r"""insert into pg_temp.orders values ('00000000-0000-0000-0000-000000000001','Completed','2020-01-02 10:00:00+05:30'),('00000000-0000-0000-0000-000000000004','Completed','2019-12-31 19:00:00+00'),('00000000-0000-0000-0000-000000000007','Completed','2020-01-02 10:00:00+05:30'),('00000000-0000-0000-0000-000000000009','Cancelled','2020-01-02 10:00:00+05:30'),('00000000-0000-0000-0000-000000000011','Completed','2020-01-08 10:00:00+05:30');
insert into pg_temp.order_financials values
('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','Own Platform',200,0,20,2,0,200,'paid','not_ready'),
('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000003','Own Platform',100,10,9,0,5,100,'paid','unsettled'),
('00000000-0000-0000-0000-000000000008','00000000-0000-0000-0000-000000000007','00000000-0000-0000-0000-000000000006','Own Platform',400,0,40,null,0,400,'paid','not_ready'),
('00000000-0000-0000-0000-000000000010','00000000-0000-0000-0000-000000000009','00000000-0000-0000-0000-000000000003','Own Platform',500,0,50,null,0,500,'paid','not_ready'),
('00000000-0000-0000-0000-000000000012','00000000-0000-0000-0000-000000000011','00000000-0000-0000-0000-000000000003','Own Platform',600,0,60,null,0,600,'paid','not_ready');
create function pg_temp.interleave_fee() returns trigger language plpgsql as $$begin update pg_temp.order_financials set provider_fee_actual=7 where id='00000000-0000-0000-0000-000000000002'; return new; end$$;
create trigger fixture_interleave before insert on pg_temp.restaurant_settlements for each row execute function pg_temp.interleave_fee();
do $$begin
  begin perform pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2020-01-01','2020-01-07'); raise exception 'unexpected_success';
  exception when others then if sqlerrm not like 'Settlement inputs changed while drafting.%' then raise; end if; end;
  if exists(select 1 from pg_temp.restaurant_settlements) or exists(select 1 from pg_temp.restaurant_settlement_items) then raise exception 'partial settlement'; end if; if not exists(select 1 from pg_temp.order_financials where id='00000000-0000-0000-0000-000000000002' and provider_fee_actual=2 and refund_amount_actual=0 and settlement_status='not_ready') or not exists(select 1 from pg_temp.order_financials where id='00000000-0000-0000-0000-000000000005' and settlement_status='unsettled') then raise exception 'input mutation survived'; end if;
  insert into pg_temp.settlement_results values ('interleaved fee rollback','PASS');
end$$;
drop trigger fixture_interleave on pg_temp.restaurant_settlements;
create function pg_temp.interleave_refund() returns trigger language plpgsql as $$begin update pg_temp.order_financials set refund_amount_actual=10 where id='00000000-0000-0000-0000-000000000002'; return new; end$$;
create trigger fixture_interleave before insert on pg_temp.restaurant_settlements for each row execute function pg_temp.interleave_refund();
do $$begin
  begin perform pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2020-01-01','2020-01-07'); raise exception 'unexpected_success';
  exception when others then if sqlerrm not like 'Settlement inputs changed while drafting.%' then raise; end if; end;
  if exists(select 1 from pg_temp.restaurant_settlements) or exists(select 1 from pg_temp.restaurant_settlement_items) then raise exception 'partial settlement'; end if; if not exists(select 1 from pg_temp.order_financials where id='00000000-0000-0000-0000-000000000002' and provider_fee_actual=2 and refund_amount_actual=0 and settlement_status='not_ready') or not exists(select 1 from pg_temp.order_financials where id='00000000-0000-0000-0000-000000000005' and settlement_status='unsettled') then raise exception 'input mutation survived'; end if;
  insert into pg_temp.settlement_results values ('interleaved refund rollback','PASS');
end$$;
drop trigger fixture_interleave on pg_temp.restaurant_settlements;
update pg_temp.order_financials set provider_fee_actual=null where id='00000000-0000-0000-0000-000000000005';
do $$begin
  begin perform pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2020-01-01','2020-01-07'); raise exception 'unexpected_success';
  exception when others then if sqlerrm not like 'At least one eligible order is missing its actual payment gateway fee.%' then raise; end if; end;
  if exists(select 1 from pg_temp.restaurant_settlements) or exists(select 1 from pg_temp.restaurant_settlement_items) then raise exception 'partial settlement'; end if;
  insert into pg_temp.settlement_results values ('unknown fee','PASS');
end$$;
update pg_temp.order_financials set provider_fee_actual=0,refund_amount_actual=100 where id='00000000-0000-0000-0000-000000000005';
update pg_temp.order_financials set refund_amount_actual=200 where id='00000000-0000-0000-0000-000000000002';
do $$begin
  begin perform pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2020-01-01','2020-01-07'); raise exception 'unexpected_success';
  exception when others then if sqlerrm not like 'Calculated restaurant payable is negative.%' then raise; end if; end;
  if exists(select 1 from pg_temp.restaurant_settlements) or exists(select 1 from pg_temp.restaurant_settlement_items) then raise exception 'partial settlement'; end if;
  insert into pg_temp.settlement_results values ('negative net','PASS');
end$$;
update pg_temp.order_financials set refund_amount_actual=5 where id='00000000-0000-0000-0000-000000000005';
update pg_temp.order_financials set refund_amount_actual=0 where id='00000000-0000-0000-0000-000000000002';
set local bite.fixture_admin='off';
do $$begin
  begin perform pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2020-01-01','2020-01-07'); raise exception 'unexpected_success';
  exception when others then if sqlerrm not like 'Only a signed-in RestaurantOS Super Admin%' then raise; end if; end;
  if exists(select 1 from pg_temp.restaurant_settlements) or exists(select 1 from pg_temp.restaurant_settlement_items) then raise exception 'partial settlement'; end if;
  insert into pg_temp.settlement_results values ('non-admin guard','PASS');
end$$;
set local bite.fixture_admin='on';
do $$declare sid uuid; begin
  sid:=pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2020-01-01','2020-01-07');
  if not exists(select 1 from pg_temp.restaurant_settlements where id=sid and status='draft' and gross_order_value=290 and commission_total=29 and provider_fees_actual=2 and refunds_actual=5 and net_payable=254)
    or (select count(*) from pg_temp.restaurant_settlement_items where settlement_id=sid)<>2
    or (select sum(order_amount-commission_amount-provider_fee_actual-refund_amount) from pg_temp.restaurant_settlement_items where settlement_id=sid)<>254
    or (select count(*) from pg_temp.order_financials where settlement_status='included')<>2
    or not exists(select 1 from pg_temp.restaurant_settlement_items where settlement_id=sid and order_financial_id='00000000-0000-0000-0000-000000000005' and provider_fee_actual=0)
  then raise exception 'header/item mismatch or eligibility error'; end if;
  insert into pg_temp.settlement_results values ('canonical snapshot / IST / zero fee','PASS: header and items 254.00');
end$$;
do $$begin
  begin perform pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2020-01-01','2020-01-07'); raise exception 'unexpected_success';
  exception when others then if sqlerrm not like 'A settlement draft already exists%' then raise; end if; end;
  if (select count(*) from pg_temp.restaurant_settlements)<>1 or (select count(*) from pg_temp.restaurant_settlement_items)<>2 then raise exception 'duplicate settlement'; end if;
  insert into pg_temp.settlement_results values ('duplicate period','PASS');
end$$;
do $$begin
  begin perform pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2019-12-31','2020-01-06'); raise exception 'unexpected_success';
  exception when others then if sqlerrm not like 'No eligible paid and completed%' then raise; end if; end;
  if (select count(*) from pg_temp.restaurant_settlements)<>1 then raise exception 'overlap duplicate'; end if;
  insert into pg_temp.settlement_results values ('overlapping period','PASS');
end$$;
do $$begin
  begin perform pg_temp.record_order_payment_reconciliation('00000000-0000-0000-0000-000000000001',7,0); raise exception 'unexpected_success';
  exception when others then if sqlerrm not like 'Order was already included in a settlement%' then raise; end if; end;
  if not exists(select 1 from pg_temp.order_financials where id='00000000-0000-0000-0000-000000000002' and provider_fee_actual=2 and settlement_status='included') then raise exception 'included fee changed'; end if;
  insert into pg_temp.settlement_results values ('included reconciliation rejected','PASS');
end$$;
select * from pg_temp.settlement_results order by test;
rollback;
"""
subprocess.run(["psql", "-X", "-v", "ON_ERROR_STOP=1"], input=fixture + body("record_order_payment_reconciliation") + body("create_weekly_settlement_draft") + tests, text=True, check=True)


# Independent refund-hold scenario: do not silently omit disputed orders from
# the unique restaurant/week batch. This runs in a separate disposable transaction.
refund_hold_tests = r"""insert into pg_temp.orders values ('00000000-0000-0000-0000-000000000001','Completed','2020-01-02 10:00:00+05:30'),('00000000-0000-0000-0000-000000000004','Completed','2020-01-02 10:00:00+05:30');
insert into pg_temp.order_financials values
('00000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','Own Platform',200,0,20,0,0,200,'paid','not_ready'),
('00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000003','Own Platform',100,0,10,0,0,100,'paid','not_ready');
insert into pg_temp.bite_refund_jobs values ('00000000-0000-0000-0000-000000000004','pending_approval','NOT_INITIATED',1);
do $test$ declare c record; sid uuid; begin
for c in select * from (values ('pending_approval','NOT_INITIATED'),('approved','NOT_INITIATED'),('processing','PENDING'),('submitted','ONHOLD'),('failed','FAILED'),('rejected','PENDING'),('succeeded','SUCCESS')) as x(s,p) loop
 update pg_temp.bite_refund_jobs set status=c.s,provider_status=c.p;
 begin
  perform pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2020-01-01','2020-01-07');
  raise exception 'unexpected_success';
 exception when others then
  if sqlerrm not like 'A refund requires reconciliation%' then raise; end if;
 end;
 if exists(select 1 from pg_temp.restaurant_settlements) or exists(select 1 from pg_temp.restaurant_settlement_items) or (select count(*) from pg_temp.order_financials where settlement_status='not_ready')<>2 then raise exception 'partial settlement or order mutation';end if;
 insert into pg_temp.settlement_results values ('hold '||c.s||' / '||c.p,'PASS: entire week unchanged');
end loop;
update pg_temp.bite_refund_jobs set status='rejected',provider_status='NOT_INITIATED';
sid:=pg_temp.create_weekly_settlement_draft('00000000-0000-0000-0000-000000000003','2020-01-01','2020-01-07');
if (select count(*) from pg_temp.restaurant_settlement_items where settlement_id=sid)<>2 or not exists(select 1 from pg_temp.restaurant_settlements where id=sid and net_payable=270) then raise exception 'resolved draft incorrect';end if;
insert into pg_temp.settlement_results values ('rejected no initiation / canonical full week','PASS: 270.00');
end $test$;
select * from pg_temp.settlement_results order by test;
rollback;
"""
subprocess.run(["psql", "-X", "-v", "ON_ERROR_STOP=1"], input=fixture + body("create_weekly_settlement_draft") + refund_hold_tests, text=True, check=True)
