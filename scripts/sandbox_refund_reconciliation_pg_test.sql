-- Execute only in disposable CI database after candidate.
do $$begin if current_database()<>'bite_cashbook_ci' then raise exception 'CI only';end if;end$$;
begin;
update public.bite_sandbox_order_drafts set payment_status='sandbox_refunded',sandbox_refunded_paise=11900,sandbox_refund_revision=1
where id='a1111111-1111-4111-8111-111111111111';
do $$begin
 begin update public.bite_sandbox_order_drafts set payment_status='sandbox_paid' where id='a1111111-1111-4111-8111-111111111111';raise exception 'unexpected_reactivation';exception when others then if sqlerrm='unexpected_reactivation' then raise;end if;end;
 begin update public.bite_sandbox_order_drafts set fulfillment_status='Accepted' where id='a1111111-1111-4111-8111-111111111111';raise exception 'unexpected_fulfillment';exception when others then if sqlerrm='unexpected_fulfillment' then raise;end if;end;
 begin update public.bite_sandbox_order_drafts set sandbox_refunded_paise=12000 where id='a1111111-1111-4111-8111-111111111111';raise exception 'unexpected_overrefund';exception when others then if sqlerrm='unexpected_overrefund' then raise;end if;end;
 if has_table_privilege('authenticated','public.bite_sandbox_order_drafts','UPDATE') or has_table_privilege('anon','public.bite_sandbox_order_drafts','UPDATE') or has_function_privilege('anon','public.bite_my_sandbox_orders()','EXECUTE') then raise exception 'unexpected grant';end if;
end$$;
set local role authenticated;
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
do $$begin
 if (select count(*) from public.bite_my_sandbox_orders())<>1 or not exists(select 1 from public.bite_my_sandbox_orders() where payment_status='sandbox_refunded' and fulfillment_status='Received') then raise exception 'own refunded history failed';end if;
end$$;
reset role;
rollback;
select 'PASS sandbox refund evidence and invoker history, cross-account isolation, stale payment/fulfillment/overrefund guard' as result;
