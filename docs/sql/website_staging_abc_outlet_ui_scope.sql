-- Existing isolated Abc hybrid property only. No new accounts or approval.
begin;
set local lock_timeout='5s';
set local statement_timeout='30s';
do $pre$
begin
 if (select count(*) from auth.users)<>3
 or (select count(*) from public.bite_properties)<>1
 or not exists(select 1 from public.bite_properties p join public.bite_businesses b on b.id=p.business_id
 join bite_partner_stage_private.website_owner_identity i on i.user_id=b.owner_id
 join public.bite_property_members m on m.property_id=p.id and m.user_id=i.user_id and m.active and m.role='owner'
 where p.id='9dfa5c78-a4a4-4c7f-a57a-cd2e4d1eb1ca' and p.name='Abc' and p.business_type='hybrid')
 or exists(select 1 from public.bite_outlet_applications)
 or exists(select 1 from public.bite_property_outlets)
 or exists(select 1 from public.restaurants where is_published or onboarding_status='approved')
 or to_regprocedure('public.bite_website_outlet_setup_v1(uuid)') is not null
 or to_regprocedure('public.bite_website_pending_menu_add_v1(uuid,uuid,jsonb,uuid)') is not null
 or to_regprocedure('public.bite_website_admin_outlet_owner_v1(uuid)') is not null
 then raise exception 'Unexpected isolated Abc predecessor'; end if;
end $pre$;
create function bite_partner_stage_private.website_abc_outlet_setup(p_property uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare r public.restaurants%rowtype; n integer; mapped boolean;
begin
 perform bite_partner_stage_private.website_preference_owner_scope(p_property);
 if p_property is distinct from '9dfa5c78-a4a4-4c7f-a57a-cd2e4d1eb1ca'::uuid then
 raise exception 'Only designated staging property' using errcode='42501';end if;
 select count(*) into n from public.bite_outlet_applications a where a.property_id=p_property and a.submitted_by=auth.uid();
 if n>1 then raise exception 'Multiple applications require manual review';end if;
 if n=0 then
  perform bite_partner_stage_private.website_outlet_scope(p_property);
  return jsonb_build_object('version',1,'property_id',p_property,'application',null,'items','[]'::jsonb,'mapped',false);
 end if;
 select rr.* into strict r from public.bite_outlet_applications a join public.restaurants rr on rr.id=a.restaurant_id
 where a.property_id=p_property and a.submitted_by=auth.uid();
 if r.is_published or exists(select 1 from bite_partner_stage_private.website_owner_identity i where i.restaurant_id=r.id) then
 raise exception 'Unexpected outlet boundary' using errcode='42501';end if;
 mapped:=exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=r.id);
 if mapped then perform bite_partner_stage_private.website_operational_scope(p_property,r.id);
 else perform bite_partner_stage_private.website_outlet_scope(p_property);end if;
 return jsonb_build_object('version',1,'property_id',p_property,'mapped',mapped,
 'application',jsonb_build_object('id',r.id,'name',r.name,'status',r.onboarding_status,'pickup',r.accepts_pickup,'published',r.is_published),
 'items',(select coalesce(jsonb_agg(jsonb_build_object('id',m.id,'name',m.name,'price',m.price,'dietary_type',m.dietary_type,'available',m.is_available) order by m.created_at,m.id),'[]'::jsonb)
 from public.menu_items m where m.restaurant_id=r.id));
end $fn$;
create function bite_partner_stage_private.website_abc_pending_menu_add(p_property uuid,p_restaurant uuid,p_payload jsonb,p_request uuid)
returns jsonb language plpgsql security definer set search_path='' as $fn$
declare prior public.bite_property_commands%rowtype; item uuid; price numeric; result jsonb; payload jsonb;
begin
 perform bite_partner_stage_private.website_preference_owner_scope(p_property);
 if p_property is distinct from '9dfa5c78-a4a4-4c7f-a57a-cd2e4d1eb1ca'::uuid or p_restaurant is null then
 raise exception 'Only designated staging property' using errcode='42501';end if;
 perform 1 from public.bite_properties where id=p_property for update;
 perform bite_partner_stage_private.website_outlet_scope(p_property);
 if not exists(select 1 from public.bite_outlet_applications a where a.property_id=p_property and a.restaurant_id=p_restaurant and a.submitted_by=auth.uid())
 or not bite_partner_stage_private.website_pending_menu_scope(p_restaurant,null)
 then raise exception 'Verified pending application required' using errcode='42501';end if;
 if p_request is null or jsonb_typeof(p_payload) is distinct from 'object'
 or exists(select 1 from jsonb_object_keys(p_payload) k where k not in ('name','price','dietary_type'))
 or length(btrim(coalesce(p_payload->>'name',''))) not between 1 and 120
 or jsonb_typeof(p_payload->'price') is distinct from 'number'
 or coalesce(p_payload->>'dietary_type','') not in ('veg','egg','nonveg')
 then raise exception 'Valid item name, price and dietary type required' using errcode='22023';end if;
 price:=(p_payload->>'price')::numeric;
 if price not between 0 and 999999.99 or price<>round(price,2) then raise exception 'Invalid menu price' using errcode='22023';end if;
 payload:=p_payload||jsonb_build_object('restaurant_id',p_restaurant);
 select * into prior from public.bite_property_commands c where c.property_id=p_property and c.request_id=p_request;
 if found then
  if prior.created_by<>auth.uid() or prior.action<>'website_pending_menu_add' or prior.payload<>payload then
  raise exception 'Request ID reused with different details';end if;
  return prior.result;
 end if;
 perform 1 from public.restaurants where id=p_restaurant for update;
 if not bite_partner_stage_private.website_pending_menu_scope(p_restaurant,null) then raise exception 'Pending scope changed' using errcode='42501';end if;
 insert into public.menu_items(restaurant_id,name,price,is_vegetarian,dietary_type,is_available)
 values(p_restaurant,btrim(p_payload->>'name'),price,p_payload->>'dietary_type'='veg',p_payload->>'dietary_type',true)
 returning id into item;
 result:=jsonb_build_object('id',item,'restaurant_id',p_restaurant,'confirmed',true);
 insert into public.bite_property_commands(property_id,request_id,action,payload,result,created_by)
 values(p_property,p_request,'website_pending_menu_add',payload,result,auth.uid());
 return result;
