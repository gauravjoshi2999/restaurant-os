-- Owner-authored ticket updates, kept distinct from privileged support replies.
-- Existing direct update RLS remains Platform Admin only.
begin;
alter table public.owner_support_ticket_events
 add column actor_id uuid references auth.users(id) on delete restrict,
 add column actor_role text check(actor_role in ('owner','platform_admin'));
create table public.owner_support_messages (
 id uuid primary key,
 ticket_id uuid not null references public.owner_support_tickets(id) on delete restrict,
 actor_id uuid not null references auth.users(id) on delete restrict,
 action text not null check(action in ('reply','resolve','reopen')),
 message text not null check(length(btrim(message)) between 1 and 2000),
 created_at timestamptz not null default clock_timestamp(),
 result_status text not null check(result_status in ('Open','In Progress','Resolved','Closed'))
);
create index owner_support_messages_ticket_idx on public.owner_support_messages(ticket_id,created_at,id);
alter table public.owner_support_messages enable row level security;
revoke all on public.owner_support_messages from public,anon,authenticated;
grant select on public.owner_support_messages to authenticated;
create policy owner_support_messages_read on public.owner_support_messages
 for select to authenticated using(exists(select 1 from public.owner_support_tickets t where t.id=ticket_id
 and (public.is_platform_admin() or (t.owner_id=auth.uid() and public.has_restaurant_role(t.restaurant_id,array['owner']::text[])))));

create or replace function private.append_owner_support_event() returns trigger
 language plpgsql security definer set search_path='' as $$
declare admin boolean=public.is_platform_admin();
begin
 if auth.uid() is null then raise exception 'Authenticated support actor required' using errcode='42501';end if;
 if tg_op='INSERT' then
  if new.owner_id is distinct from auth.uid() or not public.has_restaurant_role(new.restaurant_id,array['owner']::text[]) then raise exception 'Invalid support requester' using errcode='42501';end if;
  insert into public.owner_support_ticket_events(ticket_id,event_kind,status,response,actor_id,actor_role)
  values(new.id,'Opened',new.status,null,auth.uid(),'owner');
 elsif tg_op='UPDATE' then
  if not admin and not (old.owner_id=auth.uid() and new.owner_id=old.owner_id and new.restaurant_id=old.restaurant_id
   and public.has_restaurant_role(old.restaurant_id,array['owner']::text[])
   and new.admin_response is not distinct from old.admin_response
   and (new.status=old.status or new.status in ('Open','Resolved'))) then raise exception 'Support status change not authorized' using errcode='42501';end if;
  if (old.status,old.admin_response) is distinct from (new.status,new.admin_response) then
   insert into public.owner_support_ticket_events(ticket_id,event_kind,previous_status,status,response,actor_id,actor_role)
   values(new.id,'Updated',old.status,new.status,case when admin then new.admin_response else null end,auth.uid(),case when admin then 'platform_admin' else 'owner' end);
  end if;
 end if;
 return new;
end;
$$;
revoke all on function private.append_owner_support_event() from public,anon,authenticated;

create function public.bite_owner_support_command(p_ticket uuid,p_action text,p_message text,p_expected timestamptz,p_request uuid)
 returns jsonb language plpgsql security definer set search_path='' as $$
declare t public.owner_support_tickets; prior public.owner_support_messages; next_status text;
begin
 if auth.uid() is null or public.is_platform_admin() then raise exception 'Restaurant Owner required' using errcode='42501';end if;
 if p_ticket is null or p_request is null or p_action is null or p_action not in ('reply','resolve','reopen') or p_message is null or length(btrim(p_message)) not between 1 and 2000 then raise exception 'Invalid ticket update';end if;
 select * into t from public.owner_support_tickets where id=p_ticket for update;
 if not found or t.owner_id<>auth.uid() or not public.has_restaurant_role(t.restaurant_id,array['owner']::text[]) then raise exception 'Ticket access denied' using errcode='42501';end if;
 select * into prior from public.owner_support_messages where id=p_request;
 if found then
  if prior.ticket_id<>p_ticket or prior.actor_id<>auth.uid() or prior.action<>p_action or prior.message<>btrim(p_message) then raise exception 'Request already used for another ticket update';end if;
  return jsonb_build_object('id',prior.id,'status',prior.result_status,'replayed',true);
 end if;
 if p_expected is null or p_expected<>t.updated_at then raise exception 'Ticket changed. Refresh before updating.' using errcode='40001';end if;
 next_status=case p_action when 'resolve' then 'Resolved' when 'reopen' then 'Open' else t.status end;
 if p_action='reply' and t.status in ('Closed','Resolved') then raise exception 'Reopen the ticket before replying';end if;
 if p_action='resolve' and t.status not in ('Open','In Progress') then raise exception 'Ticket is already resolved';end if;
 if p_action='reopen' and t.status not in ('Closed','Resolved') then raise exception 'Ticket is already open';end if;
 insert into public.owner_support_messages(id,ticket_id,actor_id,action,message,result_status)
 values(p_request,p_ticket,auth.uid(),p_action,btrim(p_message),next_status);
 -- No admin response is written. Timestamp CAS also serializes concurrent replies.
 update public.owner_support_tickets set status=next_status where id=p_ticket;
 return jsonb_build_object('id',p_request,'status',next_status,'replayed',false);
end;
$$;
revoke all on function public.bite_owner_support_command(uuid,text,text,timestamptz,uuid) from public,anon;
grant execute on function public.bite_owner_support_command(uuid,text,text,timestamptz,uuid) to authenticated;
commit;
