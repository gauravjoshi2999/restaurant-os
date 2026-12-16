"""Offline regression for partially written stdin. Dummy bytes only."""
import fcntl
from hashlib import sha256
import subprocess
import sys
from time import monotonic

from p141_deadline import Interrupted, supervise
from p141_postcommit_review import review_transaction
from p141_stop_release_delta import require

size = len(review_transaction().encode())
payload = 'x' * size
reader = """
import hashlib, signal, sys, time
if sys.argv[1] == 'ignore':
    signal.signal(signal.SIGINT, signal.SIG_IGN)
print('ready', flush=True)
time.sleep(float(sys.argv[2]))
if sys.argv[1] == 'short':
    print(len(sys.stdin.buffer.read(32)), flush=True)
    sys.exit(0)
data = sys.stdin.buffer.read()
print(len(data), hashlib.sha256(data).hexdigest(), flush=True)
"""


def run(case, delay, budget, reason=None):
    with subprocess.Popen([sys.executable, '-c', reader, case, str(delay)],
                          stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.PIPE, text=True) as child:
        capacity = fcntl.fcntl(child.stdin, fcntl.F_SETPIPE_SZ, 8192)
        require(capacity == 8192 and size > capacity, 'Need a partial write')
        require(child.stdout.readline().strip() == 'ready', 'Reader startup')
        checks = []

        def healthy(left):
            checks.append(left)
            return case != 'ignore' or len(checks) < 3

        start = monotonic()
        try:
            stdout, stderr = supervise(child, payload, healthy, deadline=start + budget)
        except Interrupted as exc:
            require(reason is not None and str(exc) == reason, 'Wrong stop reason')
            if case == 'short':
                require(isinstance(exc.__cause__, BrokenPipeError), 'Expected broken input pipe')
            require(child.poll() is not None and child.stdin.closed, 'Unreaped child')
            require(monotonic() - start < budget + 1.2, 'Unbounded cancellation')
        else:
            require(reason is None and not stderr, 'Unexpected completion')
            require(stdout.strip() == f'{size} {sha256(payload.encode()).hexdigest()}',
                    'Missing, repeated or out-of-order bytes')
            require(child.stdin.closed, 'No EOF')
        require(len(checks) >= 2, 'No health monitoring during write')
        print('NEW_PIPE', case, 'bytes', size, 'capacity', capacity,
              'checks', len(checks), reason or 'delivered_once')


if __name__ == '__main__':
    run('slow', 0.13, 0.70)
    run('short', 0.10, 0.70, 'unconfirmed')
    run('ignore', 5, 1.5, 'unhealthy')
    run('timeout', 5, 0.17, 'deadline')
