"""P141 delta against one disposable local PostgreSQL 17 service. No remote DSN."""
from pathlib import Path
from subprocess import run, Popen, PIPE, STDOUT
from time import monotonic, sleep
import hashlib
import os

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def pinned(path, expected):
    raw = Path(path).read_bytes()
    digest = hashlib.sha1(b'blob %d\0' % len(raw) + raw).hexdigest()
    require(digest == expected, 'Unexpected input: ' + path)
    return raw.decode()

candidate = pinned('docs/qa/p141_hotel_preparation_stop_fence_review.sql',
                   '3b7f96201a31c77abf41252b47d87fc8acecb22e')
pinned('docs/qa/v1-release-source-lock-20261214.json', '2d0455f99349a527ac1d2b111e0c7cdcb7c4414e')
src = pinned('docs/sql/property_public_presence_candidate.sql',
             '5e232facd06c52b39bc0ae9d3296947963a39563').splitlines(keepends=True)
fixture = pinned('scripts/property_public_presence_pg_test.sql',
                 '20d60840ffe271e0fe3b6c010df47c87c25895e4')
guard = pinned('docs/qa/p141-stop-fence/activation-check.sql',
               '63cd2fcadb22118dac6c0328cb5645812d3514c7')
stop = pinned('docs/qa/p141-stop-fence/private-stop.sql',
              'e2c872277b80b765266ac0f97148db7cba62ff07')
anchor = 'SELECT pg_temp.ok(jsonb_array_length(public.bite_public_stay_availability'
fixture, sep, _ = fixture.partition(anchor)
require(sep and fixture.count('BEGIN;') == 1 and '\\ir' not in fixture, 'Legacy fixture boundary')
for part in [src[:64], src[138:229]]:
    require(''.join(part).rstrip() in candidate, 'Private source 17 changed')
require(candidate.count('\nROLLBACK;') == 1 and '\nCOMMIT;' not in candidate, 'Rollback envelope')
# Reuse the DDL only for a second, multi-session fixture. Never edit the
# transaction terminator of the actual review document.
ddl = candidate[candidate.index('-- BEGIN exact source 17 private-only lines 1-64'):
                candidate.index('-- END derived preparation candidate with one-way stop')]
require('BEGIN;' not in ddl and 'COMMIT;' not in ddl and 'ROLLBACK;' not in ddl, 'DDL only')

db = 'bite_p141_stop_ci'
psql = ['psql','-XqAt','-v','ON_ERROR_STOP=1','-v','VERBOSITY=verbose',
        '-h','127.0.0.1','-p','5432','-U','postgres','-d',db]
env = {'PATH':os.environ['PATH'], 'PGPASSWORD':'disposable-ci-only',
       'PGCONNECT_TIMEOUT':'4', 'PGOPTIONS':'-c statement_timeout=12000 -c lock_timeout=5000'}
def sql(statement, error=None, expected=None):
    r = run(psql, input=statement+'\n', text=True, env=env, capture_output=True, timeout=20)
    if error:
        require(r.returncode == 3 and 'ERROR:  '+error+':' in r.stderr,
                'Expected '+error+', observed '+r.stderr)
    else:
        require(r.returncode == 0, r.stderr)
        if expected is not None:
            require(r.stdout.strip() == expected, f'Expected {expected}, got {r.stdout}')
    return r.stdout.strip()

prop = "'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'"
owner = "'22222222-2222-4222-8222-222222222222'"
admin = "'11111111-1111-4111-8111-111111111111'"
scope = 'private.bite_hotel_cutover_scope_v1'
lock = f'LOCK TABLE {scope} IN SHARE ROW EXCLUSIVE MODE NOWAIT;\n'
def bound(statement, other=False):
    return statement.replace('$1',prop).replace('$2',admin if other else owner).replace('$3',owner if other else admin)
def actor(uid):
    return f"SET LOCAL ROLE authenticated; SET LOCAL request.jwt.claim.sub={uid};\n"
def command(action, rev, private=False):
    schema = 'private' if private else 'public'
    return actor(admin if action in ('approve','abort') else owner) + (
        f"SELECT {schema}.bite_hotel_cutover_preparation_command_v1({prop},'{action}',{rev})->>'state';\n")

def open_tx(stmt):
    p = Popen(psql, text=True, env=env, stdin=PIPE, stdout=PIPE, stderr=STDOUT)
    p.stdin.write('BEGIN;\n'+stmt+'\nSELECT pg_backend_pid();\n\\echo TX_READY\n')
    p.stdin.flush()
    lines = []
    for line in p.stdout:
        if line.strip() == 'TX_READY':
            return p, int(lines[-1])
        lines.append(line.strip())
    raise RuntimeError(str(lines))

def end_tx(p, action):
    out = p.communicate(action+';\n',timeout=12)[0]
    require(p.returncode == 0, out)

