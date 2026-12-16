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
restore_dir=
export GNUPGHOME="$tmp/gnupg"
cleanup(){
  if [[ -n "$restore_dir" ]]; then
    docker exec --user postgres "$container" pg_ctl -D "$restore_dir/data" -m immediate -w stop >/dev/null 2>&1 || true
    docker exec --user postgres "$container" rm -rf -- "$restore_dir"
  fi
  if [[ -d "$GNUPGHOME" ]]; then gpgconf --kill gpg-agent >/dev/null 2>&1 || true; fi
  rm -rf -- "$tmp"
}
trap cleanup EXIT
sql(){
  local db=$1
  local connection=()
  if [[ $db == "$target_db" ]]; then connection=(-h "$restore_dir" -p 55432); fi
  docker exec -i "$container" psql "${connection[@]}" -X -qAt -v ON_ERROR_STOP=1 -U postgres -d "$db"
}
# Include financial snapshots, historical bills, recipe movements, staff records,
# permissions and audit rows; compare full deterministic row fingerprints, not
# just number of rows. Nothing in these disposable tables is customer data.
fingerprint(){
 sql "$1" <<'SQL'
-- Logical restoration allocates new role OIDs on the receiving cluster.
-- NULL denotes the PUBLIC pseudo-grantee and cannot collide with a role name.
create function pg_temp.bite_acl_digest_items(items aclitem[]) returns jsonb
language sql stable as $acl$
 select coalesce(jsonb_agg(item order by item),'[]'::jsonb)
 from (select jsonb_build_array(pg_get_userbyid(grantor),
         case when grantee<>0 then pg_get_userbyid(grantee) end,
         privilege_type, is_grantable) as item from aclexplode(items)) entries
$acl$;
select 'cash_closings',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_cash_closings t
union all select 'expense_bills',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_expense_bills t
union all select 'expense_allocations',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_expense_allocations t
union all select 'historical_entries',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from public.bite_owner_historical_entries t
union all select 'operation_requests',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_operation_requests t
union all select 'stock_movements',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from public.restaurant_stock_movements t
union all select 'recipe_uses',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_recipe_uses t
union all select 'payroll',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from private.owner_payroll_drafts t
union all select 'membership',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from public.bite_property_members t
union all select 'permissions',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from public.bite_property_staff_permissions t
union all select 'audit',count(*),md5(coalesce(string_agg(to_jsonb(t)::text,'|' order by to_jsonb(t)::text),'')) from public.bite_operation_audit t
order by 1;
select 'constraints',count(*),md5(coalesce(string_agg(n.nspname||'.'||r.relname||':'||c.conname||':'||pg_get_constraintdef(c.oid)||':'||c.convalidated::text,'|' order by n.nspname,r.relname,c.conname),'')) from pg_constraint c join pg_class r on r.oid=c.conrelid join pg_namespace n on n.oid=r.relnamespace where n.nspname in('public','private');
select 'rls',count(*),md5(coalesce(string_agg(n.nspname||'.'||r.relname||':'||pg_get_userbyid(r.relowner)||':'||r.relrowsecurity::text||':'||r.relforcerowsecurity::text||':'||pg_temp.bite_acl_digest_items(coalesce(r.relacl,acldefault('r',r.relowner)))::text,'|' order by n.nspname,r.relname),'')) from pg_class r join pg_namespace n on n.oid=r.relnamespace where n.nspname in('public','private') and r.relkind in('r','p');
select 'policies',count(*),md5(coalesce(string_agg(to_jsonb(p)::text,'|' order by schemaname,tablename,policyname),'')) from pg_policies p where schemaname in('public','private');
select 'rpc',count(*),md5(coalesce(string_agg(n.nspname||'.'||p.proname||'('||pg_get_function_identity_arguments(p.oid)||'):'||pg_get_userbyid(p.proowner)||':'||pg_get_functiondef(p.oid)||':'||pg_temp.bite_acl_digest_items(coalesce(p.proacl,acldefault('f',p.proowner)))::text,'|' order by n.nspname,p.proname,pg_get_function_identity_arguments(p.oid)),'')) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in('public','private') and p.prokind='f' and p.proname like 'owner_%';
-- Compare every physical table in the disposable application, mock Auth and
-- mock Storage schemas. ONLY avoids counting inherited rows twice. Sorted
-- canonical JSON arrays preserve duplicate rows and distinguish null/empty
-- values and delimiter-like text. These are synthetic rows, never live data.
set timezone to 'UTC';
set datestyle to 'ISO, YMD';
select format(
  'select %L,count(*),encode(sha256(convert_to(coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t))::text,''[]''),''UTF8'')),''hex'') from only %I.%I t',
  'table:'||format('%I.%I',n.nspname,r.relname),n.nspname,r.relname)
from pg_class r join pg_namespace n on n.oid=r.relnamespace
where r.relkind='r' and n.nspname in('public','private','auth','storage')
order by n.nspname,r.relname
\gexec
-- Compare non-internal trigger definitions and enabled modes, and index
-- definitions/validity. OIDs are deliberately not part of the fingerprint.
select 'indexes',count(*),md5(coalesce(string_agg(n.nspname||'.'||r.relname||':'||pg_get_indexdef(i.indexrelid)||':'||i.indisvalid::text||':'||i.indisready::text,'|' order by n.nspname,r.relname),'')) from pg_index i join pg_class r on r.oid=i.indexrelid join pg_namespace n on n.oid=r.relnamespace where n.nspname in('public','private');
select 'triggers',count(*),md5(coalesce(string_agg(n.nspname||'.'||r.relname||':'||t.tgname||':'||pg_get_triggerdef(t.oid)||':'||t.tgenabled::text,'|' order by n.nspname,r.relname,t.tgname),'')) from pg_trigger t join pg_class r on r.oid=t.tgrelid join pg_namespace n on n.oid=r.relnamespace where n.nspname in('public','private') and not t.tgisinternal;
select 'schema_acl',count(*),md5(coalesce(string_agg(n.nspname||':'||n.nspowner::regrole::text||':'||pg_temp.bite_acl_digest_items(coalesce(n.nspacl,acldefault('n',n.nspowner)))::text,'|' order by n.nspname),'')) from pg_namespace n where n.nspname in('public','private');
select 'sequence_definitions',count(*),md5(coalesce(string_agg((to_jsonb(s)-'last_value')::text,'|' order by s.schemaname,s.sequencename),'')) from pg_sequences s where s.schemaname in('public','private');
-- Read each sequence without advancing it. Check is_called as well as its
-- last value, since equal last_value alone does not guarantee equal nextval.
-- Only digests, not sequence values, leave the SQL session.
select format('select %L,md5(last_value::text||'':''||is_called::text) from %I.%I;', 'sequence-state:'||n.nspname||'.'||r.relname,n.nspname,r.relname)
from pg_class r join pg_namespace n on n.oid=r.relnamespace
where r.relkind='S' and n.nspname in('public','private')
order by n.nspname,r.relname
\gexec
SQL
}
# Compare actual authorized money-movement aggregates and closing snapshots in
# both source and restored workspace; exercise the foreign-owner denial too.
workspace_fingerprint(){
 sql "$1" <<'SQL'
begin;
select set_config('request.jwt.claim.sub',m.user_id::text,true) as qa_actor,
 set_config('bite.qa.restore_property',m.property_id::text,true) as qa_property,
 set_config('bite.qa.restore_restaurant',o.restaurant_id::text,true) as qa_outlet
from public.bite_property_members m join public.bite_property_outlets o on o.property_id=m.property_id
where m.role='owner' and m.active and exists(select 1 from private.owner_cash_closings c where c.property_id=m.property_id)
order by m.property_id,o.restaurant_id limit 1 \gset
select set_config('bite.qa.foreign_owner',m.user_id::text,true) as qa_foreign
from public.bite_property_members m where m.role='owner' and m.active
and m.property_id<>current_setting('bite.qa.restore_property')::uuid
and not exists (select 1 from public.bite_property_members x where x.property_id=current_setting('bite.qa.restore_property')::uuid and x.user_id=m.user_id and x.active)
order by m.user_id limit 1 \gset
-- Anchor both restore reads to the actual fixture closing date, not UTC wall-clock
-- current_date. This preserves the expected nonempty workspace across IST midnight.
select set_config('bite.qa.restore_day',(select max(c.day)::text from private.owner_cash_closings c where c.property_id=current_setting('bite.qa.restore_property')::uuid),true) as qa_day \gset
set local role authenticated;
with ws as (
 select public.owner_operations_workspace(current_setting('bite.qa.restore_property')::uuid,current_setting('bite.qa.restore_restaurant')::uuid,current_setting('bite.qa.restore_day')::date-30,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,date_trunc('month',current_setting('bite.qa.restore_day')::date::timestamp)::date) r
), movements as (
 select j->>'method' as method,j->>'direction' as direction,count(*) as n,sum((j->>'amountPaise')::numeric) as paise
 from ws cross join lateral jsonb_array_elements(ws.r->'ledger') j group by 1,2
)
select 'workspace_money',count(*),md5(coalesce(string_agg(to_jsonb(m)::text,'|' order by method,direction),'')) from movements m;
with ws as (
 select public.owner_operations_workspace(current_setting('bite.qa.restore_property')::uuid,current_setting('bite.qa.restore_restaurant')::uuid,current_setting('bite.qa.restore_day')::date-30,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,date_trunc('month',current_setting('bite.qa.restore_day')::date::timestamp)::date) r
)
select 'workspace_closings',count(*),md5(coalesce(string_agg(j::text,'|' order by j::text),'')) from ws cross join lateral jsonb_array_elements(ws.r->'cashClosings') j;
do $restore_check$
declare r jsonb;
begin
 r:=public.owner_operations_workspace(current_setting('bite.qa.restore_property')::uuid,current_setting('bite.qa.restore_restaurant')::uuid,current_setting('bite.qa.restore_day')::date-30,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,date_trunc('month',current_setting('bite.qa.restore_day')::date::timestamp)::date);
 if r->>'version' is distinct from '1' or r->'rights'->>'finance' is distinct from 'true' or jsonb_typeof(r->'ledger') is distinct from 'array' or jsonb_array_length(r->'ledger')=0 or jsonb_typeof(r->'cashClosings') is distinct from 'array' or jsonb_array_length(r->'cashClosings')=0 then
  raise exception 'Expected nonempty authorized synthetic financial workspace';
 end if;
 perform set_config('request.jwt.claim.sub',current_setting('bite.qa.foreign_owner'),true);
 begin
  perform public.owner_operations_workspace(current_setting('bite.qa.restore_property')::uuid,current_setting('bite.qa.restore_restaurant')::uuid,current_setting('bite.qa.restore_day')::date-30,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,date_trunc('month',current_setting('bite.qa.restore_day')::date::timestamp)::date);
  raise exception 'Foreign owner unexpectedly gained financial workspace';
 exception when others then
  if sqlerrm not ilike '%Active property membership required%' then raise; end if;
 end;
end $restore_check$;
rollback;
SQL
}
fingerprint "$source_db" > "$tmp/before"
workspace_fingerprint "$source_db" > "$tmp/workspace_before"
restore_started=$SECONDS
# A second cluster has its own roles, global catalog and private socket.
# Reuse the existing disposable CI container, without exposing another port.
candidate_dir=$(docker exec --user postgres "$container" mktemp -d /tmp/bite-restore.XXXXXXXX)
[[ $candidate_dir =~ ^/tmp/bite-restore\.[[:alnum:]]{8}$ ]]
restore_dir=$candidate_dir
docker exec --user postgres "$container" initdb -D "$restore_dir/data" -U bite_recovery_bootstrap -A trust >/dev/null
docker exec --user postgres "$container" pg_ctl -D "$restore_dir/data" -l "$restore_dir/server.log" \
  -o "-c listen_addresses='' -k $restore_dir -p 55432" -w start >/dev/null
