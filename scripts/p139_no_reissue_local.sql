-- Disposable PostgreSQL only. No outside connection, live identifiers or provider adapter.
\set ON_ERROR_STOP on
select current_database()='p139_local_hold_review' and
       not exists(select from pg_namespace where nspname in ('auth','private')) and
       not exists(select from pg_class where relnamespace='public'::regnamespace) as empty_lab \gset
\if :empty_lab
\else
  \echo 'Expected a new empty local lab'
  select 1/0;
\endif
create role anon;
create role authenticated;
create role service_role;
create schema auth;
create schema private;
create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
create table public.orders(
 id uuid primary key,customer_id uuid,restaurant_id uuid,amount numeric,channel text,is_demo boolean,status text);
create table public.bite_live_checkout_intents(
 id uuid primary key,activated_order_id uuid,customer_id uuid,restaurant_id uuid,amount numeric,
 status text,currency text,provider_order_id text);
create table public.order_financials(
 id uuid primary key,order_id uuid,restaurant_id uuid,channel text,is_demo boolean,currency text,
 customer_payable_amount numeric,payment_status text,settlement_status text,refund_amount_actual numeric);
create table public.restaurant_settlement_items(order_financial_id uuid);
create table public.bite_refund_jobs(
 id uuid primary key,order_id uuid unique,restaurant_id uuid,customer_id uuid,amount numeric,
 provider_refund_id text unique,provider_status text,provider_checked_at timestamptz,status text,
 attempts int,approved_at timestamptz,approved_by uuid,auto_authorized_at timestamptz,auto_rule text,
 updated_at timestamptz,last_error text);
insert into public.orders select gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),12.50,
 'Own Platform',false,'Cancelled' from generate_series(1,2);
insert into public.order_financials select gen_random_uuid(),id,restaurant_id,channel,is_demo,
 'INR',amount,'paid','not_ready',0 from public.orders;
insert into public.bite_live_checkout_intents
 select intent,id,customer_id,restaurant_id,amount,'activated','INR','bite_live_'||replace(intent::text,'-','')
 from (select gen_random_uuid() intent,o.* from public.orders o) s;
insert into public.bite_refund_jobs
 select gen_random_uuid(),id,restaurant_id,customer_id,amount,'bite_rf_'||replace(id::text,'-',''),
 'NOT_INITIATED',now(),'pending_approval',0,null,null,null,null,now(),null from public.orders;
create temp table p139_reviewed_hold as
 select j.id job_id,j.order_id,encode(sha256(convert_to('bite-p139-merchant-20261212/'||i.provider_order_id,'UTF8')),'hex') merchant_sha256,
        (i.amount*100)::bigint amount_paise
 from public.bite_refund_jobs j join public.bite_live_checkout_intents i on i.activated_order_id=j.order_id
 order by j.id limit 1;
\ir ../supabase/verified_refund_observation_candidate.sql
\ir ../docs/sql/p139_no_reissue_candidate.sql
set request.jwt.claim.role='service_role';
do $test$
declare
  held uuid := (select job_id from pg_temp.p139_reviewed_hold);
  ref text := (select provider_refund_id from public.bite_refund_jobs where id=held);
  status_seen text;
  attempt text;
begin
  if (select count(*) from private.bite_refund_no_reissue_v1)<>1
     or has_table_privilege('authenticated','private.bite_refund_no_reissue_v1','select')
     or has_table_privilege('service_role','private.bite_refund_no_reissue_v1','delete') then
    raise exception 'Wrong scope or grants';
  end if;
  foreach attempt in array array[
    $a$update public.bite_refund_jobs set status='approved',approved_by=gen_random_uuid(),approved_at=now() where id=$1$a$,
    $a$update public.bite_refund_jobs set status='rejected' where id=$1$a$,
    $a$update public.bite_refund_jobs set auto_authorized_at=now() where id=$1$a$,
    $a$update public.bite_refund_jobs set attempts=1,status='processing' where id=$1$a$,
    $a$update public.bite_refund_jobs set amount=1 where id=$1$a$,
    $a$update public.bite_refund_jobs set status='succeeded',provider_status='SUCCESS' where id=$1$a$,
    $a$delete from public.bite_refund_jobs where id=$1$a$
  ] loop
    begin
      execute attempt using held;
      raise exception 'An unsafe state transition escaped the hold';
    exception when check_violation then
      if sqlerrm <> 'Refund is on a no-reissue hold' then raise; end if;
    end;
  end loop;
  update public.bite_refund_jobs set status='approved' where id<>held;
  if not found then raise exception 'Unrelated review was blocked'; end if;
  status_seen:=public.bite_record_verified_refund_observation(held,ref,'NOT_INITIATED',12.50,'INR');
  if status_seen is distinct from 'pending_approval' then raise exception 'Observation changed the decision'; end if;
  status_seen:=public.bite_record_verified_refund_observation(held,ref,'SUCCESS',12.50,'INR');
  if status_seen is distinct from 'succeeded' or
     not exists (select from public.bite_refund_jobs j join public.order_financials f on f.order_id=j.order_id
       where j.id=held and j.attempts=0 and j.approved_at is null and f.refund_amount_actual=12.50
         and f.payment_status='refunded') then raise exception 'Verified observation path blocked'; end if;
end
$test$;
select 'P139_NO_REISSUE_LOCAL_GUARD_VERIFIED' as local_result;
