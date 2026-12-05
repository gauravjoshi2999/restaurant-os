-- Isolated candidate: canonical unpaid historical expense bills only.
-- Paid rows require separate account/receipt and allocation reconciliation. No cash or bank posting.
begin;
create or replace function private.owner_historical_unpaid_expenses(
 p_property uuid,p_restaurant uuid,p_batch uuid,p_source text,p_rows jsonb,p_confirm boolean
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); rights jsonb; prior private.owner_operation_requests%rowtype;
 source_key text:=lower(btrim(coalesce(p_source,''))); today date:=private.owner_ops_business_day(now());
 r jsonb; clean jsonb:='[]'::jsonb; payload jsonb; out jsonb; result jsonb; bill_ids jsonb:='[]'::jsonb;
 refs text[]:='{}'; row_ref text; dept text; category text; title text; d date; n numeric;
 total numeric:=0; count_rows integer; v_row_request uuid; bill_id uuid;
begin
 if actor is null or p_property is null or p_batch is null then raise exception 'Current owner and batch required' using errcode='42501';end if;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 perform 1 from public.bite_properties p where p.id=p_property for update;
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if private.bite_property_role(p_property) is distinct from 'owner'
 or rights->>'finance' is distinct from 'true' or rights->>'financeWrite' is distinct from 'true'
 or (p_restaurant is not null and rights->>'owner' is distinct from 'true') then raise exception 'Owner financial permission required' using errcode='42501';end if;
 if p_confirm is distinct from true or source_key!~'^[a-z0-9][a-z0-9_-]{0,59}$' then raise exception 'Confirm reviewed original source key' using errcode='22023';end if;
 if jsonb_typeof(p_rows) is distinct from 'array' then raise exception 'Original unpaid bills required' using errcode='22023';end if;
 count_rows:=jsonb_array_length(p_rows);
 if count_rows not between 1 and 100 or octet_length(p_rows::text)>150000 then raise exception 'Choose 1-100 unpaid bills' using errcode='22023';end if;
 for r in select value from jsonb_array_elements(p_rows) loop
  if jsonb_typeof(r) is distinct from 'object' or (r-array['source_ref','expense_date','department','category','description','expense_amount','paid_amount'])<>'{}'::jsonb then raise exception 'Unexpected unpaid expense fields' using errcode='22023';end if;
  row_ref:=btrim(coalesce(r->>'source_ref',''));dept:=lower(btrim(coalesce(r->>'department','')));category:=btrim(coalesce(r->>'category',''));title:=btrim(coalesce(r->>'description',''));
  if row_ref!~'^[A-Za-z0-9][A-Za-z0-9._/# -]{0,119}$' or lower(row_ref)=any(refs) then raise exception 'Missing or duplicate original reference' using errcode='22023';end if;
  refs:=array_append(refs,lower(row_ref));
  if dept not in('hotel','restaurant','shared') or (dept='restaurant' and p_restaurant is null) or length(category) not between 1 and 80 or length(title) not between 2 and 160 then raise exception 'Original department, category and description required' using errcode='22023';end if;
  if coalesce(r->>'expense_date','')!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then raise exception 'Original ISO expense date required' using errcode='22023';end if;
  d:=(r->>'expense_date')::date;
  if d<'2000-01-01'::date or d>=today then raise exception 'Expense date must be in a completed business day' using errcode='22023';end if;
  if coalesce(r->>'expense_amount','')!~'^[0-9]{1,10}(\.[0-9]{1,2})?$' or coalesce(r->>'paid_amount','')!~'^0+(\.0{1,2})?$' then raise exception 'Only explicitly unpaid expense bills are supported' using errcode='22023';end if;
  n:=(r->>'expense_amount')::numeric;
  if n<=0 then raise exception 'Positive original bill amount required' using errcode='22023';end if;
  clean:=clean||jsonb_build_array(jsonb_build_object('source_ref',row_ref,'expense_date',d,'department',dept,'category',category,'description',title,'expense_amount',n,'paid_amount',0));
  total:=total+n;
 end loop;
 select jsonb_agg(v order by lower(v->>'source_ref')) into clean from jsonb_array_elements(clean)v;
 payload:=jsonb_build_object('source',source_key,'rows',clean);
 perform pg_advisory_xact_lock(hashtextextended('owner_ops_request:'||p_batch::text,0));
 select * into prior from private.owner_operation_requests q where q.request_id=p_batch;
 if found then
  if prior.property_id is distinct from p_property or prior.restaurant_id is distinct from p_restaurant or prior.actor_id is distinct from actor or prior.action is distinct from 'historical_unpaid_expenses' or prior.payload is distinct from payload then raise exception 'Batch ID already used for different details' using errcode='23505';end if;
  return prior.result||jsonb_build_object('replayed',true);
 end if;
 -- Lock all original days, conservatively reject legacy closures including reopened legacy records.
 for d in select distinct (v->>'expense_date')::date from jsonb_array_elements(clean)v order by 1 loop
  perform private.owner_ops_assert_open_day(p_property,d);
  if exists(select 1 from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=d and c.locked)
    or exists(select 1 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=d)
  then raise exception 'Legacy day closing exists; review before importing' using errcode='23514';end if;
 end loop;
 -- Check every source against existing canonical/legacy expense records before inserting any.
 -- Property-wide exact date/amount candidates are intentionally conservative.
 for r in select value from jsonb_array_elements(clean) loop
  d:=(r->>'expense_date')::date;n:=(r->>'expense_amount')::numeric;row_ref:=r->>'source_ref';
  v_row_request:=md5('bite.historical.unpaid.expense.v1:'||p_property::text||':'||lower(row_ref))::uuid;
  if v_row_request=p_batch or exists(select 1 from private.owner_operation_requests q where q.request_id=v_row_request) then raise exception 'Original expense reference already used' using errcode='23505';end if;
  if exists(select 1 from private.owner_expense_bills e where e.property_id=p_property and e.bill_date=d and e.amount=n)
   or exists(select 1 from public.bite_property_expenses e where e.property_id=p_property and e.expense_date=d and e.amount=n)
   or exists(select 1 from public.restaurant_expenses e join public.bite_property_outlets o on o.restaurant_id=e.restaurant_id where o.property_id=p_property and not e.is_demo and e.expense_date=d and e.amount=n)
   or exists(select 1 from public.bite_daily_book_entries e where e.property_id=p_property and e.kind='expense' and e.entry_date=d and e.amount=n)
   or exists(select 1 from public.restaurant_cashbook_manual_entries e join public.bite_property_outlets o on o.restaurant_id=e.restaurant_id where o.property_id=p_property and e.direction='out' and e.entry_date=d and e.amount=n)
  then raise exception 'Possible existing expense bill or payment; review original source' using errcode='23505';end if;
 end loop;
 for r in select value from jsonb_array_elements(clean) loop
  row_ref:=r->>'source_ref';
  v_row_request:=md5('bite.historical.unpaid.expense.v1:'||p_property::text||':'||lower(row_ref))::uuid;
  out:=public.owner_operations_command(p_property,p_restaurant,'expense_save',jsonb_build_object(
   'title',r->>'description','amount',r->>'expense_amount','day',r->>'expense_date','category',r->>'category','workspace',r->>'department',
   'note','Historical original reference: '||row_ref||' · Source: '||source_key,'initialMethod','unpaid'),v_row_request);
  bill_id:=nullif(out->>'id','')::uuid;
  if bill_id is null or not exists(select 1 from private.owner_expense_bills e where e.id=bill_id and e.property_id=p_property) then raise exception 'Canonical expense confirmation missing';end if;
  bill_ids:=bill_ids||jsonb_build_array(bill_id);
 end loop;
 result:=jsonb_build_object('batch_id',p_batch,'record_type','canonical_unpaid_expenses','count',count_rows,'billed',total,'paid',0,'bill_ids',bill_ids,'replayed',false);
 insert into private.owner_operation_requests(request_id,property_id,restaurant_id,actor_id,action,payload,result)
 values(p_batch,p_property,p_restaurant,actor,'historical_unpaid_expenses',payload,result);
 insert into public.bite_operation_audit(actor_id,action,entity_id,detail)
 values(actor,'owner_historical_unpaid_expenses',p_property,jsonb_build_object('property_id',p_property,'request_id',p_batch,'count',count_rows));
 return result;
