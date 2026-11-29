-- Staging proposal only. Apply in isolated QA before any production migration.
-- Freeze the business billing phone once so retries send the identical provider request.
create table private.bite_paid_subscription_billing_contacts(
 attempt_id uuid primary key references private.bite_paid_subscription_attempts(id),
 phone text not null check(phone ~ '^[6-9][0-9]{9}$')
);
alter table private.bite_paid_subscription_billing_contacts enable row level security;
revoke all on private.bite_paid_subscription_billing_contacts from public,anon,authenticated,service_role;

create function public.bite_prepare_paid_subscription_checkout(
 p_property uuid,p_actor uuid,p_request uuid,p_catalog_version integer,p_offer_code text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
 quote jsonb;
 attempt uuid;
 billing_phone text;
begin
 -- This existing command checks the actor, locks the property and freezes the price.
 quote:=public.bite_prepare_paid_subscription(p_property,p_actor,p_request,p_catalog_version,p_offer_code);
 attempt:=(quote->>'attempt_id')::uuid;
 if quote->>'status'<>'pending' then return quote; end if;
 select phone into billing_phone from private.bite_paid_subscription_billing_contacts where attempt_id=attempt;
 if not found then
  select regexp_replace(coalesce(phone,''),'[[:space:]()-]','','g') into billing_phone
  from public.bite_properties where id=p_property;
  if billing_phone ~ '^([+]91|91)[6-9][0-9]{9}$' then billing_phone:=right(billing_phone,10); end if;
  if billing_phone is null or billing_phone !~ '^[6-9][0-9]{9}$' then
   -- Roll back creation of the pending attempt too, so an invalid contact cannot strand checkout.
   raise exception 'Valid property billing phone required' using errcode='P0001';
  end if;
  insert into private.bite_paid_subscription_billing_contacts(attempt_id,phone) values(attempt,billing_phone);
 end if;
 return quote||jsonb_build_object('billing_contact',jsonb_build_object(
  'customer_id','bite_owner_'||replace(p_actor::text,'-',''),'customer_phone',billing_phone));
end;
$$;
revoke all on function public.bite_prepare_paid_subscription_checkout(uuid,uuid,uuid,integer,text) from public,anon,authenticated,service_role;
grant execute on function public.bite_prepare_paid_subscription_checkout(uuid,uuid,uuid,integer,text) to service_role;
