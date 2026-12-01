-- Read-only reporting projection candidate: never change the existing closing ledger or its hash.
-- Only apply in disposable QA until recovery and deployment gates are satisfied.
begin;
create or replace function private.owner_accounting_review(
 p_property uuid,p_restaurant uuid,p_from date,p_to date
) returns jsonb
language plpgsql stable security definer set search_path='' as $fn$
declare
 rights jsonb; result jsonb; n bigint; unique_n bigint; bad bigint;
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
 return result;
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
commit;
