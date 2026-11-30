-- Property-scoped hotel support and private screenshot evidence. No public documents.
begin;
alter table public.owner_support_tickets add column if not exists property_id uuid references public.bite_properties(id)on delete restrict;
alter table public.owner_support_tickets alter column restaurant_id drop not null;
alter table public.owner_support_tickets add constraint owner_support_scope_required check(restaurant_id is not null or property_id is not null);
create index owner_support_ticket_property_scope_idx on public.owner_support_tickets(property_id,owner_id,created_at desc)where property_id is not null;

create function private.bite_support_scope_owner(p_property uuid,p_restaurant uuid,p_owner uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid()is not null and auth.uid()=p_owner and not public.is_platform_admin()and
 case when p_property is null then p_restaurant is not null and public.has_restaurant_role(p_restaurant,array['owner'])
 else private.bite_can(p_property,'manage_modules')and(p_restaurant is null or(public.has_restaurant_role(p_restaurant,array['owner'])and exists(select 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=p_restaurant)))end
$$;
revoke all on function private.bite_support_scope_owner(uuid,uuid,uuid)from public,anon;
grant execute on function private.bite_support_scope_owner(uuid,uuid,uuid)to authenticated;
create policy owner_support_property_read on public.owner_support_tickets for select to authenticated using(private.bite_support_scope_owner(property_id,restaurant_id,owner_id));
create policy owner_support_property_boundary on public.owner_support_tickets as restrictive for select to authenticated using(property_id is null or public.is_platform_admin()or private.bite_support_scope_owner(property_id,restaurant_id,owner_id));
create policy owner_support_property_events_read on public.owner_support_ticket_events for select to authenticated using(exists(select 1 from public.owner_support_tickets t where t.id=ticket_id and(public.is_platform_admin()or private.bite_support_scope_owner(t.property_id,t.restaurant_id,t.owner_id))));
create policy owner_support_property_messages_read on public.owner_support_messages for select to authenticated using(exists(select 1 from public.owner_support_tickets t where t.id=ticket_id and(public.is_platform_admin()or private.bite_support_scope_owner(t.property_id,t.restaurant_id,t.owner_id))));

create or replace function private.append_owner_support_event()returns trigger language plpgsql security definer set search_path=''as $$
declare admin boolean:=public.is_platform_admin();begin
 if auth.uid()is null then raise exception 'Authenticated support actor required'using errcode='42501';end if;
 if tg_op='INSERT'then
  if not private.bite_support_scope_owner(new.property_id,new.restaurant_id,new.owner_id)then raise exception 'Invalid support requester'using errcode='42501';end if;
  insert into public.owner_support_ticket_events(ticket_id,event_kind,status,response,actor_id,actor_role)values(new.id,'Opened',new.status,null,auth.uid(),'owner');
 elsif tg_op='UPDATE'then
  if not admin and not(private.bite_support_scope_owner(old.property_id,old.restaurant_id,old.owner_id)
   and new.owner_id=old.owner_id and new.restaurant_id is not distinct from old.restaurant_id and new.property_id is not distinct from old.property_id
   and new.admin_response is not distinct from old.admin_response and(new.status=old.status or new.status in('Open','Resolved')))then raise exception 'Support status change not authorized'using errcode='42501';end if;
  if(old.status,old.admin_response)is distinct from(new.status,new.admin_response)then
   insert into public.owner_support_ticket_events(ticket_id,event_kind,previous_status,status,response,actor_id,actor_role)
   values(new.id,'Updated',old.status,new.status,case when admin then new.admin_response else null end,auth.uid(),case when admin then 'platform_admin'else 'owner'end);
  end if;
 end if;return new;
end$$;
revoke all on function private.append_owner_support_event()from public,anon,authenticated;

create function public.bite_create_owner_support_ticket(p_property uuid,p_restaurant uuid,p_category text,p_subject text,p_message text,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''as $$
declare prior public.owner_support_tickets;begin
 if p_property is null or not private.bite_support_scope_owner(p_property,p_restaurant,auth.uid())then raise exception 'Active property Owner and linked outlet Owner required'using errcode='42501';end if;
 perform 1 from public.bite_properties where id=p_property for update;
 if not private.bite_support_scope_owner(p_property,p_restaurant,auth.uid())then raise exception 'Support permission changed'using errcode='42501';end if;
 if p_request is null or p_category is null or p_category not in('Orders','POS','Accounts','Hotel','Technical','Other')or p_subject is null or length(btrim(p_subject))not between 3 and 120 or p_message is null or length(btrim(p_message))not between 5 and 2000 then raise exception 'Ticket category, subject, message and request ID required';end if;
 select * into prior from public.owner_support_tickets where id=p_request;
 if found then
  if prior.owner_id<>auth.uid()or prior.property_id is distinct from p_property or prior.restaurant_id is distinct from p_restaurant or prior.category<>p_category or prior.subject<>btrim(p_subject)or prior.message<>btrim(p_message)then raise exception 'Ticket request already used for other details';end if;
  return jsonb_build_object('id',prior.id,'status',prior.status,'updated_at',prior.updated_at,'replayed',true);
 end if;
 insert into public.owner_support_tickets(id,property_id,restaurant_id,owner_id,category,subject,message)values(p_request,p_property,p_restaurant,auth.uid(),p_category,btrim(p_subject),btrim(p_message))returning * into prior;
 return jsonb_build_object('id',prior.id,'status',prior.status,'updated_at',prior.updated_at,'replayed',false);
end$$;
revoke all on function public.bite_create_owner_support_ticket(uuid,uuid,text,text,text,uuid)from public,anon;
grant execute on function public.bite_create_owner_support_ticket(uuid,uuid,text,text,text,uuid)to authenticated;

create or replace function public.bite_owner_support_command(p_ticket uuid,p_action text,p_message text,p_expected timestamptz,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''as $$
declare t public.owner_support_tickets;prior public.owner_support_messages;next_status text;begin
 if auth.uid()is null or public.is_platform_admin()then raise exception 'Owner required'using errcode='42501';end if;
 if p_ticket is null or p_request is null or p_action is null or p_action not in('reply','resolve','reopen')or p_message is null or length(btrim(p_message))not between 1 and 2000 then raise exception 'Invalid ticket update';end if;
 select * into t from public.owner_support_tickets where id=p_ticket;
 if not found or not private.bite_support_scope_owner(t.property_id,t.restaurant_id,t.owner_id)then raise exception 'Ticket access denied'using errcode='42501';end if;
 if t.property_id is not null then perform 1 from public.bite_properties where id=t.property_id for update;end if;
 select * into t from public.owner_support_tickets where id=p_ticket for update;
 if not private.bite_support_scope_owner(t.property_id,t.restaurant_id,t.owner_id)then raise exception 'Ticket permission changed'using errcode='42501';end if;
 select * into prior from public.owner_support_messages where id=p_request;
 if found then
  if prior.ticket_id<>p_ticket or prior.actor_id<>auth.uid()or prior.action<>p_action or prior.message<>btrim(p_message)then raise exception 'Request already used for another ticket update';end if;
  return jsonb_build_object('id',prior.id,'status',prior.result_status,'replayed',true);
 end if;
 if p_expected is null or p_expected<>t.updated_at then raise exception 'Ticket changed. Refresh before updating.'using errcode='40001';end if;
 next_status:=case p_action when 'resolve'then 'Resolved'when 'reopen'then 'Open'else t.status end;
 if p_action='reply'and t.status in('Closed','Resolved')then raise exception 'Reopen the ticket before replying';end if;
 if p_action='resolve'and t.status not in('Open','In Progress')then raise exception 'Ticket is already resolved';end if;
 if p_action='reopen'and t.status not in('Closed','Resolved')then raise exception 'Ticket is already open';end if;
 insert into public.owner_support_messages(id,ticket_id,actor_id,action,message,result_status)values(p_request,p_ticket,auth.uid(),p_action,btrim(p_message),next_status);
 update public.owner_support_tickets set status=next_status where id=p_ticket;
 return jsonb_build_object('id',p_request,'status',next_status,'replayed',false);
end$$;
revoke all on function public.bite_owner_support_command(uuid,text,text,timestamptz,uuid)from public,anon;
grant execute on function public.bite_owner_support_command(uuid,text,text,timestamptz,uuid)to authenticated;

create table public.owner_support_attachments(
 id uuid primary key,ticket_id uuid not null references public.owner_support_tickets(id)on delete restrict,
 object_path text not null unique,filename text not null check(length(filename)between 1 and 160),mime_type text not null check(mime_type in('image/jpeg','image/png','image/webp')),
 size_bytes bigint not null check(size_bytes between 1 and 2097152),actor_id uuid not null references auth.users(id),created_at timestamptz not null default clock_timestamp()
);
create index owner_support_attachments_ticket_idx on public.owner_support_attachments(ticket_id,created_at,id);
alter table public.owner_support_attachments enable row level security;
revoke all on public.owner_support_attachments from public,anon,authenticated;
grant select on public.owner_support_attachments to authenticated;
create policy owner_support_attachments_read on public.owner_support_attachments for select to authenticated using(exists(select 1 from public.owner_support_tickets t where t.id=ticket_id and(public.is_platform_admin()or private.bite_support_scope_owner(t.property_id,t.restaurant_id,t.owner_id))));
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)values('bite-support-screenshots','bite-support-screenshots',false,2097152,array['image/jpeg','image/png','image/webp'])on conflict(id)do nothing;
create function private.bite_support_object_access(p_name text,p_write boolean)
returns boolean language plpgsql stable security definer set search_path=''as $$declare ticket uuid;t public.owner_support_tickets;begin
 if auth.uid()is null then return false;end if;
 if p_name!~'^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.(jpg|png|webp)$'then return false;end if;
 ticket:=split_part(p_name,'/',1)::uuid;select * into t from public.owner_support_tickets where id=ticket;
 if not found then return false;end if;
 if not p_write and public.is_platform_admin()then return true;end if;
 return private.bite_support_scope_owner(t.property_id,t.restaurant_id,t.owner_id);
end$$;
revoke all on function private.bite_support_object_access(text,boolean)from public,anon;
grant execute on function private.bite_support_object_access(text,boolean)to authenticated;
create policy bite_support_screenshot_insert on storage.objects for insert to authenticated with check(bucket_id='bite-support-screenshots'and private.bite_support_object_access(name,true));
create policy bite_support_screenshot_read on storage.objects for select to authenticated using(bucket_id='bite-support-screenshots'and private.bite_support_object_access(name,false));
-- Neither users nor Admin can overwrite/delete evidence through Storage policies.
create function public.bite_attach_owner_support_screenshot(p_ticket uuid,p_object_path text,p_filename text,p_mime_type text,p_size bigint,p_request uuid)
returns jsonb language plpgsql security definer set search_path=''as $$
declare t public.owner_support_tickets;prior public.owner_support_attachments;obj storage.objects;ext text;begin
 if auth.uid()is null or public.is_platform_admin()then raise exception 'Owner required for screenshot attachment'using errcode='42501';end if;
 select * into t from public.owner_support_tickets where id=p_ticket;
 if not found or not private.bite_support_scope_owner(t.property_id,t.restaurant_id,t.owner_id)then raise exception 'Ticket access denied'using errcode='42501';end if;
 if t.property_id is not null then perform 1 from public.bite_properties where id=t.property_id for update;end if;
 select * into t from public.owner_support_tickets where id=p_ticket for update;
 if not private.bite_support_scope_owner(t.property_id,t.restaurant_id,t.owner_id)then raise exception 'Ticket permission changed'using errcode='42501';end if;
 ext:=case p_mime_type when 'image/jpeg'then 'jpg'when 'image/png'then 'png'when 'image/webp'then 'webp'else null end;
 if p_request is null or ext is null or p_object_path is null or p_object_path<>p_ticket::text||'/'||p_request::text||'.'||ext or p_filename is null or length(btrim(p_filename))not between 1 and 160 or p_size is null or p_size not between 1 and 2097152 then raise exception 'Valid private screenshot details required';end if;
 select * into prior from public.owner_support_attachments where id=p_request;
 if found then
  if prior.ticket_id<>p_ticket or prior.object_path<>p_object_path or prior.filename<>btrim(p_filename)or prior.mime_type<>p_mime_type or prior.size_bytes<>p_size or prior.actor_id<>auth.uid()then raise exception 'Attachment request already used for different details';end if;
  return jsonb_build_object('id',prior.id,'ticket_id',p_ticket,'replayed',true);
 end if;
 select * into obj from storage.objects where bucket_id='bite-support-screenshots'and name=p_object_path;
 if not found or obj.owner_id is distinct from auth.uid()::text or coalesce(obj.metadata->>'mimetype','')<>p_mime_type or coalesce(obj.metadata->>'size','')!~'^[0-9]+$'then raise exception 'Confirmed private screenshot upload required';end if;
 if(obj.metadata->>'size')::bigint<>p_size then raise exception 'Uploaded screenshot size differs';end if;
 insert into public.owner_support_attachments(id,ticket_id,object_path,filename,mime_type,size_bytes,actor_id)values(p_request,p_ticket,p_object_path,btrim(p_filename),p_mime_type,p_size,auth.uid());
 update public.owner_support_tickets set status=status where id=p_ticket;
 return jsonb_build_object('id',p_request,'ticket_id',p_ticket,'replayed',false);
end$$;
revoke all on function public.bite_attach_owner_support_screenshot(uuid,text,text,text,bigint,uuid)from public,anon;
grant execute on function public.bite_attach_owner_support_screenshot(uuid,text,text,text,bigint,uuid)to authenticated;
commit;
