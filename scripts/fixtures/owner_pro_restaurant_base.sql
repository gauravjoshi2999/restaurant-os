-- Synthetic empty-database fixture. Never run against an existing project.
create schema auth;
create schema private;
do $$begin
 if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin;end if;
 if not exists(select 1 from pg_roles where rolname='anon') then create role anon nologin;end if;
 if not exists(select 1 from pg_roles where rolname='service_role') then create role service_role nologin;end if;
end $$;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('sub',auth.uid(),'role',current_setting('role'))$$;
grant usage on schema auth,public,private to anon,authenticated,service_role;
grant execute on function auth.uid(),auth.jwt() to anon,authenticated,service_role;
create table public.restaurants(id uuid primary key,name text,is_published boolean default true,status text default 'Active');
create table public.restaurant_members(restaurant_id uuid references public.restaurants,id uuid default gen_random_uuid(),user_id uuid references auth.users,role text);
create function public.is_platform_admin() returns boolean language sql stable as $$select false$$;
create function public.has_restaurant_role(p_restaurant uuid,p_roles text[]) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.restaurant_members where restaurant_id=p_restaurant and user_id=auth.uid() and role=any(p_roles))$$;
create function public.is_restaurant_member(p_restaurant uuid) returns boolean language sql stable security definer set search_path='' as $$select public.has_restaurant_role(p_restaurant,array['owner','manager','staff'])$$;
create function public.is_restaurant_public(p_restaurant uuid) returns boolean language sql stable security definer set search_path='' as $$select exists(select 1 from public.restaurants where id=p_restaurant and is_published and status='Active')$$;
create table public.bite_properties(id uuid primary key,capabilities text[] not null);
create table public.bite_property_outlets(property_id uuid references public.bite_properties,restaurant_id uuid references public.restaurants);
create table public.bite_property_members(property_id uuid references public.bite_properties,user_id uuid references auth.users,active boolean default true,role text,permissions text[]);
create function private.bite_outlet_enabled(p_restaurant uuid,p_capability text) returns boolean language sql stable security definer set search_path='' as $$select coalesce((select p_capability=any(p.capabilities) from public.bite_properties p join public.bite_property_outlets o on o.property_id=p.id where o.restaurant_id=p_restaurant),false)$$;
create function private.bite_restaurant_staff_can(p_restaurant uuid,p_permission text) returns boolean language sql stable security definer set search_path='' as $$select public.has_restaurant_role(p_restaurant,array['owner']) or exists(select 1 from public.bite_property_members m join public.bite_property_outlets o on o.property_id=m.property_id where o.restaurant_id=p_restaurant and m.user_id=auth.uid() and m.active and (m.role='owner' or p_permission=any(m.permissions)))$$;
create function private.bite_room_pos_update_valid(oldrow jsonb,newrow jsonb) returns boolean language sql as $$select false$$;
create table public.menu_categories(id uuid primary key default gen_random_uuid(),restaurant_id uuid references public.restaurants,name text,is_active boolean default true,sort_order integer default 0,created_at timestamptz default now());
create table public.menu_items(id uuid primary key default gen_random_uuid(),restaurant_id uuid references public.restaurants,category_id uuid references public.menu_categories,name text,description text,price numeric(12,2),image_url text,dietary_type text default 'veg',is_vegetarian boolean default true,is_available boolean default true,is_kids_choice boolean default false,sort_order integer default 0,created_at timestamptz default now(),updated_at timestamptz default now());
alter table public.menu_items enable row level security;
create policy menu_public on public.menu_items for select to anon,authenticated using(is_available and public.is_restaurant_public(restaurant_id));
create policy menu_team on public.menu_items for all to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager','staff'])) with check(public.has_restaurant_role(restaurant_id,array['owner','manager']));
grant select on public.menu_items,public.menu_categories to anon,authenticated;
grant insert,update,delete on public.menu_items,public.menu_categories to authenticated;
create table public.restaurant_tables(id uuid primary key default gen_random_uuid(),restaurant_id uuid references public.restaurants,table_name text,area text,seats integer,is_active boolean default true,notes text,sort_order integer default 0,created_by uuid,created_at timestamptz default now(),updated_at timestamptz default now(),unique(restaurant_id,table_name),unique(id,restaurant_id));
create table public.restaurant_customers(id uuid primary key default gen_random_uuid(),restaurant_id uuid references public.restaurants,full_name text,phone text,status text default 'Active');
create table public.orders(id uuid primary key default gen_random_uuid(),restaurant_id uuid references public.restaurants,order_code text,channel text,amount numeric(14,2),status text default 'Received',waived_off_amount numeric(14,2) default 0,is_demo boolean default false,restaurant_customer_id uuid references public.restaurant_customers,created_by uuid,customer_id uuid,customer_name text,customer_phone text,table_id uuid references public.restaurant_tables,delivery_type text not null default 'delivery' check(delivery_type in('delivery','pickup')),status_note text,order_date timestamptz default now(),created_at timestamptz default now(),unique(restaurant_id,order_code));
create table public.order_items(id uuid primary key default gen_random_uuid(),order_id uuid references public.orders,item_name text,quantity numeric,unit_price numeric,line_total numeric generated always as(quantity*unit_price)stored,menu_item_id uuid,option_choices_snapshot jsonb not null default '[]',base_unit_price_snapshot numeric,option_unit_total_snapshot numeric,cart_line_key_snapshot text,cooking_request_snapshot text,base_unit_price numeric,option_unit_total numeric,selected_options_snapshot jsonb default '[]',variant_line_key text,cooking_request text);
create table public.order_financials(id uuid primary key default gen_random_uuid(),order_id uuid unique references public.orders,restaurant_id uuid,channel text,currency text default 'INR',food_subtotal numeric,restaurant_discount numeric default 0,customer_payable_amount numeric,payment_status text default 'unpaid',refund_amount_actual numeric default 0,is_demo boolean default false);
create function public.create_order_financial_snapshot(p_order_id uuid)returns uuid language plpgsql security definer set search_path='' as $$declare id uuid;begin insert into public.order_financials(order_id,restaurant_id,channel,food_subtotal,restaurant_discount,customer_payable_amount)select o.id,o.restaurant_id,o.channel,o.amount,o.waived_off_amount,o.amount-o.waived_off_amount from public.orders o where o.id=p_order_id returning order_financials.id into id;return id;end$$;
create table public.restaurant_order_payments(id uuid primary key default gen_random_uuid(),order_id uuid references public.orders,restaurant_id uuid,amount numeric(14,2)check(amount>0),payment_method text,payment_date date,reference text,created_by uuid,created_at timestamptz default now());
create table public.restaurant_order_refunds(id uuid primary key default gen_random_uuid(),restaurant_id uuid,order_id uuid references public.orders,refund_date date,cancelled_sale_amount numeric(14,2),refund_amount numeric(14,2),payment_method text,reason text,reference text,created_by uuid,created_at timestamptz default now());
create table public.restaurant_cashbook_closings(restaurant_id uuid,close_date date,primary key(restaurant_id,close_date));
create table public.bite_folio_entries(id uuid primary key default gen_random_uuid(),source_order_id uuid,amount numeric);
create table public.restaurant_pos_visit_details(order_id uuid primary key references public.orders,restaurant_id uuid,visit_type text,guest_count integer,recorded_by uuid,created_at timestamptz default now());
create table public.restaurant_pos_drafts(id uuid primary key default gen_random_uuid(),restaurant_id uuid,created_by uuid,payload jsonb,created_at timestamptz default now(),updated_at timestamptz default now());
create table public.restaurant_reviews(id uuid primary key default gen_random_uuid(),restaurant_id uuid,order_id uuid,customer_id uuid,rating smallint,review text,response text,status text default 'Published');
create table public.restaurant_delivery_handoffs(id uuid primary key default gen_random_uuid(),order_id uuid,restaurant_id uuid,is_active boolean,verified_at timestamptz,expires_at timestamptz);
grant select on all tables in schema public to authenticated;
-- Empty additional sources needed to apply the real cashbook serialization migration.
alter table public.restaurant_cashbook_closings add column id uuid default gen_random_uuid(),add column opening_cash numeric default 0,add column counted_cash numeric default 0,add column cash_in numeric,add column cash_out numeric,add column expected_cash numeric,add column difference numeric,add column notes text,add column closed_by uuid,add column closed_at timestamptz;
create table public.restaurant_expenses(id uuid,restaurant_id uuid,expense_date date);
create table public.restaurant_purchases(id uuid,restaurant_id uuid,purchase_date date);
create table public.restaurant_cashbook_manual_entries(id uuid,restaurant_id uuid,entry_date date);
create table public.restaurant_employee_payments(id uuid,restaurant_id uuid,payment_date date);
create table public.restaurant_customer_ledger_entries(id uuid,restaurant_id uuid,entry_date date);
create view public.restaurant_cashbook_entries as
 select id,restaurant_id,payment_date as entry_date,'in'::text direction,amount,payment_method from public.restaurant_order_payments
 union all select id,restaurant_id,refund_date,'out',refund_amount,payment_method from public.restaurant_order_refunds;
grant select on public.restaurant_cashbook_entries to authenticated;
grant insert,select on public.restaurant_cashbook_closings to authenticated;
