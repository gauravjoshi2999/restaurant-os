-- Isolated bite-partner-staging ONLY. Missing canonical preference dependency.
-- Canonical source supabase/migrations/20261130021943_owner_professional_preferences.sql
-- Existing property/financial/auth records untouched; legacy rollout default preserved.
begin;
do $pre$
begin
 if (select count(*) from auth.users)<>3 or (select count(*) from bite_partner_stage_private.website_owner_identity)<>1
 or (select count(*) from public.bite_properties)<>0 or (select count(*) from public.bite_property_ui_preferences)<>0
 or to_regclass('public.bite_owner_preference_events') is not null
 or to_regprocedure('public.bite_owner_professional_preferences(uuid)') is not null
 or to_regprocedure('public.bite_save_owner_professional_preferences(uuid,jsonb,bigint,uuid)') is not null
 or exists(select 1 from information_schema.columns where table_schema='public' and table_name='bite_property_ui_preferences' and column_name in ('owner_workspace','owner_revision','owner_preferences'))
 then raise exception 'Unexpected isolated preference baseline';end if;
end $pre$;
alter table public.bite_property_ui_preferences
 add column owner_workspace text not null default 'legacy' check (owner_workspace in ('legacy','professional')),
 add column owner_revision bigint not null default 0 check (owner_revision >= 0),
 add column owner_preferences jsonb not null default '{}'::jsonb
   check (jsonb_typeof(owner_preferences)='object' and octet_length(owner_preferences::text)<=65536);
