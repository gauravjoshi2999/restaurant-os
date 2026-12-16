-- Apply only after reviewed migration/recovery approval.
begin;
-- Review-only candidate P120/P123. Not in migrations; NEVER apply before P140 recovery.
-- Preserve cancelled leave history and existing permission/recorded-by guards.
create extension if not exists btree_gist with schema extensions;
set local search_path=pg_catalog,extensions,public;
alter table public.restaurant_employee_leaves
 add constraint bite_approved_leave_no_overlap
 exclude using gist (restaurant_id with =,employee_id with =,daterange(start_date,end_date,'[]') with &&)
 where (status='Approved' and owner_cancelled_at is null);

-- Existing caller RLS/permissions remain authoritative. Private trigger definer
-- can see approved payroll without granting staff access to amounts.
-- Employee row lock is shared by existing payroll approve/recall commands.
create function private.bite_guard_approved_attendance() returns trigger
language plpgsql security definer set search_path='' as $fn$
declare r uuid; e uuid; d date;
begin
 if auth.uid() is null then raise exception 'Authenticated attendance actor required' using errcode='42501'; end if;
 if tg_op='UPDATE' and (new.restaurant_id is distinct from old.restaurant_id
   or new.employee_id is distinct from old.employee_id or new.attendance_date is distinct from old.attendance_date) then
  raise exception 'Attendance identity cannot be reassigned' using errcode='23514';
 end if;
 if tg_op='DELETE' then r:=old.restaurant_id;e:=old.employee_id;d:=old.attendance_date;
 else r:=new.restaurant_id;e:=new.employee_id;d:=new.attendance_date;end if;
 perform 1 from public.restaurant_employees x where x.id=e and x.restaurant_id=r for update;
 if not found then raise exception 'Employee scope invalid' using errcode='42501';end if;
 if exists(select 1 from public.restaurant_employee_salary_closings c
  where c.restaurant_id=r and c.employee_id=e and c.period_month=date_trunc('month',d)::date and c.owner_recalled_at is null) then
  raise exception 'Attendance locked by approved salary. Owner must review existing payroll recall/correction workflow first.' using errcode='23514';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;
$fn$;
revoke all on function private.bite_guard_approved_attendance() from public,anon,authenticated;
create trigger zz_bite_approved_attendance_guard
 before insert or update or delete on public.restaurant_employee_attendance
 for each row execute function private.bite_guard_approved_attendance();
-- Approved leave is part of the reviewed salary basis too. Keep pending
-- requests and declines available, but serialize any effective approval,
-- cancellation, date/type correction or deletion with salary approval.
-- Existing tenant/permission triggers still apply; no salary details returned.
create function private.bite_guard_approved_leave_payroll() returns trigger
language plpgsql security definer set search_path='' as $fn$
declare r uuid; e uuid; old_from date; old_to date; new_from date; new_to date;
begin
 if tg_op='UPDATE' and (new.restaurant_id is distinct from old.restaurant_id
  or new.employee_id is distinct from old.employee_id) then
  raise exception 'Leave identity cannot be reassigned' using errcode='23514';
 end if;
 if tg_op<>'INSERT' then
  if old.status='Approved' and old.owner_cancelled_at is null then
   old_from:=old.start_date;old_to:=old.end_date;
  end if;
 end if;
 if tg_op<>'DELETE' then
  if new.status='Approved' and new.owner_cancelled_at is null then
   new_from:=new.start_date;new_to:=new.end_date;
  end if;
 end if;
 if old_from is null and new_from is null then
  if tg_op='DELETE' then return old;end if;return new;
 end if;
 if auth.uid() is null then raise exception 'Authenticated leave actor required' using errcode='42501';end if;
 if tg_op='DELETE' then r:=old.restaurant_id;e:=old.employee_id;
 else r:=new.restaurant_id;e:=new.employee_id;end if;
 perform 1 from public.restaurant_employees x where x.id=e and x.restaurant_id=r for update;
 if not found then raise exception 'Employee scope invalid' using errcode='42501';end if;
 if exists(select 1 from public.restaurant_employee_salary_closings c
  where c.restaurant_id=r and c.employee_id=e and c.owner_recalled_at is null
   and ((old_from is not null and old_from<(c.period_month+interval '1 month')::date and old_to>=c.period_month)
     or (new_from is not null and new_from<(c.period_month+interval '1 month')::date and new_to>=c.period_month))) then
  raise exception 'Leave locked by approved salary. Owner must review existing payroll recall/correction workflow first.' using errcode='23514';
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;
$fn$;
revoke all on function private.bite_guard_approved_leave_payroll() from public,anon,authenticated;
create trigger zz_bite_approved_leave_payroll_guard
 before insert or update or delete on public.restaurant_employee_leaves
 for each row execute function private.bite_guard_approved_leave_payroll();

