"""Only new post-commit cases in a local disposable PG17 service. No live DSN."""
import os
from p141_hotel_cutover_delta import setup, expected, blocked
from p141_stop_release_delta import sql, require, prop, owner, admin, actor, bound, command, pinned
from p141_postcommit_review import directory, directory_phase, release_body, postcommit_stop, replace_one
from p141_route_contract import migration

def canonical_setup():
    # The older fixture abbreviates the public request wrapper. Use the
    # exact reviewed wrapper for the postcommit contract without loosening it.
    anchor='create function public.bite_customer_stay_request('
    wrapper=anchor+migration.split(anchor)[1].split('$fn$;')[0]+'$fn$;'
    row=next(s for s in setup.splitlines() if s.startswith('CREATE FUNCTION public.bite_customer_stay_request('))
    return replace_one(replace_one(setup,row,wrapper),directory,directory_phase)

def listing(uid, action, revision):
    return actor(uid)+f"""SELECT public.bite_property_listing_command_v1(
        {prop},'hotel',NULL,'{action}',{revision},'')->>'state';"""

def main():
    require(os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('GITHUB_REPOSITORY')==
            'gauravjoshi2999/restaurant-os','Disposable CI only')
    pinned('scripts/p141_hotel_cutover_delta.py','bf546221ba8c19b0a2b84fbaf339ba18c417280c')
    pinned('scripts/p141_stop_release_delta.py','f9000f5329e2f4111d20408cc8a73e6971fdcff7')
    sql("SELECT current_database()='bite_p141_stop_ci' AND current_setting('server_version_num')::int/10000=17"
        " AND to_regnamespace('private') IS NULL AND to_regnamespace('auth') IS NULL;",expected='t')
    sql(canonical_setup())
    sql("UPDATE public.bite_properties SET capabilities=ARRAY[]::text[] WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';")
    for item,rev in [('submit',0),('approve',1),('confirm',2)]:
        sql('BEGIN;\n'+command(item,rev)+'COMMIT;')
    # Check the independent manifest directly, without replaying the earlier
    # preparation, activation, rollback or stop test functions.
    from p141_postcommit_review import attest,candidate
    proof=attest(directory+'\n'+candidate)
    pre=release_body()
    helper=pre[pre.index('CREATE FUNCTION pg_temp.p141_require'):pre.index('SELECT pg_temp.p141_require')]
    for mutation in [
        'GRANT EXECUTE ON FUNCTION public.bite_admin_property_directory_v1(text,text,integer) TO service_role;',
        "ALTER FUNCTION private.bite_property_listing_command_v1(uuid,text,uuid,text,integer,text) SET search_path=public;",
        "CREATE OR REPLACE FUNCTION private.bite_hotel_listing_ready_v1(p_property uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$SELECT true$$;"
    ]:
        blocked('pre-grant routine identity or ACL',mutation,helper+proof)
    print('NEW_DIRECTORY_ACL_AND_ROUTINE_DRIFT_REJECTED',flush=True)
    # Only this disposable instance accepts the new committed state.
    sql(expected+'BEGIN;\n'+pre+'\nCOMMIT;')
    c="'55555555-5555-4555-8555-555555555555'"
    def request(key,room,price):
        return 'BEGIN;\n'+actor(c)+f"""SELECT public.bite_customer_stay_request(
        '{key}',{prop},'{room}',current_date+1,current_date+2,2,0,'CI Only','0000000000',{price});
        COMMIT;"""
    initial=request('30000000-0000-4000-8000-000000000001','Deluxe',1200)
    first=sql(initial)
    require(len(first)==36,'Missing committed request')
    # All role challenges are isolated from the committed request.
    pending='BEGIN;\n'+listing(owner,'pause',3)+'RESET ROLE;\n'+listing(owner,'submit',4)+'RESET ROLE;\n'
    approved=pending+listing(admin,'approve',5)+'RESET ROLE;\n'
    sql(pending+f"INSERT INTO public.platform_admins VALUES ({owner});"+listing(owner,'approve',5),error='42501')
    sql(pending+f"INSERT INTO public.bite_property_members VALUES ({prop},{admin},'owner',true);"+listing(admin,'approve',5),error='42501')
    sql(approved+f"DELETE FROM public.platform_admins WHERE user_id={admin};"+listing(owner,'publish',6),error='42501')
    sql(approved+f"INSERT INTO public.bite_property_members VALUES ({prop},{admin},'owner',true);"+listing(owner,'publish',6),error='42501')
    sql(approved+listing(owner,'publish',6)+'ROLLBACK;',expected='paused\npending_review\napproved_unpublished\npublished')
    print('NEW_DISTINCT_REVIEWER_AND_ROLE_CHANGES_OK',flush=True)
    sql(bound(postcommit_stop,True),expected='f')
    sql('BEGIN;\n'+bound(postcommit_stop)+'COMMIT;',expected='t')
    sql("SELECT count(*)=1 AND bool_and(advancement_stopped) FROM private.bite_hotel_release_scope_v1;",expected='t')
    sql(pending,error='55000')
    sql('BEGIN;\n'+listing(owner,'pause',3)+'ROLLBACK;',expected='paused')
    sql(initial,expected=first)
    second=sql(request('30000000-0000-4000-8000-000000000002','Queen',1300))
    require(len(second)==36 and first!=second,'New request unavailable')
    sql("SELECT count(*)=2 AND count(DISTINCT request_id)=2 AND bool_and(status='pending') FROM private.bite_customer_stay_requests;"
        "SELECT string_agg(action,',' ORDER BY revision) FROM private.bite_public_presence_events_v1;"
        "SET ROLE anon;SELECT jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,2,0));",
        expected='t\nsubmit,approve,publish\n3')
    print('NEW_POSTCOMMIT_REQUEST_RETAINED_REPLAY_SAFE_AND_NEXT_REQUEST_ACCEPTED',flush=True)

if __name__=='__main__':
    main()
