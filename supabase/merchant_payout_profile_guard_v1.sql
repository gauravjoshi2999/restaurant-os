-- Keep draft review available. An approved local destination is necessary,
-- never sufficient evidence of a provider transfer or bank credit.
set local lock_timeout = '2s';
set local statement_timeout = '12s';

create function private.bite_payout_approval_required_v1()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if tg_op='INSERT' then
    if new.status in ('pending','processing','paid') or new.amount_paid is distinct from 0::numeric
       or new.paid_at is not null then
      raise exception 'Review the unpaid draft before release' using errcode='23514';
    end if;
    return new;
  end if;

  if new.restaurant_id is distinct from old.restaurant_id then
    raise exception 'Settlement restaurant is immutable' using errcode='23514';
  end if;
  if old.status='paid' then
    if new is distinct from old then
      raise exception 'Paid settlement history is immutable' using errcode='23514';
    end if;
    return new;
  end if;
  if new.amount_paid is distinct from old.amount_paid and
     (new.status not in ('processing','paid') or new.amount_paid is null
      or new.amount_paid<old.amount_paid or new.amount_paid>new.net_payable
      or new.amount_paid::text in ('NaN','Infinity','-Infinity')) then
    raise exception 'Payment amount requires a reviewed release' using errcode='23514';
  end if;
  if new.paid_at is distinct from old.paid_at and new.status is distinct from 'paid' then
    raise exception 'Paid timestamp requires a paid settlement' using errcode='23514';
  end if;
  if new.status in ('pending','processing','paid') then
    -- Serialize with profile revocation; never read bank details into the function.
    perform 1 from public.restaurant_payout_profiles
     where restaurant_id=new.restaurant_id and approval_status='Approved' for share;
    if not found then
      raise exception 'An approved restaurant payout profile is required' using errcode='23514';
    end if;
  end if;
  if new.status='paid' and
     (new.paid_at is null or not isfinite(new.paid_at) or new.amount_paid is distinct from new.net_payable
      or new.amount_paid is null or new.amount_paid::text in ('NaN','Infinity','-Infinity')
      or nullif(btrim(new.provider_reference),'') is null) then
    raise exception 'Paid status requires the exact amount, timestamp and provider reference' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function private.bite_payout_approval_required_v1()
  from public,anon,authenticated,service_role;

create trigger bite_payout_approval_required_v1
before insert or update
on public.restaurant_settlements
for each row execute function private.bite_payout_approval_required_v1();
