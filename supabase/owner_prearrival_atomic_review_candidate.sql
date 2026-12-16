-- Review candidate only. Apply on a disposable native stack first.
-- Production rollout requires recovery PASS and coordinated Owner/API release.
begin;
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
commit;
