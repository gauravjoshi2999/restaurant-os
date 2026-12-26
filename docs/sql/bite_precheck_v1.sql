-- Additive, disabled until a property is explicitly enabled after acceptance.
begin;
set local lock_timeout='2s';
create table private.bite_pc_enabled(property_id uuid primary key references public.bite_properties(id),terms text not null check(length(trim(terms)) between 20 and 3000),privacy text not null check(length(trim(privacy)) between 20 and 3000));
create table private.bite_pc(
 stay uuid primary key references public.bite_stays(id) on delete cascade,
 hotel uuid not null, token_hash bytea unique, revision uuid not null default gen_random_uuid(),
 phase text not null check(phase in ('issued','sent','submitted','approved','correction','expired')),
 expires timestamptz not null, details jsonb, front bytea, back bytea, reason text,
 constraint pc_size check(octet_length(front)<=350000 and octet_length(back)<=350000 and octet_length(details::text)<=12288));
create index bite_pc_inbox on private.bite_pc(hotel,phase,expires);
create table private.bite_pc_events(event_id uuid primary key default gen_random_uuid(),hotel uuid not null,stay uuid not null,actor uuid,action text not null,at_time timestamptz not null default clock_timestamp());
alter table private.bite_pc enable row level security;
alter table private.bite_pc_events enable row level security;
alter table private.bite_pc_enabled enable row level security;
revoke all on private.bite_pc,private.bite_pc_events,private.bite_pc_enabled from public,anon,authenticated,service_role;

create function private.bite_pc_close() returns trigger language plpgsql security definer set search_path='' as $$
begin
 delete from private.bite_pc where stay=old.id;
 if found then insert into private.bite_pc_events(hotel,stay,actor,action) values(old.property_id,old.id,auth.uid(),'booking_changed'); end if;
 return new;
end $$;
revoke all on function private.bite_pc_close() from public,anon,authenticated;
create trigger bite_pc_revoke after update of status,property_id,guest_id,room_id,arrival,departure,adults,children,group_id,checked_in_at,checked_out_at on public.bite_stays
 for each row when (row(old.status,old.property_id,old.guest_id,old.room_id,old.arrival,old.departure,old.adults,old.children,old.group_id,old.checked_in_at,old.checked_out_at)
 is distinct from row(new.status,new.property_id,new.guest_id,new.room_id,new.arrival,new.departure,new.adults,new.children,new.group_id,new.checked_in_at,new.checked_out_at))
 execute function private.bite_pc_close();

