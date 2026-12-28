"""Overlay the Owner application on the reviewed #501 release. No hosting API calls."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from hashlib import sha256, sha384
from base64 import b64encode
import sys, json, re
from check_owner_release_assets import verify_mapping

ROOT = Path(__file__).resolve().parents[1]
BASE = '98ee6141c1bbc7c5ae1a959fe65624c67eee16795f48f4ec0dea54ef5123d2d0'
PREVIOUS = '171db8b45bad91ed98f8343a2753164ee221b3b2'
DESK = 'restaurant-os/'
JS = ('core', 'hotel', 'restaurant', 'operations', 'settings', 'shell')
CSS = ('owner-pro.css','owner-pro-hotel.css','owner-pro-restaurant.css','owner-pro-operations.css')


def integrity(data):
    return 'sha384-' + b64encode(sha384(data).digest()).decode()


def substitute(page, before, after):
    if page.count(before) != 1:
        raise ValueError('Missing or ambiguous release input')
    return page.replace(before, after)


def retain_services(page):
    # No redirect at the edge for /customer. A fragment is not sent to the server.
    # Preserve issued guest bills, room QR, scoped receipt links and existing callbacks.
    start = page.index('<script>')
    end = page.index('</script>', start) + len('</script>')
    gate = (ROOT / 'website/owner-entry/service-entry.js').read_text()
    page = page[:start] + '<meta name="robots" content="noindex,nofollow"><script>'+gate+'</script>' + page[end:]
    page = re.sub(r'<link rel="canonical"[^>]*>|<meta (?:name="description"|property="og:[^"]+")[^>]*>', '', page)
    page = re.sub(r'<title>.*?</title>', '<title>Bite | Guest service</title>', page, count=1)
    page = re.sub(r'<a [^>]*(?:href="/stays"|data-place="(?:food|stays)")[^>]*>[^<]*</a>', '', page)
    return substitute(page, '</head>', '''<style>
    #bitePlaces,#bitePages,#biteStaySlot,#biteStayOff,[data-place="stays"],[data-place="food"],a[href="/stays"]{display:none!important}
    html:not(.bite-direct-order) :is(#homeView,#restaurantResults,#searchInput,#searchBtn,.home-categories,.bp-footer){display:none!important}
    html.bite-exit body{display:none!important}
    </style></head>''')


def assemble(base, revision):
    if not re.fullmatch('[a-f0-9]{40}',revision) or revision == PREVIOUS:
        raise ValueError('Supply the new full revision')
    if sha256(Path(base).read_bytes()).hexdigest() != BASE:
        raise ValueError('Expected the unchanged 715-file #501 release')
    with ZipFile(base) as old:
        files = {name:old.read(name) for name in old.namelist()}
    folder = '__bite_release/'+revision+'/assets/'
    page = files[DESK+'index.html'].decode()
    page = substitute(page, 'name="bite-deploy-sha" content="'+PREVIOUS+'"', 'name="bite-deploy-sha" content="'+revision+'"')
    for module in JS:
        name = 'owner-pro-'+module+'.js'
        original, = re.findall(r'src="[.]/([^"]*/assets/'+re.escape(name)+r'(?:[?][^"]*)?)"',page)
        body = (ROOT/'assets'/name).read_bytes()
        old = files[DESK+original.split('?')[0]]
        page = substitute(page,'src="./'+original+'" integrity="'+integrity(old)+'"',
                          'src="./'+folder+name+'" integrity="'+integrity(body)+'"')
        files[DESK+folder+name] = files[DESK+'assets/'+name] = body
    for name in CSS:
        body = (ROOT/'assets'/name).read_bytes()
        if not body.strip():
            raise ValueError('Empty stylesheet')
        files[DESK+folder+name] = files[DESK+'assets/'+name] = body
    files[DESK+'index.html'] = page.encode()
    # Retain all earlier immutable JS/CSS and their hashes for open tabs.
    for path, raw in list(files.items()):
        if path.startswith(DESK) and path.endswith('.html'):
            files[path] = re.sub(rb'(name="bite-(?:customer-build|deploy-sha)" content=")'+PREVIOUS.encode()+rb'"',
                                 lambda m: m[1]+revision.encode()+b'"',raw)
    name = 'owner-entry/app.js'
    new = (ROOT/'website'/name).read_bytes()
    files['index.html'] = substitute(files['index.html'].decode(),integrity(files[name]),integrity(new)).encode()
    files[name] = new
    files[DESK+'customer.html'] = retain_services(files[DESK+'customer.html'].decode()).encode()
    files[DESK+'sitemap.xml'] = files['sitemap.xml']
    files['_redirects'] = b'/food / 302\n/food/ / 302\n/stay / 302\n/stay/ / 302\n' + files['_redirects']
    files['owner-entry/version.json'] = json.dumps({'entry':revision,'dashboard':revision},sort_keys=True).encode()
    files[DESK+'bite-deploy-version.json'] = json.dumps({'sha':revision}).encode()
    for path in ('index.html','start.html',DESK+'index.html',DESK+'room-guest.html',DESK+'customer.html'):
        for tag in re.findall(r'<(?:script|link)\b[^>]*>', files[path].decode()):
            urls = re.findall(r'(?:href|src)="([^"]+)"',tag)
            if not urls or ':' in urls[0] or not ('integrity=' in tag or tag.startswith('<script')): continue
            target = urls[0].split('?')[0]
            key = target.lstrip('/') if target.startswith('/') else str(Path(path).parent/target)
            if key not in files or ('integrity="'+integrity(files[key])+'"') not in tag:
                raise ValueError('Integrity check failed for '+key)
    verify_mapping(files)
    return files


def build(base,revision,destination):
    files = assemble(base,revision)
    with ZipFile(destination,'x') as out:
        for name,body in sorted(files.items()):
            out.writestr(ZipInfo(name,(2026,12,21,0,0,0)),body,compress_type=ZIP_DEFLATED)
    print(revision,len(files),sha256(Path(destination).read_bytes()).hexdigest())


if __name__ == '__main__':
    build(*sys.argv[1:])
