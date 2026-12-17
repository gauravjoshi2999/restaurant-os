-- STAGING ONLY. Depends on smart_room_active_stay_candidate.sql.
-- Existing service_tasks row is the durable pending request, not a sale.
-- Use the canonical room POS engine only at explicit fulfillment.
begin;
create table if not exists private.bite_guest_food_requests(
 task_id uuid primary key references public.bite_service_tasks(id),
 property_id uuid not null,stay_id uuid not null,room_id uuid not null,
 restaurant_id uuid not null references public.restaurants(id),
 request_key uuid not null,issue_key uuid not null unique default gen_random_uuid(),
 recorded_by uuid references auth.users(id),
 lines jsonb not null,quote jsonb not null,quote_token text not null,
 phase text not null default 'requested' check(phase in('requested','in_progress','ready','completed','cancelled')),
 assignee uuid references auth.users(id),order_id uuid unique references public.orders(id),
 rejection_reason text,created_at timestamptz not null default now(),
 unique(stay_id,request_key),
 foreign key(property_id,stay_id) references public.bite_stays(property_id,id),
 foreign key(property_id,room_id) references public.bite_rooms(property_id,id),
 check((phase='completed')=(order_id is not null))
);
alter table private.bite_guest_food_requests enable row level security;
revoke all on private.bite_guest_food_requests from public,anon,authenticated;

-- Shared property lock serializes request, canonical checkout and room move.
create or replace function private.bite_guest_food_lock_v1(p_token text)
returns private.bite_room_guest_sessions language plpgsql security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 perform 1 from public.bite_properties where id=g.property_id for update;
 g:=private.bite_room_guest_assert_v1(p_token);
 return g;
end $fn$;
create or replace function private.bite_guest_food_result_v1(p_task uuid)
returns jsonb language sql stable security definer set search_path='' as $fn$
 select jsonb_build_object('id',t.id,'status',t.status,'items',g.quote->'lines',
 'quoted_total',g.quote->'food_subtotal','posted',g.order_id is not null and t.status='completed',
 'reason',g.rejection_reason,'created_at',g.created_at)
 from private.bite_guest_food_requests g join public.bite_service_tasks t on t.id=g.task_id where t.id=p_task
$fn$;

create or replace function private.bite_guest_food_create_v1(p_property uuid,p_stay uuid,p_room uuid,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare prior private.bite_guest_food_requests;q jsonb;tid uuid:=gen_random_uuid();
begin
 if p_request is null then raise exception 'Request key required' using errcode='22023';end if;
 select * into prior from private.bite_guest_food_requests where stay_id=p_stay and request_key=p_request;
 if found then
  if prior.recorded_by is distinct from p_actor or prior.restaurant_id is distinct from p_restaurant or prior.lines is distinct from p_lines or prior.quote_token is distinct from p_quote_token then
   raise exception 'Request key reused with different details' using errcode='23505';end if;
  return private.bite_guest_food_result_v1(prior.task_id);
 end if;
 if (select count(*) from private.bite_guest_food_requests where stay_id=p_stay and phase in('requested','in_progress','ready'))>=10 then
  raise exception 'Review outstanding requests with reception first' using errcode='22023';end if;
 -- Verify own-outlet scope before acquiring any menu lock.
 q:=private.bite_room_food_quote_scoped_v1(p_property,p_restaurant,p_lines);
 perform 1 from public.menu_items where restaurant_id=p_restaurant and id in(select (l->>'menu_item_id')::uuid from jsonb_array_elements(p_lines) l) order by id for share;
 perform 1 from public.menu_option_groups where restaurant_id=p_restaurant order by id for share;
 perform 1 from public.menu_option_choices where restaurant_id=p_restaurant order by id for share;
 q:=private.bite_room_food_quote_scoped_v1(p_property,p_restaurant,p_lines);
 if p_quote_token is distinct from q->>'quote_token' or coalesce((q->>'food_subtotal')::numeric,0)<=0 then
  raise exception 'Review current food price before requesting' using errcode='40001';end if;
 insert into public.bite_service_tasks(id,property_id,kind,room_id,stay_id,status,note,owner_title)
 values(tid,p_property,'room_service',p_room,p_stay,'requested','','Guest food request');
 insert into private.bite_guest_food_requests(task_id,property_id,stay_id,room_id,restaurant_id,request_key,lines,quote,quote_token,recorded_by)
 values(tid,p_property,p_stay,p_room,p_restaurant,p_request,p_lines,q,p_quote_token,p_actor);
 if p_actor is not null then
  insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,p_actor,'guest_food_manual_recorded',tid,p_request);
 end if;
 return private.bite_guest_food_result_v1(tid);
