-- Disposable-tested candidate, NOT a production migration.
-- Correct a wrongly recorded Professional salary/advance payment, not a real refund.
begin;
create table private.owner_staff_payment_corrections(
 request_id uuid primary key,property_id uuid not null,restaurant_id uuid not null,
 employee_id uuid not null,original_payment_id uuid not null unique,replacement_payment_id uuid unique,
 kind text not null check(kind in('edit','void')),reason text not null,
 before_record jsonb not null,after_record jsonb,actor_id uuid not null,created_at timestamptz not null default now()
);
alter table private.owner_staff_payment_corrections enable row level security;
revoke all on private.owner_staff_payment_corrections from public,anon,authenticated;

create or replace function private.owner_staff_payment_scope(p_property uuid,p_restaurant uuid)
returns boolean language sql stable set search_path='' as $fn$
 select auth.uid() is not null and p_restaurant is not null and private.bite_property_role(p_property)='owner'
  and exists(select 1 from public.restaurant_members x where x.restaurant_id=p_restaurant and x.user_id=auth.uid() and x.role='owner')
  and exists(select 1 from public.bite_property_outlets x where x.property_id=p_property and x.restaurant_id=p_restaurant)
  and not exists(select 1 from public.bite_property_outlets x where x.restaurant_id=p_restaurant and x.property_id<>p_property)
$fn$;
revoke all on function private.owner_staff_payment_scope(uuid,uuid) from public,anon,authenticated;

create or replace function private.owner_staff_payment_period_eligible(p_restaurant uuid,p_employee uuid,p_month date,p_type text,p_day date,p_created timestamptz)
returns boolean language sql stable set search_path='' as $fn$
 select case when p_type='Salary' then exists(
  select 1 from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant
   and c.employee_id=p_employee and c.period_month=p_month and c.owner_recalled_at is null
   and p_created>c.approved_at)
 when p_type='Advance' then
  not exists(select 1 from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant
   and c.employee_id=p_employee and c.owner_recalled_at is null
   and (c.period_month=p_month or (c.period_month+interval '1 month')::date>p_day))
  and not exists(select 1 from private.owner_payroll_drafts d join private.owner_payroll_draft_lines l on l.draft_id=d.id
   where d.restaurant_id=p_restaurant and l.employee_id=p_employee
   and (d.month=p_month or (d.month+interval '1 month')::date>p_day))
 else false end
$fn$;
revoke all on function private.owner_staff_payment_period_eligible(uuid,uuid,date,text,date,timestamptz) from public,anon,authenticated;

create or replace function private.owner_staff_payment_snapshot(p_property uuid,p_restaurant uuid,p_id uuid)
returns jsonb language plpgsql stable set search_path='' as $fn$
declare ep public.restaurant_employee_payments; proof boolean;
begin
 select * into ep from public.restaurant_employee_payments x where x.id=p_id and x.restaurant_id=p_restaurant
  and x.period_month is not null and x.period_month=date_trunc('month',x.period_month)::date
  and x.payment_type in('Salary','Advance') and x.payment_method in('Cash','UPI','Card','Bank Transfer');
 if not found then return null;end if;
 select exists(select 1 from private.owner_operation_requests q where q.request_id=ep.id
   and q.property_id=p_property and q.restaurant_id=p_restaurant
   and ((q.action=case when ep.payment_type='Salary' then 'salary_payment' else 'staff_advance' end and q.result->>'id'=ep.id::text)
     or (q.action='staff_payment_correct' and q.result->>'replacementId'=ep.id::text))) into proof;
 if not proof or not coalesce(private.owner_staff_payment_period_eligible(p_restaurant,ep.employee_id,ep.period_month,ep.payment_type,ep.payment_date,ep.created_at),false)
   or not coalesce(private.owner_manual_cashbook_day_open(p_property,ep.payment_date),false) then return null;end if;
 return to_jsonb(ep);
end
$fn$;
revoke all on function private.owner_staff_payment_snapshot(uuid,uuid,uuid) from public,anon,authenticated;

