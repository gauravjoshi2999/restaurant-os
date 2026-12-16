"""Bounded supervision of a single-use psql child with server-side timeouts.

The caller supplies a fresh health check bounded by its remaining budget.
A failed or interrupted operation can have an ambiguous outcome. Reconcile
in a new session, never resubmit automatically.
"""
from concurrent.futures import Future
from signal import SIGINT
from threading import Thread
from time import monotonic


class Interrupted(RuntimeError):
    pass


def supervise(child, payload, healthy, *, deadline, interval=0.04):
    """One owner for all pipe I/O, independent deadline and health monitoring."""
    done = Future()

    def exchange():
        try:
            # communicate closes stdin after the last byte and drains both
            # outputs. Re-entering it after a short timeout can strand stdin.
            result = child.communicate(payload)
        except BaseException as exc:
            done.set_exception(exc)
        else:
            done.set_result(result)

    def remaining():
        budget = deadline - monotonic()
        if budget <= 0:
            raise Interrupted('deadline')
        return budget

    worker = Thread(target=exchange, name='p141-psql-io', daemon=True)
    try:
        if interval <= 0:
            raise ValueError('Positive monitor interval required')
        while True:
            if not healthy(remaining()):
                raise Interrupted('unhealthy')
            remaining()
            if worker.ident is None:
                worker.start()
            worker.join(min(interval, remaining()))
            if done.done():
                if child.returncode != 0 or monotonic() >= deadline:
                    raise Interrupted('unconfirmed')
                try:
                    return done.result()
                except Exception as exc:
                    raise Interrupted('unconfirmed') from exc
    finally:
        # Never call communicate twice or signal a database/backend PID.
        if child.poll() is None:
            child.send_signal(SIGINT)
            if worker.ident is not None:
                worker.join(0.45)
            if child.poll() is None:
                child.kill()
        if worker.ident is None:
            child.communicate(timeout=0.5)
        else:
            worker.join(0.5)
            if worker.is_alive() or child.poll() is None:
                raise Interrupted('unconfirmed')