end $fn$;
create function bite_partner_stage_private.website_abc_admin_outlet_owner(p_restaurant uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $fn$
declare pid uuid;
begin
 if not coalesce(bite_partner_stage_private.website_secondary_role('admin'),false)
 or not bite_partner_stage_private.website_admin_read_outlet(p_restaurant)
 then raise exception 'Separate authorized Admin required' using errcode='42501';end if;
 select a.property_id into strict pid from public.bite_outlet_applications a where a.restaurant_id=p_restaurant;
 if pid is distinct from '9dfa5c78-a4a4-4c7f-a57a-cd2e4d1eb1ca'::uuid then raise exception 'Only designated staging property' using errcode='42501';end if;
 return jsonb_build_object('version',1,'property_id',pid,'restaurant_id',p_restaurant,'owner_verified',true,
 'mapped',exists(select 1 from public.bite_property_outlets o where o.property_id=pid and o.restaurant_id=p_restaurant));
end $fn$;
create function public.bite_website_outlet_setup_v1(p_property uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$select bite_partner_stage_private.website_abc_outlet_setup(p_property)$fn$;
create function public.bite_website_pending_menu_add_v1(p_property uuid,p_restaurant uuid,p_payload jsonb,p_request uuid)
returns jsonb language sql security invoker set search_path='' as $fn$select bite_partner_stage_private.website_abc_pending_menu_add(p_property,p_restaurant,p_payload,p_request)$fn$;
create function public.bite_website_admin_outlet_owner_v1(p_restaurant uuid)
returns jsonb language sql stable security invoker set search_path='' as $fn$select bite_partner_stage_private.website_abc_admin_outlet_owner(p_restaurant)$fn$;
revoke all on function bite_partner_stage_private.website_abc_outlet_setup(uuid),bite_partner_stage_private.website_abc_pending_menu_add(uuid,uuid,jsonb,uuid),bite_partner_stage_private.website_abc_admin_outlet_owner(uuid),public.bite_website_outlet_setup_v1(uuid),public.bite_website_pending_menu_add_v1(uuid,uuid,jsonb,uuid),public.bite_website_admin_outlet_owner_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function bite_partner_stage_private.website_abc_outlet_setup(uuid),bite_partner_stage_private.website_abc_pending_menu_add(uuid,uuid,jsonb,uuid),bite_partner_stage_private.website_abc_admin_outlet_owner(uuid),public.bite_website_outlet_setup_v1(uuid),public.bite_website_pending_menu_add_v1(uuid,uuid,jsonb,uuid),public.bite_website_admin_outlet_owner_v1(uuid) to authenticated;
set local role authenticated;
set local request.jwt.claims='{}';
do $deny$
begin
 begin perform public.bite_website_outlet_setup_v1('9dfa5c78-a4a4-4c7f-a57a-cd2e4d1eb1ca');raise exception 'Missing session read allowed';exception when insufficient_privilege then null;end;
 begin perform public.bite_website_pending_menu_add_v1('9dfa5c78-a4a4-4c7f-a57a-cd2e4d1eb1ca',gen_random_uuid(),'{}',gen_random_uuid());raise exception 'Missing session write allowed';exception when insufficient_privilege then null;end;
 begin perform public.bite_website_admin_outlet_owner_v1(gen_random_uuid());raise exception 'Missing Admin session allowed';exception when insufficient_privilege then null;end;
end $deny$;
reset role;
notify pgrst,'reload schema';
commit;
