-- Apply in a single transaction after a verified restore and exact schema preflight.
-- No backfill, no bank API. A property opts in by creating its first business account.
create table private.pa_accounts(
 property_id uuid not null references public.bite_properties(id), id uuid not null default gen_random_uuid(),
 label text not null check(length(label) between 1 and 64 and label !~ '[[:cntrl:]]'),
 kind text not null check(kind in ('business','personal','cash')), preferred boolean not null default false,
 active boolean not null default true, actor uuid not null, created_at timestamptz not null default now(),
 primary key(property_id,id),check(not preferred or (active and kind='business'))
);
create unique index pa_one_default on private.pa_accounts(property_id) where preferred;
create unique index pa_one_drawer on private.pa_accounts(property_id) where kind='cash';
create unique index pa_distinct_names on private.pa_accounts(property_id,lower(label));
create table private.pa_audit(
 property_id uuid not null, request uuid not null, actor uuid not null, action text not null,
 payload jsonb not null, result jsonb not null, created_at timestamptz not null default now(),
 primary key(property_id,request)
);
-- Transaction-private selection. Never rely on a user-settable configuration variable.
create table private.pa_requests(
 property_id uuid not null, request uuid not null, actor uuid not null, action text not null, choices jsonb not null,
 primary key(property_id,request)
);
alter table private.pa_requests enable row level security;
revoke all on private.pa_requests from public,anon,authenticated;
create table private.pa_context(
 tx xid8 primary key, property_id uuid not null, actor uuid not null, choices jsonb not null
);
create table private.pa_links(
 property_id uuid not null, source text not null check(source in ('hotel','pos','pos_return','book')),
 entry uuid not null, account_id uuid, actor uuid not null, recorded_at timestamptz not null default now(),
 primary key(property_id,source,entry),
 foreign key(property_id,account_id) references private.pa_accounts(property_id,id)
);
create index pa_lookup on private.pa_links(property_id,account_id);
alter table private.pa_accounts enable row level security;
alter table private.pa_audit enable row level security;
alter table private.pa_context enable row level security;
alter table private.pa_links enable row level security;
revoke all on private.pa_accounts,private.pa_links,private.pa_context,private.pa_audit from public,anon,authenticated;

-- Read amounts and verification from their original records. Never count room food,
-- invoice totals, deposits applied to a stay or a pending receipt as a new collection.
create view private.pa_activity with (security_invoker=true) as
 select l.*,e.created_at at_time,e.kind,e.method,e.reference,e.status,
 (e.amount*100)::bigint * case when e.kind in('refund','deposit_return') then -1 else 1 end cents,
 e.folio_id origin
 from private.pa_links l join public.bite_folio_entries e on e.id=l.entry and l.property_id=e.property_id
 where l.source='hotel' and e.status in ('pending','confirmed')
 union all
 select l.*,p.created_at,'payment',p.payment_method,p.reference,'confirmed',(p.amount*100)::bigint,p.order_id
 from private.pa_links l join public.restaurant_order_payments p on l.entry=p.id
 where l.source='pos' and exists(select 1 from public.bite_property_outlets o where o.property_id=l.property_id and o.restaurant_id=p.restaurant_id)
 union all
 select l.*,p.created_at,'refund',p.payment_method,p.reference,'confirmed',-(p.refund_amount*100)::bigint,p.order_id
 from private.pa_links l join public.restaurant_order_refunds p on l.entry=p.id
 where l.source='pos_return' and exists(select 1 from public.bite_property_outlets o where o.property_id=l.property_id and o.restaurant_id=p.restaurant_id)
 union all
 select l.*,d.created_at,d.kind,d.method,d.description,'confirmed',
 (d.amount*100)::bigint * case when d.kind='transfer_in' then 1 else -1 end,d.id
 from private.pa_links l join public.bite_daily_book_entries d on d.id=l.entry and d.property_id=l.property_id
 where l.source='book';
revoke all on private.pa_activity from public,anon,authenticated;

