-- Additive candidate. No property is enabled, no secrets or cron job are installed.
-- Empty Web Push carries no guest identity, room, bill, request detail or bearer token.
begin;
create table private.bite_guest_push_config(
 property_id uuid primary key references public.bite_properties(id),
 enabled boolean not null default false,
 public_key text not null check(public_key ~ '^[A-Za-z0-9_-]{87}$')
);
create table private.bite_guest_push_devices(
 endpoint_hash text primary key, endpoint text not null, token_hash text not null,
 stay_id uuid not null references private.bite_room_guest_sessions(stay_id) on delete cascade,
 property_id uuid not null, room_id uuid not null,
 subscribed_at timestamptz not null default now()
);
create index bite_guest_push_devices_stay_idx on private.bite_guest_push_devices(stay_id);
create table private.bite_guest_push_outbox(
 id uuid primary key default gen_random_uuid(), task_id uuid not null,
 endpoint_hash text not null references private.bite_guest_push_devices(endpoint_hash) on delete cascade,
 token_hash text not null, status text not null,
 created_at timestamptz not null default now(), next_attempt timestamptz not null default now(),
 attempts integer not null default 0 check(attempts between 0 and 3), delivered boolean not null default false,
 unique(task_id,endpoint_hash,token_hash,status)
);
create index bite_guest_push_outbox_pending_idx on private.bite_guest_push_outbox(next_attempt) where not delivered;
create table private.bite_guest_push_budget(day date primary key, calls integer not null default 0 check(calls between 0 and 100));
alter table private.bite_guest_push_config enable row level security;
alter table private.bite_guest_push_devices enable row level security;
alter table private.bite_guest_push_outbox enable row level security;
alter table private.bite_guest_push_budget enable row level security;
revoke all on private.bite_guest_push_config,private.bite_guest_push_devices,private.bite_guest_push_outbox,private.bite_guest_push_budget from public,anon,authenticated,service_role;

-- Only public, standard HTTPS push-provider endpoints; no arbitrary URLs, ports,
-- credentials, redirects, query strings, path traversal, fragments or encoded hosts.
create function private.bite_guest_push_endpoint_ok_v1(p_endpoint text) returns boolean
language sql immutable set search_path='' as $$
 select coalesce(length(p_endpoint) between 30 and 2048
 and p_endpoint ~ '^https://(fcm[.]googleapis[.]com|updates[.]push[.]services[.]mozilla[.]com|web[.]push[.]apple[.]com)/[A-Za-z0-9_~/+=.:%-]+$'
 and p_endpoint not like '%..%',false)
$$;
-- Mirrors the existing canonical active-stay verifier without storing raw tokens.
create view private.bite_guest_push_eligible_v1 as
 select d.*,c.public_key from private.bite_guest_push_devices d
 join private.bite_guest_push_config c on c.property_id=d.property_id and c.enabled
 join private.bite_room_guest_sessions g on g.stay_id=d.stay_id and g.token_hash=d.token_hash
   and g.property_id=d.property_id and g.room_id=d.room_id
 join public.bite_properties p on p.id=g.property_id
 join public.bite_stays s on s.id=g.stay_id and s.property_id=g.property_id and s.room_id=g.room_id and s.status='in_house'
 where g.revoked_at is null and g.expires_at>now()
 and coalesce('hotel_rooms'=any(p.capabilities),false)
 and coalesce(s.expected_checkout_at,(s.departure+p.checkout_time) at time zone p.timezone)>now()
 and exists(select 1 from public.bite_rooms r where r.id=g.room_id and r.property_id=g.property_id and r.active)
 and exists(select 1 from public.bite_folios f where f.stay_id=g.stay_id and f.property_id=g.property_id and f.status='open');
revoke all on private.bite_guest_push_eligible_v1 from public,anon,authenticated,service_role;

