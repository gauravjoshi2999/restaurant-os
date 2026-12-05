-- BITE Owner: reviewed, append-only release of legacy cash locks.
-- This migration does not delete, unlock, or overwrite either legacy snapshot.
-- A new versioned owner_cash_closings row is required for every subsequent close.
-- All source guards retain their original authorization, date and online-order rules.
begin;

create table private.owner_legacy_cash_reopens(
 id uuid primary key default gen_random_uuid(),
 property_id uuid not null references public.bite_properties(id),
 day date not null,
 request_id uuid not null unique,
 actor_id uuid not null references auth.users(id),
 reason text not null check(length(btrim(reason)) between 8 and 2000),
 source_hash text not null,
 sources jsonb not null check(jsonb_typeof(sources)='array' and jsonb_array_length(sources)>0),
 created_at timestamptz not null default now(),
 unique(property_id,day)
);
create table private.owner_legacy_cash_reopen_sources(
 reopen_id uuid not null references private.owner_legacy_cash_reopens(id),
 source_kind text not null check(source_kind in('restaurant','property')),
 source_id uuid not null,
 restaurant_id uuid references public.restaurants(id),
 snapshot jsonb not null,
 primary key(source_kind,source_id)
);
alter table private.owner_legacy_cash_reopens enable row level security;
alter table private.owner_legacy_cash_reopen_sources enable row level security;
revoke all on private.owner_legacy_cash_reopens,private.owner_legacy_cash_reopen_sources from public,anon,authenticated;
alter table private.owner_cash_closings add column legacy_reopen_id uuid references private.owner_legacy_cash_reopens(id);
alter table private.owner_cash_closings add column closing_version integer;
with numbered as(select id,row_number()over(partition by property_id,day order by created_at,id)::integer n from private.owner_cash_closings)
update private.owner_cash_closings c set closing_version=n.n from numbered n where n.id=c.id;
alter table private.owner_cash_closings alter column closing_version set not null;
alter table private.owner_cash_closings add constraint owner_cash_closing_version_positive check(closing_version>0);
create unique index owner_cash_closing_version on private.owner_cash_closings(property_id,day,closing_version);

create function private.owner_legacy_cash_unreleased(p_kind text,p_id uuid)returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from private.owner_legacy_cash_reopen_sources s where s.source_kind=p_kind and s.source_id=p_id)
$$;
-- Boolean-only private-schema helper: invoker legacy guards keep their original
-- table RLS/ACL. This never returns another tenant's snapshot or amounts.
create function private.owner_legacy_cash_lock_active(p_kind text,p_id uuid)returns boolean
language sql stable security definer set search_path='' as $$
 select not exists(select 1 from private.owner_legacy_cash_reopen_sources s where s.source_kind=p_kind and s.source_id=p_id)
 or exists(select 1 from private.owner_legacy_cash_reopen_sources s
 join private.owner_legacy_cash_reopens r on r.id=s.reopen_id
 join private.owner_cash_closings c on c.property_id=r.property_id and c.day=r.day and c.locked
 where s.source_kind=p_kind and s.source_id=p_id)
$$;
revoke all on function private.owner_legacy_cash_unreleased(text,uuid),private.owner_legacy_cash_lock_active(text,uuid) from public,anon;
grant execute on function private.owner_legacy_cash_lock_active(text,uuid) to authenticated,service_role;

