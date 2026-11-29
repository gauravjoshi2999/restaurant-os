-- Disposable database only; no provider or production data.
begin;
insert into auth.users(id) values
 ('21230000-0000-4000-8000-000000000001'),('21230000-0000-4000-8000-000000000002');
insert into public.bite_property_members(property_id,user_id,role) values
 ('f7130000-0000-4000-8000-000000000001','21230000-0000-4000-8000-000000000001','owner'),
 ('f7130000-0000-4000-8000-000000000001','21230000-0000-4000-8000-000000000002','receptionist');
do $$
declare
 p uuid:='f7130000-0000-4000-8000-000000000001';
 u uuid:='21230000-0000-4000-8000-000000000001';
 other_u uuid:='21230000-0000-4000-8000-000000000002';
 request uuid:=gen_random_uuid();
 q jsonb;
 a uuid;
begin
 if has_function_privilege('authenticated','public.bite_prepare_paid_subscription_checkout(uuid,uuid,uuid,integer,text)','EXECUTE')
 or has_function_privilege('anon','public.bite_prepare_paid_subscription_checkout(uuid,uuid,uuid,integer,text)','EXECUTE')
 or not has_function_privilege('service_role','public.bite_prepare_paid_subscription_checkout(uuid,uuid,uuid,integer,text)','EXECUTE')
 or has_table_privilege('service_role','private.bite_paid_subscription_billing_contacts','SELECT') then
  raise exception 'Billing contact grants incorrect';
 end if;
 update public.bite_properties set phone='+91 98765 43210' where id=p;
 begin
  perform public.bite_prepare_paid_subscription_checkout(p,u,request,1,'starter_year');
  raise exception 'Disabled offer opened checkout';
 exception when invalid_parameter_value then null;
 end;
 update private.bite_subscription_offers set sale_enabled=true where offer_code='starter_year' and catalog_version=1;
 begin
  perform public.bite_prepare_paid_subscription_checkout(p,other_u,request,1,'starter_year');
  raise exception 'Reception opened checkout';
 exception when insufficient_privilege then null;
 end;
 update public.bite_properties set phone=null where id=p;
 begin
  perform public.bite_prepare_paid_subscription_checkout(p,u,request,1,'starter_year');
  raise exception 'Invalid phone was accepted' using errcode='P9999';
 exception when raise_exception then
  if sqlerrm<>'Valid property billing phone required' then raise; end if;
 end;
 if exists(select 1 from private.bite_paid_subscription_attempts where property_id=p and request_id=request) then
  raise exception 'Invalid phone left a pending attempt';
 end if;
 update public.bite_properties set phone='+91 98765 43210' where id=p;
 q:=public.bite_prepare_paid_subscription_checkout(p,u,request,1,'starter_year');
 a:=(q->>'attempt_id')::uuid;
 if q->>'amount_paise'<>'149900' or q->'billing_contact'->>'customer_phone'<>'9876543210' then
  raise exception 'Frozen price or normalized contact incorrect';
 end if;
 update public.bite_properties set phone='9123456789' where id=p;
 if q is distinct from public.bite_prepare_paid_subscription_checkout(p,u,request,1,'starter_year') then
  raise exception 'Retry changed the frozen provider request';
 end if;
 perform public.bite_record_paid_subscription(p,u,a,'21230001',149900,'INR');
 q:=public.bite_prepare_paid_subscription_checkout(p,u,request,1,'starter_year');
 if q->>'status'<>'paid' or q ? 'billing_contact' then
  raise exception 'Already-paid attempt was not recovered safely';
 end if;
end;
$$;
rollback;