-- Keep the original recorder immutable on Professional corrections. The existing
-- private.owner_attendance_history insert retains the actual correction actor.
do $patch$
declare f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');s text;a text:='notes=excluded.notes,recorded_by=excluded.recorded_by,updated_at=now()';b text:='notes=excluded.notes,updated_at=now()';
begin
 if f is null then raise exception 'Required owner_operations_command missing';end if;
 s:=pg_get_functiondef(f);
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Attendance recorder compatibility anchor changed';end if;
 execute replace(s,a,b);
end $patch$;
-- P120 paid payroll recalculation preflight (review only).
-- Depends on the staged canonical staff-payment correction scope helper.
-- Preserve the approved closing, payment identities, applied advance and all
-- cash closing history. Never infer a refund or future deduction from overpayment.
-- Conservative eligibility: do not rewrite a reviewed cash day, change
-- applied advances, or rewrite a month with a later salary dependency.
-- Excess payments are review-only; there is no automatic collection/refund.
create or replace function private.owner_paid_payroll_apply_blocker_v1(p_property uuid,p_restaurant uuid,p_closing uuid,p_net numeric,p_paid numeric)
returns text language plpgsql stable set search_path='' as $fn$
declare c public.restaurant_employee_salary_closings;
begin
 select * into c from public.restaurant_employee_salary_closings x where x.id=p_closing and x.restaurant_id=p_restaurant and x.owner_recalled_at is null;
 if not found then return 'closing_changed';end if;
 if p_net<p_paid then return 'excess_payment_review';end if;
 if not exists(select 1 from private.owner_payroll_draft_lines l join private.owner_payroll_drafts d on d.id=l.draft_id
  where d.restaurant_id=p_restaurant and d.month=c.period_month and d.status='approved' and l.employee_id=c.employee_id and l.closing_id=c.id and l.reviewed
   and l.earned=c.approved_gross and l.bonus=c.approved_bonus and l.deduction=c.approved_deduction and l.advance=c.advance_applied) then return 'legacy_or_changed_approval';end if;
 if exists(select 1 from public.restaurant_employee_salary_closings x where x.restaurant_id=p_restaurant and x.employee_id=c.employee_id
  and x.period_month>c.period_month and x.owner_recalled_at is null)
 or exists(select 1 from private.owner_payroll_draft_lines l join private.owner_payroll_drafts d on d.id=l.draft_id where d.restaurant_id=p_restaurant and d.month>c.period_month and l.employee_id=c.employee_id) then return 'later_payroll_dependency';end if;
 if exists(select 1 from generate_series(c.period_month,(c.period_month+interval '1 month - 1 day')::date,interval '1 day') d
  where not coalesce(private.owner_manual_cashbook_day_open(p_property,d::date),false)) then return 'closed_period_review';end if;
 return null;
end $fn$;
revoke all on function private.owner_paid_payroll_apply_blocker_v1(uuid,uuid,uuid,numeric,numeric) from public,anon,authenticated;

create or replace function private.owner_paid_payroll_review_v1(
 p_property uuid,p_restaurant uuid,p_closing uuid,
 p_gross_paise bigint,p_bonus_paise bigint,p_deduction_paise bigint
) returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare c public.restaurant_employee_salary_closings; rights jsonb;
 paid numeric; applied numeric; original_net numeric; proposed_net numeric;
 source_rows jsonb; bad bigint; paid_count bigint; apply_blocker text; today date:=(now() at time zone 'Asia/Kolkata')::date;