create function private.owner_legacy_cash_sources(p_property uuid,p_day date)returns jsonb
language sql stable security definer set search_path='' set timezone='UTC' as $$
 select coalesce(jsonb_agg(x.value order by x.kind,x.id),'[]')from(
 select 'restaurant'::text kind,c.id,jsonb_build_object('id',c.id,'kind','restaurant','restaurantId',c.restaurant_id,
 'day',c.close_date,'source','Restaurant cashbook','expectedPaise',round(c.expected_cash*100),
 'countedPaise',round(c.counted_cash*100),'snapshot',to_jsonb(c)) value
 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id
 where o.property_id=p_property and c.close_date=p_day and private.owner_legacy_cash_unreleased('restaurant',c.id)
 union all
 select 'property',c.id,jsonb_build_object('id',c.id,'kind','property','restaurantId',null,
 'day',c.shift_date,'source','Property shift','expectedPaise',round(coalesce((c.lock_review->>'expected_cash')::numeric,c.expected_cash)*100),
 'countedPaise',round(coalesce((c.lock_review->>'counted_cash')::numeric,c.counted_cash)*100),'snapshot',to_jsonb(c))
 from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date=p_day and c.locked
 and private.owner_legacy_cash_unreleased('property',c.id)
 )x
$$;
create function private.owner_legacy_cash_can_reopen(p_property uuid,p_sources jsonb)returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and not public.is_platform_admin()
 and private.bite_property_role(p_property)='owner'
 and private.bite_can(p_property,'reporting') and private.bite_staff_can(p_property,'close_day')
 and not exists(select 1 from public.bite_property_outlets o where o.property_id=p_property
 and (exists(select 1 from jsonb_array_elements(p_sources)s where s->>'kind'='property')
 or exists(select 1 from jsonb_array_elements(p_sources)s where s->>'restaurantId'=o.restaurant_id::text))
 and not public.has_restaurant_role(o.restaurant_id,array['owner']))
$$;
revoke all on function private.owner_legacy_cash_sources(uuid,date),private.owner_legacy_cash_can_reopen(uuid,jsonb) from public,anon,authenticated;

-- A single lock order for source edits, reopen and reclose: affected property
-- rows first, then outlet/day keys (sorted), then property cash keys (sorted).
-- Callers take the property rows before invoking this advisory-lock helper.
-- No GUC authorizes a write.
create function private.owner_cash_lock_days(p_properties uuid[],p_restaurants uuid[],p_days date[])returns void
language plpgsql security definer set search_path='' as $$declare k bigint;begin
 for k in select distinct hashtextextended('bite.cashbook.day.v1|'||r.id::text||'|'||d.day::text,0)
 from(select unnest(coalesce(p_restaurants,'{}'))id union select restaurant_id from public.bite_property_outlets where property_id=any(coalesce(p_properties,'{}')))r
 cross join unnest(coalesce(p_days,'{}'))d(day)where r.id is not null and d.day is not null order by 1
 loop perform pg_advisory_xact_lock(k);end loop;
 for k in select distinct hashtextextended('owner_ops_cash:'||p.id::text,0)from unnest(coalesce(p_properties,'{}'))p(id)where p.id is not null order by 1
 loop perform pg_advisory_xact_lock(k);end loop;
end$$;
revoke all on function private.owner_cash_lock_days(uuid[],uuid[],date[])from public,anon,authenticated;

create or replace function private.owner_ops_assert_open_day(p_property uuid,p_day date)returns void
language plpgsql security definer set search_path='' as $$begin
 perform private.owner_cash_lock_days(array[p_property],'{}',array[p_day]);
 if exists(select 1 from private.owner_cash_closings where property_id=p_property and day=p_day and locked)
 then raise exception 'This business day is locked. Reopen its reviewed closing before changing source records.'using errcode='23514';end if;
end$$;
revoke all on function private.owner_ops_assert_open_day(uuid,date)from public,anon,authenticated;

