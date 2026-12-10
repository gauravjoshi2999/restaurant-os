"""Review-only paired release artifacts for a cold-cache rollback.
Stable application pages stay at their existing origin/path. Both artifacts retain
the exact local asset trees of both reviewed source revisions. Not a deploy tool.
"""
import argparse
import hashlib
import json
import re
import shutil
from html.parser import HTMLParser
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

PREFIX="__bite_release"
SHA=re.compile(r"[0-9a-f]{40}")
LOCAL_LITERAL=re.compile(r"""(?P<quote>['"])(?P<url>(?:\./)?(?:assets/[A-Za-z0-9_./-]+\.(?:js|css)|android-update-check\.js)(?:\?[^'"\s<>]*)?)(?P=quote)""")
ENTRIES=("index.html","customer.html","delivery.html","menu-qr.html","menu-qr-card.html","room-guest.html","room-qr-card.html","owner-feedback.html","contact.html")
ROOT_PUBLIC=set(ENTRIES)|{"maharani-photo-credits.html","robots.txt","sitemap.xml","android-update-check.js","android-updates.json","bite-deploy-version.json"}

def sha256(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def inventory(root):
    result={}
    for p in sorted(root.rglob("*")):
        assert not p.is_symlink(),"Symbolic link in public tree"
        if p.is_file():
            result[p.relative_to(root).as_posix()]=sha256(p)
    return result

def local_path(url):
    return urlsplit(url).path.removeprefix("./")

class Resources(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.urls=[]
    def handle_starttag(self,tag,attrs):
        a=dict(attrs)
        url=a.get("src") if tag=="script" else a.get("href") if tag=="link" and "stylesheet" in a.get("rel","").lower().split() else None
        if not url:
            return
        u=urlsplit(url)
        if u.scheme or u.netloc or url.startswith("//"):
            return
        self.urls.append(url)

def namespace(sha):
    assert SHA.fullmatch(sha)
    return PREFIX+"/"+sha+"/"

def checked_site(path,sha):
    assert SHA.fullmatch(sha)
    root=path.resolve(strict=True)
    assert json.loads((root/"bite-deploy-version.json").read_text())=={"sha":sha}
    assert all((root/x).is_file() for x in ENTRIES)
    assert all(p.name in ROOT_PUBLIC or p.name=="assets" for p in root.iterdir()),"Unexpected public root entry"
    assert (root/"assets").is_dir() and not (root/PREFIX).exists()
    inventory(root)
    return root

def pin_html(text,sha,root):
    prefix=namespace(sha)
    replacements=[]
    def pin(m):
        path=local_path(m.group("url"))
        assert not any(x==".." for x in PurePosixPath(path).parts)
        assert (root/path).is_file(),"Unresolved local script/style: "+path
        url=m.group("url").removeprefix("./")
        new="./"+prefix+url
        replacements.append({"original":m.group("url"),"pinned":new})
        return m.group("quote")+new+m.group("quote")
    new=LOCAL_LITERAL.sub(pin,text)
    parsed=Resources()
    parsed.feed(new)
    for url in parsed.urls:
        path=local_path(url)
        assert path.startswith(prefix),"Unpinned local executable/style: "+path
        assert (root/path[len(prefix):]).is_file(),"Missing pinned resource: "+path
    assert not LOCAL_LITERAL.search(new),"Residual local mutable executable/style literal"
    return new,replacements

def build_pair(candidate,fallback,out,candidate_sha,fallback_sha):
    assert candidate_sha!=fallback_sha
    sources={candidate_sha:checked_site(candidate,candidate_sha),fallback_sha:checked_site(fallback,fallback_sha)}
    out=out.resolve()
    assert not out.exists(),"Use a fresh output directory"
    assert all(out!=s and out not in s.parents and s not in out.parents for s in sources.values())
    out.mkdir(parents=True)
    immutable={}
    for sha,source in sources.items():
        entries={"assets/"+name:digest for name,digest in inventory(source/"assets").items()}
        if (source/"android-update-check.js").is_file():
            entries["android-update-check.js"]=sha256(source/"android-update-check.js")
        immutable[sha]=entries
    report={"candidate":candidate_sha,"comparison_fallback":fallback_sha,"release_authorized":False,"namespaces":immutable,"artifacts":{}}
    for role,active in (("candidate",candidate_sha),("fallback",fallback_sha)):
        site=out/role
        original=sources[active]
        shutil.copytree(original,site)
        page_refs={}
        for page in sorted(site.glob("*.html")):
            patched,refs=pin_html(page.read_text(encoding="utf-8"),active,original)
            page.write_text(patched,encoding="utf-8")
            page_refs[page.name]=refs
        for sha,source in sources.items():
            target=site/namespace(sha)
            target.mkdir(parents=True)
            shutil.copytree(source/"assets",target/"assets")
            if (source/"android-update-check.js").is_file():
                shutil.copy2(source/"android-update-check.js",target/"android-update-check.js")
            assert inventory(target)==immutable[sha],"Immutable namespace differs from reviewed public source"
        assert json.loads((site/"bite-deploy-version.json").read_text())=={"sha":active}
        # Stable navigation, provider return paths, Auth origins and the original
        # unversioned assets remain untouched. Only quoted JS/CSS paths in HTML
        # are rewritten. Existing pre-namespace pages are not retroactively pinned.
        for path,digest in inventory(original).items():
            if not path.endswith(".html"):
                assert sha256(site/path)==digest,"Unexpected root file mutation: "+path
        report["artifacts"][role]={"active_sha":active,"page_refs":page_refs,"files":inventory(site)}
    (out/"pair-manifest.json").write_text(json.dumps(report,indent=2,sort_keys=True)+"\n")
    print("P141_RELEASE_PAIR_PACKAGED",len(immutable[candidate_sha]),len(immutable[fallback_sha]),flush=True)
    return report

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("--candidate",type=Path,required=True)
    p.add_argument("--fallback",type=Path,required=True)
    p.add_argument("--candidate-sha",required=True)
    p.add_argument("--fallback-sha",required=True)
    p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    build_pair(a.candidate,a.fallback,a.out,a.candidate_sha,a.fallback_sha)

if __name__=="__main__":
    main()
