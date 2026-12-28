"""Build from the reviewed #514 archive. Preserve previous assets for open tabs."""
import json, re, sys
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from build_owner_professional import integrity, substitute, DESK, CSS
from check_owner_release_assets import verify_mapping

BASE = 'af3810a60c59965c24df0bf90618fd66ef9d080e7a0e4ac05735b21456aaa1a6'
ROOT = Path(__file__).resolve().parents[1]
PREVIOUS = '4b40af1d5351b634e3cd078a8c747b51494dd7c4'


def build(base, revision, output):
    if not re.fullmatch('[0-9a-f]{40}', revision) or sha256(Path(base).read_bytes()).hexdigest() != BASE:
        raise ValueError('Expected Main #514 and a full revision')
    with ZipFile(base) as z:
        files = {k: z.read(k) for k in z.namelist()}
    page = files[DESK+'index.html'].decode()
    prefix = '__bite_release/'+revision+'/assets/'
    if any(k.startswith(DESK+prefix) for k in files):
        raise ValueError('Cannot overwrite an immutable release')
    for name in ['owner-pro-'+item+'.js' for item in ('core','shell','hotel','restaurant')]+list(CSS)+['owner-pro-mewar.svg']:
        body = (ROOT/'assets'/name).read_bytes()
        if name.endswith('.js'):
            old, = re.findall(r'src="[.]/([^"]*/assets/'+re.escape(name)+r')"',page)
            page = substitute(page, 'src="./'+old+'" integrity="'+integrity(files[DESK+old])+'"',
                              'src="./'+prefix+name+'" integrity="'+integrity(body)+'"')
        if name not in ('owner-pro.css','owner-pro-hotel.js','owner-pro-shell.js','owner-pro-restaurant.js'):
            if files[DESK+'__bite_release/'+PREVIOUS+'/assets/'+name] != body:
                raise ValueError('Unrelated change '+name)
        files[DESK+prefix+name] = body
        files[DESK+'assets/'+name] = body
    page = substitute(page,'name="bite-deploy-sha" content="'+PREVIOUS+'"','name="bite-deploy-sha" content="'+revision+'"')
    files[DESK+'index.html'] = page.encode()
    files[DESK+'bite-deploy-version.json'] = json.dumps({'sha':revision}).encode()
    version = json.loads(files['owner-entry/version.json'])
    version['dashboard'] = revision
    files['owner-entry/version.json'] = json.dumps(version,sort_keys=True).encode()
    for name in ['index.html','start.html',DESK+'index.html',DESK+'room-guest.html',DESK+'customer.html']:
        for tag in re.findall(r'<(?:script|link)\b[^>]*>',files[name].decode()):
            urls = re.findall(r'(?:src|href)="([^"]+)"',tag)
            if not urls or ':' in urls[0] or not ('integrity=' in tag or tag.startswith('<script')):
                continue
            url = urls[0].split('?')[0]
            key = url[1:] if url.startswith('/') else str(Path(name).parent/url)
            if key not in files or ('integrity="'+integrity(files[key])+'"') not in tag:
                raise ValueError('SRI mismatch '+key)
    verify_mapping(files)
    with ZipFile(output,'x') as out:
        for name,body in sorted(files.items()):
            out.writestr(ZipInfo(name,(2026,12,26,0,0,0)),body,compress_type=ZIP_DEFLATED)
    print(revision,len(files),sha256(Path(output).read_bytes()).hexdigest())


if __name__=='__main__':
    build(*sys.argv[1:])