-- Runs before the existing source guards. It establishes the common lock order
-- and enforces active locks even if a legacy reset session flag was supplied.
-- Timestamp legacy guards retain their calendar day; modern cash guards retain
-- their 11:00 Asia/Kolkata financial bucket. Provider order activation is exempt.
create function private.owner_cash_source_lock_guard()returns trigger
language plpgsql security definer set search_path='' as $$
declare j jsonb;rows jsonb:='[]';rids uuid[]:='{}';pids uuid[]:='{}';days date[]:='{}';rid uuid;pid uuid;d date;financial_day date;prop uuid;
begin
 if TG_TABLE_NAME not in('orders','restaurant_expenses','restaurant_purchases','restaurant_cashbook_manual_entries',
 'restaurant_order_payments','restaurant_order_refunds','restaurant_employee_payments','restaurant_customer_ledger_entries',
 'restaurant_supplier_payments','bite_folio_entries','bite_property_expenses','bite_daily_book_entries')then raise exception 'Unsupported cash source trigger';end if;
 if TG_OP<>'INSERT'then rows:=rows||jsonb_build_array(to_jsonb(old));end if;
 if TG_OP<>'DELETE'then rows:=rows||jsonb_build_array(to_jsonb(new));end if;
 for j in select value from jsonb_array_elements(rows)loop
  if TG_TABLE_NAME='orders'and coalesce(j->>'channel','')not like 'POS - %'then continue;end if;
  rid:=nullif(j->>'restaurant_id','')::uuid;pid:=nullif(j->>'property_id','')::uuid;
  d:=case when TG_ARGV[0]in('order_date','created_at')then((j->>TG_ARGV[0])::timestamptz at time zone 'Asia/Kolkata')::date else(j->>TG_ARGV[0])::date end;
  financial_day:=case when TG_ARGV[0]in('created_at','order_date')then private.owner_ops_business_day((j->>TG_ARGV[0])::timestamptz)else d end;
  if d is null then raise exception 'Cash source date required';end if;
  if rid is not null then rids:=array_append(rids,rid);pids:=pids||array(select property_id from public.bite_property_outlets where restaurant_id=rid);end if;
  if pid is not null then pids:=array_append(pids,pid);end if;days:=days||array[d,financial_day];
 end loop;
 -- Existing staff guards and commands take the property row too. Take it first
 -- for every source so a cashier cannot invert closing's row/day lock order.
 for prop in select distinct unnest(pids)order by 1 loop perform 1 from public.bite_properties where id=prop for update;end loop;
 perform private.owner_cash_lock_days(pids,rids,days);
 for j in select value from jsonb_array_elements(rows)loop
  if TG_TABLE_NAME='orders'and coalesce(j->>'channel','')not like 'POS - %'then continue;end if;
  rid:=nullif(j->>'restaurant_id','')::uuid;pid:=nullif(j->>'property_id','')::uuid;
  d:=case when TG_ARGV[0]in('order_date','created_at')then((j->>TG_ARGV[0])::timestamptz at time zone 'Asia/Kolkata')::date else(j->>TG_ARGV[0])::date end;
  financial_day:=case when TG_ARGV[0]in('created_at','order_date')then private.owner_ops_business_day((j->>TG_ARGV[0])::timestamptz)else d end;
  if rid is not null and exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=rid and c.close_date=d and private.owner_legacy_cash_lock_active('restaurant',c.id))then
   raise exception 'Restaurant cashbook day is locked. Reopen its reviewed closing before changing records.'using errcode='23514';end if;
  for prop in select pid where pid is not null union select property_id from public.bite_property_outlets where restaurant_id=rid loop
   if exists(select 1 from public.bite_property_shift_closings c where c.property_id=prop and c.shift_date=d and c.locked and private.owner_legacy_cash_lock_active('property',c.id))
   or exists(select 1 from private.owner_cash_closings c where c.property_id=prop and c.day=financial_day and c.locked)
   then raise exception 'Property business day is locked. Reopen its reviewed closing before changing records.'using errcode='23514';end if;
  end loop;
 end loop;
 if TG_OP='DELETE'then return old;end if;return new;
