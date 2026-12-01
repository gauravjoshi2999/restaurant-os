-- Historical release emergency pause CANDIDATE.
-- Run only in isolated QA until the reviewed recovery procedure is approved.
-- No business row is deleted, rewritten or rolled back. Preserve the timed
-- constraint and overlap protection for any legitimately saved historical rows.
begin;
set local search_path='';
do $pause$
declare f text; target regprocedure; guard regprocedure; before_def text; after_def text;
 old_section constant text:=$old$if new.entry_kind<>'room' then return new;end if;$old$;
 stop_section constant text:=$stop$if new.entry_kind<>'room' then return new;end if;
 if new.record_date=new.departure_date then
  raise exception 'Same-day historical import paused; retain original dates for later review' using errcode='55000';
 end if;$stop$;
begin
 foreach f in array array[
  'public.bite_historical_room_bulk_ready(uuid)',
  'public.bite_historical_room_bulk_import(uuid,uuid,text,jsonb,boolean)',
  'public.bite_historical_pos_bulk_ready(uuid)',
  'public.bite_historical_pos_bulk_import(uuid,uuid,text,jsonb,boolean)',
  'public.bite_historical_same_day_ready(uuid)',
  'public.owner_historical_unpaid_expenses_ready(uuid,uuid)',
  'public.owner_historical_unpaid_expenses(uuid,uuid,uuid,text,jsonb,boolean)',
  'private.owner_historical_unpaid_expenses_ready(uuid,uuid)',
  'private.owner_historical_unpaid_expenses(uuid,uuid,uuid,text,jsonb,boolean)'
 ] loop
  target:=pg_catalog.to_regprocedure(f);
  if target is not null then execute format('revoke execute on function %s from public,anon,authenticated',target);end if;
 end loop;
 -- Old servers with the overnight-only constraint already reject same-day inserts.
 -- For the timed release, also pause the direct legacy and Professional single-entry
 -- path, preserving the exact overlap algorithm and all stored timed records.
 if exists(select 1 from pg_catalog.pg_constraint c
  where c.conrelid=pg_catalog.to_regclass('public.bite_owner_historical_entries') and c.conname='bite_historical_scope'
  and pg_catalog.pg_get_constraintdef(c.oid) like '%arrival_time%' and pg_catalog.pg_get_constraintdef(c.oid) like '%departure_time%') then
  guard:=pg_catalog.to_regprocedure('public.bite_historical_room_overlap_guard()');
  if guard is null then raise exception 'Timed overlap guard missing: stop for reviewed recovery';end if;
  before_def:=pg_catalog.pg_get_functiondef(guard);
  if position('Two explicitly timed same-day records' in before_def)=0 then raise exception 'Timed overlap guard drift: stop for reviewed recovery';end if;
  if position(stop_section in before_def)=0 then
   if (length(before_def)-length(replace(before_def,old_section,'')))/length(old_section)<>1 then raise exception 'Exact pause anchor missing: stop for reviewed recovery';end if;
   after_def:=replace(before_def,old_section,stop_section);
   if replace(after_def,stop_section,old_section) is distinct from before_def then raise exception 'Unexpected pause patch';end if;
   execute after_def;
   if pg_catalog.pg_get_functiondef(guard) is distinct from after_def then raise exception 'Installed pause guard differs';end if;
  end if;
 end if;
end
$pause$;
commit;
