-- Isolated database only. Do not issue an HTTP request or schedule a job.
begin;
insert into auth.users(id) values ('21250000-0000-4000-8000-000000000001');
insert into public.bite_property_members(property_id,user_id,role) values
 ('f7130000-0000-4000-8000-000000000001','21250000-0000-4000-8000-000000000001','owner');
do $$
declare
 p uuid:='f7130000-0000-4000-8000-000000000001';
 u uuid:='21250000-0000-4000-8000-000000000001';
 a uuid; q jsonb; ts bigint; sig text;
begin
 if has_function_privilege('anon','public.bite_pending_subscription_reconciliation()','EXECUTE')
 or has_function_privilege('authenticated','public.bite_verify_subscription_dispatch(bigint,text)','EXECUTE')
 or has_function_privilege('authenticated','public.bite_observe_subscription_reconciliation(uuid,text)','EXECUTE')
 or not has_function_privilege('service_role','public.bite_pending_subscription_reconciliation()','EXECUTE') then
  raise exception 'Reconciliation grants incorrect';
 end if;
 ts:=extract(epoch from clock_timestamp())::bigint;
 select encode(extensions.hmac(ts::text||':paid-subscription-reconcile',decrypted_secret,'sha256'),'hex')
 into sig from vault.decrypted_secrets where name='bite_paid_subscription_dispatch_key';
 if public.bite_verify_subscription_dispatch(ts,sig) is distinct from true
 or public.bite_verify_subscription_dispatch(ts,repeat('0',64)) is distinct from false
 or public.bite_verify_subscription_dispatch(ts-300,sig) is distinct from false then
  raise exception 'Scheduler authentication failed';
 end if;
 if public.bite_pending_subscription_reconciliation()<>'[]'::jsonb then raise exception 'Initial queue not empty'; end if;
 update private.bite_subscription_offers set sale_enabled=true where offer_code='starter_year' and catalog_version=1;
 q:=public.bite_prepare_paid_subscription(p,u,gen_random_uuid(),1,'starter_year'); a:=(q->>'attempt_id')::uuid;
 if public.bite_pending_subscription_reconciliation()<>'[]'::jsonb then raise exception 'Fresh attempt polled too early';end if;
 update private.bite_paid_subscription_attempts set created_at=statement_timestamp()-interval '10 minutes' where id=a;
 q:=public.bite_pending_subscription_reconciliation();
 if jsonb_array_length(q)<>1 or q->0->>'attempt_id'<>a::text or q->0->>'amount_paise'<>'149900' then
  raise exception 'Pending attempt not recovered';
 end if;
 perform public.bite_observe_subscription_reconciliation(a,'review');
 if public.bite_pending_subscription_reconciliation()<>'[]'::jsonb then raise exception 'Reconciliation backoff ignored';end if;
 update private.bite_subscription_reconciliation_checks set checked_at=statement_timestamp()-interval '6 minutes' where attempt_id=a;
 if jsonb_array_length(public.bite_pending_subscription_reconciliation())<>1 then raise exception 'Retry not recovered';end if;
 perform public.bite_record_paid_subscription(p,u,a,'21250001',149900,'INR');
 if public.bite_pending_subscription_reconciliation()<>'[]'::jsonb then raise exception 'Paid attempt remained in pending queue';end if;
end$$;
rollback;