end$$;
revoke all on function private.owner_cash_source_lock_guard()from public,anon,authenticated;
do $$declare t text;d text;begin
 for t,d in select * from(values('orders','order_date'),('restaurant_expenses','expense_date'),('restaurant_purchases','purchase_date'),
 ('restaurant_cashbook_manual_entries','entry_date'),('restaurant_order_payments','payment_date'),('restaurant_order_refunds','refund_date'),
 ('restaurant_employee_payments','payment_date'),('restaurant_customer_ledger_entries','entry_date'),('restaurant_supplier_payments','payment_date'),
 ('bite_folio_entries','created_at'),('bite_property_expenses','expense_date'),('bite_daily_book_entries','entry_date'))v(t,d)loop
  if to_regclass('public.'||t)is null then raise exception 'Required canonical source missing: %',t;end if;
  execute format('create trigger aaa_owner_cash_source_lock before insert or update or delete on public.%I for each row execute function private.owner_cash_source_lock_guard(%L)',t,d);
 end loop;
end$$;

create function private.owner_legacy_cash_snapshot_immutable()returns trigger
language plpgsql security definer set search_path='' as $$begin
 if TG_TABLE_NAME='bite_property_shift_closings'and TG_OP='UPDATE'and not coalesce((to_jsonb(old)->>'locked')::boolean,false)and coalesce((to_jsonb(new)->>'locked')::boolean,false)
 and(to_jsonb(new)-array['locked','locked_at','locked_by','lock_review'])=(to_jsonb(old)-array['locked','locked_at','locked_by','lock_review'])
 and private.owner_legacy_cash_unreleased('property',old.id)then return new;end if;
 raise exception 'Legacy closing snapshots are immutable. Use the reviewed reopen and new-version closing protocol.'using errcode='23514';
end$$;
create trigger owner_legacy_cash_snapshot_immutable before update or delete on public.restaurant_cashbook_closings for each row execute function private.owner_legacy_cash_snapshot_immutable();
create trigger owner_legacy_cash_snapshot_immutable before update or delete on public.bite_property_shift_closings for each row execute function private.owner_legacy_cash_snapshot_immutable();
create function private.owner_legacy_cash_audit_immutable()returns trigger language plpgsql set search_path='' as $$begin raise exception 'Cash reopening audit is append-only'using errcode='23514';end$$;
create trigger owner_legacy_cash_audit_immutable before update or delete on private.owner_legacy_cash_reopens for each row execute function private.owner_legacy_cash_audit_immutable();
create trigger owner_legacy_cash_audit_immutable before update or delete on private.owner_legacy_cash_reopen_sources for each row execute function private.owner_legacy_cash_audit_immutable();
revoke all on function private.owner_legacy_cash_snapshot_immutable(),private.owner_legacy_cash_audit_immutable()from public,anon,authenticated;

create function private.owner_legacy_cash_reopen(p_property uuid,p_day date,p_request uuid,p_payload jsonb)returns jsonb
language plpgsql security definer set search_path='' as $$declare sources jsonb;s jsonb;rid uuid;id uuid;hash text;reason text:=btrim(coalesce(p_payload->>'reason',p_payload->>'note',''));begin
 if auth.uid()is null or private.bite_property_role(p_property)<>'owner'or public.is_platform_admin()then raise exception 'Only the active property Owner can reopen legacy cash locks'using errcode='42501';end if;
 if p_day is null or p_day>(now()at time zone 'Asia/Kolkata')::date or p_request is null or length(reason)not between 8 and 2000
 or not coalesce((p_payload->>'reviewed')in('on','true'),false)then raise exception 'Review all source closings and enter a clear reason of at least 8 characters';end if;
 perform private.owner_cash_lock_days(array[p_property],'{}',array[p_day]);
 sources:=private.owner_legacy_cash_sources(p_property,p_day);hash:=md5(sources::text);
 if jsonb_array_length(sources)=0 then raise exception 'No active legacy closing remains; refresh closing history';end if;
 if not private.owner_legacy_cash_can_reopen(p_property,sources)then raise exception 'Property Owner and Owner access to every affected outlet are required'using errcode='42501';end if;
 if hash is distinct from p_payload->>'legacySourceHash'then raise exception 'Legacy closings changed; refresh and review every source again'using errcode='40001';end if;
 if exists(select 1 from private.owner_cash_closings where property_id=p_property and day=p_day and locked)then raise exception 'Reopen the current versioned closing first';end if;
 insert into private.owner_legacy_cash_reopens(property_id,day,request_id,actor_id,reason,source_hash,sources)
 values(p_property,p_day,p_request,auth.uid(),reason,hash,sources)returning owner_legacy_cash_reopens.id into id;
 for s in select value from jsonb_array_elements(sources)loop
  insert into private.owner_legacy_cash_reopen_sources(reopen_id,source_kind,source_id,restaurant_id,snapshot)
  values(id,s->>'kind',(s->>'id')::uuid,nullif(s->>'restaurantId','')::uuid,s->'snapshot');
 end loop;
 return jsonb_build_object('id',id,'day',p_day,'releasedCount',jsonb_array_length(sources),'legacyReopenId',id);