end $fn$;
create or replace function private.bite_guest_food_submit_v1(p_token text,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_guest_food_lock_v1(p_token);
 return private.bite_guest_food_create_v1(g.property_id,g.stay_id,g.room_id,p_restaurant,p_request,p_lines,p_quote_token,null);
end $fn$;

-- Manual reception intake uses an authenticated, scoped active stay, never a
-- fabricated or rotated guest token. It shares the pending task and posting path.
create or replace function private.bite_guest_food_manual_authorize_v1(p_property uuid)
returns void language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or coalesce(private.bite_property_role(p_property),'') not in('owner','manager','receptionist')
 or not coalesce(private.bite_can(p_property,'hotel_rooms'),false)
 or not (coalesce(private.bite_staff_can(p_property,'checkin'),false) or coalesce(private.bite_staff_can(p_property,'stay_manage'),false)) then
  raise exception 'Reception permission required' using errcode='42501';end if;
end $fn$;
revoke all on function private.bite_guest_food_manual_authorize_v1(uuid) from public,anon,authenticated;

create or replace function private.bite_guest_food_manual_stay_v1(p_property uuid,p_stay uuid)
returns public.bite_stays language plpgsql stable security definer set search_path='' as $fn$
declare s public.bite_stays;
begin
 perform private.bite_guest_food_manual_authorize_v1(p_property);
 select * into s from public.bite_stays where property_id=p_property and id=p_stay and status='in_house';
 if not found or not exists(select 1 from public.bite_rooms where property_id=p_property and id=s.room_id and active)
 or not exists(select 1 from public.bite_folios where property_id=p_property and stay_id=s.id and status='open') then
  raise exception 'Active stay required' using errcode='42501';end if;
 return s;
end $fn$;

-- Read-only scoped menu: no guest token, no bill, no stock movement.
create or replace function private.bite_guest_food_manual_menu_v1(p_property uuid,p_stay uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare s public.bite_stays;
begin
 s:=private.bite_guest_food_manual_stay_v1(p_property,p_stay);
 return jsonb_build_object('outlets',private.bite_room_food_outlets_v1(s.property_id));
end $fn$;
create or replace function public.bite_guest_food_manual_menu_v1(p_property uuid,p_stay uuid)
returns jsonb language sql stable security definer set search_path='' as $manual$select private.bite_guest_food_manual_menu_v1(p_property,p_stay)$manual$;
revoke all on function private.bite_guest_food_manual_menu_v1(uuid,uuid),public.bite_guest_food_manual_menu_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_food_manual_menu_v1(uuid,uuid) to authenticated;

-- Resolve an ambiguous response by the original recorder and request key.
-- Closed stays remain readable to that still-authorized recorder; no reopening or mutation.
create or replace function private.bite_guest_food_manual_recover_v1(p_property uuid,p_stay uuid,p_request uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare tid uuid;
begin
 perform private.bite_guest_food_manual_authorize_v1(p_property);
 select task_id into tid from private.bite_guest_food_requests
 where property_id=p_property and stay_id=p_stay and request_key=p_request and recorded_by=auth.uid();
 if not found then return null;end if;
 return private.bite_guest_food_result_v1(tid);
end $fn$;
create or replace function public.bite_guest_food_manual_recover_v1(p_property uuid,p_stay uuid,p_request uuid)
returns jsonb language sql stable security definer set search_path='' as $manual$select private.bite_guest_food_manual_recover_v1(p_property,p_stay,p_request)$manual$;
revoke all on function private.bite_guest_food_manual_recover_v1(uuid,uuid,uuid),public.bite_guest_food_manual_recover_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_food_manual_recover_v1(uuid,uuid,uuid) to authenticated;

create or replace function private.bite_guest_food_manual_quote_v1(p_property uuid,p_stay uuid,p_restaurant uuid,p_lines jsonb)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare s public.bite_stays;
begin
 s:=private.bite_guest_food_manual_stay_v1(p_property,p_stay);
 return private.bite_room_food_quote_scoped_v1(s.property_id,p_restaurant,p_lines);
end $fn$;

create or replace function private.bite_guest_food_manual_submit_v1(p_property uuid,p_stay uuid,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare s public.bite_stays;
begin
 s:=private.bite_guest_food_manual_stay_v1(p_property,p_stay);
 perform 1 from public.bite_properties where id=p_property for update;
 s:=private.bite_guest_food_manual_stay_v1(p_property,p_stay);
 return private.bite_guest_food_create_v1(s.property_id,s.id,s.room_id,p_restaurant,p_request,p_lines,p_quote_token,auth.uid());
end $fn$;

create or replace function public.bite_guest_food_manual_quote_v1(p_property uuid,p_stay uuid,p_restaurant uuid,p_lines jsonb)
returns jsonb language sql stable security definer set search_path='' as $manual$select private.bite_guest_food_manual_quote_v1(p_property,p_stay,p_restaurant,p_lines)$manual$;
create or replace function public.bite_guest_food_manual_submit_v1(p_property uuid,p_stay uuid,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text)
returns jsonb language sql security definer set search_path='' as $manual$select private.bite_guest_food_manual_submit_v1(p_property,p_stay,p_restaurant,p_request,p_lines,p_quote_token)$manual$;
revoke all on function private.bite_guest_food_create_v1(uuid,uuid,uuid,uuid,uuid,jsonb,text,uuid),private.bite_guest_food_manual_stay_v1(uuid,uuid),private.bite_guest_food_manual_quote_v1(uuid,uuid,uuid,jsonb),private.bite_guest_food_manual_submit_v1(uuid,uuid,uuid,uuid,jsonb,text) from public,anon,authenticated;
revoke all on function public.bite_guest_food_manual_quote_v1(uuid,uuid,uuid,jsonb),public.bite_guest_food_manual_submit_v1(uuid,uuid,uuid,uuid,jsonb,text) from public,anon,authenticated;
grant execute on function public.bite_guest_food_manual_quote_v1(uuid,uuid,uuid,jsonb),public.bite_guest_food_manual_submit_v1(uuid,uuid,uuid,uuid,jsonb,text) to authenticated;


create or replace function private.bite_guest_food_status_v1(p_token text,p_task uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 if not exists(select 1 from private.bite_guest_food_requests where task_id=p_task and property_id=g.property_id and stay_id=g.stay_id) then
  raise exception 'Guest request unavailable' using errcode='42501';end if;
 return private.bite_guest_food_result_v1(p_task);
end $fn$;

-- Prevent legacy service_next from completing a guest food task without sale.
-- Existing staff-created room orders and their reversal path are unchanged.
create or replace function private.bite_guest_food_task_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
declare g private.bite_guest_food_requests;
begin
 select * into g from private.bite_guest_food_requests where task_id=old.id;
 if not found then return new;end if;
 if new.property_id is distinct from old.property_id or new.stay_id is distinct from old.stay_id or new.room_id is distinct from old.room_id or new.kind is distinct from old.kind then
  raise exception 'Guest food request identity is immutable';end if;
 if g.order_id is not null and new.order_id=g.order_id and new.status='cancelled' and exists(select 1 from public.orders where id=g.order_id and status='Cancelled') then return new;end if;
 if new.status is distinct from g.phase or new.assigned_to is distinct from g.assignee or new.order_id is distinct from g.order_id then
  raise exception 'Use the guest food request action; no direct completion' using errcode='42501';end if;
 return new;
end $fn$;
drop trigger if exists bite_guest_food_task_guard_v1 on public.bite_service_tasks;
create trigger bite_guest_food_task_guard_v1 before update on public.bite_service_tasks for each row execute function private.bite_guest_food_task_guard_v1();

-- Prevent orphaned food requests even if a different hotel UI attempts move or
-- checkout. Resolve/reject the request first; no silent reassignment or charge.
create or replace function private.bite_guest_food_stay_guard_v1()
returns trigger language plpgsql security definer set search_path='' as $fn$
begin
 if (new.room_id is distinct from old.room_id or new.status<>'in_house') and exists(
  select 1 from private.bite_guest_food_requests where stay_id=old.id and phase in('requested','in_progress','ready')) then
  raise exception 'Resolve outstanding guest food requests before checkout or room move' using errcode='23514';end if;
 return new;
end $fn$;
drop trigger if exists bite_guest_food_stay_guard_v1 on public.bite_stays;
create trigger bite_guest_food_stay_guard_v1 before update of room_id,status on public.bite_stays for each row execute function private.bite_guest_food_stay_guard_v1();

create or replace function private.bite_guest_food_staff_v1(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text default '')
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare g private.bite_guest_food_requests;t public.bite_service_tasks;s public.bite_stays;f public.bite_folios;role_name text;next_phase text;result jsonb;ord uuid;removed integer;actor uuid:=auth.uid();
begin
 if actor is null then raise exception 'Room service permission required' using errcode='42501';end if;
 perform 1 from public.bite_properties where id=p_property for update;
 role_name:=private.bite_property_role(p_property);
 if not found or not private.bite_can(p_property,'room_service') or not private.bite_staff_can(p_property,'room_service_work') then
  raise exception 'Room service permission required' using errcode='42501';end if;
 select * into g from private.bite_guest_food_requests where task_id=p_task and property_id=p_property for update;
 if not found then raise exception 'Guest request unavailable' using errcode='42501';end if;
 select * into strict t from public.bite_service_tasks where id=g.task_id and property_id=p_property for update;
 if not public.has_restaurant_role(g.restaurant_id,array['owner','manager','staff']) then raise exception 'Restaurant team permission required' using errcode='42501';end if;
 if g.assignee is not null and g.assignee<>actor and role_name not in('owner','manager') then raise exception 'Task belongs to another staff member' using errcode='42501';end if;
 next_phase:=case p_action when 'accept' then 'in_progress' when 'ready' then 'ready' when 'fulfill' then 'completed' when 'reject' then 'cancelled' end;
 if next_phase is null then raise exception 'Unknown room food action' using errcode='22023';end if;
 if t.status=next_phase then return private.bite_guest_food_result_v1(g.task_id);end if;
 if t.status is distinct from p_expected or g.phase is distinct from t.status or t.status in('completed','cancelled') then
  raise exception 'Request changed; reload its current status' using errcode='40001';end if;
 if not ((p_action='accept' and t.status='requested') or (p_action='ready' and t.status='in_progress') or (p_action='fulfill' and t.status='ready') or (p_action='reject' and t.status in('requested','in_progress','ready'))) then
  raise exception 'Invalid guest food transition' using errcode='22023';end if;
 if p_action='reject' and length(btrim(coalesce(p_reason,''))) not between 3 and 250 then raise exception 'Enter a rejection reason';end if;
 if p_action<>'reject' then
  select * into s from public.bite_stays where id=g.stay_id and property_id=p_property and room_id=g.room_id and status='in_house' for update;
  if not found then raise exception 'Active stay required';end if;
  select * into f from public.bite_folios where stay_id=s.id and property_id=p_property and status='open' for update;
  if not found then raise exception 'Open folio required';end if;
 end if;
 if p_action='fulfill' then
  -- Canonical engine independently checks charge permission, quote, stock,
  -- open folio and idempotency. It rolls back on any downstream error.
  result:=public.bite_owner_room_issue_v1(g.restaurant_id,p_property,g.issue_key,jsonb_build_object(
    'folio_id',f.id,'service','room-service','lines',g.lines,'quote_token',g.quote_token,
    'discount_amount','0.00','discount_reason','','note','Guest food fulfillment'));
  ord:=(result->>'order_id')::uuid;
  if ord is null or not exists(select 1 from public.bite_owner_room_pos_snapshots where order_id=ord and request_id=g.issue_key and property_id=p_property and stay_id=g.stay_id and folio_id=f.id) then
   raise exception 'Canonical fulfillment identity missing';end if;
  -- POS creates a service task in this transaction. It has not been exposed
  -- to any client. Keep the original pending task identity, not a duplicate.
  delete from public.bite_service_tasks where order_id=ord and property_id=p_property and stay_id=g.stay_id and room_id=g.room_id and id<>g.task_id and kind='room_service';
  get diagnostics removed=row_count;
  if removed<>1 then raise exception 'Canonical task link missing';end if;
 end if;
 update private.bite_guest_food_requests set phase=next_phase,assignee=coalesce(g.assignee,actor),
  order_id=ord,rejection_reason=case when p_action='reject' then btrim(p_reason) else null end where task_id=g.task_id;
 update public.bite_service_tasks set status=next_phase,assigned_to=coalesce(g.assignee,actor),order_id=ord,updated_at=clock_timestamp() where id=g.task_id;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,actor,'guest_food_'||p_action,g.task_id,gen_random_uuid());
 return private.bite_guest_food_result_v1(g.task_id);
end $fn$;

-- Bounded read contract for the existing Owner service queue.
create or replace function private.bite_guest_food_queue_v1(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
begin
 if auth.uid() is null or not private.bite_can(p_property,'room_service') or not private.bite_staff_can(p_property,'room_service_work') then raise exception 'Room service permission required' using errcode='42501';end if;
 return (select coalesce(jsonb_agg(row_data order by created_at),'[]'::jsonb) from(
 select private.bite_guest_food_result_v1(g.task_id)||jsonb_build_object('room_number',r.number) row_data,g.created_at
 from private.bite_guest_food_requests g join public.bite_service_tasks t on t.id=g.task_id join public.bite_rooms r on r.id=g.room_id and r.property_id=g.property_id
 where g.property_id=p_property and t.status in('requested','in_progress','ready') and public.has_restaurant_role(g.restaurant_id,array['owner','manager','staff'])
 and (g.assignee is null or g.assignee=auth.uid() or private.bite_property_role(p_property) in('owner','manager'))
 order by g.created_at limit 100) z);
end $fn$;

create or replace function public.bite_guest_food_submit_v1(p_token text,p_restaurant uuid,p_request uuid,p_lines jsonb,p_quote_token text)
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_food_submit_v1(p_token,p_restaurant,p_request,p_lines,p_quote_token)$$;
create or replace function public.bite_guest_food_status_v1(p_token text,p_task uuid)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_food_status_v1(p_token,p_task)$$;
create or replace function public.bite_guest_food_staff_v1(p_property uuid,p_task uuid,p_action text,p_expected text,p_reason text default '')
returns jsonb language sql security definer set search_path='' as $$select private.bite_guest_food_staff_v1(p_property,p_task,p_action,p_expected,p_reason)$$;
create or replace function public.bite_guest_food_queue_v1(p_property uuid)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_food_queue_v1(p_property)$$;
revoke all on function private.bite_guest_food_lock_v1(text),private.bite_guest_food_result_v1(uuid),private.bite_guest_food_submit_v1(text,uuid,uuid,jsonb,text),private.bite_guest_food_status_v1(text,uuid),private.bite_guest_food_staff_v1(uuid,uuid,text,text,text),private.bite_guest_food_queue_v1(uuid),private.bite_guest_food_task_guard_v1(),private.bite_guest_food_stay_guard_v1() from public,anon,authenticated;
revoke all on function public.bite_guest_food_submit_v1(text,uuid,uuid,jsonb,text),public.bite_guest_food_status_v1(text,uuid),public.bite_guest_food_staff_v1(uuid,uuid,text,text,text),public.bite_guest_food_queue_v1(uuid) from public,anon,authenticated;
grant execute on function public.bite_guest_food_submit_v1(text,uuid,uuid,jsonb,text),public.bite_guest_food_status_v1(text,uuid) to anon,authenticated;
grant execute on function public.bite_guest_food_staff_v1(uuid,uuid,text,text,text),public.bite_guest_food_queue_v1(uuid) to authenticated;
-- The guest can recover a lost submission response from its own stay only.
create or replace function private.bite_guest_food_list_v1(p_token text)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare g private.bite_room_guest_sessions;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 return (select coalesce(jsonb_agg(row_data order by created_at desc),'[]'::jsonb) from(
 select private.bite_guest_food_result_v1(q.task_id)||jsonb_build_object('request_key',q.request_key) row_data,q.created_at
 from private.bite_guest_food_requests q where q.property_id=g.property_id and q.stay_id=g.stay_id
 order by q.created_at desc,q.task_id limit 100) z);
end $fn$;
create or replace function public.bite_guest_food_list_v1(p_token text)
returns jsonb language sql stable security definer set search_path='' as $$select private.bite_guest_food_list_v1(p_token)$$;
revoke all on function private.bite_guest_food_list_v1(text),public.bite_guest_food_list_v1(text) from public,anon,authenticated;
grant execute on function public.bite_guest_food_list_v1(text) to anon,authenticated;
commit;
