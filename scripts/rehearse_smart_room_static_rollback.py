"""Keep a printed room URL fixed while switching two built sites on loopback."""
import argparse
import functools
import json
import os
from hashlib import sha256
from html.parser import HTMLParser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from subprocess import check_output
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.parse import urljoin, urlsplit
from urllib.request import ProxyHandler, build_opener


class RoomPage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.assets = []

    def handle_starttag(self, tag, attributes):
        attrs = dict(attributes)
        ref = attrs.get("src") if tag == "script" else attrs.get("href") if tag == "link" else None
        if ref and not urlsplit(ref).netloc and not urlsplit(ref).scheme:
            self.assets.append(ref)


def printed_url(site, base):
    helper = site / "assets/room-qr-entry.js"
    script = "console.log(require(process.argv[1]).roomUrl(process.argv[2], process.argv[3]))"
    return check_output(["node", "-e", script, str(helper), base,
                         "00000000-0000-4000-8000-000000000485"], text=True).strip()


def verify_switch(sites):
    opener = build_opener(ProxyHandler({}))
    with TemporaryDirectory() as directory:
        root = Path(directory)
        current = root / "restaurant-os"
        handler = functools.partial(SimpleHTTPRequestHandler, directory=directory)
        with ThreadingHTTPServer(("127.0.0.1", 0), handler) as server:
            thread = Thread(target=server.serve_forever, daemon=True)
            thread.start()
            base = f"http://127.0.0.1:{server.server_port}/restaurant-os/"
            printed = printed_url(sites[0][0], base)
            assert urlsplit(printed).path == "/restaurant-os/room-guest.html"
            assert urlsplit(printed).fragment == "room-entry=00000000-0000-4000-8000-000000000485"
            try:
                for label, (site, sha) in zip(("candidate", "rollback", "return"), sites):
                    new_link = root / "next"
                    new_link.symlink_to(site, target_is_directory=True)
                    os.replace(new_link, current)
                    with opener.open(base + "bite-deploy-version.json", timeout=5) as response:
                        assert json.load(response)["sha"] == sha
                    assert printed_url(site, base) == printed
                    with opener.open(printed, timeout=5) as response:
                        assert response.status == 200 and response.headers.get_content_type() == "text/html"
                        page = response.read()
                    assert page == (site / "room-guest.html").read_bytes()
                    parser = RoomPage()
                    parser.feed(page.decode("utf-8"))
                    paths = {urlsplit(ref).path for ref in parser.assets}
                    assert {"assets/room-qr-entry.js", "assets/customer-smart-room.js"} <= paths
                    for ref in parser.assets:
                        url = urljoin(base, ref)
                        assert url.startswith(base + "assets/")
                        with opener.open(url, timeout=5) as response:
                            assert response.status == 200
                            assert response.read() == (site / urlsplit(ref).path).read_bytes()
                    print(f"{label} {sha} room-page={sha256(page).hexdigest()} local-assets={len(paths)}", flush=True)
            finally:
                server.shutdown()
                thread.join()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", type=Path)
    parser.add_argument("candidate_sha")
    parser.add_argument("rollback", type=Path)
    parser.add_argument("rollback_sha")
    args = parser.parse_args()
    assert args.candidate_sha != args.rollback_sha
    candidate = (args.candidate.resolve(strict=True), args.candidate_sha)
    rollback = (args.rollback.resolve(strict=True), args.rollback_sha)
    verify_switch([candidate, rollback, candidate])
    print("SMART_ROOM_PRINTED_PATH_STATIC_ROLLBACK_PASS")