end$$;
revoke all on function private.owner_legacy_cash_reopen(uuid,date,uuid,jsonb)from public,anon,authenticated;

create function private.owner_cash_closing_version_guard()returns trigger
language plpgsql security definer set search_path='' as $$declare release_id uuid;n integer;begin
 perform private.owner_cash_lock_days(array[new.property_id],'{}',array[new.day]);
 select id into release_id from private.owner_legacy_cash_reopens where property_id=new.property_id and day=new.day;
 if new.legacy_reopen_id is distinct from release_id then raise exception 'Closing lineage changed; review the reopened day again'using errcode='40001';end if;
 select coalesce(max(closing_version),0)+1 into n from private.owner_cash_closings where property_id=new.property_id and day=new.day;
 if release_id is not null then n:=greatest(n,2);end if;
 if new.closing_version is not null and new.closing_version<>n then raise exception 'Closing version changed; review again';end if;
 new.closing_version:=n;return new;
end$$;
create trigger owner_cash_closing_version_guard before insert on private.owner_cash_closings for each row execute function private.owner_cash_closing_version_guard();
revoke all on function private.owner_cash_closing_version_guard()from public,anon,authenticated;

-- Patch only verified read consumers. Derived tables preserve aliases, caller
-- RLS and SECURITY INVOKER/DEFINER attributes. No authorization body is replaced.
do $$declare f text;p regprocedure;src text;patched text;begin
 for f in select unnest(array[
 'public.cashbook_guard_source_day()','public.guard_cashbook_manual_entry()','public.guard_cashbook_source_date()',
 'public.guard_employee_payment()','public.guard_restaurant_order_payment()','public.guard_restaurant_order_refund()',
 'public.record_restaurant_khata_receipt(uuid,uuid,numeric,date,text,uuid,text,text,boolean)',
 'public.record_restaurant_supplier_payment(uuid,uuid,numeric,date,text,uuid,text)',
 'public.replace_unpaid_pos_order(uuid,uuid,text,text,text,jsonb,numeric,text,date,text,text,text)',
 'public.void_unpaid_pos_order(uuid,text)',
 'private.bite_guard_combined_restaurant_day()','private.bite_guard_combined_hotel_day()',
 'private.bite_front_desk_command(uuid,text,jsonb,uuid)',
 'private.bite_hotel_account_command_before_staff_permissions(uuid,text,jsonb,uuid)',
 'private.bite_owner_pro_hotel_command(uuid,text,jsonb,uuid)'])loop
  p:=to_regprocedure(f);
  -- Some deployed outlets predate the optional serialization patch. The new
  -- mandatory source trigger above supplies its locking/checks in either case.
  if p is null and f='public.cashbook_guard_source_day()'then continue;end if;
  if p is null then raise exception 'Required legacy lock consumer missing: %',f;end if;
  src:=pg_get_functiondef(p);patched:=src;
  if src~*'(insert into|update|delete from)[[:space:]]+public\.(restaurant_cashbook_closings|bite_property_shift_closings)'then raise exception 'Unexpected legacy writer in guard: %',f;end if;
  patched:=replace(patched,'public.restaurant_cashbook_closings','(select legacy_cash.* from public.restaurant_cashbook_closings legacy_cash where private.owner_legacy_cash_lock_active(''restaurant'',legacy_cash.id))');
  patched:=replace(patched,'public.bite_property_shift_closings','(select legacy_shift.* from public.bite_property_shift_closings legacy_shift where private.owner_legacy_cash_lock_active(''property'',legacy_shift.id))');
  if patched=src then raise exception 'Legacy lock guard anchor missing: %',f;end if;
  execute patched;
 end loop;
