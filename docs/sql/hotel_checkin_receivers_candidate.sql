-- Review candidate. All four definitions change atomically after the recovery gate.
-- Preserve installed amendments and ACLs. Reject missing, duplicate or changed source anchors.
do $patch$
declare
 patch record;
 original text;
 updated text;
begin
 for patch in select * from (values
 ('private.bite_owner_pro_registration(uuid,uuid,jsonb,integer,integer,date)',
  $s$or (p_registration->>'transport' in('Car','Bike') and length(btrim(coalesce(p_registration->>'vehicle_number','')))<4)$s$,
  $s$or length(btrim(coalesce(p_registration->>'vehicle_number','')))>24$s$),
 ('private.bite_hotel_account_command_before_staff_permissions(uuid,text,jsonb,uuid)',
  $s$or(cfg->>'transport'in('Car','Bike')and length(trim(coalesce(cfg->>'vehicle_number','')))<4)$s$,
  $s$or(length(trim(coalesce(cfg->>'vehicle_number','')))>24)$s$),
 ('private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)',
  $s$if paid_amount>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,status,reference,created_by)$s$,
  $s$if paid_amount>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,status,reference,account_note,created_by)$s$),
 ('private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)',
  $s$left(coalesce(p_payload->'advance'->>'reference',''),100),actor);end if;$s$,
  $s$left(coalesce(p_payload->'advance'->>'reference',''),100),case when method='Cash' then '' else left(btrim(coalesce(p_payload->'advance'->>'account_note','')),80) end,actor);end if;$s$),
 ('public.bite_owner_pro_hotel_workspace(uuid)',
  $s$select private.bite_owner_pro_hotel_workspace(p_property)$s$,
  $s$select private.bite_owner_pro_hotel_workspace(p_property) || jsonb_build_object('named_checkin_receipts',true)$s$)
 ) as edits(signature,old_part,new_part)
 loop
  original:=pg_get_functiondef(patch.signature::regprocedure);
  if array_length(string_to_array(original,patch.old_part),1)<>2 or strpos(original,patch.new_part)>0 then
   raise exception 'Reviewed source changed for %',patch.signature;
  end if;
  updated:=replace(original,patch.old_part,patch.new_part);
  execute updated;
  if pg_get_functiondef(patch.signature::regprocedure) is distinct from updated then
   raise exception 'Unexpected definition after updating %',patch.signature;
  end if;
 end loop;
end
$patch$;
