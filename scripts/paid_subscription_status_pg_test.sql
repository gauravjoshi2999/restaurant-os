-- Disposable PostgreSQL acceptance.
begin;
insert into auth.users(id) values
 ('21240000-0000-4000-8000-000000000001'),('21240000-0000-4000-8000-000000000002'),('21240000-0000-4000-8000-000000000003');
insert into public.bite_property_members(property_id,user_id,role) values
 ('f7130000-0000-4000-8000-000000000001','21240000-0000-4000-8000-000000000001','owner'),
 ('f7130000-0000-4000-8000-000000000001','21240000-0000-4000-8000-000000000002','receptionist'),
 ('f7130000-0000-4000-8000-000000000002','21240000-0000-4000-8000-000000000003','owner');
do $$
declare
 p uuid:='f7130000-0000-4000-8000-000000000001';
 u uuid:='21240000-0000-4000-8000-000000000001';
 r uuid:='21240000-0000-4000-8000-000000000002';
 other_p uuid:='f7130000-0000-4000-8000-000000000002';
 other_u uuid:='21240000-0000-4000-8000-000000000003';
 q jsonb;
 s jsonb;
 a uuid;
begin
 if has_function_privilege('anon','public.bite_paid_subscription_status(uuid,uuid)','EXECUTE')
 or has_function_privilege('authenticated','public.bite_paid_subscription_status(uuid,uuid)','EXECUTE')
 or not has_function_privilege('service_role','public.bite_paid_subscription_status(uuid,uuid)','EXECUTE') then
  raise exception 'Status grants incorrect';
 end if;
 s:=public.bite_paid_subscription_status(p,u);
 if s->>'status'<>'not_subscribed' or s->>'pending_checkout' is not null
 or s->'available_offer_codes'<>'[]'::jsonb then raise exception 'Invalid initial status'; end if;
 begin
  perform public.bite_paid_subscription_status(p,r);
  raise exception 'Reception read paid status';
 exception when insufficient_privilege then null;
 end;
 update private.bite_subscription_offers set sale_enabled=true where offer_code='starter_year' and catalog_version=1;
 q:=public.bite_prepare_paid_subscription(p,u,gen_random_uuid(),1,'starter_year');
 a:=(q->>'attempt_id')::uuid;
 s:=public.bite_paid_subscription_status(p,u);
 if s->'pending_checkout'->>'attempt_id'<>a::text or s->'pending_checkout'->>'amount_paise'<>'149900' then
  raise exception 'Pending checkout recovery failed';
 end if;
 if public.bite_paid_subscription_status(other_p,other_u)->>'pending_checkout' is not null then
  raise exception 'Cross-property attempt leak';
 end if;
 update public.bite_property_members set role='owner' where property_id=p and user_id=r;
 s:=public.bite_paid_subscription_status(p,r);
 if s->>'pending_checkout' is not null or s->>'pending_other_owner'<>'true' then
  raise exception 'Other owner checkout exposed';
 end if;
 perform public.bite_record_paid_subscription(p,u,a,'21240001',149900,'INR');
 s:=public.bite_paid_subscription_status(p,u);
 if s->>'status'<>'active' or s->'active_term'->>'term_id'<>a::text or s->>'pending_checkout' is not null then
  raise exception 'Paid activation not reflected';
 end if;
end;
$$;
rollback;