end$$;

-- Once migrated, the complete property/day stays on the versioned protocol.
-- A later legacy client cannot introduce a fresh unrelated original lock.
create function private.owner_legacy_close_insert_guard()returns trigger
language plpgsql security definer set search_path='' as $$declare props uuid[];d date;rid uuid;pid uuid;begin
 if TG_TABLE_NAME='restaurant_cashbook_closings'then rid:=new.restaurant_id;d:=new.close_date;props:=array(select property_id from public.bite_property_outlets where restaurant_id=rid);
 else d:=new.shift_date;props:=array[new.property_id];end if;
 for pid in select distinct unnest(props)order by 1 loop perform 1 from public.bite_properties where id=pid for update;end loop;
 perform private.owner_cash_lock_days(props,array[rid],array[d]);
 if exists(select 1 from private.owner_legacy_cash_reopens where property_id=any(props)and day=d)
 or exists(select 1 from private.owner_cash_closings where property_id=any(props)and day=d)then
  raise exception 'This business day uses versioned closing; review and save the next version in the property cashbook';end if;
 return new;
end$$;
create trigger aaa_owner_legacy_close_insert before insert on public.restaurant_cashbook_closings for each row execute function private.owner_legacy_close_insert_guard();
create trigger aaa_owner_legacy_close_insert before insert on public.bite_property_shift_closings for each row execute function private.owner_legacy_close_insert_guard();
revoke all on function private.owner_legacy_close_insert_guard()from public,anon,authenticated;

create function private.owner_cash_lock_legacy_outlet(p_restaurant uuid,p_day date)returns void
language plpgsql security definer set search_path='' as $$declare props uuid[];pid uuid;begin
 if auth.uid()is null or not public.has_restaurant_role(p_restaurant,array['owner'])then raise exception 'Only outlet Owner can close the cashbook'using errcode='42501';end if;
 props:=array(select property_id from public.bite_property_outlets where restaurant_id=p_restaurant);
 for pid in select distinct unnest(props)order by 1 loop perform 1 from public.bite_properties where id=pid for update;end loop;
 perform private.owner_cash_lock_days(props,array[p_restaurant],array[p_day]);
end$$;
revoke all on function private.owner_cash_lock_legacy_outlet(uuid,date)from public,anon;
grant execute on function private.owner_cash_lock_legacy_outlet(uuid,date)to authenticated;

