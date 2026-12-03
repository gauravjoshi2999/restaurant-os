#!/usr/bin/env bash
# CI-only logical recovery rehearsal. Only the synthetic Operations service
# database is used; never accept a remote database, URL, or production credential.
set -euo pipefail
umask 077
[[ ${CI:-} == true && ${BITE_ALLOW_DISPOSABLE_PG:-} == 1 ]] || { echo 'Disposable CI only'; exit 1; }
[[ $# == 1 && $1 =~ ^[a-f0-9]{64}$ ]] || { echo 'Pass the exact CI PostgreSQL service container ID'; exit 1; }
container=$1
[[ $(docker inspect --format '{{.Config.Image}}' "$container") == postgres:17 ]] || { echo 'Expected disposable postgres:17 service'; exit 1; }
source_db=bite_pro_operations
target_db=bite_pro_restore_qa
tmp=$(mktemp -d)
created=0
cleanup(){
  if [[ $created == 1 ]]; then docker exec "$container" dropdb -U postgres "$target_db" >/dev/null || true; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
sql(){ docker exec -i "$container" psql -X -qAt -v ON_ERROR_STOP=1 -U postgres -d "$1"; }
# Include financial snapshots, historical bills, recipe movements, staff records,
# permissions and audit rows; compare full deterministic row fingerprints, not
# just number of rows. Nothing in these disposable tables is customer data.
fingerprint(){
 sql "$1" <<'SQL'
select 'cash_closings',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_cash_closings t
union all select 'expense_bills',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_expense_bills t
union all select 'stock_movements',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from public.restaurant_stock_movements t
union all select 'recipe_uses',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_recipe_uses t
union all select 'payroll',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_payroll_drafts t
union all select 'membership',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from public.bite_property_members t
union all select 'permissions',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from public.bite_property_staff_permissions t
union all select 'audit',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from public.bite_operation_audit t
order by 1;
select 'constraints',count(*),md5(coalesce(string_agg(n.nspname||'.'||r.relname||':'||c.conname||':'||pg_get_constraintdef(c.oid)||':'||c.convalidated::text,'|' order by n.nspname,r.relname,c.conname),'')) from pg_constraint c join pg_class r on r.oid=c.conrelid join pg_namespace n on n.oid=r.relnamespace where n.nspname in('public','private');
select 'rls',count(*),md5(coalesce(string_agg(n.nspname||'.'||r.relname||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||coalesce((select string_agg(a.grantor::text||':'||a.grantee::text||':'||a.privilege_type||':'||a.is_grantable::text,',' order by a.grantor,a.grantee,a.privilege_type,a.is_grantable) from aclexplode(coalesce(r.relacl,acldefault('r',r.relowner))) a),''),'|' order by n.nspname,r.relname),'')) from pg_class r join pg_namespace n on n.oid=r.relnamespace where n.nspname in('public','private') and r.relkind in('r','p');
select 'policies',count(*),md5(coalesce(string_agg(to_jsonb(p)::text,'|' order by schemaname,tablename,policyname),'')) from pg_policies p where schemaname in('public','private');
select 'rpc',count(*),md5(coalesce(string_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||'):'||pg_get_functiondef(p.oid)||':'||coalesce((select string_agg(a.grantor::text||':'||a.grantee::text||':'||a.privilege_type||':'||a.is_grantable::text,',' order by a.grantor,a.grantee,a.privilege_type,a.is_grantable) from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a),''),'|' order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),'')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in('public','private') and p.prokind='f' and p.proname like 'owner_%';
SQL
}
fingerprint "$source_db" > "$tmp/before"
# Create a separate empty database. Never restore over the existing source.
docker exec "$container" createdb -U postgres -T template0 "$target_db"
created=1
docker exec "$container" pg_dump -U postgres -d "$source_db" --format=custom > "$tmp/synthetic.dump"
[[ -s "$tmp/synthetic.dump" ]]
docker exec -i "$container" pg_restore -U postgres -d "$target_db" --exit-on-error --single-transaction < "$tmp/synthetic.dump"
fingerprint "$target_db" > "$tmp/after"
if ! cmp -s "$tmp/before" "$tmp/after"; then
  echo 'Restored row/schema/RLS fingerprint mismatch (synthetic category, count, digest only)'
  diff -u "$tmp/before" "$tmp/after" || true
  exit 1
fi
# Verify a real scoped read on the restored database with an unchanged fixture
# JWT claim. No mutation, and no synthetic IDs or row contents in logs.
sql "$target_db" <<'SQL'
begin;
select set_config('request.jwt.claim.sub',m.user_id::text,true) as qa_actor,set_config('bite.qa.restore_property',m.property_id::text,true) as qa_property,set_config('bite.qa.restore_restaurant',o.restaurant_id::text,true) as qa_outlet from public.bite_property_members m join public.bite_property_outlets o on o.property_id=m.property_id where m.role='owner' and m.active and exists(select 1 from private.owner_cash_closings c where c.property_id=m.property_id) limit 1 \gset
set local role authenticated;
do $$
declare r jsonb;
begin
 r:=public.owner_operations_workspace(current_setting('bite.qa.restore_property')::uuid,current_setting('bite.qa.restore_restaurant')::uuid,current_date-30,current_date,current_date,current_date,date_trunc('month',current_date)::date);
 if r->>'version' is distinct from '1' or r->'rights'->>'finance' is distinct from 'true' then raise exception 'Restored scoped Owner read failed';end if;
end $$;
rollback;
SQL
echo 'PASS synthetic PostgreSQL 17 dump/restore: exact selected row fingerprints, constraints, RLS/policies, RPC ACL/definitions and authenticated Owner workspace read'
echo 'Not production backup/restore, not native Auth/Storage or external-provider recovery.'
