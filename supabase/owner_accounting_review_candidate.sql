-- Read-only reporting projection candidate: never change the existing closing ledger or its hash.
-- Only apply in disposable QA until recovery and deployment gates are satisfied.
begin;
create or replace function private.owner_accounting_review(
 p_property uuid,p_restaurant uuid,p_from date,p_to date
) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare
 rights jsonb; result jsonb; n bigint; unique_n bigint; bad bigint;
 components jsonb; whole_months boolean; supplemental jsonb; month_review jsonb;
begin
 if auth.uid() is null or p_property is null then
  raise exception 'Current property membership required' using errcode='42501';
 end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if (rights->>'finance')::boolean is distinct from true then
  raise exception 'Reporting permission required' using errcode='42501';
 end if;
 if p_from is null or p_to is null or p_from<'2000-01-01'::date or p_to<p_from or p_to-p_from>366
  or p_to>(now() at time zone 'Asia/Kolkata')::date then
  raise exception 'Choose a valid historical/current period of up to 367 days' using errcode='22023';
 end if;
 select count(*),count(distinct id),count(*) filter(where id is null or id='' or day is null or day not between p_from and p_to
 or amount_paise is null or amount_paise<0 or amount_paise>9007199254740991
 or direction is null or direction not in('in','out','noncash'))
 into n,unique_n,bad from private.owner_ops_ledger(p_property,p_from,p_to);
 if n>25000 or n<>unique_n or bad>0 then
  raise exception 'Accounting source has incomplete, duplicate or invalid records; choose a smaller period or review sources' using errcode='22023';
 end if;
 with base as materialized (
  select * from private.owner_ops_ledger(p_property,p_from,p_to)
 ), cash as (
  select c.entry_id,c.source_type,c.category,c.direction,c.entry_date
  from public.restaurant_cashbook_entries c
  where c.entry_date between p_from and p_to
   and exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=c.restaurant_id)
 ), classified as (
  select l.id,l.amount_paise,l.source,l.method,
   case
    when l.kind in('sale','sale-adjustment') and l.direction='noncash' and l.source in('hotel','pos','online')
     then 'recorded_billed_sale'
    when l.id like 'cashbook:%' then
     case
      -- Free-text manual categories are not proof of a sale, expense, or customer receipt.
      when c.source_type='manual' then case l.direction when 'in' then 'manual_in_review' when 'out' then 'manual_out_review' else 'unclassified' end
      when c.source_type in('order_payment','customer_ledger_payment') and l.direction='in'
       then case when l.method in('cash','upi','card','bank') then 'customer_receipt' else 'unverified_receipt_method' end
      when c.source_type='order_refund' and l.direction='out' then 'refund_paid'
      when c.source_type in('purchase','supplier_payment') and l.direction='out' then 'supplier_paid'
      when c.source_type='employee_payment' and l.direction='out'
       then case c.category when 'Employee Advance' then 'staff_advance_paid' when 'Employee Salary' then 'salary_paid' when 'Employee Bonus' then 'bonus_paid' else 'staff_payment_review' end
      when c.source_type='expense' and l.direction='out' then 'expense_paid'
      else 'unclassified' end
    when l.id like 'folio:%' then
     case
      when e.kind='payment' and l.direction='in' then case when l.method in('cash','upi','card','bank') then 'customer_receipt' else 'unverified_receipt_method' end
      when e.kind='advance' and l.direction='in' then 'guest_advance_received'
      when e.kind='deposit_hold' and l.direction='in' then 'deposit_received'
      when e.kind='deposit_return' and l.direction='out' then 'deposit_returned'
      when e.kind='deposit_apply' and l.deposit_applied then 'deposit_applied_noncash'
      when e.kind='refund' and l.direction='out' then 'refund_paid'
      else 'unclassified' end
    when l.id like 'daybook:%' then
     case
      when b.kind='opening' and l.direction='in' then 'opening_balance'
      when b.kind='income' and l.direction='in' then 'other_recorded_income'
      when b.kind='transfer_in' and l.direction='in' then 'transfer_in'
      when b.kind='transfer_out' and l.direction='out' then 'transfer_out'
      when b.kind='expense' and l.direction='out' then 'expense_paid'
      when b.kind='staff_advance' and l.direction='out' then 'staff_advance_paid'
      when b.kind='salary_expense' and l.direction='noncash' then 'salary_accrued'
      when b.kind='salary_payment' and l.direction='out' then 'salary_paid'
      else 'unclassified' end
    when l.id like 'property-expense:%' and l.direction='out' then 'expense_paid'
    else 'unclassified'
   end classification
  from base l
  left join cash c on l.id='cashbook:'||c.entry_id::text and c.entry_date=l.day and c.direction=l.direction
  left join public.bite_daily_book_entries b on l.id='daybook:'||b.id::text and b.property_id=p_property and b.entry_date=l.day
  left join public.bite_folio_entries e on l.id='folio:'||e.id::text and e.property_id=p_property and e.status='confirmed' and private.owner_ops_business_day(e.created_at)=l.day
 ), grouped as (
  select classification,count(*) record_count,sum(amount_paise) amount_paise
  from classified group by classification
 )
 select jsonb_build_object(
  'version',1,'from',p_from,'to',p_to,'record_count',n,
  'basis','source_classification_review_only','business_day_cutoff','11:00 Asia/Kolkata',
  'groups',coalesce((select jsonb_agg(jsonb_build_object('classification',g.classification,'count',g.record_count,'amount_paise',g.amount_paise::text) order by g.classification) from grouped g),'[]'::jsonb),
  'classified_count',coalesce((select sum(record_count) from grouped),0),
  'manual_or_unclassified_count',coalesce((select sum(record_count) from grouped where classification in('manual_in_review','manual_out_review','unclassified','staff_payment_review','unverified_receipt_method')),0),
  'ledger_posted',false,'profit_verified',false,'bank_reconciled',false
 ) into result;
 if (result->>'classified_count')::bigint<>n then
  raise exception 'Accounting source mapping is not one-to-one' using errcode='22023';
 end if;

 -- Full-property evidence, not profit. The bill-date expense basis is independent of payment dates.
 whole_months:=p_from=date_trunc('month',p_from)::date
  and p_to=(date_trunc('month',p_to)+interval '1 month - 1 day')::date;
 with outlets as materialized (
  select distinct restaurant_id from public.bite_property_outlets where property_id=p_property
 ), billed as (
  select source,count(*) as billed_count,sum(amount_paise)::numeric paise
  from private.owner_ops_ledger(p_property,p_from,p_to)
  where kind in('sale','sale-adjustment') and direction='noncash' and source in('hotel','pos','online')
  group by source
 ), bills as materialized (
  select b.id,b.amount,coalesce((select sum(a.amount) from private.owner_expense_allocations a
    where a.bill_id=b.id and a.payment_date<=p_to),0) paid_asof
  from private.owner_expense_bills b where b.property_id=p_property and b.bill_date between p_from and p_to
 ), legacy_restaurant as (
  select e.amount from public.restaurant_expenses e
  where e.restaurant_id in(select restaurant_id from outlets) and not e.is_demo and e.expense_date between p_from and p_to
   and not exists(select 1 from private.owner_expense_allocations a where a.restaurant_expense_id=e.id)
 ), legacy_hotel as (
  select e.amount from public.bite_property_expenses e where e.property_id=p_property and e.expense_date between p_from and p_to
   and not exists(select 1 from private.owner_expense_allocations a where a.property_expense_id=e.id)
 ), manual_costs as (
  select kind,amount from public.bite_daily_book_entries where property_id=p_property
   and entry_date between p_from and p_to and kind in('expense','salary_expense')
 ), payroll as (
  select approved_gross,approved_bonus,approved_deduction
  from public.restaurant_employee_salary_closings c
  where whole_months and c.restaurant_id in(select restaurant_id from outlets)
   and c.period_month between p_from and p_to and c.owner_recalled_at is null
 ), component_rows as (
  select 'hotel_billed' key,coalesce((select b.billed_count from billed b where source='hotel'),0) count_rows,
    coalesce((select paise from billed where source='hotel'),0) paise
  union all select 'pos_billed',coalesce((select b.billed_count from billed b where source='pos'),0),coalesce((select paise from billed where source='pos'),0)
  union all select 'online_food_billed',coalesce((select b.billed_count from billed b where source='online'),0),coalesce((select paise from billed where source='online'),0)
  union all select 'expense_bills_incurred',count(*),coalesce(sum(amount)*100,0) from bills
  union all select 'selected_bills_paid_asof',count(*) filter(where paid_asof>0),coalesce(sum(paid_asof)*100,0) from bills
  union all select 'selected_bills_due_asof',count(*) filter(where amount>paid_asof),coalesce(sum(greatest(amount-paid_asof,0))*100,0) from bills
  union all select 'legacy_restaurant_expense',count(*),coalesce(sum(amount)*100,0) from legacy_restaurant
  union all select 'legacy_hotel_expense',count(*),coalesce(sum(amount)*100,0) from legacy_hotel
  union all select 'manual_expense',count(*),coalesce(sum(amount)*100,0) from manual_costs where kind='expense'
  union all select 'manual_salary_accrued',count(*),coalesce(sum(amount)*100,0) from manual_costs where kind='salary_expense'
  union all select 'approved_salary_gross',count(*),coalesce(sum(approved_gross)*100,0) from payroll where whole_months
  having whole_months
  union all select 'approved_salary_bonus',count(*),coalesce(sum(approved_bonus)*100,0) from payroll where whole_months
  having whole_months
  union all select 'approved_salary_deductions',count(*),coalesce(sum(approved_deduction)*100,0) from payroll where whole_months
  having whole_months
 )
 select jsonb_build_object(
  'basis','period_source_evidence_only','scope','combined_property','full_payroll_months',whole_months,
  'rows',coalesce((select jsonb_agg(jsonb_build_object('key',key,'count',count_rows,'amount_paise',round(paise,0)::text) order by key) from component_rows),'[]'),
  'invalid_expense_allocations',(select count(*) from bills where paid_asof<0 or paid_asof>amount),
  'net_profit',null,'profit_verified',false
 ) into components;
 -- Do not hide a corrupt allocation by silently flooring the due balance.
 if (components->>'invalid_expense_allocations')::bigint>0 then
  raise exception 'Expense allocation exceeds the original bill; review the source' using errcode='22023';
 end if;

 -- Read recorded evidence on the original source's date basis, not today's price/rate.
 -- Null means no usable observations; partial known sums are explicitly not complete totals.
 with outlets as materialized (
  select distinct restaurant_id from public.bite_property_outlets where property_id=p_property
 ), sales as materialized (
  select l.ref,l.source from private.owner_ops_ledger(p_property,p_from,p_to) l
   where l.kind in('sale','sale-adjustment') and l.direction='noncash'
 ), online as (
  select s.ref,f.tax_amount,f.commission_amount,f.provider_fee_actual,f.refund_amount_actual
  from sales s left join public.order_financials f on f.order_id::text=s.ref
   and f.restaurant_id in(select restaurant_id from outlets) and not f.is_demo and f.currency='INR'
   and f.payment_status in('paid','partially_refunded','refunded')
  where s.source='online'
 ), hotel as (
  select s.ref,case when jsonb_typeof(f.invoice_snapshot->'gst')='array'
   then f.invoice_snapshot->'gst' end gst
  from sales s join public.bite_folios f on f.id::text=s.ref and f.property_id=p_property
   where s.source='hotel'
 ), hotel_tax as (
  select h.ref,case when jsonb_array_length(h.gst)>0 and not exists(
   select 1 from jsonb_array_elements(h.gst) x
   where jsonb_typeof(x->'cgst') is distinct from 'number' or jsonb_typeof(x->'sgst') is distinct from 'number'
  ) then (select sum((x->>'cgst')::numeric+(x->>'sgst')::numeric) from jsonb_array_elements(h.gst)x) end amount
  from hotel h
 ), stock as (
  select m.id,m.movement_type,m.quantity,m.unit_cost,
   exists(select 1 from private.owner_recipe_use_movements lm
    join private.owner_recipe_uses u on u.id=lm.use_id
    where lm.movement_id=m.id and lm.item_id=m.inventory_item_id
     and u.property_id=p_property and u.restaurant_id=m.restaurant_id and u.day=m.movement_date
     and u.status='applied' and m.owner_recipe_use_id=u.id) recipe
  from public.restaurant_stock_movements m
  where m.restaurant_id in(select restaurant_id from outlets) and m.movement_date between p_from and p_to
 ), settlement as (
  select s.id,s.commission_total,s.provider_fees_actual,s.net_payable,s.status,s.paid_at,
   r.received_amount,r.matched,r.review_date,r.expected_net
  from public.restaurant_settlements s left join private.owner_settlement_reviews r
   on r.settlement_id=s.id and r.restaurant_id=s.restaurant_id
  where s.restaurant_id in(select restaurant_id from outlets) and s.currency='INR'
   and s.period_end between p_from and p_to
 ), evidence_rows as (
  select 'hotel_invoice_gst' key,amount from hotel_tax
  union all select 'standalone_pos_tax_missing',null::numeric from sales where source='pos'
  union all select 'online_recorded_tax',tax_amount from online
  union all select 'online_recorded_commission',commission_amount from online
  union all select 'online_provider_fee',provider_fee_actual from online
  union all select 'online_provider_refund',refund_amount_actual from online
  union all select 'recipe_recorded_cost',case when unit_cost>0 and quantity>0 then round(quantity*unit_cost,2) end from stock where recipe and movement_type='adjustment_out'
  union all select 'waste_recorded_cost',case when unit_cost>0 and quantity>0 then round(quantity*unit_cost,2) end from stock where movement_type='wastage'
  union all select 'other_stock_out_cost',case when unit_cost>0 and quantity>0 then round(quantity*unit_cost,2) end from stock where movement_type='adjustment_out' and not recipe
  union all select 'settlement_recorded_commission',commission_total from settlement
  union all select 'settlement_recorded_provider_fee',provider_fees_actual from settlement
  union all select 'settlement_expected_net',net_payable from settlement
  union all select 'settlement_owner_matched_receipt',case when matched and review_date<=p_to and expected_net=net_payable and received_amount=net_payable then received_amount end from settlement
 ), keys as (
  select unnest(array['hotel_invoice_gst','standalone_pos_tax_missing','online_recorded_tax','online_recorded_commission','online_provider_fee','online_provider_refund','recipe_recorded_cost','waste_recorded_cost','other_stock_out_cost','settlement_recorded_commission','settlement_recorded_provider_fee','settlement_expected_net','settlement_owner_matched_receipt']) key
 ), totals as (
  select k.key,count(e.key) source_count,count(e.amount) filter(where e.amount>=0 and e.amount<=90071992547409.91) known_count,
   sum(e.amount) filter(where e.amount>=0 and e.amount<=90071992547409.91) amount
   from keys k left join evidence_rows e on e.key=k.key group by k.key
 )
 select jsonb_build_object('basis','recorded_source_evidence_only','rows',
  jsonb_agg(jsonb_build_object('key',t.key,'count',t.source_count,'known_count',t.known_count,
    'amount_paise',case when t.known_count>0 then round(t.amount*100,0)::text else null end) order by t.key),
  'external_ota_reconciled',false,'inventory_valuation_verified',false,'statutory_tax_verified',false,
  'settlement_historical_asof_verified',false,'profit_verified',false) into supplemental from totals t;

 -- This is a read-only monthly preparation review, not a period lock or verified P&L.
 -- Reuse the exact daily closing source hash; never recompute it with a different projection.
 with days as (
  select generate_series(p_from::timestamp,p_to::timestamp,interval '1 day')::date as day
 ), ledger as materialized (
  select * from private.owner_ops_ledger(p_property,p_from,p_to)
 ), hashes as (
  select l.day,md5(coalesce(string_agg(to_jsonb(l)::text,'|' order by l.id),'')) source_hash,
   jsonb_agg(to_jsonb(l) order by l.id) snapshot,
   coalesce(sum(case when l.method='cash' and not l.deposit_applied and l.direction='in' then l.amount_paise
     when l.method='cash' and not l.deposit_applied and l.direction='out' then -l.amount_paise else 0 end),0)/100 cash_delta,
   count(*) filter(where l.method='cash' and not l.deposit_applied and l.direction in('in','out')) cash_rows
  from ledger l group by l.day
 ), daily as (
  select d.day,coalesce(h.cash_rows,0)>0 cash_activity,
   c.id is not null locked,c.difference,
   -- Keep the v1 response field, but flag any inconsistency in saved closing evidence.
   c.id is not null and (
    c.source_hash is distinct from coalesce(h.source_hash,md5(''))
    or c.snapshot is distinct from coalesce(h.snapshot,'[]'::jsonb)
    or c.expected_cash is distinct from c.opening_cash+coalesce(h.cash_delta,0)
    or c.difference is distinct from c.counted_cash-c.expected_cash
   ) changed_source,
   exists(select 1 from private.owner_cash_closings x where x.property_id=p_property and x.day=d.day and not x.locked) reopened,
   (exists(select 1 from public.bite_property_shift_closings x where x.property_id=p_property and x.shift_date=d.day)
    or exists(select 1 from public.restaurant_cashbook_closings x where x.close_date=d.day and exists(
     select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=x.restaurant_id))) legacy_record,
   (select count(*) from public.bite_folio_entries e where e.property_id=p_property and e.status='pending'
     and e.kind in('payment','advance','deposit_hold','refund','deposit_return') and private.owner_ops_business_day(e.created_at)=d.day) pending_receipts
  from days d left join hashes h on h.day=d.day
  left join private.owner_cash_closings c on c.property_id=p_property and c.day=d.day and c.locked
 ), history as materialized (
  select h.entry_kind,h.record_date,h.received_date,h.received_amount,h.amount
  from public.bite_owner_historical_entries h where
   ((h.entry_kind='room' and h.property_id=p_property) or
    (h.entry_kind='pos' and exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=h.restaurant_id)))
   and (h.record_date between p_from and p_to or h.received_date between p_from and p_to)
 )
 select jsonb_build_object(
  'basis','monthly_preparation_only','from',p_from,'to',p_to,
  'single_calendar_month',p_from=date_trunc('month',p_from)::date and p_to=(p_from+interval '1 month - 1 day')::date,
  'period_ended',p_to<private.owner_ops_business_day(now()),
  'days',p_to-p_from+1,
  'cash_activity_days',count(*) filter(where d.cash_activity),
  'locked_days',count(*) filter(where d.locked),
  'cash_days_without_current_close',count(*) filter(where d.cash_activity and not d.locked),
  'changed_locked_days',count(*) filter(where d.changed_source),
  'variance_days',count(*) filter(where d.locked and d.difference<>0),
  'reopened_days',count(*) filter(where d.reopened),
  'legacy_record_days',count(*) filter(where d.legacy_record),
  'pending_receipts',coalesce(sum(d.pending_receipts),0),
  'history_room_bills',(select count(*) from history h where h.entry_kind='room' and h.record_date between p_from and p_to),
  'history_pos_bills',(select count(*) from history h where h.entry_kind='pos' and h.record_date between p_from and p_to),
  'history_dated_receipts',(select count(*) from history h where h.received_amount>0 and h.received_date between p_from and p_to),
  'history_undated_receipts',(select count(*) from history h where h.received_amount>0 and h.received_date is null and h.record_date between p_from and p_to),
  -- Historical register amounts are reference metadata only. Do not post or
  -- combine the distinct service-date and actual receipt-date projections.
  'history_room_billed_paise',(select trunc(coalesce(sum(h.amount),0)*100)::text from history h where h.entry_kind='room' and h.record_date between p_from and p_to),
  'history_pos_billed_paise',(select trunc(coalesce(sum(h.amount),0)*100)::text from history h where h.entry_kind='pos' and h.record_date between p_from and p_to),
  'history_dated_received_paise',(select trunc(coalesce(sum(h.received_amount),0)*100)::text from history h where h.received_amount>0 and h.received_date between p_from and p_to),
  'history_undated_received_paise',(select trunc(coalesce(sum(h.received_amount),0)*100)::text from history h where h.received_amount>0 and h.received_date is null and h.record_date between p_from and p_to),
  'review_days',coalesce(jsonb_agg(jsonb_build_object('day',d.day,'missing_close',d.cash_activity and not d.locked,
   'changed_source',d.changed_source,'variance',d.locked and d.difference<>0,'reopened',d.reopened,
   'legacy_record',d.legacy_record,'pending_receipts',d.pending_receipts) order by d.day)
   filter(where (d.cash_activity and not d.locked) or d.changed_source or (d.locked and d.difference<>0)
   or d.reopened or d.legacy_record or d.pending_receipts>0),'[]'),
  'bank_reconciled',false,'historical_postings_verified',false,'profit_verified',false,
  'month_locked',false,'final_close_available',false
 ) into month_review from daily d;
 return result||jsonb_build_object('period_components',components,'supplemental_evidence',supplemental,'monthly_preparation',month_review);
