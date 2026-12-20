-- Empty QA database only, inside BEGIN + migration + this file + ROLLBACK.
-- Uncommitted FK fixtures, no passwords, tokens, Auth API calls or external messages.
do $test$
declare
 actor uuid;
 pid uuid;
 kind text;
 reference uuid;
 doc jsonb;
 outlet uuid;
begin
 if has_function_privilege('anon','public.bite_start_owner_v1(uuid,uuid,jsonb)','EXECUTE')
    or not has_function_privilege('authenticated','public.bite_start_owner_v1(uuid,uuid,jsonb)','EXECUTE') then raise exception 'grant mismatch';end if;
 foreach kind in array array['hotel','hybrid','restaurant'] loop
   actor:=gen_random_uuid();reference:=gen_random_uuid();
   insert into auth.users(id,email,role,aud) values(actor,actor::text||'@example.invalid','authenticated','authenticated');
   perform set_config('request.jwt.claims',jsonb_build_object('role','authenticated','sub',actor)::text,true);
   perform set_config('request.jwt.claim.sub',actor::text,true);
   perform set_config('request.jwt.claim.role','authenticated',true);
   doc:=jsonb_build_object('name','Fixture','type',kind,'owner','Fixture','city','Test','address','Test address','phone','9000000000',
       'rooms',case when kind='restaurant' then '[]' else '[{"number":"101","type":"Standard","rate":1400,"adults":2,"children":0}]' end::jsonb,
       'menu',case when kind='hotel' then '[]' else '[{"name":"Tea","price":20,"diet":"veg"},{"name":"Omelette","price":55,"diet":"egg"},{"name":"Chicken","price":240,"diet":"nonveg"}]' end::jsonb,
       'tables',case when kind='hotel' then 0 else 2 end);
   begin perform public.bite_start_owner_v1(actor,reference,doc);raise exception 'unverified accepted';
   exception when insufficient_privilege then null;end;
   update auth.users set email_confirmed_at=now() where id=actor;
   begin perform public.bite_start_owner_v1(actor,reference,doc||'{"is_published":true}'::jsonb);raise exception 'publish input accepted';
   exception when invalid_parameter_value then null;end;
   begin perform public.bite_start_owner_v1(gen_random_uuid(),reference,doc);raise exception 'wrong identity accepted';
   exception when insufficient_privilege then null;end;
   if kind <> 'restaurant' then
     begin perform public.bite_start_owner_v1(actor,reference,jsonb_set(doc,'{rooms}',(doc->'rooms')||(doc->'rooms')));raise exception 'duplicate room accepted';
     exception when invalid_parameter_value then null;end;
   end if;
   pid:=public.bite_start_owner_v1(actor,reference,doc);
   if not exists(select 1 from public.bite_properties p join public.bite_property_members m on m.property_id=p.id
       where p.id=pid and p.business_type=kind and m.user_id=actor and m.role='owner' and m.active and not 'online_food_orders'=any(p.capabilities))
       or exists(select 1 from public.bite_property_outlets where property_id=pid)
       or not (public.bite_owner_context() @> jsonb_build_array(jsonb_build_object('id',pid,'role','owner'))) then raise exception 'context failed';end if;
   if kind!='restaurant' and (not exists(select 1 from public.bite_rooms where property_id=pid and number='101' and nightly_rate=1400)
       or public.bite_property_trial_usage(pid)->>'status' is distinct from 'trial') then raise exception 'room or trial failed';end if;
   if not exists (select 1 from private.bite_owner_registrations where property_id=pid and contact_person='Fixture')
      or has_table_privilege('authenticated','private.bite_owner_registrations','SELECT') then raise exception 'registration guard failed';end if;
   if kind!='hotel' then
     select restaurant_id into strict outlet from public.bite_outlet_applications where property_id=pid;
     if (select count(*) from public.restaurant_tables where restaurant_id=outlet)<>2
       or not exists(select 1 from public.menu_items where restaurant_id=outlet and not owner_online and not owner_qr and price=20)
       or (select count(*) from public.menu_items where restaurant_id=outlet and dietary_type in ('egg','nonveg') and not is_vegetarian)<>2
       or not exists(select 1 from public.restaurants where id=outlet and not is_published and onboarding_status='pending')
       then raise exception 'private application failed';end if;
     begin
       insert into public.orders(restaurant_id,order_code,channel,amount) values(outlet,'BLOCKED','POS - Counter',20);
       raise exception 'pending order accepted';
     exception when insufficient_privilege then if sqlerrm <> 'Restaurant approval required' then raise;end if;end;
     perform set_config('request.jwt.claim.sub','66666666-6666-4666-8666-666666666666',true);
     update public.restaurants set status='Active',onboarding_status='approved' where id=outlet;
     perform set_config('request.jwt.claim.sub',actor::text,true);
     insert into public.orders(restaurant_id,order_code,channel,amount) values(outlet,'APPROVED','POS - Counter',20);
   end if;
   begin perform public.bite_start_owner_v1(actor,reference,doc);raise exception 'unexpected duplicate' using errcode='23505';
   exception when sqlstate 'P0001' then if sqlerrm not like 'Account already linked%' then raise;end if;end;
 end loop;
 insert into public.orders(restaurant_id,order_code,channel,amount)
    values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','UNCHANGED','POS - Counter',20);
 insert into public.restaurant_members(restaurant_id,user_id,role)
    values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',gen_random_uuid(),'staff') returning user_id into actor;
 insert into auth.users(id,email,email_confirmed_at) values(actor,'staff@example.invalid',now());
 perform set_config('request.jwt.claim.sub',actor::text,true);
 begin perform public.bite_start_owner_v1(actor,gen_random_uuid(),doc);raise exception 'existing staff accepted' using errcode='23505';
 exception when sqlstate 'P0001' then if sqlerrm not like 'Account already linked%' then raise;end if;end;
end
$test$;
select 'owner start fixtures passed' result;
