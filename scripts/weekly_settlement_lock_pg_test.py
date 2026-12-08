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
fixture += f"\nalter table {schema}.bite_refund_jobs add foreign key(order_id) references {schema}.orders(id);\n"
trigger_start = source.index("create or replace function public.bite_hold_draft_on_refund()")
trigger_end = source.index("\ncommit;", trigger_start)
refund_trigger = source[trigger_start:trigger_end].replace("public.", schema + ".")
cmd = ["psql", "-X", "-qAt", "-v", "ON_ERROR_STOP=1"]
def sql(query):
    result = subprocess.run(cmd, input=query, text=True, capture_output=True, timeout=25)
    if result.returncode:
        raise AssertionError(result.stderr)
    return result.stdout.strip()
def uid(n):
    return f"00000000-0000-0000-0000-{n:012d}"
def draft(k):
    return f"{schema}.create_weekly_settlement_draft('{uid(k*10+3)}','2020-01-01','2020-01-07')"
def rec(k):
    return f"{schema}.record_order_payment_reconciliation('{uid(k*10+1)}',7,0)"
def seed(k):
    return f"""insert into {schema}.orders values ('{uid(k*10+1)}','Completed','2020-01-02 10:00:00+05:30');
insert into {schema}.order_financials values ('{uid(k*10+2)}','{uid(k*10+1)}','{uid(k*10+3)}','Own Platform',200,0,20,2,0,200,'paid','not_ready');"""
def race(label, holder, waiter, expected, k, fee, status="draft", no_draft=False):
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
        if actual != ("0|0|0|0" if no_draft else f"1|{180-fee:.2f}|{180-fee:.2f}|{fee:.2f}"):
            raise AssertionError("financial mismatch: " + actual)
        actual_status = sql(f"select status from {schema}.restaurant_settlements where restaurant_id='{uid(k*10+3)}';")
        if actual_status != ("" if no_draft else status):
            raise AssertionError("settlement status mismatch: " + actual_status)
        print(f"PASS {label}: {evidence}; {actual}; status={actual_status or 'no draft'}", flush=True)
    finally:
        for proc in (b, a):
            if proc is not None and proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)

try:
    sql(f"create schema {schema};" + fixture + body("record_order_payment_reconciliation") + body("create_weekly_settlement_draft") + refund_trigger + "".join(seed(k) for k in range(1,8)))
    race("draft before reconciliation", draft(1), rec(1), "Order was already included", 1, 2)
    race("reconciliation before draft", rec(2), draft(2), None, 2, 7)
    race("simultaneous same-week drafts", draft(3), draft(3), "No eligible paid and completed", 3, 2)
    sql(f"""create function {schema}.fixture_insert_refund(p_order uuid) returns integer language plpgsql as $fixture$begin
      insert into {schema}.bite_refund_jobs values (p_order,'pending_approval','NOT_INITIATED',1);
      return 1; end$fixture$;
      create function {schema}.fixture_approve_refund(p_order uuid) returns integer language plpgsql as $fixture$begin
      update {schema}.bite_refund_jobs set status='approved' where order_id=p_order;
      return 1; end$fixture$;""")
    def insert_refund(k):
        return f"{schema}.fixture_insert_refund('{uid(k*10+1)}')"
    def approve_refund(k):
        return f"{schema}.fixture_approve_refund('{uid(k*10+1)}')"
    for k in (6,7):
        sql(f"insert into {schema}.bite_refund_jobs values ('{uid(k*10+1)}','rejected','NOT_INITIATED',1);")
    race("draft before late refund insert", draft(4), insert_refund(4), None, 4, 2, "on_hold")
    race("refund insert before draft", insert_refund(5), draft(5), "A refund requires reconciliation", 5, 2, no_draft=True)
    race("draft before refund transition", draft(6), approve_refund(6), None, 6, 2, "on_hold")
    race("refund transition before draft", approve_refund(7), draft(7), "A refund requires reconciliation", 7, 2, no_draft=True)
finally:
    sql(f"drop schema if exists {schema} cascade;")
