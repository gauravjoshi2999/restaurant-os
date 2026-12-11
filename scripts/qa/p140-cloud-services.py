#!/usr/bin/env python3
"""Synthetic-only P140 service readiness on the disposable Cloud Shell DB."""
import base64
import hashlib
import hmac
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

DB = "p140-cloud-db"
NET = "p140-isolated"
LABEL = "org.bite.p140.scope"
BASE = "synthetic-cloud-bootstrap-v1"
SCOPE = "synthetic-cloud-services-v1"
IMAGES = {
    DB: "supabase/postgres:17.12.0.006",
    "p140-auth": "supabase/gotrue:v2.199.0",
    "p140-rest": "postgrest/postgrest:v14.18",
    "p140-storage": "supabase/storage-api:v1.98.7",
    "realtime-dev.supabase-realtime": "supabase/realtime:v2.177.1",
    "p140-edge": "supabase/edge-runtime:v1.79.2",
    "p140-pooler": "supabase/supavisor:2.10.2",
}

def run(args, data=None, timeout=30):
    return subprocess.run(args, input=data, text=True, capture_output=True,
                          timeout=timeout, check=False)

def error_category(message):
    lower = message.lower()
    codes = re.findall(r"(?:sqlstate[ :]*|error:\s+)([0-9A-Z]{5})\b", message, re.I)
    for code in codes:
        if code.upper() in {"42501","28P01","28000","3D000","3F000","42704","42P01","42883","23505","55000","0A000"}:
            return "SQLSTATE_" + code.upper()
    for needle, label in (
        ("password authentication failed", "DB_AUTH"),
        ("permission denied", "PERMISSION"),
        ("must be superuser", "PERMISSION"),
        ("does not exist", "MISSING_OBJECT"),
        ("connection refused", "CONNECTION_REFUSED"),
        ("no such container", "MISSING_CONTAINER"),
        ("address already in use", "ADDRESS_IN_USE"),
        ("out of memory", "OOM"),
        ("timeout", "TIMEOUT"),
        ("invalid", "INVALID_CONFIG"),
    ):
        if needle in lower:
            return label
    return "UNCLASSIFIED"

def docker(*args, data=None, timeout=30):
    p = run(["docker", *args], data, timeout)
    if p.returncode:
        raise RuntimeError("Docker " + args[0] + " failed [" + error_category(p.stderr) + "]")
    return p.stdout

def require(ok, reason):
    if not ok:
        raise RuntimeError(reason)

def inspect(name):
    p = run(["docker", "container", "inspect", name])
    return json.loads(p.stdout)[0] if p.returncode == 0 else None

def verify(name, c, running=True):
    require(c is not None, "missing container")
    h, cfg = c["HostConfig"], c["Config"]
    require(cfg.get("Labels", {}).get(LABEL) == (BASE if name == DB else SCOPE),
            "unexpected container ownership")
    require(cfg["Image"] == IMAGES[name], "unexpected image")
    require(not h["Privileged"] and not h.get("Binds") and not h.get("PortBindings")
            and not h.get("PublishAllPorts") and not h.get("Devices") and not h.get("CapAdd"),
            "unsafe host access")
    require(h["NetworkMode"] == NET and set(c["NetworkSettings"]["Networks"]) == {NET},
            "unexpected network")
    require(all(m["Type"] == "volume" for m in c.get("Mounts", [])), "unexpected mount")
    require(any(x in ("no-new-privileges", "no-new-privileges:true")
                for x in h.get("SecurityOpt", [])), "missing security option")
    if running:
        require(c["State"]["Running"], "container stopped; inspect before restart")

def verify_network():
    n = json.loads(docker("network", "inspect", NET))[0]
    require(n["Driver"] == "bridge" and n["Internal"] and not n["EnableIPv6"]
            and n["Options"].get("com.docker.network.bridge.gateway_mode_ipv4") == "isolated",
            "network isolation mismatch")
    for member in (n.get("Containers") or {}).values():
        name = member["Name"]
        require(name in IMAGES, "unexpected network member")
        verify(name, inspect(name), running=False)

def sql(body, database="postgres", actor="postgres"):
    require(actor in ("postgres","supabase_admin"), "unexpected SQL actor")
    return docker("exec", "-i", DB, "sh", "-c",
                  'export PGPASSWORD="$POSTGRES_PASSWORD"; exec psql -X -w -h db -U "$2" -d "$1" -Atq -v ON_ERROR_STOP=1 -v VERBOSITY=verbose',
                  "sh", database, actor, data=body, timeout=60)

