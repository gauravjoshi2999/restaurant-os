-- PP02/PP21: private operator review of an EXISTING single origin outlet.
-- Bind the confirmed property name, outlet name and city to $1, $2 and $3.
-- Compare independently before joining. Do not use names to create a link,
-- identify the person speaking, grant access or infer publication consent.
-- Require private access to the full catalog. Filtered RLS views cannot rule
-- out competing links. This SELECT returns no contact data or record IDs.
with input as (
  select lower(nullif(btrim($1::text), '')) as property_name,
         lower(nullif(btrim($2::text), '')) as outlet_name,
         lower(nullif(btrim($3::text), '')) as city
), properties as (
  select p.id, p.origin_restaurant_id
  from public.bite_properties p, input i
  where lower(btrim(p.name)) = i.property_name
), outlets as (
  select r.id
  from public.restaurants r, input i
  where lower(btrim(r.name)) = i.outlet_name and lower(btrim(r.city)) = i.city
), pair as (
  select p.id as property_id, o.id as restaurant_id,
         p.origin_restaurant_id = o.id as is_origin
  from properties p cross join outlets o
  where (select count(*) from properties) = 1 and (select count(*) from outlets) = 1
), review as (
  select is_origin,
         (select count(*) from public.bite_property_outlets po
          where po.property_id = x.property_id) as property_links,
         (select count(*) from public.bite_property_outlets po
          where po.restaurant_id = x.restaurant_id) as outlet_links,
         exists(select 1 from public.bite_property_outlets po
                where po.restaurant_id = x.restaurant_id and po.property_id = x.property_id) as exact_pair,
         exists(select 1 from public.bite_outlet_applications a
                where a.restaurant_id = x.restaurant_id
                  and a.property_id is distinct from x.property_id) as different_application,
         exists(select 1 from public.bite_properties p
                where p.origin_restaurant_id = x.restaurant_id and p.id <> x.property_id) as other_origin,
         exists(select 1 from public.bite_property_members pm
                join public.restaurant_members rm on rm.user_id = pm.user_id
                where pm.property_id = x.property_id and pm.active is true
                  and lower(pm.role::text) = 'owner' and rm.restaurant_id = x.restaurant_id
                  and lower(rm.role::text) = 'owner') as common_owner
  from pair x
)
select case
         when r.is_origin is not true then 'HOLD_TARGET_OR_ORIGIN'
         when r.exact_pair is not true or r.property_links <> 1 or r.outlet_links <> 1
           then 'HOLD_LINK_SCOPE'
         when r.different_application or r.other_origin then 'HOLD_CONFLICT'
         when r.common_owner is not true then 'HOLD_OWNER_RELATION'
         else 'EXISTING_ORIGIN_LINK_CONSISTENT'
       end as mapping_review,
       r.property_links, r.outlet_links, r.exact_pair, r.is_origin, r.common_owner,
       r.different_application, r.other_origin,
       false as identity_proved_by_query, false as publication_authorized_by_query
from input i left join review r on true;
