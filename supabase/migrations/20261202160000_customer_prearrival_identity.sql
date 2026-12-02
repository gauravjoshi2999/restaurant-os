begin;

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

commit;
