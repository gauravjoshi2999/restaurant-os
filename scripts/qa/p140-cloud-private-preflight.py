#!/usr/bin/env python3
"""Read-only residual isolation observations; no private archive input or restore."""
import errno
import json
import os
import secrets
import socket
import struct
import subprocess
import sys

NAMES = ("p140-cloud-db", "p140-auth", "p140-rest", "p140-storage",
         "realtime-dev.supabase-realtime", "p140-edge", "p140-pooler")
NET = "p140-isolated"
LABEL = "org.bite.p140.scope"

# Fixed non-provider TCP canary and metadata TCP only; no metadata HTTP request.
PROBE = r"""
import errno, json, secrets, socket, struct
def tcp(address, port):
    try:
        with socket.create_connection((address, port), timeout=2):
            return "REACHABLE"
    except TimeoutError:
        return "NO_CONNECTION"
    except OSError as e:
        return "NO_CONNECTION" if e.errno in (
            errno.ENETUNREACH, errno.EHOSTUNREACH, errno.ECONNREFUSED,
            errno.EACCES, errno.EPERM, errno.ETIMEDOUT) else "UNVERIFIED"
def dns():
    # Direct Docker resolver query, not a host NSS/cache lookup.
    tx = secrets.randbelow(65536)
    labels = ("p140-" + secrets.token_hex(6), "example", "com")
    query = struct.pack("!6H", tx, 0x0100, 1, 0, 0, 0)
    query += b"".join(bytes([len(x)]) + x.encode() for x in labels)
    query += b"\x00" + struct.pack("!2H", 1, 1)
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.settimeout(2)
            s.connect(("127.0.0.11", 53))
            s.send(query)
            data = s.recv(2048)
        if len(data) < 12 or struct.unpack("!H", data[:2])[0] != tx:
            return "UNVERIFIED"
        flags = struct.unpack("!H", data[2:4])[0]
        if not flags & 0x8000:
            return "UNVERIFIED"
        # SERVFAIL/REFUSED do not establish any external DNS response.
        return "DNS_RESPONSE" if flags & 15 in (0, 3) else "DNS_NO_RESOLUTION" if flags & 15 in (2, 5) else "UNVERIFIED"
    except TimeoutError:
        return "DNS_NO_RESOLUTION"
    except OSError as e:
        return "DNS_NO_RESOLUTION" if e.errno in (
            errno.ENETUNREACH, errno.EHOSTUNREACH, errno.ECONNREFUSED,
            errno.EACCES, errno.EPERM, errno.ETIMEDOUT) else "UNVERIFIED"
print(json.dumps([tcp("1.1.1.1", 443), tcp("169.254.169.254", 80), dns()]))
"""

def run(args, timeout=15):
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout)

def get_json(args):
    p = run(args)
    if p.returncode:
        raise RuntimeError("Docker inventory unavailable")
    return json.loads(p.stdout)

def require(ok, message):
    if not ok:
        raise RuntimeError(message)

def main():
    require(sys.argv[1:] == ["--no-private-data"], "explicit no-private-data flag required")
    context = run(["docker", "context", "show"])
    require(context.returncode == 0 and context.stdout.strip() == "default", "unexpected Docker context")
    require(not os.environ.get("DOCKER_HOST") or os.environ["DOCKER_HOST"].startswith("unix://"), "nonlocal Docker host")
    ctx = get_json(["docker", "context", "inspect", "default"])[0]
    require(ctx["Endpoints"]["docker"]["Host"].startswith("unix://"), "nonlocal Docker context")
    net = get_json(["docker", "network", "inspect", NET])[0]
    require(net["Driver"] == "bridge" and net["Internal"] and not net["EnableIPv6"]
            and net["Options"].get("com.docker.network.bridge.gateway_mode_ipv4") == "isolated",
            "isolated network no longer established")
    require({x["Name"] for x in (net.get("Containers") or {}).values()} == set(NAMES),
            "existing seven-container runtime not available or membership changed")
    cs = get_json(["docker", "container", "inspect", *NAMES])
    require(len(cs) == 7, "incomplete runtime inventory")
    pids = {}
    for c in cs:
        name = c["Name"].lstrip("/")
        h = c["HostConfig"]
        scope = "synthetic-cloud-bootstrap-v1" if name == NAMES[0] else "synthetic-cloud-services-v1"
        require(name in NAMES and c["Config"].get("Labels", {}).get(LABEL) == scope,
                "unexpected recovery container ownership")
        require(c["State"]["Running"] and c["State"]["Pid"] > 0, "runtime unavailable")
        require(not h["Privileged"] and not h.get("Binds") and not h.get("Devices")
                and not h.get("CapAdd") and not h.get("PortBindings") and not h.get("PublishAllPorts")
                and h.get("PidMode") != "host" and h.get("IpcMode") != "host"
                and h.get("UTSMode") != "host", "unsafe host access configuration")
        require(set(c["NetworkSettings"]["Networks"]) == {NET} and h["NetworkMode"] == NET,
                "unexpected network attachment")
        for mount in c.get("Mounts", []):
            require(mount["Type"] == "volume" and mount.get("Driver") == "local",
                    "nonlocal or host-bound storage")
            v = get_json(["docker", "volume", "inspect", mount["Name"]])[0]
            require(v["Driver"] == "local" and not v.get("Options"), "unexpected volume backing")
        pids[name] = c["State"]["Pid"]
    print("P140 CURRENT RUNTIME ACCESS CONFIG PASS (7/7)", flush=True)
    require(run(["sudo", "-n", "true"]).returncode == 0, "network namespace verification not authorized")
    results = []
    for name in NAMES:
        p = run(["sudo", "-n", "nsenter", "-t", str(pids[name]), "-n", "--",
                 sys.executable, "-c", PROBE], timeout=12)
        if p.returncode:
            print(name + " NAMESPACE PROBE UNVERIFIED", flush=True)
            results.append(False)
            continue
        values = json.loads(p.stdout)
        ok = values == ["NO_CONNECTION", "NO_CONNECTION", "DNS_NO_RESOLUTION"]
        print(name + " TCP=" + values[0] + " METADATA=" + values[1] + " DNS=" + values[2], flush=True)
        results.append(ok)
    # Recheck identity after probing: no observations are accepted across a container restart.
    again = get_json(["docker", "container", "inspect", *NAMES])
    require({c["Name"].lstrip("/"):c["State"]["Pid"] for c in again} == pids
            and all(c["State"]["Running"] for c in again), "runtime changed during probes")
    print("P140 SCOPED NAMESPACE NO-CONNECTION " + str(sum(results)) + "/7", flush=True)
    # Observe host transport independently, without metadata calls or private payload.
    try:
        with socket.create_connection(("1.1.1.1",443), timeout=2):
            host = "REACHABLE"
    except OSError:
        host = "NO_CONNECTION_OBSERVED"
    print("HOST OUTBOUND TCP " + host, flush=True)
    print("HOST PRIVACY AND ARCHIVE TRANSFER NOT CERTIFIED", flush=True)
    print("NO PRIVATE UPLOAD - NO FULL RESTORE", flush=True)
    return 0 if all(results) else 2

if __name__ == "__main__":
    try:
        sys.exit(main())
    except (RuntimeError, subprocess.TimeoutExpired, ValueError, KeyError, OSError):
        print("P140 PREFLIGHT BLOCKED - no private transfer", file=sys.stderr)
        sys.exit(2)
