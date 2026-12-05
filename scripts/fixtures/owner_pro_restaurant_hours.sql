-- Synthetic support tables for running the repository's exact checkout-hour
-- functions in the isolated restaurant test database. No payment provider calls.
alter table public.restaurants
 add column opening_time time default '00:00',add column closing_time time default '24:00',
 add column onboarding_status text default 'approved',add column accepts_delivery boolean default true,
 add column accepts_pickup boolean default true,add column minimum_order_amount numeric default 0,
 add column default_delivery_fee numeric default 0,add column is_temporarily_closed boolean default false,
 add column temporary_closure_until timestamptz,add column delivery_paused boolean default false,
 add column accepts_scheduled_delivery boolean default true,add column scheduled_lead_minutes integer default 90,
 add column scheduled_horizon_days integer default 7,add column platform_commission_rate numeric default 10;
grant update on public.restaurants to authenticated;
create table public.bite_live_checkout_intents(
 id uuid primary key default gen_random_uuid(),customer_id uuid,restaurant_id uuid,
 delivery_type text,address_id uuid,customer_note text,items jsonb,food_subtotal numeric,
 delivery_fee numeric,amount numeric,priced_items jsonb,scheduled_for timestamptz,
 status text default 'awaiting_payment',provider_attempted_at timestamptz,provider_order_id text,
 checkout_key uuid,coupon_id uuid,coupon_code text,discount_amount numeric default 0,
 discount_sponsor text,address_snapshot jsonb,customer_snapshot jsonb,commission_rate_snapshot numeric,
 pricing_version integer,pricing_schema_version integer,variant_priced_items jsonb
);
create table public.customer_contact_profiles(customer_id uuid,full_name text,phone text);
create table public.customer_addresses(id uuid,customer_id uuid,postal_code text);
create table public.restaurant_delivery_zones(id uuid,restaurant_id uuid,is_active boolean,delivery_fee numeric,minimum_order_amount numeric);
create table public.restaurant_delivery_zone_pincodes(zone_id uuid,restaurant_id uuid,postal_code text);
create table public.platform_settings(default_commission_rate numeric);
create table public.bite_featured_restaurants(restaurant_id uuid,starts_at timestamptz,ends_at timestamptz);
create table public.bite_storefront_categories(id uuid,name text,is_active boolean,sort_order integer);
create table public.bite_coupons(id uuid,code text);
-- Auth/contact-profile, delivery-area and coupon/payment behavior have their
-- existing independent suites; here login remains required for the hours path.
create function public.bite_assert_customer_can_order()returns void language plpgsql as $$
begin if auth.uid() is null then raise exception 'Login required';end if;end$$;
create function public.list_public_restaurants()returns setof public.restaurants
language sql stable security definer set search_path='' as $$
 select * from public.restaurants where status='Active' and onboarding_status='approved' and is_published
$$;