create function private.bite_pc_staff(p_property uuid,p_stay uuid,p_action text,p_revision uuid,p_reason text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 s public.bite_stays; c private.bite_pc; raw text; result jsonb; actor uuid:=auth.uid();
begin
 if actor is null or not coalesce(private.bite_can(p_property,'reservations') and private.bite_staff_can(p_property,'reservation_entry'),false) then raise insufficient_privilege; end if;
 if not exists(select from private.bite_pc_enabled where property_id=p_property) then return '{"enabled":false}'; end if;
 if p_action='list' then
  select coalesce(jsonb_object_agg(stay,jsonb_build_object('status',case when expires<=now() then 'expired' else phase end,'revision',revision,'expires',expires)),'{}') into result
  from private.bite_pc where hotel=p_property;
  return jsonb_build_object('enabled',true,'rows',result);
 end if;
 select * into s from public.bite_stays where id=p_stay and property_id=p_property and status='reserved' and checked_in_at is null and checked_out_at is null for update;
 if not found then raise insufficient_privilege; end if;
 select * into c from private.bite_pc where stay=p_stay and hotel=p_property for update;
 if p_revision is distinct from c.revision then raise exception 'Refresh reservation';end if;
 if p_action='issue' then
  if c.phase in ('submitted','approved') and c.expires>now() then raise exception 'Already submitted'; end if;
  raw:=encode(extensions.gen_random_bytes(32),'hex');
  insert into private.bite_pc(stay,hotel,phase,token_hash,expires)
  values(s.id,s.property_id,'issued',sha256(convert_to(raw,'UTF8')),least(clock_timestamp()+interval '24 hours', (s.departure::date+1)::timestamp at time zone 'Asia/Kolkata'))
  on conflict(stay) do update set token_hash=excluded.token_hash,phase='issued',revision=gen_random_uuid(),details=null,front=null,back=null,reason=null,expires=excluded.expires
  returning * into c;
  if c.expires<=clock_timestamp() then raise exception 'Booking window closed';end if;
  result:=jsonb_build_object('token',raw,'expires',c.expires,'revision',c.revision);
 elsif p_action='revoke' and c.stay is not null then
  delete from private.bite_pc where stay=s.id;result:='{}';
 elsif c.stay is null or c.expires<=clock_timestamp() then raise insufficient_privilege;
 elsif p_action='sent' and c.phase in ('issued','sent','correction') then
  update private.bite_pc set phase=case when phase='issued' then 'sent' else phase end where stay=s.id;result:='{}';
 else
  if not coalesce(private.bite_can(p_property,'guest_register') and private.bite_staff_can(p_property,'guest_entry') and private.bite_staff_can(p_property,'checkin'),false)
     or c.phase not in ('submitted','approved') then raise insufficient_privilege; end if;
  if p_action='review' or (p_action='prefill' and c.phase='approved') then
   result:=jsonb_build_object('data',c.details,'front',encode(c.front,'base64'),'back',encode(c.back,'base64'),'revision',c.revision);
  elsif p_action='approve' and c.phase='submitted' then
   update private.bite_pc set phase='approved',revision=gen_random_uuid(),token_hash=null where stay=s.id;result:='{}';
  elsif p_action='correct' and c.phase='submitted' and p_reason in ('identity','arrival','guest') then
   update private.bite_pc set phase='correction',revision=gen_random_uuid(),reason=p_reason,details=null,front=null,back=null where stay=s.id;result:='{}';
  else raise insufficient_privilege;end if;
 end if;
 insert into private.bite_pc_events(hotel,stay,actor,action) values(s.property_id,s.id,actor,p_action);
 return result;
end $$;
create function public.bite_pc_staff(p_property uuid,p_stay uuid,p_action text,p_revision uuid,p_reason text)
returns jsonb language sql security invoker set search_path='' as $$select private.bite_pc_staff($1,$2,$3,$4,$5)$$;
revoke all on function private.bite_pc_staff(uuid,uuid,text,uuid,text),public.bite_pc_staff(uuid,uuid,text,uuid,text) from public,anon,authenticated;
grant execute on function private.bite_pc_staff(uuid,uuid,text,uuid,text),public.bite_pc_staff(uuid,uuid,text,uuid,text) to authenticated;

-- Guest requests terminate at the Edge. No anon/authenticated grant for this entry point.
create function public.bite_pc_guest(p_token text,p_revision uuid,p_data jsonb,p_front text,p_back text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare c private.bite_pc;s public.bite_stays; ident uuid;digest bytea;cfg private.bite_pc_enabled;title text;notice text;
begin
 if p_token is null or p_token !~ '^[0-9a-f]{64}$' then raise insufficient_privilege;end if;
 digest:=sha256(convert_to(p_token,'UTF8'));
 select stay into ident from private.bite_pc where token_hash=digest;
 select * into s from public.bite_stays where id=ident and status='reserved' and checked_in_at is null and checked_out_at is null for share;
 if not found then raise insufficient_privilege;end if;
 select * into c from private.bite_pc where stay=s.id and hotel=s.property_id and token_hash=digest for update;
 if not found or c.expires<=clock_timestamp() or c.phase not in ('sent','issued','correction') then raise insufficient_privilege;end if;
 select * into strict cfg from private.bite_pc_enabled where property_id=c.hotel for share;
 select name into strict title from public.bite_properties where id=c.hotel;
 notice:=encode(sha256(convert_to(jsonb_build_array(cfg.terms,cfg.privacy,title)::text,'UTF8')),'hex');
 if p_data is null then
 return jsonb_build_object('name',title,'arrival',s.arrival,'departure',s.departure,'adults',s.adults,'children',s.children,'reference',right(s.id::text,8),'reason',c.reason,'terms',cfg.terms,'privacy',cfg.privacy,'notice',notice,'revision',c.revision,'expires',c.expires);
 end if;
 if c.revision is distinct from p_revision or (p_data->>'notice') is distinct from notice
 or (p_data @> '{"policy":true,"privacy":true,"masked":true}') is not true or jsonb_typeof(p_data->'companions') is distinct from 'array'
 or jsonb_array_length(p_data->'companions')<>greatest(0,s.adults-1)
 or ((p_data->>'idType')='Aadhaar' and (p_front is not null or p_back is not null))
 or ((p_data->>'idType')<>'Aadhaar' and (coalesce(length(p_front),0)<64 or coalesce(length(p_back),0)<64))
 then raise insufficient_privilege;end if;
 update private.bite_pc set phase='submitted',revision=gen_random_uuid(),reason=null,
 details=p_data||jsonb_build_object('consentedAt',clock_timestamp()),front=decode(p_front,'base64'),back=decode(p_back,'base64') where stay=s.id;
 insert into private.bite_pc_events(hotel,stay,action) values(c.hotel,c.stay,'submitted');
 return '{"submitted":true}';
end $$;
revoke all on function public.bite_pc_guest(text,uuid,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.bite_pc_guest(text,uuid,jsonb,text,text) to service_role;

create function private.bite_pc_purge() returns void language sql security definer set search_path='' as $$
 update private.bite_pc set phase='expired',token_hash=null,front=null,back=null,details=null,reason=null where expires<=now() and phase<>'expired';
 delete from private.bite_pc where expires<now()-interval '7 days';
$$;
revoke all on function private.bite_pc_purge() from public,anon,authenticated;
commit;