create function private.pa_capture() returns trigger language plpgsql security definer set search_path='' as $$
declare prop uuid; src text; m text; pick uuid; choices jsonb; acct private.pa_accounts; outgoing boolean:=false;
begin
 if tg_table_name='bite_folio_entries' then
  if new.kind not in ('advance','payment','deposit_hold','deposit_return','refund') then return new;end if;
  prop:=new.property_id;src:='hotel';m:=new.method;outgoing:=new.kind in ('refund','deposit_return');
 else
  if tg_table_name='restaurant_order_refunds' then
   if new.refund_amount<=0 then return new;end if;
   src:='pos_return';outgoing:=true;
  else src:='pos';end if;
  m:=new.payment_method;
  select o.property_id into prop from public.bite_property_outlets o join public.orders b on b.restaurant_id=o.restaurant_id
    where b.id=new.order_id and o.restaurant_id=new.restaurant_id and b.channel like 'POS - %';
 end if;
 if not exists(select 1 from private.pa_accounts where property_id=prop and preferred) then return new;end if;
 select c.choices into choices from private.pa_context c where tx=pg_current_xact_id() and c.property_id=prop and c.actor=auth.uid();
 if m='Cash' then
  select id into pick from private.pa_accounts where property_id=prop and kind='cash';
 elsif not outgoing then
  pick:=coalesce(choices->>m,choices->>'online')::uuid;
 end if;
 if pick is not null then
  select * into strict acct from private.pa_accounts where property_id=prop and id=pick and active and (kind='cash')=(m='Cash') for share;

 end if;
 insert into private.pa_links(property_id,source,entry,account_id,actor)values(prop,src,new.id,pick,new.created_by);
 return new;
end$$;
revoke all on function private.pa_capture() from public,anon,authenticated;
-- Preserve the selected name through receipt confirmation from legacy clients.
create function private.pa_note() returns trigger language plpgsql security definer set search_path='' as $$
declare tag text;
begin
 if new.method='Cash' or new.kind not in ('payment','advance','deposit_hold') then return new;end if;
 if tg_op='INSERT' then
  select a.label into tag from private.pa_context c join private.pa_accounts a on a.property_id=c.property_id
   and a.id=coalesce(c.choices->>new.method,c.choices->>'online')::uuid
   where c.tx=pg_current_xact_id_if_assigned() and c.property_id=new.property_id and c.actor=auth.uid();
 else
  select a.label into tag from private.pa_links l join private.pa_accounts a on a.property_id=l.property_id and a.id=l.account_id
   where l.property_id=new.property_id and l.source='hotel' and l.entry=new.id;
 end if;
 if tag is not null then new.account_note:=tag;end if;
 return new;
end$$;
revoke all on function private.pa_note() from public,anon,authenticated;
create trigger zzz_pa_note before insert or update of account_note,status on public.bite_folio_entries for each row execute function private.pa_note();
create trigger zzz_pa_capture after insert on public.bite_folio_entries for each row execute function private.pa_capture();
create trigger zzz_pa_capture after insert on public.restaurant_order_payments for each row execute function private.pa_capture();
create trigger zzz_pa_capture after insert on public.restaurant_order_refunds for each row execute function private.pa_capture();

