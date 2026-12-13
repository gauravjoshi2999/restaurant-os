"""Review-only first-release baseline, not a deploy command or an accepted rollback.
Reuse previously certified immutable/legacy bytes; package the new integrated source.
No network, secrets, database, production changes or old test-suite reruns.
"""
import argparse
import hashlib
import json
import shutil
import zipfile
from pathlib import Path
from p141_release_pair import checked_site, inventory, pin_html, namespace, sha256

BASE="944b400763f6389e8d41948f5a72838c8f583073"
OLD_MANIFEST="f7452764a01f5486348c4a359110a1f401a345f4e58f2d6b11d6e0e429fa4e8e"
OLD_BASE="6fa843d0584f9ebe497ae2721e425200153faffe"

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--source",type=Path,required=True)
    p.add_argument("--prior",type=Path,required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    source=checked_site(a.source,BASE)
    prior=a.prior.resolve(strict=True)
    old_manifest=prior/"legacy-bridge-manifest.json"
    assert sha256(old_manifest)==OLD_MANIFEST
    old=json.loads(old_manifest.read_text())
    assert old["release_authorized"] is False and old["legacy_source_sha"]==OLD_BASE
    prior_site=prior/"candidate"
    old_files=old["artifacts"]["candidate"]["files"]
    assert inventory(prior_site)==old_files
    aliases=old["root_legacy_aliases"]
    retained={k:v for k,v in old_files.items() if k.startswith("__bite_release/")}
    assert aliases and retained
    out=a.out.resolve()
    assert not out.exists() and all(out!=x and out not in x.parents and x not in out.parents for x in (source,prior))
    out.mkdir(parents=True)
    # This layout preserves the known /restaurant-os/ path; the final origin is not chosen here.
    root=out/"review-tree"
    site=root/"restaurant-os"
    shutil.copytree(source,site)
    for page in sorted(site.glob("*.html")):
        text=page.read_text(encoding="utf-8")
        pinned,_=pin_html(text,BASE,source)
        page.write_text(pinned,encoding="utf-8")
    prefix=namespace(BASE)
    own=site/prefix
    own.mkdir(parents=True)
    shutil.copytree(source/"assets",own/"assets")
    shutil.copy2(source/"android-update-check.js",own/"android-update-check.js")
    assert inventory(own)=={"assets/"+k:v for k,v in inventory(source/"assets").items()}|{"android-update-check.js":sha256(source/"android-update-check.js")}
    # Preserve previously tested legacy aliases and both older immutable namespaces.
    assert not any(k.startswith(prefix) for k in retained)
    for path,digest in {**retained,**aliases}.items():
        original=prior_site/path
        assert sha256(original)==digest
        target=site/path
        target.parent.mkdir(parents=True,exist_ok=True)
        shutil.copy2(original,target)
    after=inventory(site)
    assert all(after.get(k)==v for k,v in {**retained,**aliases}.items())
    assert all(after.get(prefix+k)==v for k,v in inventory(own).items())
    for name in ("room-guest.html","room-qr-card.html"):
        assert prefix+"assets/room-qr-entry.js?v=20261210-canonical-path1" in (site/name).read_text()
    assert sha256(own/"assets/room-qr-entry.js")==sha256(source/"assets/room-qr-entry.js")
    assert json.loads((site/"bite-deploy-version.json").read_text())=={"sha":BASE}
    # Explicit missing-path response and proposed cache policy; actual host behavior untested.
    (root/"404.html").write_text("<!doctype html><title>Not found</title><h1>Not found</h1>\n")
    (root/"robots.txt").write_text("User-agent: *\nDisallow: /\n")
    (root/"_headers").write_text("/*\n  X-Robots-Tag: noindex, nofollow\n  Referrer-Policy: no-referrer\n  X-Content-Type-Options: nosniff\n  Cache-Control: no-store\n/restaurant-os/__bite_release/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n")
    (site/"h01-release-review.json").write_text(json.dumps({"source_sha":BASE,"release_authorized":False,"scope":"first-release baseline review; not a deployed or accepted fallback"},sort_keys=True)+"\n")
    entries=inventory(root)
    assert not any(k.startswith(("restaurant-os/scripts/","restaurant-os/supabase/","restaurant-os/docs/","restaurant-os/qa/")) for k in entries)
    biggest=max((root/k).stat().st_size for k in entries)
    assert len(entries)<=20000 and biggest<=25*1024*1024
    archive=out/"BITE-H01-baseline-REVIEW-ONLY.zip"
    with zipfile.ZipFile(archive,"w",compression=zipfile.ZIP_DEFLATED) as z:
        for k in sorted(entries):
            info=zipfile.ZipInfo(k,(2026,12,10,0,0,0))
            info.compress_type=zipfile.ZIP_DEFLATED
            info.external_attr=0o100644<<16
            z.writestr(info,(root/k).read_bytes())
    with zipfile.ZipFile(archive) as z:
        assert z.testzip() is None and sorted(z.namelist())==sorted(entries)
        assert all(hashlib.sha256(z.read(k)).hexdigest()==v for k,v in entries.items())
    report={"source_sha":BASE,"release_authorized":False,"accepted_fallback":False,"old_alias_baseline":OLD_BASE,"previous_manifest_sha256":OLD_MANIFEST,"retained_old_immutable_files":len(retained),"legacy_aliases":len(aliases),"new_namespace_files":len(inventory(own)),"files":entries,"archive_sha256":sha256(archive),"archive_bytes":archive.stat().st_size,"file_count":len(entries),"largest_file_bytes":biggest,"dashboard_1000_file_limit_met":len(entries)<=1000,"oldSuitesRerun":0}
    (out/"baseline-review-manifest.json").write_text(json.dumps(report,indent=2,sort_keys=True)+"\n")
    shutil.rmtree(root)
    print("H01_BASELINE_PACKAGE_VERIFIED",json.dumps({k:v for k,v in report.items() if k!="files"},sort_keys=True),flush=True)
    print("No live compatibility, final host or approved fallback inferred. Do not deploy.",flush=True)

if __name__=="__main__":
    main()
