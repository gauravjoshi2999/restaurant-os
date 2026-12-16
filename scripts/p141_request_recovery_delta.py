"""Only the new committed request-handler failure, not the earlier search case."""
import os
from p141_stop_release_delta import (sql, pinned, prop, command, actor, bound,
                                     require, open_tx, end_tx)
from p141_hotel_cutover_delta import expected, blocked
from p141_postcommit_delta import canonical_setup
from p141_postcommit_review import release_body, postcommit_stop
from p141_request_recovery import (ddl, correct, digest, review_request_repair,
                                    verify_recovered_request)

def request(uid, key, room, rate):
    return ('BEGIN; SET LOCAL statement_timeout=\'1500ms\';\n'+actor(uid)+f"""
SELECT public.bite_customer_stay_request('{key}',{prop},'{room}',
current_date+5,current_date+6,2,0,'Fixture Only','0000000000',{rate});
COMMIT;""")

def main():
    require(os.getenv('GITHUB_ACTIONS')=='true' and os.getenv('GITHUB_REPOSITORY')==
            'gauravjoshi2999/restaurant-os','Disposable CI only')
    pinned('scripts/p141_postcommit_delta.py','4914f31b169ac56b7e9c0e97e3f7e9ebc1fd8ecd')
    pinned('scripts/p141_postcommit_review.py','6809133cb227856ccccf91b709770742e3a7b1a6')
    sql("SELECT current_database()='bite_p141_stop_ci' AND current_setting('server_version_num')::int/10000=17"
        " AND to_regnamespace('private') IS NULL AND to_regnamespace('auth') IS NULL;",expected='t')
    sql(canonical_setup())
    sql("""ALTER TABLE private.bite_customer_stay_requests ENABLE ROW LEVEL SECURITY;
UPDATE public.bite_properties SET capabilities=ARRAY[]::text[] WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';""")
    for item,rev in [('submit',0),('approve',1),('confirm',2)]:
        sql('BEGIN;\n'+command(item,rev)+'COMMIT;')
    release=release_body()
    helper=release[release.index('CREATE FUNCTION pg_temp.p141_require'):release.index('SELECT pg_temp.p141_require')]
    sql(expected+'BEGIN;\n'+release+'\nCOMMIT;')
    a=request("'55555555-5555-4555-8555-555555555555'",'40000000-0000-4000-8000-000000000011','Queen',1300)
    b=request("'66666666-6666-4666-8666-666666666666'",'40000000-0000-4000-8000-000000000012','Suite',2000)
    c=request("'77777777-7777-4777-8777-777777777777'",'40000000-0000-4000-8000-000000000013','Deluxe',1200)
    first=sql(a)
    # Fail closed only for one category. No change to permissions or eligibility.
    faulty=correct.replace('begin\n',"""begin
 if p_room_type='Deluxe' then raise exception 'Fixture unavailable' using errcode='P1412'; end if;
""",1)
    require(faulty!=correct,'Fault not inserted')
    sql(ddl.replace(correct,faulty))
    sql(c,error='P1412')
    repair=helper+review_request_repair(digest(faulty))
    blocked('request recovery scope','',repair)
    sql('BEGIN;\n'+bound(postcommit_stop)+'COMMIT;',expected='t')
    blocked('request recovery scope','UPDATE pg_temp.p141_expected SET admin_id=owner_id;',repair)
    blocked('request table protections','GRANT SELECT ON private.bite_customer_stay_requests TO authenticated;',repair)
    blocked('stay route contract','',helper+review_request_repair(digest(faulty+' ')))
    blocked('request publication protection',
            'ALTER TABLE private.bite_hotel_publication_v1 DISABLE TRIGGER bite_hotel_release_guard_v1;',repair)
    print('NEW_REQUEST_REPAIR_REFUSED_UNBOUND_UNKNOWN_OR_UNPROTECTED_STATE',flush=True)
    # The second backend commits AFTER the correction DDL and before its COMMIT.
    # Capture every synthetic request field and publication event in the old snapshot.
    snapshot="""SELECT count(*),md5(string_agg(to_jsonb(r)::text,',' ORDER BY id)) FROM private.bite_customer_stay_requests r;
SELECT md5(string_agg(to_jsonb(e)::text,',' ORDER BY revision)) FROM private.bite_public_presence_events_v1 e;
SELECT md5(string_agg(to_jsonb(h)::text,',' ORDER BY property_id)) FROM private.bite_hotel_publication_v1 h;"""
    tx,_=open_tx(expected+repair)
    try:
        second=sql(b)
        before=sql(snapshot)
        require(before.startswith('2|') and len(second)==36 and first!=second,'Writer did not commit')
    except Exception:
        end_tx(tx,'ROLLBACK')
        raise
    end_tx(tx,'COMMIT')
    sql(expected+'BEGIN;\n'+helper+verify_recovered_request()+'ROLLBACK;')
    sql(snapshot,expected=before)
    blocked('stay route contract','',repair)
    print('NEW_INTERLEAVED_REQUEST_AND_CONSENT_PRESERVED_FRESH_SESSION_VERIFIED',flush=True)
    sql(b,expected=second)
    sql(b.replace("'Suite'","'Queen'"),error='22023')
    third=sql(c)
    require(len(third)==36 and third not in (first,second),'Repair did not restore affected category')
    sql("SELECT count(*)=3 AND count(DISTINCT request_id)=3 AND bool_and(status='pending') FROM private.bite_customer_stay_requests;"
        "SELECT count(*)=1 AND bool_and(advancement_stopped) FROM private.bite_hotel_release_scope_v1;",expected='t\nt')
    print('NEW_REQUEST_ROUTE_REPAIRED_REPLAY_CONFLICT_DENIED_NO_DUPLICATE',flush=True)
if __name__=='__main__':
    main()