-- Only established commands can create receipts. Keep their permission, quote, replay,
-- membership, room and drawer guards. A failed call rolls back the choices and links.
create function public.bite_pa_receive_v1(p_property uuid,p_restaurant uuid,p_request uuid,p_action text,p_payload jsonb,p_choices jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare output jsonb; item record;
begin
 if auth.uid() is null or private.bite_property_role(p_property) is null or public.is_platform_admin()
 or not private.bite_staff_can(p_property,'payment_entry') then raise exception 'Payment entry required' using errcode='42501';end if;
 if jsonb_typeof(p_choices) is distinct from 'object' or p_choices='{}' then raise exception 'Choose a receiving account';end if;
 for item in select * from jsonb_each_text(p_choices) loop
  if item.key not in ('online','UPI','Card','Bank Transfer') or not exists(
   select 1 from private.pa_accounts where property_id=p_property and active and kind<>'cash' and id=item.value::uuid)
   then raise exception 'Invalid receiving account';end if;
 end loop;
 insert into private.pa_requests values(p_property,p_request,auth.uid(),p_action,p_choices) on conflict do nothing;
 if not exists(select 1 from private.pa_requests where property_id=p_property and request=p_request
   and actor=auth.uid() and action=p_action and choices=p_choices) then raise exception 'Receipt account conflict';end if;
 insert into private.pa_context values(pg_current_xact_id(),p_property,auth.uid(),p_choices);
 if p_action='pos' then
  if not exists(select 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=p_restaurant)
    then raise exception 'Invalid outlet';end if;
  output:=public.bite_owner_pos_issue_v1(p_restaurant,p_property,p_request,p_payload);
 elsif p_action in ('book','payment','checkout','deposit') then
  output:=public.bite_owner_pro_hotel_command(p_property,p_action,p_payload,p_request);
 else raise exception 'Unknown receipt action';end if;
 delete from private.pa_context where tx=pg_current_xact_id();
 return output;
end$$;

create function private.pa_book(prop uuid,acct private.pa_accounts,k text,n bigint,details text)
returns void language plpgsql security definer set search_path='' as $$
declare entry_id uuid;
begin
 insert into public.bite_daily_book_entries(property_id,entry_date,kind,category,description,amount,method,account_note,staff_name,created_by)
 values(prop,private.owner_ops_business_day(now()),k,case when k='expense' then 'Account expense' else 'Account transfer' end,
 details,n/100.0,case when acct.kind='cash' then 'Cash' else 'Bank Transfer' end,acct.label,'',auth.uid()) returning id into entry_id;
 insert into private.pa_links(property_id,source,entry,account_id,actor) values(prop,'book',entry_id,acct.id,auth.uid());
end$$;
revoke all on function private.pa_book(uuid,private.pa_accounts,text,bigint,text) from public,anon,authenticated;
create function private.pa_guard_book() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if exists(select 1 from private.pa_links where property_id=old.property_id and source='book' and entry=old.id)
 then raise exception 'Linked movement is immutable';end if;
 if tg_op='DELETE' then return old;end if;return new;
end$$;
revoke all on function private.pa_guard_book() from public,anon,authenticated;
create trigger pa_guard_book before update or delete on public.bite_daily_book_entries for each row execute function private.pa_guard_book();

create function public.bite_pa_manage_v1(p_property uuid,p_request uuid,p_action text,p_payload jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 u uuid:=auth.uid(); prior private.pa_audit; src private.pa_accounts; dst private.pa_accounts;
 label_in text:=regexp_replace(trim(p_payload->>'label'),'[[:space:]]+',' ','g');
 memo text:=trim(p_payload->>'memo'); n bigint; bal numeric; output jsonb; first_account boolean;
 line private.pa_activity; day_now date:=private.owner_ops_business_day(now());
begin
 if u is null or private.bite_property_role(p_property) is distinct from 'owner' or public.is_platform_admin()
 or not private.bite_can(p_property,'reporting') then raise exception 'Owner only' using errcode='42501'; end if;
 if octet_length(p_payload::text)>2048 then raise exception 'Invalid request length';end if;
 if p_request is null or jsonb_typeof(p_payload) is distinct from 'object' then raise exception 'Request details required';end if;
 perform pg_advisory_xact_lock(hashtextextended('owner_ops_cash:'||p_property::text,0));
 select * into prior from private.pa_audit where property_id=p_property and request=p_request;
 if found then
  if prior.actor<>u or prior.action is distinct from p_action or prior.payload<>p_payload then raise exception 'Request conflict';end if;
  return prior.result;
 end if;
 if p_action='add' then
  first_account:=not exists(select 1 from private.pa_accounts where property_id=p_property);
  if coalesce(p_payload->>'kind','') not in ('personal','business') or (first_account and p_payload->>'kind'<>'business')
     or coalesce(length(label_in),0) not between 1 and 64 then raise exception 'Start with a business account and distinct name';end if;
  if first_account then
   insert into private.pa_accounts(property_id,label,kind,actor) values(p_property,'Cash drawer','cash',u);
  end if;
  insert into private.pa_accounts(property_id,label,kind,actor,preferred)
  values(p_property,label_in,p_payload->>'kind',u,first_account) returning * into src;
 else
  select * into src from private.pa_accounts where property_id=p_property and active and id=(p_payload->>'id')::uuid for update;
  if not found then raise exception 'Choose an active property account';end if;
  select coalesce(sum(cents),0) into bal from private.pa_activity where property_id=p_property and account_id=src.id and status='confirmed';
  if p_action='default' and src.kind='business' then
   update private.pa_accounts set preferred=false where property_id=p_property and preferred;
   update private.pa_accounts set preferred=true where property_id=p_property and id=src.id;
  elsif p_action='archive' and not src.preferred and src.kind<>'cash' then
   if bal<>0 or exists(select 1 from private.pa_activity where property_id=p_property and account_id=src.id and status='pending') then raise exception 'Account has a balance or pending entries'; end if;
   update private.pa_accounts set active=false where property_id=p_property and id=src.id;
  elsif p_action in ('transfer','expense','assign') then
   if coalesce(length(memo),0) not between 3 and 140 then raise exception 'Record a reference or reason';end if;
   perform private.owner_ops_assert_open_day(p_property,day_now);
   if p_action='assign' then
    select * into line from private.pa_activity where property_id=p_property and source=p_payload->>'source' and entry=(p_payload->>'entry')::uuid;
    if not found or line.source='book' or line.method='Cash' or src.kind='cash' or line.account_id is not null
     then raise exception 'Only unassigned digital receipts and returns can be matched';end if;
    perform private.owner_ops_assert_open_day(p_property,private.owner_ops_business_day(line.at_time));
    update private.pa_links set account_id=src.id where property_id=p_property and source=line.source and entry=line.entry and account_id is null;
    if not found then raise exception 'Already matched';end if;
    if line.source='hotel' then
     update public.bite_folio_entries set account_note=src.label where id=line.entry and property_id=p_property;
    end if;
   else
    if coalesce(p_payload->>'paise','') !~ '^[1-9][0-9]{0,13}$' then raise exception 'Enter positive integer paise';end if;
    n:=(p_payload->>'paise')::bigint;
    if n>bal then raise exception 'Amount exceeds verified balance';end if;
    if p_action='transfer' then
     select * into dst from private.pa_accounts where property_id=p_property and active and id=(p_payload->>'to')::uuid and id<>src.id
      and kind in ('cash','business') for update;
     if not found then raise exception 'Select a different business account or cash drawer';end if;
     perform private.pa_book(p_property,src,'transfer_out',n,memo);
     perform private.pa_book(p_property,dst,'transfer_in',n,memo);
    else
     perform private.pa_book(p_property,src,'expense',n,memo);
    end if;
   end if;
  else raise exception 'Invalid account action'; end if;
 end if;
 output:=jsonb_build_object('account',src.id,'request',p_request);
 insert into private.pa_audit(property_id,request,actor,action,payload,result) values(p_property,p_request,u,p_action,p_payload,output);
 return output;
end$$;

create function public.bite_pa_read_v1(p_property uuid,p_mode text default 'choices',p_from date default null,p_to date default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare own boolean; day_now date:=private.owner_ops_business_day(now()); result jsonb;
begin
 if auth.uid() is null or private.bite_property_role(p_property) is null or public.is_platform_admin()
 then raise exception 'Membership required' using errcode='42501';end if;
 own:=private.bite_property_role(p_property)='owner' and private.bite_can(p_property,'reporting');
 if p_mode='choices' and (own or private.bite_staff_can(p_property,'payment_entry') or private.bite_staff_can(p_property,'payment_verify')) then
  return (select coalesce(jsonb_agg(jsonb_build_object('id',id,'label',label,'preferred',preferred,'personal',kind='personal') order by preferred desc,label),'[]'::jsonb)
   from private.pa_accounts where property_id=p_property and active and kind<>'cash');
 end if;
 if not own or p_mode not in ('report','alerts') or p_mode is null then raise exception 'Owner only' using errcode='42501';end if;
 if p_mode='alerts' then
  return (select jsonb_build_object('personal',count(*) filter(where a.kind='personal' and l.source<>'book' and l.cents>0 and private.owner_ops_business_day(l.at_time)=day_now),
      'missing',count(*) filter(where l.account_id is null))
    from private.pa_activity l left join private.pa_accounts a on a.property_id=l.property_id and a.id=l.account_id where l.property_id=p_property);
 end if;
 p_from:=coalesce(p_from,day_now);p_to:=coalesce(p_to,day_now);
 if p_from>p_to or p_to-p_from>31 then raise exception 'Choose up to 32 business days';end if;
 with activity as materialized (
  select v.*,private.owner_ops_business_day(v.at_time) as day from private.pa_activity v where v.property_id=p_property
 ), totals as (
  select account_id,coalesce(sum(cents)filter(where status='confirmed'),0) balance,
   coalesce(sum(cents)filter(where status='pending'),0) pending,
   coalesce(sum(cents)filter(where status='confirmed' and day<p_from),0) opening,
   coalesce(sum(cents)filter(where status='confirmed' and day<=p_to),0) closing
  from activity group by account_id
 )
 select jsonb_build_object('from',p_from,'to',p_to,'today',day_now,
 'accounts',(select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'label',a.label,'kind',a.kind,'preferred',a.preferred,'active',a.active,
   'balance',coalesce(t.balance,0),'pending',coalesce(t.pending,0),'opening',coalesce(t.opening,0),'closing',coalesce(t.closing,0)) order by a.preferred desc,a.label),'[]')
   from private.pa_accounts a left join totals t on a.id=t.account_id where a.property_id=p_property),
 'rows',(select coalesce(jsonb_agg(to_jsonb(v)-'property_id' order by v.at_time desc,v.entry),'[]') from activity v where v.day between p_from and p_to or v.account_id is null),
 'audit',(select coalesce(jsonb_agg(jsonb_build_object('at',created_at,'by',actor,'action',action,'details',payload,'request',request) order by created_at desc),'[]')
   from private.pa_audit where property_id=p_property and private.owner_ops_business_day(created_at) between p_from and p_to)) into result;
 return result;
end$$;
revoke all on function public.bite_pa_read_v1(uuid,text,date,date),public.bite_pa_manage_v1(uuid,uuid,text,jsonb),public.bite_pa_receive_v1(uuid,uuid,uuid,text,jsonb,jsonb) from public,anon;
grant execute on function public.bite_pa_read_v1(uuid,text,date,date),public.bite_pa_manage_v1(uuid,uuid,text,jsonb),public.bite_pa_receive_v1(uuid,uuid,uuid,text,jsonb,jsonb) to authenticated;
