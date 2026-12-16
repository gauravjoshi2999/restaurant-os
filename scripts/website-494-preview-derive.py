#!/usr/bin/env python3
"""Derive review-only #494 Cloudflare package from exact, already hosted #492 SRI baseline.
No production or network action. Only reviewed source delta + full SHA/asset bindings.
"""
import base64, hashlib, json, re, sys, zipfile
from pathlib import Path, PurePosixPath
from html.parser import HTMLParser
from urllib.parse import urlsplit,urljoin,unquote
OLD='04e4337a50f4f2b3f0a11d3a183851308b7e0857'
NEW='54a81cc677972f1d64ad1a0ecd72674b7b32a6f1'
BASE='e725827bb1a09e9dbc5da62d938ce873f9af77e1ca2e024ecce0773232b9ef02'
OLD_BLOB='9d1aa46094ec398ffcf3fac04e7d583f4c685996'
NEW_BLOB='89297aeb6e2b4e36cc2029d0823ff949b08f836a'
OLD_PIN='owner-pro-core.js?v=20261204-checkin-receipts1'
NEW_PIN='owner-pro-core.js?v=20261216-workspace-retry1'
def sha(b):return hashlib.sha256(b).hexdigest()
def blob(b):return hashlib.sha1(('blob %d\0'%len(b)).encode()+b).hexdigest()
def sri(b):return 'sha384-'+base64.b64encode(hashlib.sha384(b).digest()).decode()
class Parser(HTMLParser):
 def __init__(self,text):
  super().__init__(convert_charrefs=False);self.scripts=[];self.feed(text)
 def handle_starttag(self,tag,attrs):
  a=dict(attrs)
  if tag=='script' and 'src' in a:self.scripts.append(a)
def main(input_zip,core_file,output_zip,report_json):
 raw=Path(input_zip).read_bytes()
 assert sha(raw)==BASE,'wrong locked baseline'
 replacement=Path(core_file).read_bytes()
 assert blob(replacement)==NEW_BLOB,'wrong exact new source blob'
 with zipfile.ZipFile(input_zip) as z:
  names=z.namelist()
  assert len(names)==len(set(names))==682
  assert all(not PurePosixPath(n).is_absolute() and '..' not in PurePosixPath(n).parts for n in names)
  original={n:z.read(n) for n in names}
 old_core=['restaurant-os/assets/owner-pro-core.js',f'restaurant-os/__bite_release/{OLD}/assets/owner-pro-core.js']
 assert all(blob(original[p])==OLD_BLOB for p in old_core)
 assert original[old_core[0]]==original[old_core[1]]
 old_hash=sri(original[old_core[0]]);new_hash=sri(replacement)
 transformed={};changes=[]
 for n,b in original.items():
  target=n.replace(OLD,NEW)
  if n in old_core:
   value=replacement
  elif n=='_redirects':
   value=b.replace(OLD.encode(),NEW.encode())
  elif n=='restaurant-os/bite-deploy-version.json':
   assert json.loads(b)=={'sha':OLD}
   value=b.replace(OLD.encode(),NEW.encode())
  elif n.endswith('.html') and OLD.encode() in b and n.startswith('restaurant-os/'):
   text=b.decode();value=text.replace(OLD,NEW)
   if n=='restaurant-os/index.html':
    assert value.count(OLD_PIN)==1 and value.count(old_hash)==1
    value=value.replace(OLD_PIN,NEW_PIN).replace(old_hash,new_hash)
   value=value.encode()
  else:
   value=b
  if n.endswith('.html') and value!=b:
   restored=value.decode().replace(NEW,OLD)
   if n=='restaurant-os/index.html':restored=restored.replace(NEW_PIN,OLD_PIN).replace(new_hash,old_hash)
   assert restored.encode()==b,'unexpected HTML change '+n
  assert target not in transformed
  transformed[target]=value
  if b!=value:changes.append(n)
 expected={'_redirects','restaurant-os/index.html','restaurant-os/customer.html','restaurant-os/menu-qr.html','restaurant-os/menu-qr-card.html','restaurant-os/contact.html','restaurant-os/owner-feedback.html','restaurant-os/delivery.html','restaurant-os/bite-deploy-version.json',*old_core}
 assert set(changes)==expected,(set(changes),expected)
 assert transformed['_headers']==original['_headers']
 assert len(transformed)==682
 assert transformed['_redirects'].decode().splitlines()[0]=='/ /restaurant-os/customer 302'
 for n in transformed:
  assert OLD not in n
  assert not any(x in n for x in ['supabase/','.github/','scripts/','/qa/'])
 redirects={}
 for ln in transformed['_redirects'].decode().splitlines():
  a,b,c=ln.split()
  if c=='200':
   a=a.lstrip('/');b=b.lstrip('/')
   assert a not in redirects and b in transformed and a not in transformed
   redirects[a]=b
 pages={}
 for path,expected_count in [('restaurant-os/index.html',75),('restaurant-os/customer.html',31),('restaurant-os/menu-qr.html',2),('restaurant-os/menu-qr-card.html',1)]:
  records=[];data=transformed[path].decode();old_data=original[path].decode()
  for tag in Parser(data).scripts:
   src=tag['src'];url=urlsplit(src)
   if url.scheme or url.netloc:continue
   real=unquote(urlsplit(urljoin('https://local.invalid/'+path,src)).path).lstrip('/')
   assert real.startswith(f'restaurant-os/__bite_release/{NEW}/'),real
   target=redirects.get(real,real)
   assert target in transformed and target.endswith('.js')
   assert tag.get('data-bite-sri')=='1'
   assert tag.get('integrity')==sri(transformed[target]),(path,src)
   records.append({'src':src,'sha384':tag['integrity'],'sha256':sha(transformed[target])})
  assert len(records)==expected_count
  assert 'id="bite-hosted-sri-attestation"' in data
  if path in ('restaurant-os/index.html','restaurant-os/customer.html'):
   meta='bite-deploy-sha' if path.endswith('index.html') else 'bite-customer-build'
   assert f'name="{meta}" content="{NEW}"' in data
  restored=data.replace(NEW,OLD)
  if path.endswith('index.html'):restored=restored.replace(NEW_PIN,OLD_PIN).replace(new_hash,old_hash)
  assert restored==old_data,'unexpected template change'
  pages[path]={'count':len(records),'ordered_tag_digest':sha(json.dumps([(x['src'],x['sha384']) for x in records],separators=(',',':'),ensure_ascii=False).encode()),'scripts':records}
 with zipfile.ZipFile(output_zip,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
  for n in sorted(transformed):z.writestr(n,transformed[n])
 with zipfile.ZipFile(output_zip) as z:
  assert set(z.namelist())==set(transformed)
  assert all(z.read(n)==b for n,b in transformed.items())
 result={'review_only':True,'release_authorized':False,'candidate':NEW,'baseline':OLD,'baseline_archive_sha256':BASE,'archive_sha256':sha(Path(output_zip).read_bytes()),'entry_count':682,'modified_content_entries':sorted(changes),'new_core_git_blob':NEW_BLOB,'new_core_sha256':sha(replacement),'new_core_sri':new_hash,'pages':pages}
 Path(report_json).write_text(json.dumps(result,indent=2)+'\n')
 print(json.dumps({k:v for k,v in result.items() if k!='pages'}))
 print('Declared local script integrity:',{p:x['count'] for p,x in pages.items()})
if __name__=='__main__':main(*sys.argv[1:])