do $patch$
declare f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text;t text;a text;z text;
begin
 if f is null or w is null then raise exception 'Required Owner operations functions missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$when p_action in('payroll_prepare','payroll_line','payroll_approve','payroll_recall','staff_advance','salary_payment')then 'payroll'$a$;
 z:=$z$when p_action in('payroll_prepare','payroll_line','payroll_approve','payroll_recall','staff_advance','salary_payment','staff_payment_correct')then 'payroll'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Staff payment permission anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action='staff_payment_correct' and (rights->>'finance' is distinct from 'true' or not coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false)) then
  raise exception 'Current property and outlet owner required for staff payment correction' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Staff payment authorization anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ elsif p_action in('staff_advance','salary_payment')then$a$;
 z:=$z$ elsif p_action='staff_payment_correct' then
  declare ep public.restaurant_employee_payments; candidate jsonb;new_row jsonb;
   correction text:=p_payload->>'correctionKind';new_day date;lock_day date;new_amount numeric;new_reference text;replacement uuid;
  begin
   if id is null or correction is null or correction not in('edit','void') or p_payload->>'reviewed' is distinct from 'on'
    or p_payload->>'mistakenRecord' is distinct from 'on' or length(notes) not between 8 and 500 then
    raise exception 'Confirm an incorrect staff payment record and enter a clear correction reason' using errcode='22023';end if;
   -- Match the payroll approval and insert lock order: property, employee, then payment.
   select x.employee_id into eid from public.restaurant_employee_payments x where x.id=id and x.restaurant_id=p_restaurant;
   if not found then raise exception 'Current staff payment unavailable' using errcode='22023';end if;
   perform 1 from public.restaurant_employees x where x.id=eid and x.restaurant_id=p_restaurant for update;
   if not found then raise exception 'Current employee unavailable' using errcode='42501';end if;
   select * into ep from public.restaurant_employee_payments x where x.id=id and x.restaurant_id=p_restaurant and x.employee_id=eid for update;
   if not found then raise exception 'Current staff payment unavailable' using errcode='22023';end if;
   candidate:=private.owner_staff_payment_snapshot(p_property,p_restaurant,id);
   if candidate is null then raise exception 'Staff payment is legacy, approved advance, draft-linked, closed or not eligible' using errcode='23514';end if;
   if p_payload->>'expectedVersion' is distinct from md5(candidate::text) then raise exception 'Staff payment changed; reload the current record' using errcode='22023';end if;
   new_day:=ep.payment_date;
   if correction='edit' then
    new_day:=nullif(p_payload->>'day','')::date;new_amount:=private.owner_ops_amount(p_payload,'amount');new_reference:=btrim(coalesce(p_payload->>'reference',''));
    if new_day is null or method is null or length(new_reference) not between 3 and 250 then raise exception 'Enter actual corrected payment details' using errcode='22023';end if;
    if not coalesce(private.owner_staff_payment_period_eligible(p_restaurant,eid,ep.period_month,ep.payment_type,new_day,ep.created_at),false) then
     raise exception 'Corrected advance date would affect an approved or prepared salary month' using errcode='23514';end if;
   end if;
   for lock_day in select distinct x from unnest(array[ep.payment_date,new_day]) x order by x loop
    perform private.owner_ops_assert_open_day(p_property,lock_day);
    if not coalesce(private.owner_manual_cashbook_day_open(p_property,lock_day),false) then
     raise exception 'Staff correction requires open business days' using errcode='23514';end if;
   end loop;
   if not coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false)
     or candidate is distinct from private.owner_staff_payment_snapshot(p_property,p_restaurant,id) then
    raise exception 'Staff payment or permission changed' using errcode='23514';end if;
   insert into private.owner_staff_payment_corrections(request_id,property_id,restaurant_id,employee_id,original_payment_id,kind,reason,before_record,actor_id)
    values(p_request,p_property,p_restaurant,eid,id,correction,notes,candidate,auth.uid());
   delete from public.restaurant_employee_payments x where x.id=id and x.restaurant_id=p_restaurant;
   if not found then raise exception 'Original staff payment retirement not confirmed';end if;
   if correction='edit' then
    -- Canonical INSERT invokes the existing approved salary payment cap; a failed
    -- insertion rolls back the original deletion and archive atomically.
    insert into public.restaurant_employee_payments(id,restaurant_id,employee_id,payment_date,period_month,payment_type,amount,payment_method,reference,notes,created_by)
     values(p_request,p_restaurant,eid,new_day,ep.period_month,ep.payment_type,new_amount,method,new_reference,'Owner Professional corrected erroneous record',auth.uid())
     returning restaurant_employee_payments.id,to_jsonb(restaurant_employee_payments.*) into replacement,new_row;
    if replacement is null then raise exception 'Replacement staff payment not confirmed';end if;
   end if;
   update private.owner_staff_payment_corrections x set replacement_payment_id=replacement,after_record=new_row where x.request_id=p_request;
   before_value:=candidate;after_value:=coalesce(new_row,jsonb_build_object('voided',true));
   result:=jsonb_build_object('id',id,'replacementId',replacement,'correctionKind',correction,'ledger_changed',true,'payment_changed',false,'original_retained',true);
  end;
 elsif p_action in('staff_advance','salary_payment')then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Staff payment command anchor changed';end if;execute replace(s,a,z);
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if rights->>'finance'='true' and rights->>'payroll'='true' and coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false) then
  out:=out||jsonb_build_object('staffPaymentCorrectionVersion',1,'staffPaymentCorrectionRows',coalesce((
   select jsonb_agg(jsonb_build_object('id',ep.id,'staffId',ep.employee_id,'month',to_char(ep.period_month,'YYYY-MM'),
    'day',ep.payment_date,'kind',ep.payment_type,'amountPaise',round(ep.amount*100),'method',ep.payment_method,'reference',ep.reference,'version',md5(snap.value::text)) order by ep.payment_date,ep.id)
   from public.restaurant_employee_payments ep
   cross join lateral (select private.owner_staff_payment_snapshot(p_property,p_restaurant,ep.id) value) snap
   where ep.restaurant_id=p_restaurant and (ep.payment_type='Advance' or (ep.payment_type='Salary' and ep.period_month=m)) and snap.value is not null
  ),'[]'::jsonb));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Staff payment workspace anchor changed';end if;execute replace(t,a,z);
end
$patch$;
commit;
