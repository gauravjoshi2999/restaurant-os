"""BITE hospitality release. Overlay only on the verified #504 archive."""
from pathlib import Path
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from hashlib import sha256
from build_owner_professional import integrity, substitute, DESK, JS, CSS
from check_owner_release_assets import verify_mapping
import re, sys, json

ROOT = Path(__file__).resolve().parents[1]
WEB = ROOT / 'website/hospitality'
BASE = '41b7ea7a1cf555f57f1c9fa9f793457fda90238a78da10603f89f09cab846a34'
PREVIOUS = '2aa063772bdb6a80590716e5d0399f3de804ea74'


def practice(source):
    """Reuse the existing #504 offline practice paths only, loaded on explicit demand."""
    def part(start, end):
        pos = source.index(start)
        return source[pos:source.index(end, pos)]
    module = '\n'.join([
        'const $=s=>document.querySelector(s);',
        part('const biteAliases=', 'const $='),
        part('const line=', 'function view('),
        part('let stage=', 'const solutions='),
        part('function openDemo(', "document.querySelectorAll('.try')"),
        source[source.index('function practicePOS('):],
        """export function start(mode){
          if(mode==='billing')return practicePOS();
          if(mode==='orders')return food();
          if(mode==='service')return hotel(false);
          if(mode==='checkin')return hotel(true);
          pick();
        }"""
    ]).replace("'#demo'", "'#practice-body'")
    if re.search(r'fetch[(]|supabase|localStorage|sessionStorage|https?:|XMLHttpRequest|sendBeacon',module,re.I):
        raise ValueError('Unexpected integration in practice module')
    return module.encode()


def build(base, revision, destination):
    if not re.fullmatch('[a-f0-9]{40}', revision) or revision==PREVIOUS:
        raise ValueError('New verified full commit required')
    if sha256(Path(base).read_bytes()).hexdigest()!=BASE:
        raise ValueError('Expected unchanged #504 Main archive')
    with ZipFile(base) as old:
        files = {key:old.read(key) for key in old.namelist()}
    if len(files)!=725:
        raise ValueError('Unexpected release size')
    prefix = '__bite_release/'+revision+'/assets/'
    desk = files[DESK+'index.html'].decode()
    for item in JS:
        name = 'owner-pro-'+item+'.js'
        before = '__bite_release/'+PREVIOUS+'/assets/'+name
        body = (ROOT/'assets'/name).read_bytes()
        desk = substitute(desk, 'src="./'+before+'" integrity="'+integrity(files[DESK+before])+'"',
                          'src="./'+prefix+name+'" integrity="'+integrity(body)+'"')
        files[DESK+prefix+name] = files[DESK+'assets/'+name] = body
    for name in (*CSS, 'owner-pro-mewar.svg'):
        body = (ROOT/'assets'/name).read_bytes()
        if not body or (name.endswith('.svg') and re.search(rb'<script|href="(?!#)| on\w+=',body,re.I)):
            raise ValueError('Unexpected asset '+name)
        files[DESK+prefix+name]=files[DESK+'assets/'+name]=body
    files[DESK+'index.html']=desk.encode()
    for key in tuple(files):
        if key.startswith(DESK) and key.endswith('.html'):
            files[key]=re.sub(rb'(name="bite-(?:customer-build|deploy-sha)" content=")'+PREVIOUS.encode()+rb'"',
                              lambda m:m[1]+revision.encode()+b'"',files[key])
    page=(WEB/'index.html').read_text()
    location='owner-entry/'+revision+'/'
    for name,tag in [('app.js','src'),('styles.css','href')]:
        data=(WEB/name).read_bytes()
        files[location+name]=data
        page=substitute(page,tag+'="'+name+'"',tag+'="/'+location+name+'" integrity="'+integrity(data)+'"')
    files[location+'practice.js']=practice(files['owner-entry/app.js'].decode())
    files[location+'hospitality.webp']=(WEB/'hospitality.webp').read_bytes()
    files['index.html']=page.encode()
    files['owner-entry/version.json']=json.dumps({'entry':revision,'dashboard':revision},sort_keys=True).encode()
    files[DESK+'bite-deploy-version.json']=json.dumps({'sha':revision}).encode()
    required=['href="/restaurant-os/"','href="/start"','href="/privacy"','href="/restaurant-os/contact"',
              'id="enquiry"','id="lead"','id="about"','id="setup"','id="practice-body"','form-action \'none\'']
    if any(x not in page for x in required) or re.search(r'href="[^"]*(?:/food|/stay|/customer)|DEMO PROPERTY|14,250|Room 205|design preview|noindex',page,re.I):
        raise ValueError('Public page contract failed')
    if not set(re.findall('href="#([^"]+)"',page)).issubset(set(re.findall('id="([^"]+)"',page))):
        raise ValueError('Broken anchor')
    for name in ['index.html','start.html',DESK+'index.html',DESK+'room-guest.html',DESK+'customer.html']:
        for tag in re.findall(r'<(?:script|link)\b[^>]*>',files[name].decode()):
            urls=re.findall(r'(?:src|href)="([^"]+)"',tag)
            if not urls or ':' in urls[0] or not ('integrity=' in tag or tag.startswith('<script')): continue
            url=urls[0].split('?')[0]
            key=url[1:] if url.startswith('/') else str(Path(name).parent/url)
            if key not in files or ('integrity="'+integrity(files[key])+'"') not in tag:
                raise ValueError('SRI mismatch '+key)
    verify_mapping(files)
    with ZipFile(destination,'x') as out:
        for key,body in sorted(files.items()):
            out.writestr(ZipInfo(key,(2026,12,21,0,0,0)),body,compress_type=ZIP_DEFLATED)
    print(revision,len(files),sha256(Path(destination).read_bytes()).hexdigest())


if __name__=='__main__':
    build(*sys.argv[1:])