target=(-h "$restore_dir" -p 55432)
# Export only the synthetic fixture roles. No role passwords enter the archive.
docker exec "$container" pg_dumpall -U postgres --roles-only --no-role-passwords | \
  docker exec -i "$container" psql "${target[@]}" -U bite_recovery_bootstrap -d postgres -X -q -v ON_ERROR_STOP=1
docker exec "$container" createdb "${target[@]}" -U postgres -T template0 "$target_db"
# Exercise an actual encrypted logical archive, not just a mocked dump or a
# separate plaintext restore. Only this synthetic database enters the stream.
# The temporary keyring is local to this CI rehearsal and is removed on exit.
mkdir -m 700 "$GNUPGHOME"
gpg --batch --pinentry-mode loopback --passphrase '' --quick-generate-key 'BITE Synthetic Restore QA' rsa2048 encr 0 >/dev/null 2>&1
fingerprint=$(gpg --batch --with-colons --fingerprint --list-keys | awk -F: '$1=="fpr" && !seen {print $10;seen=1}')
[[ "$fingerprint" =~ ^[A-F0-9]{40}$ ]]
docker exec "$container" pg_dump -U postgres -d "$source_db" --format=custom | \
  gpg --batch --yes --trust-model always --recipient "$fingerprint" --encrypt --output "$tmp/synthetic.dump.gpg"
