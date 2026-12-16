"""Bounded supervision of a single-use psql child with server-side timeouts.

The caller supplies a fresh health check bounded by its remaining budget.
A failed or interrupted operation can have an ambiguous outcome. Reconcile
in a new session, never resubmit automatically.
"""
from concurrent.futures import Future
import os
from selectors import DefaultSelector, EVENT_READ, EVENT_WRITE
from signal import SIGINT
from threading import Thread
from time import monotonic


class Interrupted(RuntimeError):
    pass


def exchange_pipes(child, payload):
    # Popen.communicate suppresses EPIPE even on exit 0. Keep byte offsets,
    # drain both outputs concurrently and require a complete write before EOF.
    with child.stdin as stdin, child.stdout as out, child.stderr as err, DefaultSelector() as io:
        pending = memoryview(payload.encode(stdin.encoding) if isinstance(payload, str) else payload)
        buffers = {out: bytearray(), err: bytearray()}
        for stream in buffers:
            io.register(stream, EVENT_READ)
        if pending:
            os.set_blocking(stdin.fileno(), False)
            io.register(stdin, EVENT_WRITE)
        else:
            stdin.close()
        while io.get_map():
            for key, _ in io.select():
                stream = key.fileobj
                if stream is stdin:
                    try:
                        sent = os.write(key.fd, pending[:65536])
                    except BlockingIOError:
                        continue
                    if sent == 0:
                        raise BrokenPipeError('Short SQL delivery')
                    pending = pending[sent:]
                    if pending:
                        continue
                else:
                    chunk = os.read(key.fd, 65536)
                    if chunk:
                        buffers[stream].extend(chunk)
                        continue
                io.unregister(stream)
                stream.close()
        child.wait()
        return tuple(data.decode(stream.encoding, stream.errors) if child.text_mode else bytes(data)
                     for stream, data in buffers.items())


def supervise(child, payload, healthy, *, deadline, interval=0.04):
    """One owner for all pipe I/O, independent deadline and health monitoring."""
    done = Future()

    def exchange():
        try:
            result = exchange_pipes(child, payload)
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
                try:
                    result = done.result()
                except Exception as exc:
                    raise Interrupted('unconfirmed') from exc
                if child.returncode != 0 or monotonic() >= deadline:
                    raise Interrupted('unconfirmed')
                return result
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
            if worker.is_alive():
                raise Interrupted('unconfirmed')
            child.wait(timeout=0.5)


def supervise_sql(child, payload, healthy, *, deadline):
    """Require the end of input to be processed by psql -X -v ON_ERROR_STOP=1.

    A small input can fit entirely in the kernel pipe before an early exit.
    Use a client-side receipt after the approved script, with no extra SQL.
    Transaction outcome still needs independent readback.
    """
    from secrets import token_hex
    receipt = 'P141_END_'+token_hex(16)
    out, err = supervise(child, payload+'\n\\echo '+receipt+'\n', healthy, deadline=deadline)
    if not out.endswith(receipt+'\n'):
        raise Interrupted('unconfirmed')
    return out.removesuffix(receipt+'\n'), err
