-- Minimal synthetic canonical orders, only in the disposable historical database.
create table public.orders(id uuid primary key default gen_random_uuid(),restaurant_id uuid not null references public.restaurants(id),order_code text not null,channel text not null,amount numeric(12,2) not null,order_date timestamptz not null,is_demo boolean not null default false);
alter table public.orders enable row level security;
grant select on public.orders to authenticated;
create policy historical_pos_fixture_orders on public.orders for select to authenticated using(exists(select 1 from public.restaurant_members m where m.restaurant_id=orders.restaurant_id and m.user_id=auth.uid() and m.role='owner'));
insert into public.orders(restaurant_id,order_code,channel,amount,order_date) values
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','LIVE-QA-001','POS - Takeaway',220,((now() at time zone 'Asia/Kolkata')::date-6+time '08:00') at time zone 'Asia/Kolkata'),
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','POS-QA-01','POS - Takeaway',100.05,((now() at time zone 'Asia/Kolkata')::date-10+time '12:00') at time zone 'Asia/Kolkata');
