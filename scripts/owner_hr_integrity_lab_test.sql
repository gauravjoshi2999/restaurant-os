begin;
-- Synthetic fixture ONLY; all DDL and data are rolled back.
do $pre$ begin
 if (select count(*) from auth.users)<>0
 or to_regclass('public.restaurant_employees') is not null
 or to_regclass('public.restaurant_employee_attendance') is not null
 or to_regclass('public.restaurant_employee_leaves') is not null
 or to_regclass('public.restaurant_employee_salary_closings') is not null
 or to_regnamespace('private') is not null
 or (select count(*) from pg_extension where extname in ('pg_cron','pg_net','http','postgres_fdw','dblink','btree_gist'))<>0
 then raise exception 'Not the empty isolated HR fixture target';end if;
end $pre$;
create schema private;
create table public.restaurant_employees(id uuid primary key,restaurant_id uuid not null);
create table public.restaurant_employee_attendance(id integer primary key,restaurant_id uuid not null,employee_id uuid not null,attendance_date date not null,status text not null,notes text);
create table public.restaurant_employee_leaves(id integer primary key,restaurant_id uuid not null,employee_id uuid not null,start_date date not null,end_date date not null,status text not null,owner_cancelled_at timestamptz,check(end_date>=start_date));
create table public.restaurant_employee_salary_closings(restaurant_id uuid not null,employee_id uuid not null,period_month date not null,owner_recalled_at timestamptz);
alter table public.restaurant_employees enable row level security;
alter table public.restaurant_employee_attendance enable row level security;
alter table public.restaurant_employee_leaves enable row level security;
alter table public.restaurant_employee_salary_closings enable row level security;
revoke all on public.restaurant_employee_salary_closings from anon,authenticated;
insert into public.restaurant_employees values
 ('22222222-2222-4222-8222-222222222222','11111111-1111-4111-8111-111111111111'),
 ('33333333-3333-4333-8333-333333333333','11111111-1111-4111-8111-111111111111'),
 ('55555555-5555-4555-8555-555555555555','44444444-4444-4444-8444-444444444444');
grant select,insert,update,delete on public.restaurant_employee_attendance to authenticated;
create policy fixture_staff on public.restaurant_employee_attendance for all to authenticated
 using (restaurant_id='11111111-1111-4111-8111-111111111111' and auth.uid()='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
 with check (restaurant_id='11111111-1111-4111-8111-111111111111' and auth.uid()='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
insert into public.restaurant_employee_attendance values
 (1,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','2026-11-10','Present',null),
 (2,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','2026-12-01','Present',null),
 (3,'44444444-4444-4444-8444-444444444444','55555555-5555-4555-8555-555555555555','2026-12-01','Present',null);
insert into public.restaurant_employee_salary_closings values
 ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','2026-11-01',null);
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
insert into public.restaurant_employee_leaves values
 (1,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','2026-12-10','2026-12-12','Approved',null),
 (2,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','2026-12-12','2026-12-14','Pending',null),
 (3,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','2026-12-13','2026-12-14','Approved',null),
 (4,'11111111-1111-4111-8111-111111111111','33333333-3333-4333-8333-333333333333','2026-12-11','2026-12-13','Approved',null),
 (5,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','2026-12-11','2026-12-11','Approved',now());
do $t$ begin
 begin update public.restaurant_employee_leaves set status='Approved' where id=2;raise exception 'Expected overlap denial';exception when exclusion_violation then null;end;
 begin update public.restaurant_employee_leaves set owner_cancelled_at=null where id=5;raise exception 'Expected reactivation overlap denial';exception when exclusion_violation then null;end;
 if (select status from public.restaurant_employee_leaves where id=2)<>'Pending' then raise exception 'Pending lost';end if;
 if has_function_privilege('authenticated','private.bite_guard_approved_attendance()','EXECUTE') or has_function_privilege('anon','private.bite_guard_approved_attendance()','EXECUTE') then raise exception 'Direct trigger execution grant';end if;
end $t$;
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',true);
do $t$ declare affected integer;begin
 begin update public.restaurant_employee_attendance set status='Absent' where id=1;raise exception 'Expected closed update denial';exception when check_violation then null;end;
 begin delete from public.restaurant_employee_attendance where id=1;raise exception 'Expected closed delete denial';exception when check_violation then null;end;
 begin insert into public.restaurant_employee_attendance values(4,'11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','2026-11-11','Present',null);raise exception 'Expected closed insert denial';exception when check_violation then null;end;
 begin update public.restaurant_employee_attendance set attendance_date='2026-11-12' where id=2;raise exception 'Expected identity denial';exception when check_violation then null;end;
 update public.restaurant_employee_attendance set status='Half Day',notes='Synthetic correction reason' where id=2;
 get diagnostics affected=row_count;if affected<>1 then raise exception 'Open month update did not work';end if;
 update public.restaurant_employee_attendance set status='Absent' where id=3;
 get diagnostics affected=row_count;if affected<>0 then raise exception 'Cross tenant update allowed';end if;
 if (select count(*) from public.restaurant_employee_attendance where id=3)<>0 then raise exception 'Cross tenant read allowed';end if;
 if has_table_privilege(current_user,'public.restaurant_employee_salary_closings','SELECT') then raise exception 'Staff got payroll access';end if;
end $t$;
reset role;
update public.restaurant_employee_salary_closings set owner_recalled_at=now();
set local role authenticated;
do $t$ begin
 update public.restaurant_employee_attendance set status='Half Day',notes='Synthetic correction after recall' where id=1;
 if (select status from public.restaurant_employee_attendance where id=1)<>'Half Day' then raise exception 'Recalled period could not be corrected';end if;
end $t$;
reset role;
drop policy fixture_staff on public.restaurant_employee_attendance;
set local role authenticated;
do $t$ declare affected integer;begin
 update public.restaurant_employee_attendance set status='Absent' where id=2;
 get diagnostics affected=row_count;if affected<>0 then raise exception 'Revoked fixture permission accepted';end if;
end $t$;
reset role;
select 'PASS' result,'approved overlap, cancelled history, closed attendance insert/update/delete, immutable identity, open/recalled correction, simulated staff without payroll access, cross-tenant RLS denial and revoked fixture policy denial' checks;

rollback;
