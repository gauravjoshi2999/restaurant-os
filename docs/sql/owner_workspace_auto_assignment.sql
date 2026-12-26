-- Reviewed, presentation-only rollout. Apply with the normal Supabase migration path after exact PR/Main QA.
-- Existing explicit legacy selections are deliberate rollback boundaries. No payment, entitlement, role or hotel record changes.
begin;
set local lock_timeout = '2s';
set local statement_timeout = '30s';
do $guard$
declare actual text;
begin
 select btrim(prosrc) into actual from pg_proc where oid='private.bite_create_property(text,text,uuid)'::regprocedure;
 if actual is distinct from btrim($old$
declare b uuid; existing uuid; p uuid;
begin
 if auth.uid() is null or public.is_platform_admin() then raise exception 'Owner login required' using errcode='42501'; end if;
 if p_type not in ('restaurant','hotel','hybrid') or p_request is null or length(trim(p_name)) not between 1 and 120 then raise exception 'Valid property name and type required'; end if;
 insert into public.bite_businesses(owner_id,name) values(auth.uid(),trim(p_name)) on conflict(owner_id) do nothing;
 select id into b from public.bite_businesses where owner_id=auth.uid() for update;
 select entity_id into existing from public.bite_property_audit where actor_id=auth.uid() and request_id=p_request and action='create_property';
 if existing is not null then
  if not exists(select 1 from public.bite_properties where id=existing and name=trim(p_name) and business_type=p_type) then raise exception 'Request ID reused with different property'; end if;
  return existing;
 end if;
 insert into public.bite_properties(business_id,name,business_type,capabilities) values(b,trim(p_name),p_type,private.bite_default_capabilities(p_type)) returning id into p;
 insert into public.bite_property_members values(p,auth.uid(),'owner',true);
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id) values(p,auth.uid(),'create_property',p,p_request);
 return p;
end $old$) and actual is distinct from btrim($new$
declare b uuid; existing uuid; p uuid;
begin
 if auth.uid() is null or public.is_platform_admin() then raise exception 'Owner login required' using errcode='42501'; end if;
 if p_type not in ('restaurant','hotel','hybrid') or p_request is null or length(trim(p_name)) not between 1 and 120 then raise exception 'Valid property name and type required'; end if;
 insert into public.bite_businesses(owner_id,name) values(auth.uid(),trim(p_name)) on conflict(owner_id) do nothing;
 select id into b from public.bite_businesses where owner_id=auth.uid() for update;
 select entity_id into existing from public.bite_property_audit where actor_id=auth.uid() and request_id=p_request and action='create_property';
 if existing is not null then
  if not exists(select 1 from public.bite_properties where id=existing and name=trim(p_name) and business_type=p_type) then raise exception 'Request ID reused with different property'; end if;
  return existing;
 end if;
 insert into public.bite_properties(business_id,name,business_type,capabilities) values(b,trim(p_name),p_type,private.bite_default_capabilities(p_type)) returning id into p;
 insert into public.bite_property_members values(p,auth.uid(),'owner',true);
 -- Server-owned presentation only; do not grant permissions or overwrite a rollback.
 insert into public.bite_property_ui_preferences(property_id,owner_workspace)
 values(p,'professional') on conflict(property_id) do nothing;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id) values(p,auth.uid(),'create_property',p,p_request);
 return p;
end $new$) then
  raise exception 'Unexpected property creation function; review drift before rollout';
 end if;
end
$guard$;
create or replace function private.bite_create_property(p_name text,p_type text,p_request uuid) returns uuid
language plpgsql security definer set search_path='' as $$
declare b uuid; existing uuid; p uuid;
begin
 if auth.uid() is null or public.is_platform_admin() then raise exception 'Owner login required' using errcode='42501'; end if;
 if p_type not in ('restaurant','hotel','hybrid') or p_request is null or length(trim(p_name)) not between 1 and 120 then raise exception 'Valid property name and type required'; end if;
 insert into public.bite_businesses(owner_id,name) values(auth.uid(),trim(p_name)) on conflict(owner_id) do nothing;
 select id into b from public.bite_businesses where owner_id=auth.uid() for update;
 select entity_id into existing from public.bite_property_audit where actor_id=auth.uid() and request_id=p_request and action='create_property';
 if existing is not null then
  if not exists(select 1 from public.bite_properties where id=existing and name=trim(p_name) and business_type=p_type) then raise exception 'Request ID reused with different property'; end if;
  return existing;
 end if;
 insert into public.bite_properties(business_id,name,business_type,capabilities) values(b,trim(p_name),p_type,private.bite_default_capabilities(p_type)) returning id into p;
 insert into public.bite_property_members values(p,auth.uid(),'owner',true);
 -- Server-owned presentation only; do not grant permissions or overwrite a rollback.
 insert into public.bite_property_ui_preferences(property_id,owner_workspace)
 values(p,'professional') on conflict(property_id) do nothing;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id) values(p,auth.uid(),'create_property',p,p_request);
 return p;
end $$;

-- Backfill only existing supported properties with an active owner. Never rewrite existing preferences.
insert into public.bite_property_ui_preferences(property_id,owner_workspace)
select p.id,'professional' from public.bite_properties p
where p.business_type in ('hotel','hybrid','restaurant')
 and exists(select 1 from public.bite_property_members m where m.property_id=p.id and m.active and m.role='owner')
on conflict(property_id) do nothing;
commit;
