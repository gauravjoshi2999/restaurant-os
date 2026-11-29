-- Staging proposal: promote into a numbered migration only after isolated QA.
-- No paid offers are enabled and this function does not change any payment rows.
create function public.bite_read_paid_subscription_attempt(p_property uuid,p_actor uuid,p_attempt uuid)
returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare
 a private.bite_paid_subscription_attempts%rowtype;
 receipt jsonb;
begin
 if not private.bite_paid_subscription_owner(p_property,p_actor) then
  raise exception 'Active property Owner required' using errcode='42501';
 end if;
 select * into a from private.bite_paid_subscription_attempts where id=p_attempt and property_id=p_property and owner_id=p_actor;
 if not found then raise exception 'Checkout not found' using errcode='42501'; end if;
 select jsonb_build_object('attempt_id',a.id,'verified_at',r.verified_at,'offer',a.offer_snapshot)
 into receipt from private.bite_paid_subscription_receipts r where r.attempt_id=a.id;
 return jsonb_build_object('attempt_id',a.id,'amount_paise',a.amount_paise,
  'currency',a.currency,'status',a.status,'expires_at',a.expires_at,'receipt',receipt);
end;
$$;
revoke all on function public.bite_read_paid_subscription_attempt(uuid,uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.bite_read_paid_subscription_attempt(uuid,uuid,uuid) to service_role;
