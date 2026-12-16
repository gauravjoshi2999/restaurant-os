"""New-only release tests on the disposable CI service. Never connect remotely."""
import os
from time import monotonic
from subprocess import Popen, PIPE, run
from p141_stop_release_delta import (sql, require, prop, owner, admin, command,
    psql, env, actor, bound, pinned)
from p141_postcommit_review import release_body, postcommit_stop, directory_phase, attest, directory, candidate
from p141_hotel_cutover_delta import expected, blocked
from p141_postcommit_delta import canonical_setup
from p141_route_contract import route_contract, projection_ddl, review_search_repair
from p141_deadline import supervise, Interrupted

real = release_body()
helper = real[real.index('CREATE FUNCTION pg_temp.p141_require'):real.index('SELECT pg_temp.p141_require')]

def supervise_test(service_fault):
    # The client may cancel only its own disposable transaction. Check that
    # an unrelated writer really gets the lock back before the server timeout.
    name='p141_deadline_'+('health' if service_fault else 'time')
    statement="""BEGIN;
SET LOCAL transaction_timeout='4s';
LOCK TABLE public.bite_rooms IN SHARE MODE NOWAIT;
SELECT pg_sleep(8);
ROLLBACK;
"""
    seen=False
    def healthy(remaining):
        nonlocal seen
        if seen or remaining<0.2:
            return True
        row=run(psql,env=env,text=True,input=f"""
SELECT EXISTS (SELECT FROM pg_locks l JOIN pg_stat_activity a USING(pid)
 WHERE a.application_name='{name}' AND l.relation='public.bite_rooms'::regclass
 AND l.mode='ShareLock' AND l.granted AND a.state='active');""",
                capture_output=True,check=True,timeout=min(remaining,0.8))
        seen=row.stdout.strip()=='t'
        return not (service_fault and seen)
    start=monotonic()
    proc=Popen(psql,env={**env,'PGAPPNAME':name},stdin=PIPE,stdout=PIPE,stderr=PIPE,text=True)
    try:
        supervise(proc,statement,healthy,deadline=start+1.6)
        raise RuntimeError('Missing cancellation')
    except Interrupted as err:
        require(str(err)==('unhealthy' if service_fault else 'deadline') and seen,'Incorrect cancellation')
    require(proc.poll() is not None and monotonic()-start<3,'Late client exit')
    sql("BEGIN;LOCK TABLE public.bite_rooms IN ROW EXCLUSIVE MODE NOWAIT;ROLLBACK;")
    print('NEW_MONITOR_CANCELLED' if service_fault else 'NEW_CLIENT_DEADLINE_RELEASED_LOCK',flush=True)

def endpoint(uid):
    return 'BEGIN;\n'+actor(uid)+f"""
SELECT public.bite_property_public_presence_v1({prop})#>>'{{hotel,advancement_stopped}}';
ROLLBACK;"""

