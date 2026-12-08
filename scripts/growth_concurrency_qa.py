#!/usr/bin/env python3
"""Two writer sessions plus read-only lock observer, disposable PostgreSQL only.
No existing test files executed. Exact V1 source slices and G06 baseline loaded as setup.
"""
import hashlib
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
import uuid

ROOT = Path(__file__).resolve().parents[1]
BASE = ROOT / "qa-baseline"
V1 = ROOT / "qa-v1"
ADMIN = "11111111-1111-4111-8111-111111111111"
OWNER = "22222222-2222-4222-8222-222222222222"
REPLAY = "55555555-5555-4555-8555-555555555555"
CONFLICT = "66666666-6666-4666-8666-666666666666"
USER_PATH = "supabase/migrations/20261116094006_universal_owner_platform.sql"
SITE_PATH = "docs/sql/g06_public_website_candidate.sql"
PSQL = ["psql", "-X", "-q", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-v", "VERBOSITY=verbose"]
LIMITS = "SET LOCAL statement_timeout='15s'; SET LOCAL lock_timeout='12s'; SET LOCAL idle_in_transaction_session_timeout='20s';"
PASSED = 0

def require(ok, reason):
    if not ok:
        raise AssertionError(reason)

def blob(p, expected=None):
    raw = p.read_bytes()
    sha = hashlib.sha1(("blob "+str(len(raw))+"\0").encode()+raw).hexdigest()
    if expected:
        require(sha == expected, "source blob changed: "+str(p))
    print("SOURCE", p.relative_to(ROOT), sha, flush=True)
    return raw.decode("utf-8")

def cut(s, a, b):
    require(s.count(a)==1 and s.count(b)==1, "source anchors changed: "+a)
    i=s.index(a)
    j=s.index(b, i+len(a))
    return s[i:j]

def sql(q, label="bite479-observer"):
    p=subprocess.run(PSQL,input=q,text=True,capture_output=True,timeout=30,
                     env=dict(os.environ,PGAPPNAME=label))
    require(p.returncode==0, "SQL failed: "+p.stderr.strip())
    return p.stdout.strip()

def scalar(q):
    return sql(q).strip()

def txn(q, actor=None):
    auth="" if actor is None else "SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='"+actor+"';"
    return "BEGIN;\n"+LIMITS+"\n"+auth+"\n"+q+"\nCOMMIT;\n"

def call(q, actor):
    return sql(txn(q, actor))

def wait_value(query, expected, label):
    deadline=time.monotonic()+5
    while time.monotonic()<deadline:
        val=scalar(query)
        if expected(val):
            return val
        time.sleep(.10)
    raise AssertionError("No observed state: "+label)

def race(tag, hold_sql, wait_sql, hold_actor=None, wait_actor=None, release_sql=""):
    """A stays inside its real open transaction. B must be blocked by A, not sleep alone."""
    an="bite479-"+tag+"-a"
    bn="bite479-"+tag+"-b"
    def role(a):
        return "" if a is None else "SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub='"+a+"';"
    with tempfile.TemporaryDirectory() as td:
        pa=pb=None
        paths=[Path(td)/x for x in ("a.out","a.err","b.out","b.err")]
        with paths[0].open("w") as ao,paths[1].open("w") as ae,paths[2].open("w") as bo,paths[3].open("w") as be:
            try:
                pa=subprocess.Popen(PSQL,stdin=subprocess.PIPE,stdout=ao,stderr=ae,text=True,
                                    env=dict(os.environ,PGAPPNAME=an))
                pa.stdin.write("BEGIN;\n"+LIMITS+"\n"+role(hold_actor)+"\n"+hold_sql+"\n")
                pa.stdin.flush()
                apid=wait_value("SELECT pid FROM pg_stat_activity WHERE application_name='"+an+"' AND state='idle in transaction';",
                                lambda x:x.isdigit(),tag+" holder transaction")
                pb=subprocess.Popen(PSQL,stdin=subprocess.PIPE,stdout=bo,stderr=be,text=True,
                                    env=dict(os.environ,PGAPPNAME=bn))
                pb.stdin.write(txn(wait_sql,wait_actor))
                pb.stdin.close()
                bpid=wait_value("SELECT pid FROM pg_stat_activity WHERE application_name='"+bn+"' AND "+apid+"=ANY(pg_blocking_pids(pid));",
                                lambda x:x.isdigit(),tag+" actual pg_blocking_pids")
                require(apid!=bpid,"sessions not independent")
                print("LOCK_PROOF",tag,"holder_pid="+apid,"waiter_pid="+bpid,flush=True)
                pa.stdin.write(release_sql+"\nCOMMIT;\n")
                pa.stdin.close()
                ar=pa.wait(timeout=25)
                br=pb.wait(timeout=25)
                require(ar==0,tag+" holder failed: "+paths[1].read_text())
                return paths[0].read_text().strip(),paths[2].read_text().strip(),br,paths[3].read_text().strip()
            finally:
                for p in (pa,pb):
                    if p is not None and p.poll() is None:
                        p.terminate()
                        try:
                            p.wait(timeout=3)
                        except subprocess.TimeoutExpired:
                            p.kill()
                            p.wait(timeout=3)

def denied(result, state):
    require(result[2]!=0 and re.search(r"ERROR:\s+"+state+r":",result[3]) is not None,
            "expected SQLSTATE "+state+", got "+str(result[2:]))
def success(result):
    require(result[2]==0,"waiter failed: "+result[3])

def passed(tag):
    global PASSED
    PASSED+=1
    print("PASS",tag,flush=True)

def create(actor,name,request=None):
    return call("SELECT public.bite_create_property('"+name+"','hotel','"+str(request or uuid.uuid4())+"');",actor)

def admin_grant():
    sql("INSERT INTO public.platform_admins(user_id) VALUES ('"+ADMIN+"') ON CONFLICT DO NOTHING;")

def listing(p,action,rev):
    return "SELECT public.bite_property_listing_command_v1('"+p+"','hotel',NULL,'"+action+"',"+str(rev)+",'');"

def site(p,action,rev):
    args="'Sample public description','Sample area','',NULL,true" if action=="submit" else "NULL,NULL,NULL,NULL,NULL"
    return "SELECT public.bite_growth_site_manage_v1('"+p+"','"+action+"',"+str(rev)+","+args+");"

def hotel(name,publish=True,dual=False):
    admin_grant()
    p=create(OWNER,name)
    require(re.fullmatch(r"[0-9a-f-]{36}",p) is not None,"bad property")
    sql("UPDATE public.bite_properties SET address='Sample public address' WHERE id='"+p+"';"
        "INSERT INTO public.bite_rooms(id,property_id,room_type,number,active,housekeeping,adults,children)"
        " VALUES(gen_random_uuid(),'"+p+"','Deluxe','101',true,'ready',2,1);"
        "INSERT INTO private.bite_public_room_types VALUES('"+p+"','Deluxe',1000);")
    call(listing(p,"submit",0),OWNER)
    if publish:
        call(listing(p,"approve",1),ADMIN)
        call(listing(p,"publish",2),OWNER)
    if dual:
        sql("INSERT INTO public.bite_property_members(property_id,user_id,role,active) VALUES ('"+p+"','"+ADMIN+"','owner',true);")
    return p

def site_state(p):
    return scalar("SELECT status||':'||revision FROM bite_growth_internal.website WHERE property_id='"+p+"';")
def v1_state(p):
    return scalar("SELECT state||':'||revision FROM private.bite_hotel_publication_v1 WHERE property_id='"+p+"';")
def site_events(p):
    return scalar("SELECT count(*) FROM public.platform_audit_logs WHERE entity_id='"+p+"';")
def v1_events(p):
    return scalar("SELECT count(*) FROM private.bite_public_presence_events_v1 WHERE property_id='"+p+"';")
def property_lock(p):
    return "SELECT id FROM public.bite_properties WHERE id='"+p+"' FOR UPDATE;"
def revoke():
    return "DELETE FROM public.platform_admins WHERE user_id='"+ADMIN+"';"
def absent_admin():
    return scalar("SELECT count(*) FROM public.platform_admins WHERE user_id='"+ADMIN+"';")=="0"

def setup():
    require(os.environ.get("GITHUB_ACTIONS")=="true" and os.environ.get("BITE_GROWTH_DISPOSABLE")=="1"
            and os.environ.get("PGHOST")=="127.0.0.1" and os.environ.get("PGPORT")=="5432"
            and os.environ.get("PGDATABASE")=="bite_growth_concurrency_qa"
            and os.environ.get("PGUSER")=="postgres","disposable runner guard")
    require(scalar("SELECT current_database()='bite_growth_concurrency_qa' AND current_user='postgres' AND to_regnamespace('private') IS NULL AND to_regnamespace('auth') IS NULL AND to_regnamespace('bite_growth_internal') IS NULL AND NOT EXISTS(SELECT 1 FROM pg_tables WHERE schemaname='public');")=="t","database not empty")
    print("POSTGRES_VERSION",scalar("SHOW server_version;"),flush=True)
    u=blob(ROOT/USER_PATH,"1efdad7632f90f9a27dcaeda13a12478e2842349")
    f=blob(V1/"scripts/property_public_presence_pg_test.sql","bbaa9ef13f61d30af248125ba824f0b99792e5f1")
    canon=blob(V1/"docs/sql/property_public_presence_candidate.sql","075cfc5e1fdb1ee09abf80e4d060ee34af330242")
    before=blob(BASE/SITE_PATH,"97b0143e6d766d4a5c2bcac2717dfd942543e270")
    after=blob(ROOT/SITE_PATH,"5b2d945ad9efae0269b0442ec1366611fa3b730f")
    fixture=cut(f,"CREATE SCHEMA private;","CREATE FUNCTION pg_temp.ok(")
    for table in ("bite_properties","bite_property_members","bite_property_outlets"):
        fixture,n=re.subn(r"^CREATE TABLE public\."+table+r"\([^\n]+\);\n","",fixture,flags=re.M)
        require(n==1,"fixture table anchor "+table)
    tables=cut(u,"create table public.bite_businesses (","create table public.bite_rooms (")+cut(u,"create table public.bite_property_audit (","create table public.bite_property_expenses (")
    require(fixture.count("CREATE TABLE public.bite_rooms")==1,"room anchor")
    fixture=fixture.replace("CREATE TABLE public.bite_rooms",tables+"\nCREATE TABLE public.bite_rooms")
    fixture,n=re.subn(r"^CREATE FUNCTION public\.is_platform_admin\(\)[^\n]+\n",
        "CREATE TABLE public.platform_admins(user_id uuid PRIMARY KEY REFERENCES auth.users(id),created_at timestamptz DEFAULT now());\n"
        "CREATE FUNCTION public.is_platform_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $f$ SELECT EXISTS(SELECT 1 FROM public.platform_admins pa WHERE pa.user_id=(SELECT auth.uid())) $f$;\n",fixture,flags=re.M)
    require(n==1,"admin predicate anchor")
    caps=cut(u,"create function private.bite_default_capabilities(","create function private.bite_property_role(")
    create_sql=cut(u,"create function private.bite_create_property(","create function private.bite_property_command(")
    auth="CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE SCHEMA auth;"
    auth+="CREATE TABLE auth.users(id uuid PRIMARY KEY); CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;"
    auth+="GRANT USAGE ON SCHEMA auth TO anon,authenticated; GRANT EXECUTE ON FUNCTION auth.uid() TO anon,authenticated;"
    auth+="INSERT INTO auth.users VALUES "+",".join("('"+i+"')" for i in (ADMIN,OWNER,REPLAY,CONFLICT))+";"
    audit="CREATE TABLE public.platform_audit_logs(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),actor_id uuid NOT NULL,action text NOT NULL,entity_type text NOT NULL,entity_id uuid NOT NULL,details jsonb NOT NULL);"
    grants="REVOKE ALL ON FUNCTION private.bite_create_property(text,text,uuid),public.bite_create_property(text,text,uuid) FROM PUBLIC,anon,authenticated; GRANT EXECUTE ON FUNCTION private.bite_create_property(text,text,uuid),public.bite_create_property(text,text,uuid) TO authenticated;"
    sql(auth+fixture+caps+create_sql+grants+audit+canon+before)
    return before,after

def registration(tag,actor,conflicting=False):
    rid=str(uuid.uuid4())
    a="SELECT public.bite_create_property('"+tag+"','hotel','"+rid+"');"
    b=a if not conflicting else a.replace("'"+tag+"'","'different payload'")
    r=race(tag,a,b,actor,actor)
    if conflicting:
        denied(r,"P0001")
    else:
        success(r)
        require(r[0]==r[1] and re.fullmatch(r"[0-9a-f-]{36}",r[0]) is not None,"registration IDs differ")
    p=r[0]
    require(scalar("SELECT count(*) FROM public.bite_properties p JOIN public.bite_businesses b ON b.id=p.business_id WHERE b.owner_id='"+actor+"';")=="1","duplicate property")
    require(scalar("SELECT count(*) FROM public.bite_property_members WHERE property_id='"+p+"' AND user_id='"+actor+"' AND active AND role='owner';")=="1","duplicate membership")
    require(scalar("SELECT count(*) FROM public.bite_property_audit WHERE actor_id='"+actor+"' AND request_id='"+rid+"' AND action='create_property';")=="1","duplicate audit")
    passed(tag)

def revoke_race(tag,website,fixed):
    p=hotel(tag,publish=website,dual=website)
    if website:
        call(site(p,"submit",0),OWNER)
        action=site(p,"approve",1)
    else:
        action=listing(p,"approve",1)
    r=race(tag,property_lock(p),action,None,ADMIN,revoke())
    require(absent_admin(),"grant deletion not committed")
    if fixed:
        denied(r,"42501")
        require((site_state(p),site_events(p))==("pending:1","1") if website else (v1_state(p),v1_events(p))==("pending_review:1","1"),"revoked review changed state or audit")
        passed(tag)
    else:
        success(r)
        require((site_state(p),site_events(p))==("approved:2","2") if website else (v1_state(p),v1_events(p))==("approved_unpublished:2","2"),"baseline defect not reproduced")
        print("REPRODUCED",tag,"revoked admin committed approval",flush=True)

def apply_fixes(before,after):
    a="create function bite_growth_internal.site_manage("
    b="create function bite_growth_internal.site_public("
    old=cut(before,a,b)
    new=cut(after,a,b)
    require(before.replace(old,"")==after.replace(new,""),"unrelated G06 change")
    sql(new.replace(a,"create or replace function bite_growth_internal.site_manage(",1))
    sql(blob(ROOT/"docs/sql/g06_v1_publication_admin_lock_candidate.sql"))

def publication_locks():
    p=hotel("site-competing-review")
    call(site(p,"submit",0),OWNER)
    r=race("site-competing-review",site(p,"approve",1),site(p,"approve",1),ADMIN,ADMIN)
    denied(r,"40001")
    require((site_state(p),site_events(p))==("approved:2","2"),"competing review duplicated")
    passed("site-competing-review")
    p=hotel("canonical-pause-vs-site")
    call(site(p,"submit",0),OWNER)
    call(site(p,"approve",1),ADMIN)
    r=race("canonical-pause-vs-site",listing(p,"pause",3),site(p,"publish",2),OWNER,ADMIN)
    denied(r,"P0001")
    require((v1_state(p),site_state(p),site_events(p))==("paused:4","approved:2","2"),"stale publication changed state")
    require(scalar("SELECT public.bite_growth_site_public_v1('"+p+"') IS NULL;")=="t","paused site exposed")
    passed("canonical-pause-vs-site")

def grant_serialization(tag,website):
    p=hotel(tag,publish=website)
    if website:
        call(site(p,"submit",0),OWNER)
        action=site(p,"approve",1)
    else:
        action=listing(p,"approve",1)
    r=race(tag,action,revoke(),ADMIN,None)
    success(r)
    require(absent_admin(),"grant deletion failed")
    require((site_state(p),site_events(p))==("approved:2","2") if website else (v1_state(p),v1_events(p))==("approved_unpublished:2","2"),"valid review lost")
    passed(tag)

def main():
    before,after=setup()
    registration("registration-replay",REPLAY)
    registration("registration-conflict",CONFLICT,True)
    revoke_race("baseline-g06-revocation",True,False)
    revoke_race("baseline-v1-revocation",False,False)
    apply_fixes(before,after)
    revoke_race("fixed-g06-revocation",True,True)
    revoke_race("fixed-v1-revocation",False,True)
    publication_locks()
    grant_serialization("g06-grant-lock",True)
    grant_serialization("v1-grant-lock",False)
    require(PASSED==8,"wrong scenario count")
    print("GROWTH_CONCURRENCY_8_PASS; BASELINE_RACES_REPRODUCED_2; actual independent writer PIDs verified",flush=True)

if __name__=="__main__":
    main()