end
$fn$;
revoke all on function private.owner_accounting_review(uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function private.owner_accounting_review(uuid,uuid,date,date) to authenticated;

-- Public invoker wrapper, no arbitrary source IDs or privileged writes. Internal helper repeats auth checks.
create or replace function public.owner_accounting_review(p_property uuid,p_restaurant uuid,p_from date,p_to date)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.owner_accounting_review(p_property,p_restaurant,p_from,p_to)
$$;
revoke all on function public.owner_accounting_review(uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function public.owner_accounting_review(uuid,uuid,date,date) to authenticated;

-- Older workspaces omit the field. The client therefore stays usable during a
-- frontend-first rollout. Preserve subsequent workspace extensions on upgrade.
do $capability$
declare
 workspace regprocedure := 'public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)'::regprocedure;
 definition text := pg_get_functiondef(workspace);
 anchor constant text := ' return out;';
 marker constant text := 'accountingReviewVersion';
 capability constant text := $patch$ if rights->>'finance'='true' and to_regprocedure('public.owner_accounting_review(uuid,uuid,date,date)') is not null then
  out:=out||jsonb_build_object('accountingReviewVersion',1);
 end if;$patch$;
 addition constant text := capability||E'\n'||anchor;
begin
 -- A later reviewed workspace extension may be inserted before return out.
 -- Recognize the exact existing block only, with exactly one capability marker.
 if length(definition)-length(replace(definition,capability,''))=length(capability)
    and length(definition)-length(replace(definition,marker,''))=length(marker) then return; end if;
 if strpos(definition,marker)>0 or length(definition)-length(replace(definition,anchor,''))<>length(anchor) then
  raise exception 'Accounting review workspace capability anchor changed';
 end if;
 execute replace(definition,anchor,addition);
end;
$capability$;
commit;
