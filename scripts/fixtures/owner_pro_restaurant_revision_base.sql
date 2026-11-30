-- Disposable-only synthetic fixture: no business/customer/device records.
-- public.restaurants and restaurant_members columns/constraints and RLS are
-- captured deployed metadata. All nine existing restaurant trigger bodies and
-- helper functions are the exact catalog definitions read on 2026-11-30.
-- Supporting relation shapes and auth.uid() below are minimal test scaffolding.
create schema auth;
create schema private;
do $$begin
 if not exists(select 1 from pg_roles where rolname='authenticated')then create role authenticated nologin;end if;
 if not exists(select 1 from pg_roles where rolname='anon')then create role anon nologin;end if;
end$$;
create table auth.users(id uuid primary key);
create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table public.platform_admins(user_id uuid primary key references auth.users(id));


create table public.restaurants(
 "id" uuid not null default gen_random_uuid(),
 "name" text not null,
 "phone" text,
 "city" text not null default 'Rajsamand'::text,
 "status" text not null default 'Lead added'::text,
 "created_by" uuid not null,
 "created_at" timestamp with time zone not null default now(),
 "contact_person" text,
 "email" text,
 "address" text,
 "notes" text,
 "updated_at" timestamp with time zone not null default now(),
 "is_published" boolean not null default false,
 "public_description" text,
 "cuisine_tags" text[] not null default '{}'::text[],
 "default_delivery_fee" numeric(12,2) not null default 0,
 "minimum_order_amount" numeric(12,2) not null default 0,
 "accepts_delivery" boolean not null default true,
 "accepts_pickup" boolean not null default true,
 "estimated_prep_minutes" integer not null default 30,
 "latitude" double precision,
 "longitude" double precision,
 "onboarding_status" text not null default 'pending'::text,
 "onboarding_submitted_at" timestamp with time zone,
 "onboarding_reviewed_at" timestamp with time zone,
 "onboarding_reviewed_by" uuid,
 "onboarding_rejection_reason" text,
 "platform_commission_rate" numeric(5,2),
 "is_temporarily_closed" boolean not null default false,
 "temporary_closure_until" timestamp with time zone,
 "delivery_paused" boolean not null default false,
 "opening_time" time without time zone,
 "closing_time" time without time zone,
 "cover_image_path" text,
 "cover_image_updated_at" timestamp with time zone,
 "free_delivery_above" numeric(12,2),
 "accepts_scheduled_delivery" boolean not null default false,
 "scheduled_lead_minutes" integer not null default 90,
 "scheduled_horizon_days" integer not null default 3
);

create table public.restaurant_members(
 "restaurant_id" uuid not null,
 "user_id" uuid not null,
 "role" text not null,
 "created_at" timestamp with time zone not null default now()
);


















alter table public."restaurant_members" add constraint "restaurant_members_pkey" PRIMARY KEY (restaurant_id, user_id);
alter table public."restaurants" add constraint "restaurants_pkey" PRIMARY KEY (id);
alter table public."restaurant_members" add constraint "restaurant_members_role_check" CHECK ((role = ANY (ARRAY['owner'::text, 'manager'::text, 'staff'::text])));
alter table public."restaurants" add constraint "bite_scheduled_horizon_range" CHECK (((scheduled_horizon_days >= 1) AND (scheduled_horizon_days <= 7)));
alter table public."restaurants" add constraint "bite_scheduled_lead_range" CHECK (((scheduled_lead_minutes >= 30) AND (scheduled_lead_minutes <= 480)));
alter table public."restaurants" add constraint "restaurant_cover_path_scoped" CHECK (((cover_image_path IS NULL) OR (cover_image_path ~ (('^'::text || (id)::text) || '/covers/[a-z0-9-]+\.webp$'::text))));
alter table public."restaurants" add constraint "restaurants_default_delivery_fee_check" CHECK ((default_delivery_fee >= (0)::numeric));
alter table public."restaurants" add constraint "restaurants_estimated_prep_minutes_check" CHECK (((estimated_prep_minutes >= 5) AND (estimated_prep_minutes <= 240)));
alter table public."restaurants" add constraint "restaurants_free_delivery_above_range" CHECK (((free_delivery_above IS NULL) OR ((free_delivery_above >= (1)::numeric) AND (free_delivery_above <= (100000)::numeric))));
alter table public."restaurants" add constraint "restaurants_minimum_order_amount_check" CHECK ((minimum_order_amount >= (0)::numeric));
alter table public."restaurants" add constraint "restaurants_onboarding_status_check" CHECK ((onboarding_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'suspended'::text])));
alter table public."restaurants" add constraint "restaurants_platform_commission_rate_check" CHECK (((platform_commission_rate IS NULL) OR ((platform_commission_rate >= (0)::numeric) AND (platform_commission_rate <= (100)::numeric))));
alter table public."restaurant_members" add constraint "restaurant_members_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
alter table public."restaurant_members" add constraint "restaurant_members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
alter table public."restaurants" add constraint "restaurants_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
alter table public."restaurants" add constraint "restaurants_onboarding_reviewed_by_fkey" FOREIGN KEY (onboarding_reviewed_by) REFERENCES auth.users(id);