def main():
    require(os.getenv('GITHUB_ACTIONS')=='true' and
            os.getenv('GITHUB_REPOSITORY')=='gauravjoshi2999/restaurant-os','CI only')
    pinned('scripts/p141_hotel_cutover_delta.py','bf546221ba8c19b0a2b84fbaf339ba18c417280c')
    pinned('scripts/p141_stop_release_delta.py','f9000f5329e2f4111d20408cc8a73e6971fdcff7')
    sql("SELECT current_database()='bite_p141_stop_ci' AND current_setting('server_version_num')::int/10000=17"
        " AND to_regnamespace('private') IS NULL AND to_regnamespace('auth') IS NULL;",expected='t')
    sql(canonical_setup())
    supervise_test(True)
    supervise_test(False)
    # An unrelated grant, a same-name overload and a directory collision
    # must be rejected before any release grant. No replay of old tests.
    sql('BEGIN;\n'+directory_phase+'ROLLBACK;',error='P0001')
    proof=attest(directory+'\n'+candidate)
    for change in [
        'CREATE FUNCTION public.bite_admin_property_directory_v1(text) RETURNS text LANGUAGE sql AS $$SELECT $1$$;',
        'ALTER FUNCTION public.bite_admin_property_directory_v1(text,text,integer) OWNER TO service_role;',
        'GRANT EXECUTE ON FUNCTION public.bite_admin_property_directory_v1(text,text,integer) TO authenticated WITH GRANT OPTION;'
    ]:
        blocked('pre-grant routine identity or ACL',change,helper+proof)
    for change in [
        "ALTER FUNCTION private.bite_customer_stay_request(uuid,uuid,text,date,date,integer,integer,text,text,numeric) STABLE;",
        """CREATE OR REPLACE FUNCTION public.bite_public_stay_availability(p_arrival date,p_departure date,p_adults integer,p_children integer)
           RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
           RETURN private.bite_public_stay_availability(p_arrival,p_departure,p_children,p_adults);""",
        "CREATE FUNCTION private.bite_public_stay_availability(date,date) RETURNS jsonb LANGUAGE sql AS $$SELECT '[]'::jsonb$$;"
    ]:
        blocked('stay route contract',change,helper+route_contract())
    print('NEW_OVERLOAD_OWNER_GRANT_OPTION_AND_ROUTING_DRIFT_DENIED',flush=True)
    sql("UPDATE public.bite_properties SET capabilities=ARRAY[]::text[] WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';")
    for action,rev in [('submit',0),('approve',1),('confirm',2)]:
        sql('BEGIN;\n'+command(action,rev)+'COMMIT;')
    sql(expected+'BEGIN;\n'+real+'\nCOMMIT;')
    sql(endpoint(owner)+endpoint(admin),expected='false\nfalse')
    # Fixture incident: search fails closed. A separately committed valid
    # request arrives via the direct route after the fault and before repair.
    broken="BEGIN RAISE EXCEPTION 'Disposable route fault' USING ERRCODE='P1411'; END "
    ddl=projection_ddl()
    sql(ddl.replace(ddl.split('$f$')[1],broken))
    sql("SET ROLE anon;SELECT public.bite_public_stay_availability(current_date+1,current_date+2,2,0);",error='P1411')
    repair=helper+review_search_repair(broken)
    blocked('private recovery scope','',repair)
    sql('BEGIN;\n'+bound(postcommit_stop)+'COMMIT;',expected='t')
    sql(endpoint(owner)+endpoint(admin),expected='true\ntrue')
    print('NEW_OWNER_ADMIN_READ_PRIVATE_RELEASE_STATE',flush=True)
    customer="'66666666-6666-4666-8666-666666666666'"
    sql('BEGIN;\n'+actor(customer)+f"""SELECT public.bite_customer_stay_request(
      '40000000-0000-4000-8000-000000000003',{prop},'Suite',current_date+3,current_date+4,2,0,
      'Fixture Only','0000000000',2000);COMMIT;""")
    snapshot="""SELECT count(*),md5(string_agg(to_jsonb(r)::text,',' ORDER BY id))
FROM private.bite_customer_stay_requests r;
SELECT md5(string_agg(to_jsonb(e)::text,',' ORDER BY revision))
FROM private.bite_public_presence_events_v1 e;
SELECT md5(string_agg(to_jsonb(h)::text,',' ORDER BY property_id))
FROM private.bite_hotel_publication_v1 h;"""
    prior=sql(snapshot)
    require(prior.startswith('1|'),'Missing intervening request')
    blocked('stay route contract','',helper+review_search_repair(broken+' '))
    blocked('private recovery scope','UPDATE pg_temp.p141_expected SET admin_id=owner_id;',repair)
    sql(expected+'BEGIN;\n'+repair+'\nCOMMIT;')
    sql(snapshot,expected=prior)
    sql("SET ROLE anon;SELECT jsonb_array_length(public.bite_public_stay_availability(current_date+3,current_date+4,2,0));",expected='3')
    sql(endpoint(owner),expected='true')
    blocked('stay route contract','',repair)
    print('NEW_SEARCH_FORWARD_REPAIR_KEPT_INTERVENING_WRITE_AND_CONSENT',flush=True)

if __name__=='__main__':
    main()
