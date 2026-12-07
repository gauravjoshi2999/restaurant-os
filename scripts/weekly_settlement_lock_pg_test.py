"""P139 real two-connection row-lock regression. Disposable cashbook CI only."""
import os
import subprocess
import time
from pathlib import Path

if os.environ.get("PGDATABASE") != "bite_cashbook_ci" or os.environ.get("PGHOST") not in ("localhost", "127.0.0.1"):
    raise SystemExit("Disposable cashbook CI database only")

root = Path(__file__).resolve().parents[1]
source = (root / "supabase/weekly_settlement_drafts.sql").read_text()
prior = (root / "scripts/weekly_settlement_atomic_pg_test.py").read_text()
schema = "bite_p139_lock_ci"
def body(name):
    start = source.index("create or replace function public." + name)
    end = source.index("revoke execute on function public." + name, start)
    return (source[start:end].replace("public.is_platform_admin()", schema + ".fixture_admin()")
            .replace("auth.uid()", schema + ".fixture_uid()").replace("public.", schema + "."))
fixture = prior.split('fixture = r"""', 1)[1].split('"""', 1)[0]
fixture = "\n".join(line.replace("create temp table ", "create table " + schema + ".")
                    .replace(" on commit drop", "").replace("pg_temp.", schema + ".")
                    for line in fixture.splitlines()
                    if (line.startswith("create temp table ") and "settlement_results" not in line)
                    or line.startswith("create function pg_temp."))
cmd = ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]
def sql(query):
    return subprocess.run(cmd, input=query, text=True, capture_output=True, check=True, timeout=25).stdout.strip()
def uid(n):
    return f"00000000-0000-0000-0000-{n:012d}"
def draft(k):
    return f"{schema}.create_weekly_settlement_draft('{uid(k*10+3)}','2020-01-01','2020-01-07')"
def rec(k):
    return f"{schema}.record_order_payment_reconciliation('{uid(k*10+1)}',7,0)"
def seed(k):
    return f"""insert into {schema}.orders values ('{uid(k*10+1)}','Completed','2020-01-02 10:00:00+05:30');
insert into {schema}.order_financials values ('{uid(k*10+2)}','{uid(k*10+1)}','{uid(k*10+3)}','Own Platform',200,0,20,2,0,200,'paid','not_ready');"""
def race(label, holder, waiter, expected, k, fee):
    # Keep A open until pg_blocking_pids confirms that a distinct B is blocked.
    a = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    b = None
    try:
        a.stdin.write("begin; set local bite.fixture_admin='on'; set local application_name='p139_ci_holder'; select " + holder + ";\n")
        a.stdin.flush()
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            if sql("select count(*) from pg_stat_activity where application_name='p139_ci_holder' and state='idle in transaction';") == "1":
                break
            time.sleep(.1)
        else:
            raise AssertionError("holder did not reach idle in transaction")
        b = subprocess.Popen(cmd + ["-c", "begin; set local bite.fixture_admin='on'; set local application_name='p139_ci_waiter'; set local lock_timeout='15s'; select " + waiter + "; commit;"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
        evidence = ""
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            evidence = sql("select w.pid||' blocked by '||h.pid from pg_stat_activity w cross join pg_stat_activity h where w.application_name='p139_ci_waiter' and h.application_name='p139_ci_holder' and h.pid=any(pg_blocking_pids(w.pid)) and w.pid<>h.pid;")
            if evidence:
                break
            if b.poll() is not None:
                raise AssertionError("waiter completed without blocking")
            time.sleep(.1)
        if not evidence:
            raise AssertionError("no actual blocking evidence")
        a.stdin.write("commit;\n")
        a.stdin.close()
        a.stdin = None
        out, err = a.communicate(timeout=10)
        if a.returncode:
            raise AssertionError(err)
        out, err = b.communicate(timeout=20)
        if expected:
            if b.returncode == 0 or expected not in err:
                raise AssertionError("wrong waiter result: " + err)
        elif b.returncode:
            raise AssertionError(err)
        actual = sql(f"""select count(*)||'|'||coalesce(sum(s.net_payable),0)||'|'||coalesce(sum(i.order_amount-i.commission_amount-i.provider_fee_actual-i.refund_amount),0)||'|'||coalesce(sum(i.provider_fee_actual),0)
from {schema}.restaurant_settlements s join {schema}.restaurant_settlement_items i on i.settlement_id=s.id where s.restaurant_id='{uid(k*10+3)}';""")
        if actual != f"1|{180-fee:.2f}|{180-fee:.2f}|{fee:.2f}":
            raise AssertionError("financial mismatch: " + actual)
        print(f"PASS {label}: {evidence}; {actual}", flush=True)
    finally:
        for proc in (b, a):
            if proc is not None and proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)

try:
    sql(f"create schema {schema};" + fixture + body("record_order_payment_reconciliation") + body("create_weekly_settlement_draft") + "".join(seed(k) for k in (1,2,3)))
    race("draft before reconciliation", draft(1), rec(1), "Order was already included", 1, 2)
    race("reconciliation before draft", rec(2), draft(2), None, 2, 7)
    race("simultaneous same-week drafts", draft(3), draft(3), "No eligible paid and completed", 3, 2)
finally:
    sql(f"drop schema if exists {schema} cascade;")