def role_login(role, database="postgres", wrong=False):
    p = run(["docker","exec",DB,"sh","-c",
             'export PGPASSWORD="$POSTGRES_PASSWORD" PGCONNECT_TIMEOUT=5; if [ "$3" = wrong ]; then export PGPASSWORD="p140-synthetic-wrong-password"; fi; exec psql -X -w -h db -U "$1" -d "$2" -Atq -v ON_ERROR_STOP=1 -c "SELECT current_user"',
             "probe",role,database,"wrong" if wrong else "correct"], timeout=10)
    return p.returncode == 0 and p.stdout.strip() == role

def prepare_roles():
    # Authenticate as the existing image administrator; never alter that role.
    admin_ok = role_login("supabase_admin")
    if admin_ok and role_login("supabase_admin",wrong=True):
        raise RuntimeError("synthetic admin authentication accepts wrong password")
    print("P140 EXISTING ADMIN LOGIN " + ("PASS" if admin_ok else "BLOCKED"),flush=True)
    role_ok = {}
    for role in ("authenticator","pgbouncer","supabase_auth_admin","supabase_storage_admin"):
        ok = role_login(role)
        if not ok and admin_ok:
            try:
                # Only existing, allowlisted non-superuser/non-replication roles.
                flags = sql("SELECT CASE WHEN NOT rolsuper AND NOT rolreplication AND rolcanlogin THEN 1 ELSE 0 END FROM pg_roles WHERE rolname='"+role+"';",actor="supabase_admin").strip()
                require(flags=="1","unsafe target role")
                sql("\\getenv pgpass POSTGRES_PASSWORD\nALTER ROLE "+role+" PASSWORD :'pgpass';\n",actor="supabase_admin")
                ok = role_login(role)
            except RuntimeError as e:
                print("P140 ROLE "+role+" "+str(e),flush=True)
        if ok and role_login(role,wrong=True):
            raise RuntimeError("synthetic service role accepts wrong password")
        role_ok[role]=ok
        print("P140 ROLE "+role+" "+("PASS" if ok else "BLOCKED"),flush=True)
    role_ok["supabase_admin"]=admin_ok
    role_ok["metadata_admin"]=admin_ok and role_login("supabase_admin","_supabase")
    return role_ok

def b64(b):
    return base64.urlsafe_b64encode(b).decode().rstrip("=")

def token(secret, role):
    now = int(time.time())
    msg = b64(b'{"alg":"HS256","typ":"JWT"}') + "." + b64(json.dumps(
        {"iss":"p140-synthetic","role":role,"iat":now,"exp":now+43200},
        separators=(",",":")).encode())
    return msg + "." + b64(hmac.new(secret.encode(),msg.encode(),hashlib.sha256).digest())

def start(name, env, command=(), entrypoint=None, files=None):
    c = inspect(name)
    if c:
        verify(name, c)
        print(name + " EXISTING - retained", flush=True)
        return
    args = ["create", "--pull=never", "--name", name, "--hostname", name,
            "--label", LABEL+"="+SCOPE, "--network", NET,
            "--security-opt", "no-new-privileges"]
    if name == "p140-edge":
        args += ["--memory", "1g"]
    if entrypoint:
        args += ["--entrypoint", entrypoint]
    for k,v in env.items():
        args += ["-e", k+"="+str(v)]
    docker(*args, IMAGES[name], *command)
    verify(name, inspect(name), running=False)
    if files:
        for local, dest in files:
            docker("cp", str(local), name+":"+dest)
    docker("start", name)
    print(name + " STARTED", flush=True)

def http(host, port, path, bearer="", method="GET", marker=None):
    # Make the request from the isolated DB container, never from the host.
    shell = r'''exec 3<>/dev/tcp/"$1"/"$2"
printf '%s %s HTTP/1.1\r\nHost: %s\r\nConnection: close\r\n' "$3" "$4" "$1" >&3
if [ -n "$5" ]; then printf 'Authorization: Bearer %s\r\n' "$5" >&3; fi
printf '\r\n' >&3
cat <&3'''
    p = run(["docker","exec",DB,"timeout","5","bash","-c",shell,
             "probe",host,str(port),method,path,bearer],timeout=8)
    return bool(p.returncode == 0 and re.match(r"HTTP/1\.[01] 200\b",p.stdout)
                and (marker is None or marker in p.stdout))

