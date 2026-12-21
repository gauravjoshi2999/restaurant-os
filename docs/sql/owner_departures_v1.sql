-- Scoped hotel departures. No backfill, payment, job or property activation on install.
set local lock_timeout='3s';
create table private.bite_departure_settings (
 property_id uuid primary key references public.bite_properties(id) on delete cascade,
 revision uuid not null, approved_by uuid not null,
 auto_extend boolean not null default false, smart_extend boolean not null default false,
 owner_delay int not null check(owner_delay between 0 and 720),
 audit_time time not null check(audit_time<'24:00'),
 enabled_from timestamptz not null default now()
);
create table private.bite_departure_events (
 property_id uuid not null references public.bite_properties(id) on delete cascade,
 request_id uuid not null, stay_id uuid, actor uuid not null,
 kind text not null, details jsonb not null, outcome jsonb not null,
 occurred_at timestamptz not null default clock_timestamp(), primary key(property_id,request_id)
);
create index bite_departure_latest on private.bite_departure_events(property_id,stay_id,occurred_at desc);
create index bite_departure_actor on private.bite_departure_events(property_id,actor,occurred_at desc);
alter table private.bite_departure_settings enable row level security;
alter table private.bite_departure_events enable row level security;
revoke all on private.bite_departure_settings,private.bite_departure_events from public,anon,authenticated,service_role;

-- Only a reviewed owner or manager observation can correct the time used for a quote.
-- The invoice posting timestamp, prior ledger lines and closed business days stay immutable.
create function private.bite_departure_actual(p uuid,s uuid) returns timestamptz
 language sql stable security definer set search_path='' as $$
 select (outcome->>'actual')::timestamptz from private.bite_departure_events
 where property_id=p and stay_id=s and kind in ('left','unpaid','undo_left')
 order by occurred_at desc limit 1
$$;

-- Only for an explicit, reviewed tariff stored on this stay. Later changes do not re-price it.
create function private.bite_departure_fee(cfg jsonb,mins numeric) returns numeric
 language sql immutable set search_path='' as $$
 select case when mins<=0 then 0
  when mins>=(cfg->>'full_after')::int*60 and (cfg->>'full_fee')::numeric>0 then (cfg->>'full_fee')::numeric
  when mins>=(cfg->>'half_after')::int*60 and (cfg->>'half_fee')::numeric>0 then (cfg->>'half_fee')::numeric
  else ceil(mins/60)*coalesce((cfg->>'late_fee_per_hour')::numeric,0) end
