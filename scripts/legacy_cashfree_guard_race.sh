#!/usr/bin/env bash
set -euo pipefail
[[ "$(psql -Atc 'select current_database()')" == "bite_legacy_guard_ci" ]] || { echo 'CI-only'; exit 1; }
customer=20000000-0000-4000-8000-000000000001
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
wait_for_sleep(){
  for i in $(seq 1 50); do
    if [[ "$(psql -Atc "select count(*) from pg_stat_activity where application_name='$1' and state='active' and query like '%pg_sleep%'")" == 1 ]]; then return 0; fi
    sleep 0.1
  done
  echo 'Race start not observed'; return 1
}
o=10000000-0000-4000-8000-000000000010
f=40000000-0000-4000-8000-000000000010
PGAPPNAME=bite_legacy_cancel_first psql -v ON_ERROR_STOP=1 >"$tmp/cancel" <<SQL &
begin;
update public.orders set status='Cancelled' where id='$o';
select pg_sleep(2);
commit;
SQL
pid=$!
wait_for_sleep bite_legacy_cancel_first
out="$(psql -At -v ON_ERROR_STOP=1 -c "set role service_role; select public.bite_record_legacy_cashfree_verified_v1('$o','$customer','$f','bite_$(echo "$o" | tr -d '-')',123.45,'INR')")"
wait "$pid"
[[ "$(echo "$out" | tail -n 1)" == review_required ]]
[[ "$(psql -Atc "select payment_status from public.order_financials where id='$f'")" == pending ]]
o=10000000-0000-4000-8000-000000000011
f=40000000-0000-4000-8000-000000000011
PGAPPNAME=bite_legacy_payment_first psql -v ON_ERROR_STOP=1 >"$tmp/pay" <<SQL &
begin;
set local role service_role;
select public.bite_record_legacy_cashfree_verified_v1('$o','$customer','$f','bite_$(echo "$o" | tr -d '-')',123.45,'INR');
select pg_sleep(2);
commit;
SQL
pid=$!
wait_for_sleep bite_legacy_payment_first
psql -v ON_ERROR_STOP=1 -c "update public.orders set status='Cancelled' where id='$o'" >/dev/null
wait "$pid"
[[ "$(psql -Atc "select paid_seen from public.cancel_observations where order_id='$o'")" == t ]]
[[ "$(psql -Atc "select payment_status from public.order_financials where id='$f'")" == paid ]]
echo 'PASS: serialized cancellation/verification in both transaction orders'
