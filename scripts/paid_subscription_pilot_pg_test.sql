-- Disposable DB only; never invokes provider.
begin;
insert into auth.users(id) values ('21260000-0000-4000-8000-000000000001'),('21260000-0000-4000-8000-000000000002');
insert into public.bite_property_members(property_id,user_id,role) values
 ('f7130000-0000-4000-8000-000000000001','21260000-0000-4000-8000-000000000001','owner'),
 ('f7130000-0000-4000-8000-000000000002','21260000-0000-4000-8000-000000000002','owner');
do $$
declare
 p uuid:='f7130000-0000-4000-8000-000000000001';
 u uuid:='21260000-0000-4000-8000-000000000001';
 p2 uuid:='f7130000-0000-4000-8000-000000000002';
 u2 uuid:='21260000-0000-4000-8000-000000000002';
 request uuid:=gen_random_uuid(); q jsonb;
begin
 update private.bite_subscription_offers set sale_enabled=true where offer_code='starter_year' and catalog_version=1;
 if public.bite_paid_subscription_status(p,u)->'available_offer_codes'<>'[]'::jsonb then raise exception 'Unlisted pilot sees offer'; end if;
 begin
  perform public.bite_prepare_paid_subscription(p,u,request,1,'starter_year');
  raise exception 'Unlisted pilot opened checkout';
 exception when invalid_parameter_value then null;
 end;
 insert into private.bite_paid_subscription_pilot_properties values(p,true);
 if not (public.bite_paid_subscription_status(p,u)->'available_offer_codes' ? 'starter_year') then raise exception 'Pilot cannot see offer';end if;
 if public.bite_paid_subscription_status(p2,u2)->'available_offer_codes'<>'[]'::jsonb then raise exception 'Other property sees offer';end if;
 q:=public.bite_prepare_paid_subscription(p,u,request,1,'starter_year');
 update private.bite_paid_subscription_pilot_properties set enabled=false where property_id=p;
 if public.bite_prepare_paid_subscription(p,u,request,1,'starter_year') is distinct from q then raise exception 'Rollback stranded pending attempt';end if;
 if public.bite_paid_subscription_status(p,u)->'pending_checkout'->>'attempt_id'<>q->>'attempt_id' then raise exception 'Rollback hid existing checkout';end if;
 perform public.bite_record_paid_subscription(p,u,(q->>'attempt_id')::uuid,'21260001',149900,'INR');
 if public.bite_paid_subscription_status(p,u)->>'status'<>'active' then raise exception 'Rollback blocked payment settlement';end if;
 if has_table_privilege('authenticated','private.bite_paid_subscription_pilot_properties','SELECT') or has_table_privilege('service_role','private.bite_paid_subscription_pilot_properties','INSERT') then raise exception 'Pilot table privileges incorrect';end if;
end$$;
rollback;
