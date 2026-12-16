"""PR 490 integration only. Single-use local PG17 CI service, synthetic rows."""
import json
import os
from pathlib import Path
from subprocess import PIPE, Popen, run
from tempfile import TemporaryDirectory
from time import monotonic

from p141_deadline import Interrupted, supervise_sql
from p141_hotel_cutover_delta import expected
from p141_postcommit_delta import canonical_setup, listing
from p141_postcommit_review import postcommit_stop, release_body
from p141_request_recovery import verify_recovered_request
from p141_review_bookings import ConcurrentBookings, booking_schema
from p141_review_clients import clients
from p141_role_race import read_as
from p141_stop_release_delta import (admin, bound, command, env, owner, pinned, prop,
                                     psql, require, sql)


def partial_input():
    # A successful early quit after a real write leaves unread input even
    # though the complete short script fits in one pipe write.
    payload = """BEGIN;
UPDATE public.bite_rooms SET number='partial' WHERE number='101';
\\quit
COMMIT;
"""
    proc = Popen(psql, env=env, stdin=PIPE, stdout=PIPE, stderr=PIPE, text=True)
    try:
        supervise_sql(proc, payload, lambda _: True, deadline=monotonic()+2)
    except Interrupted as error:
        require(str(error)=='unconfirmed' and proc.returncode==0, 'Wrong partial input result')
    else:
        raise AssertionError('Unprocessed SQL accepted')
    sql("SELECT count(*) FROM public.bite_rooms WHERE number='101';", expected='2')
    print('NEW_SHORT_SQL exit_zero_missing_receipt_rejected rollback_verified')


def writer_during_activation(cancel):
    """Acquire the actual locks first. Start a room edit from another session."""
    tag = 'p141_cancel' if cancel else 'p141_commit'
    edit = tag+'_writer'
    bookings = ConcurrentBookings(tag, cancel)
    writer = started = None
    blocked = False
    # A short artificial hold after the real DDL gives the later writer a
    # deterministic overlap. The original 4s server limit stays in force.
    tail = 'SELECT pg_sleep(6); ROLLBACK;' if cancel else 'SELECT pg_sleep(1.0); COMMIT;'
    payload = expected + 'BEGIN;\n' + release_body() + '\n' + tail
    suffix = 'A' if cancel else 'B'
    room = "id='aaaaaaaa-2222-4222-8222-aaaaaaaaaaaa'"

    def healthy(left):
        nonlocal writer, started, blocked
        if blocked:
            return True
        status = run(psql, env=env, input=f"""
SELECT EXISTS (SELECT FROM pg_stat_activity a JOIN pg_locks l ON l.pid=a.pid
 WHERE a.application_name='{tag}' AND a.state='active' AND a.query LIKE 'SELECT pg_sleep%'
 AND l.relation='public.bite_rooms'::regclass AND l.mode='ShareLock' AND l.granted),
 EXISTS (SELECT FROM pg_stat_activity w JOIN pg_stat_activity a
 ON a.pid=ANY(pg_blocking_pids(w.pid))
 WHERE w.application_name='{edit}' AND a.application_name='{tag}'),
 (SELECT count(*) FROM pg_stat_activity b JOIN pg_locks bl USING(pid)
  WHERE b.application_name='{bookings.tag}' AND bl.locktype='advisory' AND NOT bl.granted);""",
                     text=True, capture_output=True, check=True, timeout=min(left, 0.8))
        held, waiting, queued = status.stdout.strip().split('|')
        if held == 't' and writer is None:
            started = monotonic()
            writer = Popen(psql+['-c', f"UPDATE public.bite_rooms SET number=number||'{suffix}' "
                                 f"WHERE {room} RETURNING number;"],
                           env={**env, 'PGAPPNAME': edit,
                                'PGOPTIONS': '-c statement_timeout=1500 -c lock_timeout=1400'},
                           text=True, stdout=PIPE, stderr=PIPE)
            bookings.start()
        blocked = held == 't' and waiting == 't' and bookings.finished(queued)
        return not (cancel and blocked)

    proc = Popen(psql, env={**env, 'PGAPPNAME': tag}, stdin=PIPE,
                 stdout=PIPE, stderr=PIPE, text=True)
    try:
        try:
            supervise_sql(proc, payload, healthy, deadline=monotonic()+3)
        except Interrupted as error:
            require(cancel and str(error) == 'unhealthy', 'Unexpected SQL interruption')
        else:
            require(not cancel, 'Monitor failed to cancel')
        require(writer is not None and blocked, 'Room writer overlap unobserved')
        out, _ = writer.communicate(timeout=2)
        elapsed = round(1000*(monotonic()-started))
        number = '101A' if cancel else '101AB'
        require(writer.returncode == 0 and out.strip() == number and elapsed < 1500,
                'Room edit failed, repeated or late')
        # A separate session classifies the outcome before proceeding.
        sql(f"SELECT number FROM public.bite_rooms WHERE {room};"
            "SELECT to_regclass('private.bite_hotel_release_scope_v1') IS NOT NULL;"
            "SELECT to_regclass('private.bite_hotel_cutover_scope_v1') IS NOT NULL;",
            expected=number+('\nf\nt' if cancel else '\nt\nf'))
        bookings.verify()
        print('NEW_ACTIVATION_FIRST', tag, 'room_edit_once_ms', elapsed, flush=True)
    finally:
        bookings.close()
        if writer is not None and writer.poll() is None:
            writer.kill()
            writer.communicate(timeout=2)


