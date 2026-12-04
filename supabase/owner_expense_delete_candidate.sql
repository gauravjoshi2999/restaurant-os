-- Isolated candidate. No production apply until recovery and coordinated rollout.
-- Only unposted, independent manual unpaid bills. Never touch receipts/payments,
-- imported source identity, supplier obligations, or real order/provider records.
begin;
create or replace function private.owner_expense_delete_allowed(p_property uuid,p_restaurant uuid,p_id uuid)
returns boolean language sql stable set search_path='' as $fn$
 select exists(
  select 1 from private.owner_expense_bills b where b.id=p_id and b.property_id=p_property
   and b.restaurant_id is not distinct from p_restaurant
   and b.supplier_id is null and nullif(b.receipt_path,'') is null
   and not exists(select 1 from private.owner_expense_allocations a where a.bill_id=b.id)
   and not exists(select 1 from private.owner_expense_attachments a where a.expense_id=b.id)
   and not exists(select 1 from private.owner_operation_requests q where q.property_id=p_property
     and q.action='historical_unpaid_expenses' and (q.result->'bill_ids') ? b.id::text)
   and not exists(select 1 from private.owner_cash_closings c where c.property_id=p_property and c.day=b.bill_date and c.locked)
   and not exists(select 1 from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=b.bill_date and c.locked)
   and not exists(select 1 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=b.bill_date)
 )
$fn$;
revoke all on function private.owner_expense_delete_allowed(uuid,uuid,uuid) from public,anon,authenticated;
-- Patch only the exact reviewed branches, preserving newer deployed operations logic.
do $patch$
declare
 f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text; t text; a text; z text;
begin
 if f is null or w is null then raise exception 'Required Owner operations functions missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$when p_action='expense_save'then 'expenseEntry'when p_action='expense_payment'then 'financeWrite'$a$;
 z:=$z$when p_action='expense_save'then 'expenseEntry'when p_action in('expense_payment','expense_delete')then 'financeWrite'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Expense permission anchor changed';end if;
 s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action='expense_delete' and (private.bite_property_role(p_property) is distinct from 'owner'
    or rights->>'finance' is distinct from 'true' or rights->>'financeWrite' is distinct from 'true'
    or (p_restaurant is not null and rights->>'owner' is distinct from 'true')) then
  raise exception 'Property owner required for expense deletion' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Owner permission anchor changed';end if;
 s:=replace(s,a,z);
 a:=$a$ elsif p_action='expense_payment' then$a$;
 z:=$z$ elsif p_action='expense_delete' then
  if p_payload->>'reviewed' is distinct from 'on' or length(notes) not between 3 and 500 then
   raise exception 'Confirm deletion and enter a reason of 3-500 characters' using errcode='22023';end if;
  select * into b from private.owner_expense_bills where owner_expense_bills.id=id
    and property_id=p_property and restaurant_id is not distinct from p_restaurant for update;
  if not found then raise exception 'Eligible expense not found in current workspace' using errcode='42501';end if;
  if b.updated_at is distinct from nullif(p_payload->>'expectedUpdated','')::timestamptz then
   raise exception 'Expense changed; reload current record' using errcode='22023';end if;
  perform private.owner_ops_assert_open_day(p_property,b.bill_date);
  if not private.owner_expense_delete_allowed(p_property,p_restaurant,id) then
   raise exception 'Expense is paid, linked, imported, or in a closed period; use a reviewed correction' using errcode='23514';end if;
  before_value:=to_jsonb(b);
  delete from private.owner_expense_bills where owner_expense_bills.id=id and property_id=p_property;
  if not found then raise exception 'Expense deletion not confirmed';end if;
  result:=jsonb_build_object('id',id,'deleted',true,'payment_changed',false);
  after_value:=result;
 elsif p_action='expense_payment' then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Expense command anchor changed';end if;
 s:=replace(s,a,z);
 execute s;
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if private.bite_property_role(p_property)='owner' and rights->>'finance'='true' and rights->>'financeWrite'='true'
    and (p_restaurant is null or rights->>'owner'='true') then
  out:=out||jsonb_build_object('expenseDeleteVersion',1,'expenseDeleteIds',coalesce((
   select jsonb_agg(e->>'id') from jsonb_array_elements(coalesce(out->'expenses','[]'::jsonb)) e
   where private.owner_expense_delete_allowed(p_property,p_restaurant,(e->>'id')::uuid)
  ),'[]'::jsonb));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Workspace return anchor changed';end if;
 execute replace(t,a,z);
end
$patch$;
commit;
