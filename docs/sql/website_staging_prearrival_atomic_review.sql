-- Existing bite-partner-staging only. Source lock #5.
-- Exact canonical base c0303f005fe4105f45e2f91930a2a09e7b3bbd6b and reviewed delta 6d506180420269e85d18a9694c12ee7750b3a088, transaction delimiters combined.
BEGIN;

create table private.bite_prearrival_identity (
 request_id uuid not null references private.bite_customer_stay_requests(id) on delete cascade,
 side text not null check (side in ('front','back')),
 document_id uuid not null unique references public.bite_guest_documents(id) on delete cascade,
 submitted_at timestamptz,
 accepted_at timestamptz,
 accepted_by uuid,
 primary key (request_id,side)
);
alter table private.bite_prearrival_identity enable row level security;
revoke all on private.bite_prearrival_identity from public,anon,authenticated;

-- Keep the existing private bucket and per-operation Storage policies.
-- A signed-in customer may only upload the slot issued for their active reservation.
create or replace function private.bite_document_access(p_path text,p_upload boolean default false) returns boolean
language sql stable security definer set search_path='' as $fn$
 select coalesce((
  select case when p_upload then d.status='pending' and d.created_by=(select auth.uid()) and
   (case when i.document_id is null then private.bite_can(d.property_id,'guest_register')
    else i.submitted_at is null and q.customer_id=d.created_by and q.status='confirmed' and
      s.status='reserved' and s.guest_id=d.guest_id and s.property_id=d.property_id and
      (now() at time zone p.timezone)::date<=s.arrival end)
  else d.status in ('ready','pending') and private.bite_can(d.property_id,'guest_register') and
    (i.document_id is null or i.submitted_at is not null or
     storage.allow_any_operation(array['object.delete','object.delete_many']))
  end
  from public.bite_guest_documents d
  left join private.bite_prearrival_identity i on i.document_id=d.id
  left join private.bite_customer_stay_requests q on q.id=i.request_id
  left join public.bite_stays s on s.id=q.stay_id
  left join public.bite_properties p on p.id=s.property_id
  where d.object_path=p_path
 ),false)
$fn$;

