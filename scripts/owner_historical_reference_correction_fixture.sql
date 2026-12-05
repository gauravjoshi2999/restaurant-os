-- Disposable synthetic fixture only. Never run against the live project.
create table public.bite_property_outlets(property_id uuid,restaurant_id uuid);
insert into public.bite_property_outlets values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
create table private.owner_cash_closings(property_id uuid,day date,locked boolean);
create table public.bite_property_shift_closings(property_id uuid,shift_date date,locked boolean);
create table public.restaurant_cashbook_closings(restaurant_id uuid,close_date date);
create table public.bite_operation_audit(actor_id uuid,action text,entity_id uuid,detail jsonb);
create or replace function private.bite_can(p_property uuid,p_permission text)
returns boolean language sql stable set search_path='' as $$
 select p_permission in ('reservations','hotel_rooms','guest_register','folios') and exists(select 1 from public.bite_property_members m where m.property_id=p_property and m.user_id=auth.uid() and m.active and m.role='owner')
$$;
create or replace function private.bite_restaurant_staff_can(p_restaurant uuid,p_permission text)
returns boolean language sql stable set search_path='' as $$
 select p_permission='restaurant_pos' and exists(select 1 from public.restaurant_members m where m.restaurant_id=p_restaurant and m.user_id=auth.uid() and m.role='owner')
$$;
insert into public.restaurant_members values('cccccccc-cccc-4ccc-8ccc-cccccccccccc','33333333-3333-4333-8333-333333333333','manager');
insert into public.bite_property_members values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','33333333-3333-4333-8333-333333333333','manager',true);
