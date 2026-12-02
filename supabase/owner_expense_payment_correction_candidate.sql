-- Source-only candidate: correction of a mistakenly recorded expense payment,
-- NOT a supplier refund, money transfer or write-off of a genuine obligation.
-- Apply only after the reviewed manual cashbook and unpaid expense candidates.
begin;
create table private.owner_expense_payment_corrections(
 request_id uuid primary key,property_id uuid not null,restaurant_id uuid,
 bill_id uuid not null,original_allocation_id uuid not null unique,
 replacement_allocation_id uuid,actor_id uuid not null,
 correction_kind text not null check(correction_kind in('edit','void')),
 reason text not null,before_record jsonb not null,after_record jsonb,
 created_at timestamptz not null default now()
);
alter table private.owner_expense_payment_corrections enable row level security;
revoke all on private.owner_expense_payment_corrections from public,anon,authenticated;

-- The snapshot binds the bill, original allocation and its canonical source row.
-- Do not offer correction for detached, mismatched, demo or source-receipted rows.
create or replace function private.owner_expense_payment_correction_snapshot(p_property uuid,p_restaurant uuid,p_bill uuid,p_allocation uuid)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare b private.owner_expense_bills;a private.owner_expense_allocations;e jsonb;
begin
 select * into b from private.owner_expense_bills x where x.id=p_bill and x.property_id=p_property and x.restaurant_id is not distinct from p_restaurant;
 if not found then return null;end if;
 select * into a from private.owner_expense_allocations x where x.id=p_allocation and x.bill_id=b.id;
 if not found or a.method not in('Cash','UPI','Card','Bank Transfer') then return null;end if;
 if b.workspace='restaurant' and a.restaurant_expense_id is not null then
  select to_jsonb(x) into e from public.restaurant_expenses x where x.id=a.restaurant_expense_id and x.restaurant_id=p_restaurant
   and not x.is_demo and nullif(x.bill_path,'') is null and x.amount=a.amount and x.expense_date=a.payment_date and x.payment_method=a.method;
 elsif b.workspace in('hotel','shared') and a.property_expense_id is not null then
  select to_jsonb(x) into e from public.bite_property_expenses x where x.id=a.property_expense_id and x.property_id=p_property
   and x.amount=a.amount and x.expense_date=a.payment_date and x.method=a.method;
 else return null;end if;
 if e is null then return null;end if;
 if not coalesce(private.owner_manual_cashbook_day_open(p_property,b.bill_date),false)
  or not coalesce(private.owner_manual_cashbook_day_open(p_property,a.payment_date),false) then return null;end if;
 return jsonb_build_object('bill',to_jsonb(b),'allocation',to_jsonb(a),'source',e);
end
$fn$;
revoke all on function private.owner_expense_payment_correction_snapshot(uuid,uuid,uuid,uuid) from public,anon,authenticated;

create or replace function private.owner_expense_payment_correction_rows(p_property uuid,p_restaurant uuid,p_expenses jsonb)
returns jsonb language sql stable set search_path='' as $fn$
 with visible as (select (e->>'id')::uuid id from jsonb_array_elements(coalesce(p_expenses,'[]'::jsonb)) e),
 eligible as (select a.id,a.bill_id,a.payment_date,a.amount,a.method,a.reference,
  private.owner_expense_payment_correction_snapshot(p_property,p_restaurant,a.bill_id,a.id) snapshot
  from private.owner_expense_allocations a join visible v on v.id=a.bill_id)
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'billId',bill_id,'day',payment_date,'amountPaise',round(amount*100),'method',method,'reference',reference,'version',md5(snapshot::text)) order by payment_date,id),'[]'::jsonb)
 from eligible where snapshot is not null
$fn$;
revoke all on function private.owner_expense_payment_correction_rows(uuid,uuid,jsonb) from public,anon,authenticated;

