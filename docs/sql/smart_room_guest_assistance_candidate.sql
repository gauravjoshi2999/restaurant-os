-- STAGING ONLY: complimentary guest assistance uses the existing service-task
-- identity. It never calls POS, creates folio entries, payments or stock.
begin;
alter table public.bite_service_tasks drop constraint if exists bite_service_tasks_kind_check;
alter table public.bite_service_tasks add constraint bite_service_tasks_kind_check check(kind in('cleaning','room_service','guest_assistance'));
create table if not exists private.bite_guest_assistance_requests(
 task_id uuid primary key references public.bite_service_tasks(id),
 property_id uuid not null,stay_id uuid not null,room_id uuid not null,
 request_key uuid not null,service text not null check(service in('water','assistance','housekeeping','checkout')),
 phase text not null default 'requested' check(phase in('requested','in_progress','completed','cancelled')),
 assignee uuid references auth.users(id),note text not null check(length(note)<=250),resolution text,
 created_at timestamptz not null default now(),unique(stay_id,request_key),
 foreign key(property_id,stay_id) references public.bite_stays(property_id,id),
 foreign key(property_id,room_id) references public.bite_rooms(property_id,id)
);
alter table private.bite_guest_assistance_requests enable row level security;
revoke all on private.bite_guest_assistance_requests from public,anon,authenticated;

create or replace function private.bite_guest_assistance_staff_allowed_v1(p_property uuid,p_service text)
returns boolean language plpgsql stable security definer set search_path='' as $fn$
declare r text:=private.bite_property_role(p_property);
begin
 if auth.uid() is null or r is null or not private.bite_can(p_property,'hotel_rooms') then return false;end if;
 if p_service='checkout' then return r in('owner','manager','receptionist') and private.bite_can(p_property,'folios') and private.bite_staff_can(p_property,'checkout');end if;
 if p_service='housekeeping' then return r in('owner','manager','housekeeping') and private.bite_can(p_property,'housekeeping') and private.bite_staff_can(p_property,'housekeeping_work');end if;
 if p_service not in('water','assistance') then return false;end if;
 return (r in('owner','manager','receptionist') and (private.bite_staff_can(p_property,'checkin') or private.bite_staff_can(p_property,'stay_manage') or private.bite_staff_can(p_property,'guest_entry')))
  or (r='housekeeping' and private.bite_can(p_property,'housekeeping') and private.bite_staff_can(p_property,'housekeeping_work'));
end $fn$;
create or replace function private.bite_guest_assistance_result_v1(p_task uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select jsonb_build_object('id',q.task_id,'service',q.service,'status',q.phase,'note',q.note,
 'resolution',q.resolution,'posted',false,'created_at',q.created_at,
 'overdue',q.phase in('requested','in_progress') and q.created_at<now()-interval '15 minutes')
 from private.bite_guest_assistance_requests q where q.task_id=p_task
$fn$;

-- Called only by a token-authorized or staff-authorized entry point. Both
-- paths share request identity and the same property lock/canonical queue.
create or replace function private.bite_guest_assistance_create_v1(p_property uuid,p_stay uuid,p_request uuid,p_service text,p_note text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare p public.bite_properties;s public.bite_stays;old_req private.bite_guest_assistance_requests;tid uuid:=gen_random_uuid();note_value text:=btrim(coalesce(p_note,''));
begin
 if p_request is null or p_service is null or p_service not in('water','assistance','housekeeping','checkout') or length(note_value)>250 then raise exception 'Invalid guest service request' using errcode='22023';end if;
 select * into p from public.bite_properties where id=p_property for update;
 if not found or p.business_type not in('hotel','hybrid') or not 'hotel_rooms'=any(p.capabilities) then raise exception 'Guest service unavailable' using errcode='42501';end if;
 select * into s from public.bite_stays where id=p_stay and property_id=p_property and status='in_house' for update;
 if not found or not exists(select 1 from public.bite_folios where property_id=p_property and stay_id=p_stay and status='open') then raise exception 'Active stay required' using errcode='42501';end if;
 select * into old_req from private.bite_guest_assistance_requests where stay_id=p_stay and request_key=p_request;
 if found then
  if old_req.service<>p_service or old_req.note<>note_value then raise exception 'Request key reused with different details' using errcode='23505';end if;
  return private.bite_guest_assistance_result_v1(old_req.task_id);
 end if;
 if p_service='housekeeping' and (not 'housekeeping'=any(p.capabilities) or not coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p_property),false)) then raise exception 'Housekeeping service disabled' using errcode='42501';end if;
 if (select count(*) from private.bite_guest_assistance_requests where stay_id=p_stay and phase in('requested','in_progress'))>=10 then raise exception 'Review outstanding service requests with reception first';end if;
 insert into public.bite_service_tasks(id,property_id,kind,room_id,stay_id,status,note,created_by,owner_title)
 values(tid,p_property,'guest_assistance',s.room_id,s.id,'requested',note_value,p_actor,'Guest '||p_service||' request');
 insert into private.bite_guest_assistance_requests(task_id,property_id,stay_id,room_id,request_key,service,note)
 values(tid,p_property,p_stay,s.room_id,p_request,p_service,note_value);
 return private.bite_guest_assistance_result_v1(tid);