[[ -s "$tmp/synthetic.dump.gpg" ]]
mkdir -m 700 "$tmp/copy"
cp -- "$tmp/synthetic.dump.gpg" "$tmp/copy/synthetic.dump.gpg"
source_digest=$(sha256sum -- "$tmp/synthetic.dump.gpg"); source_digest=${source_digest%% *}
copy_digest=$(sha256sum -- "$tmp/copy/synthetic.dump.gpg"); copy_digest=${copy_digest%% *}
[[ "$source_digest" =~ ^[a-f0-9]{64}$ && "$source_digest" == "$copy_digest" ]]
archive_size=$(wc -c < "$tmp/copy/synthetic.dump.gpg")
[[ "$archive_size" -gt 64 ]]
head -c "$((archive_size-64))" "$tmp/copy/synthetic.dump.gpg" > "$tmp/truncated.gpg"
if gpg --batch --decrypt "$tmp/truncated.gpg" >/dev/null 2>&1; then echo 'FAIL truncated archive accepted'; exit 1; fi
# Validate the complete decrypted archive before writing anything to the
# restored database. No plaintext dump is saved and pipeline failures abort.
gpg --batch --decrypt "$tmp/copy/synthetic.dump.gpg" | docker exec -i "$container" pg_restore --file=/dev/null
gpg --batch --decrypt "$tmp/copy/synthetic.dump.gpg" | \
  docker exec -i "$container" pg_restore "${target[@]}" -U postgres -d "$target_db" --exit-on-error --single-transaction