create table public.bite_businesses(id uuid primary key,owner_id uuid not null);
create table public.bite_properties(id uuid primary key,business_id uuid not null,name text,capabilities text[] not null default '{}');
create table public.bite_property_members(property_id uuid,user_id uuid,role text,active boolean not null default true,primary key(property_id,user_id));
create table public.bite_property_staff_permissions(property_id uuid,user_id uuid,permissions text[] not null,primary key(property_id,user_id));
create table public.bite_property_outlets(property_id uuid,restaurant_id uuid,primary key(property_id,restaurant_id));
create table public.bite_outlet_applications(property_id uuid,restaurant_id uuid);
create table public.menu_items(id uuid primary key default gen_random_uuid(),restaurant_id uuid,is_available boolean not null default true);
create table public.orders(id uuid primary key,restaurant_id uuid,customer_id uuid,channel text);
create table public.bite_operation_audit(id bigint generated always as identity primary key,actor_id uuid,action text not null,entity_id uuid,detail jsonb,created_at timestamptz not null default now());


CREATE OR REPLACE FUNCTION public.is_platform_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
      select exists (
          select 1
              from public.platform_admins pa
                  where pa.user_id = (select auth.uid())
                    );
                    $function$;

CREATE OR REPLACE FUNCTION public.has_restaurant_role(target_restaurant uuid, allowed_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT NOT public.is_platform_admin()
     AND EXISTS (
       SELECT 1 FROM public.restaurant_members rm
       WHERE rm.restaurant_id = target_restaurant
         AND rm.user_id = (SELECT auth.uid())
         AND rm.role = ANY(allowed_roles)
     );
$function$;

CREATE OR REPLACE FUNCTION public.is_restaurant_member(target_restaurant uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
                                                            select exists (
                                                                select 1 from public.restaurant_members rm
                                                                    where rm.restaurant_id = target_restaurant
                                                                          and rm.user_id = auth.uid()
                                                                            );
                                                                            $function$;

CREATE OR REPLACE FUNCTION private.bite_property_role(p_property uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select m.role from public.bite_property_members m
 where m.property_id=p_property and m.user_id=(select auth.uid()) and m.active
 and not public.is_platform_admin()
$function$;

CREATE OR REPLACE FUNCTION private.bite_staff_defaults(p_role text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when p_role in('manager','receptionist') then array['hotel_rooms','guest_register','reservations','folios','hotel_incidentals','guest_entry','reservation_entry','checkin']
 when p_role='cashier' then array['restaurant_pos','restaurant_menu','dine_in','takeaway','pos_entry','payment_entry']
 when p_role='housekeeping' then array['hotel_rooms','housekeeping','housekeeping_work']
 when p_role='accountant' then array['reporting','folios','expenses'] else '{}'::text[] end
$function$;

CREATE OR REPLACE FUNCTION private.bite_staff_permissions(p_property uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select coalesce(s.permissions,private.bite_staff_defaults(m.role)) from public.bite_property_members m
 left join public.bite_property_staff_permissions s using(property_id,user_id)
 where m.property_id=p_property and m.user_id=(select auth.uid()) and m.active and not public.is_platform_admin()),'{}'::text[])
$function$;

CREATE OR REPLACE FUNCTION private.bite_staff_can(p_property uuid, p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid() is not null and coalesce(private.bite_property_role(p_property)='owner' or
 (private.bite_property_role(p_property) is not null and p_permission=any(private.bite_staff_permissions(p_property))),false)
$function$;

CREATE OR REPLACE FUNCTION private.bite_restaurant_staff_can(p_restaurant uuid, p_permission text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid;m public.bite_property_members;begin
 if auth.uid() is null or public.is_platform_admin() then return true;end if;
 if exists(select 1 from public.restaurant_members where restaurant_id=p_restaurant and user_id=auth.uid() and role='owner') then return true;end if;
 select o.property_id into pid from public.bite_property_outlets o join public.bite_property_members mm on mm.property_id=o.property_id and mm.user_id=auth.uid() where o.restaurant_id=p_restaurant limit 1;
 if pid is null then return true;end if; -- existing independent restaurant access is unchanged
 select * into m from public.bite_property_members where property_id=pid and user_id=auth.uid();
 return m.active and private.bite_staff_can(pid,p_permission);
end $function$;

-- Existing catalog trigger: bite_approved_property_outlet
CREATE OR REPLACE FUNCTION private.bite_attach_approved_outlet()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare a record;begin
 if new.status='Active' and new.onboarding_status='approved' then
  for a in select app.property_id,b.owner_id from public.bite_outlet_applications app join public.bite_properties pr on pr.id=app.property_id join public.bite_businesses b on b.id=pr.business_id where app.restaurant_id=new.id and 'restaurant_menu'=any(pr.capabilities) loop
   if (select count(*) from public.restaurant_members where restaurant_id=new.id and role='owner')=1 and exists(select 1 from public.restaurant_members where restaurant_id=new.id and user_id=a.owner_id and role='owner') and exists(select 1 from public.bite_property_members where property_id=a.property_id and user_id=a.owner_id and role='owner' and active) and not exists(select 1 from public.bite_property_outlets where restaurant_id=new.id and property_id<>a.property_id) then
    insert into public.bite_property_outlets(property_id,restaurant_id) values(a.property_id,new.id) on conflict do nothing;
   end if;
  end loop;
 end if;return new;end $function$;
CREATE TRIGGER bite_approved_property_outlet AFTER UPDATE OF status, onboarding_status ON public.restaurants FOR EACH ROW EXECUTE FUNCTION private.bite_attach_approved_outlet();

-- Existing catalog trigger: bite_property_operation_audit
CREATE OR REPLACE FUNCTION public.bite_audit_control_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare row_data jsonb;
begin
 row_data:=case when tg_op='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 insert into public.bite_operation_audit(actor_id,action,entity_id,detail) values(auth.uid(),tg_table_name||':'||tg_op,coalesce((row_data->>'id')::uuid,(row_data->>'customer_id')::uuid,(row_data->>'restaurant_id')::uuid),jsonb_build_object('table',tg_table_name,'before',case when tg_op='INSERT' then null else to_jsonb(old) end,'after',case when tg_op='DELETE' then null else to_jsonb(new) end));
 if tg_op='DELETE' then return old;end if;return new;
end $function$;
CREATE TRIGGER bite_property_operation_audit AFTER INSERT OR DELETE OR UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION bite_audit_control_change();

-- Existing catalog trigger: bite_staff_operation
CREATE OR REPLACE FUNCTION private.bite_guard_restaurant_staff()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare row_data jsonb;rid uuid;oid uuid;pid uuid;permission text;
begin
 row_data:=case when TG_OP='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 rid:=case when TG_TABLE_NAME='restaurants' then (row_data->>'id')::uuid else nullif(row_data->>'restaurant_id','')::uuid end;
 if rid is null then oid:=nullif(row_data->>'order_id','')::uuid;select restaurant_id into rid from public.orders where id=oid;end if;
 if rid is null and TG_TABLE_NAME='restaurant_purchase_items' then execute 'select restaurant_id from public.restaurant_purchases where id=$1' into rid using (row_data->>'purchase_id')::uuid;end if;
 if rid is null then if TG_OP='DELETE' then return old;else return new;end if;end if;
 if TG_OP='INSERT' and oid is not null and exists(select 1 from public.orders where id=oid and customer_id=auth.uid() and coalesce(channel,'') not like 'POS - %') then return new;end if;
 -- Ordinary customers can still place and read their own food orders.
 if TG_TABLE_NAME='orders' and TG_OP='INSERT' and nullif(row_data->>'customer_id','')::uuid=auth.uid() then if TG_OP='DELETE' then return old;else return new;end if;end if;
 select o.property_id into pid from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id and m.user_id=auth.uid() where o.restaurant_id=rid limit 1;
 if pid is not null and private.bite_property_role(pid) is distinct from 'owner'
 and not exists(select 1 from public.restaurant_members where restaurant_id=rid and user_id=auth.uid() and role='owner') then
  perform 1 from public.bite_properties where id=pid for update;
  if TG_OP='DELETE' then raise exception 'Only the hotel owner can delete records' using errcode='42501';end if;
  permission:=TG_ARGV[0];
  if TG_TABLE_NAME='orders' then permission:=case when coalesce(row_data->>'channel','') like 'POS - %' then 'pos_entry' else 'orders_manage' end;end if;
  if not private.bite_restaurant_staff_can(rid,permission) and not(permission='pos_entry' and coalesce(current_setting('bite.staff_room_charge_scope',true),'')=pid::text and private.bite_staff_can(pid,'room_charge')) then raise exception 'Owner has not allowed this operation' using errcode='42501';end if;
 end if;
 if TG_OP='DELETE' then return old;else return new;end if;
end $function$;
CREATE TRIGGER bite_staff_operation BEFORE INSERT OR DELETE OR UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION private.bite_guard_restaurant_staff('owner_only');

-- Existing catalog trigger: restaurant_creator_membership
CREATE OR REPLACE FUNCTION public.add_creator_as_restaurant_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
  if not exists (
      select 1
          from public.platform_admins pa
              where pa.user_id = new.created_by
                ) then
                    insert into public.restaurant_members (restaurant_id, user_id, role)
                        values (new.id, new.created_by, 'owner')
                            on conflict do nothing;
                              end if;

                                return new;
                                end;
                                $function$;
CREATE TRIGGER restaurant_creator_membership AFTER INSERT ON public.restaurants FOR EACH ROW EXECUTE FUNCTION add_creator_as_restaurant_owner();

-- Existing catalog trigger: restaurants_guard_approval_fields
CREATE OR REPLACE FUNCTION public.guard_restaurant_approval_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if not public.is_platform_admin() then
    if new.onboarding_status is distinct from old.onboarding_status
       or new.onboarding_reviewed_at is distinct from old.onboarding_reviewed_at
       or new.onboarding_reviewed_by is distinct from old.onboarding_reviewed_by
       or new.onboarding_rejection_reason is distinct from old.onboarding_rejection_reason
       or new.is_published is distinct from old.is_published
       or new.status is distinct from old.status then
      raise exception 'Only Bite platform administrators can change restaurant approval or publication status'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$function$;
CREATE TRIGGER restaurants_guard_approval_fields BEFORE UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION guard_restaurant_approval_fields();

-- Existing catalog trigger: restaurants_guard_commission_rate
CREATE OR REPLACE FUNCTION public.guard_restaurant_commission_rate()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if new.platform_commission_rate is distinct from old.platform_commission_rate
     and not public.is_platform_admin() then
    raise exception 'Only Bite platform administrators can change restaurant commission.'
      using errcode = '42501';
  end if;
  return new;
end;
$function$;
CREATE TRIGGER restaurants_guard_commission_rate BEFORE UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION guard_restaurant_commission_rate();

-- Existing catalog trigger: restaurants_guard_platform_admin_operational_fields
CREATE OR REPLACE FUNCTION public.guard_restaurant_platform_admin_operational_fields()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF public.is_platform_admin() THEN
    IF NEW.city IS DISTINCT FROM OLD.city
       OR NEW.latitude IS DISTINCT FROM OLD.latitude
       OR NEW.longitude IS DISTINCT FROM OLD.longitude
       OR NEW.public_description IS DISTINCT FROM OLD.public_description
       OR NEW.cuisine_tags IS DISTINCT FROM OLD.cuisine_tags
       OR NEW.default_delivery_fee IS DISTINCT FROM OLD.default_delivery_fee
       OR NEW.minimum_order_amount IS DISTINCT FROM OLD.minimum_order_amount
       OR NEW.estimated_prep_minutes IS DISTINCT FROM OLD.estimated_prep_minutes
       OR NEW.opening_time IS DISTINCT FROM OLD.opening_time
       OR NEW.closing_time IS DISTINCT FROM OLD.closing_time
       OR NEW.is_temporarily_closed IS DISTINCT FROM OLD.is_temporarily_closed
       OR NEW.temporary_closure_until IS DISTINCT FROM OLD.temporary_closure_until
       OR NEW.delivery_paused IS DISTINCT FROM OLD.delivery_paused
       OR NEW.accepts_delivery IS DISTINCT FROM OLD.accepts_delivery
       OR NEW.accepts_pickup IS DISTINCT FROM OLD.accepts_pickup THEN
      RAISE EXCEPTION 'Only the Restaurant Owner can change operating settings.'
        USING ERRCODE='42501';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER restaurants_guard_platform_admin_operational_fields BEFORE UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION guard_restaurant_platform_admin_operational_fields();

-- Existing catalog trigger: trg_guard_restaurant_publication
CREATE OR REPLACE FUNCTION public.guard_restaurant_publication()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
  if tg_op = 'UPDATE'
     and new.is_published is distinct from old.is_published
     and not public.is_platform_admin() then
    raise exception 'Only the Platform Super Admin can publish or unpublish a restaurant.';
  end if;

  if new.is_published then
    if new.status is distinct from 'Active' then
      raise exception 'A restaurant must be Active before it can be published.';
    end if;

    if not exists (
      select 1
      from public.menu_items mi
      where mi.restaurant_id = new.id
        and mi.is_available = true
    ) then
      raise exception 'Add at least one available menu item before publishing this restaurant.';
    end if;
  end if;

  return new;
end;
$function$;
CREATE TRIGGER trg_guard_restaurant_publication BEFORE INSERT OR UPDATE ON public.restaurants FOR EACH ROW EXECUTE FUNCTION guard_restaurant_publication();

-- Existing catalog trigger: trg_prevent_unapproved_restaurant_identity_change
CREATE OR REPLACE FUNCTION public.prevent_unapproved_restaurant_identity_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_platform_admin() THEN
    IF NEW.name IS DISTINCT FROM OLD.name OR NEW.address IS DISTINCT FROM OLD.address THEN
      RAISE EXCEPTION 'Restaurant name and address changes require Platform Admin approval. Submit a change request in Settings.';
    END IF;
  END IF;
  RETURN NEW;
END;
$function$;
CREATE TRIGGER trg_prevent_unapproved_restaurant_identity_change BEFORE UPDATE OF name, address ON public.restaurants FOR EACH ROW EXECUTE FUNCTION prevent_unapproved_restaurant_identity_change();

alter table public.restaurants enable row level security;

alter table public.restaurant_members enable row level security;

create policy "bite_staff_read_boundary" on public.restaurant_members as RESTRICTIVE for SELECT to authenticated using (((user_id = ( SELECT auth.uid() AS uid)) OR private.bite_restaurant_staff_can(restaurant_id, 'staff_management'::text)));

create policy "members and platform admins read memberships" on public.restaurant_members as PERMISSIVE for SELECT to authenticated using ((is_platform_admin() OR is_restaurant_member(restaurant_id)));

create policy "platform admins delete memberships" on public.restaurant_members as PERMISSIVE for DELETE to authenticated using (is_platform_admin());

create policy "platform admins insert memberships" on public.restaurant_members as PERMISSIVE for INSERT to authenticated with check (is_platform_admin());

create policy "platform admins update memberships" on public.restaurant_members as PERMISSIVE for UPDATE to authenticated using (is_platform_admin()) with check (is_platform_admin());

create policy "owners and managers can update restaurant" on public.restaurants as PERMISSIVE for UPDATE to authenticated using (has_restaurant_role(id, ARRAY['owner'::text, 'manager'::text])) with check (has_restaurant_role(id, ARRAY['owner'::text, 'manager'::text]));

create policy "platform admins can create restaurants" on public.restaurants as PERMISSIVE for INSERT to authenticated with check ((is_platform_admin() AND (created_by = ( SELECT auth.uid() AS uid))));

create policy "platform admins can read all restaurants" on public.restaurants as PERMISSIVE for SELECT to authenticated using (is_platform_admin());

create policy "platform admins can update all restaurants" on public.restaurants as PERMISSIVE for UPDATE to authenticated using (is_platform_admin()) with check (is_platform_admin());

create policy "restaurant members can read restaurant" on public.restaurants as PERMISSIVE for SELECT to authenticated using (is_restaurant_member(id));


-- Isolated role scaffolding: the migration under test must leave these grants
-- and every RLS policy unchanged. Only synthetic test records exist here.
grant usage on schema public,auth,private to authenticated,anon;
grant execute on function auth.uid()to authenticated,anon;
grant select,insert,update,delete on public.restaurants,public.restaurant_members to authenticated;
grant select on public.platform_admins,public.menu_items to authenticated;
