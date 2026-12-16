"""Build deterministic synthetic-only Cloudflare Pages upload probes; never deploy."""
import argparse
import hashlib
import json
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo


def digest(data):
    return hashlib.sha256(data).hexdigest()


def probe_asset(label):
    return (f"document.documentElement.dataset.release='{label}';\n"
            "const out=document.getElementById('result');\n"
            "const route=location.pathname.endsWith('/room-guest.html')||location.pathname.endsWith('/room-guest');\n"
            "const q=new URLSearchParams(location.search);\n"
            "const h=new URLSearchParams(location.hash.slice(1));\n"
            "const ok=route&&q.size===1&&q.get('probe')==='synthetic'&&h.size===1&&h.get('room-entry')==='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';\n"
            "if(out)out.textContent='Release '+document.documentElement.dataset.release+' | Path: '+location.pathname+' | '+(route?(ok?'SYNTHETIC QR PASS':'Open the synthetic QR test link'):'Hosting probe ready');\n").encode()


ASSETS={label:probe_asset(label) for label in ('A','B')}
PATHS={label:'restaurant-os/__bite_release/'+digest(data)[:40]+'/assets/probe.js' for label,data in ASSETS.items()}
QR='/restaurant-os/room-guest.html?probe=synthetic#room-entry=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'


def page(label,title):
    return ('<!doctype html><html lang="en"><head><meta charset="utf-8">'
            '<meta name="viewport" content="width=device-width,initial-scale=1">'
            '<meta name="robots" content="noindex,nofollow">'
            f'<title>{title}</title></head><body><main><h1>BITE H01 - hosting test {label}</h1>'
            '<p>Synthetic hosting test only. Not the BITE application. No login, guest data, payments or backend connection.</p>'
            f'<p id="result">Loading local test asset...</p><p><a href="{QR}">Run synthetic QR path test</a></p>'
            f'<p><a href="/restaurant-os/h01-probe-version.json">Version marker</a></p>'
            f'</main><script src="/{PATHS[label]}" defer></script></body></html>\n').encode()


def build(label):
    headers=('/*\n'
             '  X-Robots-Tag: noindex, nofollow\n'
             '  Cache-Control: no-store\n'
             '  Referrer-Policy: no-referrer\n'
             '  X-Content-Type-Options: nosniff\n'
             "  Content-Security-Policy: default-src 'none'; script-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'\n")
    for path in PATHS.values():
        headers+=f'/{path}\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n'
    files={'_headers':headers.encode(), 'robots.txt':b'User-agent: *\nDisallow: /\n',
           '404.html':b'<!doctype html><title>H01 - not found</title><h1>Synthetic route not found</h1>\n'}
    for path in ('index.html','restaurant-os/index.html','restaurant-os/room-guest.html','restaurant-os/customer.html'):
        files[path]=page(label,'BITE synthetic H01 probe')
    for k,path in PATHS.items():
        files[path]=ASSETS[k]
    files['restaurant-os/assets/legacy-probe.js']=b'/* Synthetic legacy alias: identical in A and B. */\n'
    files['restaurant-os/h01-probe-version.json']=(json.dumps({'probe':'BITE-H01-synthetic-only','active':label,'release_authorized':False,'asset_paths':PATHS,'asset_sha256':{k:digest(v) for k,v in ASSETS.items()}},sort_keys=True)+'\n').encode()
    assert len(files)==11
    assert all(b'http://' not in v and b'https://' not in v for v in files.values())
    return files


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--out',type=Path,required=True)
    out=p.parse_args().out
    out.mkdir(parents=True,exist_ok=True)
    report={'scope':'synthetic static hosting probe only; no deployment or provider acceptance','release_authorized':False,'versions':{}}
    for label in ('A','B'):
        files=build(label)
        target=out/f'BITE-H01-Hosting-Probe-{label}.zip'
        with ZipFile(target,'w') as z:
            for path,data in sorted(files.items()):
                info=ZipInfo(path,date_time=(2026,12,10,0,0,0))
                info.compress_type=ZIP_DEFLATED
                info.external_attr=0o100644<<16
                z.writestr(info,data)
        with ZipFile(target) as z:
            assert z.testzip() is None and set(z.namelist())==set(files)
            assert all(z.read(k)==v for k,v in files.items())
        report['versions'][label]={'archive_sha256':digest(target.read_bytes()),'archive_bytes':target.stat().st_size,'files':{k:digest(v) for k,v in sorted(files.items())}}
    (out/'BITE-H01-Probe-Manifest.json').write_text(json.dumps(report,indent=2,sort_keys=True)+'\n')
    print(json.dumps(report,indent=2))


if __name__=='__main__':
    main()