begin
 if auth.uid() is null or not coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false) then
  raise exception 'Current property and outlet owner required for paid payroll review' using errcode='42501';end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if rights->>'finance' is distinct from 'true' or rights->>'payroll' is distinct from 'true' then
  raise exception 'Payroll and finance review permission required' using errcode='42501';end if;
 if p_closing is null or p_gross_paise is null or p_bonus_paise is null or p_deduction_paise is null
  or least(p_gross_paise,p_bonus_paise,p_deduction_paise)<0
  or greatest(p_gross_paise,p_bonus_paise,p_deduction_paise)>9999999999 then
  raise exception 'Enter nonnegative reviewed payroll values in integer paise' using errcode='22023';end if;
 select * into c from public.restaurant_employee_salary_closings x
  where x.id=p_closing and x.restaurant_id=p_restaurant and x.owner_recalled_at is null;
 if not found or c.period_month>=date_trunc('month',today)::date then
  raise exception 'Current completed approved salary unavailable' using errcode='22023';end if;
 if exists(select 1 from public.restaurant_employee_payments x where x.restaurant_id=p_restaurant
  and x.employee_id=c.employee_id and x.payment_type in('Salary','Bonus') and x.period_month is null) then
  raise exception 'Review unassigned salary or bonus payments first' using errcode='22023';end if;
 select coalesce(sum(x.amount*100),0),count(*),
  count(*) filter(where x.amount is null or x.amount<=0 or x.amount<>round(x.amount,2) or x.payment_date>today or x.payment_date is null),
  coalesce(jsonb_agg(to_jsonb(x) order by x.id),'[]'::jsonb)
 into paid,paid_count,bad,source_rows from public.restaurant_employee_payments x
 where x.restaurant_id=p_restaurant and x.employee_id=c.employee_id
 and x.payment_type in('Salary','Bonus') and x.period_month=c.period_month;
 if bad>0 or paid>9007199254740991 then raise exception 'Review invalid or future recorded payment evidence first' using errcode='22023';end if;
 if paid_count=0 or paid<=0 then raise exception 'Use the existing unpaid payroll recall workflow' using errcode='22023';end if;
 applied:=c.advance_applied*100;
 original_net:=(c.approved_gross+c.approved_bonus-c.approved_deduction)*100-applied;
 proposed_net:=p_gross_paise::numeric+p_bonus_paise::numeric-p_deduction_paise::numeric-applied;
 if applied<0 or original_net<0 or original_net>9007199254740991 or proposed_net<0 then
  raise exception 'Review deductions and already applied advances; they cannot exceed earnings' using errcode='22023';end if;
 apply_blocker:=private.owner_paid_payroll_apply_blocker_v1(p_property,p_restaurant,c.id,proposed_net,paid);
 if proposed_net=original_net and p_gross_paise=c.approved_gross*100 and p_bonus_paise=c.approved_bonus*100 and p_deduction_paise=c.approved_deduction*100 then apply_blocker:='no_change';end if;
 return jsonb_build_object('version',1,'basis','paid_payroll_review_only','closing_id',c.id,
  'employee_id',c.employee_id,'period_month',c.period_month,
  'source_version',md5(to_jsonb(c)::text||'|'||source_rows::text),
  'original_gross_paise',trunc(c.approved_gross*100)::text,'original_bonus_paise',trunc(c.approved_bonus*100)::text,
  'original_deduction_paise',trunc(c.approved_deduction*100)::text,'advance_applied_paise',trunc(applied)::text,
  'recorded_paid_paise',trunc(paid)::text,'recorded_payment_count',paid_count,
  'original_net_paise',trunc(original_net)::text,'original_due_paise',trunc(greatest(original_net-paid,0))::text,
  'original_excess_paise',trunc(greatest(paid-original_net,0))::text,
  'proposed_gross_paise',p_gross_paise::text,'proposed_bonus_paise',p_bonus_paise::text,'proposed_deduction_paise',p_deduction_paise::text,
  'proposed_net_paise',trunc(proposed_net)::text,'proposed_due_paise',trunc(greatest(proposed_net-paid,0))::text,
  'proposed_excess_paise',trunc(greatest(paid-proposed_net,0))::text,'net_change_paise',trunc(proposed_net-original_net)::text,
  'requires_overpayment_review',paid>proposed_net,'approval_changed',false,'payment_changed',false,
  'bank_reconciled',false,'apply_available',apply_blocker is null,'apply_blocker',apply_blocker);
end $fn$;
create or replace function public.owner_paid_payroll_review_v1(
 p_property uuid,p_restaurant uuid,p_closing uuid,p_gross_paise bigint,p_bonus_paise bigint,p_deduction_paise bigint
) returns jsonb language sql stable security definer set search_path='' as $fn$
 select private.owner_paid_payroll_review_v1(p_property,p_restaurant,p_closing,p_gross_paise,p_bonus_paise,p_deduction_paise)