def role_change(folder, uid, verb, rev, call):
    # Permission was valid at render time. Revoke before dispatch. Also
    # exercise a fresh read by a second owner or a conflicted reviewer.
    revoke = (f'DELETE FROM public.platform_admins WHERE user_id={uid};' if uid==admin else
              f'UPDATE public.bite_property_members SET active=false WHERE user_id={uid};')
    sql('BEGIN;'+revoke+call+'ROLLBACK;', error='42501')
    if verb=='submit':
        sql('BEGIN;'+listing(admin,verb,rev)+'ROLLBACK;', error='42501')
        return
    other = "'33333333-3333-4333-8333-333333333333'"
    conflict = f"INSERT INTO public.bite_property_members VALUES ({prop},{admin},'owner',true);"
    if verb=='approve':
        cases = [(admin, conflict, '42501'), (owner, '', '42501')]
    else:
        cases = [(other, f"UPDATE public.bite_property_members SET role='owner' WHERE user_id={other};", '22023'),
                 (owner, f'DELETE FROM public.platform_admins WHERE user_id={admin};', '42501')]
    for viewer, change, code in cases:
        if change:
            raw = sql(read_as(viewer).replace('BEGIN;', 'BEGIN;'+change, 1))
            run(['node','scripts/p141_review_buttons.cjs',str(folder),verb,'blocked'],
                input=raw, text=True, check=True, timeout=10)
        sql('BEGIN;'+change+listing(viewer,verb,rev)+'ROLLBACK;', error=code)


def uncertain_stop():
    # A successful COMMIT can precede client interruption. Classify the exact
    # scope in a fresh transaction, with no retry, restore or further writes.
    tables = ('public.bite_stays','public.bite_folios','public.bite_property_commands',
              'public.bite_property_audit','private.bite_customer_stay_requests','public.bite_rooms',
              'private.bite_hotel_publication_v1','private.bite_public_presence_events_v1')
    snapshot = ''.join("SELECT md5(string_agg(to_jsonb(t)::text,'|' ORDER BY to_jsonb(t)::text)) "
                       f"FROM {table} t;" for table in tables)
    before = sql(snapshot)
    require(len(before.splitlines())==len(tables), 'Missing retention fixture')
    proc = Popen(psql,env={**env,'PGAPPNAME':'p141_stop_ack'},stdin=PIPE,stdout=PIPE,stderr=PIPE,text=True)
    def healthy(left):
        status = run(psql, env=env, input="""
SELECT EXISTS(SELECT FROM pg_stat_activity WHERE application_name='p141_stop_ack'
 AND state='active' AND query LIKE 'SELECT pg_sleep%')
 AND EXISTS(SELECT FROM private.bite_hotel_release_scope_v1 WHERE advancement_stopped);
""", text=True, check=True, capture_output=True, timeout=min(left, 0.8))
        return status.stdout.strip()=='f'
    try:
        supervise_sql(proc,'BEGIN; SET LOCAL transaction_timeout=\'4s\';\n'+bound(postcommit_stop)
                  +'\nCOMMIT; SELECT pg_sleep(6);',healthy,deadline=monotonic()+3)
    except Interrupted as error:
        require(str(error)=='unhealthy', 'Unexpected post-commit failure')
    else:
        raise AssertionError('Missing post-commit interruption')
    body = release_body()
    helper = body[body.index('CREATE FUNCTION pg_temp.p141_require'):body.index('SELECT pg_temp.p141_require')]
    sql(expected+'BEGIN;\n'+helper+verify_recovered_request()+'ROLLBACK;')
    sql(snapshot, expected=before)
    sql("SET ROLE anon; SELECT jsonb_array_length(public.bite_public_stay_availability("
        "current_date+1,current_date+2,2,0));", expected='3')
    print('NEW_STOP_AFTER_COMMIT fresh_scope_verified eight_row_sets_preserved search_available no_replay')


