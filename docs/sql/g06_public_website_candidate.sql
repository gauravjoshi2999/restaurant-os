-- G06 REVIEW CANDIDATE ONLY. Not a migration. Do not apply before isolated
-- PostgreSQL/RLS/advisor acceptance, H01, P140, V1 release gates and approval.
-- Reuse canonical properties, active owner memberships, linked restaurants,
-- platform admin authorization and audit. No property/menu/finance writes.
-- Requires exact reviewed V1 #465 public-presence contract (075cfc5e1fdb1ee09abf80e4d060ee34af330242).
-- Missing dependency must fail installation. Hybrid website requires both channels eligible;
-- existing independent channel publication is untouched. Legacy food without recorded consent
-- is not eligible for this new website; existing V1 food visibility is not changed.
begin;
create schema bite_growth_internal;
revoke all on schema bite_growth_internal from public,anon,authenticated;
create table bite_growth_internal.website (
 property_id uuid primary key references public.bite_properties(id),
 submitted_by uuid not null,
 name text not null,
 business_type text not null check(business_type in ('hotel','restaurant','hybrid')),
 description text not null check(length(description)<=500),
 area text not null check(length(area)<=120),
 business_phone text not null check(business_phone='' or business_phone ~ '^\+?[0-9]{10,15}$'),
 outlet_id uuid references public.restaurants(id),
 consent boolean not null,
 status text not null check(status in ('pending','approved','published','paused')),
 revision bigint not null check(revision between 1 and 9007199254740991),
 updated_at timestamptz not null default now(),
 check((business_type='hotel' and outlet_id is null) or (business_type in ('restaurant','hybrid') and outlet_id is not null))
);
alter table bite_growth_internal.website enable row level security;
revoke all on table bite_growth_internal.website from public,anon,authenticated;

create function bite_growth_internal.owner_of(p uuid,u uuid) returns boolean
language sql stable security invoker set search_path='' as $$
 select u is not null and exists(select 1 from public.bite_property_members m where m.property_id=p and m.user_id=u and m.active and m.role='owner')
$$;
create function bite_growth_internal.eligible(s bite_growth_internal.website) returns boolean
language sql stable security invoker set search_path='' as $$
 select s.consent and exists(select 1 from public.bite_properties p where p.id=s.property_id and p.name=s.name and p.business_type=s.business_type)
 and bite_growth_internal.owner_of(s.property_id,s.submitted_by)
 -- The V1 #465 channel lifecycle is authoritative. This record reviews website
 -- content only; it cannot authorize food ordering or hotel marketplace publication.
 and case when s.business_type in ('hotel','hybrid')
   then private.bite_hotel_public_listing_enabled_v1(s.property_id) else true end
 and case when s.business_type in ('restaurant','hybrid') then exists(
  select 1 from public.bite_property_outlets o
  join private.bite_restaurant_public_consent_v1 c
    on c.property_id=o.property_id and c.restaurant_id=o.restaurant_id
  where o.property_id=s.property_id and o.restaurant_id=s.outlet_id
    and c.consent and private.bite_food_consent_valid_v1(o.restaurant_id)
    and public.is_restaurant_public(o.restaurant_id))
  else s.business_type='hotel' and s.outlet_id is null end