create function public.bite_guest_push_config_v1(p_token text,p_endpoint text default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare g private.bite_room_guest_sessions;c private.bite_guest_push_config;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 select * into c from private.bite_guest_push_config where property_id=g.property_id and enabled;
 if not found then return jsonb_build_object('enabled',false,'subscribed',false);end if;
 return jsonb_build_object('enabled',true,'public_key',c.public_key,'subscribed',exists(
 select 1 from private.bite_guest_push_eligible_v1 e where e.stay_id=g.stay_id and e.token_hash=g.token_hash
 and e.endpoint_hash=encode(sha256(convert_to(p_endpoint,'UTF8')),'hex')));
end $$;
create function public.bite_guest_push_set_v1(p_token text,p_endpoint text,p_enable boolean)
returns boolean language plpgsql security definer set search_path='' as $$
declare g private.bite_room_guest_sessions;h text;changed integer;
begin
 if not private.bite_guest_push_endpoint_ok_v1(p_endpoint) or p_enable is null then raise exception 'Invalid push subscription' using errcode='22023';end if;
 g:=private.bite_room_guest_assert_v1(p_token);
 -- Serialize device changes for this stay and revalidate after lock. No stay/property writes.
 perform 1 from private.bite_room_guest_sessions where stay_id=g.stay_id for update;
 g:=private.bite_room_guest_assert_v1(p_token);
 h:=encode(sha256(convert_to(p_endpoint,'UTF8')),'hex');
 if not p_enable then
  delete from private.bite_guest_push_devices where endpoint_hash=h and stay_id=g.stay_id and token_hash=g.token_hash;
  get diagnostics changed=row_count;
  return changed>0;
 end if;
 if not exists(select 1 from private.bite_guest_push_config where property_id=g.property_id and enabled) then raise exception 'Guest alerts unavailable' using errcode='42501';end if;
 -- Never move an active endpoint between stays. Reusing an expired/revoked link is safe.
 delete from private.bite_guest_push_devices d where d.endpoint_hash=h
 and not exists(select 1 from private.bite_guest_push_eligible_v1 e where e.endpoint_hash=d.endpoint_hash);
 if exists(select 1 from private.bite_guest_push_devices d where d.endpoint_hash=h and d.stay_id=g.stay_id and d.token_hash=g.token_hash) then return true;end if;
 if (select count(*) from private.bite_guest_push_devices where stay_id=g.stay_id)>=8 then raise exception 'Guest device limit reached' using errcode='22023';end if;
 insert into private.bite_guest_push_devices(endpoint_hash,endpoint,token_hash,stay_id,property_id,room_id)
 values(h,p_endpoint,g.token_hash,g.stay_id,g.property_id,g.room_id)
 on conflict(endpoint_hash) do nothing;
 get diagnostics changed=row_count;
 if changed<>1 then raise exception 'Device already linked to another active stay' using errcode='42501';end if;
 return true;
end $$;
-- Checkout / room transfer / token rotation deletes destination and pending alerts.
create function private.bite_guest_push_revoke_v1() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if new.token_hash is distinct from old.token_hash or new.revoked_at is not null
 or new.room_id is distinct from old.room_id or new.property_id is distinct from old.property_id then
  delete from private.bite_guest_push_devices where stay_id=old.stay_id;
 end if;
 return new;
exception when others then
 raise warning 'Guest alert cleanup failed; active-stay eligibility still denies dispatch';
 return new;
end $$;
create trigger bite_guest_push_revoke_v1 after update of token_hash,revoked_at,room_id,property_id
 on private.bite_room_guest_sessions for each row execute function private.bite_guest_push_revoke_v1();
-- Canonical business transitions only, within the same transaction. Alerts cannot block hotel operations.
create function private.bite_guest_push_enqueue_v1() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if old.status is not distinct from new.status or new.status not in('in_progress','ready','completed','cancelled') then return new;end if;
 if not exists(select 1 from private.bite_guest_push_config where property_id=new.property_id and enabled) then return new;end if;
 if not (exists(select 1 from private.bite_guest_food_requests q where q.task_id=new.id and q.property_id=new.property_id and q.stay_id=new.stay_id and q.room_id=new.room_id)
 or exists(select 1 from private.bite_guest_assistance_requests q where q.task_id=new.id and q.property_id=new.property_id and q.stay_id=new.stay_id and q.room_id=new.room_id)) then return new;end if;
 insert into private.bite_guest_push_outbox(task_id,endpoint_hash,token_hash,status)
 select new.id,d.endpoint_hash,d.token_hash,new.status from private.bite_guest_push_eligible_v1 d
 where d.stay_id=new.stay_id and d.property_id=new.property_id and d.room_id=new.room_id
 on conflict(task_id,endpoint_hash,token_hash,status) do nothing;
 return new;
exception when others then
 raise warning 'Guest alert enqueue failed; canonical hotel action preserved';
 return new;
end $$;
create trigger bite_guest_push_enqueue_v1 after update of status on public.bite_service_tasks
 for each row execute function private.bite_guest_push_enqueue_v1();

-- Dispatcher only. A lease avoids concurrent delivery; stale/expired events are not sent.
create function public.bite_guest_push_claim_v1(p_key text) returns table(id uuid,endpoint text,attempt integer)
language sql security definer set search_path='' as $$
 with candidates as (
 select o.id from private.bite_guest_push_outbox o
 join private.bite_guest_push_eligible_v1 d on d.endpoint_hash=o.endpoint_hash and d.token_hash=o.token_hash
 where not o.delivered and o.attempts<3 and o.created_at>now()-interval '15 minutes' and o.next_attempt<=now()
 and d.public_key=p_key order by o.created_at limit 20 for update of o skip locked
 ), leased as (
 update private.bite_guest_push_outbox o set attempts=o.attempts+1,next_attempt=now()+interval '2 minutes'
 from candidates c where o.id=c.id returning o.*
 )
 select o.id,d.endpoint,o.attempts from leased o join private.bite_guest_push_eligible_v1 d on d.endpoint_hash=o.endpoint_hash and d.token_hash=o.token_hash;
$$;
create function public.bite_guest_push_finish_v1(p_id uuid,p_attempt integer,p_result text) returns void
language plpgsql security definer set search_path='' as $$
declare h text; t text;
begin
 if p_result not in('sent','gone','retry') then raise exception 'Invalid result';end if;
 select endpoint_hash,token_hash into h,t from private.bite_guest_push_outbox where id=p_id and attempts=p_attempt and not delivered;
 if not found then return;end if;
 if p_result='gone' then delete from private.bite_guest_push_devices where endpoint_hash=h and token_hash=t;
 elsif p_result='sent' then update private.bite_guest_push_outbox set delivered=true where id=p_id;
 end if;
end $$;
-- Optional scheduler target: no cron installation. Requires Vault secret and explicit
-- current free-quota confirmation. Failed requests consume budget too; at most 100/day.
create function private.bite_guest_push_tick_v1() returns void
language plpgsql security definer set search_path='' as $$
declare secret text;gateway_jwt text;allowed integer;
begin
 delete from private.bite_guest_push_outbox where created_at<now()-interval '1 day';
 delete from private.bite_guest_push_devices d where not exists(select 1 from private.bite_guest_push_eligible_v1 e where e.endpoint_hash=d.endpoint_hash);
 delete from private.bite_guest_push_budget where day<current_date-31;
 if not exists(select 1 from private.bite_guest_push_outbox o where not o.delivered and o.attempts<3 and o.created_at>now()-interval '15 minutes' and o.next_attempt<=now()) then return;end if;
 select decrypted_secret into secret from vault.decrypted_secrets where name='bite_guest_push_dispatch_secret' limit 1;
 select decrypted_secret into gateway_jwt from vault.decrypted_secrets where name='bite_guest_push_dispatch_jwt' limit 1;
 if secret is null or length(secret)<32 or gateway_jwt is null
 or gateway_jwt !~ '^[A-Za-z0-9_-]+[.][A-Za-z0-9_-]+[.][A-Za-z0-9_-]+$' then return;end if;
 insert into private.bite_guest_push_budget as b(day,calls) values(current_date,1)
 on conflict(day) do update set calls=b.calls+1 where b.calls<100 returning calls into allowed;
 if allowed is null then return;end if;
 perform net.http_post(url:='https://wedbgpybbgsszcmffoha.supabase.co/functions/v1/bite-guest-push-dispatch',
 headers:=jsonb_build_object('Content-Type','application/json','x-bite-dispatch-secret',secret,'Authorization','Bearer '||gateway_jwt),body:='{}'::jsonb,timeout_milliseconds:=10000);
end $$;
revoke all on function private.bite_guest_push_endpoint_ok_v1(text),private.bite_guest_push_revoke_v1(),private.bite_guest_push_enqueue_v1(),private.bite_guest_push_tick_v1() from public,anon,authenticated,service_role;
revoke all on function public.bite_guest_push_config_v1(text,text),public.bite_guest_push_set_v1(text,text,boolean),public.bite_guest_push_claim_v1(text),public.bite_guest_push_finish_v1(uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.bite_guest_push_config_v1(text,text),public.bite_guest_push_set_v1(text,text,boolean) to anon,authenticated;
grant execute on function public.bite_guest_push_claim_v1(text),public.bite_guest_push_finish_v1(uuid,integer,text) to service_role;
commit;
