-- Read-only isolated candidate. Never posts, closes or reopens a day/month.
-- Uses the exact existing Professional daily closing snapshot/hash algorithm.
begin;
create or replace function private.owner_month_cash_integrity(p_property uuid,p_restaurant uuid,p_month date)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid();rights jsonb;last_day date;today date:=private.owner_ops_business_day(now());out jsonb;
begin
 if actor is null or p_property is null then raise exception 'Current property owner required' using errcode='42501';end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if private.bite_property_role(p_property) is distinct from 'owner' or rights->>'finance' is distinct from 'true'
  or (p_restaurant is not null and rights->>'owner' is distinct from 'true')
  or exists(select 1 from public.bite_property_outlets o where o.property_id=p_property
   and not exists(select 1 from public.restaurant_members m where m.restaurant_id=o.restaurant_id and m.user_id=actor and m.role='owner')) then
  raise exception 'Property-wide owner financial review required' using errcode='42501';end if;
 if p_month is null or p_month<'2000-01-01'::date or p_month<>date_trunc('month',p_month::timestamp)::date or p_month>=today then
  raise exception 'Choose a completed business month starting on day one' using errcode='22023';end if;
 last_day:=(p_month+interval '1 month' - interval '1 day')::date;
 if last_day>=today then raise exception 'Choose a completed business month' using errcode='22023';end if;
 with dates as (select p_month+i as day from generate_series(0,last_day-p_month)i),
 ledger as materialized (select * from private.owner_ops_ledger(p_property,p_month,last_day)),
 current_rows as (
  select l.day,count(*) as row_count,count(distinct l.id) as distinct_count,
   jsonb_agg(to_jsonb(l) order by l.id) as entries,
   md5(string_agg(to_jsonb(l)::text,'|' order by l.id)) as source_hash,
   coalesce(sum(case when l.method='cash' and not l.deposit_applied and l.direction='in' then l.amount_paise
       when l.method='cash' and not l.deposit_applied and l.direction='out' then -l.amount_paise else 0 end),0)/100 as cash_delta
   from ledger l group by l.day
 ), close_counts as (
  select c.day,count(*) filter(where c.locked) as active_count,count(*) filter(where not c.locked) as reopened_count
   from private.owner_cash_closings c where c.property_id=p_property and c.day between p_month and last_day group by c.day
 ), pending as (
  select private.owner_ops_business_day(e.created_at) as day,count(*) as n from public.bite_folio_entries e
   where e.property_id=p_property and e.status='pending' and e.kind in('payment','advance','deposit_hold','refund','deposit_return')
    and private.owner_ops_business_day(e.created_at) between p_month and last_day group by 1
 ), legacy as (
  select z.day,count(*) as n from (
   select c.shift_date as day from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date between p_month and last_day
   union all
   select c.close_date as day from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id
    where o.property_id=p_property and c.close_date between p_month and last_day
  )z group by z.day
 ), comparisons as (
  select dt.day,coalesce(l.row_count,0) as row_count,coalesce(l.row_count,0)<>coalesce(l.distinct_count,0) as duplicate_source_ids,
   coalesce(cc.active_count,0) as active_count,coalesce(cc.reopened_count,0) as reopened_count,
   case when c.id is null then null else c.snapshot is not distinct from coalesce(l.entries,'[]'::jsonb) end as snapshot_matches,
   case when c.id is null then null else c.source_hash is not distinct from coalesce(l.source_hash,md5('')) end as hash_matches,
   case when c.id is null then null else c.expected_cash is not distinct from c.opening_cash+coalesce(l.cash_delta,0)
    and c.difference is not distinct from c.counted_cash-c.expected_cash end as arithmetic_matches,
   case when c.id is null then null else c.difference<>0 end as has_variance,
   coalesce(p.n,0) as pending_receipts,coalesce(g.n,0) as legacy_records
  from dates dt left join current_rows l on l.day=dt.day left join close_counts cc on cc.day=dt.day
   left join lateral(select c.* from private.owner_cash_closings c where c.property_id=p_property and c.day=dt.day and c.locked
    order by c.created_at desc,c.id limit 1)c on true
   left join pending p on p.day=dt.day left join legacy g on g.day=dt.day
 ), classified as (
  select q.*,case when q.active_count>1 or q.duplicate_source_ids then 'ambiguous'
   when q.active_count=0 and q.reopened_count>0 then 'reopened'
   when q.active_count=0 then 'missing'
   when q.snapshot_matches is not true or q.hash_matches is not true or q.arithmetic_matches is not true then 'changed'
   else 'consistent' end as status from comparisons q
 )
 select jsonb_build_object('version',1,'property_id',p_property,'month',p_month,'days',count(*),
  'consistent_days',count(*) filter(where status='consistent'),'changed_days',count(*) filter(where status='changed'),
  'missing_days',count(*) filter(where status='missing'),'reopened_days',count(*) filter(where status='reopened'),
  'ambiguous_days',count(*) filter(where status='ambiguous'),'variance_days',count(*) filter(where has_variance),
  'pending_receipt_days',count(*) filter(where pending_receipts>0),'legacy_record_days',count(*) filter(where legacy_records>0),
  'rows',jsonb_agg(to_jsonb(classified) order by day),'review_only',true,'month_lock_available',false)
 into out from classified;
 return out;
end
$fn$;
revoke all on function private.owner_month_cash_integrity(uuid,uuid,date) from public,anon,authenticated;
grant execute on function private.owner_month_cash_integrity(uuid,uuid,date) to authenticated;
create or replace function public.owner_month_cash_integrity(p_property uuid,p_restaurant uuid,p_month date)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.owner_month_cash_integrity(p_property,p_restaurant,p_month)
$$;
revoke all on function public.owner_month_cash_integrity(uuid,uuid,date) from public,anon,authenticated;
grant execute on function public.owner_month_cash_integrity(uuid,uuid,date) to authenticated;
commit;