echo 'PASS real synthetic PG17 encrypted dump, ciphertext copy digest, truncated archive denial and complete decoded restore'
source_owner_oid=$(sql "$source_db" <<< "select oid from pg_roles where rolname='postgres'")
target_owner_oid=$(sql "$target_db" <<< "select oid from pg_roles where rolname='postgres'")
[[ -n $source_owner_oid && -n $target_owner_oid && $source_owner_oid != "$target_owner_oid" ]] || { echo 'Expected independent role catalogs'; exit 1; }
fingerprint "$target_db" > "$tmp/after"
workspace_fingerprint "$target_db" > "$tmp/workspace_after"
if ! cmp -s "$tmp/workspace_before" "$tmp/workspace_after"; then
  echo "Restored financial workspace mismatch (synthetic aggregate digests only)"
  exit 1
fi
if ! cmp -s "$tmp/before" "$tmp/after"; then
  echo 'Restored row/schema/RLS fingerprint mismatch (synthetic category, count, digest only)'
  diff -u "$tmp/before" "$tmp/after" || true
  exit 1
fi
# Verify a real scoped read on the restored database with an unchanged fixture
# JWT claim. No mutation, and no synthetic IDs or row contents in logs.
sql "$target_db" <<'SQL'
begin;
select set_config('request.jwt.claim.sub',m.user_id::text,true) as qa_actor,set_config('bite.qa.restore_property',m.property_id::text,true) as qa_property,set_config('bite.qa.restore_restaurant',o.restaurant_id::text,true) as qa_outlet from public.bite_property_members m join public.bite_property_outlets o on o.property_id=m.property_id where m.role='owner' and m.active and exists(select 1 from private.owner_cash_closings c where c.property_id=m.property_id) order by m.property_id,o.restaurant_id limit 1 \gset
-- Anchor both restore reads to the actual fixture closing date, not UTC wall-clock
-- current_date. This preserves the expected nonempty workspace across IST midnight.
select set_config('bite.qa.restore_day',(select max(c.day)::text from private.owner_cash_closings c where c.property_id=current_setting('bite.qa.restore_property')::uuid),true) as qa_day \gset
set local role authenticated;
do $$
declare r jsonb;
begin
 r:=public.owner_operations_workspace(current_setting('bite.qa.restore_property')::uuid,current_setting('bite.qa.restore_restaurant')::uuid,current_setting('bite.qa.restore_day')::date-30,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,current_setting('bite.qa.restore_day')::date,date_trunc('month',current_setting('bite.qa.restore_day')::date::timestamp)::date);
 if r->>'version' is distinct from '1' or r->'rights'->>'finance' is distinct from 'true' then raise exception 'Restored scoped Owner read failed';end if;