create function private.bite_customer_prearrival_identity(
 p_request uuid,p_action text,p_side text,p_mime text,p_bytes integer,p_consent boolean
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid();
 s public.bite_stays;
 d public.bite_guest_documents;
 i private.bite_prearrival_identity;
 copy_id uuid;
 copy_path text;
begin
 if actor is null then raise exception 'Sign in to continue' using errcode='42501'; end if;
 select st.* into s from private.bite_customer_stay_requests q
 join public.bite_stays st on st.id=q.stay_id and st.property_id=q.property_id
 join public.bite_properties p on p.id=st.property_id
 where q.id=p_request and q.customer_id=actor and q.status='confirmed'
   and st.status='reserved' and (now() at time zone p.timezone)::date<=st.arrival
 for update of st;
 if not found then raise exception 'This reservation is unavailable for pre-arrival ID' using errcode='42501'; end if;
 if p_action='status' then
  return coalesce((
   select jsonb_agg(jsonb_build_object('side',x.side,'submitted',x.submitted_at is not null) order by x.side)
   from private.bite_prearrival_identity x join public.bite_guest_documents y on y.id=x.document_id
   where x.request_id=p_request and y.status<>'deleted' and y.guest_id=s.guest_id
  ),'[]'::jsonb);
 end if;
 if p_side is null or p_side not in ('front','back') then raise exception 'Select an ID side' using errcode='22023'; end if;
 perform 1 from public.bite_guests where property_id=s.property_id and id=s.guest_id for update;
 select * into i from private.bite_prearrival_identity where request_id=p_request and side=p_side for update;
 if found then
  select * into strict d from public.bite_guest_documents where id=i.document_id for update;
  if d.status='deleted' then
   delete from private.bite_prearrival_identity where request_id=p_request and side=p_side;
   i:=null;
   d:=null;
  elsif d.guest_id<>s.guest_id or d.created_by<>actor or d.property_id<>s.property_id then
   raise exception 'Booking guest changed. Contact the hotel.' using errcode='42501';
  end if;
 end if;
 if p_action='begin' then
  if i.submitted_at is not null then return jsonb_build_object('submitted',true); end if;
  if p_consent is distinct from true or p_mime not in ('image/jpeg','image/png') or
    p_mime is null or p_bytes is null or p_bytes not between 1 and 4194304 then
   raise exception 'Choose a masked JPEG or PNG up to 4 MB and confirm consent' using errcode='22023';
  end if;
  if i.document_id is null then
   if (select count(*) from public.bite_guest_documents
    where property_id=s.property_id and guest_id=s.guest_id and status<>'deleted')>=5 then
    raise exception 'Guest copy limit reached. Ask reception to review the existing copies.' using errcode='22023';
   end if;
   copy_id:=gen_random_uuid();
   copy_path:=s.property_id::text||'/'||s.guest_id::text||'/'||copy_id::text||
    case when p_mime='image/jpeg' then '.jpg' else '.png' end;
   insert into public.bite_guest_documents(id,property_id,guest_id,kind,mime_type,byte_size,object_path,created_by)
    values(copy_id,s.property_id,s.guest_id,'masked_id',p_mime,p_bytes,copy_path,actor) returning * into d;
   insert into private.bite_prearrival_identity(request_id,side,document_id) values(p_request,p_side,d.id);
   insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
    values(s.property_id,actor,'prearrival_id_consent',d.id,d.id);
  elsif (d.mime_type,d.byte_size) is distinct from (p_mime,p_bytes) then
   raise exception 'Retry the original photo or ask reception to remove the unfinished copy' using errcode='22023';
  end if;
  return jsonb_build_object('submitted',false,'object_path',d.object_path);
 elsif p_action='finish' then
  if i.document_id is null then raise exception 'Upload the photo first' using errcode='22023'; end if;
  if i.submitted_at is null then
   if not exists(select 1 from storage.objects o where o.bucket_id='bite-guest-documents' and o.name=d.object_path
     and o.owner_id=actor::text and o.metadata->>'size'=d.byte_size::text and o.metadata->>'mimetype'=d.mime_type) then
    raise exception 'Could not verify the upload. Retry the same photo.' using errcode='22023';
   end if;
   update private.bite_prearrival_identity set submitted_at=now() where document_id=d.id;
   insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
    values(s.property_id,actor,'prearrival_id_submitted',d.id,d.id);
  end if;
  return jsonb_build_object('submitted',true);
 end if;
 raise exception 'Unknown identity action' using errcode='22023';
end $fn$;

create function private.bite_owner_prearrival_identity(p_property uuid,p_stay uuid,p_accept boolean)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 s public.bite_stays;
 rows jsonb;
begin
 if not private.bite_can(p_property,'guest_register') or not private.bite_staff_can(p_property,'guest_entry')
  or not private.bite_staff_can(p_property,'checkin') then
  raise exception 'Check-in permission required to review pre-arrival ID' using errcode='42501';
 end if;
 select * into s from public.bite_stays where id=p_stay and property_id=p_property and status='reserved' for update;
 if not found then raise exception 'Active reservation required' using errcode='42501'; end if;
 if p_accept then
  perform 1 from public.bite_guests where property_id=p_property and id=s.guest_id for update;
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('side',i.side,'id',d.id,'path',d.object_path,
          'mime_type',d.mime_type,'byte_size',d.byte_size) order by i.side),'[]'::jsonb) into rows
 from private.bite_prearrival_identity i
 join private.bite_customer_stay_requests q on q.id=i.request_id
 join public.bite_guest_documents d on d.id=i.document_id and d.property_id=q.property_id and d.guest_id=s.guest_id
 join storage.objects o on o.bucket_id='bite-guest-documents' and o.name=d.object_path
  and o.owner_id=q.customer_id::text and o.metadata->>'size'=d.byte_size::text and o.metadata->>'mimetype'=d.mime_type
 where q.property_id=p_property and q.stay_id=p_stay and q.status='confirmed' and i.submitted_at is not null
   and d.status in ('pending','ready');
 if jsonb_array_length(rows)<>2 then
  if p_accept then raise exception 'Both submitted ID photos are required' using errcode='22023'; end if;
  return '[]'::jsonb;
 end if;
 if p_accept then
  update public.bite_guest_documents set status='ready',completed_at=now()
   where id in (select (x->>'id')::uuid from jsonb_array_elements(rows) x) and status='pending';
  with accepted as (
   update private.bite_prearrival_identity set accepted_at=now(),accepted_by=auth.uid()
    where document_id in (select (x->>'id')::uuid from jsonb_array_elements(rows) x) and accepted_at is null
    returning document_id
  )
  insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
   select p_property,auth.uid(),'prearrival_id_reviewed',document_id,document_id from accepted;
 end if;
 return rows;