$$;
create function bite_growth_internal.site_status(p_property uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare u uuid:=auth.uid(); p public.bite_properties%rowtype; s bite_growth_internal.website%rowtype;
begin
 if u is null or not(coalesce(public.is_platform_admin(),false) or bite_growth_internal.owner_of(p_property,u)) then raise exception 'Access denied' using errcode='42501'; end if;
 select * into p from public.bite_properties where id=p_property;
 if not found then return null; end if;
 select * into s from bite_growth_internal.website where property_id=p_property;
 return jsonb_build_object('property_id',p.id,'name',p.name,'type',p.business_type,'revision',coalesce(s.revision,0),'status',coalesce(s.status,'draft'),'consent',coalesce(s.consent,false),'description',coalesce(s.description,''),'area',coalesce(s.area,''),'business_phone',coalesce(s.business_phone,''),'outlet_id',s.outlet_id,'eligible',coalesce(bite_growth_internal.eligible(s),false),'outlets',coalesce((select jsonb_agg(o.restaurant_id order by o.restaurant_id) from public.bite_property_outlets o where o.property_id=p.id),'[]'::jsonb));
end $$;
create function bite_growth_internal.site_manage(p_property uuid,p_action text,p_expected_revision bigint,p_description text,p_area text,p_business_phone text,p_outlet uuid,p_consent boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare u uuid:=auth.uid(); a boolean:=coalesce(public.is_platform_admin(),false); p public.bite_properties%rowtype; s bite_growth_internal.website%rowtype; rev bigint; next_status text;
begin
 if u is null or p_action is null or not ((a and p_action in ('approve','publish','pause')) or (not a and p_action in ('submit','withdraw') and bite_growth_internal.owner_of(p_property,u))) then raise exception 'Access denied' using errcode='42501'; end if;
 select * into p from public.bite_properties where id=p_property for update;
 if not found then raise exception 'Property not found'; end if;
 if not a and not bite_growth_internal.owner_of(p_property,u) then raise exception 'Access denied' using errcode='42501'; end if;
 select * into s from bite_growth_internal.website where property_id=p_property for update;
 -- Revalidate the entry role after waiting on the property/site locks. Hold the
 -- authoritative Admin grant row until commit: deletion must serialize with
 -- this review. A revoked Admin must not fall back to an Owner membership.
 if a then
  perform 1 from public.platform_admins where user_id=u for share;
  if not found or not coalesce(public.is_platform_admin(),false) then raise exception 'Access denied' using errcode='42501'; end if;
 elsif coalesce(public.is_platform_admin(),false) or not bite_growth_internal.owner_of(p_property,u) then
  raise exception 'Access denied' using errcode='42501';
 end if;
 rev:=coalesce(s.revision,0);
 if p_expected_revision is distinct from rev then raise exception 'Refresh review before saving' using errcode='40001'; end if;
 if p_action='submit' then
  if p_consent is distinct from true or p_description is null or p_area is null or p_business_phone is null or length(p_description)>500 or length(p_area)>120 or p_description ~ '[[:cntrl:]]' or p_area ~ '[[:cntrl:]]' or (p_business_phone<>'' and p_business_phone !~ '^\+?[0-9]{10,15}$') then raise exception 'Explicit consent and valid public fields required'; end if;
  if (p.business_type='hotel' and p_outlet is not null) or (p.business_type in ('restaurant','hybrid') and not exists(select 1 from public.bite_property_outlets o where o.property_id=p.id and o.restaurant_id=p_outlet)) then raise exception 'Select an owned linked outlet'; end if;
  insert into bite_growth_internal.website(property_id,submitted_by,name,business_type,description,area,business_phone,outlet_id,consent,status,revision)
  values(p.id,u,p.name,p.business_type,btrim(p_description),btrim(p_area),p_business_phone,p_outlet,true,'pending',rev+1)
  on conflict(property_id) do update set submitted_by=excluded.submitted_by,name=excluded.name,business_type=excluded.business_type,description=excluded.description,area=excluded.area,business_phone=excluded.business_phone,outlet_id=excluded.outlet_id,consent=true,status='pending',revision=excluded.revision,updated_at=now();
 else
  if rev=0 then raise exception 'No website draft'; end if;
  if p_action='withdraw' then next_status:='paused';
  elsif p_action='pause' and s.status in ('pending','approved','published') then next_status:='paused';
  elsif p_action='approve' and s.status='pending' and bite_growth_internal.eligible(s) then next_status:='approved';
  elsif p_action='publish' and s.status='approved' and bite_growth_internal.eligible(s) then next_status:='published';
  else raise exception 'Transition denied or listing ineligible'; end if;
  update bite_growth_internal.website set status=next_status,consent=case when p_action='withdraw' then false else consent end,revision=rev+1,updated_at=now() where property_id=p.id;
 end if;
 insert into public.platform_audit_logs(actor_id,action,entity_type,entity_id,details) values(u,'growth_website_'||p_action,'property',p.id,jsonb_build_object('previous_revision',rev,'new_revision',rev+1));
 return bite_growth_internal.site_status(p.id);
end $$;
create function bite_growth_internal.site_public(p_property uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('property_id',s.property_id,'type',s.business_type,'name',s.name,'description',s.description,'area',s.area,'business_phone',s.business_phone,'outlet_id',s.outlet_id) from bite_growth_internal.website s where s.property_id=p_property and s.status='published' and bite_growth_internal.eligible(s)
$$;
create function bite_growth_internal.site_queue() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not coalesce(public.is_platform_admin(),false) then raise exception 'Access denied' using errcode='42501'; end if;
 return coalesce((select jsonb_agg(to_jsonb(q)) from (select property_id,name,business_type,status,revision from bite_growth_internal.website order by case when status='pending' then 0 else 1 end,updated_at desc limit 50) q),'[]'::jsonb);
end $$;
revoke all on all functions in schema bite_growth_internal from public,anon,authenticated;
grant usage on schema bite_growth_internal to anon,authenticated;
grant execute on function bite_growth_internal.site_public(uuid) to anon,authenticated;
grant execute on function bite_growth_internal.site_status(uuid),bite_growth_internal.site_manage(uuid,text,bigint,text,text,text,uuid,boolean),bite_growth_internal.site_queue() to authenticated;
create function public.bite_growth_site_public_v1(p_property uuid) returns jsonb language sql stable security invoker set search_path='' as $$select bite_growth_internal.site_public(p_property)$$;
create function public.bite_growth_site_status_v1(p_property uuid) returns jsonb language sql stable security invoker set search_path='' as $$select bite_growth_internal.site_status(p_property)$$;
create function public.bite_growth_site_manage_v1(p_property uuid,p_action text,p_expected_revision bigint,p_description text,p_area text,p_business_phone text,p_outlet uuid,p_consent boolean) returns jsonb language sql security invoker set search_path='' as $$select bite_growth_internal.site_manage(p_property,p_action,p_expected_revision,p_description,p_area,p_business_phone,p_outlet,p_consent)$$;
create function public.bite_growth_site_queue_v1() returns jsonb language sql stable security invoker set search_path='' as $$select bite_growth_internal.site_queue()$$;
revoke all on function public.bite_growth_site_public_v1(uuid),public.bite_growth_site_status_v1(uuid),public.bite_growth_site_manage_v1(uuid,text,bigint,text,text,text,uuid,boolean),public.bite_growth_site_queue_v1() from public,anon,authenticated;
grant execute on function public.bite_growth_site_public_v1(uuid) to anon,authenticated;
grant execute on function public.bite_growth_site_status_v1(uuid),public.bite_growth_site_manage_v1(uuid,text,bigint,text,text,text,uuid,boolean),public.bite_growth_site_queue_v1() to authenticated;
commit;
