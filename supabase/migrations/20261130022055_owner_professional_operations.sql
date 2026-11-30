-- Owner Professional operations. Additive canonical-source workflows.
-- Existing purchase stock, payments, payroll approvals and closing history are preserved.
begin;

create or replace function private.owner_ops_business_day(p_at timestamptz)
returns date language sql immutable set search_path='' as $$
 select ((p_at at time zone 'Asia/Kolkata')-interval '11 hours')::date
$$;
revoke all on function private.owner_ops_business_day(timestamptz) from public,anon,authenticated;

create table if not exists private.owner_operation_requests(
 request_id uuid primary key, property_id uuid not null references public.bite_properties(id),
 restaurant_id uuid references public.restaurants(id), actor_id uuid not null references auth.users(id),
 action text not null, payload jsonb not null, result jsonb not null default '{}', created_at timestamptz not null default now()
);
create index if not exists owner_operation_requests_scope_idx on private.owner_operation_requests(property_id,created_at desc);
create table if not exists private.owner_expense_bills(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.bite_properties(id),
 restaurant_id uuid references public.restaurants(id),supplier_id uuid references public.restaurant_suppliers(id),
 title text not null check(length(btrim(title)) between 2 and 160),category text not null,workspace text not null check(workspace in('hotel','restaurant','shared')),
 bill_date date not null,amount numeric(14,2) not null check(amount>0),note text not null default '',
 receipt_path text,receipt_name text,receipt_type text,created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
create index if not exists owner_expense_bills_property_idx on private.owner_expense_bills(property_id,bill_date desc);
create table if not exists private.owner_expense_allocations(
 id uuid primary key default gen_random_uuid(),bill_id uuid not null references private.owner_expense_bills(id),
 amount numeric(14,2) not null check(amount>0),payment_date date not null,method text not null,
 reference text not null,restaurant_expense_id uuid unique references public.restaurant_expenses(id),
 property_expense_id uuid unique references public.bite_property_expenses(id),created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 check(num_nonnulls(restaurant_expense_id,property_expense_id)=1)
);
create index if not exists owner_expense_allocations_bill_idx on private.owner_expense_allocations(bill_id);
alter table public.restaurant_suppliers add column if not exists owner_category text not null default '';
alter table public.restaurant_inventory_items add column if not exists owner_unit_cost numeric(14,2) not null default 0 check(owner_unit_cost>=0);
alter table public.restaurant_purchases add column if not exists owner_receiving_mode text not null default 'legacy' check(owner_receiving_mode in('legacy','deferred'));
alter table public.restaurant_purchases add column if not exists owner_cancelled_at timestamptz;
alter table public.restaurant_purchases add column if not exists owner_cancel_reason text;
create table if not exists private.owner_purchase_receipts(
 id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),
 purchase_id uuid not null references public.restaurant_purchases(id),receipt_date date not null,note text not null,
 request_id uuid not null unique,created_by uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create index if not exists owner_purchase_receipts_purchase_idx on private.owner_purchase_receipts(purchase_id);
create table if not exists private.owner_purchase_receipt_lines(
 id uuid primary key default gen_random_uuid(),receipt_id uuid not null references private.owner_purchase_receipts(id),
 purchase_item_id uuid not null references public.restaurant_purchase_items(id),inventory_item_id uuid not null references public.restaurant_inventory_items(id),quantity numeric(14,3) not null check(quantity>0)
);
create index if not exists owner_purchase_receipt_lines_item_idx on private.owner_purchase_receipt_lines(purchase_item_id);
create index if not exists owner_purchase_receipt_lines_receipt_idx on private.owner_purchase_receipt_lines(receipt_id);
alter table public.restaurant_stock_movements add column if not exists owner_receipt_line_id uuid unique references private.owner_purchase_receipt_lines(id);

-- Deferred orders do not trigger the legacy full-quantity receipt. Legacy rows keep
-- exactly the prior insert behavior and the existing purchase_item unique key.
create or replace function public.record_purchase_item_stock_movement()
returns trigger language plpgsql set search_path='' as $$
declare p_date date;p_invoice text;p_supplier text;p_creator uuid;p_mode text;
begin
 if new.inventory_item_id is null then return new;end if;
 select p.purchase_date,p.invoice_number,p.created_by,coalesce(s.name,p.supplier_name_snapshot,'Supplier not specified'),p.owner_receiving_mode
 into p_date,p_invoice,p_creator,p_supplier,p_mode from public.restaurant_purchases p left join public.restaurant_suppliers s on s.id=p.supplier_id
 where p.id=new.purchase_id and p.restaurant_id=new.restaurant_id;
 if p_date is null then raise exception 'Purchase header not found for stock posting';end if;
 if p_mode='deferred' then return new;end if;
 insert into public.restaurant_stock_movements(restaurant_id,inventory_item_id,purchase_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by)
 values(new.restaurant_id,new.inventory_item_id,new.id,'purchase',new.quantity,new.unit_cost,p_date,coalesce(nullif(p_invoice,''),'Purchase '||left(new.purchase_id::text,8)),
 'Supplier: '||p_supplier||'; Item: '||new.item_name,coalesce(auth.uid(),p_creator));return new;
end$$;

create table if not exists private.owner_stock_reviews(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.bite_properties(id),restaurant_id uuid not null references public.restaurants(id),
 item_id uuid not null references public.restaurant_inventory_items(id),kind text not null check(kind in('count','waste')),day date not null,
 before_quantity numeric(14,3) not null,after_quantity numeric(14,3) not null check(after_quantity>=0),unit_cost numeric(14,2) not null,
 reason text not null,note text not null,movement_id uuid unique references public.restaurant_stock_movements(id),created_by uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create index if not exists owner_stock_reviews_scope_idx on private.owner_stock_reviews(restaurant_id,day desc);
create table if not exists private.owner_recipes(
 id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),menu_item_id uuid not null references public.menu_items(id),
 name text not null,servings numeric(14,3) not null check(servings>0),ingredients jsonb not null check(jsonb_typeof(ingredients)='array'),
 note text not null default '',version integer not null default 1,created_by uuid not null references auth.users(id),updated_at timestamptz not null default now(),unique(restaurant_id,menu_item_id)
);
create table if not exists private.owner_recipe_uses(
 id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),property_id uuid not null references public.bite_properties(id),
 source_id text not null,order_id uuid references public.orders(id),day date not null,needs jsonb not null,recipe_snapshot jsonb not null default '[]',
 status text not null check(status in('applied','blocked','skipped')),note text not null default '',created_by uuid references auth.users(id),created_at timestamptz not null default now(),applied_at timestamptz,
 unique(restaurant_id,source_id)
);
create index if not exists owner_recipe_uses_scope_idx on private.owner_recipe_uses(restaurant_id,day desc);
-- Recipe movement uses the existing validated outward type, retaining source linkage
-- in a separate immutable allocation. No movement enum or old valuation is redefined.
create table if not exists private.owner_recipe_use_movements(
 use_id uuid not null references private.owner_recipe_uses(id),item_id uuid not null references public.restaurant_inventory_items(id),
 movement_id uuid not null unique references public.restaurant_stock_movements(id),primary key(use_id,item_id)
);
create table if not exists private.owner_attendance_history(
 id uuid primary key default gen_random_uuid(),attendance_id uuid not null references public.restaurant_employee_attendance(id),
 restaurant_id uuid not null references public.restaurants(id),before_value jsonb,after_value jsonb not null,reason text not null,actor_id uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create index if not exists owner_attendance_history_attendance_idx on private.owner_attendance_history(attendance_id);
alter table public.restaurant_employee_leaves add column if not exists owner_cancelled_at timestamptz;
alter table public.restaurant_employee_leaves add column if not exists owner_review_note text not null default '';
create table if not exists private.owner_payroll_drafts(
 id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),month date not null,
 status text not null default 'draft' check(status in('draft','approved')),created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),updated_at timestamptz not null default now(),unique(restaurant_id,month)
);
create table if not exists private.owner_payroll_draft_lines(
 draft_id uuid not null references private.owner_payroll_drafts(id),employee_id uuid not null references public.restaurant_employees(id),
 earned numeric(14,2) not null,bonus numeric(14,2) not null default 0,deduction numeric(14,2) not null default 0,advance numeric(14,2) not null default 0,
 expected_paid numeric(14,2) not null,expected_available numeric(14,2) not null,note text not null default '',reviewed boolean not null default false,
 closing_id uuid references public.restaurant_employee_salary_closings(id),primary key(draft_id,employee_id),check(least(earned,bonus,deduction,advance,expected_paid,expected_available)>=0)
);
create table if not exists private.owner_settlement_reviews(
 settlement_id uuid primary key references public.restaurant_settlements(id),restaurant_id uuid not null references public.restaurants(id),
 expected_net numeric(14,2) not null,received_amount numeric(14,2) not null,review_date date not null,reference text not null,note text not null,
 matched boolean not null,reviewed_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);
create table if not exists private.owner_report_presets(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.bite_properties(id),actor_id uuid not null references auth.users(id),
 name text not null,filters jsonb not null,created_at timestamptz not null default now()
);
create index if not exists owner_report_presets_owner_idx on private.owner_report_presets(property_id,actor_id);
create table if not exists private.owner_cash_closings(
 id uuid primary key default gen_random_uuid(),property_id uuid not null references public.bite_properties(id),day date not null,
 opening_cash numeric(14,2) not null,counted_cash numeric(14,2) not null,expected_cash numeric(14,2) not null,difference numeric(14,2) not null,
 note text not null,source_hash text not null,snapshot jsonb not null,locked boolean not null default true,created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),unique(property_id,day)
);

-- Reopen and recall supersede current authority without deleting original snapshots.
alter table private.owner_cash_closings add column if not exists reopened_at timestamptz;
alter table private.owner_cash_closings add column if not exists reopened_by uuid references auth.users(id);
alter table private.owner_cash_closings add column if not exists reopen_reason text;
alter table private.owner_cash_closings drop constraint if exists owner_cash_closings_property_id_day_key;
create unique index if not exists owner_cash_closing_active_day on private.owner_cash_closings(property_id,day)where locked;
create table if not exists private.owner_cash_reopen_events(
 id uuid primary key default gen_random_uuid(),closing_id uuid not null unique references private.owner_cash_closings(id),property_id uuid not null references public.bite_properties(id),
 reason text not null check(length(btrim(reason))>=8),request_id uuid not null unique,actor_id uuid not null references auth.users(id),created_at timestamptz not null default now()
);
alter table private.owner_cash_reopen_events enable row level security;
revoke all on private.owner_cash_reopen_events from public,anon,authenticated;
alter table public.restaurant_employee_salary_closings add column if not exists owner_recalled_at timestamptz;
alter table public.restaurant_employee_salary_closings add column if not exists owner_recalled_by uuid references auth.users(id);
alter table public.restaurant_employee_salary_closings add column if not exists owner_recall_reason text;
alter table public.restaurant_employee_salary_closings drop constraint if exists restaurant_employee_salary_cl_restaurant_id_employee_id_per_key;
create unique index if not exists owner_salary_active_month on public.restaurant_employee_salary_closings(restaurant_id,employee_id,period_month)where owner_recalled_at is null;
-- Legacy direct reads continue to see only currently effective approvals. Historical
-- recalled approvals remain available through the authenticated operations history.
drop policy if exists owner_salary_active_read on public.restaurant_employee_salary_closings;
create policy owner_salary_active_read on public.restaurant_employee_salary_closings as restrictive for select to authenticated using(owner_recalled_at is null or public.is_platform_admin());
create table if not exists private.owner_payroll_recall_events(
 id uuid primary key default gen_random_uuid(),draft_id uuid not null references private.owner_payroll_drafts(id),closing_id uuid not null unique references public.restaurant_employee_salary_closings(id),
 restaurant_id uuid not null references public.restaurants(id),reason text not null check(length(btrim(reason))>=8),request_id uuid not null,actor_id uuid not null references auth.users(id),created_at timestamptz not null default now()
);
create index if not exists owner_payroll_recall_draft_idx on private.owner_payroll_recall_events(draft_id,created_at desc);
alter table private.owner_payroll_recall_events enable row level security;
revoke all on private.owner_payroll_recall_events from public,anon,authenticated;

