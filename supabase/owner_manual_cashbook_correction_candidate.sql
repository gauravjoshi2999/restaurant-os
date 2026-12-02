-- Candidate only; apply after the reviewed owner_expense_delete_candidate.sql.
-- Independent manual hotel income/expense and restaurant cashbook notes only.
-- No changes to actual payments, source orders, payroll, opening balances or transfers.
begin;
create or replace function private.owner_manual_cashbook_scope(p_property uuid,p_restaurant uuid)
returns boolean language sql stable set search_path='' as $fn$
 select auth.uid() is not null and private.bite_property_role(p_property)='owner'
 and private.bite_staff_can(p_property,'daybook_entry')
 and not exists(select 1 from public.bite_property_outlets o where o.property_id=p_property
   and not exists(select 1 from public.restaurant_members m where m.restaurant_id=o.restaurant_id and m.user_id=auth.uid() and m.role='owner'))
 and (p_restaurant is null or (
   exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=p_restaurant)
   and not exists(select 1 from public.bite_property_outlets o where o.restaurant_id=p_restaurant and o.property_id<>p_property)))
$fn$;
revoke all on function private.owner_manual_cashbook_scope(uuid,uuid) from public,anon,authenticated;

create or replace function private.owner_manual_cashbook_day_open(p_property uuid,p_day date)
returns boolean language sql stable set search_path='' as $fn$
 select p_day between date '2000-01-01' and private.owner_ops_business_day(now())
 and not exists(select 1 from private.owner_cash_closings c where c.property_id=p_property and c.day=p_day and c.locked)
 and not exists(select 1 from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=p_day and c.locked)
 and not exists(select 1 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=p_day)
$fn$;
revoke all on function private.owner_manual_cashbook_day_open(uuid,date) from public,anon,authenticated;

create or replace function private.owner_manual_cashbook_rows(p_property uuid,p_restaurant uuid,p_from date,p_to date)
returns jsonb language sql stable set search_path='' as $fn$
 with eligible as (
  select e.id,'hotel'::text source,'daybook:'||e.id::text as ledger_id,e.entry_date,
    case when e.kind='expense' then 'out' else 'in' end as direction,e.category,e.description,e.amount,e.method,e.account_note,md5(to_jsonb(e)::text) as version
   from public.bite_daily_book_entries e
   where e.property_id=p_property and e.kind in('income','expense') and e.staff_name=''
     and e.method in('Cash','UPI','Card','Bank Transfer')
     and e.entry_date between p_from and p_to and private.owner_manual_cashbook_day_open(p_property,e.entry_date)
  union all
  select e.id,'restaurant','cashbook:'||e.id::text,e.entry_date,e.direction,e.category,coalesce(e.description,''),e.amount,e.payment_method,''::text,md5(to_jsonb(e)::text)
   from public.restaurant_cashbook_manual_entries e
   where e.restaurant_id=p_restaurant and e.entry_date between p_from and p_to
     and private.owner_manual_cashbook_day_open(p_property,e.entry_date)
 )
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'source',source,'ledgerId',ledger_id,'day',entry_date,'direction',direction,
  'category',category,'description',description,'amountPaise',round(amount*100),'method',method,'accountNote',account_note,'version',version)
  order by entry_date desc,ledger_id),'[]'::jsonb) from eligible
$fn$;
revoke all on function private.owner_manual_cashbook_rows(uuid,uuid,date,date) from public,anon,authenticated;

-- Extend the existing audited command/request protocol, preserving current live branches.
do $patch$
declare
 f regprocedure:=to_regprocedure('public.owner_operations_command(uuid,uuid,text,jsonb,uuid)');
 w regprocedure:=to_regprocedure('public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)');
 s text;t text;a text;z text;