end
$fn$;
revoke all on function private.owner_historical_unpaid_expenses(uuid,uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function private.owner_historical_unpaid_expenses(uuid,uuid,uuid,text,jsonb,boolean) to authenticated;
create or replace function public.owner_historical_unpaid_expenses(p_property uuid,p_restaurant uuid,p_batch uuid,p_source text,p_rows jsonb,p_confirm boolean)
returns jsonb language sql security invoker set search_path='' as $$
 select private.owner_historical_unpaid_expenses(p_property,p_restaurant,p_batch,p_source,p_rows,p_confirm)
$$;
revoke all on function public.owner_historical_unpaid_expenses(uuid,uuid,uuid,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.owner_historical_unpaid_expenses(uuid,uuid,uuid,text,jsonb,boolean) to authenticated;

create or replace function private.owner_historical_unpaid_expenses_ready(p_property uuid,p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare rights jsonb;
begin
 rights:=private.owner_ops_access(p_property,p_restaurant);
 if private.bite_property_role(p_property) is distinct from 'owner'
 or rights->>'finance' is distinct from 'true' or rights->>'financeWrite' is distinct from 'true'
 or (p_restaurant is not null and rights->>'owner' is distinct from 'true') then raise exception 'Owner financial permission required' using errcode='42501';end if;
 return jsonb_build_object('version',1,'property_id',p_property,'restaurant_id',p_restaurant,'ready',true,'unpaid_only',true,'max_rows',100);
end
$fn$;
revoke all on function private.owner_historical_unpaid_expenses_ready(uuid,uuid) from public,anon,authenticated;
grant execute on function private.owner_historical_unpaid_expenses_ready(uuid,uuid) to authenticated;
create or replace function public.owner_historical_unpaid_expenses_ready(p_property uuid,p_restaurant uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.owner_historical_unpaid_expenses_ready(p_property,p_restaurant)
$$;
revoke all on function public.owner_historical_unpaid_expenses_ready(uuid,uuid) from public,anon,authenticated;
grant execute on function public.owner_historical_unpaid_expenses_ready(uuid,uuid) to authenticated;
commit;
