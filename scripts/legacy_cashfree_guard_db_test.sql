\set ON_ERROR_STOP on
do $$ begin if current_database()<>'bite_legacy_guard_ci' then raise exception 'Synthetic CI database only';end if;end $$;
begin;
set local role service_role;
do $test$
declare o uuid='10000000-0000-4000-8000-000000000001';f uuid='40000000-0000-4000-8000-000000000001';c uuid='20000000-0000-4000-8000-000000000001';p text='bite_10000000000040008000000000000001';i int;x text;expected text;
begin
 if has_function_privilege('anon','public.bite_record_legacy_cashfree_verified_v1(uuid,uuid,uuid,text,numeric,text)','execute') or has_function_privilege('authenticated','public.bite_record_legacy_cashfree_verified_v1(uuid,uuid,uuid,text,numeric,text)','execute') then raise exception 'Public/client RPC exposed';end if;
 if public.bite_record_legacy_cashfree_verified_v1(o,'20000000-0000-4000-8000-000000000002',f,p,123.45,'INR')<>'not_found' then raise exception 'Foreign customer';end if;
 if public.bite_record_legacy_cashfree_verified_v1(o,c,'40000000-0000-4000-8000-000000000002',p,123.45,'INR')<>'mismatch' then raise exception 'Ledger swapped';end if;
 if public.bite_record_legacy_cashfree_verified_v1(o,c,f,p,'NaN'::numeric,'INR')<>'mismatch' or public.bite_record_legacy_cashfree_verified_v1(o,c,f,p,123.44,'INR')<>'mismatch' or public.bite_record_legacy_cashfree_verified_v1(o,c,f,p,123.45,'USD')<>'mismatch' or public.bite_record_legacy_cashfree_verified_v1(o,c,f,'other',123.45,'INR')<>'mismatch' then raise exception 'Invalid provider proof accepted';end if;
 if public.bite_record_legacy_cashfree_verified_v1(o,c,f,p,123.45,'INR')<>'paid' then raise exception 'Canonical payment not recorded';end if;
 if public.bite_record_legacy_cashfree_verified_v1(o,c,f,p,123.45,'INR')<>'already_paid' then raise exception 'Duplicate verification not idempotent';end if;
 for i in 3..9 loop
  o:=('10000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;f:=('40000000-0000-4000-8000-'||lpad(i::text,12,'0'))::uuid;
  x:=public.bite_record_legacy_cashfree_verified_v1(o,c,f,'bite_'||replace(o::text,'-',''),123.45,'INR');
  expected:=case when i in(5,6) then 'not_found' else 'review_required' end;
  if x is distinct from expected then raise exception 'Invalid legacy state % returned %',i,x;end if;
 end loop;
 if (select payment_status from public.order_financials where id='40000000-0000-4000-8000-000000000004')<>'refunded' then raise exception 'Refund history changed';end if;
 raise notice 'PASS: service-only legacy provider proof, exact scope, idempotency, final-state and live-order protection';
end $test$;
rollback;