do $patch$
declare f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text;t text;a text;z text;
begin
 if f is null or w is null then raise exception 'Required Owner operations functions missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$when p_action in('expense_payment','expense_delete','manual_cashbook_edit','manual_cashbook_delete')then 'financeWrite'$a$;
 z:=$z$when p_action in('expense_payment','expense_delete','manual_cashbook_edit','manual_cashbook_delete','expense_payment_correct')then 'financeWrite'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid expense rights anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action='expense_payment_correct' and (rights->>'finance' is distinct from 'true' or rights->>'financeWrite' is distinct from 'true'
  or (p_restaurant is not null and rights->>'owner' is distinct from 'true')
  or not coalesce(private.owner_manual_cashbook_scope(p_property,p_restaurant),false)) then
  raise exception 'Current property and linked outlet owner required for expense payment correction' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid expense permission anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ elsif p_action='expense_payment' then$a$;
 z:=$z$ elsif p_action='expense_payment_correct' then
  declare
   allocation_id uuid:=nullif(p_payload->>'paymentId','')::uuid;
   correction_kind text:=p_payload->>'correctionKind';
   allocation private.owner_expense_allocations;
   corrected_amount numeric; corrected_day date; lock_day date; corrected_ref text;
   replacement uuid; snapshot jsonb; next_snapshot jsonb; source_uuid uuid; source_locked uuid;
  begin
   if p_payload->>'reviewed' is distinct from 'on' or p_payload->>'mistakenRecord' is distinct from 'on'
    or correction_kind is null or correction_kind not in('edit','void') or allocation_id is null or id is null
    or length(notes) not between 8 and 500 then raise exception 'Confirm that this payment was incorrectly recorded and provide a reason of at least eight characters' using errcode='22023';end if;
   select * into b from private.owner_expense_bills x where x.id=id and x.property_id=p_property and x.restaurant_id is not distinct from p_restaurant for update;
   if not found then raise exception 'Eligible expense bill not found' using errcode='42501';end if;
   select * into allocation from private.owner_expense_allocations x where x.id=allocation_id and x.bill_id=b.id for update;
   if not found then raise exception 'Current payment allocation not found; reopen the bill' using errcode='22023';end if;
   corrected_day:=allocation.payment_date;
   if correction_kind='edit' then
    corrected_amount:=private.owner_ops_amount(p_payload,'amount');corrected_day:=nullif(p_payload->>'day','')::date;
    corrected_ref:=btrim(coalesce(p_payload->>'reference',''));
    if corrected_day is null or corrected_day<b.bill_date or method is null or length(corrected_ref) not between 1 and 250 then raise exception 'Enter the actual corrected payment date, method and reference' using errcode='22023';end if;
    select coalesce(sum(x.amount),0) into paid from private.owner_expense_allocations x where x.bill_id=b.id and x.id<>allocation.id;
    if corrected_amount>b.amount-paid then raise exception 'Corrected payment exceeds remaining expense' using errcode='23514';end if;
   end if;
   for lock_day in select distinct x from unnest(array[b.bill_date,allocation.payment_date,corrected_day]) x order by x loop
    perform private.owner_ops_assert_open_day(p_property,lock_day);
    if not coalesce(private.owner_manual_cashbook_day_open(p_property,lock_day),false) then
     raise exception 'Expense correction requires open business days' using errcode='23514';end if;
   end loop;
   if allocation.restaurant_expense_id is not null then
    source_uuid:=allocation.restaurant_expense_id;
    select x.id into source_locked from public.restaurant_expenses x where x.id=source_uuid and x.restaurant_id=p_restaurant for update;
   else
    source_uuid:=allocation.property_expense_id;
    select x.id into source_locked from public.bite_property_expenses x where x.id=source_uuid and x.property_id=p_property for update;
   end if;
   if source_locked is null then raise exception 'Canonical expense payment unavailable' using errcode='23514';end if;
   snapshot:=private.owner_expense_payment_correction_snapshot(p_property,p_restaurant,b.id,allocation.id);
   if snapshot is null then raise exception 'Payment source is linked, inconsistent, receipted or closed; reviewed correction unavailable' using errcode='23514';end if;
   if p_payload->>'expectedVersion' is distinct from md5(snapshot::text) then raise exception 'Payment changed; reload the current bill' using errcode='22023';end if;
   -- Retain the original payment and canonical source before retiring them.
   -- The allocation FK and existing immutable guard stay intact. Only this
   -- transaction can remove the private allocation; direct clients cannot.
   insert into private.owner_expense_payment_corrections(request_id,property_id,restaurant_id,bill_id,original_allocation_id,actor_id,correction_kind,reason,before_record)
   values(p_request,p_property,p_restaurant,b.id,allocation.id,auth.uid(),correction_kind,notes,snapshot);
   delete from private.owner_expense_allocations x where x.id=allocation.id and x.bill_id=b.id;
   if not found then raise exception 'Original allocation removal not confirmed';end if;
   if allocation.restaurant_expense_id is not null then
    delete from public.restaurant_expenses x where x.id=source_uuid and x.restaurant_id=p_restaurant;
   else
    delete from public.bite_property_expenses x where x.id=source_uuid and x.property_id=p_property;
   end if;
   if not found then raise exception 'Canonical payment correction not confirmed';end if;
   if correction_kind='edit' then
    replacement:=private.owner_ops_expense_pay(b.id,corrected_amount,corrected_day,method,corrected_ref);
    next_snapshot:=private.owner_expense_payment_correction_snapshot(p_property,p_restaurant,b.id,replacement);
    if next_snapshot is null then raise exception 'Replacement payment reconciliation failed';end if;
   end if;
   update private.owner_expense_payment_corrections x set replacement_allocation_id=replacement,after_record=next_snapshot where x.request_id=p_request;
   update private.owner_expense_bills x set updated_at=clock_timestamp() where x.id=b.id;
   before_value:=jsonb_build_object('allocation_id',allocation.id,'canonical_source_id',source_uuid,'amount',allocation.amount,'date',allocation.payment_date,'method',allocation.method,'original_retained',true);
   result:=jsonb_build_object('id',b.id,'paymentId',allocation.id,'replacementPaymentId',replacement,'correctionKind',correction_kind,'ledger_changed',true,'payment_changed',false,'original_retained',true);
   after_value:=result;
  end;
 elsif p_action='expense_payment' then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid expense command anchor changed';end if;execute replace(s,a,z);
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if rights->>'finance'='true' and rights->>'financeWrite'='true' and (p_restaurant is null or rights->>'owner'='true')
   and coalesce(private.owner_manual_cashbook_scope(p_property,p_restaurant),false) then
  out:=out||jsonb_build_object('expensePaymentCorrectionVersion',1,'expensePaymentCorrectionRows',
    private.owner_expense_payment_correction_rows(p_property,p_restaurant,out->'expenses'));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Paid expense workspace anchor changed';end if;execute replace(t,a,z);
end
$patch$;
commit;
