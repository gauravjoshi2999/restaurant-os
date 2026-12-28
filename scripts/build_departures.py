"""Overlay only the scoped Owner modules and private Smart Room UI on verified Main #505."""
from pathlib import Path
from hashlib import sha256
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
import json, re, sys
from build_owner_professional import integrity, substitute, DESK, JS, CSS
from check_owner_release_assets import verify_mapping

ROOT = Path(__file__).resolve().parents[1]
BASE = '6525d62762eb9cf95eff4e73fdba7ba4b739168b3545db315255477493b41eca'
PREVIOUS = 'dd8a5030f6578544afef33f1d39b89a86a4b7eb2'
GUEST = '171db8b45bad91ed98f8343a2753164ee221b3b2'


def build(base, revision, output):
    if not re.fullmatch('[a-f0-9]{40}', revision) or revision == PREVIOUS:
        raise ValueError('New full revision required')
    if sha256(Path(base).read_bytes()).hexdigest() != BASE:
        raise ValueError('Expected verified #505 archive')
    with ZipFile(base) as old:
        files = {key:old.read(key) for key in old.namelist()}
    prefix = '__bite_release/'+revision+'/assets/'
    for name in ['owner-pro-'+item+'.js' for item in JS]+[*CSS, 'owner-pro-mewar.svg','customer-smart-room.js']:
        guest = name == 'customer-smart-room.js'
        old = '__bite_release/'+(GUEST if guest else PREVIOUS)+'/assets/'+name
        body = (ROOT/'assets'/name).read_bytes()
        if name not in ['owner-pro-hotel.js','owner-pro-hotel.css','customer-smart-room.js'] and body != files[DESK+old]:
            raise ValueError('Unexpected source drift '+name)
        if name.endswith('.js'):
            page = DESK+('room-guest.html' if guest else 'index.html')
            files[page] = substitute(files[page].decode(),'src="./'+old+'" integrity="'+integrity(files[DESK+old])+'"',
                'src="./'+prefix+name+'" integrity="'+integrity(body)+'"').encode()
        files[DESK+prefix+name] = files[DESK+'assets/'+name] = body
    for key in tuple(files):
        if key.startswith(DESK) and key.endswith('.html'):
            files[key]=re.sub(rb'(name="bite-(?:customer-build|deploy-sha)" content=")'+PREVIOUS.encode()+rb'"',
                              lambda m:m[1]+revision.encode()+b'"',files[key])
    files['owner-entry/version.json']=json.dumps({'entry':PREVIOUS,'dashboard':revision},sort_keys=True).encode()
    files[DESK+'bite-deploy-version.json']=json.dumps({'sha':revision}).encode()
    for name in ['index.html','start.html',DESK+'index.html',DESK+'room-guest.html',DESK+'customer.html']:
        for tag in re.findall(r'<(?:script|link)\b[^>]*>',files[name].decode()):
            urls=re.findall(r'(?:src|href)="([^"]+)"',tag)
            if not urls or ':' in urls[0] or not ('integrity=' in tag or tag.startswith('<script')): continue
            url=urls[0].split('?')[0]
            key=url[1:] if url.startswith('/') else str(Path(name).parent/url)
            if key not in files or ('integrity="'+integrity(files[key])+'"') not in tag:
                raise ValueError('SRI mismatch '+key)
    verify_mapping(files)
    with ZipFile(output,'x') as out:
        for key,body in sorted(files.items()):
            out.writestr(ZipInfo(key,(2026,12,21,0,0,0)),body,compress_type=ZIP_DEFLATED)
    print(revision,len(files),sha256(Path(output).read_bytes()).hexdigest())


if __name__=='__main__':
    build(*sys.argv[1:])