end $fn$;
create or replace function private.bite_guest_assistance_submit_v1(p_token text,p_request uuid,p_service text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_guest_food_lock_v1(p_token);
 return private.bite_guest_assistance_create_v1(g.property_id,g.stay_id,p_request,p_service,p_note,null);
end $fn$;
create or replace function private.bite_guest_assistance_manual_v1(p_property uuid,p_stay uuid,p_request uuid,p_service text,p_note text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
begin
 perform 1 from public.bite_properties where id=p_property for update;
 if auth.uid() is null or private.bite_property_role(p_property) not in('owner','manager','receptionist') or not private.bite_can(p_property,'hotel_rooms')
 or not (private.bite_staff_can(p_property,'checkin') or private.bite_staff_can(p_property,'stay_manage') or private.bite_staff_can(p_property,'guest_entry')) then raise exception 'Reception permission required' using errcode='42501';end if;
 return private.bite_guest_assistance_create_v1(p_property,p_stay,p_request,p_service,p_note,auth.uid());
end $fn$;
create or replace function private.bite_guest_assistance_list_v1(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 return (select coalesce(jsonb_agg(row_data order by created_at desc),'[]'::jsonb) from(
 select private.bite_guest_assistance_result_v1(q.task_id)||jsonb_build_object('request_key',q.request_key) row_data,q.created_at
 from private.bite_guest_assistance_requests q where q.property_id=g.property_id and q.stay_id=g.stay_id order by q.created_at desc,q.task_id limit 100) z);
end $fn$;

create or replace function private.bite_guest_assistance_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare q private.bite_guest_assistance_requests;
begin
 select * into q from private.bite_guest_assistance_requests where task_id=old.id;
 if not found then return new;end if;
 if new.kind<>'guest_assistance' or new.property_id is distinct from old.property_id or new.stay_id is distinct from old.stay_id
 or new.room_id is distinct from old.room_id or new.order_id is not null or new.status is distinct from q.phase or new.assigned_to is distinct from q.assignee then
  raise exception 'Use the complimentary guest-service action' using errcode='42501';end if;
 return new;
end $fn$;
drop trigger if exists bite_guest_assistance_guard_v1 on public.bite_service_tasks;
create trigger bite_guest_assistance_guard_v1 before update on public.bite_service_tasks for each row execute function private.bite_guest_assistance_guard_v1();

create or replace function private.bite_guest_assistance_staff_v1(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare q private.bite_guest_assistance_requests;phase_next text;actor uuid:=auth.uid();r text;
begin
 perform 1 from public.bite_properties where id=p_property for update;
 select * into q from private.bite_guest_assistance_requests where property_id=p_property and task_id=p_task for update;
 if not found or not private.bite_guest_assistance_staff_allowed_v1(p_property,q.service) then raise exception 'Guest service permission required' using errcode='42501';end if;
 r:=private.bite_property_role(p_property);
 if q.assignee is not null and q.assignee<>actor and r not in('owner','manager') then raise exception 'Task belongs to another staff member' using errcode='42501';end if;
 phase_next:=case p_action when 'accept' then 'in_progress' when 'complete' then 'completed' when 'reject' then 'cancelled' end;
 if phase_next is null then raise exception 'Unknown guest service action';end if;
 if q.phase=phase_next then return private.bite_guest_assistance_result_v1(q.task_id);end if;
 if q.phase is distinct from p_expected or q.phase not in('requested','in_progress') then raise exception 'Request changed; reload current status' using errcode='40001';end if;
 if not ((p_action='accept' and q.phase='requested') or (p_action='complete' and q.phase='in_progress' and q.service<>'checkout') or p_action='reject') then
  raise exception 'Checkout request requires actual reception checkout; invalid service transition';end if;
 if p_action='reject' and length(btrim(coalesce(p_reason,''))) not between 3 and 250 then raise exception 'Enter a rejection reason';end if;
 update private.bite_guest_assistance_requests set phase=phase_next,assignee=coalesce(q.assignee,actor),
 resolution=case when p_action='reject' then btrim(p_reason) else null end where task_id=q.task_id;
 update public.bite_service_tasks set status=phase_next,assigned_to=coalesce(q.assignee,actor),updated_at=clock_timestamp() where id=q.task_id;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,actor,'guest_service_'||p_action,q.task_id,gen_random_uuid());
 return private.bite_guest_assistance_result_v1(q.task_id);
end $fn$;
create or replace function private.bite_guest_assistance_queue_v1(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not private.bite_can(p_property,'hotel_rooms') then raise exception 'Guest service permission required' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(row_data order by created_at),'[]'::jsonb) from(
 select private.bite_guest_assistance_result_v1(q.task_id)||jsonb_build_object('room_number',r.number,'assigned_to',q.assignee,'stay_id',case when q.service='checkout' then q.stay_id else null end) row_data,q.created_at
 from private.bite_guest_assistance_requests q join public.bite_rooms r on r.id=q.room_id and r.property_id=q.property_id
 where q.property_id=p_property and q.phase in('requested','in_progress') and private.bite_guest_assistance_staff_allowed_v1(p_property,q.service)
 and (q.assignee is null or q.assignee=auth.uid() or private.bite_property_role(p_property) in('owner','manager'))
 order by q.created_at limit 100) z);
end $fn$;

-- Free requests cannot keep a room occupied or close a folio. On actual
-- checkout, resolve checkout assistance; other outstanding requests end.
-- On transfer, close requests for the old room, never silently move them.
create or replace function private.bite_guest_assistance_close_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare q private.bite_guest_assistance_requests;next_phase text;
begin
 if new.room_id is not distinct from old.room_id and new.status='in_house' then return new;end if;
 for q in select * from private.bite_guest_assistance_requests where stay_id=old.id and phase in('requested','in_progress') for update loop
  next_phase:=case when new.status='checked_out' and q.service='checkout' then 'completed' else 'cancelled' end;
  update private.bite_guest_assistance_requests set phase=next_phase,resolution=case when next_phase='completed' then 'Reception completed checkout' else 'Stay or room changed' end where task_id=q.task_id;
  update public.bite_service_tasks set status=next_phase,updated_at=clock_timestamp() where id=q.task_id;
 end loop;
 return new;
end $fn$;
drop trigger if exists bite_guest_assistance_close_v1 on public.bite_stays;
create trigger bite_guest_assistance_close_v1 after update of room_id,status on public.bite_stays for each row execute function private.bite_guest_assistance_close_v1();

create or replace function public.bite_guest_assistance_submit_v1(p_token text,p_request uuid,p_service text,p_note text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_assistance_submit_v1(p_token,p_request,p_service,p_note)$$;
create or replace function public.bite_guest_assistance_manual_v1(p_property uuid,p_stay uuid,p_request uuid,p_service text,p_note text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_assistance_manual_v1(p_property,p_stay,p_request,p_service,p_note)$$;
create or replace function public.bite_guest_assistance_list_v1(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_assistance_list_v1(p_token)$$;
create or replace function public.bite_guest_assistance_staff_v1(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_assistance_staff_v1(p_property,p_task,p_action,p_expected,p_reason)$$;
create or replace function public.bite_guest_assistance_queue_v1(p_property uuid)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_assistance_queue_v1(p_property)$$;
revoke all on function private.bite_guest_assistance_staff_allowed_v1(uuid,text),private.bite_guest_assistance_result_v1(uuid),private.bite_guest_assistance_create_v1(uuid,uuid,uuid,text,text,uuid),private.bite_guest_assistance_submit_v1(text,uuid,text,text),private.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text),private.bite_guest_assistance_list_v1(text),private.bite_guest_assistance_staff_v1(uuid,uuid,text,text,text),private.bite_guest_assistance_queue_v1(uuid),private.bite_guest_assistance_guard_v1(),private.bite_guest_assistance_close_v1() from public,anon,authenticated;
revoke all on function public.bite_guest_assistance_submit_v1(text,uuid,text,text),public.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text),public.bite_guest_assistance_list_v1(text),public.bite_guest_assistance_staff_v1(uuid,uuid,text,text,text),public.bite_guest_assistance_queue_v1(uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_assistance_submit_v1(text,uuid,text,text),public.bite_guest_assistance_list_v1(text) to anon,authenticated;
grant execute on function public.bite_guest_assistance_manual_v1(uuid,uuid,uuid,text,text),public.bite_guest_assistance_staff_v1(uuid,uuid,text,text,text),public.bite_guest_assistance_queue_v1(uuid) to authenticated;
-- Explicit pre-accept assignment by an authorized manager/owner.
create or replace function private.bite_guest_assistance_assign_v1(p_property uuid,p_task uuid,p_target uuid,p_expected text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare q private.bite_guest_assistance_requests;role_name text;actor uuid:=auth.uid();
begin
 perform 1 from public.bite_properties where id=p_property for update;
 role_name:=private.bite_property_role(p_property);
 if actor is null or role_name is null or role_name not in('owner','manager') then raise exception 'Guest service assignment denied' using errcode='42501';end if;
 select * into q from private.bite_guest_assistance_requests where property_id=p_property and task_id=p_task for update;
 if not found or not private.bite_guest_assistance_staff_allowed_v1(p_property,q.service) or q.service='checkout' then raise exception 'Guest service assignment denied' using errcode='42501';end if;
 if q.phase<>'requested' or p_expected is distinct from 'requested' then raise exception 'Request changed; reload current status' using errcode='40001';end if;
 if not exists(select 1 from public.bite_property_members m
 join public.bite_properties p on p.id=m.property_id
 left join public.bite_property_staff_permissions sp on sp.property_id=m.property_id and sp.user_id=m.user_id
 where m.property_id=p_property and m.user_id=p_target and m.active and m.role='housekeeping'
 and array['hotel_rooms','housekeeping']::text[] <@ p.capabilities
 and array['hotel_rooms','housekeeping','housekeeping_work']::text[] <@ coalesce(sp.permissions,private.bite_staff_defaults(m.role))) then
  raise exception 'Selected staff cannot handle this service' using errcode='42501';end if;
 if q.assignee=p_target then return private.bite_guest_assistance_result_v1(q.task_id);end if;
 update private.bite_guest_assistance_requests set assignee=p_target where task_id=q.task_id;
 update public.bite_service_tasks set assigned_to=p_target,updated_at=clock_timestamp() where id=q.task_id;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,actor,'guest_service_assign',q.task_id,gen_random_uuid());
 return private.bite_guest_assistance_result_v1(q.task_id);
end $fn$;
create or replace function public.bite_guest_assistance_assign_v1(p_property uuid,p_task uuid,p_target uuid,p_expected text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_assistance_assign_v1(p_property,p_task,p_target,p_expected)$$;
revoke all on function private.bite_guest_assistance_assign_v1(uuid,uuid,uuid,text),public.bite_guest_assistance_assign_v1(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.bite_guest_assistance_assign_v1(uuid,uuid,uuid,text) to authenticated;
-- Bounded service inbox for authorized staff. Private data and guest token never included.
create or replace function public.bite_guest_service_inbox_v1(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare food jsonb:='[]';free jsonb:='[]';
begin
 if auth.uid() is null or not private.bite_can(p_property,'hotel_rooms') then raise exception 'Guest service permission required' using errcode='42501';end if;
 if private.bite_can(p_property,'room_service') and private.bite_staff_can(p_property,'room_service_work') then food:=private.bite_guest_food_queue_v1(p_property);end if;
 free:=private.bite_guest_assistance_queue_v1(p_property);
 return jsonb_build_object('food',food,'assistance',free);
end $fn$;
revoke all on function public.bite_guest_service_inbox_v1(uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_service_inbox_v1(uuid) to authenticated;
-- Preserve the active workspace contract in both supported installation orders.
-- Only extend a known invoker body. Never drop the named-receipt capability.
do $workspace$
declare
 target constant regprocedure := 'public.bite_owner_pro_hotel_workspace(uuid)'::regprocedure;
 base_body constant text := 'select private.bite_owner_pro_hotel_workspace(p_property)';
 named_body constant text := base_body || $named$ || jsonb_build_object('named_checkin_receipts',true)$named$;
 addition constant text := $inbox$ ||
 case when private.bite_can(p_property,'hotel_rooms') then jsonb_build_object('guest_service_inbox',public.bite_guest_service_inbox_v1(p_property)) else '{}'::jsonb end$inbox$;
 source_body text;
 original text;
 revised text;
begin
 select btrim(p.prosrc),pg_get_functiondef(p.oid) into strict source_body,original
 from pg_proc p join pg_language l on l.oid=p.prolang
 where p.oid=target and l.lanname='sql' and not p.prosecdef and p.prorettype='jsonb'::regtype;
 if source_body not in (base_body,named_body)
    or array_length(string_to_array(original,source_body),1) is distinct from 2
    or has_function_privilege('anon',target,'execute')
    or not has_function_privilege('authenticated',target,'execute') then
  raise exception 'Unrecognized hotel workspace contract';
 end if;
 revised:=replace(original,source_body,source_body || addition);
 execute revised;
 if pg_get_functiondef(target) is distinct from revised then
  raise exception 'Hotel workspace extension did not match review';
 end if;
end $workspace$;
commit;
