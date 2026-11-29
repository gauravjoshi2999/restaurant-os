-- Disposable database only. Test the owner-bound lookup and receipt retry.
begin;
insert into auth.users(id) values
 ('21220000-0000-4000-8000-000000000001'),('21220000-0000-4000-8000-000000000002');
insert into public.bite_property_members(property_id,user_id,role) values
 ('f7130000-0000-4000-8000-000000000001','21220000-0000-4000-8000-000000000001','owner'),
 ('f7130000-0000-4000-8000-000000000001','21220000-0000-4000-8000-000000000002','receptionist'),
 ('f7130000-0000-4000-8000-000000000002','21220000-0000-4000-8000-000000000002','owner');
do $$
declare
 p uuid:='f7130000-0000-4000-8000-000000000001';
 other_p uuid:='f7130000-0000-4000-8000-000000000002';
 u uuid:='21220000-0000-4000-8000-000000000001';
 other_u uuid:='21220000-0000-4000-8000-000000000002';
 a uuid;
 q jsonb;
 r jsonb;
begin
 if has_function_privilege('authenticated','public.bite_read_paid_subscription_attempt(uuid,uuid,uuid)','EXECUTE')
 or has_function_privilege('anon','public.bite_read_paid_subscription_attempt(uuid,uuid,uuid)','EXECUTE')
 or not has_function_privilege('service_role','public.bite_read_paid_subscription_attempt(uuid,uuid,uuid)','EXECUTE') then
  raise exception 'Attempt lookup grants incorrect';
 end if;
 update private.bite_subscription_offers set sale_enabled=true where offer_code='starter_year' and catalog_version=1;
 q:=public.bite_prepare_paid_subscription(p,u,gen_random_uuid(),1,'starter_year');
 a:=(q->>'attempt_id')::uuid;
 q:=public.bite_read_paid_subscription_attempt(p,u,a);
 if q->>'status'<>'pending' or q->>'amount_paise'<>'149900' or q->>'receipt' is not null then
  raise exception 'Pending quote not correctly loaded';
 end if;
 begin
  perform public.bite_read_paid_subscription_attempt(p,other_u,a);
  raise exception 'Reception read paid checkout';
 exception when insufficient_privilege then null;
 end;
 begin
  perform public.bite_read_paid_subscription_attempt(other_p,other_u,a);
  raise exception 'Other property read paid checkout';
 exception when insufficient_privilege then null;
 end;
 r:=public.bite_record_paid_subscription(p,u,a,'21220001',149900,'INR');
 q:=public.bite_read_paid_subscription_attempt(p,u,a);
 if q->>'status'<>'paid' or q->'receipt' is distinct from r then
  raise exception 'Saved receipt retry mismatch';
 end if;
end;
$$;
rollback;