CREATE OR REPLACE FUNCTION public.owner_close_employee_salary_month(p_restaurant_id uuid, p_employee_id uuid, p_period_month date, p_approved_gross numeric, p_approved_bonus numeric, p_approved_deduction numeric, p_advance_applied numeric, p_expected_paid numeric, p_expected_available numeric, p_request_id uuid, p_note text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_employee public.restaurant_employees%rowtype;
 v_prior public.restaurant_employee_salary_closings%rowtype;
 v_payments numeric(14,2) := 0;
 v_advances numeric(14,2) := 0;
 v_used numeric(14,2) := 0;
 v_month_end date;
 v_today date := (now() at time zone 'Asia/Kolkata')::date;
 v_id uuid;
 v_note text := btrim(coalesce(p_note,''));
begin
 if auth.uid() is null or p_restaurant_id is null or p_employee_id is null or
   p_period_month is null or p_request_id is null then
   raise exception 'Authenticated Owner, employee, salary month and request required' using errcode='42501';
 end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then
   raise exception 'Only this restaurant Owner can approve salary closing' using errcode='42501';
 end if;
 if p_period_month<>date_trunc('month',p_period_month)::date or
    p_period_month>=date_trunc('month',v_today)::date then
   raise exception 'Only completed salary months may be closed';
 end if;
 if p_expected_paid is null or p_expected_available is null or
    p_expected_paid<0 or p_expected_available<0 or
    p_expected_paid<>round(p_expected_paid,2) or p_expected_available<>round(p_expected_available,2) or
    p_approved_gross is null or p_approved_bonus is null or
    p_approved_deduction is null or p_advance_applied is null or
    p_approved_gross<0 or p_approved_bonus<0 or
    p_approved_deduction<0 or p_advance_applied<0 or
    p_approved_gross>99999999.99 or p_approved_bonus>99999999.99 or
    p_approved_deduction>99999999.99 or p_advance_applied>99999999.99 or
    p_approved_gross<>round(p_approved_gross,2) or p_approved_bonus<>round(p_approved_bonus,2) or
    p_approved_deduction<>round(p_approved_deduction,2) or p_advance_applied<>round(p_advance_applied,2) then
   raise exception 'Enter nonnegative currency values using at most 2 decimal places';
 end if;
 if p_approved_deduction>p_approved_gross+p_approved_bonus then
   raise exception 'Deductions exceed approved monthly earnings';
 end if;
 if length(v_note)>500 or (p_approved_deduction>0 and length(v_note)<8) then
   raise exception 'Provide a clear deduction reason (at least 8 characters) and limit notes to 500';
 end if;
 -- Serializes closing attempts for the same employee (including different months).
 select * into v_employee from public.restaurant_employees
 where id=p_employee_id and restaurant_id=p_restaurant_id for update;
 if not found then
   raise exception 'Employee does not belong to this restaurant' using errcode='42501';
 end if;
 if p_period_month<date_trunc('month',v_employee.joining_date)::date then
   raise exception 'Salary month predates employee joining date';
 end if;
 select * into v_prior from public.restaurant_employee_salary_closings
 where request_id=p_request_id;
 if found then
   if v_prior.restaurant_id<>p_restaurant_id or v_prior.employee_id<>p_employee_id or
      v_prior.period_month<>p_period_month or v_prior.approved_gross<>p_approved_gross or
      v_prior.approved_bonus<>p_approved_bonus or v_prior.approved_deduction<>p_approved_deduction or
      v_prior.advance_applied<>p_advance_applied or v_prior.note<>v_note or
      v_prior.approved_by<>auth.uid() then
     raise exception 'This request ID was already used for different closing details';
   end if;
   return v_prior.id;
 end if;
 if exists(select 1 from public.restaurant_employee_salary_closings
    where restaurant_id=p_restaurant_id and employee_id=p_employee_id and period_month=p_period_month and owner_recalled_at is null) then
   raise exception 'This employee and salary month are already approved';
 end if;
 v_month_end=(p_period_month+interval '1 month')::date;
 -- Missing salary-month assignments cannot be silently assumed to belong to a month.
 if exists(select 1 from public.restaurant_employee_payments pay
  where pay.restaurant_id=p_restaurant_id and pay.employee_id=p_employee_id and
    pay.payment_type in ('Salary','Bonus') and pay.period_month is null and
    pay.payment_date>=p_period_month and pay.payment_date<v_month_end) then
   raise exception 'Review salary/bonus payments without salary month assignment before closing';
 end if;
 select coalesce(sum(amount),0) into v_payments
 from public.restaurant_employee_payments
 where restaurant_id=p_restaurant_id and employee_id=p_employee_id
   and payment_type in ('Salary','Bonus') and period_month=p_period_month
   and payment_date<=v_today;
 select coalesce(sum(amount),0) into v_advances
 from public.restaurant_employee_payments
 where restaurant_id=p_restaurant_id and employee_id=p_employee_id
   and payment_type='Advance' and payment_date<v_month_end and payment_date<=v_today;
 select coalesce(sum(advance_applied),0) into v_used
 from public.restaurant_employee_salary_closings
 where restaurant_id=p_restaurant_id and employee_id=p_employee_id and owner_recalled_at is null;
 if p_expected_paid<>v_payments or p_expected_available<>greatest(v_advances-v_used,0) then
   raise exception 'Recorded payments or advances changed. Reload the salary closing preview.';
 end if;
 if p_advance_applied>greatest(v_advances-v_used,0) then
   raise exception 'Advance adjustment exceeds verified unused advances';
 end if;
 if p_approved_gross+p_approved_bonus <
   p_approved_deduction+p_advance_applied+v_payments then
   raise exception 'Adjusted earnings are below already recorded salary/bonus payments';
 end if;
 insert into public.restaurant_employee_salary_closings(
  restaurant_id,employee_id,period_month,approved_gross,approved_bonus,approved_deduction,
  advance_applied,salary_bonus_paid_at_close,due_at_close,note,request_id,approved_by)
 values(
  p_restaurant_id,p_employee_id,p_period_month,p_approved_gross,p_approved_bonus,
  p_approved_deduction,p_advance_applied,v_payments,
  p_approved_gross+p_approved_bonus-p_approved_deduction-p_advance_applied-v_payments,
  v_note,p_request_id,auth.uid())
 returning id into v_id;
 return v_id;
end;
$function$
;
CREATE OR REPLACE FUNCTION public.guard_closed_employee_salary_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_closing public.restaurant_employee_salary_closings%rowtype;
  v_paid numeric(14,2) := 0;
  v_available numeric(14,2) := 0;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if tg_op <> 'INSERT' then
    return new;
  end if;
  if new.payment_type not in ('Salary','Bonus') then
    return new;
  end if;
  -- Once an employee has any approved closing, an unassigned salary/bonus
  -- would bypass due reconciliation. Require explicit salary month instead.
  if new.period_month is null then
    if exists(
      select 1 from public.restaurant_employee_salary_closings c
      where c.restaurant_id=new.restaurant_id and c.employee_id=new.employee_id and c.owner_recalled_at is null
    ) then
      raise exception 'Select the salary month for this salary or bonus payment; employee has an approved closing';
    end if;
    return new;
  end if;
  if new.period_month<>date_trunc('month',new.period_month)::date then
    raise exception 'Salary month must be the first calendar day of the month';
  end if;
  -- The existing payment guard also locks the employee. This explicit lock
  -- protects cap calculations even if the order of unrelated triggers changes.
  perform 1 from public.restaurant_employees e
  where e.restaurant_id=new.restaurant_id and e.id=new.employee_id for update;
  if not found then
    raise exception 'Employee is not part of the selected restaurant';
  end if;
  select * into v_closing from public.restaurant_employee_salary_closings c
  where c.restaurant_id=new.restaurant_id and c.employee_id=new.employee_id and c.owner_recalled_at is null
    and c.period_month=new.period_month;
  if not found then
    return new; -- Preserve ordinary salary records before month approval.
  end if;
  if new.payment_date>v_today then
    raise exception 'Cannot record future-dated paid salary against an approved closing';
  end if;
  if new.amount is null or new.amount<=0 or new.amount<>round(new.amount,2) then
    raise exception 'Enter an actual positive salary amount with at most two decimal places';
  end if;
  select coalesce(sum(p.amount),0) into v_paid
  from public.restaurant_employee_payments p
  where p.restaurant_id=new.restaurant_id and p.employee_id=new.employee_id
    and p.period_month=new.period_month and p.payment_type in ('Salary','Bonus');
  v_available:=v_closing.approved_gross+v_closing.approved_bonus
    -v_closing.approved_deduction-v_closing.advance_applied-v_paid;
  if new.amount>v_available then
    raise exception 'Payment exceeds approved salary balance. Remaining amount: %',greatest(v_available,0)
      using errcode='23514';
  end if;
  return new;
end;
$function$
;
-- Private tables are RPC-only. RLS denies accidental direct grants later.
do $$declare t text;begin foreach t in array array['owner_operation_requests','owner_expense_bills','owner_expense_allocations','owner_purchase_receipts','owner_purchase_receipt_lines','owner_stock_reviews','owner_recipes','owner_recipe_uses','owner_recipe_use_movements','owner_attendance_history','owner_payroll_drafts','owner_payroll_draft_lines','owner_settlement_reviews','owner_report_presets','owner_cash_closings']loop
 execute format('alter table private.%I enable row level security',t);execute format('revoke all on private.%I from public,anon,authenticated',t);end loop;end$$;

CREATE OR REPLACE FUNCTION public.guard_purchase_with_stock_postings()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if tg_op='UPDATE' and (
  new.id is distinct from old.id
  or new.restaurant_id is distinct from old.restaurant_id
  or new.created_by is distinct from old.created_by
 ) then raise exception 'Purchase identity and ownership fields are immutable'; end if;
 if exists(
  select 1 from public.restaurant_purchase_items pi
  join public.restaurant_stock_movements sm on sm.purchase_item_id=pi.id
  where pi.purchase_id=old.id
 ) or exists(select 1 from private.owner_purchase_receipts r where r.purchase_id=old.id) then
  if tg_op='DELETE' then raise exception 'Purchase already posted to inventory cannot be deleted'; end if;
  if new.supplier_id is distinct from old.supplier_id
   or new.supplier_name_snapshot is distinct from old.supplier_name_snapshot
   or new.purchase_date is distinct from old.purchase_date
   or new.invoice_number is distinct from old.invoice_number
   or new.total_amount is distinct from old.total_amount then
   raise exception 'Purchase details linked to stock cannot be changed; only payment and notes may be updated';
  end if;
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end;
$function$
;
create or replace function private.owner_ops_purchase_line_guard()
returns trigger language plpgsql security definer set search_path='' as $$declare pid uuid;rid uuid;begin
 pid:=case when tg_op='DELETE'then old.purchase_id else new.purchase_id end;
 select restaurant_id into rid from public.restaurant_purchases where id=pid;
 if exists(select 1 from public.restaurant_purchases p where p.id=pid and p.owner_receiving_mode='deferred'and(
  exists(select 1 from private.owner_purchase_receipts r where r.purchase_id=p.id)or p.paid_amount>0 or exists(select 1 from public.restaurant_supplier_payments sp where sp.purchase_id=p.id)))then
  raise exception 'Received or paid purchase lines are immutable';
 end if;
 if tg_op='DELETE'then return old;end if;return new;
end$$;
revoke all on function private.owner_ops_purchase_line_guard()from public,anon,authenticated;
drop trigger if exists owner_ops_purchase_lines_immutable on public.restaurant_purchase_items;
create trigger owner_ops_purchase_lines_immutable before insert or update or delete on public.restaurant_purchase_items for each row execute function private.owner_ops_purchase_line_guard();
create or replace function private.owner_ops_allocated_expense_guard()
returns trigger language plpgsql security definer set search_path='' as $$declare oldj jsonb:=to_jsonb(old);newj jsonb:=case when tg_op='UPDATE'then to_jsonb(new)else '{}'::jsonb end;begin
 if exists(select 1 from private.owner_expense_allocations a where a.restaurant_expense_id=old.id or a.property_expense_id=old.id)then
  if tg_op='DELETE'or oldj->'amount'is distinct from newj->'amount'or oldj->'expense_date'is distinct from newj->'expense_date'or oldj->'payment_method'is distinct from newj->'payment_method'or oldj->'method'is distinct from newj->'method'or oldj->'restaurant_id'is distinct from newj->'restaurant_id'or oldj->'property_id'is distinct from newj->'property_id'then raise exception 'Allocated expense payment money/date/source are immutable';end if;
 end if;
 if tg_op='DELETE'then return old;end if;return new;
end$$;
revoke all on function private.owner_ops_allocated_expense_guard()from public,anon,authenticated;
drop trigger if exists owner_ops_expense_payment_immutable on public.restaurant_expenses;
create trigger owner_ops_expense_payment_immutable before update or delete on public.restaurant_expenses for each row execute function private.owner_ops_allocated_expense_guard();
drop trigger if exists owner_ops_expense_payment_immutable on public.bite_property_expenses;
create trigger owner_ops_expense_payment_immutable before update or delete on public.bite_property_expenses for each row execute function private.owner_ops_allocated_expense_guard();

create or replace function private.owner_ops_access(p_property uuid,p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r text;outlet boolean:=false;mgr boolean:=false;own boolean:=false;f boolean;s boolean;i boolean;
begin
 r:=private.bite_property_role(p_property);
 if auth.uid() is null or r is null or public.is_platform_admin() then raise exception 'Active property membership required' using errcode='42501';end if;
 if p_restaurant is not null then
  if not exists(select 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=p_restaurant)then raise exception 'Outlet is outside selected property' using errcode='42501';end if;
  outlet:=public.is_restaurant_member(p_restaurant);mgr:=public.has_restaurant_role(p_restaurant,array['owner','manager']);own:=public.has_restaurant_role(p_restaurant,array['owner']);
 end if;
 f:=private.bite_can(p_property,'reporting');i:=mgr and private.bite_can(p_property,'inventory');s:=mgr and private.bite_can(p_property,'staff_management');
 return jsonb_build_object('finance',f,'owner',own and f,'financeWrite',private.bite_staff_can(p_property,'expenses') and (own or p_restaurant is null),
 'expenseEntry',private.bite_staff_can(p_property,'expense_entry') or private.bite_can(p_property,'expenses'),
 'inventory',i,'staff',s,'payroll',own and private.bite_staff_can(p_property,'salary_manage') and private.bite_can(p_property,'staff_management'),
 'customers',outlet and f,'settlements',mgr and f,'closeDay',r in('owner','manager') and f and private.bite_staff_can(p_property,'close_day'));
end$$;
revoke all on function private.owner_ops_access(uuid,uuid) from public,anon,authenticated;

create or replace function private.owner_ops_assert_open_day(p_property uuid,p_day date)
returns void language plpgsql security definer set search_path='' as $$begin
 perform pg_advisory_xact_lock(hashtextextended('owner_ops_cash:'||p_property::text,0));
 if exists(select 1 from private.owner_cash_closings where property_id=p_property and day=p_day and locked)then raise exception 'This business day is locked. Use a documented correction on an open day.' using errcode='23514';end if;
end$$;
revoke all on function private.owner_ops_assert_open_day(uuid,date) from public,anon,authenticated;
create or replace function private.owner_ops_cash_guard()
returns trigger language plpgsql security definer set search_path='' as $$
declare j jsonb;p uuid;d date;rid uuid;v jsonb;begin
 for j in select x from jsonb_array_elements(case when tg_op='UPDATE' then jsonb_build_array(to_jsonb(old),to_jsonb(new)) when tg_op='DELETE' then jsonb_build_array(to_jsonb(old)) else jsonb_build_array(to_jsonb(new)) end)x loop
  if tg_table_name='bite_folio_entries' then
   if j->>'status'<>'confirmed' or j->>'kind' not in('payment','advance','deposit_hold','refund','deposit_return') then continue;end if;
   d:=private.owner_ops_business_day((j->>'created_at')::timestamptz);
  elsif tg_table_name='restaurant_customer_ledger_entries' then
   if j->>'entry_type'<>'credit' then continue;end if;d:=(j->>'entry_date')::date;
  elsif tg_table_name='restaurant_employee_payments' then
   if j->>'payment_type'='Deduction' then continue;end if;d:=(j->>'payment_date')::date;
  elsif tg_table_name='restaurant_purchases' then
   if coalesce((j->>'paid_amount')::numeric,0)<=0 then continue;end if;d:=(j->>'purchase_date')::date;
  else d:=coalesce((j->>'payment_date')::date,(j->>'refund_date')::date,(j->>'expense_date')::date,(j->>'entry_date')::date);end if;
  if d is null then continue;end if;
  p:=(j->>'property_id')::uuid;rid:=(j->>'restaurant_id')::uuid;
  if p is not null then perform private.owner_ops_assert_open_day(p,d);
  else for p in select property_id from public.bite_property_outlets where restaurant_id=rid order by property_id loop perform private.owner_ops_assert_open_day(p,d);end loop;end if;
 end loop;
 if tg_op='DELETE' then return old;end if;return new;
end$$;
revoke all on function private.owner_ops_cash_guard() from public,anon,authenticated;
do $$declare t text;begin foreach t in array array['bite_folio_entries','bite_property_expenses','bite_daily_book_entries','restaurant_expenses','restaurant_purchases','restaurant_order_payments','restaurant_order_refunds','restaurant_supplier_payments','restaurant_employee_payments','restaurant_cashbook_manual_entries','restaurant_customer_ledger_entries']loop
 execute format('drop trigger if exists owner_ops_closed_day on public.%I',t);
 execute format('create trigger owner_ops_closed_day before insert or update or delete on public.%I for each row execute function private.owner_ops_cash_guard()',t);
end loop;end$$;

-- Restrictive policies intersect existing permissive membership policies. Standalone
-- outlet memberships and established platform-admin reads retain their current scope.
do $$declare t text;begin foreach t in array array['order_financials','restaurant_settlements','restaurant_suppliers','restaurant_supplier_payments']loop
 execute format('drop policy if exists owner_ops_finance_boundary on public.%I',t);
 execute format('create policy owner_ops_finance_boundary on public.%I as restrictive for select to authenticated using (public.is_platform_admin() or private.bite_restaurant_staff_can(restaurant_id,%L))',t,case when t='restaurant_suppliers' then 'inventory' else 'reporting' end);
end loop;end$$;
create table if not exists private.owner_expense_attachments(
 expense_id uuid primary key,property_id uuid not null references public.bite_properties(id),bucket text not null default 'bite-owner-receipts',path text not null,name text not null,mime_type text not null,updated_by uuid not null references auth.users(id),updated_at timestamptz not null default now()
);
alter table private.owner_expense_attachments enable row level security;
revoke all on private.owner_expense_attachments from public,anon,authenticated;
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('bite-owner-receipts','bite-owner-receipts',false,2097152,array['image/png','image/jpeg','image/webp','application/pdf']) on conflict(id) do nothing;
create or replace function private.owner_ops_receipt_allowed(p_name text,p_write boolean)
returns boolean language plpgsql stable security definer set search_path='' as $$declare p uuid;begin
 if auth.uid() is null or public.is_platform_admin() then return false;end if;
 begin p:=split_part(p_name,'/',1)::uuid;exception when invalid_text_representation then return false;end;
 if private.bite_property_role(p) is null then return false;end if;
 if p_write then return split_part(p_name,'/',2)=auth.uid()::text and (private.bite_staff_can(p,'expense_entry') or private.bite_can(p,'expenses'));end if;
 return private.bite_can(p,'reporting') or split_part(p_name,'/',2)=auth.uid()::text;
end$$;
revoke all on function private.owner_ops_receipt_allowed(text,boolean) from public,anon;
grant execute on function private.owner_ops_receipt_allowed(text,boolean) to authenticated;
drop policy if exists owner_ops_receipt_insert on storage.objects;
create policy owner_ops_receipt_insert on storage.objects for insert to authenticated with check(bucket_id='bite-owner-receipts' and private.owner_ops_receipt_allowed(name,true));
drop policy if exists owner_ops_receipt_read on storage.objects;
create policy owner_ops_receipt_read on storage.objects for select to authenticated using(bucket_id='bite-owner-receipts' and private.owner_ops_receipt_allowed(name,false));
-- No update/delete policy: attached original receipt objects are immutable.

create or replace function private.owner_ops_amount(p jsonb,k text,zero_ok boolean default false)
returns numeric language plpgsql immutable set search_path='' as $$declare n numeric;begin
 n:=nullif(p->>k,'')::numeric;
 if n is null or n<0 or (not zero_ok and n=0) or n<>round(n,2) or n>99999999.99 then raise exception 'Enter a valid amount for % (at most two decimal places)',k;end if;return n;
end$$;
create or replace function private.owner_ops_method(p text)
returns text language plpgsql immutable set search_path='' as $$begin
 return case p when 'cash' then 'Cash' when 'upi' then 'UPI' when 'bank' then 'Bank Transfer' when 'card' then 'Card' else null end;
end$$;
create or replace function private.owner_ops_stock_quantity(p_item uuid)
returns numeric language sql stable security definer set search_path='' as $$
 select coalesce(sum(case when movement_type in('opening','purchase','adjustment_in')then quantity else -quantity end),0) from public.restaurant_stock_movements where inventory_item_id=p_item
$$;
revoke all on function private.owner_ops_amount(jsonb,text,boolean),private.owner_ops_method(text),private.owner_ops_stock_quantity(uuid) from public,anon,authenticated;

-- The authorization marker is private transaction state, not a user-settable GUC.
create table if not exists private.owner_recipe_write_authorizations(
 movement_id uuid primary key,use_id uuid not null references private.owner_recipe_uses(id),item_id uuid not null,
 quantity numeric(14,3) not null,actor_id uuid,transaction_id bigint not null,backend_pid integer not null
);
alter table private.owner_recipe_write_authorizations enable row level security;
revoke all on private.owner_recipe_write_authorizations from public,anon,authenticated;
alter table public.restaurant_stock_movements add column if not exists owner_recipe_use_id uuid references private.owner_recipe_uses(id);
create unique index if not exists owner_recipe_movement_once on public.restaurant_stock_movements(owner_recipe_use_id,inventory_item_id)where owner_recipe_use_id is not null;
create or replace function private.owner_ops_recipe_write_allowed(j jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare a private.owner_recipe_write_authorizations;u private.owner_recipe_uses;o public.orders;allowed boolean;begin
 select * into a from private.owner_recipe_write_authorizations where movement_id=(j->>'id')::uuid and transaction_id=txid_current()and backend_pid=pg_backend_pid()for update;
 if not found then return false;end if;
 select * into u from private.owner_recipe_uses where id=a.use_id and id=(j->>'owner_recipe_use_id')::uuid for update;
 if not found or u.status<>'blocked'or u.order_id is null or a.actor_id is distinct from auth.uid()or u.created_by is distinct from auth.uid()then return false;end if;
 select * into o from public.orders where id=u.order_id and restaurant_id=u.restaurant_id;
 if not found or o.status in('Cancelled','Rejected')or not exists(select 1 from public.bite_property_outlets where property_id=u.property_id and restaurant_id=u.restaurant_id)then return false;end if;
 allowed:=private.bite_property_role(u.property_id)is not null and(
   (o.created_by=auth.uid()and(o.channel like 'POS - %')and(private.bite_staff_can(u.property_id,'pos_entry')or private.bite_staff_can(u.property_id,'room_charge')))
   or(o.channel~*'own platform|website|^web$'and private.bite_staff_can(u.property_id,'orders_manage')));
 if not allowed or(j->>'restaurant_id')::uuid<>u.restaurant_id or(j->>'inventory_item_id')::uuid<>a.item_id or(j->>'quantity')::numeric<>a.quantity or(u.needs->>a.item_id::text)::numeric<>a.quantity or j->>'movement_type'<>'adjustment_out'or(j->>'created_by')::uuid is distinct from auth.uid()then return false;end if;
 delete from private.owner_recipe_write_authorizations where movement_id=a.movement_id;
 return true;
end$$;
revoke all on function private.owner_ops_recipe_write_allowed(jsonb)from public,anon,authenticated;

CREATE OR REPLACE FUNCTION private.bite_guard_restaurant_staff()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare row_data jsonb;rid uuid;oid uuid;pid uuid;permission text;
begin
 row_data:=case when TG_OP='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 rid:=case when TG_TABLE_NAME='restaurants' then (row_data->>'id')::uuid else nullif(row_data->>'restaurant_id','')::uuid end;
 if rid is null then oid:=nullif(row_data->>'order_id','')::uuid;select restaurant_id into rid from public.orders where id=oid;end if;
 if TG_TABLE_NAME='restaurant_stock_movements' and TG_OP='INSERT' and private.owner_ops_recipe_write_allowed(row_data) then return new;end if;
 if rid is null and TG_TABLE_NAME='restaurant_purchase_items' then execute 'select restaurant_id from public.restaurant_purchases where id=$1' into rid using (row_data->>'purchase_id')::uuid;end if;
 if rid is null then if TG_OP='DELETE' then return old;else return new;end if;end if;
 if TG_OP='INSERT' and oid is not null and exists(select 1 from public.orders where id=oid and customer_id=auth.uid() and coalesce(channel,'') not like 'POS - %') then return new;end if;
 -- Ordinary customers can still place and read their own food orders.
 if TG_TABLE_NAME='orders' and TG_OP='INSERT' and nullif(row_data->>'customer_id','')::uuid=auth.uid() then if TG_OP='DELETE' then return old;else return new;end if;end if;
 select o.property_id into pid from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id and m.user_id=auth.uid() where o.restaurant_id=rid limit 1;
 if pid is not null and private.bite_property_role(pid) is distinct from 'owner'
 and not exists(select 1 from public.restaurant_members where restaurant_id=rid and user_id=auth.uid() and role='owner') then
  perform 1 from public.bite_properties where id=pid for update;
  if TG_OP='DELETE' then raise exception 'Only the hotel owner can delete records' using errcode='42501';end if;
  permission:=TG_ARGV[0];
  if TG_TABLE_NAME='orders' then permission:=case when coalesce(row_data->>'channel','') like 'POS - %' then 'pos_entry' else 'orders_manage' end;end if;
  if not private.bite_restaurant_staff_can(rid,permission) and not(permission='pos_entry' and coalesce(current_setting('bite.staff_room_charge_scope',true),'')=pid::text and private.bite_staff_can(pid,'room_charge')) then raise exception 'Owner has not allowed this operation' using errcode='42501';end if;
 end if;
 if TG_OP='DELETE' then return old;else return new;end if;
end $function$
;

create or replace function private.owner_apply_recipe_use(p_use uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare u private.owner_recipe_uses;i record;m uuid;shortages jsonb:='[]';begin
 select * into u from private.owner_recipe_uses where id=p_use for update;
 if not found then raise exception 'Recipe usage not found';end if;
 if u.status in('applied','skipped')then return jsonb_build_object('id',u.id,'status',u.status);end if;
 -- Stable lock order across recipes avoids conflicting multi-ingredient deadlocks.
 for i in select key::uuid id,value::numeric quantity from jsonb_each_text(u.needs) order by key loop
  perform 1 from public.restaurant_inventory_items where id=i.id and restaurant_id=u.restaurant_id and is_active for update;
  if not found then raise exception 'Recipe ingredient is outside business or inactive';end if;
  if private.owner_ops_stock_quantity(i.id)<i.quantity then shortages:=shortages||jsonb_build_array(jsonb_build_object('itemId',i.id,'required',i.quantity,'available',private.owner_ops_stock_quantity(i.id)));end if;
 end loop;
 if jsonb_array_length(shortages)>0 then update private.owner_recipe_uses set note='Insufficient stock. Review quantities before retry.' where id=u.id;return jsonb_build_object('id',u.id,'status','blocked','shortages',shortages);end if;
 for i in select key::uuid id,value::numeric quantity from jsonb_each_text(u.needs) order by key loop
  if i.quantity<=0 then raise exception 'Recipe ingredient quantity must be positive';end if;
  m:=gen_random_uuid();
  if u.order_id is not null then insert into private.owner_recipe_write_authorizations(movement_id,use_id,item_id,quantity,actor_id,transaction_id,backend_pid)values(m,u.id,i.id,i.quantity,auth.uid(),txid_current(),pg_backend_pid());end if;
  insert into public.restaurant_stock_movements(id,restaurant_id,inventory_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by,owner_recipe_use_id)
  select m,u.restaurant_id,i.id,'adjustment_out',i.quantity,owner_unit_cost,u.day,'Recipe '||left(u.source_id,100),'Recipe usage '||u.id,coalesce(auth.uid(),u.created_by),u.id from public.restaurant_inventory_items where id=i.id returning id into m;
  delete from private.owner_recipe_write_authorizations where movement_id=m;
  insert into private.owner_recipe_use_movements(use_id,item_id,movement_id)values(u.id,i.id,m);
 end loop;
 update private.owner_recipe_uses set status='applied',applied_at=now(),note='Ingredients consumed once for this source.' where id=u.id;
 return jsonb_build_object('id',u.id,'status','applied');
end$$;
revoke all on function private.owner_apply_recipe_use(uuid) from public,anon,authenticated;

create or replace function private.owner_consume_recipe_order(p_order uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare o public.orders;p uuid;u uuid;needs jsonb;snap jsonb;enabled boolean;order_lines jsonb;begin
 select * into o from public.orders where id=p_order for update;
 if not found or o.status in('Cancelled','Rejected')then raise exception 'Eligible order required for recipe usage';end if;
 select property_id into p from public.bite_property_outlets where restaurant_id=o.restaurant_id;
 if p is null then return jsonb_build_object('status','unmapped');end if;
 if auth.uid() is not null and p_actor is distinct from auth.uid()then raise exception 'Recipe actor mismatch' using errcode='42501';end if;
 select id into u from private.owner_recipe_uses where restaurant_id=o.restaurant_id and source_id=o.id::text;
 if found then return (select jsonb_build_object('id',id,'status',status)from private.owner_recipe_uses where id=u);end if;
 select 'inventory'=any(capabilities) into enabled from public.bite_properties where id=p;
 if to_regclass('public.bite_owner_room_pos_snapshots')is not null then execute 'select quote->''lines'' from public.bite_owner_room_pos_snapshots where order_id=$1 and restaurant_id=$2 and property_id=$3'into order_lines using o.id,o.restaurant_id,p;end if;
 if order_lines is null then select coalesce(jsonb_agg(jsonb_build_object('menu_item_id',oi.menu_item_id,'quantity',oi.quantity)),'[]')into order_lines from public.order_items oi where oi.order_id=o.id;end if;
 select coalesce(jsonb_object_agg(k,q),'{}') into needs from(
  select ing->>'stockId' k,round(sum((ing->>'quantity')::numeric*(oi->>'quantity')::numeric/r.servings),3)q
  from jsonb_array_elements(order_lines)oi join private.owner_recipes r on r.restaurant_id=o.restaurant_id and r.menu_item_id=nullif(oi->>'menu_item_id','')::uuid
  cross join lateral jsonb_array_elements(r.ingredients)ing group by ing->>'stockId')n;
 select coalesce(jsonb_agg(jsonb_build_object('recipeId',r.id,'version',r.version,'menuItemId',r.menu_item_id,'quantity',(oi->>'quantity')::numeric,'ingredients',r.ingredients,'servings',r.servings)),'[]')into snap
 from jsonb_array_elements(order_lines)oi join private.owner_recipes r on r.restaurant_id=o.restaurant_id and r.menu_item_id=nullif(oi->>'menu_item_id','')::uuid;
 if needs='{}'::jsonb then return jsonb_build_object('status','unmapped');end if;
 insert into private.owner_recipe_uses(restaurant_id,property_id,source_id,order_id,day,needs,recipe_snapshot,status,note,created_by)
 values(o.restaurant_id,p,o.id::text,o.id,private.owner_ops_business_day(o.order_date),needs,snap,case when enabled then 'blocked' else 'skipped'end,
 case when enabled then 'Awaiting stock check'else 'Inventory disabled when source posted; no automatic catch-up.'end,p_actor) returning id into u;
 return private.owner_apply_recipe_use(u);
end$$;
revoke all on function private.owner_consume_recipe_order(uuid,uuid) from public,anon,authenticated;
create or replace function private.owner_ops_ledger(p_property uuid,p_from date,p_to date)
returns table(id text,day date,kind text,source text,amount_paise bigint,method text,ref text,description text,direction text,deposit_applied boolean,customer_id uuid)
language sql stable security definer set search_path='' as $$
 with entries as(
 select 'cashbook:'||c.entry_id::text id,c.entry_date as day,
 case when c.direction='in'then 'collection'when c.source_type='order_refund'then 'refund'else 'expense'end kind,
 case when c.source_type='employee_payment'then 'payroll'when c.source_type in('purchase','supplier_payment')then 'supplier'else 'pos'end source,
 (c.amount*100)::bigint amount_paise,case c.payment_method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(c.payment_method)end method,
 c.source_id::text ref,c.description,c.direction,false deposit_applied,null::uuid customer_id
 from public.restaurant_cashbook_entries c where exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=c.restaurant_id)
 union all
 select 'folio:'||e.id,private.owner_ops_business_day(e.created_at),case e.kind when 'deposit_hold'then 'deposit-in'when 'deposit_return'then 'deposit-out'when 'deposit_apply'then 'transfer'when 'refund'then 'refund'else 'collection'end,
 'hotel',(e.amount*100)::bigint,case e.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.method)end,e.folio_id::text,e.description,
 case when e.kind in('refund','deposit_return','deposit_apply')then 'out'else 'in'end,e.kind='deposit_apply',null::uuid
 from public.bite_folio_entries e where e.property_id=p_property and e.status='confirmed'and e.kind in('payment','advance','refund','deposit_hold','deposit_return','deposit_apply')
 union all
 select 'property-expense:'||e.id,e.expense_date,'expense','hotel',(e.amount*100)::bigint,case e.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.method)end,e.id::text,e.description,'out',false,null::uuid from public.bite_property_expenses e where e.property_id=p_property
 union all
 select 'daybook:'||e.id,e.entry_date,case when e.kind in('expense','salary_payment','staff_advance')then 'expense'when e.kind in('transfer_in','transfer_out')then 'transfer'when e.kind='salary_expense'then 'noncash'else 'collection'end,'manual',(e.amount*100)::bigint,
 case e.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.method)end,e.id::text,e.description,
 case when e.kind in('expense','salary_payment','staff_advance','transfer_out')then 'out'when e.kind='salary_expense'then 'noncash'else 'in'end,false,null::uuid from public.bite_daily_book_entries e where e.property_id=p_property
 union all
 select 'sale:'||o.id,private.owner_ops_business_day(o.order_date),'sale',case when o.channel~*'own platform|website|^web$'then 'online'else 'pos'end,
 ((case when o.channel~*'own platform|website|^web$'then
   coalesce((select f.commissionable_food_value from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id),0)
  else greatest(o.amount-o.waived_off_amount-coalesce((select sum(r.cancelled_sale_amount)from public.restaurant_order_refunds r where r.order_id=o.id and r.restaurant_id=o.restaurant_id),0),0)end)*100)::bigint,
 null,o.id::text,case when o.channel~*'own platform|website|^web$'then 'Online food value · '||coalesce(o.order_code,o.id::text)else coalesce(o.order_code,'POS sale')end,'noncash',false,o.restaurant_customer_id
 from public.orders o where not o.is_demo and o.status not in('Cancelled','Rejected')and exists(select 1 from public.bite_property_outlets po where po.property_id=p_property and po.restaurant_id=o.restaurant_id)
 and not exists(select 1 from public.bite_folio_entries e where e.property_id=p_property and e.source_order_id=o.id)
 and(o.channel!~*'own platform|website|^web$'or exists(select 1 from public.order_financials f where f.order_id=o.id and f.restaurant_id=o.restaurant_id and not f.is_demo and f.payment_status in('paid','partially_refunded','refunded')))
 union all
 select 'hotel-sale:'||f.id,private.owner_ops_business_day(f.settled_at),'sale','hotel',(coalesce((f.invoice_snapshot->'totals'->>'charges')::numeric,0)*100)::bigint,null,f.id::text,coalesce(f.invoice_number,'Final hotel bill'),'noncash',false,null::uuid
 from public.bite_folios f where f.property_id=p_property and f.status='settled'
 )select * from entries where day between p_from and p_to order by day,id
$$;
revoke all on function private.owner_ops_ledger(uuid,date,date) from public,anon,authenticated;

create or replace function private.owner_ops_expense_pay(p_bill uuid,p_amount numeric,p_day date,p_method text,p_ref text)
returns uuid language plpgsql security definer set search_path='' as $$
declare b private.owner_expense_bills;paid numeric;eid uuid;aid uuid;begin
 select * into b from private.owner_expense_bills where id=p_bill for update;
 if not found then raise exception 'Expense bill not found';end if;
 if p_day<b.bill_date or p_day>(now()at time zone 'Asia/Kolkata')::date or p_method is null then raise exception 'Valid payment date and method required';end if;
 select coalesce(sum(amount),0)into paid from private.owner_expense_allocations where bill_id=b.id;
 if p_amount<=0 or p_amount>b.amount-paid then raise exception 'Payment exceeds remaining expense';end if;
 perform private.owner_ops_assert_open_day(b.property_id,p_day);
 if b.workspace='restaurant' then
  if not public.has_restaurant_role(b.restaurant_id,array['owner'])then raise exception 'Restaurant owner required for expense payment'using errcode='42501';end if;
  insert into public.restaurant_expenses(restaurant_id,expense_date,category,title,amount,payment_method,description,created_by)
  values(b.restaurant_id,p_day,'Other',b.title,p_amount,p_method,'Expense bill '||b.id||' · '||p_ref,auth.uid())returning id into eid;
  insert into private.owner_expense_allocations(bill_id,amount,payment_date,method,reference,restaurant_expense_id,created_by)values(b.id,p_amount,p_day,p_method,p_ref,eid,auth.uid())returning id into aid;
 else
  if not private.bite_staff_can(b.property_id,'expenses')and not private.bite_staff_can(b.property_id,'expense_entry')then raise exception 'Expense permission required'using errcode='42501';end if;
  insert into public.bite_property_expenses(property_id,description,amount,expense_date,method,created_by)values(b.property_id,b.title||' · '||p_ref,p_amount,p_day,p_method,auth.uid())returning id into eid;
  insert into private.owner_expense_allocations(bill_id,amount,payment_date,method,reference,property_expense_id,created_by)values(b.id,p_amount,p_day,p_method,p_ref,eid,auth.uid())returning id into aid;
 end if;
 return aid;
end$$;
revoke all on function private.owner_ops_expense_pay(uuid,numeric,date,text,text) from public,anon,authenticated;

create or replace function public.owner_operations_command(p_property uuid,p_restaurant uuid,p_action text,p_payload jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
#variable_conflict use_variable
declare
 rights jsonb;prior private.owner_operation_requests;result jsonb:='{}';before_value jsonb;after_value jsonb;
 id uuid:=nullif(p_payload->>'id','')::uuid;eid uuid;sid uuid;pid uuid;rid uuid;lid uuid;v_id uuid;day date:=coalesce(nullif(p_payload->>'day','')::date,(now()at time zone 'Asia/Kolkata')::date);
 amount numeric;paid numeric;available numeric;n numeric;delta numeric;total numeric;method text:=private.owner_ops_method(p_payload->>'method');
 b private.owner_expense_bills;purchase public.restaurant_purchases;line public.restaurant_purchase_items;item public.restaurant_inventory_items;
 emp public.restaurant_employees;att public.restaurant_employee_attendance;leave_row public.restaurant_employee_leaves;draft private.owner_payroll_drafts;dr private.owner_payroll_draft_lines;
 j jsonb;v record;need text;month date;notes text:=btrim(coalesce(p_payload->>'note',p_payload->>'reason',''));source_hash text;entries jsonb;expected numeric;
begin
 if p_request is null or p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Request ID and object payload required';end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 -- Permission revocation uses this same property lock. Re-evaluate after waiting.
 perform 1 from public.bite_properties where id=p_property for update;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 need:=case when p_action in('purchase_save','purchase_receive','purchase_cancel','supplier_save','stock_save','stock_count','stock_waste','recipe_save','recipe_use','recipe_retry')then 'inventory'
 when p_action in('staff_save','staff_status','attendance_save','leave_save','leave_review','leave_cancel')then 'staff'
 when p_action in('payroll_prepare','payroll_line','payroll_approve','payroll_recall','staff_advance','salary_payment')then 'payroll'
 when p_action in('supplier_payment','settlement_review')then 'owner'
 when p_action in('customer_save','customer_due','customer_receipt')then 'customers'
 when p_action='expense_save'then 'expenseEntry'when p_action='expense_payment'then 'financeWrite'
 when p_action in('cash_close','cash_reopen')then 'closeDay'when p_action='report_preset'then 'finance'else null end;
 if need is null then raise exception 'Unknown operation';end if;
 if need='inventory'and not private.bite_staff_can(p_property,'stock_entry')then raise exception 'Stock entry permission required'using errcode='42501';end if;
 if need='staff'and not private.bite_staff_can(p_property,'staff_entry')then raise exception 'Staff entry permission required'using errcode='42501';end if;
 if not coalesce((rights->>need)::boolean,false)then raise exception 'Operation permission denied: %',need using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('owner_ops_request:'||p_request::text,0));
 select * into prior from private.owner_operation_requests where request_id=p_request;
 if found then
  if prior.property_id<>p_property or prior.restaurant_id is distinct from p_restaurant or prior.actor_id<>auth.uid()or prior.action<>p_action or prior.payload<>p_payload then raise exception 'Request ID already used for different details'using errcode='23505';end if;
  return prior.result;
 end if;
 if day>(now()at time zone 'Asia/Kolkata')::date and p_action not in('leave_save','attendance_save')then raise exception 'Accounting date cannot be in the future';end if;
 if length(notes)>2000 then raise exception 'Note is too long';end if;

 if p_action='supplier_save' then
  if length(btrim(p_payload->>'name'))not between 2 and 120 then raise exception 'Supplier name must be 2 to 120 characters';end if;
  if id is not null then
   select to_jsonb(s)into before_value from public.restaurant_suppliers s where s.id=id and s.restaurant_id=p_restaurant for update;
   if not found then raise exception 'Supplier not found in selected outlet';end if;
   update public.restaurant_suppliers set name=btrim(p_payload->>'name'),phone=nullif(p_payload->>'contact',''),notes=notes,owner_category=coalesce(p_payload->>'category','')where restaurant_suppliers.id=id;
  else
   insert into public.restaurant_suppliers(restaurant_id,name,phone,notes,owner_category,created_by)values(p_restaurant,btrim(p_payload->>'name'),nullif(p_payload->>'contact',''),notes,coalesce(p_payload->>'category',''),auth.uid())returning restaurant_suppliers.id into id;
   amount:=private.owner_ops_amount(p_payload,'opening',true);
   if amount>0 then insert into public.restaurant_purchases(restaurant_id,supplier_id,purchase_date,invoice_number,total_amount,paid_amount,payment_method,notes,created_by)values(p_restaurant,id,day,'Opening payable',amount,0,'Unpaid','Opening payable entered with supplier',auth.uid());end if;
  end if;
 elsif p_action='purchase_save' then
  sid:=(p_payload->>'supplierId')::uuid;
  if not exists(select 1 from public.restaurant_suppliers where restaurant_id=p_restaurant and restaurant_suppliers.id=sid)then raise exception 'Select this outlet supplier';end if;
  if jsonb_typeof(p_payload->'lines')<>'array'or jsonb_array_length(p_payload->'lines')not between 1 and 100 then raise exception 'Enter 1 to 100 purchase lines';end if;
  if length(btrim(coalesce(p_payload->>'reference','')))not between 1 and 100 then raise exception 'Invoice reference is required';end if;
  if exists(select 1 from public.restaurant_purchases p where p.restaurant_id=p_restaurant and p.supplier_id=sid and p.id is distinct from id and lower(btrim(p.invoice_number))=lower(btrim(p_payload->>'reference')))then raise exception 'Supplier invoice reference already exists';end if;
  if id is not null then
   select * into purchase from public.restaurant_purchases where restaurant_purchases.id=id and restaurant_id=p_restaurant for update;
   if not found or purchase.owner_receiving_mode<>'deferred'or purchase.owner_cancelled_at is not null then raise exception 'Only an open deferred purchase can be edited';end if;
   if purchase.updated_at is distinct from (p_payload->>'expectedUpdated')::timestamptz then raise exception 'Purchase changed; reopen current bill';end if;
   if purchase.paid_amount>0 or exists(select 1 from public.restaurant_supplier_payments where purchase_id=id)or exists(select 1 from private.owner_purchase_receipts where purchase_id=id)then raise exception 'Received or paid purchase cannot be edited';end if;
   before_value:=to_jsonb(purchase);delete from public.restaurant_purchase_items where purchase_id=id;
  else
   insert into public.restaurant_purchases(restaurant_id,supplier_id,purchase_date,invoice_number,total_amount,payment_method,notes,created_by,owner_receiving_mode)
   values(p_restaurant,sid,day,btrim(p_payload->>'reference'),0,'Unpaid',notes,auth.uid(),'deferred')returning restaurant_purchases.id into id;
  end if;
  if (select count(*)from jsonb_array_elements(p_payload->'lines'))<>(select count(distinct x->>'stockId')from jsonb_array_elements(p_payload->'lines')x)then raise exception 'Each purchase stock item must be unique';end if;
  for j in select x from jsonb_array_elements(p_payload->'lines')x order by x->>'stockId' loop
   select * into item from public.restaurant_inventory_items where restaurant_id=p_restaurant and restaurant_inventory_items.id=(j->>'stockId')::uuid and is_active for update;
   if not found then raise exception 'Active stock item in this outlet required';end if;
   n:=(j->>'quantity')::numeric;amount:=(j->>'ratePaise')::numeric/100;
   if n is null or n<=0 or n<>round(n,3)or amount is null or amount<0 or amount<>round(amount,2)then raise exception 'Enter valid quantity and unit cost';end if;
   insert into public.restaurant_purchase_items(purchase_id,restaurant_id,item_name,quantity,unit,unit_cost,inventory_item_id)values(id,p_restaurant,item.name,n,item.unit,amount,item.id);
  end loop;
  select sum(line_total)into total from public.restaurant_purchase_items where purchase_id=id;
  update public.restaurant_purchases set supplier_id=sid,purchase_date=day,invoice_number=btrim(p_payload->>'reference'),notes=notes,total_amount=total,updated_at=now()where restaurant_purchases.id=id;
 elsif p_action='purchase_receive' then
  select * into purchase from public.restaurant_purchases where restaurant_purchases.id=id and restaurant_id=p_restaurant for update;
  if not found or purchase.owner_receiving_mode<>'deferred'or purchase.owner_cancelled_at is not null then raise exception 'Open deferred purchase required';end if;
  if day<purchase.purchase_date or length(notes)<3 then raise exception 'Valid receipt date and delivery note required';end if;
  if jsonb_typeof(p_payload->'items')<>'array'or jsonb_array_length(p_payload->'items')not between 1 and 100 then raise exception 'Receipt lines required';end if;
  if (select count(*)from jsonb_array_elements(p_payload->'items'))<>(select count(distinct x->>'lineId')from jsonb_array_elements(p_payload->'items')x)then raise exception 'Duplicate receipt line';end if;
  insert into private.owner_purchase_receipts(restaurant_id,purchase_id,receipt_date,note,request_id,created_by)values(p_restaurant,id,day,notes,p_request,auth.uid())returning owner_purchase_receipts.id into rid;
  total:=0;
  for j in select x from jsonb_array_elements(p_payload->'items')x order by x->>'stockId'loop
   select * into line from public.restaurant_purchase_items where restaurant_purchase_items.id=(j->>'lineId')::uuid and purchase_id=id and restaurant_id=p_restaurant for update;
   if not found or line.inventory_item_id is distinct from (j->>'stockId')::uuid then raise exception 'Purchase line does not belong to selected bill';end if;
   select coalesce(sum(quantity),0)into paid from private.owner_purchase_receipt_lines where purchase_item_id=line.id;
   if paid is distinct from (j->>'expectedReceived')::numeric then raise exception 'Received quantity changed; reload delivery review';end if;
   n:=(j->>'quantity')::numeric;
   if n is null or n<0 or n<>round(n,3)or n>line.quantity-paid then raise exception 'Receipt exceeds remaining quantity';end if;
   if n=0 then continue;end if;
   insert into private.owner_purchase_receipt_lines(receipt_id,purchase_item_id,inventory_item_id,quantity)values(rid,line.id,line.inventory_item_id,n)returning owner_purchase_receipt_lines.id into lid;
   insert into public.restaurant_stock_movements(restaurant_id,inventory_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by,owner_receipt_line_id)
   values(p_restaurant,line.inventory_item_id,'purchase',n,line.unit_cost,day,purchase.invoice_number,notes,auth.uid(),lid);
   total:=total+n;
  end loop;
  if total=0 then raise exception 'Receive at least one positive quantity';end if;
  result:=jsonb_build_object('id',id,'receiptId',rid);
 elsif p_action='purchase_cancel' then
  select * into purchase from public.restaurant_purchases where restaurant_purchases.id=id and restaurant_id=p_restaurant for update;
  if not found or purchase.owner_receiving_mode<>'deferred'or purchase.owner_cancelled_at is not null then raise exception 'Open deferred purchase required';end if;
  if length(notes)<8 or purchase.paid_amount>0 or exists(select 1 from private.owner_purchase_receipts where purchase_id=id)or exists(select 1 from public.restaurant_supplier_payments where purchase_id=id)then raise exception 'Clear reason required; paid/received purchase cannot be cancelled';end if;
  before_value:=to_jsonb(purchase);update public.restaurant_purchases set owner_cancelled_at=now(),owner_cancel_reason=notes where restaurant_purchases.id=id;
 elsif p_action='supplier_payment' then
  pid:=nullif(p_payload->>'billId','')::uuid;amount:=private.owner_ops_amount(p_payload,'amount');
  if exists(select 1 from private.owner_expense_bills where owner_expense_bills.id=pid and property_id=p_property and supplier_id=id)then
   v_id:=private.owner_ops_expense_pay(pid,amount,day,method,btrim(p_payload->>'reference'));
  else
   if not exists(select 1 from public.restaurant_purchases where restaurant_purchases.id=pid and restaurant_id=p_restaurant and supplier_id=id and owner_cancelled_at is null)then raise exception 'Choose this supplier unpaid bill';end if;
   v_id:=public.record_restaurant_supplier_payment(p_restaurant,pid,amount,day,method,p_request,btrim(p_payload->>'reference'));
  end if;
  result:=jsonb_build_object('id',v_id,'supplierId',id);
 elsif p_action='expense_save' then
  amount:=private.owner_ops_amount(p_payload,'amount');
  if p_payload->>'workspace' not in('hotel','restaurant','shared')then raise exception 'Select a valid expense workspace';end if;
  if p_payload->>'workspace'='restaurant'and not public.has_restaurant_role(p_restaurant,array['owner'])then raise exception 'Restaurant owner required for expense bills'using errcode='42501';end if;
  if p_payload->>'workspace' in('hotel','shared')and not private.bite_staff_can(p_property,'expense_entry')and not private.bite_can(p_property,'expenses')then raise exception 'Property expense permission required'using errcode='42501';end if;
  sid:=nullif(p_payload->>'supplierId','')::uuid;
  if sid is not null and not exists(select 1 from public.restaurant_suppliers s where s.id=sid and s.restaurant_id=p_restaurant)then raise exception 'Supplier outside selected outlet';end if;
  if id is not null then
   if not coalesce((rights->>'finance')::boolean,false)then raise exception 'Expense history edit permission required'using errcode='42501';end if;
   select * into b from private.owner_expense_bills where owner_expense_bills.id=id and property_id=p_property for update;
   if not found then
    -- Historical paid entries keep immutable money/date. Metadata amendments are audited.
    select to_jsonb(e)into before_value from public.restaurant_expenses e where e.id=id and e.restaurant_id=p_restaurant for update;
    if found then
     if not public.has_restaurant_role(p_restaurant,array['owner'])or amount<>(before_value->>'amount')::numeric or day<>(before_value->>'expense_date')::date then raise exception 'Paid historical amount/date are immutable';end if;
     update public.restaurant_expenses set title=btrim(p_payload->>'title'),description=notes where restaurant_expenses.id=id;
    else
     select to_jsonb(e)into before_value from public.bite_property_expenses e where e.id=id and e.property_id=p_property for update;
     if not found or amount<>(before_value->>'amount')::numeric or day<>(before_value->>'expense_date')::date then raise exception 'Paid historical expense not found or amount/date changed';end if;
     update public.bite_property_expenses set description=btrim(p_payload->>'title')where bite_property_expenses.id=id;
    end if;
   else
    before_value:=to_jsonb(b);
    if b.updated_at is distinct from nullif(p_payload->>'expectedUpdated','')::timestamptz then raise exception 'Expense changed; reload current record';end if;
    select coalesce(sum(a.amount),0)into paid from private.owner_expense_allocations a where a.bill_id=id;
    if amount<paid or (paid>0 and (b.workspace<>p_payload->>'workspace'or b.supplier_id is distinct from sid or b.bill_date<>day))then raise exception 'Paid expense identity is immutable and total cannot be below payments';end if;
    update private.owner_expense_bills set title=btrim(p_payload->>'title'),category=p_payload->>'category',workspace=p_payload->>'workspace',supplier_id=sid,bill_date=day,amount=amount,note=notes,updated_at=now()where owner_expense_bills.id=id;
   end if;
  else
   insert into private.owner_expense_bills(property_id,restaurant_id,supplier_id,title,category,workspace,bill_date,amount,note,created_by)
   values(p_property,p_restaurant,sid,btrim(p_payload->>'title'),coalesce(p_payload->>'category','Other'),p_payload->>'workspace',day,amount,notes,auth.uid())returning owner_expense_bills.id into id;
   if coalesce(p_payload->>'initialMethod','unpaid')<>'unpaid'then perform private.owner_ops_expense_pay(id,amount,day,private.owner_ops_method(p_payload->>'initialMethod'),'Paid at bill entry');end if;
  end if;
  if nullif(p_payload->>'receiptPath','')is not null then
   if split_part(p_payload->>'receiptPath','/',1)<>p_property::text or not exists(select 1 from storage.objects where bucket_id='bite-owner-receipts'and name=p_payload->>'receiptPath')then raise exception 'Confirmed private receipt upload required';end if;
   insert into private.owner_expense_attachments(expense_id,property_id,path,name,mime_type,updated_by)values(id,p_property,p_payload->>'receiptPath',p_payload->>'receiptName',p_payload->>'receiptType',auth.uid())
   on conflict(expense_id)do update set path=excluded.path,name=excluded.name,mime_type=excluded.mime_type,updated_by=excluded.updated_by,updated_at=now();
  end if;
 elsif p_action='expense_payment' then
  select * into b from private.owner_expense_bills where owner_expense_bills.id=id and property_id=p_property for update;
  if not found then raise exception 'Unpaid expense bill not found';end if;
  v_id:=private.owner_ops_expense_pay(id,private.owner_ops_amount(p_payload,'amount'),day,method,btrim(p_payload->>'reference'));result:=jsonb_build_object('id',id,'paymentId',v_id);
 elsif p_action in('customer_save','customer_due','customer_receipt')then
  if p_action<>'customer_receipt'and not public.has_restaurant_role(p_restaurant,array['owner','manager'])then raise exception 'Customer management requires owner or manager'using errcode='42501';end if;
  if p_action='customer_save'then
   if length(btrim(p_payload->>'name'))not between 2 and 120 then raise exception 'Customer name must be 2 to 120 characters';end if;
   if id is not null then
    select to_jsonb(c)into before_value from public.restaurant_customers c where c.id=id and c.restaurant_id=p_restaurant for update;
    if not found then raise exception 'Customer not found';end if;
    update public.restaurant_customers set full_name=btrim(p_payload->>'name'),notes=notes where restaurant_customers.id=id;
   else
    insert into public.restaurant_customers(restaurant_id,full_name,notes,status,created_by)values(p_restaurant,btrim(p_payload->>'name'),notes,'Active',auth.uid())returning restaurant_customers.id into id;
    amount:=private.owner_ops_amount(p_payload,'opening',true);
    if amount>0 then insert into public.restaurant_customer_ledger_entries(restaurant_id,customer_id,entry_date,entry_type,amount,reference,description,created_by)values(p_restaurant,id,day,'debit',amount,'Opening balance','Opening balance; not a new sale',auth.uid());end if;
   end if;
  else
   perform 1 from public.restaurant_customers where restaurant_customers.id=id and restaurant_id=p_restaurant and status='Active'for update;
   if not found then raise exception 'Active customer in this outlet required';end if;
   amount:=private.owner_ops_amount(p_payload,'amount');
   if p_action='customer_due'then
    if length(btrim(coalesce(p_payload->>'reference',''))) <3 or length(notes)<3 then raise exception 'Source reference and reason required';end if;
    insert into public.restaurant_customer_ledger_entries(restaurant_id,customer_id,entry_date,entry_type,amount,reference,description,created_by)values(p_restaurant,id,day,'debit',amount,p_payload->>'reference',notes,auth.uid())returning restaurant_customer_ledger_entries.id into v_id;
   else
    if not private.bite_staff_can(p_property,'payment_entry')then raise exception 'Payment entry permission required'using errcode='42501';end if;
    v_id:=public.record_restaurant_khata_receipt(p_restaurant,id,amount,day,method,p_request,coalesce(p_payload->>'reference',''),coalesce(p_payload->>'note',''),false);
   end if;
   result:=jsonb_build_object('id',id,'entryId',v_id);
  end if;
 elsif p_action='stock_save'then
  n:=coalesce(nullif(p_payload->>'min','')::numeric,0);amount:=private.owner_ops_amount(p_payload,'rate',true);
  if n<0 or n<>round(n,3)or length(btrim(coalesce(p_payload->>'name','')))not between 1 and 160 then raise exception 'Valid stock name and reorder level required';end if;
  if id is not null then
   select * into item from public.restaurant_inventory_items where restaurant_inventory_items.id=id and restaurant_id=p_restaurant for update;
   if not found then raise exception 'Stock item not found';end if;before_value:=to_jsonb(item);
   update public.restaurant_inventory_items set name=btrim(p_payload->>'name'),category=p_payload->>'category',reorder_level=n,owner_unit_cost=amount where restaurant_inventory_items.id=id;
  else
   if p_payload->>'unit'not in('kg','L','pcs')then raise exception 'Choose a supported base unit';end if;
   insert into public.restaurant_inventory_items(restaurant_id,name,category,unit,reorder_level,owner_unit_cost,created_by)values(p_restaurant,btrim(p_payload->>'name'),p_payload->>'category',p_payload->>'unit',n,amount,auth.uid())returning restaurant_inventory_items.id into id;
   n:=coalesce((p_payload->>'opening')::numeric,0);if n<0 or n<>round(n,3)then raise exception 'Opening quantity must be nonnegative with 3 decimals';end if;
   if n>0 then insert into public.restaurant_stock_movements(restaurant_id,inventory_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by)values(p_restaurant,id,'opening',n,amount,day,'Opening quantity','Initial stock quantity',auth.uid());end if;
  end if;
 elsif p_action in('stock_count','stock_waste')then
  if p_action='stock_waste'then id:=(p_payload->>'stockId')::uuid;end if;
  select * into item from public.restaurant_inventory_items where restaurant_inventory_items.id=id and restaurant_id=p_restaurant and is_active for update;
  if not found then raise exception 'Active stock item required';end if;
  n:=private.owner_ops_stock_quantity(id);before_value:=jsonb_build_object('quantity',n);
  if n is distinct from coalesce((p_payload->>'before')::numeric,(p_payload->>'expected')::numeric)then raise exception 'Stock changed. Reopen quantity review.';end if;
  if length(notes)<3 or length(btrim(coalesce(p_payload->>'reason','')))<3 then raise exception 'Reason and review note required';end if;
  if p_action='stock_count'then total:=(p_payload->>'after')::numeric;else total:=n-(p_payload->>'quantity')::numeric;end if;
  if total is null or total<0 or total<>round(total,3)or (p_action='stock_waste'and total>=n)then raise exception 'Invalid count or wastage exceeds available quantity';end if;
  delta:=total-n;
  if delta<>0 then
   insert into public.restaurant_stock_movements(restaurant_id,inventory_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by)
   values(p_restaurant,id,case when p_action='stock_waste'then 'wastage'when delta<0 then 'adjustment_out'else 'adjustment_in'end,abs(delta),item.owner_unit_cost,day,p_request::text,p_payload->>'reason'||': '||notes,auth.uid())returning restaurant_stock_movements.id into v_id;
  end if;
  insert into private.owner_stock_reviews(property_id,restaurant_id,item_id,kind,day,before_quantity,after_quantity,unit_cost,reason,note,movement_id,created_by)
  values(p_property,p_restaurant,id,case when p_action='stock_count'then 'count'else 'waste'end,day,n,total,item.owner_unit_cost,p_payload->>'reason',notes,v_id,auth.uid());
  result:=jsonb_build_object('id',id,'before',n,'after',total,'movementId',v_id);
 elsif p_action='recipe_save'then
  sid:=(p_payload->>'menuId')::uuid;n:=(p_payload->>'servings')::numeric;
  if n is null or n<=0 or n<>round(n,3)or jsonb_typeof(p_payload->'ingredients')<>'array'or jsonb_array_length(p_payload->'ingredients')not between 1 and 100 then raise exception 'Recipe servings and ingredients required';end if;
  if not exists(select 1 from public.menu_items where menu_items.id=sid and restaurant_id=p_restaurant)then raise exception 'Menu item outside selected outlet';end if;
  if(select count(*)from jsonb_array_elements(p_payload->'ingredients'))<>(select count(distinct x->>'stockId')from jsonb_array_elements(p_payload->'ingredients')x)then raise exception 'Duplicate recipe ingredient';end if;
  for j in select x from jsonb_array_elements(p_payload->'ingredients')x loop
   if (j->>'quantity')::numeric<=0 or (j->>'quantity')::numeric<>round((j->>'quantity')::numeric,3)or not exists(select 1 from public.restaurant_inventory_items where restaurant_inventory_items.id=(j->>'stockId')::uuid and restaurant_id=p_restaurant and is_active)then raise exception 'Valid active ingredients required';end if;
  end loop;
  if id is not null then
   select to_jsonb(r)into before_value from private.owner_recipes r where r.id=id and restaurant_id=p_restaurant for update;if not found then raise exception 'Recipe not found';end if;
   update private.owner_recipes set name=p_payload->>'name',menu_item_id=sid,servings=n,ingredients=p_payload->'ingredients',note=notes,version=version+1,updated_at=now()where owner_recipes.id=id;
  else
   insert into private.owner_recipes(restaurant_id,menu_item_id,name,servings,ingredients,note,created_by)values(p_restaurant,sid,p_payload->>'name',n,p_payload->'ingredients',notes,auth.uid())returning owner_recipes.id into id;
  end if;
 elsif p_action='recipe_use'then
  select to_jsonb(r)into j from private.owner_recipes r where r.id=id and restaurant_id=p_restaurant for share;if not found then raise exception 'Recipe not found';end if;
  n:=(p_payload->>'portions')::numeric;if n is null or n<=0 or n<>round(n,3)or length(btrim(coalesce(p_payload->>'reference','')))<3 then raise exception 'Portions and unique batch reference required';end if;
  select jsonb_object_agg(x->>'stockId',round((x->>'quantity')::numeric*n/(j->>'servings')::numeric,3))into entries from jsonb_array_elements(j->'ingredients')x;
  insert into private.owner_recipe_uses(restaurant_id,property_id,source_id,day,needs,recipe_snapshot,status,note,created_by)
  values(p_restaurant,p_property,'batch:'||btrim(p_payload->>'reference'),day,entries,jsonb_build_array(j),'blocked','Manual preparation; no new sale',auth.uid())returning owner_recipe_uses.id into id;
  result:=private.owner_apply_recipe_use(id);
 elsif p_action='recipe_retry'then
  perform 1 from private.owner_recipe_uses where owner_recipe_uses.id=id and property_id=p_property and restaurant_id=p_restaurant for update;if not found then raise exception 'Usage not found';end if;
  result:=private.owner_apply_recipe_use(id);
 elsif p_action='staff_save'then
  amount:=private.owner_ops_amount(p_payload,'salary',true);
  if length(btrim(coalesce(p_payload->>'name','')))not between 2 and 120 then raise exception 'Employee name must be 2 to 120 characters';end if;
  if id is not null then
   select * into emp from public.restaurant_employees where restaurant_employees.id=id and restaurant_id=p_restaurant for update;
   if not found then raise exception 'Employee not found';end if;before_value:=to_jsonb(emp);
   if not (rights->>'payroll')::boolean and amount<>emp.salary_amount then raise exception 'Salary edit permission required'using errcode='42501';end if;
   update public.restaurant_employees set full_name=btrim(p_payload->>'name'),position=p_payload->>'role',joining_date=(p_payload->>'joined')::date,salary_amount=amount,notes=notes where restaurant_employees.id=id;
  else
   if not (rights->>'payroll')::boolean and amount<>0 then raise exception 'Salary input requires owner permission'using errcode='42501';end if;
   insert into public.restaurant_employees(restaurant_id,full_name,position,joining_date,salary_amount,salary_period,status,notes,created_by)
   values(p_restaurant,btrim(p_payload->>'name'),p_payload->>'role',(p_payload->>'joined')::date,amount,'Monthly','Active',notes,auth.uid())returning restaurant_employees.id into id;
  end if;
 elsif p_action='staff_status'then
  select to_jsonb(e)into before_value from public.restaurant_employees e where e.id=id and restaurant_id=p_restaurant for update;
  if not found or length(notes)<3 then raise exception 'Employee and reason required';end if;
  update public.restaurant_employees set status=case when(p_payload->>'active')::boolean then 'Active'else 'Inactive'end,updated_at=now()where restaurant_employees.id=id;
 elsif p_action='attendance_save'then
  select * into emp from public.restaurant_employees where restaurant_employees.id=id and restaurant_id=p_restaurant for update;
  if not found or day<emp.joining_date or day>(now()at time zone 'Asia/Kolkata')::date then raise exception 'Employee and valid attendance date required';end if;
  if exists(select 1 from public.restaurant_employee_leaves where employee_id=id and status='Approved'and owner_cancelled_at is null and day between start_date and end_date)then raise exception 'Approved leave exists. Review leave first.';end if;
  select * into att from public.restaurant_employee_attendance where employee_id=id and attendance_date=day for update;
  if found then
   before_value:=to_jsonb(att);
   if att.updated_at is distinct from nullif(p_payload->>'expectedUpdated','')::timestamptz or length(notes)<3 then raise exception 'Attendance changed or correction reason missing';end if;
  elsif nullif(p_payload->>'expectedUpdated','')is not null then raise exception 'Attendance record changed';end if;
  if p_payload->>'status'not in('Present','Absent','Half-day','Holiday')then raise exception 'Choose attendance status';end if;
  if p_payload->>'status'in('Absent','Holiday')and(nullif(p_payload->>'inTime','')is not null or nullif(p_payload->>'outTime','')is not null)then raise exception 'Absent/Holiday must not have working times';end if;
  if nullif(p_payload->>'inTime','')is not null and nullif(p_payload->>'outTime','')is not null and(p_payload->>'outTime')::time<=(p_payload->>'inTime')::time then raise exception 'Out time must follow in time';end if;
  insert into public.restaurant_employee_attendance(restaurant_id,employee_id,attendance_date,status,check_in,check_out,notes,recorded_by)
  values(p_restaurant,id,day,replace(p_payload->>'status','Half-day','Half Day'),nullif(p_payload->>'inTime','')::time,nullif(p_payload->>'outTime','')::time,notes,auth.uid())
  on conflict(employee_id,attendance_date)do update set status=excluded.status,check_in=excluded.check_in,check_out=excluded.check_out,notes=excluded.notes,recorded_by=excluded.recorded_by,updated_at=now()returning restaurant_employee_attendance.id into v_id;
  select to_jsonb(a)into after_value from public.restaurant_employee_attendance a where a.id=v_id;
  insert into private.owner_attendance_history(attendance_id,restaurant_id,before_value,after_value,reason,actor_id)values(v_id,p_restaurant,before_value,after_value,notes,auth.uid());
  result:=jsonb_build_object('id',v_id);
 elsif p_action='leave_save'then
  eid:=(p_payload->>'staffId')::uuid;
  select * into emp from public.restaurant_employees where restaurant_employees.id=eid and restaurant_id=p_restaurant and status='Active'for update;
  if not found or(p_payload->>'from')::date<emp.joining_date or(p_payload->>'to')::date<(p_payload->>'from')::date or(p_payload->>'to')::date-(p_payload->>'from')::date>366 or length(notes)<3 then raise exception 'Employee, leave dates and clear reason required';end if;
  if exists(select 1 from public.restaurant_employee_leaves where employee_id=eid and status='Approved'and owner_cancelled_at is null and start_date<=(p_payload->>'to')::date and end_date>=(p_payload->>'from')::date)then raise exception 'Leave overlaps an approved request';end if;
  insert into public.restaurant_employee_leaves(restaurant_id,employee_id,leave_type,start_date,end_date,reason,status,created_by)
  values(p_restaurant,eid,case when p_payload->>'type'='Unpaid'then 'Unpaid'else 'Other'end,(p_payload->>'from')::date,(p_payload->>'to')::date,notes,'Pending',auth.uid())returning restaurant_employee_leaves.id into id;
 elsif p_action in('leave_review','leave_cancel')then
  select * into leave_row from public.restaurant_employee_leaves where restaurant_employee_leaves.id=id and restaurant_id=p_restaurant;
  if not found then raise exception 'Leave not found';end if;
  perform 1 from public.restaurant_employees where restaurant_employees.id=leave_row.employee_id for update;
  select * into leave_row from public.restaurant_employee_leaves where restaurant_employee_leaves.id=id for update;
  if leave_row.updated_at is distinct from nullif(p_payload->>'expectedUpdated','')::timestamptz or length(notes)<3 then raise exception 'Leave changed or review reason missing';end if;
  before_value:=to_jsonb(leave_row);
  if p_action='leave_cancel'then
   if leave_row.status<>'Approved'or leave_row.owner_cancelled_at is not null then raise exception 'Only approved current leave can be cancelled';end if;
   update public.restaurant_employee_leaves set owner_cancelled_at=now(),owner_review_note=notes,approved_by=auth.uid(),updated_at=now()where restaurant_employee_leaves.id=id;
  else
   if leave_row.status<>'Pending'or p_payload->>'decision'not in('Approved','Declined')then raise exception 'Pending leave and valid decision required';end if;
   if p_payload->>'decision'='Approved'then
    if exists(select 1 from public.restaurant_employee_leaves l where l.employee_id=leave_row.employee_id and l.id<>id and l.status='Approved'and l.owner_cancelled_at is null and l.start_date<=leave_row.end_date and l.end_date>=leave_row.start_date)then raise exception 'Approved leave overlap';end if;
    if exists(select 1 from public.restaurant_employee_attendance a where a.employee_id=leave_row.employee_id and a.attendance_date between leave_row.start_date and leave_row.end_date and a.status in('Present','Half Day'))then raise exception 'Working attendance conflicts with leave. Correct it with a reason first.';end if;
   end if;
   update public.restaurant_employee_leaves set status=case when p_payload->>'decision'='Approved'then 'Approved'else 'Rejected'end,owner_review_note=notes,approved_by=auth.uid(),approved_at=now(),updated_at=now()where restaurant_employee_leaves.id=id;
  end if;
 elsif p_action='payroll_prepare'then
  month:=(p_payload->>'month'||'-01')::date;
  if month>=date_trunc('month',now()at time zone 'Asia/Kolkata')::date then raise exception 'Prepare a completed salary month';end if;
  if exists(select 1 from private.owner_payroll_drafts where restaurant_id=p_restaurant and owner_payroll_drafts.month=month)then raise exception 'Payroll draft already exists';end if;
  insert into private.owner_payroll_drafts(restaurant_id,month,created_by)values(p_restaurant,month,auth.uid())returning owner_payroll_drafts.id into id;
  for emp in select * from public.restaurant_employees where restaurant_id=p_restaurant and status='Active'and joining_date<(month+interval'1 month')::date order by restaurant_employees.id for update loop
   if exists(select 1 from public.restaurant_employee_salary_closings where employee_id=emp.id and period_month=month and owner_recalled_at is null)then continue;end if;
   select coalesce(sum(restaurant_employee_payments.amount),0)into paid from public.restaurant_employee_payments where employee_id=emp.id and period_month=month and payment_type in('Salary','Bonus');
   select greatest(coalesce(sum(restaurant_employee_payments.amount),0)-coalesce((select sum(advance_applied)from public.restaurant_employee_salary_closings where employee_id=emp.id and owner_recalled_at is null),0),0)into available from public.restaurant_employee_payments where employee_id=emp.id and payment_type='Advance'and payment_date<(month+interval'1 month')::date;
   insert into private.owner_payroll_draft_lines(draft_id,employee_id,earned,expected_paid,expected_available,advance,note)
   values(id,emp.id,case when emp.salary_period='Monthly'then emp.salary_amount else 0 end,paid,available,least(available,greatest(emp.salary_amount-paid,0)),'Review salary input, attendance and any deductions.');
  end loop;
  if not exists(select 1 from private.owner_payroll_draft_lines where draft_id=id)then raise exception 'No eligible unapproved employee in this month';end if;
 elsif p_action='payroll_line'then
  month:=(p_payload->>'month'||'-01')::date;eid:=(p_payload->>'staffId')::uuid;
  select * into draft from private.owner_payroll_drafts where restaurant_id=p_restaurant and owner_payroll_drafts.month=month for update;
  if not found or draft.status<>'draft'then raise exception 'Editable salary draft required';end if;
  perform 1 from public.restaurant_employees where restaurant_employees.id=eid and restaurant_id=p_restaurant for update;
  select * into dr from private.owner_payroll_draft_lines where draft_id=draft.id and employee_id=eid for update;
  if not found then raise exception 'Salary line not found';end if;
  amount:=private.owner_ops_amount(p_payload,'earned',true);n:=private.owner_ops_amount(p_payload,'bonus',true);delta:=private.owner_ops_amount(p_payload,'deduction',true);
  select coalesce(sum(ep.amount),0)into paid from public.restaurant_employee_payments ep where ep.employee_id=eid and ep.period_month=month and ep.payment_type in('Salary','Bonus');
  select greatest(coalesce(sum(ep.amount),0)-coalesce((select sum(c.advance_applied)from public.restaurant_employee_salary_closings c where c.employee_id=eid and c.owner_recalled_at is null),0),0)into available from public.restaurant_employee_payments ep where ep.employee_id=eid and ep.payment_type='Advance'and ep.payment_date<(month+interval'1 month')::date;
  if amount+n<delta+dr.advance+paid or dr.advance>available or length(notes)<8 then raise exception 'Review deductions, paid amounts and available advance with a clear note';end if;
  update private.owner_payroll_draft_lines set earned=amount,bonus=n,deduction=delta,expected_paid=paid,expected_available=available,note=notes,reviewed=true where draft_id=draft.id and employee_id=eid;
  id:=draft.id;
 elsif p_action='payroll_approve'then
  month:=(p_payload->>'month'||'-01')::date;
  select * into draft from private.owner_payroll_drafts where restaurant_id=p_restaurant and owner_payroll_drafts.month=month for update;
  if not found or draft.status<>'draft'or not coalesce((p_payload->>'confirmed')in('on','true'),false)then raise exception 'Draft and explicit approval confirmation required';end if;
  if exists(select 1 from private.owner_payroll_draft_lines where draft_id=draft.id and not reviewed)then raise exception 'Review every employee calculation first';end if;
  for dr in select * from private.owner_payroll_draft_lines where draft_id=draft.id order by employee_id for update loop
   v_id:=public.owner_close_employee_salary_month(p_restaurant,dr.employee_id,month,dr.earned,dr.bonus,dr.deduction,dr.advance,dr.expected_paid,dr.expected_available,gen_random_uuid(),dr.note);
   update private.owner_payroll_draft_lines set closing_id=v_id where draft_id=draft.id and employee_id=dr.employee_id;
  end loop;
  update private.owner_payroll_drafts set status='approved',updated_at=now()where owner_payroll_drafts.id=draft.id;id:=draft.id;
 elsif p_action='payroll_recall'then
  month:=(p_payload->>'month'||'-01')::date;
  select * into draft from private.owner_payroll_drafts where restaurant_id=p_restaurant and owner_payroll_drafts.month=month for update;
  if not found or draft.status<>'approved'or length(notes)<8 then raise exception 'Approved draft and clear recall reason required';end if;
  for dr in select * from private.owner_payroll_draft_lines where draft_id=draft.id order by employee_id for update loop
   perform 1 from public.restaurant_employees where restaurant_employees.id=dr.employee_id for update;
   if exists(select 1 from public.restaurant_employee_payments ep where ep.employee_id=dr.employee_id and ep.period_month=month and ep.payment_type in('Salary','Bonus'))then raise exception 'Paid payroll cannot be recalled';end if;
   if not exists(select 1 from public.restaurant_employee_salary_closings c where c.id=dr.closing_id and c.owner_recalled_at is null and c.salary_bonus_paid_at_close=0)then raise exception 'Salary approval changed or includes payment; reload';end if;
  end loop;
  for dr in select * from private.owner_payroll_draft_lines where draft_id=draft.id order by employee_id loop
   update public.restaurant_employee_salary_closings set owner_recalled_at=now(),owner_recalled_by=auth.uid(),owner_recall_reason=notes where restaurant_employee_salary_closings.id=dr.closing_id;
   insert into private.owner_payroll_recall_events(draft_id,closing_id,restaurant_id,reason,request_id,actor_id)values(draft.id,dr.closing_id,p_restaurant,notes,p_request,auth.uid());
  end loop;
  update private.owner_payroll_draft_lines set reviewed=false,closing_id=null where draft_id=draft.id;
  update private.owner_payroll_drafts set status='draft',updated_at=now()where owner_payroll_drafts.id=draft.id;id:=draft.id;
 elsif p_action in('staff_advance','salary_payment')then
  eid:=coalesce(nullif(p_payload->>'staffId','')::uuid,id);month:=(p_payload->>'month'||'-01')::date;amount:=private.owner_ops_amount(p_payload,'amount');
  select * into emp from public.restaurant_employees where restaurant_employees.id=eid and restaurant_id=p_restaurant for update;if not found then raise exception 'Employee not found';end if;
  if method is null or length(btrim(coalesce(p_payload->>'reference','')))<3 then raise exception 'Payment method and reference required';end if;
  if p_action='staff_advance'and exists(select 1 from public.restaurant_employee_salary_closings where employee_id=eid and period_month=month and owner_recalled_at is null)then raise exception 'Choose an unapproved salary month for advance';end if;
  if p_action='salary_payment'and not exists(select 1 from public.restaurant_employee_salary_closings where employee_id=eid and period_month=month and owner_recalled_at is null)then raise exception 'Salary calculation must be approved before payment';end if;
  insert into public.restaurant_employee_payments(id,restaurant_id,employee_id,payment_date,period_month,payment_type,amount,payment_method,reference,notes,created_by)
  values(p_request,p_restaurant,eid,day,month,case when p_action='staff_advance'then 'Advance'else 'Salary'end,amount,method,p_payload->>'reference','Owner Professional recorded actual payment',auth.uid());
  id:=p_request;
 elsif p_action='settlement_review'then
  select to_jsonb(s)into before_value from public.restaurant_settlements s where s.id=id and restaurant_id=p_restaurant for share;if not found then raise exception 'Settlement not found';end if;
  amount:=private.owner_ops_amount(p_payload,'amount',true);expected:=(before_value->>'net_payable')::numeric;
  if amount<>expected and length(btrim(coalesce(p_payload->>'mismatchNote','')))<8 then raise exception 'Explain settlement difference';end if;
  insert into private.owner_settlement_reviews(settlement_id,restaurant_id,expected_net,received_amount,review_date,reference,note,matched,reviewed_by)
  values(id,p_restaurant,expected,amount,day,btrim(p_payload->>'reference'),coalesce(p_payload->>'mismatchNote',''),amount=expected,auth.uid())
  on conflict(settlement_id)do update set expected_net=excluded.expected_net,received_amount=excluded.received_amount,review_date=excluded.review_date,reference=excluded.reference,note=excluded.note,matched=excluded.matched,reviewed_by=excluded.reviewed_by,updated_at=now();
 elsif p_action='cash_close'then
  if not coalesce((p_payload->>'reviewed')in('on','true'),false)then raise exception 'Review confirmation required';end if;
  if exists(select 1 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=day)
   or exists(select 1 from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=day and c.locked)then raise exception 'Legacy day closing is locked. Its immutable source must be reviewed before creating another closing.';end if;
  perform private.owner_ops_assert_open_day(p_property,day);
  if exists(select 1 from public.bite_folio_entries where property_id=p_property and status='pending'and kind in('payment','advance','deposit_hold','refund','deposit_return')and private.owner_ops_business_day(created_at)=day)then raise exception 'Confirm or resolve pending receipts before closing';end if;
  select coalesce(jsonb_agg(to_jsonb(l)order by l.id),'[]'),md5(coalesce(string_agg(to_jsonb(l)::text,'|'order by l.id),'')),coalesce(sum(case when l.method='cash'and not l.deposit_applied and l.direction='in'then l.amount_paise when l.method='cash'and not l.deposit_applied and l.direction='out'then -l.amount_paise else 0 end),0)/100
  into entries,source_hash,delta from private.owner_ops_ledger(p_property,day,day)l;
  if source_hash is distinct from p_payload->>'sourceHash'then raise exception 'Source records changed; reopen closing review';end if;
  amount:=private.owner_ops_amount(p_payload,'opening',true);n:=(p_payload->>'countedPaise')::numeric/100;expected:=amount+delta;
  if n is null or n<0 or n<>round(n,2)or expected is distinct from(p_payload->>'expectedPaise')::numeric/100 then raise exception 'Closing calculation changed';end if;
  if n<>expected and length(notes)<8 then raise exception 'Explain cash variance in at least 8 characters';end if;
  insert into private.owner_cash_closings(property_id,day,opening_cash,counted_cash,expected_cash,difference,note,source_hash,snapshot,created_by)values(p_property,day,amount,n,expected,n-expected,notes,source_hash,entries,auth.uid())returning owner_cash_closings.id into id;
 elsif p_action='cash_reopen'then
  if private.bite_property_role(p_property)<>'owner'or length(notes)<8 then raise exception 'Only owner can reopen with a clear reason'using errcode='42501';end if;
  perform pg_advisory_xact_lock(hashtextextended('owner_ops_cash:'||p_property::text,0));
  select to_jsonb(c)into before_value from private.owner_cash_closings c where c.id=id and c.property_id=p_property and c.locked for update;
  if not found then raise exception 'Current locked closing not found; refresh history';end if;
  update private.owner_cash_closings set locked=false,reopened_at=now(),reopened_by=auth.uid(),reopen_reason=notes where owner_cash_closings.id=id;
  insert into private.owner_cash_reopen_events(closing_id,property_id,reason,request_id,actor_id)values(id,p_property,notes,p_request,auth.uid());
 elsif p_action='report_preset'then
  if length(btrim(p_payload->>'name'))not between 1 and 80 or p_payload->>'kind'not in('sales','collections','payments','stock','team')then raise exception 'Valid report filter name and type required';end if;
  insert into private.owner_report_presets(property_id,actor_id,name,filters)values(p_property,auth.uid(),btrim(p_payload->>'name'),jsonb_build_object('kind',p_payload->>'kind','period',p_payload->'period','query',left(coalesce(p_payload->>'query',''),200)))returning owner_report_presets.id into id;
 end if;
 result:=jsonb_build_object('id',id)||result;
 insert into private.owner_operation_requests(request_id,property_id,restaurant_id,actor_id,action,payload,result)values(p_request,p_property,p_restaurant,auth.uid(),p_action,p_payload,result);
 insert into public.bite_operation_audit(actor_id,action,entity_id,detail)
 values(auth.uid(),'owner_pro_'||p_action,id,jsonb_build_object('table','owner_operations','property_id',p_property,'restaurant_id',p_restaurant,'request_id',p_request,'role',private.bite_property_role(p_property),'before',before_value,'after',coalesce(after_value,result)||jsonb_build_object('restaurant_id',p_restaurant),'reason',notes));
 return result;
end$$;
revoke all on function public.owner_operations_command(uuid,uuid,text,jsonb,uuid) from public,anon;
grant execute on function public.owner_operations_command(uuid,uuid,text,jsonb,uuid)to authenticated;
create or replace function public.owner_operations_workspace(p_property uuid,p_restaurant uuid,p_from date,p_to date,p_cash_day date default null,p_attendance_day date default null,p_month date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare rights jsonb;out jsonb;v jsonb;entries jsonb;hash text;opening numeric:=0;previous_day date;d date:=coalesce(p_cash_day,private.owner_ops_business_day(now()));m date:=coalesce(p_month,(date_trunc('month',now())-interval'1 month')::date);
begin
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'Choose up to 367 report days';end if;
 if m<>date_trunc('month',m)::date then raise exception 'Choose salary month';end if;
 out:=jsonb_build_object('version',1,'rights',rights,'businessDayCutoff','11:00 Asia/Kolkata','basis','Final hotel invoices plus standalone POS/verified online orders, each once. Collections use canonical cashbook and hotel receipts; provider settlement evidence remains separate. Explicit accounting DATE fields retain their selected day.');
 if(rights->>'finance')::boolean then
  select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'day',l.day,'kind',l.kind,'source',l.source,'amountPaise',l.amount_paise,'method',l.method,'ref',l.ref,'description',l.description,'direction',l.direction,'depositApplied',l.deposit_applied,'customerId',l.customer_id)order by l.day desc,l.id),'[]')into entries
  from private.owner_ops_ledger(p_property,least(p_from,d),greatest(p_to,d))l;
  if jsonb_array_length(entries)>25000 then raise exception 'More than 25000 accounting records. Choose a shorter range; totals are not truncated.';end if;
  out:=out||jsonb_build_object('ledger',entries,'sales','[]'::jsonb,'depositHeldPaise',coalesce((select sum(case e.kind when 'deposit_hold'then e.amount when 'deposit_return'then -e.amount when 'deposit_apply'then -e.amount else 0 end)*100 from public.bite_folio_entries e where e.property_id=p_property and e.status='confirmed'and private.owner_ops_business_day(e.created_at)<=p_to),0));
  select counted_cash,day into opening,previous_day from private.owner_cash_closings where property_id=p_property and day<d and locked order by day desc limit 1;
  if previous_day is null then opening:=0;else
   select opening+coalesce(sum(case when l.method='cash'and not l.deposit_applied and l.direction='in'then l.amount_paise when l.method='cash'and not l.deposit_applied and l.direction='out'then -l.amount_paise else 0 end),0)/100 into opening from private.owner_ops_ledger(p_property,previous_day+1,d-1)l;
  end if;
  if exists(select 1 from private.owner_cash_closings where property_id=p_property and day=d and locked)then select opening_cash into opening from private.owner_cash_closings where property_id=p_property and day=d and locked;end if;
  select md5(coalesce(string_agg(to_jsonb(l)::text,'|'order by l.id),''))into hash from private.owner_ops_ledger(p_property,d,d)l;
  out:=out||jsonb_build_object('cashSnapshots',jsonb_build_object(d::text,jsonb_build_object('openingPaise',round(opening*100),'sourceHash',hash,'openingSource',case when previous_day is null then 'Owner input required'else 'Previous counted closing plus recorded movements'end)),
  'cashClosings',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'day',c.day,'countedPaise',round(c.counted_cash*100),'expectedPaise',round(c.expected_cash*100),'variancePaise',round(c.difference*100),'note',c.note,'status',case when c.locked then 'closed'else 'reopened'end,'reopenReason',c.reopen_reason,'savedAt',c.created_at,'entryIds',coalesce((select jsonb_agg(x->>'id')from jsonb_array_elements(c.snapshot)x),'[]'))order by c.day desc,c.created_at desc)from private.owner_cash_closings c where c.property_id=p_property and c.day between p_from-366 and p_to),'[]'));
  out:=out||jsonb_build_object('legacyCashLocks',coalesce((select jsonb_agg(x)from(
   select c.id,c.close_date as day,'Restaurant cashbook'::text as source,round(c.expected_cash*100)as "expectedPaise",round(c.counted_cash*100)as "countedPaise"
   from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=d
   union all select c.id,c.shift_date,'Property shift',round(c.expected_cash*100),round(c.counted_cash*100)from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=d and c.locked
  )x),'[]'));
  with bills as(
   select b.id,b.bill_date as day,b.title,b.category,b.amount,b.workspace,b.supplier_id,b.note,b.updated_at,
   coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'day',a.payment_date,'amountPaise',round(a.amount*100),'method',case a.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(a.method)end,'reference',a.reference)order by a.payment_date,a.created_at)from private.owner_expense_allocations a where a.bill_id=b.id),'[]')payments
   from private.owner_expense_bills b where b.property_id=p_property
   union all
   select e.id,e.expense_date,e.title,e.category,e.amount,'restaurant',null::uuid,coalesce(e.description,''),e.updated_at,
   jsonb_build_array(jsonb_build_object('id',e.id,'day',e.expense_date,'amountPaise',round(e.amount*100),'method',case e.payment_method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.payment_method)end,'reference',e.id))
   from public.restaurant_expenses e where e.restaurant_id=p_restaurant and not e.is_demo and not exists(select 1 from private.owner_expense_allocations a where a.restaurant_expense_id=e.id)
   union all
   select e.id,e.expense_date,e.description,'Other',e.amount,'hotel',null::uuid,'',e.created_at,
   jsonb_build_array(jsonb_build_object('id',e.id,'day',e.expense_date,'amountPaise',round(e.amount*100),'method',case e.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(e.method)end,'reference',e.id))
   from public.bite_property_expenses e where e.property_id=p_property and not exists(select 1 from private.owner_expense_allocations a where a.property_expense_id=e.id)
  )select coalesce(jsonb_agg(jsonb_build_object('id',b.id,'day',b.day,'title',b.title,'category',b.category,'amountPaise',round(b.amount*100),'workspace',b.workspace,'supplierId',b.supplier_id,'note',b.note,'updatedAt',b.updated_at,'payments',b.payments,'history','[]'::jsonb,
   'receipt',coalesce((select jsonb_build_object('path',a.path,'name',a.name,'type',a.mime_type,'bucket',a.bucket)from private.owner_expense_attachments a where a.expense_id=b.id and a.property_id=p_property),
   (select jsonb_build_object('path',e.bill_path,'name','Original expense receipt','type','image','bucket','bite-private')from public.restaurant_expenses e where e.id=b.id and e.bill_path is not null)))order by b.day desc,b.id),'[]')into v from bills b;
  out:=out||jsonb_build_object('expenses',v,'presets',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name)||filters order by created_at desc)from private.owner_report_presets where property_id=p_property and actor_id=auth.uid()),'[]'));
 end if;
 if(rights->>'inventory')::boolean then
  out:=out||jsonb_build_object('suppliers',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'category',s.owner_category,'contact',coalesce(s.phone,''),'note',coalesce(s.notes,''),'openingPaise',0,'active',true)order by s.name)from public.restaurant_suppliers s where s.restaurant_id=p_restaurant),'[]'));
  select coalesce(jsonb_agg(jsonb_build_object('id',i.id,'name',i.name,'category',i.category,'unit',i.unit,'min',i.reorder_level,'ratePaise',round(i.owner_unit_cost*100),'active',i.is_active,
  'quantity',private.owner_ops_stock_quantity(i.id),'broughtForward',coalesce((select sum(case when s.movement_type in('opening','purchase','adjustment_in')then s.quantity else -s.quantity end)from public.restaurant_stock_movements s where s.inventory_item_id=i.id and s.movement_date<p_from),0),
  'movements',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'day',s.movement_date,'kind',case when exists(select 1 from private.owner_recipe_use_movements u where u.movement_id=s.id)then 'recipe'else s.movement_type end,
  'quantity',case when s.movement_type in('opening','purchase','adjustment_in')then s.quantity else -s.quantity end,'description',coalesce(s.notes,s.movement_type),'ref',coalesce(s.reference,s.id::text))order by s.movement_date,s.created_at,s.id)from public.restaurant_stock_movements s where s.inventory_item_id=i.id and s.movement_date between p_from and p_to),'[]'))order by i.name),'[]')into v
  from public.restaurant_inventory_items i where i.restaurant_id=p_restaurant;
  out:=out||jsonb_build_object('stock',v);
  select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'day',p.purchase_date,'supplierId',p.supplier_id,'reference',coalesce(p.invoice_number,p.id::text),'note',coalesce(p.notes,''),'updatedAt',p.updated_at,'status',case when p.owner_cancelled_at is not null then 'cancelled'else 'ordered'end,'totalPaise',round(p.total_amount*100),'receivingMode',p.owner_receiving_mode,
   'lines',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'stockId',l.inventory_item_id,'name',l.item_name,'unit',l.unit,'quantity',l.quantity,'ratePaise',round(l.unit_cost*100),'received',case when p.owner_receiving_mode='legacy'then l.quantity else coalesce((select sum(quantity)from private.owner_purchase_receipt_lines where purchase_item_id=l.id),0)end)order by l.created_at,l.id)from public.restaurant_purchase_items l where l.purchase_id=p.id),'[]'),
   'receives',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'day',r.receipt_date,'note',r.note,'items',(select jsonb_agg(jsonb_build_object('stockId',l.inventory_item_id,'quantity',l.quantity))from private.owner_purchase_receipt_lines l where l.receipt_id=r.id))order by r.receipt_date)from private.owner_purchase_receipts r where r.purchase_id=p.id),'[]')||
    coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'day',s.movement_date,'note','Legacy automatic receipt retained','items',jsonb_build_array(jsonb_build_object('stockId',s.inventory_item_id,'quantity',s.quantity)))order by s.created_at)from public.restaurant_stock_movements s join public.restaurant_purchase_items l on l.id=s.purchase_item_id where l.purchase_id=p.id),'[]'),
   'payments',case when p.paid_amount>0 then jsonb_build_array(jsonb_build_object('id',p.id,'day',p.purchase_date,'amountPaise',round(p.paid_amount*100),'method',lower(p.payment_method),'reference','Initial purchase payment'))else '[]'::jsonb end||
    coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'day',s.payment_date,'amountPaise',round(s.amount*100),'method',case s.method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(s.method)end,'reference',s.reference)order by s.payment_date,s.created_at)from public.restaurant_supplier_payments s where s.purchase_id=p.id),'[]'))order by p.purchase_date desc,p.id),'[]')into v
  from public.restaurant_purchases p where p.restaurant_id=p_restaurant;
  out:=out||jsonb_build_object('purchases',v);
  with pays as(
   select s.id,s.payment_date as day,s.purchase_id bill_id,p.supplier_id,s.amount,s.method,s.reference from public.restaurant_supplier_payments s join public.restaurant_purchases p on p.id=s.purchase_id where s.restaurant_id=p_restaurant
   union all select p.id,p.purchase_date,p.id,p.supplier_id,p.paid_amount,p.payment_method,'Initial purchase payment'from public.restaurant_purchases p where p.restaurant_id=p_restaurant and p.paid_amount>0
   union all select a.id,a.payment_date,b.id,b.supplier_id,a.amount,a.method,a.reference from private.owner_expense_allocations a join private.owner_expense_bills b on b.id=a.bill_id where b.property_id=p_property and b.supplier_id is not null
  )select coalesce(jsonb_agg(jsonb_build_object('id',id,'day',day,'billId',bill_id,'supplierId',supplier_id,'amountPaise',round(amount*100),'method',case method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(method)end,'reference',reference)order by day,id),'[]')into v from pays;
  out:=out||jsonb_build_object('supplierPayments',v,
   'recipes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'menuId',menu_item_id,'servings',servings,'ingredients',ingredients,'note',note,'version',version)order by name)from private.owner_recipes where restaurant_id=p_restaurant),'[]'),
   'recipeUses',coalesce((select jsonb_agg(jsonb_build_object('id',id,'sourceId',source_id,'day',day,'needs',needs,'status',status,'note',note,'items',recipe_snapshot)order by day desc,created_at desc)from private.owner_recipe_uses where restaurant_id=p_restaurant and(day between p_from and p_to or status='blocked')),'[]'),
   'wastes',coalesce((select jsonb_agg(jsonb_build_object('id',id,'stockId',item_id,'quantity',before_quantity-after_quantity,'day',day,'reason',reason,'note',note,'costPaise',round((before_quantity-after_quantity)*unit_cost*100))order by day desc)from private.owner_stock_reviews where restaurant_id=p_restaurant and kind='waste'and day between p_from and p_to),'[]'),
   'menu',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name)order by name)from public.menu_items where restaurant_id=p_restaurant),'[]'));
 end if;
 if(rights->>'customers')::boolean then
  out:=out||jsonb_build_object('customers',coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.full_name,'note',coalesce(c.notes,''),'status',lower(c.status),'balancePaise',round(coalesce(b.balance,0)*100),'openingPaise',0,'openingDay',p_from)order by c.full_name)from public.restaurant_customers c left join public.restaurant_customer_balances b on b.customer_id=c.id and b.restaurant_id=c.restaurant_id where c.restaurant_id=p_restaurant),'[]'));
  select coalesce(jsonb_agg(jsonb_build_object('id',l.entry_id,'customerId',l.customer_id,'day',case when l.source_type='pos_order'then(select private.owner_ops_business_day(o.order_date)from public.orders o where o.id=l.source_id)else l.entry_date end,'ref',coalesce(l.reference,l.source_id::text),'description',l.description,'debit',case when l.entry_type='debit'then round(l.amount*100)else 0 end,'credit',case when l.entry_type='credit'then round(l.amount*100)else 0 end,'source',l.source_type,'method',l.payment_method)order by l.entry_date,l.created_at,l.entry_id),'[]')into v from public.restaurant_customer_ledger l where l.restaurant_id=p_restaurant;
  if jsonb_array_length(v)>25000 then raise exception 'Customer statement exceeds 25000 records. A paged statement is required; no balance is truncated.';end if;
  out:=out||jsonb_build_object('customerLedger',v);
 end if;
 if(rights->>'staff')::boolean then
  out:=out||jsonb_build_object('staff',coalesce((select jsonb_agg(jsonb_build_object('id',e.id,'name',e.full_name,'role',coalesce(e.position,'Other'),'joined',e.joining_date,'salaryPaise',case when(rights->>'payroll')::boolean then round(e.salary_amount*100)else null end,'salaryPeriod',e.salary_period,'active',e.status='Active','note',coalesce(e.notes,''))order by e.full_name)from public.restaurant_employees e where e.restaurant_id=p_restaurant),'[]'),
   'leaves',coalesce((select jsonb_agg(jsonb_build_object('id',l.id,'staffId',l.employee_id,'from',l.start_date,'to',l.end_date,'type',l.leave_type,'reason',l.reason,'status',case when l.owner_cancelled_at is not null then 'Cancelled'when l.status='Rejected'then 'Declined'else l.status end,'reviewNote',l.owner_review_note,'updatedAt',l.updated_at)order by l.start_date desc)from public.restaurant_employee_leaves l where l.restaurant_id=p_restaurant),'[]'));
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'staffId',a.employee_id,'day',a.attendance_date,'status',replace(a.status,'Half Day','Half-day'),'inTime',to_char(a.check_in,'HH24:MI'),'outTime',to_char(a.check_out,'HH24:MI'),'note',coalesce(a.notes,''),'updatedAt',a.updated_at,
   'changes',coalesce((select jsonb_agg(jsonb_build_object('at',h.created_at,'before',coalesce(h.before_value->>'status','Not marked'),'after',h.after_value->>'status','reason',h.reason)order by h.created_at)from private.owner_attendance_history h where h.attendance_id=a.id),'[]'))order by a.attendance_date desc,a.id),'[]')into v
   from public.restaurant_employee_attendance a where a.restaurant_id=p_restaurant and(a.attendance_date between p_from and p_to or a.attendance_date=coalesce(p_attendance_day,current_date)or a.attendance_date>=m and a.attendance_date<(m+interval'1 month')::date);
  out:=out||jsonb_build_object('attendance',v);
 end if;
 if(rights->>'payroll')::boolean then
  out:=out||jsonb_build_object('advances',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'staffId',p.employee_id,'month',to_char(p.period_month,'YYYY-MM'),'day',p.payment_date,'amountPaise',round(p.amount*100),'method',lower(p.payment_method),'reference',coalesce(p.reference,p.id::text))order by p.payment_date)from public.restaurant_employee_payments p where p.restaurant_id=p_restaurant and p.payment_type='Advance'),'[]'));
  with months as(select d.month,d.id,d.status from private.owner_payroll_drafts d where d.restaurant_id=p_restaurant and d.month=m union all select m,(select c.id from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant and c.period_month=m and c.owner_recalled_at is null order by c.id limit 1),'approved'where not exists(select 1 from private.owner_payroll_drafts d where d.restaurant_id=p_restaurant and d.month=m)and exists(select 1 from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant and c.period_month=m and c.owner_recalled_at is null))
  select coalesce(jsonb_agg(jsonb_build_object('id',mo.id,'month',to_char(mo.month,'YYYY-MM'),'status',mo.status,
   'lines',coalesce((select jsonb_agg(jsonb_build_object('staffId',l.employee_id,'earnedPaise',round(l.earned*100),'bonusPaise',round(l.bonus*100),'deductionPaise',round(l.deduction*100),'advancePaise',round(l.advance*100),'note',l.note,'reviewed',l.reviewed)order by l.employee_id)from private.owner_payroll_draft_lines l where l.draft_id=mo.id),
    (select jsonb_agg(jsonb_build_object('staffId',c.employee_id,'earnedPaise',round(c.approved_gross*100),'bonusPaise',round(c.approved_bonus*100),'deductionPaise',round(c.approved_deduction*100),'advancePaise',round(c.advance_applied*100),'note',c.note,'reviewed',true)order by c.employee_id)from public.restaurant_employee_salary_closings c where c.restaurant_id=p_restaurant and c.period_month=mo.month and c.owner_recalled_at is null),'[]'),
   'payments',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'staffId',p.employee_id,'day',p.payment_date,'amountPaise',round(p.amount*100),'method',case p.payment_method when 'Cash'then 'cash'when 'UPI'then 'upi'when 'Card'then 'card'when 'Bank Transfer'then 'bank'else lower(p.payment_method)end,'reference',coalesce(p.reference,p.id::text))order by p.payment_date,p.created_at)from public.restaurant_employee_payments p where p.restaurant_id=p_restaurant and p.period_month=mo.month and p.payment_type in('Salary','Bonus')),'[]'))),'[]')into v from months mo;
  out:=out||jsonb_build_object('payrolls',v);
 end if;
 if(rights->>'settlements')::boolean then
  out:=out||jsonb_build_object('settlements',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'day',s.period_end,'grossPaise',round(s.gross_order_value*100),'feePaise',round((s.gross_order_value-s.refunds_actual-s.net_payable)*100),'refundPaise',round(s.refunds_actual*100),'netPaise',round(s.net_payable*100),'receiptRefs',jsonb_build_array(coalesce(s.provider_reference,s.id::text)),'status',case when r.matched then 'Matched'else 'Pending'end,'providerStatus',s.status,'reference',coalesce(r.reference,''),'matchedDay',r.review_date,'receivedPaise',case when r.received_amount is null then null else round(r.received_amount*100)end,'mismatchNote',coalesce(r.note,''),'note','Provider status: '||s.status||'. Owner review does not transfer funds.')order by s.period_end desc)from public.restaurant_settlements s left join private.owner_settlement_reviews r on r.settlement_id=s.id where s.restaurant_id=p_restaurant and s.period_end between p_from and p_to),'[]'));
 end if;
 return out;
end$$;
revoke all on function public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)from public,anon;
grant execute on function public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)to authenticated;

-- Recover a confirmed-but-lost response without exposing request payload/results.
-- Only the original actor in the exact current property/outlet/action may confirm it.
create function public.owner_operations_request_status(p_property uuid,p_restaurant uuid,p_action text,p_request uuid)
returns boolean language plpgsql stable security definer set search_path=''as $$begin
 perform private.owner_ops_access(p_property,p_restaurant);
 return exists(select 1 from private.owner_operation_requests r where r.request_id=p_request and r.property_id=p_property
  and r.restaurant_id is not distinct from p_restaurant and r.actor_id=auth.uid()and r.action=p_action);
end$$;
revoke all on function public.owner_operations_request_status(uuid,uuid,text,uuid)from public,anon;
grant execute on function public.owner_operations_request_status(uuid,uuid,text,uuid)to authenticated;
commit;
