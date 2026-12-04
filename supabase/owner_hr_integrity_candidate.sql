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
commit;