end $fn$;

create function private.bite_prearrival_document_authorized(p_property uuid,p_guest uuid,p_document uuid)
returns boolean language sql stable security definer set search_path='' as $fn$
 select private.bite_can(p_property,'guest_register') and private.bite_staff_can(p_property,'guest_entry')
   and private.bite_staff_can(p_property,'checkin') and exists(
    select 1 from private.bite_prearrival_identity i
    join private.bite_customer_stay_requests q on q.id=i.request_id
    join public.bite_stays s on s.id=q.stay_id and s.property_id=q.property_id
    join public.bite_guest_documents d on d.id=i.document_id and d.guest_id=s.guest_id and d.property_id=s.property_id
    where d.id=p_document and d.property_id=p_property and d.guest_id=p_guest and d.status in ('pending','ready')
      and s.status='reserved' and q.status='confirmed' and i.submitted_at is not null
   )
$fn$;

create or replace function private.bite_guest_document_read(p_property uuid,p_guest uuid,p_document uuid) returns jsonb
language plpgsql security definer set search_path='' as $fn$
declare d public.bite_guest_documents;
begin
 if auth.uid() is null or not private.bite_can(p_property,'guest_register') then
  raise exception 'Guest document access denied' using errcode='42501';
 end if;
 select * into d from public.bite_guest_documents
 where id=p_document and property_id=p_property and guest_id=p_guest
 and (status='ready' or (status='pending' and private.bite_prearrival_document_authorized(p_property,p_guest,p_document)));
 if d.id is null then raise exception 'Retained copy not found' using errcode='P0002'; end if;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
  values(p_property,auth.uid(),'guest_document_download_request',p_document,gen_random_uuid());
 return jsonb_build_object('id',d.id,'kind',d.kind,'mime_type',d.mime_type,'byte_size',d.byte_size,
   'object_path',d.object_path,'prearrival_review',d.status='pending');
end $fn$;

create function public.bite_prearrival_document_authorized(p_property uuid,p_guest uuid,p_document uuid)
returns boolean language sql stable security invoker set search_path=''
 return private.bite_prearrival_document_authorized(p_property,p_guest,p_document);

