"""Bounded local client supervision. No credentials, connection or retry logic.
The caller starts its own single-use psql process with ON_ERROR_STOP and
server-side timeouts. A fresh monitor must report a healthy scope each time.
Failure may be an ambiguous outcome. Never retry without reconciling first.
"""
from subprocess import TimeoutExpired
from signal import SIGINT
from time import monotonic

class Interrupted(RuntimeError):
    pass

def supervise(child, payload, healthy, *, deadline, interval=0.04):
    """Absolute monotonic deadline includes initial connection and monitoring.
    Only signal this process, never an unrelated session or a database PID.
    Monitor IO must itself be limited to its remaining budget.
    """
    try:
        first=True
        while True:
            remaining=deadline-monotonic()
            if remaining<=0:
                raise Interrupted('deadline')
            if not healthy(remaining):
                raise Interrupted('unhealthy')
            remaining=deadline-monotonic()
            if remaining<=0:
                raise Interrupted('deadline')
            try:
                result=child.communicate(payload if first else None,timeout=min(interval,remaining))
            except TimeoutExpired:
                first=False
                continue
            if child.returncode or monotonic()>=deadline:
                raise Interrupted('unconfirmed')
            return result
    finally:
        if child.poll() is None:
            try:
                child.send_signal(SIGINT)
                child.communicate(timeout=0.45)
            except TimeoutExpired:
                child.kill()
                child.communicate(timeout=0.5)
