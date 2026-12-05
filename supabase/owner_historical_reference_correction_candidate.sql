-- Candidate only. Historical register snapshots, not canonical financial records.
begin;
alter table public.bite_owner_historical_entries add column correction_revision integer not null default 0 check(correction_revision>=0);
create table private.owner_history_reference_corrections(
 request_id uuid primary key,record_id uuid not null,original_request_id uuid not null,
 entry_kind text not null check(entry_kind in('room','pos')),scope_id uuid not null,
 actor_id uuid not null,action text not null check(action in('edit','void')),
 payload jsonb not null,before_row jsonb not null,after_row jsonb,
 result jsonb not null,created_at timestamptz not null default now()
);
alter table private.owner_history_reference_corrections enable row level security;
revoke all on private.owner_history_reference_corrections from public,anon,authenticated;
create unique index owner_history_reference_void_request_uidx on private.owner_history_reference_corrections(original_request_id) where action='void';
create index owner_history_reference_scope_idx on private.owner_history_reference_corrections(entry_kind,scope_id,created_at desc);

-- Preserve original request identity even after removing a mistaken reference snapshot
-- from active reports. Same-request retry cannot create it again.
create or replace function private.bite_history_reference_insert_guard()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if new.correction_revision<>0 then raise exception 'New reference revision must be zero' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended('bite-history-original-request:'||new.request_id::text,0));
 if exists(select 1 from private.owner_history_reference_corrections c where c.original_request_id=new.request_id and c.action='void') then
  raise exception 'Original historical request was voided; review the retained record' using errcode='23505';end if;
 return new;
end
$fn$;
revoke all on function private.bite_history_reference_insert_guard() from public,anon,authenticated;
create trigger bite_history_reference_insert_guard before insert on public.bite_owner_historical_entries
for each row execute function private.bite_history_reference_insert_guard();

create or replace function private.bite_history_reference_owner(p_kind text,p_scope uuid)
returns boolean language sql stable set search_path='' as $fn$
 select auth.uid() is not null and p_scope is not null and case
 when p_kind='room' then exists(select 1 from public.bite_property_members m where m.property_id=p_scope and m.user_id=auth.uid() and m.active and m.role='owner')
   and coalesce(private.bite_can(p_scope,'guest_register'),false) and coalesce(private.bite_can(p_scope,'folios'),false)
 when p_kind='pos' then exists(select 1 from public.restaurant_members m where m.restaurant_id=p_scope and m.user_id=auth.uid() and m.role='owner')
   and coalesce(private.bite_restaurant_staff_can(p_scope,'restaurant_pos'),false)
 else false end
$fn$;
revoke all on function private.bite_history_reference_owner(text,uuid) from public,anon,authenticated;