-- Prevent old close endpoints from claiming an unchanged original receipt is a
-- new close after release. The current UI uses the full versioned cash_close.
do $$declare p regprocedure;src text;a text;begin
 p:='public.close_restaurant_cashbook_day(uuid,date,numeric,numeric,text)'::regprocedure;src:=pg_get_functiondef(p);
 a:='begin';if strpos(lower(src),a)=0 then raise exception 'Legacy restaurant closing anchor missing';end if;
 src:=regexp_replace(src,'\mbegin\M',$patch$begin
 perform private.owner_cash_lock_legacy_outlet(p_restaurant_id,p_close_date);
 if exists(select 1 from private.owner_legacy_cash_reopen_sources s join private.owner_legacy_cash_reopens r on r.id=s.reopen_id where s.restaurant_id=p_restaurant_id and r.day=p_close_date)then raise exception 'This day was reopened; review and save a new version in the property cashbook';end if;
 $patch$,'i');
 -- The legacy function is SECURITY INVOKER, so use a boolean helper instead of
 -- granting reads of private audit. This predicate follows its original table ACL.
 src:=replace(src,'exists(select 1 from private.owner_legacy_cash_reopen_sources s join private.owner_legacy_cash_reopens r on r.id=s.reopen_id where s.restaurant_id=p_restaurant_id and r.day=p_close_date)',
 'exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=p_restaurant_id and c.close_date=p_close_date and not private.owner_legacy_cash_unreleased(''restaurant'',c.id))');execute src;
 p:='private.bite_property_command_before_staff_permissions(uuid,text,jsonb,uuid)'::regprocedure;src:=pg_get_functiondef(p);
 a:='select id into v_closing from public.bite_property_shift_closings where property_id=p_property and shift_date=v_arrival;';
 if strpos(src,a)=0 then raise exception 'Legacy property closing anchor missing';end if;
 src:=replace(src,a,'if exists(select 1 from private.owner_legacy_cash_reopens where property_id=p_property and day=v_arrival)or exists(select 1 from private.owner_cash_closings where property_id=p_property and day=v_arrival)then raise exception ''Use the reviewed versioned closing for this business day'';end if;'||chr(10)||a);execute src;
end$$;
grant execute on function private.owner_legacy_cash_unreleased(text,uuid)to authenticated,service_role;