revoke all on function public.bite_prearrival_document_authorized(uuid,uuid,uuid),
 private.bite_prearrival_document_authorized(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bite_prearrival_document_authorized(uuid,uuid,uuid),
 private.bite_prearrival_document_authorized(uuid,uuid,uuid) to authenticated;

create function public.bite_customer_prearrival_identity(
 p_request uuid,p_action text,p_side text default null,p_mime text default null,
 p_bytes integer default null,p_consent boolean default false
) returns jsonb language sql security invoker set search_path=''
 return private.bite_customer_prearrival_identity(p_request,p_action,p_side,p_mime,p_bytes,p_consent);

create function public.bite_owner_prearrival_identity(p_property uuid,p_stay uuid,p_accept boolean default false)
returns jsonb language sql security invoker set search_path=''
 return private.bite_owner_prearrival_identity(p_property,p_stay,p_accept);

revoke all on function
 public.bite_customer_prearrival_identity(uuid,text,text,text,integer,boolean),
 private.bite_customer_prearrival_identity(uuid,text,text,text,integer,boolean),
 public.bite_owner_prearrival_identity(uuid,uuid,boolean),
 private.bite_owner_prearrival_identity(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function
 public.bite_customer_prearrival_identity(uuid,text,text,text,integer,boolean),
 private.bite_customer_prearrival_identity(uuid,text,text,text,integer,boolean),
 public.bite_owner_prearrival_identity(uuid,uuid,boolean),
 private.bite_owner_prearrival_identity(uuid,uuid,boolean) to authenticated;


-- Review candidate only. Apply on a disposable native stack first.
-- Production rollout requires recovery PASS and coordinated Owner/API release.

do $patch$
declare
 target regprocedure:=to_regprocedure('private.bite_owner_prearrival_identity(uuid,uuid,boolean)');
 original text;
 anchor constant text:='select * into s from public.bite_stays where id=p_stay and property_id=p_property and status=''reserved'' for update;';
 guard_text constant text:='if p_accept is distinct from false then raise exception ''Review the exact submitted ID pair before accepting'' using errcode=''22023''; end if;';
begin
 if target is null then raise exception 'Reviewed legacy pre-arrival function missing'; end if;
 original:=pg_get_functiondef(target);
 if array_length(string_to_array(original,anchor),1) is distinct from 2 or strpos(original,guard_text)>0 then
  raise exception 'Reviewed pre-arrival source changed; inspect before applying';
 end if;
 execute replace(original,anchor,guard_text||E'\n '||anchor);
 if strpos(pg_get_functiondef(target),guard_text)=0 then
  raise exception 'Legacy acceptance guard was not installed';
 end if;
end
$patch$;

create function private.bite_owner_prearrival_review_v1(
 p_property uuid,p_stay uuid,p_expected_front uuid,p_expected_back uuid
) returns jsonb language plpgsql security definer set search_path='' as $fn$
declare
 actor uuid:=auth.uid();
 s public.bite_stays;
 reviewed jsonb;
begin
 if actor is null or not private.bite_can(p_property,'guest_register')
  or not private.bite_staff_can(p_property,'guest_entry')
  or not private.bite_staff_can(p_property,'checkin') then
  raise exception 'Check-in permission required to review pre-arrival ID' using errcode='42501';
 end if;
 if p_expected_front is null or p_expected_back is null or p_expected_front=p_expected_back then
  raise exception 'Review both distinct submitted ID copies' using errcode='22023';
 end if;
 -- Match the existing submission and retained-copy locking order. Lock
 -- canonical joined rows, including Storage metadata, before any writes.
 select * into s from public.bite_stays
 where id=p_stay and property_id=p_property and status='reserved' for update;
 if not found then raise exception 'Active reservation required' using errcode='42501'; end if;
 perform 1 from public.bite_guests where property_id=p_property and id=s.guest_id for update;
 if not found then raise exception 'Booking guest unavailable' using errcode='42501'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('side',locked.side,'id',locked.id,'path',locked.object_path,
    'mime_type',locked.mime_type,'byte_size',locked.byte_size) order by locked.side,locked.id),'[]'::jsonb)
 into reviewed
 from (
  select i.side,d.id,d.object_path,d.mime_type,d.byte_size
  from private.bite_prearrival_identity i
  join private.bite_customer_stay_requests q on q.id=i.request_id
  join public.bite_guest_documents d on d.id=i.document_id and d.property_id=q.property_id
    and d.guest_id=s.guest_id and d.created_by=q.customer_id
  join storage.objects o on o.bucket_id='bite-guest-documents' and o.name=d.object_path
    and o.owner_id=q.customer_id::text and o.metadata->>'size'=d.byte_size::text
    and o.metadata->>'mimetype'=d.mime_type
  where q.property_id=p_property and q.stay_id=p_stay and q.status='confirmed'
    and i.submitted_at is not null and d.status in ('pending','ready')
  order by i.side,d.id
  for update of q,i,d,o
 ) locked;
 if jsonb_array_length(reviewed)<>2
  or not exists(select 1 from jsonb_array_elements(reviewed) x where x->>'side'='front' and x->>'id'=p_expected_front::text)
  or not exists(select 1 from jsonb_array_elements(reviewed) x where x->>'side'='back' and x->>'id'=p_expected_back::text) then
  raise exception 'Submitted ID pair changed; review both photos again' using errcode='40001';
 end if;
 if not private.bite_can(p_property,'guest_register')
  or not private.bite_staff_can(p_property,'guest_entry')
  or not private.bite_staff_can(p_property,'checkin') then
  raise exception 'Check-in permission required to review pre-arrival ID' using errcode='42501';
 end if;
 update public.bite_guest_documents set status='ready',completed_at=now()
 where id in (p_expected_front,p_expected_back) and property_id=p_property
   and guest_id=s.guest_id and status='pending';
 with accepted as (
  update private.bite_prearrival_identity set accepted_at=now(),accepted_by=actor
  where document_id in (p_expected_front,p_expected_back) and accepted_at is null
  returning document_id
 )
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
 select p_property,actor,'prearrival_id_reviewed',document_id,document_id from accepted;
 return reviewed;
