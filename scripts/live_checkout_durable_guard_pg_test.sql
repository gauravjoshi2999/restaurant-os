\set ON_ERROR_STOP on
do $$begin if current_database()<>'bite_cashbook_ci' then raise exception 'CI test only';end if;end$$;
begin;
insert into public.bite_live_checkout_intents(id,restaurant_id,customer_id,amount,currency,status,provider_order_id,provider_attempted_at,created_at,updated_at) values
 ('10000000-0000-4000-8000-000000000001','22222222-2222-4222-8222-222222222222','10000000-0000-4000-8000-000000000010',100,'INR','expired',null,now()-interval '1 day',now()-interval '2 days',now()-interval '1 day'),
 ('10000000-0000-4000-8000-000000000002','22222222-2222-4222-8222-222222222222','10000000-0000-4000-8000-000000000010',100,'INR','awaiting_payment',null,null,now(),now()),
 ('10000000-0000-4000-8000-000000000003','22222222-2222-4222-8222-222222222222','10000000-0000-4000-8000-000000000020',100,'INR','awaiting_payment',null,null,now(),now()),
 ('10000000-0000-4000-8000-000000000004','22222222-2222-4222-8222-222222222222','10000000-0000-4000-8000-000000000010',100,'INR','awaiting_payment',null,null,now(),now());
set local role service_role;
do $test$
declare
 a uuid='10000000-0000-4000-8000-000000000001'; b uuid='10000000-0000-4000-8000-000000000002';
 c uuid='10000000-0000-4000-8000-000000000003'; d uuid='10000000-0000-4000-8000-000000000004';
 u uuid='10000000-0000-4000-8000-000000000010'; v uuid='10000000-0000-4000-8000-000000000020';
 at_time timestamptz; ref text='bite_live_10000000000040008000000000000001'; x jsonb;
begin
 select provider_attempted_at into at_time from public.bite_live_checkout_intents where id=a;
 if public.bite_claim_live_checkout_v1(u,b,null,null)->>'status'<>'previous_payment_unresolved' then raise exception 'historical expired attempt released without evidence';end if;
 if public.bite_claim_live_checkout_v1(v,b,null,null)->>'status'<>'not_found' then raise exception 'cross account claim leaked';end if;
 if public.bite_claim_live_checkout_v1(v,c,null,null)->>'status'<>'claimed' then raise exception 'unrelated customer blocked';end if;
 if public.bite_record_live_checkout_unpaid_v1(u,a,at_time,null,ref,100,'INR','EXPIRED',array['PENDING'])->>'status'<>'payment_check_required' then raise exception 'pending released';end if;
 if public.bite_record_live_checkout_unpaid_v1(u,a,at_time,null,ref,100,'INR','EXPIRED',array['SUCCESS'])->>'status'<>'payment_check_required' then raise exception 'success released';end if;
 if public.bite_record_live_checkout_unpaid_v1(u,a,at_time,null,ref,100,'INR','EXPIRED',null)->>'status'<>'payment_check_required' then raise exception 'missing attempts released';end if;
 if public.bite_record_live_checkout_unpaid_v1(u,a,at_time,null,ref,100,'INR','ACTIVE',array[]::text[])->>'status'<>'payment_check_required' then raise exception 'active order released';end if;
 if public.bite_record_live_checkout_unpaid_v1(u,a,at_time,null,ref,99,'INR','EXPIRED',array[]::text[])->>'status'<>'payment_check_required' then raise exception 'wrong amount released';end if;
 if public.bite_record_live_checkout_unpaid_v1(u,a,at_time-interval '1 second',null,ref,100,'INR','EXPIRED',array[]::text[])->>'status'<>'payment_check_required' then raise exception 'stale snapshot released';end if;
 if public.bite_record_live_checkout_unpaid_v1(u,a,at_time,null,ref,100,'INR','TERMINATED',array['FAILED','USER_DROPPED'])->>'status'<>'expired' then raise exception 'terminal verified unpaid not recorded';end if;
 x:=public.bite_claim_live_checkout_v1(u,b,null,null);
 if x->>'status'<>'claimed' then raise exception 'verified unpaid proof did not release claim';end if;
 if public.bite_claim_live_checkout_v1(u,b,null,null)->>'status'<>'payment_check_required' then raise exception 'stale same-intent claim won';end if;
 if public.bite_claim_live_checkout_v1(u,d,null,null)->>'status'<>'previous_payment_unresolved' then raise exception 'two different claims won';end if;
 if not public.bite_record_live_checkout_paid_conflict_v1(u,a,ref,100,'INR') then raise exception 'late paid conflict not recorded';end if;
 if public.bite_record_live_checkout_unpaid_v1(u,a,at_time,ref,ref,100,'INR','TERMINATED',array[]::text[])->>'status'<>'payment_check_required' then raise exception 'paid conflict released';end if;
 if pg_catalog.has_function_privilege('authenticated','public.bite_claim_live_checkout_v1(uuid,uuid,timestamptz,text)','execute')
 or pg_catalog.has_function_privilege('anon','public.bite_record_live_checkout_unpaid_v1(uuid,uuid,timestamptz,text,text,numeric,text,text,text[])','execute')
 or pg_catalog.has_function_privilege('authenticated','public.bite_record_live_checkout_paid_conflict_v1(uuid,uuid,text,numeric,text)','execute') then raise exception 'client RPC grants exposed';end if;
 raise notice 'PASS: isolated durable payment claims, terminal proof, stale state, tenant scope, late PAID conflict and service-only ACL';
end $test$;
rollback;
