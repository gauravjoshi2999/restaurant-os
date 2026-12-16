"""Read-only Pages identity check for the scoped listing pair.
No provider session, authentication, delivery, mutation or deployment.
Default behavior rejects the hosting probe. Observation mode can record
that specific known blocker without claiming a live release.
"""
import argparse
from hashlib import sha256
from html.parser import HTMLParser
import json
from pathlib import Path
import re
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request
from zipfile import ZipFile

origin='https://biteos.pages.dev'
base='/restaurant-os/'
version=base+'bite-deploy-version.json'
pair={
 'candidate':('67e72a458829befada37f84db5444a052d9d67b9',
              '588faf2bc016d27b98acaf059d746de0c4354cc31e4c5800330359bf654b8ba3'),
 'fallback':('a13f92ed0f12d00485b5a3785b6521176ea01227',
             '3f92ff059d6abd7d878d5704044672d0590bd49536b38dd0824a8ccd355dce6e')
}
probe='1b2c78ccea7a636fd75b77b0066cce6b696094e43a562952b7398f23c49925fa'

def check(ok,label):
    if not ok:
        raise ValueError(label)

class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs):
        return None

def safe_target(path):
    # Only the two pinned release namespaces can have a version query.
    normal = path in (base, base+'customer', version)
    script = any(re.fullmatch(re.escape(base+'__bite_release/'+rev+'/assets/public-presence.js')
                              + r'(?:\?v=[A-Za-z0-9_-]{1,128})?', path)
                 for rev, _ in pair.values())
    check(normal or script, 'Unexpected path')
    return path


class Scripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = []

    def handle_starttag(self, tag, attrs):
        check(tag != 'base', 'Unexpected HTML base')
        if tag == 'script':
            for key, value in attrs:
                if key == 'src' and value and 'public-presence.js' in value:
                    self.urls.append(value)


def browser_target(index, revision):
    parser = Scripts()
    parser.feed(index.decode('utf-8'))
    parser.close()
    check(len(parser.urls) == 1, 'Expected one listing controller')
    src = parser.urls[0]
    check(src.startswith('./__bite_release/'+revision+'/assets/public-presence.js?v='),
          'Unexpected listing script source')
    return safe_target(base+src[2:])


def get(path):
    safe_target(path)
    req=Request(origin+path,headers={'User-Agent':'BITE-H01-HostingVerifier/1.0',
                'Cache-Control':'no-cache','Accept-Encoding':'identity'})
    with build_opener(NoRedirect).open(req,timeout=12) as r:
        check(r.geturl()==origin+path and r.status==200,'HTTP status or destination')
        raw=r.read(8*1024**2+1)
        check(len(raw)<=8*1024**2,'Excess response')
        return raw,r.headers.get_content_type()

def archive(folder, role):
    revision, digest = pair[role]
    file = folder/(role+'-listing-REVIEW-ONLY.zip')
    check(sha256(file.read_bytes()).hexdigest() == digest, 'Unrecognized review input')
    with ZipFile(file) as z:
        marker = z.read(version[1:])
        check(json.loads(marker) == {'sha': revision}, 'Version mismatch')
        index = z.read(base[1:]+'index.html')
        target = browser_target(index, revision)
        data = {version: marker, base: index, base+'customer': z.read(base[1:]+'customer.html')}
        for sha, _ in pair.values():
            path = base+'__bite_release/'+sha+'/assets/public-presence.js'
            data[path] = z.read(path[1:])
        return target, data


def expected(folder, role):
    # A cached index can belong to either side of a rollout. Only use URLs
    # from digest-pinned archives, never follow a URL found in a live response.
    copies = {name: archive(folder, name) for name in pair}
    result = copies[role][1]
    for target, data in copies.values():
        bare = urlsplit(target).path
        check(result[bare] == data[bare], 'Paired script mismatch')
        result[target] = data[bare]
    return result


def verify(fetch,folder,role):
    raw,mime=fetch(version)
    if sha256(raw).hexdigest()==probe:
        return 'HOSTING_PROBE_ONLY'
    check(mime=='application/json','Missing JSON release marker')
    wanted=expected(folder,role)
    check(raw==wanted[version],'Incorrect release identity')
    for path,data in wanted.items():
        if path==version:
            continue
        actual,mime=fetch(path)
        check(mime in (('text/javascript','application/javascript') if urlsplit(path).path.endswith('.js')
                     else ('text/html',)), 'Wrong content type '+path)
        check(actual==data,'Mixed release '+path)
    check(fetch(version)==(raw,'application/json'),'Version changed during readback')
    return 'STATIC_IDENTITY_MATCH'

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('folder',type=Path)
    p.add_argument('--expect',choices=tuple(pair),required=True)
    p.add_argument('--observe-only',action='store_true')
    args=p.parse_args()
    result=verify(get,args.folder,args.expect)
    print('P141_PAGES_READBACK',json.dumps(dict(result=result,expected=args.expect,
        release_authorized=False,hosted_rollback_accepted=False,app_acceptance=False)))
    if result!='STATIC_IDENTITY_MATCH':
        if not args.observe_only:
            raise SystemExit(2)
        print('::warning::Pages still serves the hosting probe. Production is blocked.')
if __name__=='__main__':
    main()