end
$fn$;

create function public.bite_owner_prearrival_review_v1(
 p_property uuid,p_stay uuid,p_expected_front uuid,p_expected_back uuid
) returns jsonb language sql security invoker set search_path=''
 return private.bite_owner_prearrival_review_v1(p_property,p_stay,p_expected_front,p_expected_back);

revoke all on function public.bite_owner_prearrival_review_v1(uuid,uuid,uuid,uuid),
 private.bite_owner_prearrival_review_v1(uuid,uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bite_owner_prearrival_review_v1(uuid,uuid,uuid,uuid),
 private.bite_owner_prearrival_review_v1(uuid,uuid,uuid,uuid) to authenticated;


-- Staging-only scope: the canonical private schema stays inaccessible to
-- browser roles. No role enrollment, publication or payment is authorized.
CREATE FUNCTION bite_partner_stage_private.website_prearrival_customer_scope(p_request uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $s$
 SELECT coalesce(bite_partner_stage_private.website_secondary_role('customer'),false)
 AND EXISTS(SELECT 1 FROM private.bite_customer_stay_requests q
 JOIN public.bite_properties p ON p.id=q.property_id
 JOIN public.bite_businesses b ON b.id=p.business_id
 JOIN bite_partner_stage_private.website_owner_identity i ON i.user_id=b.owner_id
 WHERE q.id=p_request AND q.customer_id=auth.uid() AND q.status='confirmed'
 AND p.business_type='hotel' AND NOT EXISTS(SELECT 1 FROM public.bite_property_outlets o WHERE o.property_id=p.id))
$s$;
CREATE FUNCTION bite_partner_stage_private.website_prearrival_customer(p_request uuid,p_action text,p_side text,p_mime text,p_bytes integer,p_consent boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 IF NOT coalesce(bite_partner_stage_private.website_prearrival_customer_scope(p_request),false) THEN
  RAISE EXCEPTION 'Separate authorized staging Customer and confirmed reservation required' USING errcode='42501';
 END IF;
 RETURN private.bite_customer_prearrival_identity(p_request,p_action,p_side,p_mime,p_bytes,p_consent);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_prearrival_owner(p_property uuid,p_stay uuid,p_accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 RETURN private.bite_owner_prearrival_identity(p_property,p_stay,p_accept);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_prearrival_review(p_property uuid,p_stay uuid,p_expected_front uuid,p_expected_back uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 RETURN private.bite_owner_prearrival_review_v1(p_property,p_stay,p_expected_front,p_expected_back);
END $s$;
CREATE FUNCTION bite_partner_stage_private.website_prearrival_copy(p_property uuid,p_guest uuid,p_document uuid)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
BEGIN
 BEGIN PERFORM bite_partner_stage_private.website_booking_scope(p_property);
 EXCEPTION WHEN insufficient_privilege THEN RETURN false; END;
 RETURN coalesce(private.bite_prearrival_document_authorized(p_property,p_guest,p_document),false);
END $s$;
-- Preserve existing Owner Storage scope; add only the canonical upload slot
-- for a separately mapped confirmed Customer. Existing operation-aware
-- restrictive Storage policies remain unchanged (no download/list/replace).
CREATE OR REPLACE FUNCTION bite_partner_stage_private.website_document_storage_access(p_path text,p_upload boolean)
RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $s$
DECLARE prop uuid; request_id uuid;
BEGIN
 IF auth.uid() IS NULL THEN RETURN false; END IF;
 SELECT d.property_id,i.request_id INTO prop,request_id
 FROM public.bite_guest_documents d LEFT JOIN private.bite_prearrival_identity i ON i.document_id=d.id
 WHERE d.object_path=p_path;
 IF prop IS NULL THEN RETURN false; END IF;
 IF p_upload IS TRUE AND request_id IS NOT NULL AND coalesce(bite_partner_stage_private.website_prearrival_customer_scope(request_id),false) THEN
  RETURN coalesce(private.bite_document_access(p_path,true),false);
 END IF;
 BEGIN PERFORM bite_partner_stage_private.website_booking_scope(prop);
 EXCEPTION WHEN insufficient_privilege THEN RETURN false; END;
 RETURN coalesce(private.bite_document_access(p_path,p_upload),false);
END $s$;
CREATE OR REPLACE FUNCTION public.bite_customer_prearrival_identity(p_request uuid,p_action text,p_side text DEFAULT NULL,p_mime text DEFAULT NULL,p_bytes integer DEFAULT NULL,p_consent boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_prearrival_customer(p_request,p_action,p_side,p_mime,p_bytes,p_consent) $s$;
CREATE OR REPLACE FUNCTION public.bite_owner_prearrival_identity(p_property uuid,p_stay uuid,p_accept boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_prearrival_owner(p_property,p_stay,p_accept) $s$;
CREATE OR REPLACE FUNCTION public.bite_owner_prearrival_review_v1(p_property uuid,p_stay uuid,p_expected_front uuid,p_expected_back uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_prearrival_review(p_property,p_stay,p_expected_front,p_expected_back) $s$;
CREATE OR REPLACE FUNCTION public.bite_prearrival_document_authorized(p_property uuid,p_guest uuid,p_document uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path='' AS $s$ SELECT bite_partner_stage_private.website_prearrival_copy(p_property,p_guest,p_document) $s$;
REVOKE ALL ON TABLE private.bite_prearrival_identity FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION private.bite_customer_prearrival_identity(uuid,text,text,text,integer,boolean),private.bite_owner_prearrival_identity(uuid,uuid,boolean),private.bite_owner_prearrival_review_v1(uuid,uuid,uuid,uuid),private.bite_prearrival_document_authorized(uuid,uuid,uuid),bite_partner_stage_private.website_prearrival_customer_scope(uuid)
FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION bite_partner_stage_private.website_prearrival_customer(uuid,text,text,text,integer,boolean),bite_partner_stage_private.website_prearrival_owner(uuid,uuid,boolean),bite_partner_stage_private.website_prearrival_review(uuid,uuid,uuid,uuid),bite_partner_stage_private.website_prearrival_copy(uuid,uuid,uuid),bite_partner_stage_private.website_document_storage_access(text,boolean),
 public.bite_customer_prearrival_identity(uuid,text,text,text,integer,boolean),public.bite_owner_prearrival_identity(uuid,uuid,boolean),public.bite_owner_prearrival_review_v1(uuid,uuid,uuid,uuid),public.bite_prearrival_document_authorized(uuid,uuid,uuid)
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.website_prearrival_customer(uuid,text,text,text,integer,boolean),bite_partner_stage_private.website_prearrival_owner(uuid,uuid,boolean),bite_partner_stage_private.website_prearrival_review(uuid,uuid,uuid,uuid),bite_partner_stage_private.website_prearrival_copy(uuid,uuid,uuid),bite_partner_stage_private.website_document_storage_access(text,boolean),
 public.bite_customer_prearrival_identity(uuid,text,text,text,integer,boolean),public.bite_owner_prearrival_identity(uuid,uuid,boolean),public.bite_owner_prearrival_review_v1(uuid,uuid,uuid,uuid),public.bite_prearrival_document_authorized(uuid,uuid,uuid)
TO authenticated;
-- Deployment postconditions only: no fixture data or synthetic transactions.
DO $post$
DECLARE r text; f text;
BEGIN
 IF EXISTS(SELECT 1 FROM private.bite_prearrival_identity)
 OR NOT (SELECT relrowsecurity FROM pg_class WHERE oid='private.bite_prearrival_identity'::regclass)
 OR (SELECT count(*) FROM pg_constraint WHERE conrelid='private.bite_prearrival_identity'::regclass AND contype='f' AND convalidated)<>2
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM private.bite_customer_stay_requests)
 OR EXISTS(SELECT 1 FROM public.bite_guest_documents)
 OR EXISTS(SELECT 1 FROM storage.objects)
 OR EXISTS(SELECT 1 FROM bite_partner_stage_private.website_secondary_identity)
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR has_schema_privilege('authenticated','private','USAGE')
 OR (SELECT count(*) FROM pg_policies WHERE schemaname='storage' AND tablename='objects')<>8
 OR strpos(pg_get_functiondef('private.bite_owner_prearrival_identity(uuid,uuid,boolean)'::regprocedure),'Review the exact submitted ID pair before accepting')=0 THEN
  RAISE EXCEPTION 'Unexpected staged prearrival postcondition';
 END IF;
 FOREACH r IN ARRAY ARRAY['anon','authenticated','service_role'] LOOP
  IF has_table_privilege(r,'private.bite_prearrival_identity','SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
  OR has_any_column_privilege(r,'private.bite_prearrival_identity','SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unexpected prearrival relation privilege'; END IF;
  FOREACH f IN ARRAY ARRAY['private.bite_customer_prearrival_identity(uuid,text,text,text,integer,boolean)','private.bite_owner_prearrival_identity(uuid,uuid,boolean)','private.bite_owner_prearrival_review_v1(uuid,uuid,uuid,uuid)','private.bite_prearrival_document_authorized(uuid,uuid,uuid)','bite_partner_stage_private.website_prearrival_customer_scope(uuid)'] LOOP
   IF has_function_privilege(r,f,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected private prearrival execute privilege'; END IF;
  END LOOP;
  FOREACH f IN ARRAY ARRAY['public.bite_customer_prearrival_identity(uuid,text,text,text,integer,boolean)','public.bite_owner_prearrival_identity(uuid,uuid,boolean)','public.bite_owner_prearrival_review_v1(uuid,uuid,uuid,uuid)','public.bite_prearrival_document_authorized(uuid,uuid,uuid)'] LOOP
   IF (SELECT prosecdef FROM pg_proc WHERE oid=f::regprocedure) OR has_function_privilege(r,f,'EXECUTE') IS DISTINCT FROM (r='authenticated') THEN RAISE EXCEPTION 'Unexpected prearrival API privilege'; END IF;
  END LOOP;
 END LOOP;
END $post$;
NOTIFY pgrst,'reload schema';
COMMIT;
