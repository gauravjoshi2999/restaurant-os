-- Minimal synthetic canonical hotel tables for the disposable historical QA job.
-- Never run this fixture in production; the real schema is supplied by existing hotel migrations.
create schema if not exists private;
grant usage on schema private to authenticated;
create or replace function private.bite_can(p_property uuid,p_permission text)
returns boolean language sql stable set search_path='' as $$
 select p_permission in ('reservations','hotel_rooms')
 and exists(select 1 from public.bite_property_members m
 where m.property_id=p_property and m.user_id=auth.uid() and m.active and m.role='owner')
$$;
revoke all on function private.bite_can(uuid,text) from public,anon;
grant execute on function private.bite_can(uuid,text) to authenticated;
create table public.bite_rooms(id uuid primary key,property_id uuid not null references public.bite_properties(id),number text not null);
create table public.bite_stays(id uuid primary key,property_id uuid not null references public.bite_properties(id),room_id uuid not null references public.bite_rooms(id),arrival date not null,departure date not null,status text not null);
alter table public.bite_rooms enable row level security;
alter table public.bite_stays enable row level security;
grant select on public.bite_rooms,public.bite_stays to authenticated;
create policy bulk_fixture_room_read on public.bite_rooms for select to authenticated using(private.bite_can(property_id,'hotel_rooms'));
create policy bulk_fixture_stay_read on public.bite_stays for select to authenticated using(private.bite_can(property_id,'reservations'));
insert into public.bite_rooms(id,property_id,number) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','BULK-LIVE-1'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','BULK-000');
insert into public.bite_stays(id,property_id,room_id,arrival,departure,status) values
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa02','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa01',(now() at time zone 'Asia/Kolkata')::date-14,(now() at time zone 'Asia/Kolkata')::date-12,'checked_out'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb02','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbb01',(now() at time zone 'Asia/Kolkata')::date-14,(now() at time zone 'Asia/Kolkata')::date-8,'checked_out');
