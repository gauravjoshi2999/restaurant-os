"""Build from the reviewed #516 archive. Preserve previous assets for open tabs."""
import json, re, sys
from hashlib import sha256
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from build_owner_professional import integrity, substitute, DESK, CSS
from check_owner_release_assets import verify_mapping

BASE = '4279b17b81dcaae3a98c9034db317fa1144bc92ec447a189b4a48b50ddb01171'
ROOT = Path(__file__).resolve().parents[1]
PREVIOUS = '3a265a1981645fd61dd1569f137ed042e71f2a07'


def build(base, revision, output):
    if not re.fullmatch('[0-9a-f]{40}', revision) or sha256(Path(base).read_bytes()).hexdigest() != BASE:
        raise ValueError('Expected Main #516 and a full revision')
    with ZipFile(base) as z:
        files = {k: z.read(k) for k in z.namelist()}
    page = files[DESK+'index.html'].decode()
    prefix = '__bite_release/'+revision+'/assets/'
    if any(k.startswith(DESK+prefix) for k in files):
        raise ValueError('Cannot overwrite an immutable release')
    for name in ['owner-pro-'+item+'.js' for item in ('core','settings','hotel','restaurant','operations')]+list(CSS)+['owner-pro-mewar.svg']:
        body = (ROOT/'assets'/name).read_bytes()
        if name.endswith('.js'):
            old, = re.findall(r'src="[.]/([^"]*/assets/'+re.escape(name)+r')"',page)
            page = substitute(page, 'src="./'+old+'" integrity="'+integrity(files[DESK+old])+'"',
                              'src="./'+prefix+name+'" integrity="'+integrity(body)+'"')
        files[DESK+prefix+name] = body
        files[DESK+'assets/'+name] = body
    page = substitute(page,'name="bite-deploy-sha" content="'+PREVIOUS+'"','name="bite-deploy-sha" content="'+revision+'"')
    files[DESK+'index.html'] = page.encode()
    files[DESK+'bite-deploy-version.json'] = json.dumps({'sha':revision}).encode()
    version = json.loads(files['owner-entry/version.json'])
    version['dashboard'] = revision
    files['owner-entry/version.json'] = json.dumps(version,sort_keys=True).encode()
    # Keep the old QR handler and all historical release paths for currently open sessions.
    guest = (ROOT/'room-guest.html').read_text()
    prior = files[DESK+'room-guest.html'].decode()
    guest = substitute(guest,'</head>','<meta name="bite-deploy-sha" content="'+revision+'"></head>')
    for name in ('room-qr-entry.js','customer-smart-room.js'):
        original, = re.findall(r'<script src="assets/'+re.escape(name)+r'[?][^"]+"></script>', guest)
        before, = re.findall(r'<script src="[.]/__bite_release/[a-f0-9]{40}/assets/'+re.escape(name)+r'"[^>]*></script>',prior)
        replacement = before
        if name == 'customer-smart-room.js':
            data = (ROOT/'assets'/name).read_bytes()
            files[DESK+prefix+name] = files[DESK+'assets/'+name] = data
            replacement = '<script src="./'+prefix+name+'" integrity="'+integrity(data)+'" data-bite-sri="1"></script>'
        guest = substitute(guest,original,replacement)
    files[DESK+'room-guest.html'] = guest.encode()
    arrival = (ROOT/'assets/bite-arrival.js').read_bytes()
    files[DESK+'assets/bite-arrival.js'] = files[DESK+prefix+'bite-arrival.js'] = arrival
    entry = DESK+'assets/bite-arrival.html'
    files[entry] = substitute(files[entry].decode(),'<script src="bite-arrival.js"></script>',
        '<script src="../'+prefix+'bite-arrival.js" integrity="'+integrity(arrival)+'"></script>').encode()
    if ('integrity="'+integrity(files[DESK+prefix+'bite-arrival.js'])+'"') not in files[entry].decode():
        raise ValueError('Arrival integrity mismatch')
    for name in ["index.html",'start.html',DESK+'index.html',DESK+'room-guest.html',DESK+'customer.html']:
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
