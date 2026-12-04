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
create or replace function private.owner_paid_payroll_review_v1(
 p_property uuid,p_restaurant uuid,p_closing uuid,
 p_gross_paise bigint,p_bonus_paise bigint,p_deduction_paise bigint
) returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare c public.restaurant_employee_salary_closings; rights jsonb;
 paid numeric; applied numeric; original_net numeric; proposed_net numeric;
 source_rows jsonb; bad bigint; paid_count bigint; today date:=(now() at time zone 'Asia/Kolkata')::date;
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
  coalesce(jsonb_agg(jsonb_build_object('id',x.id,'amount',x.amount,'type',x.payment_type,'day',x.payment_date,'month',x.period_month) order by x.id),'[]'::jsonb)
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
  'bank_reconciled',false,'apply_available',false);
end $fn$;
create or replace function public.owner_paid_payroll_review_v1(
 p_property uuid,p_restaurant uuid,p_closing uuid,p_gross_paise bigint,p_bonus_paise bigint,p_deduction_paise bigint
) returns jsonb language sql stable security definer set search_path='' as $fn$
 select private.owner_paid_payroll_review_v1(p_property,p_restaurant,p_closing,p_gross_paise,p_bonus_paise,p_deduction_paise)
$fn$;
revoke all on function private.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint),public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint) from public,anon,authenticated;
grant execute on function public.owner_paid_payroll_review_v1(uuid,uuid,uuid,bigint,bigint,bigint) to authenticated;
commit;
