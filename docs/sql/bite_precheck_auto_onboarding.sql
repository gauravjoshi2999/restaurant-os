-- Requires #512 and the existing trial and paid ledgers. No new account,
-- entitlement, property, outlet, reservation, message or token at deployment.
begin;
set local lock_timeout='2s';
set local statement_timeout='30s';

create table private.bite_pc_defaults (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 excluded uuid[] not null default '{}' check(array_position(excluded,null::uuid) is null),
 terms text not null check(length(trim(terms)) between 20 and 3000),
 privacy text not null check(length(trim(privacy)) between 20 and 3000)
);
alter table private.bite_pc_defaults enable row level security;
revoke all on private.bite_pc_defaults from public,anon,authenticated,service_role;
insert into private.bite_pc_defaults(terms,privacy) values(
 $terms$प्री चेक-इन वैकल्पिक है। आप रिसेप्शन पर भी फ़ॉर्म भर सकते हैं। मूल पहचान पत्र रिसेप्शन पर दिखाएँ। आधार ज़रूरी नहीं है। आधार की फोटो न भेजें। कमरा स्टाफ की पुष्टि पर ही मिलेगा।
Pre check-in is optional. You can complete registration at reception. Present original ID on arrival. Aadhaar is optional. Do not upload an Aadhaar image. Staff confirm check-in at the desk.$terms$,
 $privacy$होटल के अधिकृत कर्मचारी इस बुकिंग के लिए आपके संपर्क, आने का समय, साथियों के नाम, अनुरोध और पहचान की जानकारी देखेंगे। केवल सहमति वाले साथियों का विवरण दें। लिंक अधिकतम 24 घंटे मान्य है। अस्थायी जानकारी चेक-इन या बुकिंग रद्द होने पर हटेगी। अवधि समाप्त होने पर 15 मिनट के भीतर सफ़ाई होगी। होटल का वैधानिक रजिस्टर अलग रहेगा। सुधार, सहमति वापस लेने या किसी प्रश्न के लिए होटल रिसेप्शन से संपर्क करें।
Authorised hotel staff review your contact details, arrival, companions, requests and identity information for this reservation. Include companions only with their consent. Links last up to 24 hours. Temporary details are removed on check-in or cancellation, or within 15 minutes after expiry. The hotel keeps statutory registration records separately. Contact hotel reception to correct information, withdraw consent or ask questions.$privacy$);

-- Current entitlement only. A historical paid term cannot fall back to trial.
create function private.bite_pc_eligible(p_id uuid) returns boolean
language sql stable security invoker set search_path='' as $eligibility$
 select exists(
  select 1 from public.bite_properties p
  join public.bite_businesses b on b.id=p.business_id
  join public.bite_property_members m on m.property_id=p.id and m.user_id=b.owner_id and m.role='owner' and m.active
  join auth.users u on u.id=b.owner_id
  where p.id=p_id and p.business_type in ('hotel','hybrid')
   and array['hotel_rooms','guest_register','reservations']::text[] <@ p.capabilities
   and u.email is not null and u.email_confirmed_at is not null and u.deleted_at is null
   and not coalesce(u.is_anonymous,false) and (u.banned_until is null or u.banned_until<=statement_timestamp())
   and not exists(select from public.platform_admins x where x.user_id=b.owner_id)
   and not exists(select from public.bite_property_members x where x.property_id=p.id
     and x.role='owner' and x.active and x.user_id<>b.owner_id)
   and (
    exists(select from private.bite_paid_subscription_terms t
     join private.bite_paid_subscription_attempts a on a.id=t.receipt_id and a.property_id=t.property_id
     join private.bite_paid_subscription_receipts r on r.attempt_id=a.id
     where t.property_id=p.id and a.status='paid' and r.verified_at<=statement_timestamp()
      and t.starts_at<=statement_timestamp() and t.ends_at>statement_timestamp())
    or (not exists(select from private.bite_paid_subscription_terms t where t.property_id=p.id)
     and exists(select from private.bite_property_trials t where t.property_id=p.id
      and t.starts_at<=statement_timestamp() and t.ends_at>statement_timestamp()))
   )
 )
$eligibility$;
revoke all on function private.bite_pc_eligible(uuid) from public,anon,authenticated,service_role;

-- Patch only the #512 enrolment guard and issue branch. Preserve the exact
-- actor, booking, revision, document permissions, audit trail, OID and grants.
do $install$
declare
 fn regprocedure:='private.bite_pc_staff(uuid,uuid,text,uuid,text)'::regprocedure;
 source text;
 old_guard text:=$old$if not exists(select from private.bite_pc_enabled where property_id=p_property) then return '{"enabled":false}'; end if;$old$;
 new_guard text:=$new$if p_action in ('issue','list') then
  if not private.bite_pc_eligible(p_property)
     or not exists(select from private.bite_pc_defaults d where not(p_property=any(d.excluded))
        and (d.enabled or exists(select from private.bite_pc_enabled e where e.property_id=p_property))) then
   -- Permit an authorised desk to finish or revoke already-issued bookings.
   if p_action='issue' then raise insufficient_privilege; end if;
   if not exists(select from private.bite_pc where hotel=p_property) then return '{"enabled":false}'; end if;
  end if;
 elsif not exists(select from private.bite_pc_enabled where property_id=p_property) then
  return '{"enabled":false}';
 end if;$new$;
 anchor text:=$raw$raw:=encode(extensions.gen_random_bytes(32),'hex');$raw$;
 provision text:=$policy$-- Only after authorisation, booking lock, state and revision validation.
  perform 1 from private.bite_pc_defaults d where not(p_property=any(d.excluded))
   and (d.enabled or exists(select from private.bite_pc_enabled e where e.property_id=p_property)) for share;
  if not found then raise insufficient_privilege; end if;
  insert into private.bite_pc_enabled(property_id,terms,privacy)
   select p_property,d.terms,d.privacy from private.bite_pc_defaults d where d.enabled
   on conflict(property_id) do nothing;
  perform 1 from private.bite_pc_enabled where property_id=p_property for share;
  if not found then raise insufficient_privilege; end if;
  $policy$;
begin
 select pg_get_functiondef(oid) into strict source from pg_proc where oid=fn and prosecdef
  and encode(sha256(convert_to(prosrc,'UTF8')),'hex')='89359c0a12ea198d091bf0584e4908ce8e99e1bcf9c2bd1f12b37d1ae982b42d';
 if strpos(source,old_guard)=0 or strpos(source,anchor)=0 then raise exception 'Pre-check-in source drift'; end if;
 execute replace(replace(source,old_guard,new_guard),anchor,provision||anchor);
end $install$;
commit;
-- Release: verify cleanup, approved notice, ACL and CI before enabling defaults.
-- Rollback for new enrolments: set enabled=false. Append property UUIDs to
-- excluded to stop issuance for specific properties, including previously bound
-- policies. Existing tokens remain subject to normal revocation and cleanup.