create table public.bite_owner_preference_events (
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.bite_properties(id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 request_id uuid not null,
 payload jsonb not null,
 revision bigint not null,
 created_at timestamptz not null default clock_timestamp(),
 unique(property_id,request_id)
);
alter table public.bite_owner_preference_events enable row level security;
revoke all on public.bite_owner_preference_events from public,anon,authenticated,service_role;
-- Do not reactivate legacy raw preference table or event writes.
create function bite_partner_stage_private.website_preference_owner_scope(p_property uuid)
returns void language plpgsql stable security definer set search_path='' as $fn$
begin
 perform bite_partner_stage_private.website_owner_context();
 if p_property is null or not exists(
 select 1 from public.bite_properties p join public.bite_businesses b on b.id=p.business_id
 join public.bite_property_members m on m.property_id=p.id and m.user_id=auth.uid() and m.active and m.role='owner'
 where p.id=p_property and b.owner_id=auth.uid()
 ) then raise exception 'Verified staging property Owner required' using errcode='42501';end if;
end $fn$;
create function bite_partner_stage_private.website_professional_preferences(p_property uuid)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 perform bite_partner_stage_private.website_preference_owner_scope(p_property);
 if auth.uid() is null or not private.bite_can(p_property,'membership') then
  raise exception 'Property membership required' using errcode='42501';
 end if;
 select jsonb_build_object('version',1,'revision',owner_revision,'workspace',owner_workspace,
   'housekeeping',show_housekeeping,'preferences',owner_preferences)
 into result from public.bite_property_ui_preferences where property_id=p_property;
 return coalesce(result,jsonb_build_object('version',1,'revision',0,'workspace','legacy','housekeeping',false,'preferences','{}'::jsonb));
end;
$$;
create function bite_partner_stage_private.website_save_professional_preferences(p_property uuid,p_changes jsonb,p_expected bigint,p_request uuid)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare oldrow public.bite_property_ui_preferences; previous public.bite_owner_preference_events;
 key text; val jsonb; prefs jsonb; revision bigint;
begin
 perform bite_partner_stage_private.website_preference_owner_scope(p_property);
 if not exists(select 1 from public.bite_property_ui_preferences where property_id=p_property and owner_workspace='professional') then raise exception 'Professional presentation not enabled' using errcode='42501';end if;
 if auth.uid() is null or not private.bite_can(p_property,'manage_modules') then
  raise exception 'Property Owner required' using errcode='42501';
 end if;
 if p_request is null or p_expected is null or p_expected<0 or p_changes is null or jsonb_typeof(p_changes)<>'object' or octet_length(p_changes::text)>65536 then
  raise exception 'Invalid preferences request';
 end if;
 -- Serialize with property permission changes and recheck after any lock wait.
 perform 1 from public.bite_properties where id=p_property for update;
 perform bite_partner_stage_private.website_preference_owner_scope(p_property);
 if not exists(select 1 from public.bite_property_ui_preferences where property_id=p_property and owner_workspace='professional') then raise exception 'Professional presentation not enabled' using errcode='42501';end if;
 if not private.bite_can(p_property,'manage_modules') then raise exception 'Property Owner permission changed' using errcode='42501';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_property::text||':owner-preferences',0));
 select * into previous from public.bite_owner_preference_events where property_id=p_property and request_id=p_request;
 if found then
  if previous.actor_id<>auth.uid() or previous.payload<>p_changes then raise exception 'Request already used for different changes';end if;
  return jsonb_build_object('revision',previous.revision,'replayed',true);
 end if;
 insert into public.bite_property_ui_preferences(property_id) values(p_property) on conflict(property_id) do nothing;
 select * into oldrow from public.bite_property_ui_preferences where property_id=p_property for update;
 if oldrow.owner_revision<>p_expected then raise exception 'Preferences changed on another device. Refresh before saving.' using errcode='40001';end if;
 prefs=oldrow.owner_preferences;
 for key,val in select * from jsonb_each(p_changes) loop
  if key not in ('invoiceSize','receiptFooter','language','notifications','sound','orderAlerts','guestAlerts','paymentAlerts','lowStock','notificationReads','integrationNotes','pureVeg','logoPath','city','contactEmail') then
   raise exception 'Unsupported preference %',key;
  end if;
  if key in ('notifications','sound','orderAlerts','guestAlerts','paymentAlerts','lowStock','pureVeg') and jsonb_typeof(val)<>'boolean' then raise exception 'Boolean preference required';end if;
  if key='invoiceSize' and (jsonb_typeof(val)<>'string' or coalesce(val#>>'{}','') not in ('80mm','A4')) then raise exception 'Unsupported print format';end if;
  if key='language' and (jsonb_typeof(val)<>'string' or coalesce(val#>>'{}','')<>'hi') then raise exception 'Unsupported interface language';end if;
  if key='receiptFooter' and (jsonb_typeof(val)<>'string' or length(val#>>'{}')>500) then raise exception 'Receipt footer too long';end if;
  if key in('city','contactEmail')then
   if jsonb_typeof(val)<>'string' then raise exception 'Profile text value required';end if;
   val:=to_jsonb(regexp_replace(val#>>'{}','^[[:space:]]+|[[:space:]]+$','','g'));
   if key='city'and length(val#>>'{}')>120 then raise exception 'City must be at most 120 characters';end if;
   if key='contactEmail'and(length(val#>>'{}')>254 or((val#>>'{}')<>''and(val#>>'{}')!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))then raise exception 'Valid contact email required, at most 254 characters';end if;
  end if;
  if key='notificationReads' and (jsonb_typeof(val)<>'array' or jsonb_array_length(val)>200) then raise exception 'Invalid read list';end if;
  if key='integrationNotes' and (jsonb_typeof(val)<>'object' or octet_length(val::text)>12000) then raise exception 'Invalid setup notes';end if;
  if key='logoPath' then
   if jsonb_typeof(val)<>'string' or (val#>>'{}') !~ ('^'||p_property::text||'/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp)$') then raise exception 'Invalid property logo path';end if;
   if not exists(select 1 from storage.objects where bucket_id='bite-property-logos'and name=(val#>>'{}'))then raise exception 'Upload the property logo before saving its path';end if;
  end if;
  prefs=jsonb_set(prefs,array[key],val,true);
 end loop;
 revision=oldrow.owner_revision+1;
 update public.bite_property_ui_preferences set owner_preferences=prefs,owner_revision=revision where property_id=p_property;
 insert into public.bite_owner_preference_events(property_id,actor_id,request_id,payload,revision)
 values(p_property,auth.uid(),p_request,p_changes,revision);
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
 values(p_property,auth.uid(),'owner_preferences',p_property,p_request);
 return jsonb_build_object('revision',revision,'replayed',false);
end;
$$;
create function public.bite_owner_professional_preferences(p_property uuid)
returns jsonb language sql security invoker set search_path='' as $fn$ select bite_partner_stage_private.website_professional_preferences(p_property) $fn$;
create function public.bite_save_owner_professional_preferences(p_property uuid,p_changes jsonb,p_expected bigint,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $fn$ select bite_partner_stage_private.website_save_professional_preferences(p_property,p_changes,p_expected,p_request) $fn$;
create function bite_partner_stage_private.website_preference_request_exists(p_property uuid,p_request uuid)
returns boolean language plpgsql stable security definer set search_path='' as $fn$
begin
 perform bite_partner_stage_private.website_preference_owner_scope(p_property);
 return exists(select 1 from public.bite_owner_preference_events where property_id=p_property and request_id=p_request and actor_id=auth.uid());
end $fn$;
create function public.bite_website_preference_request_exists(p_property uuid,p_request uuid)
returns boolean language sql stable security invoker set search_path='' as $fn$ select bite_partner_stage_private.website_preference_request_exists(p_property,p_request) $fn$;
revoke all on function bite_partner_stage_private.website_preference_owner_scope(uuid),
 bite_partner_stage_private.website_professional_preferences(uuid),
 bite_partner_stage_private.website_save_professional_preferences(uuid,jsonb,bigint,uuid),
 bite_partner_stage_private.website_preference_request_exists(uuid,uuid),
 public.bite_owner_professional_preferences(uuid),public.bite_save_owner_professional_preferences(uuid,jsonb,bigint,uuid),
 public.bite_website_preference_request_exists(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function bite_partner_stage_private.website_professional_preferences(uuid),
 bite_partner_stage_private.website_save_professional_preferences(uuid,jsonb,bigint,uuid),
 bite_partner_stage_private.website_preference_request_exists(uuid,uuid),
 public.bite_owner_professional_preferences(uuid),public.bite_save_owner_professional_preferences(uuid,jsonb,bigint,uuid),
 public.bite_website_preference_request_exists(uuid,uuid) to authenticated;
comment on column public.bite_property_ui_preferences.owner_workspace is 'Server-owned property-specific presentation rollout only; legacy default; explicit scoped activation after approved setup.';
set local role authenticated;
set local request.jwt.claims='{}';
do $deny$ begin
 begin perform public.bite_owner_professional_preferences('00000000-0000-0000-0000-000000000000');raise exception 'Missing session allowed';exception when insufficient_privilege then null;end;
 begin perform public.bite_save_owner_professional_preferences('00000000-0000-0000-0000-000000000000','{}',0,'00000000-0000-0000-0000-000000000000');raise exception 'Missing session write allowed';exception when insufficient_privilege then null;end;
 begin perform public.bite_website_preference_request_exists('00000000-0000-0000-0000-000000000000','00000000-0000-0000-0000-000000000000');raise exception 'Missing session event allowed';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
notify pgrst,'reload schema';
commit;
