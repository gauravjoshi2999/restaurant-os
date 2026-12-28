"""Update only the Smart Room capability check on the reviewed Owner 4.0 build."""
import json,re,sys
from pathlib import Path
from zipfile import ZipFile,ZipInfo,ZIP_DEFLATED
from hashlib import sha256
from build_owner_professional import DESK,integrity,substitute
from check_owner_release_assets import verify_mapping

BASE='6ea29c7141584b275b6bc429987500485540acd761a532392e9ded0f13ebcb9c'
PREVIOUS='c91d92727df8e6698b516cde4ade10831c7c00e6'
ROOT=Path(__file__).resolve().parents[1]


def build(base,revision,output):
    if not re.fullmatch('[a-f0-9]{40}',revision) or revision==PREVIOUS or sha256(Path(base).read_bytes()).hexdigest()!=BASE:
        raise ValueError('Expected #515 and the new full revision')
    with ZipFile(base) as z:
        files={k:z.read(k) for k in z.namelist()}
    asset='assets/owner-pro-hotel.js'
    path='__bite_release/'+PREVIOUS+'/'+asset
    script=(ROOT/asset).read_bytes()
    old=files[DESK+path]
    if substitute(old.decode(),'&&A.s.settings?.roomService!==false&&loadedScope','&&loadedScope').encode()!=script:
        raise ValueError('Unrelated change in hotel module')
    page=files[DESK+'index.html'].decode()
    page=substitute(page,'src="./'+path+'" integrity="'+integrity(old)+'"',
                    'src="./'+path.replace(PREVIOUS,revision)+'" integrity="'+integrity(script)+'"')
    page=substitute(page,'name="bite-deploy-sha" content="'+PREVIOUS+'"','name="bite-deploy-sha" content="'+revision+'"')
    files[DESK+'index.html']=page.encode()
    files[DESK+path.replace(PREVIOUS,revision)]=files[DESK+asset]=script
    files[DESK+'bite-deploy-version.json']=json.dumps({'sha':revision}).encode()
    version=json.loads(files['owner-entry/version.json'])
    version['dashboard']=revision
    files['owner-entry/version.json']=json.dumps(version,sort_keys=True).encode()
    verify_mapping(files)
    with ZipFile(output,'x') as out:
        for key,body in sorted(files.items()):
            out.writestr(ZipInfo(key,(2026,12,26,0,0,0)),body,compress_type=ZIP_DEFLATED)
    print(revision,len(files),sha256(Path(output).read_bytes()).hexdigest())


if __name__=='__main__':
    build(*sys.argv[1:])
