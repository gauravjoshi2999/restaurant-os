"""Only the new phase B transition in disposable PG17. No external endpoints."""
import os
import subprocess
from p141_stop_release_delta import (
    require, sql, env, psql, ddl, fixture, command, admin, owner, scope, prop,
    bound, stop, open_tx, end_tx
)
from p141_hotel_cutover_review import directory, reviewed_body, review_transaction

# Independent fixture inputs; these are not read back from the checked rows.
rates = """'[["Deluxe",1200],["Queen",1300],["Suite",2000]]'::jsonb"""
expected = f"""CREATE TEMP TABLE p141_expected(property_id uuid,owner_id uuid,admin_id uuid,rates jsonb);
INSERT INTO pg_temp.p141_expected VALUES ({prop},{owner},{admin},{rates});
"""
setup = """CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated;
""" + fixture + """
ALTER TABLE public.bite_properties ADD COLUMN created_at timestamptz DEFAULT now();
CREATE OR REPLACE FUNCTION public.bite_public_stay_availability(p_arrival date,p_departure date,p_adults integer,p_children integer)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path=''
RETURN private.bite_public_stay_availability(p_arrival,p_departure,p_adults,p_children);
REVOKE USAGE ON SCHEMA private FROM anon;
REVOKE EXECUTE ON FUNCTION private.bite_public_stay_availability(date,date,integer,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION private.bite_public_stay_availability(date,date,integer,integer) TO anon,authenticated;
""" + directory + '\n' + ddl + f"""
INSERT INTO {scope}(property_id,owner_id,admin_id) VALUES ({prop},{owner},{admin});
INSERT INTO private.bite_public_room_types VALUES ({prop},'Queen',1300),({prop},'Suite',2000);
INSERT INTO public.bite_rooms VALUES
 (gen_random_uuid(),{prop},'Queen','103',true,'ready',2,1),
 (gen_random_uuid(),{prop},'Suite','104',true,'ready',2,1);
COMMIT;
"""
def blocked(reason, change='', body=None):
    r = subprocess.run(psql, input=expected+'BEGIN;\n'+change+'\n'+
                       (body or reviewed_body())+'\nROLLBACK;\n',
                       env=env,text=True,capture_output=True,timeout=20)
    require(r.returncode==3 and 'P1410: P141 blocked: '+reason in r.stderr,
            'Wrong rejection for '+reason+' '+r.stderr)

def main():
    require(os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('GITHUB_REPOSITORY')==
            'gauravjoshi2999/restaurant-os','Disposable CI only')
    sql("SELECT current_database()='bite_p141_stop_ci' AND current_setting('server_version_num')::int/10000=17"
        " AND to_regnamespace('private') IS NULL AND to_regnamespace('auth') IS NULL;",expected='t')
    sql(setup)
    blocked('other legacy hotel')
    # Fixture only. Scope future cases to one legacy hotel exactly.
    sql("UPDATE public.bite_properties SET capabilities=ARRAY[]::text[] WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';")
    blocked('before switch')
    for action,revision in [('submit',0),('approve',1),('confirm',2)]:
        sql('BEGIN;\n'+command(action,revision)+'COMMIT;')
    blocked('stopped or unsafe scope', bound(stop))
    blocked('roles',f"INSERT INTO public.bite_property_members VALUES ({prop},{admin},'owner',true);")
    blocked('before switch',"UPDATE pg_temp.p141_expected SET rates='[]'::jsonb;")
    tx, _ = open_tx('LOCK TABLE public.bite_rooms IN ROW EXCLUSIVE MODE;')
    sql(expected+review_transaction(),error='55P03')
    end_tx(tx,'ROLLBACK')
    print('P141_SWITCH_REJECTED_SCOPE_CONSENT_STOP_ROLES_RATES_CONTENTION',flush=True)
    snapshot = f"""SELECT md5(string_agg(pg_get_functiondef(p.oid)||coalesce(p.proacl::text,''),'' ORDER BY p.oid))
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname IN ('public','private') AND p.prokind='f';
        SELECT count(*)=1 AND bool_and(NOT advancement_stopped) FROM {scope};
        SELECT string_agg(action,',' ORDER BY revision) FROM private.bite_public_presence_events_v1;
        SELECT count(*) FROM private.bite_customer_stay_requests;"""
    initial = sql(snapshot)
    require(initial.endswith('\nt\nsubmit,approve,publish\n0'),'Missing prepared history')
    # Force a failure *after* the route changes and cleanup. No old state
    # replay is permitted to make the subsequent snapshot comparison pass.
    marker = "SELECT pg_temp.p141_require(NOT EXISTS (\n SELECT FROM pg_proc"
    body = reviewed_body()
    require(body.count(marker)==1, 'Late failure insertion point')
    blocked('after switch',body=body.replace(marker,
            "UPDATE pg_temp.p141_expected SET rates='[]'::jsonb;\n"+marker))
    sql(snapshot,expected=initial)
    print('P141_SWITCH_LATE_FAILURE_ROLLED_BACK',flush=True)
    check = f"""
SET LOCAL ROLE anon;
SELECT jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,2,0))=3
 AND jsonb_array_length(public.bite_public_target_stay_offers_v1({prop},current_date+1,current_date+2,2,0))=3;
RESET ROLE;
SELECT count(*)=0 FROM private.bite_customer_stay_requests;
SELECT string_agg(action,',' ORDER BY revision) FROM private.bite_public_presence_events_v1;
"""
    sql(expected+'BEGIN;\n'+body+check+'ROLLBACK;',expected='t\nt\nsubmit,approve,publish')
    sql(snapshot,expected=initial)
    print('P141_SWITCH_ATOMIC_PRECOMMIT_AND_ANONYMOUS_SEARCH_OK',flush=True)

if __name__=='__main__':
    main()