begin
 if f is null or w is null then raise exception 'Required Owner operations functions missing';end if;
 s:=pg_get_functiondef(f);
 a:=$a$when p_action in('expense_payment','expense_delete')then 'financeWrite'$a$;
 z:=$z$when p_action in('expense_payment','expense_delete','manual_cashbook_edit','manual_cashbook_delete')then 'financeWrite'$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Manual cashbook rights anchor changed';end if;
 s:=replace(s,a,z);
 a:=$a$ if need is null then raise exception 'Unknown operation';end if;$a$;
 z:=$z$ if need is null then raise exception 'Unknown operation';end if;
 if p_action in('manual_cashbook_edit','manual_cashbook_delete') and
  (rights->>'finance' is distinct from 'true' or rights->>'financeWrite' is distinct from 'true'
   or (p_restaurant is not null and rights->>'owner' is distinct from 'true')
   or not coalesce(private.owner_manual_cashbook_scope(p_property,p_restaurant),false)) then
  raise exception 'Current property and linked outlet owner required for cashbook correction' using errcode='42501';end if;$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Manual cashbook authorization anchor changed';end if;
 s:=replace(s,a,z);
 a:=$a$ elsif p_action='expense_delete' then$a$;
 z:=$z$ elsif p_action in('manual_cashbook_edit','manual_cashbook_delete') then
  declare
   src text:=p_payload->>'source'; old_day date; new_day date; lock_day date;
   label text; description_text text; account_text text; new_method text; new_amount numeric;
  begin
   if p_payload->>'reviewed' is distinct from 'on' or length(notes) not between 3 and 500
     or src is null or src not in('hotel','restaurant') or id is null then
    raise exception 'Confirm the manual cashbook correction with a reason' using errcode='22023';end if;
   if src='hotel' then
    select to_jsonb(e) into before_value from public.bite_daily_book_entries e where e.id=id and e.property_id=p_property
      and e.kind in('income','expense') and e.staff_name='' and e.method in('Cash','UPI','Card','Bank Transfer') for update;
   else
    select to_jsonb(e) into before_value from public.restaurant_cashbook_manual_entries e where e.id=id and e.restaurant_id=p_restaurant for update;
   end if;
   if before_value is null then raise exception 'Eligible manual cashbook entry not found' using errcode='42501';end if;
   if p_payload->>'expectedVersion' is distinct from md5(before_value::text) then
    raise exception 'Manual cashbook entry changed; reload current record' using errcode='22023';end if;
   old_day:=(before_value->>'entry_date')::date;
   new_day:=case when p_action='manual_cashbook_edit' then nullif(p_payload->>'day','')::date else old_day end;
   if new_day is null then raise exception 'Select a valid business date' using errcode='22023';end if;
   for lock_day in select distinct x from unnest(array[old_day,new_day]) x order by x loop
    perform private.owner_ops_assert_open_day(p_property,lock_day);
    if not coalesce(private.owner_manual_cashbook_day_open(p_property,lock_day),false) then
     raise exception 'Manual cashbook correction requires an open, valid business day' using errcode='23514';end if;
   end loop;
   if p_action='manual_cashbook_edit' then
    label:=btrim(coalesce(p_payload->>'category',''));description_text:=btrim(coalesce(p_payload->>'description',''));
    account_text:=btrim(coalesce(p_payload->>'accountNote',''));new_method:=p_payload->>'method';
    new_amount:=private.owner_ops_amount(p_payload,'amount');
    if length(label) not between 1 and 80 or length(description_text) not between 1 and 250 or length(account_text)>80
      or new_method is null or new_method not in('Cash','UPI','Card','Bank Transfer','Other')
      or (src='hotel' and new_method='Other') or (src='restaurant' and account_text<>'') then
     raise exception 'Invalid manual cashbook details' using errcode='22023';end if;
    if src='hotel' then
     update public.bite_daily_book_entries e set entry_date=new_day,category=label,description=description_text,amount=new_amount,method=new_method,account_note=account_text
      where e.id=id and e.property_id=p_property returning to_jsonb(e) into after_value;
    else
     update public.restaurant_cashbook_manual_entries e set entry_date=new_day,category=label,description=description_text,amount=new_amount,payment_method=new_method,updated_at=clock_timestamp()
      where e.id=id and e.restaurant_id=p_restaurant returning to_jsonb(e) into after_value;
    end if;
    if after_value is null then raise exception 'Manual cashbook change not confirmed';end if;
   else
    if src='hotel' then delete from public.bite_daily_book_entries e where e.id=id and e.property_id=p_property;
    else delete from public.restaurant_cashbook_manual_entries e where e.id=id and e.restaurant_id=p_restaurant;end if;
    if not found then raise exception 'Manual cashbook deletion not confirmed';end if;
   end if;
   result:=jsonb_build_object('id',id,'source',src,'action',p_action,'ledger_changed',true,'payment_changed',false);
  end;
 elsif p_action='expense_delete' then$z$;
 if (length(s)-length(replace(s,a,'')))/length(a)<>1 then raise exception 'Manual cashbook command anchor changed';end if;
 s:=replace(s,a,z);
 execute s;
 t:=pg_get_functiondef(w);
 a:=$a$ return out;$a$;
 z:=$z$ if rights->>'finance'='true' and rights->>'financeWrite'='true'
    and (p_restaurant is null or rights->>'owner'='true') and coalesce(private.owner_manual_cashbook_scope(p_property,p_restaurant),false) then
  out:=out||jsonb_build_object('manualCorrectionVersion',1,'manualCorrectionRows',
    private.owner_manual_cashbook_rows(p_property,p_restaurant,least(p_from,d),greatest(p_to,d)));
 end if;
 return out;$z$;
 if (length(t)-length(replace(t,a,'')))/length(a)<>1 then raise exception 'Manual cashbook workspace anchor changed';end if;
 execute replace(t,a,z);
end
$patch$;
commit;