create or replace function private.bite_historical_reference_correction(
 p_kind text,p_scope uuid,p_id uuid,p_request uuid,p_action text,p_expected_revision integer,
 p_reason text,p_changes jsonb,p_confirm boolean
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid(); h public.bite_owner_historical_entries%rowtype;
 original_id uuid; prior private.owner_history_reference_corrections%rowtype;
 payload jsonb; before_value jsonb; after_value jsonb; result jsonb;
 reason text:=btrim(coalesce(p_reason,'')); nm text; ph text; nt text;
 props uuid[]; outlets uuid[]; prop uuid; last_day date;
begin
 if not coalesce(private.bite_history_reference_owner(p_kind,p_scope),false) then raise exception 'Current scoped owner required' using errcode='42501';end if;
 if p_action is null or p_action not in('edit','void') or p_id is null or p_request is null
  or p_expected_revision is null or p_expected_revision<0 or p_confirm is distinct from true
  or length(reason) not between 3 and 500 or jsonb_typeof(p_changes) is distinct from 'object' then
  raise exception 'Confirm the reference correction with a reason and current revision' using errcode='22023';end if;
 if p_action='edit' then
  if (p_changes-array['customer_name','customer_phone','notes'])<>'{}'::jsonb
   or jsonb_typeof(p_changes->'customer_name') is distinct from 'string'
   or jsonb_typeof(p_changes->'customer_phone') is distinct from 'string'
   or jsonb_typeof(p_changes->'notes') is distinct from 'string' then
   raise exception 'Only the reviewed name, phone and reference note can be edited' using errcode='22023';end if;
  nm:=btrim(p_changes->>'customer_name');ph:=btrim(p_changes->>'customer_phone');nt:=btrim(p_changes->>'notes');
  if length(nm) not between 1 and 120 or length(ph)>24 or length(nt)>500 then raise exception 'Invalid reference details' using errcode='22023';end if;
  p_changes:=jsonb_build_object('customer_name',nm,'customer_phone',ph,'notes',nt);
 elsif p_changes<>'{}'::jsonb then raise exception 'Void cannot change reference details' using errcode='22023';end if;
 payload:=jsonb_build_object('record_id',p_id,'revision',p_expected_revision,'action',p_action,'reason',reason,'changes',p_changes);
 perform pg_advisory_xact_lock(hashtextextended(case when p_kind='room' then 'bite-history-bulk:' else 'bite-pos-history-bulk:' end||p_scope::text,0));
 perform pg_advisory_xact_lock(hashtextextended('bite-history-correction-request:'||p_request::text,0));
 if not coalesce(private.bite_history_reference_owner(p_kind,p_scope),false) then raise exception 'Current scoped owner required' using errcode='42501';end if;
 select * into prior from private.owner_history_reference_corrections c where c.request_id=p_request;
 if found then
  if prior.actor_id is distinct from actor or prior.entry_kind is distinct from p_kind or prior.scope_id is distinct from p_scope or prior.payload is distinct from payload then
   raise exception 'Correction request already used for different details' using errcode='23505';end if;
  return prior.result||jsonb_build_object('replayed',true);
 end if;
 select x.request_id into original_id from public.bite_owner_historical_entries x where x.id=p_id and x.entry_kind=p_kind
   and ((p_kind='room' and x.property_id=p_scope) or (p_kind='pos' and x.restaurant_id=p_scope));
 if not found then raise exception 'Current reference record unavailable' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended('bite-history-original-request:'||original_id::text,0));
 select * into h from public.bite_owner_historical_entries x where x.id=p_id and x.request_id=original_id and x.entry_kind=p_kind
   and ((p_kind='room' and x.property_id=p_scope) or (p_kind='pos' and x.restaurant_id=p_scope)) for update;
 if not found or h.correction_revision is distinct from p_expected_revision then raise exception 'Reference changed; reopen the current record' using errcode='22023';end if;
 if h.guest_details ?| array['import_batch','import_line','import_source','import_ref','pos_import_batch','pos_import_line','pos_import_source','pos_import_ref'] then
  raise exception 'Imported source identity requires a reconciled correction' using errcode='23514';end if;
 -- A reference snapshot may still influence reviewed historical figures. Do not
 -- change a period with an existing Professional or legacy daily closing.
 if p_kind='room' then
  props:=array[p_scope];
  outlets:=array(select restaurant_id from public.bite_property_outlets where property_id=p_scope
    union select origin_restaurant_id from public.bite_properties where id=p_scope and origin_restaurant_id is not null);
 else
  outlets:=array[p_scope];
  props:=array(select property_id from public.bite_property_outlets where restaurant_id=p_scope
    union select id from public.bite_properties where origin_restaurant_id=p_scope);
 end if;
 for prop in select distinct x from unnest(props) x order by x loop
  perform pg_advisory_xact_lock(hashtextextended('owner_ops_cash:'||prop::text,0));
 end loop;
 last_day:=coalesce(h.departure_date,h.record_date);
 if exists(select 1 from private.owner_cash_closings c where c.property_id=any(props) and c.locked and (c.day between h.record_date and last_day or c.day=h.received_date))
  or exists(select 1 from public.bite_property_shift_closings c where c.property_id=any(props) and c.locked and (c.shift_date between h.record_date and last_day or c.shift_date=h.received_date))
  or exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=any(outlets) and (c.close_date between h.record_date and last_day or c.close_date=h.received_date)) then
  raise exception 'Closed business period; use a reviewed accounting correction' using errcode='23514';end if;
 if not coalesce(private.bite_history_reference_owner(p_kind,p_scope),false) then raise exception 'Current scoped owner required' using errcode='42501';end if;
 before_value:=to_jsonb(h);
 if p_action='edit' then
  if nm=h.customer_name and ph=h.customer_phone and nt=h.notes then raise exception 'No reference details changed' using errcode='22023';end if;
  update public.bite_owner_historical_entries set customer_name=nm,customer_phone=ph,notes=nt,correction_revision=h.correction_revision+1
   where id=p_id returning to_jsonb(bite_owner_historical_entries.*) into after_value;
 else
  -- Retained original row and tombstone are committed atomically with removal.
  delete from public.bite_owner_historical_entries where id=p_id;
  if not found then raise exception 'Reference void was not confirmed';end if;
 end if;
 result:=jsonb_build_object('id',p_id,'action',p_action,'revision',h.correction_revision+1,'reference_only',true,'payment_changed',false,'replayed',false);
 insert into private.owner_history_reference_corrections(request_id,record_id,original_request_id,entry_kind,scope_id,actor_id,action,payload,before_row,after_row,result)
  values(p_request,p_id,original_id,p_kind,p_scope,actor,p_action,payload,before_value,after_value,result);
 insert into public.bite_operation_audit(actor_id,action,entity_id,detail)
  values(actor,'owner_historical_reference_'||p_action,p_id,jsonb_build_object('request_id',p_request,'kind',p_kind,'scope_id',p_scope,'reason',reason,'original_retained',true));
 return result;
end
$fn$;
revoke all on function private.bite_historical_reference_correction(text,uuid,uuid,uuid,text,integer,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function private.bite_historical_reference_correction(text,uuid,uuid,uuid,text,integer,text,jsonb,boolean) to authenticated;
create or replace function public.bite_historical_reference_correction(
 p_kind text,p_scope uuid,p_id uuid,p_request uuid,p_action text,p_expected_revision integer,p_reason text,p_changes jsonb,p_confirm boolean
) returns jsonb language sql security invoker set search_path='' as $fn$
 select private.bite_historical_reference_correction(p_kind,p_scope,p_id,p_request,p_action,p_expected_revision,p_reason,p_changes,p_confirm)
$fn$;
revoke all on function public.bite_historical_reference_correction(text,uuid,uuid,uuid,text,integer,text,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.bite_historical_reference_correction(text,uuid,uuid,uuid,text,integer,text,jsonb,boolean) to authenticated;
commit;