$fn$;
revoke all on function private.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint),public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint) to authenticated;

-- Extend the existing operation journal, audit and request-recovery contract.
-- One canonical replacement approval; no new cash movement, no changes to
-- payment rows. Blocked/excess cases can only record an explicit review.
do $patch$
declare f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text;t text;a text;z text;
begin
 if f is null or w is null then raise exception 'Required operations API missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$'staff_advance','salary_payment','staff_payment_correct')then 'payroll'$a$;
 z:=$z$'staff_advance','salary_payment','staff_payment_correct','paid_payroll_adjustment')then 'payroll'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid payroll permission anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action='paid_payroll_adjustment' and (rights->>'finance' is distinct from 'true' or rights->>'payroll' is distinct from 'true'
 or not coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false)) then
  raise exception 'Current property and outlet owner required for paid payroll adjustment' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid payroll auth anchor changed';end if;s:=replace(s,a,z);
 a:=$a$ elsif p_action='staff_payment_correct' then$a$;
 z:=$z$ elsif p_action='paid_payroll_adjustment' then
  declare c public.restaurant_employee_salary_closings; reviewed jsonb; before_draft private.owner_payroll_drafts;
   before_line private.owner_payroll_draft_lines; next_id uuid; mode text:=p_payload->>'decision'; gross_p bigint;bonus_p bigint;deduction_p bigint;
   avail numeric;advance_total numeric;used numeric;actual_paid numeric;month_day date;
  begin
   if id is null or mode is null or mode not in('record_review','apply_open') or p_payload->>'reviewed' is distinct from 'on'
    or length(notes) not between 8 and 500
    or coalesce(p_payload->>'grossPaise','')!~'^(0|[1-9][0-9]{0,9})$'
    or coalesce(p_payload->>'bonusPaise','')!~'^(0|[1-9][0-9]{0,9})$'
    or coalesce(p_payload->>'deductionPaise','')!~'^(0|[1-9][0-9]{0,9})$' then
    raise exception 'Reviewed payroll adjustment, exact paise and reason required' using errcode='22023';end if;
   gross_p:=(p_payload->>'grossPaise')::bigint;bonus_p:=(p_payload->>'bonusPaise')::bigint;deduction_p:=(p_payload->>'deductionPaise')::bigint;
   select * into c from public.restaurant_employee_salary_closings x where x.id=id and x.restaurant_id=p_restaurant and x.owner_recalled_at is null;
   if not found then raise exception 'Current approved salary unavailable' using errcode='40001';end if;
   -- Same lock order as Professional salary approval: property, draft, employee.
   select * into before_draft from private.owner_payroll_drafts d where d.restaurant_id=p_restaurant and d.month=c.period_month for update;
   perform 1 from public.restaurant_employees x where x.id=c.employee_id and x.restaurant_id=p_restaurant for update;
   if not found then raise exception 'Current employee unavailable' using errcode='42501';end if;
   select * into c from public.restaurant_employee_salary_closings x where x.id=id and x.restaurant_id=p_restaurant and x.owner_recalled_at is null for update;
   if not found then raise exception 'Current approved salary changed' using errcode='40001';end if;
   reviewed:=private.owner_paid_payroll_review_v1(p_property,p_restaurant,id,gross_p,bonus_p,deduction_p);
   if p_payload->>'sourceVersion' is distinct from reviewed->>'source_version' then raise exception 'Paid payroll sources changed; review again' using errcode='40001';end if;
   before_value:=to_jsonb(c);
   if mode='apply_open' then
    if reviewed->>'apply_available' is distinct from 'true' then raise exception 'Adjustment blocked: %',reviewed->>'apply_blocker' using errcode='23514';end if;
    -- Recheck day gates under the existing property lock. No historical cash
    -- closing is reopened by this command; no cash posting is performed.
    for month_day in select d::date from generate_series(c.period_month,(c.period_month+interval '1 month - 1 day')::date,interval '1 day') d loop
     perform private.owner_ops_assert_open_day(p_property,month_day);
     if not coalesce(private.owner_manual_cashbook_day_open(p_property,month_day),false) then raise exception 'Closed payroll period requires review' using errcode='23514';end if;
    end loop;
    select * into before_line from private.owner_payroll_draft_lines l where l.draft_id=before_draft.id and l.employee_id=c.employee_id and l.closing_id=c.id for update;
    if not found then raise exception 'Current payroll line changed' using errcode='40001';end if;
    actual_paid:=(reviewed->>'recorded_paid_paise')::numeric/100;
    select coalesce(sum(x.amount),0) into advance_total from public.restaurant_employee_payments x where x.restaurant_id=p_restaurant and x.employee_id=c.employee_id and x.payment_type='Advance'
      and x.payment_date<(c.period_month+interval '1 month')::date and x.payment_date<=(now() at time zone 'Asia/Kolkata')::date;
    select coalesce(sum(x.advance_applied),0) into used from public.restaurant_employee_salary_closings x where x.restaurant_id=p_restaurant and x.employee_id=c.employee_id and x.owner_recalled_at is null and x.id<>c.id;
    avail:=greatest(advance_total-used,0);
    if c.advance_applied>avail then raise exception 'Applied advance evidence changed; review first' using errcode='23514';end if;
    -- Original amounts and payment identities remain immutable; retire only
    -- the active authority and use the existing canonical closing function.
    update public.restaurant_employee_salary_closings x set owner_recalled_at=clock_timestamp(),owner_recalled_by=auth.uid(),owner_recall_reason=notes where x.id=c.id and x.owner_recalled_at is null;
    next_id:=public.owner_close_employee_salary_month(p_restaurant,c.employee_id,c.period_month,gross_p::numeric/100,bonus_p::numeric/100,deduction_p::numeric/100,c.advance_applied,actual_paid,avail,p_request,notes);
    if next_id is null or next_id=c.id then raise exception 'Canonical replacement approval not confirmed';end if;
    update private.owner_payroll_draft_lines l set closing_id=next_id,earned=gross_p::numeric/100,bonus=bonus_p::numeric/100,deduction=deduction_p::numeric/100,expected_paid=actual_paid,expected_available=avail,note=notes,reviewed=true where l.draft_id=before_draft.id and l.employee_id=c.employee_id;
    update private.owner_payroll_drafts d set updated_at=clock_timestamp() where d.id=before_draft.id;
    insert into private.owner_payroll_recall_events(draft_id,closing_id,restaurant_id,reason,request_id,actor_id)
     values(before_draft.id,c.id,p_restaurant,notes,p_request,auth.uid());
   end if;
   result:=jsonb_build_object('id',c.id,'request_id',p_request,'decision',mode,'month',to_char(c.period_month,'YYYY-MM'),
    'employee_id',c.employee_id,'new_closing_id',next_id,'approval_changed',next_id is not null,'payment_changed',false,
    'cash_changed',false,'original_retained',true,'review',reviewed,'reason',notes,'status',case when next_id is null then 'review_recorded_not_applied' else 'approved_replacement' end);
   after_value:=result;
  end;
 elsif p_action='staff_payment_correct' then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Paid payroll command anchor changed';end if;execute replace(s,a,z);
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if rights->>'finance'='true' and rights->>'payroll'='true' and coalesce(private.owner_staff_payment_scope(p_property,p_restaurant),false) then
  out:=out||jsonb_build_object('paidPayrollAdjustmentVersion',1,'paidPayrollAdjustmentRows',coalesce((
   select jsonb_agg(jsonb_build_object('id',c.id,'staffId',c.employee_id,'month',to_char(c.period_month,'YYYY-MM'),'grossPaise',round(c.approved_gross*100),'bonusPaise',round(c.approved_bonus*100),'deductionPaise',round(c.approved_deduction*100)) order by c.employee_id)
   from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant and c.period_month=m and c.owner_recalled_at is null
   and exists(select 1 from public.restaurant_employee_payments ep where ep.restaurant_id=p_restaurant and ep.employee_id=c.employee_id and ep.period_month=c.period_month and ep.payment_type in('Salary','Bonus') and ep.amount>0)
  ),'[]'::jsonb),'paidPayrollAdjustmentHistory',coalesce((
   select jsonb_agg(q.result order by q.created_at desc,q.request_id) from (select x.result,x.created_at,x.request_id from private.owner_operation_requests x where x.property_id=p_property and x.restaurant_id=p_restaurant and x.action='paid_payroll_adjustment' and x.result->>'month'=to_char(m,'YYYY-MM') order by x.created_at desc,x.request_id limit 100) q
  ),'[]'::jsonb));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Paid payroll workspace anchor changed';end if;execute replace(t,a,z);
end $patch$;
commit;
