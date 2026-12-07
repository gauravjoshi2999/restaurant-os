-- Candidate only: apply after recovery and exact-head integration approval.
-- Preserve canonical payment rows, cash closing hashes, existing RPC ACL and authorization.
begin;
do $patch$
declare
  target regprocedure := 'public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)'::regprocedure;
  original text := pg_get_functiondef(target);
  anchor text := $old$'customerId',l.customer_id)order by l.day desc,l.id)$old$;
  replacement text := $new$'customerId',l.customer_id,'workspace',(
    select b.workspace
    from private.owner_expense_allocations a
    join private.owner_expense_bills b on b.id=a.bill_id
    where a.property_expense_id=case when l.kind='expense' and l.id='property-expense:'||l.ref then l.ref::uuid end
      and b.property_id=p_property
  ))order by l.day desc,l.id)$new$;
begin
  if position(replacement in original)>0 then return; end if;
  if (length(original)-length(replace(original,anchor,'')))/length(anchor)<>1 then
    raise exception 'Shared expense projection anchor drifted; review current workspace definition';
  end if;
  execute replace(original,anchor,replacement);
end
$patch$;
commit;
