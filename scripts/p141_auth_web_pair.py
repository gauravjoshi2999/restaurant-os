"""P141 Auth-only web pair: exact offline packaging, never deployment."""
import argparse
import json
import re
from pathlib import Path
from zipfile import ZipFile

from h01_pages_dashboard_pair import BASE, require, sha, write_tree
from p141_release_pair import checked_site, inventory, pin_html

APP = 'restaurant-os/'
ORIGIN = 'https://biteos.pages.dev'
INPUT = {
    'candidate': ('984bcbd0d9da54634c1602f9102077852279ef54',
                  '5ab9565de2b4ade5aa86fb7d095ca2453c733b76',
                  '6e9c406a4770f56f4ded8b48b9dc66e8666bfd9694e3494967a3965e3764e067'),
    'fallback': ('991955695382f1a1c5ade376bd3dcc684ac47698',
                 'a27badf248b04f1912128ca380b37a25524b7dc6',
                 '6c9ddd5c68acbd691f5e3b854aefbd902dee6433e2f132692d014724cecf9619')
}
OVERLAY = 'docs/qa/p141-auth-compatible-pair-overlay-review.json'
FLAGS = dict(release_authorized=False, accepted_fallback=False,
             rollback_accepted=False, remote_deployment=False)
REVIEW = APP+'h01-release-review.json'
CHANGED = {APP+'index.html',APP+'customer.html',APP+'bite-deploy-version.json',REVIEW}

def read_prior(path, digest):
    require(sha(path.read_bytes()) == digest, 'Prior ZIP digest differs')
    with ZipFile(path) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)) == 703, 'Prior file inventory differs')
        require(all(re.fullmatch(r'[a-zA-Z0-9_./-]+',name) and
                    not {'', '.', '..'}.intersection(name.split('/')) for name in names), 'Invalid path')
        require(archive.testzip() is None, 'Prior ZIP CRC mismatch')
        return {name:archive.read(name) for name in names}

def read_routes(tree):
    lines = tree['_redirects'].decode('ascii').splitlines()
    require(lines.pop(0) == '/ /restaurant-os/customer 302', 'Root routing changed')
    require(len(lines) == 1327 and len(lines)+1 <= 2000, 'Prior rewrite count changed')
    routes = {}
    for line in lines:
        require(len(line)<=1000,'Rule exceeds limit')
        a,b,code = line.split()
        require(code=='200' and a.startswith('/'+BASE) and b.startswith('/'+BASE)
                and b[1:] in tree and a[1:] not in tree and a[1:] not in routes,
                'Invalid immutable asset rewrite')
        routes[a[1:]]=b[1:]
    return routes