-- Extend the same operations request journal and lost-response recovery flow.
do $$declare p regprocedure;src text;a text;b text;begin
 p:='public.owner_operations_command(uuid,uuid,text,jsonb,uuid)'::regprocedure;src:=pg_get_functiondef(p);
 a:='when p_action in(''cash_close'',''cash_reopen'')then ''closeDay''';
 if strpos(src,a)=0 then raise exception 'Operations closing permission anchor missing';end if;
 src:=replace(src,a,'when p_action in(''cash_close'',''cash_reopen'',''legacy_cash_reopen'')then ''closeDay''');
 a:='elsif p_action=''cash_close''then';
 if strpos(src,a)=0 then raise exception 'Operations cash close branch missing';end if;
 src:=replace(src,a,$patch$elsif p_action='legacy_cash_reopen'then
  result:=private.owner_legacy_cash_reopen(p_property,day,p_request,p_payload);id:=(result->>'id')::uuid;
 elsif p_action='cash_close'then
  perform private.owner_cash_lock_days(array[p_property],'{}',array[day]);
  if nullif(p_payload->>'legacyReopenId','')::uuid is distinct from(select r.id from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day=day)then raise exception 'Reopened closing version changed; refresh and review before closing'using errcode='40001';end if;
  if exists(select 1 from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day=day)and nullif(p_payload->>'expectedClosingVersion','')::integer is distinct from greatest(1,coalesce((select max(c.closing_version)from private.owner_cash_closings c where c.property_id=p_property and c.day=day),0))then raise exception 'Reviewed closing version changed; refresh closing history'using errcode='40001';end if;
 $patch$);
 a:='where o.property_id=p_property and c.close_date=day)';
 if strpos(src,a)=0 then raise exception 'Operations legacy restaurant lock anchor missing';end if;
 src:=replace(src,a,'where o.property_id=p_property and c.close_date=day and private.owner_legacy_cash_unreleased(''restaurant'',c.id))');
 a:='where c.property_id=p_property and c.shift_date=day and c.locked)';
 if strpos(src,a)=0 then raise exception 'Operations legacy property lock anchor missing';end if;
 src:=replace(src,a,'where c.property_id=p_property and c.shift_date=day and c.locked and private.owner_legacy_cash_unreleased(''property'',c.id))');
 a:='insert into private.owner_cash_closings(property_id,day,opening_cash,counted_cash,expected_cash,difference,note,source_hash,snapshot,created_by)values(p_property,day,amount,n,expected,n-expected,notes,source_hash,entries,auth.uid())returning owner_cash_closings.id into id;';
 b:='insert into private.owner_cash_closings(property_id,day,opening_cash,counted_cash,expected_cash,difference,note,source_hash,snapshot,created_by,legacy_reopen_id)values(p_property,day,amount,n,expected,n-expected,notes,source_hash,entries,auth.uid(),nullif(p_payload->>''legacyReopenId'','''')::uuid)returning owner_cash_closings.id into id;';
 if strpos(src,a)=0 then raise exception 'Operations closing insertion anchor missing';end if;src:=replace(src,a,b);execute src;
end$$;

-- Enrich the existing scoped workspace; unchanged reports retain old snapshots.
do $$declare p regprocedure;src text;a text;begin
 p:='public.owner_operations_workspace(uuid,uuid,date,date,date,date,date)'::regprocedure;src:=pg_get_functiondef(p);
 a:='where o.property_id=p_property and c.close_date=d';
 if strpos(src,a)=0 then raise exception 'Workspace legacy restaurant anchor missing';end if;
 src:=replace(src,a,a||' and private.owner_legacy_cash_unreleased(''restaurant'',c.id)');
 a:='where c.property_id=p_property and c.shift_date=d and c.locked';
 if strpos(src,a)=0 then raise exception 'Workspace legacy property anchor missing';end if;
 src:=replace(src,a,a||' and private.owner_legacy_cash_unreleased(''property'',c.id)');
 a:='''status'',case when c.locked then ''closed''else ''reopened''end';
 if strpos(src,a)=0 then raise exception 'Workspace modern closing anchor missing';end if;
 src:=replace(src,a,'''version'',c.closing_version,''legacyReopenId'',c.legacy_reopen_id,'||a);
 a:='with bills as(';if strpos(src,a)=0 then raise exception 'Workspace extension anchor missing';end if;
 src:=replace(src,a,$patch$
  v:=private.owner_legacy_cash_sources(p_property,d);
  out:=out||jsonb_build_object('legacyCashLocks',coalesce((select jsonb_agg(s-'snapshot')from jsonb_array_elements(v)s),'[]'),'legacyCashReview',jsonb_build_object('day',d,'sourceHash',md5(v::text),'canReopen',jsonb_array_length(v)>0 and private.owner_legacy_cash_can_reopen(p_property,v),
   'requiredOutletIds',coalesce((select jsonb_agg(o.restaurant_id order by o.restaurant_id)from public.bite_property_outlets o where o.property_id=p_property and(exists(select 1 from jsonb_array_elements(v)s where s->>'kind'='property')or exists(select 1 from jsonb_array_elements(v)s where s->>'restaurantId'=o.restaurant_id::text))),'[]')),
   'legacyCashReopens',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'day',r.day,'reason',r.reason,'reopenedAt',r.created_at,'sources',(select jsonb_agg(s-'snapshot')from jsonb_array_elements(r.sources)s))order by r.day desc,r.created_at desc)from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day between p_from-366 and p_to),'[]'));
  out:=jsonb_set(out,array['cashSnapshots',d::text,'closingVersion'],to_jsonb(greatest(case when exists(select 1 from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day=d)then 1 else 0 end,coalesce((select max(c.closing_version)from private.owner_cash_closings c where c.property_id=p_property and c.day=d),0))),true);
  out:=jsonb_set(out,array['cashSnapshots',d::text,'legacyReopenId'],coalesce(to_jsonb((select r.id from private.owner_legacy_cash_reopens r where r.property_id=p_property and r.day=d)),'null'::jsonb),true);
  with bills as(
 $patch$);execute src;
end$$;

comment on table private.owner_legacy_cash_reopens is 'Reviewed one-time release of original legacy day locks; immutable source snapshots retained. Reclose uses a new versioned owner_cash_closings row.';
commit;
