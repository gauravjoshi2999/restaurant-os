-- P0 isolated candidate: initial cash and bank opening balances in the existing Daily Book.
-- Not a general historical cutover, balanced journal, or live production migration.
begin;
create or replace function private.owner_initial_money_opening(
 p_property uuid,p_restaurant uuid,p_request uuid,p_day date,p_accounts jsonb,p_evidence text,p_confirm boolean
) returns jsonb
language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); rights jsonb; prior private.owner_operation_requests%rowtype;
 today date:=private.owner_ops_business_day(now());
 line jsonb; clean jsonb:='[]'::jsonb; payload jsonb; result jsonb; ids jsonb:='[]'::jsonb;
 labels text[]:='{}'; label text; typ text; amount numeric; cash_count integer:=0; row_count integer:=0;
 cash_total numeric:=0; bank_total numeric:=0; id uuid; evidence text:=btrim(coalesce(p_evidence,''));
begin
 if actor is null or p_property is null or p_request is null then raise exception 'Owner, property and request required' using errcode='42501';end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 perform 1 from public.bite_properties p where p.id=p_property for update;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if private.bite_property_role(p_property) is distinct from 'owner' or rights->>'finance' is distinct from 'true'
  or rights->>'financeWrite' is distinct from 'true'
  or (p_restaurant is not null and rights->>'owner' is distinct from 'true')
  or exists(select 1 from public.bite_property_outlets o where o.property_id=p_property
   and not exists(select 1 from public.restaurant_members m where m.restaurant_id=o.restaurant_id and m.user_id=actor and m.role='owner')) then
  raise exception 'Only the current reporting-enabled property owner can confirm initial balances' using errcode='42501';end if;
 if p_confirm is distinct from true or p_day is null or p_day<'2000-01-01'::date or p_day>today or length(evidence) not between 8 and 120 then
  raise exception 'Choose an original opening date, reviewed source reference and confirm actual balances' using errcode='22023';end if;
 if jsonb_typeof(p_accounts) is distinct from 'array' then raise exception 'Provide the original account balances' using errcode='22023';end if;
 if jsonb_array_length(p_accounts) not between 1 and 20 or octet_length(p_accounts::text)>16000 then raise exception 'Provide 1-20 accounts' using errcode='22023';end if;
 for line in select value from jsonb_array_elements(p_accounts) loop
  if jsonb_typeof(line) is distinct from 'object' or (line-array['kind','label','amount'])<>'{}'::jsonb then
   raise exception 'Unexpected opening balance fields' using errcode='22023';end if;
  typ:=line->>'kind';label:=btrim(coalesce(line->>'label',''));
  if coalesce(typ,'') not in('cash','bank') or length(label) not between 1 and 80 or lower(label)=any(labels) then
   raise exception 'Use unique cash or bank account labels' using errcode='22023';end if;
  if coalesce(line->>'amount','')!~'^[0-9]{1,10}(\.[0-9]{1,2})?$' then
   raise exception 'Enter original amounts with at most two decimals (explicit zero allowed)' using errcode='22023';end if;
  amount:=(line->>'amount')::numeric;
  if amount>99999999.99 then raise exception 'Opening amount exceeds canonical accounting limit' using errcode='22023';end if;
  labels:=array_append(labels,lower(label));
  if typ='cash' then
   cash_count:=cash_count+1;cash_total:=cash_total+amount;
   if cash_count>1 then raise exception 'Use a single counted cash drawer opening balance' using errcode='22023';end if;
  else bank_total:=bank_total+amount;end if;
  clean:=clean||jsonb_build_array(jsonb_build_object('kind',typ,'label',label,'amount',amount));
 end loop;
 if cash_count<>1 then raise exception 'Include the actual cash drawer balance (explicit zero if empty)' using errcode='22023';end if;
 select jsonb_agg(x order by x->>'kind',lower(x->>'label')) into clean from jsonb_array_elements(clean)x;
 payload:=jsonb_build_object('day',p_day,'accounts',clean,'evidence',evidence);
 -- Same lock family as the canonical closing and cash-source guards. No second persistent ledger.
 perform pg_advisory_xact_lock(hashtextextended('owner_ops_request:'||p_request::text,0));
 perform pg_advisory_xact_lock(hashtextextended('owner_ops_cash:'||p_property::text,0));
 select * into prior from private.owner_operation_requests q where q.request_id=p_request;
 if found then
  if prior.property_id is distinct from p_property or prior.restaurant_id is distinct from p_restaurant or prior.actor_id is distinct from actor or prior.action is distinct from 'initial_money_opening' or prior.payload is distinct from payload then
   raise exception 'Opening request already used for different details' using errcode='22023';end if;
  return prior.result||jsonb_build_object('replayed',true);
 end if;
 if exists(select 1 from private.owner_operation_requests q where q.property_id=p_property and q.action='initial_money_opening') then
  raise exception 'Initial opening balances already recorded; use reviewed accounting correction' using errcode='23505';end if;

 -- Only clean financial starting workspaces. Do NOT silently add a baseline to existing books.
 if exists(select 1 from public.bite_daily_book_entries b where b.property_id=p_property)
  or exists(select 1 from private.owner_cash_closings c where c.property_id=p_property)
  or exists(select 1 from public.bite_property_shift_closings c where c.property_id=p_property)
  or exists(select 1 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property)
  or exists(select 1 from private.owner_ops_ledger(p_property,date '2000-01-01',today) l)
  or exists(select 1 from public.bite_folio_entries e where e.property_id=p_property)
  or exists(select 1 from public.bite_folios f where f.property_id=p_property)
  or exists(select 1 from public.orders o join public.bite_property_outlets po on po.restaurant_id=o.restaurant_id where po.property_id=p_property and not o.is_demo)
  or exists(select 1 from private.owner_expense_bills e where e.property_id=p_property)
  or exists(select 1 from public.bite_owner_historical_entries h where h.property_id=p_property
    or exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=h.restaurant_id))
  or exists(select 1 from public.restaurant_purchases e join public.bite_property_outlets o on o.restaurant_id=e.restaurant_id where o.property_id=p_property)
  or exists(select 1 from public.restaurant_customer_ledger_entries e join public.bite_property_outlets o on o.restaurant_id=e.restaurant_id where o.property_id=p_property) then
  raise exception 'Existing financial records require a reconciled historical cutover; no opening balance posted' using errcode='23514';end if;

 for line in select value from jsonb_array_elements(clean) loop
  typ:=line->>'kind';label:=line->>'label';amount:=(line->>'amount')::numeric;
  -- Preserve an explicit zero in the request evidence, never manufacture a zero cash movement.
  if amount=0 then continue;end if;
  insert into public.bite_daily_book_entries(property_id,entry_date,kind,category,description,amount,method,account_note,staff_name,created_by)
   values(p_property,p_day,'opening','Opening balance','Initial verified balance · '||evidence,amount,case typ when 'cash' then 'Cash' else 'Bank Transfer' end,label,'',actor)
   returning bite_daily_book_entries.id into id;
  ids:=ids||jsonb_build_array(id);row_count:=row_count+1;
 end loop;
 result:=jsonb_build_object('request_id',p_request,'opening_date',p_day,'posted_entries',ids,'posted_count',row_count,
  'cash_opening',cash_total,'bank_opening',bank_total,'basis','initial_operational_money_opening_only',
  'replayed',false,'profit_verified',false,'balanced_journal_posted',false);
 insert into private.owner_operation_requests(request_id,property_id,restaurant_id,actor_id,action,payload,result)
  values(p_request,p_property,p_restaurant,actor,'initial_money_opening',payload,result);
 insert into public.bite_operation_audit(actor_id,action,entity_id,detail)
  values(actor,'owner_pro_initial_money_opening',p_property,jsonb_build_object('property_id',p_property,'request_id',p_request,'opening_date',p_day,'posted_count',row_count));
 return result;
end
$fn$;
revoke all on function private.owner_initial_money_opening(uuid,uuid,uuid,date,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function private.owner_initial_money_opening(uuid,uuid,uuid,date,jsonb,text,boolean) to authenticated;
create or replace function public.owner_initial_money_opening(p_property uuid,p_restaurant uuid,p_request uuid,p_day date,p_accounts jsonb,p_evidence text,p_confirm boolean)
returns jsonb language sql security invoker set search_path='' as $$
 select private.owner_initial_money_opening(p_property,p_restaurant,p_request,p_day,p_accounts,p_evidence,p_confirm)
$$;
revoke all on function public.owner_initial_money_opening(uuid,uuid,uuid,date,jsonb,text,boolean) from public,anon,authenticated;
grant execute on function public.owner_initial_money_opening(uuid,uuid,uuid,date,jsonb,text,boolean) to authenticated;
commit;
