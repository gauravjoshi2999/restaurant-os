#!/usr/bin/env bash
# Ephemeral PostgreSQL CI only. No real provider or production records.
set -euo pipefail
[[ "${PGHOST:-}" == localhost || "${PGHOST:-}" == 127.0.0.1 ]] || { echo 'loopback required'; exit 1; }
[[ "${PGDATABASE:-}" == bite_cashbook_ci ]] || { echo 'CI database required'; exit 1; }
psql -v ON_ERROR_STOP=1 <<'SQL'
do $$begin if current_database()<>'bite_cashbook_ci' then raise exception 'CI only';end if;end$$;
insert into public.bite_live_checkout_intents(id,restaurant_id,customer_id,amount,currency,status,created_at,updated_at) values
 ('30000000-0000-4000-8000-000000000001','22222222-2222-4222-8222-222222222222','30000000-0000-4000-8000-000000000010',100,'INR','awaiting_payment',now(),now()),
 ('30000000-0000-4000-8000-000000000002','22222222-2222-4222-8222-222222222222','30000000-0000-4000-8000-000000000010',100,'INR','awaiting_payment',now(),now());
SQL
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
claim() {
 psql -X -v ON_ERROR_STOP=1 -At -v intent="$1" <<'SQL'
begin;
set local role service_role;
select public.bite_claim_live_checkout_v1('30000000-0000-4000-8000-000000000010', :'intent'::uuid,null,null)->>'status';
select pg_sleep(0.5);
commit;
SQL
}
claim 30000000-0000-4000-8000-000000000001 > "$tmp/a" & one=$!
claim 30000000-0000-4000-8000-000000000002 > "$tmp/b" & two=$!
wait "$one"; wait "$two"
[[ $(grep -hxc claimed "$tmp/a" "$tmp/b" | awk '{s+=$1}END{print s}') == 1 ]]
[[ $(grep -hxc previous_payment_unresolved "$tmp/a" "$tmp/b" | awk '{s+=$1}END{print s}') == 1 ]]
psql -v ON_ERROR_STOP=1 <<'SQL'
do $$begin
 if (select count(*) from public.bite_live_checkout_intents where customer_id='30000000-0000-4000-8000-000000000010' and provider_attempted_at is not null)<>1 then raise exception 'Duplicate claim';end if;
end$$;
delete from public.bite_live_checkout_intents where customer_id='30000000-0000-4000-8000-000000000010';
SQL
echo 'PASS simultaneous independent checkout requests: exactly one customer claim wins'
