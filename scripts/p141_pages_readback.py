"""Read-only Pages identity check for the scoped listing pair.
No provider session, authentication, delivery, mutation or deployment.
A hosting probe always fails the identity gate, including observation mode.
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

shell_revisions = {
    'candidate': '984bcbd0d9da54634c1602f9102077852279ef54',
    'fallback': '5aee76fde8a67c40cd45c6c30311d4ae5bb15650',
}
controllers = ('public-presence.js', 'owner-pro-settings.js', 'super-admin-workspace.js')


def controller_paths(role):
    for name in controllers:
        rev = pair[role][0] if name == controllers[0] else shell_revisions[role]
        yield base+'__bite_release/'+rev+'/assets/'+name


def safe_target(path):
    # Only the six reviewed controller paths can have a version query.
    normal = path in (base, base+'customer', version)
    script = any(re.fullmatch(re.escape(target)
                              + r'(?:\?v=[A-Za-z0-9_-]{1,128})?', path)
                 for role in pair for target in controller_paths(role))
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
                if key == 'src' and value and any(name in value for name in controllers):
                    self.urls.append(value)


def browser_targets(index, role):
    parser = Scripts()
    parser.feed(index.decode('utf-8'))
    parser.close()
    check(len(parser.urls) == len(controllers), 'Unexpected controller count')
    targets = []
    for path in controller_paths(role):
        prefix = './'+path[len(base):]+'?v='
        matches = [src for src in parser.urls if src.startswith(prefix) and len(src)>len(prefix)]
        check(len(matches)==1, 'Missing or duplicate script '+path)
        targets.append(safe_target(base+matches[0][2:]))
    return targets


def get(path, *, revalidate=False):
    safe_target(path)
    headers = {'User-Agent':'BITE-H01-HostingVerifier/1.0','Accept-Encoding':'identity'}
    if revalidate:
        headers['Cache-Control']='no-cache'
    req=Request(origin+path,headers=headers)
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
        target = browser_targets(index, role)[0]
        data = {version: marker, base: index, base+'customer': z.read(base[1:]+'customer.html')}
        # Resolve internal static rewrites from the pinned ZIP only. Network
        # requests still go to the original browser URL, query included.
        routes = {}
        for line in z.read('_redirects').decode().splitlines():
            fields = line.split()
            if len(fields)==3 and fields[2]=='200':
                check(fields[0] not in routes, 'Duplicate rewrite')
                routes[fields[0]] = fields[1]
        for name in pair:
            for path in controller_paths(name):
                location = routes.get(path, path)
                check(location.startswith(base+'__bite_release/') and
                      location.endswith('/assets/'+path.rsplit('/',1)[1]), 'Unexpected rewrite')
                data[path] = z.read(location[1:])
        return target, data


def expected(folder, role):
    # A cached index can belong to either side of a rollout. Only use URLs
    # from digest-pinned archives, never follow a URL found in a live response.
    copies = {name: archive(folder, name) for name in pair}
    result = copies[role][1]
    for name, (_, data) in copies.items():
        for target in browser_targets(data[base], name):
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
    # Observe the ordinary cache path first. Forced revalidation can hide
    # the stale bytes a browser would have received on its initial load.
    result=verify(get,args.folder,args.expect)
    if result=='STATIC_IDENTITY_MATCH':
        result=verify(lambda path: get(path,revalidate=True),args.folder,args.expect)
    print('P141_PAGES_READBACK',json.dumps(dict(result=result,expected=args.expect,
        release_authorized=False,hosted_rollback_accepted=False,app_acceptance=False)))
    if result!='STATIC_IDENTITY_MATCH':
        if args.observe_only:
            print('::warning::Pages still serves the hosting probe. Production is blocked.')
        raise SystemExit(2)
if __name__=='__main__':
    main()