def side(role, source, prior, overlay):
    old,new,digest=INPUT[role]
    old_tree=read_prior(prior/(role+'-refund-REVIEW-ONLY.zip'),digest)
    tree=old_tree.copy()
    routes=read_routes(old_tree)
    meta=json.loads(tree[REVIEW])
    require(meta['release_authorized'] is False and meta['source_sha']==old,'Wrong prior source')
    assets=meta['asset_source_sha']
    require(re.fullmatch('[a-f0-9]{40}',assets) is not None,'Invalid asset namespace')
    # A source revision is not an asset revision. Reuse old immutable namespaces
    # ONLY because the complete projected static inventory matches byte for byte.
    src=checked_site(source,new)
    files=inventory(src)
    static={k for k in files if k.startswith('assets/') or k=='android-update-check.js'}
    prefix=BASE+assets+'/'
    require(len(static)==335 and static=={k[len(prefix):] for k in set(tree)|set(routes)
                                           if k.startswith(prefix)},'Static set changed')
    for name in static:
        key=prefix+name
        require(sha(tree[routes.get(key,key)])==files[name],'Immutable asset mismatch '+name)
    root=set(files)-static
    require({APP+k for k in root}=={k for k in tree if k.startswith(APP) and
            k.count('/')==1 and k not in (REVIEW,APP+'android-update-check.js')},'Root entry drift')
    require(overlay['input'][role]['source']==old,'Overlay original source drift')
    for name in root:
        key=APP+name
        actual=(src/name).read_bytes()
        expected=tree[key]
        if name.endswith('.html'):
            actual=pin_html(actual.decode('utf-8'),assets,src)[0].encode('utf-8')
        if name in ('index.html','customer.html'):
            # These exact Auth replacements contain no asset links or callback changes.
            for before,after in overlay['replacements'][name]:
                before,after=before.encode('utf-8'),after.encode('utf-8')
                require(expected.count(before)==1,'Missing exact Auth anchor '+name)
                expected=expected.replace(before,after)
            stamp=('content="'+old+'"').encode()
            require(expected.count(stamp)==1,'Unexpected old HTML stamp')
            expected=expected.replace(stamp,('content="'+new+'"').encode())
        elif name=='bite-deploy-version.json':
            require(json.loads(expected)=={'sha':old} and json.loads(actual)=={'sha':new},
                    'Invalid version manifest')
            expected=actual
        require(actual==expected,'Unreviewed projected root change '+name)
        tree[key]=actual
    meta.update(FLAGS,source_sha=new,asset_source_sha=assets,
                scope='Auth-compatible P141 review only; no deployment or fallback approval.')
    tree[REVIEW]=(json.dumps(meta,sort_keys=True)+'\n').encode()
    require(set(tree)==set(old_tree) and {k for k in tree if tree[k]!=old_tree[k]}==CHANGED,
            'Unexpected changed archive paths')
    require(len(tree)<=1000 and max(map(len,tree.values()))<=25*1024**2,'Dashboard limits')
    require(tree['_redirects']==old_tree['_redirects'] and tree['_headers']==old_tree['_headers'],
            'Routing/headers changed')
    return tree,assets,len(routes)

def build(prior,candidate,fallback,out):
    require(__debug__,'Assertions must remain enabled')
    overlay=json.loads(Path(OVERLAY).read_text())
    require(overlay['review_only'] is True and overlay['release_authorized'] is False
            and overlay['preserved_web_artifact']==16692492695,'Wrong overlay')
    require({k:len(v) for k,v in overlay['replacements'].items()}=={'index.html':4,'customer.html':3},
            'Unexpected Auth delta')
    sides={k:side(k,src,prior,overlay) for k,src in [('candidate',candidate),('fallback',fallback)]}
    a,b=sides['candidate'][0],sides['fallback'][0]
    require(set(a)==set(b),'Paired inventory differs')
    require(all(a[k]==b[k] for k in a if k.startswith(BASE) or k in ('_redirects','_headers')),
            'Rollback immutable bytes differ')
    def normalize(role):
        tree,asset,_=sides[role]
        return tree[APP+'customer.html'].replace(INPUT[role][1].encode(),b'REVISION').replace(asset.encode(),b'ASSETS')
    require(normalize('candidate')==normalize('fallback'),'Paired customer behavior source differs')
    out.mkdir(exist_ok=False)
    report=dict(FLAGS, origin=ORIGIN, prior_artifact=16692492695, new_rules=0, packages={})
    for role,(tree,asset,rules) in sides.items():
        report['packages'][role]=dict(
            sha256=write_tree(out/(role+'-auth-REVIEW-ONLY.zip'),tree),
            source_sha=INPUT[role][1],asset_source_sha=asset,
            prior_zip_sha256=INPUT[role][2],files=len(tree),rewrites=rules,
            index_sha256=sha(tree[APP+'index.html']),customer_sha256=sha(tree[APP+'customer.html']),
            redirects_sha256=sha(tree['_redirects']),headers_sha256=sha(tree['_headers']))
    (out/'auth-web-pair.json').write_text(json.dumps(report,sort_keys=True,indent=2)+'\n')
    print('P141_AUTH_WEB_PAIR_READY',json.dumps(report,sort_keys=True),flush=True)

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    for arg in ('prior','candidate','fallback','out'):
        parser.add_argument(arg,type=Path)
    build(**vars(parser.parse_args()))
