-- P125: distinguish a cancelled stay closed without an invoice from a zero-value
-- issued bill. Preserve the original ledger and all close source hashes/IDs.
do $patch$
declare
  target regprocedure := 'public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)'::regprocedure;
  src text := pg_get_functiondef(target);
  anchors text[] := array[
    $old$'kind',l.kind,'source',l.source$old$,
    $old$'description',l.description,'direction',l.direction$old$,
    $old$from private.owner_ops_ledger(p_property,least(p_from,d),greatest(p_to,d))l;$old$
  ];
  replacements text[] := array[
    $new$'kind',case when cancelled_folio.id is not null then 'cancelled-stay' else l.kind end,'source',l.source$new$,
    $new$'description',case when cancelled_folio.id is not null then 'रद्द बुकिंग · Cancelled reservation (no invoice)' else l.description end,'direction',l.direction$new$,
    $new$from private.owner_ops_ledger(p_property,least(p_from,d),greatest(p_to,d))l
  left join (
    select f.id from public.bite_folios f
    join public.bite_stays st on st.property_id=f.property_id and st.id=f.stay_id
    where f.property_id=p_property and f.status='settled' and st.status='cancelled'
      and f.invoice_number is null and f.invoice_snapshot is null
  ) cancelled_folio on l.source='hotel' and l.kind='sale' and l.direction='noncash'
    and l.amount_paise=0 and l.id='hotel-sale:'||cancelled_folio.id::text
    and l.ref=cancelled_folio.id::text;$new$
  ];
begin
  if to_regclass('public.bite_stays') is null or to_regclass('public.bite_folios') is null
     or strpos(src,'private.owner_ops_access(p_property,p_restaurant)')=0
     or strpos(src,$guard$if(rights->>'finance')::boolean then$guard$)=0
     then raise exception 'Expected authorized Owner report unavailable'; end if;
  for i in 1..array_length(anchors,1) loop
    if (length(src)-length(replace(src,anchors[i],''))) <> length(anchors[i]) then
      raise exception 'Owner report anchor % changed; stop without replacement',i;
    end if;
    src:=replace(src,anchors[i],replacements[i]);
  end loop;
  execute src;
end
$patch$;