def pool_query():
    p=run(["docker","exec",DB,"sh","-c",
           'export PGPASSWORD="$POSTGRES_PASSWORD" PGCONNECT_TIMEOUT=4; exec psql -X -h p140-pooler -p 6543 -U postgres.p140 -d postgres -Atq -v ON_ERROR_STOP=1 -c "SELECT 1"'],
          timeout=8)
    return p.returncode == 0 and p.stdout.strip()=="1"

def main():
    require(sys.argv[1:] == ["--synthetic-only"], "synthetic-only flag required")
    require(docker("context","show").strip()=="default", "non-default Docker context")
    require(not os.environ.get("DOCKER_HOST") or os.environ["DOCKER_HOST"].startswith("unix://"),
            "nonlocal Docker host")
    context=json.loads(docker("context","inspect","default"))[0]
    require(context["Endpoints"]["docker"]["Host"].startswith("unix://"),"nonlocal Docker context")
    c=inspect(DB)
    verify(DB,c)
    verify_network()
    # No pulls, restores, provider calls or inputs from production.
    for name,img in IMAGES.items():
        docker("image","inspect","-f","{{.Id}}",img)
        old=inspect(name)
        if old:
            verify(name,old)
            require(old["Image"]==docker("image","inspect","-f","{{.Id}}",img).strip(),
                    "image ID changed")
    require("cron.launch_active_jobs=off" in c["Config"]["Cmd"],"scheduler guard missing")
    env=dict(x.split("=",1) for x in c["Config"]["Env"] if "=" in x)
    pw=env.get("POSTGRES_PASSWORD","")
    require(bool(re.fullmatch(r"[0-9a-f]{64}",pw)),"unexpected synthetic password format")
    # Refuse any populated application/auth/storage/vault or scheduled/queued data.
    sql("""
DO $guard$
DECLARE n bigint; tab text;
BEGIN
 IF current_setting('cron.launch_active_jobs',true) IS DISTINCT FROM 'off'
 OR EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace s ON s.oid=c.relnamespace
            WHERE s.nspname IN ('public','private') AND c.relkind IN ('r','p'))
 THEN RAISE EXCEPTION 'unexpected database state'; END IF;
 FOREACH tab IN ARRAY ARRAY['auth.users','storage.objects','storage.buckets','vault.secrets','cron.job','net.http_request_queue','net._http_response'] LOOP
   IF to_regclass(tab) IS NOT NULL THEN
     EXECUTE format('SELECT count(*) FROM %s',to_regclass(tab)) INTO n;
     IF n<>0 THEN RAISE EXCEPTION 'nonempty data guard'; END IF;
   END IF;
 END LOOP;
 IF (SELECT count(*) FROM pg_extension WHERE extname IN ('pg_cron','pg_net','supabase_vault'))<>3
 OR NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='_supabase')
 THEN RAISE EXCEPTION 'DB configuration missing'; END IF;
END $guard$;
""")
    print("P140 EMPTY SYNTHETIC DB GUARD PASS",flush=True)
    def derive(purpose,n=64):
        return hmac.new(bytes.fromhex(pw),purpose.encode(),hashlib.sha512).hexdigest()[:n]
    jwt=derive("jwt")
    anon=token(jwt,"anon")
    service=token(jwt,"service_role")
    # Keep existing schema ownership; the authenticated existing superuser has access.
    role_ok=prepare_roles()
    configs = {
      "p140-auth": {
        "GOTRUE_API_HOST":"0.0.0.0","GOTRUE_API_PORT":9999,"API_EXTERNAL_URL":"http://p140-auth:9999",
        "GOTRUE_DB_DRIVER":"postgres","GOTRUE_DB_DATABASE_URL":f"postgres://supabase_auth_admin:{pw}@db:5432/postgres",
        "GOTRUE_DB_MAX_POOL_SIZE":5,"GOTRUE_SITE_URL":"http://p140-auth:9999",
        "GOTRUE_DISABLE_SIGNUP":"true","GOTRUE_JWT_ADMIN_ROLES":"service_role","GOTRUE_JWT_AUD":"authenticated",
        "GOTRUE_JWT_DEFAULT_GROUP_NAME":"authenticated","GOTRUE_JWT_EXP":3600,"GOTRUE_JWT_SECRET":jwt,
        "GOTRUE_EXTERNAL_EMAIL_ENABLED":"false","GOTRUE_EXTERNAL_PHONE_ENABLED":"false",
        "GOTRUE_EXTERNAL_ANONYMOUS_USERS_ENABLED":"false","GOTRUE_SMTP_ADMIN_EMAIL":"qa@example.invalid",
        "GOTRUE_SMTP_HOST":"127.0.0.1","GOTRUE_SMTP_PORT":1},
      "p140-rest": {
        "PGRST_DB_URI":f"postgres://authenticator:{pw}@db:5432/postgres","PGRST_DB_SCHEMAS":"public",
        "PGRST_DB_ANON_ROLE":"anon","PGRST_DB_EXTRA_SEARCH_PATH":"public,extensions",
        "PGRST_JWT_SECRET":jwt,"PGRST_ADMIN_SERVER_PORT":3001,"PGRST_ADMIN_SERVER_HOST":"localhost",
        "PGRST_DB_MAX_ROWS":1000,"PGRST_DB_POOL":5},
      "p140-storage": {
        "ANON_KEY":anon,"SERVICE_KEY":service,"AUTH_JWT_SECRET":jwt,
        "DATABASE_URL":f"postgres://supabase_storage_admin:{pw}@db:5432/postgres",
        "STORAGE_PUBLIC_URL":"http://p140-storage:5000","POSTGREST_URL":"http://p140-rest:3000",
        "REQUEST_ALLOW_X_FORWARDED_PATH":"true","FILE_SIZE_LIMIT":52428800,
        "STORAGE_BACKEND":"file","FILE_STORAGE_BACKEND_PATH":"/var/lib/storage",
        "TENANT_ID":"p140","GLOBAL_S3_BUCKET":"p140","REGION":"local","ENABLE_IMAGE_TRANSFORMATION":"false"},
      "realtime-dev.supabase-realtime": {
        "PORT":4000,"DB_HOST":"db","DB_PORT":5432,"DB_USER":"supabase_admin","DB_PASSWORD":pw,"DB_NAME":"postgres",
        "DB_AFTER_CONNECT_QUERY":"SET search_path TO _realtime","DB_ENC_KEY":derive("realtime",16),
        "API_JWT_SECRET":jwt,"METRICS_JWT_SECRET":jwt,"SECRET_KEY_BASE":derive("realtime-base"),
        "RELEASE_COOKIE":derive("cookie",56),"ERL_AFLAGS":"-proto_dist inet_tcp",
        "GEN_RPC_SOCKET_IP":"127.0.0.1","CLUSTER_STRATEGIES":"","RLIMIT_NOFILE":"10000",
        "APP_NAME":"realtime","SEED_SELF_HOST":"true","RUN_JANITOR":"false","DISABLE_HEALTHCHECK_LOGGING":"true"},
      "p140-edge": {},
      "p140-pooler": {
        "PORT":4000,"POSTGRES_PORT":5432,"POSTGRES_HOST":"db","POSTGRES_DB":"postgres","POSTGRES_PASSWORD":pw,
        "DATABASE_URL":f"ecto://supabase_admin:{pw}@db:5432/_supabase","CLUSTER_POSTGRES":"true",
        "SECRET_KEY_BASE":derive("pooler-base"),"VAULT_ENC_KEY":derive("pooler-vault",32),
        "API_JWT_SECRET":jwt,"METRICS_JWT_SECRET":jwt,"REGION":"local","ERL_AFLAGS":"-proto_dist inet_tcp",
        "POOLER_TENANT_ID":"p140","POOLER_DEFAULT_POOL_SIZE":5,"POOLER_MAX_CLIENT_CONN":20,
        "POOLER_POOL_MODE":"transaction","DB_POOL_SIZE":3},
    }
    dependencies={
        "p140-auth":("supabase_auth_admin",),
        "p140-rest":("authenticator",),
        "p140-storage":("supabase_storage_admin",),
        "realtime-dev.supabase-realtime":("supabase_admin",),
        "p140-edge":(),
        "p140-pooler":("pgbouncer","metadata_admin"),
    }
    failed={name for name,roles in dependencies.items() if not all(role_ok.get(r,False) for r in roles)}
    for name in sorted(failed):
        print(name+" ROLE PREREQUISITE BLOCKED",flush=True)
    with tempfile.TemporaryDirectory(prefix="p140-synthetic-") as tmp:
        root=Path(tmp)
        edge=root/"main"
        edge.mkdir()
        (edge/"index.ts").write_text('Deno.serve(() => new Response("p140-synthetic-ready"));\n')
        pool=root/"pooler.exs"
        pool.write_text("""{:ok, _} = Application.ensure_all_started(:supavisor)
{:ok, version} = case Supavisor.Repo.query!("select version()") do
  %{rows: [[ver]]} -> Supavisor.Helpers.parse_pg_version(ver)
  _ -> nil
end
params = %{
  "external_id" => System.get_env("POOLER_TENANT_ID"),
  "db_host" => System.get_env("POSTGRES_HOST"),
  "db_port" => System.get_env("POSTGRES_PORT"),
  "db_database" => System.get_env("POSTGRES_DB"),
  "require_user" => false,
  "auth_query" => "SELECT * FROM pgbouncer.get_auth($1)",
  "default_max_clients" => System.get_env("POOLER_MAX_CLIENT_CONN"),
  "default_pool_size" => System.get_env("POOLER_DEFAULT_POOL_SIZE"),
  "default_parameter_status" => %{"server_version" => version},
  "users" => [%{"db_user" => "pgbouncer", "db_password" => System.get_env("POSTGRES_PASSWORD"),
  "mode_type" => System.get_env("POOLER_POOL_MODE"), "pool_size" => System.get_env("POOLER_DEFAULT_POOL_SIZE"),
  "is_manager" => true}]
}
if !Supavisor.Tenants.get_tenant_by_external_id(params["external_id"]) do
  {:ok, _} = Supavisor.Tenants.create_tenant(params)
end
""")
        for name, conf in configs.items():
            if name in failed:
                continue
            try:
                if name=="realtime-dev.supabase-realtime":
                    start(name,conf,("-s","-g","--","/app/run.sh","/app/bin/server"),"/usr/bin/tini")
                elif name=="p140-edge":
                    start(name,conf,("start","--main-service","/p140-main"),files=[(edge,"/p140-main")])
                elif name=="p140-pooler":
                    start(name,conf,("/bin/sh","-c",'/app/bin/migrate && /app/bin/supavisor eval "$(cat /tmp/p140-pooler.exs)" && /app/bin/server'),
                          files=[(pool,"/tmp/p140-pooler.exs")])
                else:
                    start(name,conf,("postgrest",) if name=="p140-rest" else ())
            except (RuntimeError,subprocess.TimeoutExpired) as e:
                failed.add(name)
                print(name+" START BLOCKED "+(str(e) if isinstance(e,RuntimeError) else "TIMEOUT"),flush=True)
    probes={
       "p140-auth":lambda:http("p140-auth",9999,"/health"),
       "p140-rest":lambda:http("p140-rest",3000,"/"),
       "p140-storage":lambda:http("p140-storage",5000,"/status"),
       "realtime-dev.supabase-realtime":lambda:http("realtime-dev.supabase-realtime",4000,"/api/tenants/realtime-dev/health",anon,"HEAD"),
       "p140-edge":lambda:http("p140-edge",9000,"/",marker="p140-synthetic-ready"),
       "p140-pooler":pool_query,
    }
    passed=set()
    deadline=time.monotonic()+180
    while time.monotonic()<deadline and len(passed|failed)<len(probes):
        for name,probe in probes.items():
            if name in passed or name in failed: continue
            c=inspect(name)
            if not c or not c["State"]["Running"]:
                failed.add(name)
                print(name+" EXITED OR NOT RUN",flush=True)
                continue
            try:
                if probe():
                    passed.add(name)
                    print(name+" READINESS PASS",flush=True)
            except subprocess.TimeoutExpired:
                pass
        if len(passed|failed)<len(probes): time.sleep(3)
    verify_network()
    print("P140 SERVICE TOPOLOGY CHECK PASS",flush=True)
    for name in probes:
        if name not in passed:
            c=inspect(name)
            if c:
                logs=run(["docker","logs","--tail","80",name],timeout=10)
                state=c.get("State",{})
                category="OOM" if state.get("OOMKilled") else error_category(logs.stdout+"\n"+logs.stderr)
                print(name+" DIAGNOSTIC "+category+" EXIT="+str(state.get("ExitCode",0)),flush=True)
        print(name+" "+("PASS" if name in passed else "BLOCKED"),flush=True)
    print(f"P140 SYNTHETIC SERVICE READINESS {len(passed)}/6",flush=True)
    print("NO PRIVATE RESTORE - FULL RTO AND PRIVACY NOT CERTIFIED",flush=True)
    return 0 if len(passed)==6 else 2

if __name__=="__main__":
    try:
        sys.exit(main())
    except (RuntimeError,subprocess.TimeoutExpired,KeyError,ValueError) as e:
        # Never print raw subprocess output, environment or credentials.
        print("P140 STOP: "+(str(e) if type(e) is RuntimeError else type(e).__name__),file=sys.stderr)
        sys.exit(1)