end $$;
rollback;
SQL
# A real privilege change on the disposable destination must change the digest.
sql "$target_db" <<< "grant create on schema private to public"
fingerprint "$target_db" > "$tmp/acl_changed"
if cmp -s "$tmp/after" "$tmp/acl_changed"; then echo 'Changed restored schema grant was missed'; exit 1; fi
# A same-count financial corruption must be detectable even if a table was
# not in the earlier selected-row list. This is ONLY the disposable restored
# cluster, after every successful parity and authorization assertion.
changed=$(sql "$target_db" <<'SQL'
with changed as (
 update public.order_financials
 set commission_amount=commission_amount+0.01
 where id=(select id from public.order_financials order by id limit 1)
 returning id
)
select count(*) from changed;
SQL
)
[[ "$changed" == 1 ]] || { echo 'Expected exactly one synthetic financial row'; exit 1; }
fingerprint "$target_db" > "$tmp/amount_changed"
IFS='|' read -r before_label before_count before_digest < <(grep -F 'table:public.order_financials|' "$tmp/after")
IFS='|' read -r after_label after_count after_digest < <(grep -F 'table:public.order_financials|' "$tmp/amount_changed")
[[ "$before_label" == 'table:public.order_financials' && "$after_label" == "$before_label" &&
   "$before_count" == "$after_count" && "$before_count" -gt 0 &&
   "$before_digest" =~ ^[0-9a-f]{64}$ && "$after_digest" =~ ^[0-9a-f]{64}$ &&
   "$before_digest" != "$after_digest" ]] || { echo 'Restored same-count financial corruption was missed'; exit 1; }
echo 'PASS every synthetic physical table row-count/SHA256 parity; same-count one-paise financial corruption detected'
echo 'PASS separate-cluster synthetic PostgreSQL 17 role and database dump/restore: exact selected row fingerprints, constraints, RLS/policies, RPC ACL/definitions and authenticated Owner workspace read'
echo 'PASS synthetic restored exact money-method/direction aggregate digests, closing snapshots and foreign-owner denial'
echo 'PASS synthetic restore index definitions/validity, non-internal triggers, schema ACLs and sequence definition/state parity'
printf 'Synthetic recovery elapsed: %s seconds (dump, restore, validation; not production RTO)\n' "$((SECONDS-restore_started))"
echo 'Not production backup/restore, not native Auth/Storage or external-provider recovery.'