def buttons(folder, rev):
    for verb, uid, state in [('pause', owner, 'paused'), ('submit', owner, 'pending_review'),
                             ('approve', admin, 'approved_unpublished'), ('publish', owner, 'published')]:
        raw = sql(read_as(uid))
        payload = json.loads(run(['node', 'scripts/p141_review_buttons.cjs', str(folder), verb],
                                 input=raw, text=True, stdout=PIPE, check=True, timeout=10).stdout)
        require(payload == dict(p_property=prop.strip("'"), p_action=verb, p_expected=rev,
                                p_outlet=None, p_channel='hotel', p_note=''), 'Wrong click arguments')
        # Use the canonical typed fixture call with the verified client arguments.
        call = listing(uid, payload['p_action'], payload['p_expected'])
        if verb != 'pause':
            role_change(folder, uid, verb, rev, call)
        sql('BEGIN;\n'+call+'COMMIT;', expected=state)
        rev += 1
        for viewer in (owner, admin):
            hotel = json.loads(sql(read_as(viewer)))['hotel']
            require(hotel['revision'] == rev and hotel['state'] == state
                    and hotel['advancement_stopped'] is False, 'Owner/Admin status drift')
        if verb in ('submit', 'approve', 'publish'):
            sql('BEGIN;\n'+call+'ROLLBACK;', error='40001')
    sql('SELECT count(*),count(DISTINCT revision) FROM private.bite_public_presence_events_v1;',
        expected=f'{rev}|{rev}')
    print('NEW_PACKAGED_BUTTONS', folder.name, 'submit approve publish stale_retry_denied refresh_failed_closed role_change_denied', rev)
    return rev


def main():
    require(os.getenv('GITHUB_ACTIONS') == 'true' and
            os.getenv('GITHUB_REPOSITORY') == 'gauravjoshi2999/restaurant-os', 'CI only')
    for name, oid in [
        ('p141_postcommit_review', '6809133cb227856ccccf91b709770742e3a7b1a6'),
        ('p141_postcommit_delta', '4914f31b169ac56b7e9c0e97e3f7e9ebc1fd8ecd'),
        ('p141_route_contract', '22618d6660430f8fd99f38a898f982e3e6e39e8d'),
        ('p141_hotel_cutover_delta', 'bf546221ba8c19b0a2b84fbaf339ba18c417280c'),
        ('p141_stop_release_delta', 'f9000f5329e2f4111d20408cc8a73e6971fdcff7')]:
        pinned('scripts/'+name+'.py', oid)
    sql("SELECT current_database()='bite_p141_stop_ci' AND current_setting('server_version_num')::int/10000=17"
        " AND to_regnamespace('private') IS NULL AND to_regnamespace('auth') IS NULL;", expected='t')
    sql(canonical_setup())
    sql(booking_schema())
    partial_input()
    sql("UPDATE public.bite_properties SET capabilities=ARRAY[]::text[] WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';")
    for verb, rev in [('submit', 0), ('approve', 1), ('confirm', 2)]:
        sql('BEGIN;\n'+command(verb, rev)+'COMMIT;')
    writer_during_activation(True)
    writer_during_activation(False)
    with TemporaryDirectory() as tmp:
        rev = 3
        for folder in clients(Path(tmp)):
            rev = buttons(folder, rev)
        require(rev == 11, 'Both packages required')
    uncertain_stop()
    print('P141_PR490_INTEGRATION_OK disposable_pg17 release_authorized=false')


if __name__ == '__main__':
    main()
