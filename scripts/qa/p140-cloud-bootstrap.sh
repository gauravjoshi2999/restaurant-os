#!/usr/bin/env bash
# P140 disposable synthetic Cloud Shell bootstrap. No backup input or provider calls.
set -euo pipefail
umask 077
fail() { printf 'P140 STOP: %s\n' "$*" >&2; exit 1; }
[[ ${1:-} == --synthetic-only && $# == 1 ]] || fail 'synthetic-only flag required'
[[ $(docker context show) == default ]] || fail 'non-default Docker context'
case ${DOCKER_HOST:-} in ''|unix://*) ;; *) fail 'nonlocal Docker host';; esac
[[ $(docker context inspect default -f '{{.Endpoints.docker.Host}}') == unix://* ]] || fail 'nonlocal Docker context'
net=p140-isolated
db=p140-cloud-db
label=org.bite.p140.scope=synthetic-cloud-bootstrap-v1
pg=supabase/postgres:17.12.0.006
images=("$pg" supabase/gotrue:v2.199.0 postgrest/postgrest:v14.18 supabase/storage-api:v1.98.7 supabase/realtime:v2.177.1 supabase/edge-runtime:v1.79.2 supabase/supavisor:2.10.2)
verify_net() {
  docker network inspect "$net" | python3 -I -c 'import json,sys
n=json.load(sys.stdin)[0]
assert n["Driver"]=="bridge" and n["Internal"] and not n["EnableIPv6"], "network isolation mismatch"
assert n["Options"].get("com.docker.network.bridge.gateway_mode_ipv4")=="isolated", "gateway mismatch"
assert all(c["Name"]=="p140-cloud-db" for c in (n.get("Containers") or {}).values()), "unexpected network member"'
}
verify_db() {
  docker container inspect "$db" | python3 -I -c 'import json,sys
c=json.load(sys.stdin)[0]; h=c["HostConfig"]
assert c["Config"]["Labels"].get("org.bite.p140.scope")=="synthetic-cloud-bootstrap-v1", "unknown container ownership"
assert c["Config"]["Image"]=="supabase/postgres:17.12.0.006", "unexpected image"
assert not h["Privileged"] and not h.get("PortBindings") and not h.get("PublishAllPorts") and not h.get("Binds"), "unsafe host exposure"
assert not h.get("Devices") and not h.get("CapAdd"), "unexpected privileges"
assert h.get("NetworkMode")=="p140-isolated" and set(c["NetworkSettings"]["Networks"])=={"p140-isolated"}, "extra network"
assert all(m["Type"]=="volume" for m in c.get("Mounts",[])), "unexpected mount"
assert any(x in ("no-new-privileges","no-new-privileges:true") for x in h.get("SecurityOpt",[])), "security option missing"
assert "cron.launch_active_jobs=off" in c["Config"]["Cmd"], "scheduler guard missing"
assert c["State"]["Running"], "existing container stopped; inspect before restart"'
}
# Refuse unknown existing resources before making changes.
if docker container inspect "$db" >/dev/null 2>&1; then verify_db; fi
if docker network inspect "$net" >/dev/null 2>&1; then verify_net; else
  docker network create --internal --ipv6=false --opt com.docker.network.bridge.gateway_mode_ipv4=isolated --label "$label" "$net" >/dev/null
  verify_net
fi
printf 'P140 NETWORK CONFIG PASS\n'
for img in "${images[@]}"; do
  if ! docker image inspect "$img" >/dev/null 2>&1; then docker pull -q "$img"; fi
  docker image inspect -f '{{.Id}}' "$img" >/dev/null
  printf 'READY: %s\n' "$img"
done
printf 'P140 IMAGES 7/7 READY\n'
if ! docker container inspect "$db" >/dev/null 2>&1; then
  pw=$(openssl rand -hex 32)
  docker run -d --pull=never --name "$db" --label "$label" --network "$net" --network-alias db --security-opt no-new-privileges -e POSTGRES_PASSWORD="$pw" -e POSTGRES_DB=postgres "$pg" postgres -c config_file=/etc/postgresql/postgresql.conf -c cron.launch_active_jobs=off >/dev/null
  unset pw
fi
verify_net
verify_db
printf 'P140 DB TOPOLOGY PASS\n'
ready=0
for i in $(seq 1 90); do
  if docker exec "$db" pg_isready -h 127.0.0.1 -U postgres >/dev/null 2>&1; then ready=1; break; fi
  sleep 2
done
[[ $ready == 1 ]] || fail 'database startup timeout; do not rerun blindly'
docker exec -i "$db" sh -c 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -h 127.0.0.1 -U postgres -d postgres -P pager=off -v ON_ERROR_STOP=1' <<'SQL'
DO $$ BEGIN
 IF current_setting('server_version_num')::int / 10000 <> 17 OR current_setting('cron.launch_active_jobs',true) IS DISTINCT FROM 'off' THEN RAISE EXCEPTION 'Unexpected version or scheduler state'; END IF;
END $$;
SELECT current_setting('server_version') AS pg_version, current_setting('cron.launch_active_jobs',true) AS cron_active_jobs;
SELECT rolname,rolcanlogin FROM pg_roles WHERE rolname IN ('authenticator','supabase_auth_admin','supabase_storage_admin','supabase_admin') ORDER BY rolname;
SELECT name,installed_version FROM pg_available_extensions WHERE name IN ('pg_cron','pg_net','supabase_vault') ORDER BY name;
SELECT EXISTS(SELECT 1 FROM pg_database WHERE datname='_supabase') AS metadata_db_exists;
SQL
df -h /
printf 'P140 SYNTHETIC DB BOOTSTRAP COMPLETE - CATALOG REVIEW REQUIRED\n'
printf 'NO PRIVATE RESTORE; FULL STACK AND RTO NOT CERTIFIED\n'