def run_delta():
    require(os.environ.get('GITHUB_ACTIONS')=='true' and os.environ.get('GITHUB_REPOSITORY')==
            'gauravjoshi2999/restaurant-os', 'GitHub disposable service only')
    sql("SELECT current_database()='bite_p141_stop_ci' AND current_setting('server_version_num')::int/10000=17"
        " AND to_regnamespace('private') IS NULL AND to_regnamespace('auth') IS NULL;",expected='t')
    sql("""CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE ROLE service_role NOLOGIN BYPASSRLS;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT EXECUTE ON FUNCTIONS TO anon,authenticated,service_role;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated;
""" + fixture + "REVOKE USAGE ON SCHEMA private FROM anon;\nCOMMIT;")
    # Production-shaped public default EXECUTE. Verify the actual envelope
    # rolls back before testing its DDL in a disposable shared fixture.
    sql(candidate)
    sql(f"SELECT to_regclass('{scope}') IS NULL;",expected='t')
    routes = """SELECT md5(string_agg(pg_get_functiondef(p.oid)||coalesce(p.proacl::text,''),'' ORDER BY p.oid))
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname IN ('public','private') AND p.proname IN
        ('bite_public_stay_availability','bite_customer_stay_request','is_restaurant_public',
         'guard_restaurant_publication','guard_restaurant_approval_fields');"""
    before = sql(routes)
    require(len(before)==32,'Legacy fixture missing')
    sql('BEGIN;\n'+ddl+'\nCOMMIT;')
    sql("""SELECT count(*)=4 AND bool_and(
        has_function_privilege('authenticated',p.oid,'EXECUTE')
        AND NOT has_function_privilege('anon',p.oid,'EXECUTE')
        AND NOT has_function_privilege('service_role',p.oid,'EXECUTE'))
        FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
        WHERE n.nspname IN ('public','private') AND p.proname IN
        ('bite_hotel_cutover_preparation_read_v1','bite_hotel_cutover_preparation_command_v1');""",expected='t')
    print('P141_STOP_ROLLBACK_AND_ACL_OK',flush=True)
    sql("BEGIN;\n"+lock+bound(guard)+"ROLLBACK;",expected='f')
    sql(f"INSERT INTO {scope}(property_id,owner_id,admin_id) VALUES ({prop},{owner},{admin});")
    sql('BEGIN;\n'+bound(guard)+'ROLLBACK;',expected='f')
    sql('BEGIN;\n'+lock+bound(guard)+bound(guard,True)+bound(stop,True)+'ROLLBACK;',expected='t\nf\nf')
    for change in [
        f'ALTER TABLE {scope} DISABLE TRIGGER bite_cutover_scope_no_truncate;',
        f'GRANT MAINTAIN ON {scope} TO service_role;',
        'GRANT EXECUTE ON FUNCTION public.bite_hotel_cutover_preparation_read_v1(uuid) TO service_role;'
    ]:
        sql('BEGIN;\n'+lock+change+'\n'+bound(guard)+'ROLLBACK;',expected='f')
    print('P141_STOP_ACTIVATION_INTERLOCK_OK',flush=True)
    # The operator cannot declare success while a command is in flight.
    tx, _ = open_tx(command('submit',0))
    sql(bound(stop),error='55P03')
    sql('BEGIN;\n'+lock+bound(guard),error='55P03')
    end_tx(tx,'COMMIT')
    # Inverse race. Prove a stale client is actually waiting on the operator
    # before committing the stop. It must then observe the updated scope.
    tx, pid = open_tx(bound(stop))
    waiter = Popen(psql, text=True, env=env, stdin=PIPE, stdout=PIPE, stderr=STDOUT)
    waiter.stdin.write('BEGIN;\n'+command('approve',1)+'COMMIT;\n\\q\n')
    waiter.stdin.flush()
    deadline = monotonic()+3
    while sql(f"SELECT EXISTS(SELECT FROM pg_stat_activity a WHERE {pid}=ANY(pg_blocking_pids(a.pid)));") != 't':
        require(monotonic()<deadline,'No observed blocking relationship')
        sleep(.05)
    end_tx(tx,'COMMIT')
    out = waiter.communicate(timeout=12)[0]
    require(waiter.returncode==3 and 'ERROR:  55000:' in out, out)
    print('P141_STOP_BOTH_LOCK_ORDERS_OK',flush=True)
    sql('BEGIN;\n'+lock+bound(guard)+bound(stop)+'ROLLBACK;',expected='f\nf')
    sql('BEGIN;\n'+actor(owner)+f"SELECT public.bite_hotel_cutover_preparation_read_v1({prop})->>'advancement_stopped';ROLLBACK;",expected='true')
    for action, rev in [('submit',0),('approve',1),('confirm',2)]:
        for private in [False,True]:
            sql('BEGIN;\n'+command(action,rev,private),error='55000')
    for stmt in ['DELETE FROM '+scope, 'TRUNCATE '+scope, f'UPDATE {scope} SET advancement_stopped=false',
                 f'UPDATE {scope} SET owner_id=gen_random_uuid()']:
        sql('BEGIN; '+stmt+';',error='55000')
    sql("SELECT count(*)=1 AND min(action)='submit' FROM private.bite_public_presence_events_v1;",expected='t')
    for action in ['abort','withdraw']:
        sql('BEGIN;\n'+command(action,1)+'RESET ROLE;\n'
            "SELECT count(*)=2 AND min(revision)=1 AND max(revision)=2 FROM private.bite_public_presence_events_v1;\n"
            + ('ROLLBACK;' if action=='abort' else 'COMMIT;'),expected='preparation_aborted\nt')
    sql("SELECT string_agg(action,',' ORDER BY revision) FROM private.bite_public_presence_events_v1;",expected='submit,pause')
    sql(routes,expected=before)
    print('P141_STOP_WITHDRAWAL_HISTORY_AND_LEGACY_ROUTES_OK',flush=True)

if __name__=='__main__':
    run_delta()