$$;
CREATE OR REPLACE FUNCTION private.bite_policy_quote(p_stay uuid, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.bite_stays;pr public.bite_properties;f public.bite_folios;cfg jsonb;credit numeric:=0;credit_tax numeric:=0;late numeric:=0;hours numeric:=0;first_unused date;mins numeric;v jsonb;room_net numeric;tax_net numeric;
begin
 select * into strict s from public.bite_stays where id=p_stay;select * into strict pr from public.bite_properties where id=s.property_id;
 select * into strict f from public.bite_folios where stay_id=s.id;cfg:=s.policy_snapshot;
 if f.checkout_policy is not null then return f.checkout_policy;end if;
 if coalesce((cfg->>'reviewed')::boolean,false) then
  p_at:=coalesce(private.bite_departure_actual(s.property_id,s.id),p_at);
  first_unused:=(p_at at time zone pr.timezone)::date;
  if (p_at at time zone pr.timezone)::time>coalesce((cfg->>'checkout_time')::time,pr.checkout_time) then first_unused:=first_unused+1;end if;
  if first_unused<s.departure then
   if exists(select 1 from public.bite_folio_entries e where e.folio_id=f.id and e.category='room' and e.kind='charge' and e.status='confirmed' and e.policy_tag is null and e.service_from is null and not exists(select 1 from public.bite_folio_entries rv where rv.reversal_of=e.id)) and coalesce((cfg->>'unused_night_credit_percent')::numeric,0)>0 then raise exception 'Room-night allocation needs manual review before an early checkout credit';end if;
   select coalesce(sum(round(greatest(0,e.service_to-greatest(e.service_from,first_unused))*e.unit_rate*coalesce((cfg->>'unused_night_credit_percent')::numeric,0)/100,2)),0) into credit
   from public.bite_folio_entries e where e.folio_id=f.id and e.category='room' and e.kind='charge' and e.status='confirmed' and e.service_to>first_unused and not exists(select 1 from public.bite_folio_entries rv where rv.reversal_of=e.id);
   select greatest(0,coalesce(sum(case when kind='charge' then amount when kind in ('discount','reversal') then -amount else 0 end),0)),greatest(0,coalesce(sum(case when kind='charge' then tax_amount when kind in ('discount','reversal') then -tax_amount else 0 end),0)) into room_net,tax_net from public.bite_folio_entries where folio_id=f.id and category='room' and status='confirmed';
   credit:=least(credit,room_net);credit_tax:=least(round(credit*s.room_tax_rate/100,2),tax_net);
  end if;
  mins:=greatest(0,extract(epoch from (p_at-coalesce(s.standard_checkout_at,(s.departure+pr.checkout_time) at time zone pr.timezone)))/60-coalesce((cfg->>'grace_minutes')::integer,30));
  hours:=ceil(mins/60);
  if cfg->>'departure_tariff'='tiers_1' then
   if not s.late_fee_waived then late:=private.bite_departure_fee(cfg,mins);end if;
  else
  if hours>coalesce((cfg->>'max_late_hours')::integer,12) and coalesce((cfg->>'late_fee_per_hour')::numeric,0)>0 and not s.late_fee_waived then raise exception 'Extend the stay and review the rate before overdue checkout';end if;
  if not s.late_fee_waived then late:=hours*coalesce((cfg->>'late_fee_per_hour')::numeric,0);end if;
  end if;
 end if;
 v:=jsonb_build_object('early_credit',credit,'early_credit_tax',credit_tax,'late_fee',late,'late_tax',round(late*coalesce((cfg->>'fee_tax_rate')::numeric,0)/100,2),'started_late_hours',hours,'policy_reviewed',coalesce((cfg->>'reviewed')::boolean,false));
 return v||jsonb_build_object('quote_hash',md5(v::text),'quoted_at',p_at);
end $function$;
-- Errors requiring review must not take the rest of the front desk offline.
-- Checkout and apply_checkout_policy still call the strict function directly.
create function private.bite_departure_read_quote(s uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
begin
 return private.bite_policy_quote(s,now());
exception when raise_exception then
 if sqlerrm in ('Extend the stay and review the rate before overdue checkout','Room-night allocation needs manual review before an early checkout credit') then
  return '{"requires_review":true}'::jsonb;
 end if;
 raise;
end $$;

create function private.bite_departure_board(pid uuid) returns jsonb
 language plpgsql stable security definer set search_path='' as $$
declare cfg private.bite_departure_settings;p public.bite_properties;rows jsonb;last_review timestamptz;
begin
 select * into strict p from public.bite_properties where id=pid;
 select * into cfg from private.bite_departure_settings where property_id=pid;
 select max(occurred_at) into last_review from private.bite_departure_events where property_id=pid and kind='review';
 select coalesce(jsonb_object_agg(st.id,jsonb_build_object('event',ev.kind,'at',ev.occurred_at,
  'actual',private.bite_departure_actual(pid,st.id),'next',nx.arrives,
  'turnover',coalesce((st.policy_snapshot->>'turnover_minutes')::int,30),
  'standard',coalesce(st.standard_checkout_at,(st.departure+p.checkout_time) at time zone p.timezone),
  'extension_time',coalesce((st.policy_snapshot->>'checkout_time')::time,p.checkout_time),
  'locked',f.checkout_policy is not null or f.invoice_number is not null,
  'reviewed',coalesce((st.policy_snapshot->>'reviewed')::boolean,false))), '{}') into rows
 from public.bite_stays st join public.bite_folios f on f.stay_id=st.id and f.property_id=pid
 left join lateral (select kind,occurred_at from private.bite_departure_events where property_id=pid and stay_id=st.id order by occurred_at desc limit 1) ev on true
 left join lateral (select min(coalesce(z.scheduled_arrival_at,(z.arrival+p.checkin_time) at time zone p.timezone)) arrives
  from public.bite_stays z where z.property_id=pid and z.room_id=st.room_id and z.status='reserved' and z.departure>=st.departure) nx on true
 where st.property_id=pid and st.status='in_house';
 return jsonb_build_object('rooms',rows,
   'confirmed',array(select request_id from private.bite_departure_events where property_id=pid and actor=auth.uid() order by occurred_at desc limit 50),'reviewed_at',last_review,'checkout',p.checkout_time,
   'owner_delay',coalesce(cfg.owner_delay,30),'audit_time',coalesce(cfg.audit_time,'02:00'::time),
   'auto_extend',coalesce(cfg.auto_extend,false),'smart_extend',coalesce(cfg.smart_extend,false)) ||
 case when private.bite_property_role(pid)='owner' then jsonb_build_object('revision',cfg.revision,'policy',p.hotel_policy,'checkin',p.checkin_time) else '{}'::jsonb end;
end $$;

-- Never revive expired or revoked links. A room transfer still invalidates the previous link.
create function private.bite_departure_link_guard() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if new.revoked_at is null and private.bite_departure_actual(new.property_id,new.stay_id) is not null then
  raise exception 'Departure recorded. Review with the owner before issuing access';
 end if;
 return new;
end $$;
create trigger bite_departure_link_guard before insert or update on private.bite_room_guest_sessions for each row execute function private.bite_departure_link_guard();

create function private.bite_departure_stay_guard() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if old.status='in_house' and new.status='in_house' and
 (old.room_id,old.departure,old.expected_checkout_at) is distinct from (new.room_id,new.departure,new.expected_checkout_at) then
  if private.bite_departure_actual(old.property_id,old.id) is not null then raise exception 'Review recorded departure before changing this stay'; end if;
  if new.room_id=old.room_id and new.expected_checkout_at>old.expected_checkout_at and
   exists(select 1 from private.bite_departure_settings where property_id=old.property_id and smart_extend) then
   update private.bite_room_guest_sessions set expires_at=least(issued_at+interval '72 hours',new.expected_checkout_at)
    where stay_id=old.id and room_id=old.room_id and property_id=old.property_id and revoked_at is null
    and expires_at>clock_timestamp() and old.expected_checkout_at>clock_timestamp() and expires_at<new.expected_checkout_at;
  end if;
 end if;
 return new;
end $$;
create trigger bite_departure_stay_guard after update on public.bite_stays for each row execute function private.bite_departure_stay_guard();

-- Shared availability, turnover, invoice and open day checks, inside the same property lock.
create function private.bite_departure_check(pid uuid,sid uuid,until_at timestamptz) returns void
 language plpgsql security definer set search_path='' as $$
declare s public.bite_stays;p public.bite_properties;d date:=((now() at time zone 'Asia/Kolkata')-interval '11 hours')::date;
begin
 select * into strict p from public.bite_properties where id=pid for update;
 select * into strict s from public.bite_stays where id=sid and property_id=pid and status='in_house' for update;
 if until_at is null or until_at<=now() or until_at<=coalesce(s.expected_checkout_at,(s.departure+p.checkout_time) at time zone p.timezone)
 or private.bite_departure_actual(pid,sid) is not null then raise exception 'Check the new departure and guest status';end if;
 if not exists(select 1 from public.bite_rooms where property_id=pid and id=s.room_id and active and housekeeping<>'blocked')
 or exists(select 1 from public.bite_stays x where x.property_id=pid and x.room_id=s.room_id and x.id<>sid
   and x.status in ('reserved','in_house') and coalesce(x.expected_checkout_at,(x.departure+p.checkout_time) at time zone p.timezone)>coalesce(s.scheduled_arrival_at,(s.arrival+p.checkin_time) at time zone p.timezone)
   and coalesce(x.scheduled_arrival_at,(x.arrival+p.checkin_time) at time zone p.timezone)<until_at+make_interval(mins=>coalesce((s.policy_snapshot->>'turnover_minutes')::integer,30)))
 then raise exception 'Room conflict. Review the next arrival and cleaning time' using errcode='23P01';end if;
 perform 1 from public.bite_folios where property_id=pid and stay_id=sid and status='open' and checkout_policy is null and invoice_number is null and invoice_snapshot is null for update;
 if not found then raise exception 'Review the issued invoice or locked checkout terms';end if;
 perform private.owner_ops_assert_open_day(pid,d);
end $$;

-- Automatic night audit is separately authorized and never assumes a user's JWT.
-- It writes a single canonical service period at the agreed rate, never a receipt.
create function private.bite_departure_run(pid uuid) returns integer
 language plpgsql security definer set search_path='' as $$
declare cfg private.bite_departure_settings;p public.bite_properties;s public.bite_stays;
 f public.bite_folios;due timestamptz;cutoff timestamptz;finish timestamptz;n int:=0;
 event_key uuid;outcome jsonb;
begin
 select * into p from public.bite_properties where id=pid for update;
 if not found or p.business_type not in ('hybrid','hotel') or not coalesce(p.capabilities @> array['hotel_rooms','reservations','folios'],false) then return 0;end if;
 select * into cfg from private.bite_departure_settings where property_id=pid and auto_extend;
 if not found or not exists(select 1 from public.bite_property_members where property_id=pid and active and role='owner' and user_id=cfg.approved_by) then return 0;end if;
 for s in select * from public.bite_stays where property_id=pid and status='in_house' and departure<=(now() at time zone p.timezone)::date order by id for update loop
  due:=coalesce(s.expected_checkout_at,(s.departure+p.checkout_time) at time zone p.timezone);
  cutoff:=(s.departure+cfg.audit_time) at time zone p.timezone;
  if cutoff<=coalesce(s.standard_checkout_at,(s.departure+p.checkout_time) at time zone p.timezone) then cutoff:=cutoff+interval '1 day';end if;
  finish:=((s.departure+1)+coalesce((s.policy_snapshot->>'checkout_time')::time,p.checkout_time)) at time zone p.timezone;
  event_key:=md5(pid::text||':departure:'||s.id::text||':'||s.departure::text)::uuid;
  if now()<cutoff or due>now() or due<cfg.enabled_from or now()>=finish
    or private.bite_departure_actual(pid,s.id) is not null
    or exists(select 1 from private.bite_departure_events x where x.property_id=pid and (x.request_id=event_key
      or (x.stay_id=s.id and x.kind='hold' and x.outcome->>'departure'=s.departure::text))) then continue;end if;
  begin
   if s.day_use or s.departure-s.arrival>=365 or s.nightly_rate<=0 or cutoff<due+make_interval(mins=>coalesce((s.policy_snapshot->>'grace_minutes')::int,30)) then raise exception 'Manual review needed';end if;
   perform private.bite_departure_check(pid,s.id,finish);
   select * into strict f from public.bite_folios where stay_id=s.id and property_id=pid and status='open' for update;
   if exists(select 1 from public.bite_folio_entries e where e.folio_id=f.id and (e.status='pending' or (e.category='room' and e.kind='charge' and e.service_to>s.departure and not exists(select 1 from public.bite_folio_entries rv where rv.reversal_of=e.id)))) then raise exception 'Review folio';end if;
   insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,tax_rate,created_by,service_from,service_to,unit_rate)
    values(pid,f.id,'charge','room','Auto extend · 1 extra night',s.nightly_rate,round(s.nightly_rate*s.room_tax_rate/100,2),s.room_tax_rate,cfg.approved_by,s.departure,s.departure+1,s.nightly_rate);
   update public.bite_stays set departure=s.departure+1,standard_checkout_at=finish,expected_checkout_at=finish,late_fee_waived=false where property_id=pid and id=s.id;
   outcome:=jsonb_build_object('from',s.departure,'to',s.departure+1,'amount',s.nightly_rate);
   insert into private.bite_departure_events values(pid,event_key,s.id,cfg.approved_by,'auto',jsonb_build_object('revision',cfg.revision),outcome,clock_timestamp());
   n:=n+1;
  exception when others then
   insert into private.bite_departure_events values(pid,event_key,s.id,cfg.approved_by,'blocked','{}',jsonb_build_object('code',sqlstate),clock_timestamp());
  end;
 end loop;
 return n;
end $$;

-- One fixed, bounded job for opted-in properties only. The last opt-out removes it.
create function private.bite_departure_schedule() returns void
 language plpgsql security definer set search_path='' as $$
declare scheduled bigint;
begin
 perform pg_advisory_xact_lock(hashtextextended('bite.departure.schedule.v1',0));
 if not exists(select 1 from pg_extension where extname='pg_cron') then
  if exists(select 1 from private.bite_departure_settings where auto_extend) then raise exception 'Night audit scheduler unavailable';end if;
  return;
 end if;
 execute 'select jobid from cron.job where jobname=''bite-departures-v1'' and username=current_user' into scheduled;
 if exists(select 1 from private.bite_departure_settings where auto_extend) then
  if scheduled is null then
   execute $schedule$select cron.schedule('bite-departures-v1','*/15 * * * *','select private.bite_departure_run(property_id) from private.bite_departure_settings where auto_extend order by property_id')$schedule$;
  end if;
 elsif scheduled is not null then execute 'select cron.unschedule($1)' using scheduled;end if;
end $$;

create function private.bite_departure_command(pid uuid,op text,data jsonb,req uuid) returns jsonb
 language plpgsql security definer set search_path='' as $$
declare actor_id uuid:=auth.uid();role_name text;p public.bite_properties;s public.bite_stays;
 f public.bite_folios;cfg private.bite_departure_settings;prior private.bite_departure_events;
 tariff jsonb;reason text:=trim(coalesce(data->>'reason',''));actual timestamptz;
 sid uuid;until_at timestamptz;answer jsonb:='{"ok":true}';auto_on boolean;new_day date;
begin
 if actor_id is null or req is null or jsonb_typeof(data) is distinct from 'object' or pg_column_size(data)>5000
  or not private.bite_can(pid,'hotel_rooms') then raise exception 'Hotel access denied' using errcode='42501';end if;
 select * into strict p from public.bite_properties where id=pid for update;
 role_name:=private.bite_property_role(pid);
 if coalesce(role_name,'') not in ('owner','manager') or not private.bite_can(pid,'folios') or not private.bite_can(pid,'hotel_rooms')
  or (op='settings' and role_name<>'owner') or (op='extend' and not private.bite_staff_can(pid,'stay_manage'))
  or (op not in ('extend','settings') and not private.bite_staff_can(pid,'checkout'))
 then raise exception 'Owner or authorized manager required' using errcode='42501';end if;
 select * into prior from private.bite_departure_events where property_id=pid and request_id=req;
 if found then
  if prior.actor<>actor_id or prior.kind is distinct from op or prior.details<>data then raise exception 'Request ID reused';end if;
  return prior.outcome;
 end if;
 select * into cfg from private.bite_departure_settings where property_id=pid;
 if op='settings' then
  if cfg.revision is distinct from (data->>'revision')::uuid or data->'previous' is distinct from p.hotel_policy or
    (data->>'previous_time')::time is distinct from p.checkout_time then raise exception 'Policy changed. Reload and review';end if;
  if not coalesce((data->>'audit_time')~'^([01][0-9]|2[0-3]):(00|15|30|45)$',false)
    or (data->>'audit_time')::time=(data->>'checkout')::time
    or jsonb_typeof(data->'auto') is distinct from 'boolean' or jsonb_typeof(data->'smart') is distinct from 'boolean'
    or data->'approved' is distinct from 'true'::jsonb then raise exception 'Review audit time and settings';end if;
  auto_on:=(data->>'auto')::boolean;
  if auto_on and data->'accept_rent' is distinct from 'true'::jsonb then raise exception 'Automatic rent must be explicitly authorized';end if;
  if not coalesce((p.hotel_policy->>'reviewed')::boolean,false) and
    (coalesce((p.hotel_policy->>'early_checkin_fee')::numeric,0)>0 or coalesce((p.hotel_policy->>'unused_night_credit_percent')::numeric,0)>0) then
   raise exception 'Review existing arrival and early-departure terms before enabling fees';
  end if;
  tariff:=p.hotel_policy||jsonb_build_object('reviewed',true,'departure_tariff','tiers_1',
    'grace_minutes',(data->>'grace')::int,'late_fee_per_hour',(data->>'hourly')::numeric,
    'half_after',(data->>'half_after')::int,'full_after',(data->>'full_after')::int,
    'half_fee',(data->>'half_fee')::numeric,'full_fee',(data->>'full_fee')::numeric);
  if not coalesce(private.bite_policy_valid(tariff) and (data->>'grace')::int between 0 and 240
   and (data->>'hourly')::numeric between 0 and 1000000 and (data->>'half_after')::int between 1 and 23
   and (data->>'full_after')::int between (data->>'half_after')::int+1 and 24
   and (data->>'half_fee')::numeric between 0 and 1000000 and (data->>'full_fee')::numeric between 0 and 1000000
   and round((data->>'half_fee')::numeric,2)=(data->>'half_fee')::numeric and round((data->>'full_fee')::numeric,2)=(data->>'full_fee')::numeric
   and ((data->>'half_fee')::numeric=0 or (data->>'half_fee')::numeric>=(data->>'hourly')::numeric*(data->>'half_after')::int)
   and ((data->>'full_fee')::numeric=0 or (data->>'full_fee')::numeric>=case when (data->>'half_fee')::numeric>0 then (data->>'half_fee')::numeric else (data->>'hourly')::numeric*(data->>'full_after')::int end),false)
   then raise exception 'Review fees and thresholds. A later tier cannot cost less';end if;
  perform private.bite_property_command(pid,'policy_save',jsonb_build_object('policy',tariff,'checkin_time',to_char(p.checkin_time,'HH24:MI'),'checkout_time',data->>'checkout'),gen_random_uuid());
  insert into private.bite_departure_settings values(pid,req,actor_id,auto_on,(data->>'smart')::boolean,(data->>'owner_delay')::int,(data->>'audit_time')::time,now())
  on conflict(property_id) do update set revision=req,approved_by=actor_id,auto_extend=auto_on,smart_extend=excluded.smart_extend,
   owner_delay=excluded.owner_delay,audit_time=excluded.audit_time,enabled_from=case when auto_on and cfg.auto_extend then cfg.enabled_from else now() end;
  if coalesce(cfg.auto_extend,false)<>auto_on then perform private.bite_departure_schedule();end if;
 elsif op='review' then
  if exists(select 1 from public.bite_stays t where t.property_id=pid and t.status='in_house'
   and coalesce(t.expected_checkout_at,(t.departure+p.checkout_time) at time zone p.timezone)<=now())
  then raise exception 'Resolve all overdue departures before completing the night review';end if;
 elsif op in ('extend','late','left','unpaid','hold','undo_left') then
  sid:=(data->>'id')::uuid;
  if length(reason) not between 3 and 200 then raise exception 'A reason of 3 to 200 characters is required';end if;
  select * into strict s from public.bite_stays where property_id=pid and id=sid and status='in_house' for update;
  if s.owner_pro_version is distinct from (data->>'version')::bigint then raise exception 'Stay changed. Review again';end if;
  select * into strict f from public.bite_folios where property_id=pid and stay_id=sid and status='open' for update;
  if op='extend' then
   new_day:=(data->>'departure')::date;
   if s.day_use or new_day<=s.departure or new_day-s.arrival>365 or (data->>'rate')::numeric is distinct from s.nightly_rate
    then raise exception 'Review changed rate or day use in stay amendment';end if;
   until_at:=(new_day+coalesce((s.policy_snapshot->>'checkout_time')::time,p.checkout_time)) at time zone p.timezone;
   perform private.bite_departure_check(pid,sid,until_at);
   perform private.bite_property_command(pid,'extend',jsonb_build_object('id',sid,'departure',new_day,'nightly_rate',s.nightly_rate,'reason',reason),gen_random_uuid());
   answer:=answer||jsonb_build_object('departure',new_day,'totals',private.bite_folio_totals(f.id));
  elsif op='late' then
   until_at:=(data->>'until')::timestamp at time zone p.timezone;
   perform private.bite_departure_check(pid,sid,until_at);
   perform private.bite_property_command(pid,'late_checkout',jsonb_build_object('id',sid,'until',data->>'until','waive_fee',data->'waive'='true'::jsonb,'reason',reason),gen_random_uuid());
   answer:=answer||jsonb_build_object('quote',private.bite_departure_read_quote(sid));
  else
   if op in ('left','unpaid') then
    actual:=(data->>'actual')::timestamp at time zone p.timezone;
    if actual is null or actual>clock_timestamp() or actual<coalesce(s.checked_in_at,s.scheduled_arrival_at,(s.arrival+p.checkin_time) at time zone p.timezone)
     or f.checkout_policy is not null or f.invoice_number is not null or private.bite_departure_actual(pid,sid) is not null
    then raise exception 'Review actual departure, current stay and finalized policy';end if;
    if op='unpaid' and (private.bite_folio_totals(f.id)->>'balance')::numeric<=0 then raise exception 'No pending amount';end if;
    update private.bite_room_guest_sessions set revoked_at=clock_timestamp() where property_id=pid and stay_id=sid and revoked_at is null;
    answer:=answer||jsonb_build_object('actual',actual);
   elsif op='undo_left' then
    if private.bite_departure_actual(pid,sid) is null or f.checkout_policy is not null then raise exception 'Review current departure and policy';end if;
   else
    if private.bite_departure_actual(pid,sid) is not null then raise exception 'Departure already recorded';end if;
    answer:=answer||jsonb_build_object('departure',s.departure);
   end if;
   -- Advance the existing version on non-financial decisions too.
   update public.bite_stays set owner_pro_version=owner_pro_version+1 where property_id=pid and id=sid;
  end if;
 else raise exception 'Unsupported departure action';end if;
 insert into private.bite_departure_events values(pid,req,sid,actor_id,op,data,answer,clock_timestamp());
 return answer;
end $$;
create function public.bite_departure_command(p_property uuid,p_action text,p_payload jsonb,p_request uuid) returns jsonb
 language sql security invoker set search_path='' as $$select private.bite_departure_command(p_property,p_action,p_payload,p_request)$$;
CREATE OR REPLACE FUNCTION private.bite_owner_pro_hotel_workspace(p_property uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;begin
 if auth.uid() is null or not private.bite_can(p_property,'membership') then raise exception 'Property access denied' using errcode='42501';end if;
 v:=private.bite_hotel_workspace(p_property);
 v:=v||jsonb_build_object('show_housekeeping',coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p_property),false),'assignment_members',coalesce(v->'task_members','[]'::jsonb),'server_time',now());
 if private.bite_can(p_property,'folios') then
  if not private.bite_can(p_property,'reservations') then
   v:=v||jsonb_build_object('stays',(select coalesce(jsonb_agg(jsonb_build_object('id',s.id,'property_id',s.property_id,'room_id',s.room_id,'guest_id',s.guest_id,'group_id',s.group_id,'arrival',s.arrival,'departure',s.departure,'day_use',s.day_use,'status',s.status,'nightly_rate',s.nightly_rate,'room_tax_rate',s.room_tax_rate,'adults',s.adults,'children',s.children,'scheduled_arrival_at',s.scheduled_arrival_at,'expected_checkout_at',s.expected_checkout_at,'arrival_time',s.arrival_time,'owner_pro_version',s.owner_pro_version)),'[]') from public.bite_stays s where s.property_id=p_property));
  end if;
  if not private.bite_can(p_property,'guest_register') then
   v:=v||jsonb_build_object('guests',(select coalesce(jsonb_agg(jsonb_build_object('id',g.id,'full_name',g.full_name)),'[]') from public.bite_guests g where g.property_id=p_property));
  end if;
  if not private.bite_can(p_property,'hotel_rooms') then
   v:=v||jsonb_build_object('rooms',(select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'number',r.number,'room_type',r.room_type,'active',r.active)),'[]') from public.bite_rooms r where r.property_id=p_property));
  end if;
  v:=v||jsonb_build_object('payers',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at),'[]') from public.bite_folio_payers x where property_id=p_property),
   'payer_allocations',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.bite_folio_payer_allocations x where property_id=p_property),
   'refund_links',(select coalesce(jsonb_agg(to_jsonb(x)),'[]') from public.bite_folio_refund_links x where property_id=p_property),
   'checkout_quotes',(select coalesce(jsonb_object_agg(s.id,private.bite_departure_read_quote(s.id)),'{}') from public.bite_stays s join public.bite_folios f on f.stay_id=s.id and f.property_id=s.property_id where s.property_id=p_property and s.status='in_house' and f.status='open' and f.checkout_policy is null));
 end if;
 if private.bite_property_role(p_property)in('owner','manager') and private.bite_can(p_property,'guest_register') then
  v:=v||jsonb_build_object('historical',(select coalesce(jsonb_agg(case when private.bite_can(p_property,'folios')then to_jsonb(h)else to_jsonb(h)-array['amount','received_amount','received_date','payment_method']end order by h.record_date desc),'[]')from public.bite_owner_historical_entries h where h.property_id=p_property and h.entry_kind='room'));
 end if;
 if private.bite_can(p_property,'guest_register') then
  v:=v||jsonb_build_object('owner_events',(select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]') from public.bite_owner_pro_hotel_events x where property_id=p_property and (kind in('book','guest_note','guest_edit','room_note','room_move','task_save','task_complete') or private.bite_can(p_property,'folios'))));
 end if;
 if private.bite_can(p_property,'hotel_rooms') and (private.bite_can(p_property,'reservations') or private.bite_can(p_property,'folios')) then
  v:=v||jsonb_build_object('departures',private.bite_departure_board(p_property));
 end if;
 return v;
end $function$;
CREATE OR REPLACE FUNCTION private.bite_room_guest_view_v1(p_token text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare g private.bite_room_guest_sessions;p public.bite_properties;outlets jsonb:='[]'::jsonb;bill jsonb;totals jsonb;fid uuid;
begin
 g:=private.bite_room_guest_assert_v1(p_token);
 select * into strict p from public.bite_properties where id=g.property_id;
 outlets:=private.bite_room_food_outlets_v1(g.property_id);
 -- Same canonical totals as Owner checkout, restricted to the current open
 -- folio. No raw folio identity, payment account, personal data or writes.
 if 'folios'=any(p.capabilities) then
  select id into strict fid from public.bite_folios where property_id=g.property_id and stay_id=g.stay_id and status='open';
  totals:=private.bite_folio_totals(fid);
  bill:=jsonb_build_object('charges',totals->'charges','paid',totals->'paid','balance',totals->'balance','deposit_held',totals->'deposit_held');
 end if;
 return jsonb_build_object('property',jsonb_build_object('name',p.name,'phone',p.phone),
  'room_number',(select number from public.bite_rooms where id=g.room_id and property_id=g.property_id),
  'checkout_at',(select coalesce(x.expected_checkout_at,(x.departure+p.checkout_time) at time zone p.timezone) from public.bite_stays x where x.id=g.stay_id and x.property_id=g.property_id),
  'server_now',now(),'bill',bill,'expires_at',g.expires_at,'food_enabled',jsonb_array_length(outlets)>0,'outlets',outlets,
  'services',jsonb_build_array('water','assistance','checkout')||
  case when 'housekeeping'=any(p.capabilities) and coalesce((select show_housekeeping from public.bite_property_ui_preferences where property_id=p.id),false) then '["housekeeping"]'::jsonb else '[]'::jsonb end);
end $function$;
revoke all on function private.bite_departure_actual(uuid,uuid) from public, anon, authenticated, service_role;
revoke all on function private.bite_departure_fee(jsonb,numeric) from public, anon, authenticated, service_role;
revoke all on function private.bite_departure_read_quote(uuid) from public, anon, authenticated, service_role;
revoke all on function private.bite_departure_board(uuid) from public, anon, authenticated, service_role;
revoke all on function private.bite_departure_link_guard() from public, anon, authenticated, service_role;
revoke all on function private.bite_departure_stay_guard() from public, anon, authenticated, service_role;
revoke all on function private.bite_departure_check(uuid,uuid,timestamptz) from public, anon, authenticated, service_role;
revoke all on function private.bite_departure_run(uuid) from public, anon, authenticated, service_role;
revoke all on function private.bite_departure_schedule() from public, anon, authenticated, service_role;
revoke all on function private.bite_departure_command(uuid,text,jsonb,uuid) from public, anon, authenticated, service_role;

grant execute on function private.bite_departure_command(uuid,text,jsonb,uuid) to authenticated;
revoke all on function public.bite_departure_command(uuid,text,jsonb,uuid) from public,anon,service_role;
grant execute on function public.bite_departure_command(uuid,text,jsonb,uuid) to authenticated;
notify pgrst, 'reload schema';
