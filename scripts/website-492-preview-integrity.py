#!/usr/bin/env python3
"""Add exact-byte SRI to existing review-only Cloudflare #492 archives.
No modifications to script bytes, routing, provider or database. No network.
Usage: python add-sri.py <existing preview zip> <output zip> <report json> <original release-manifest.json>
"""
import base64, hashlib, json, re, sys, zipfile
from pathlib import Path, PurePosixPath
from html.parser import HTMLParser
from urllib.parse import urlsplit, urljoin, unquote

ATTEST = """<script id="bite-hosted-sri-attestation">
(()=>{const loaded=new WeakSet(),failed=new WeakSet();
const eligible=s=>s instanceof HTMLScriptElement&&s.hasAttribute('data-bite-sri');
document.addEventListener('load',e=>{if(eligible(e.target)&&e.isTrusted)loaded.add(e.target)},true);
document.addEventListener('error',e=>{if(eligible(e.target)&&e.isTrusted)failed.add(e.target)},true);
window.addEventListener('load',()=>{const scripts=[...document.querySelectorAll('script[data-bite-sri]')];
let ok=0,error=0;for(const s of scripts){if(failed.has(s))error++;else if(loaded.has(s)&&s.integrity)ok++;}
const root=document.documentElement;root.dataset.biteSriExpected=String(scripts.length);root.dataset.biteSriLoaded=String(ok);root.dataset.biteSriFailed=String(error);root.dataset.biteSriResult=scripts.length>0&&ok===scripts.length&&error===0?'pass':'fail';
},{once:true});})();
</script>"""
EXPECTED_ZIPS={
 'd286e234d6d3656e1e77ab431415058cb73afcb2bf0a30c4577f78728ddd0368':'04e4337a50f4f2b3f0a11d3a183851308b7e0857',
 '3c422abe5ff9303640eaa1e1f64650da2002c85fb2d493bd9b458a37a475741a':'b42dd2332d7aa6da32dbb072b005f4d3d135a69c',
}
class Parser(HTMLParser):
 def __init__(self,source):
  super().__init__(convert_charrefs=False);self.source=source;self.tags=[];self.head=None
  self.offsets=[0]
  for line in source.splitlines(keepends=True):self.offsets.append(self.offsets[-1]+len(line))
  self.feed(source)
 def handle_starttag(self,tag,attrs):
  raw=self.get_starttag_text();line,col=self.getpos();start=self.offsets[line-1]+col
  if tag=='head' and self.head is None:self.head=start+len(raw)
  if tag=='script' and dict(attrs).get('src'): self.tags.append((start,raw,dict(attrs)))
def digest(b):return 'sha384-'+base64.b64encode(hashlib.sha384(b).digest()).decode()
def modify(source,path,files,sha,rewrites,expected):
 parser=Parser(source); edits=[]; records=[]
 for start,raw,a in parser.tags:
  src=a['src'];u=urlsplit(src)
  if u.scheme or u.netloc: continue
  real=unquote(urlsplit(urljoin('https://local.invalid/'+path,src)).path).lstrip('/')
  if not real.startswith('restaurant-os/__bite_release/'+sha+'/'):
   raise RuntimeError(f'unpinned script {path}: {src}')
  target=rewrites.get(real,real)
  if target not in files:raise RuntimeError(f'missing script {real} => {target}')
  rel=real.split('/'+sha+'/',1)[1]
  assert hashlib.sha256(files[target]).hexdigest()==expected[rel],f'original locked byte mismatch {real}'
  if 'integrity' in a or 'data-bite-sri' in a:raise RuntimeError('existing local SRI unexpected')
  if not real.endswith('.js'):raise RuntimeError('local non-js script '+real)
  hashed=digest(files[target]);replacement=raw[:-1]+' integrity="'+hashed+'" data-bite-sri="1">'
  edits.append((start,start+len(raw),replacement));records.append({'src':src,'sha384':hashed,'archive_entry':target,'sha256':hashlib.sha256(files[target]).hexdigest()})
 if not records:return source,records
 if parser.head is None or any(start<parser.head for start,_,_ in edits):raise RuntimeError('attestation must run before first script')
 edits.append((parser.head,parser.head,'\n'+ATTEST+'\n'))
 for a,b,v in sorted(edits,reverse=True):source=source[:a]+v+source[b:]
 parsed=Parser(source);actual=[(x[2]['src'],x[2].get('integrity')) for x in parsed.tags if x[2].get('data-bite-sri')=='1']
 assert actual==[(r['src'],r['sha384']) for r in records]
 return source,records
def main(source,output,report,original_manifest):
 raw=Path(source).read_bytes();source_sha=hashlib.sha256(raw).hexdigest()
 sha=EXPECTED_ZIPS[source_sha]
 with zipfile.ZipFile(source) as z:
  names=z.namelist()
  assert len(names)==len(set(names))==682
  assert all(not PurePosixPath(n).is_absolute() and '..' not in PurePosixPath(n).parts for n in names)
  files={n:z.read(n) for n in names}
 expected=next(p['files'] for p in json.loads(Path(original_manifest).read_text())['packages'].values() if p['sha']==sha)
 rewrites={}
 for line in files['_redirects'].decode().splitlines():
  src,dst,code=line.split()
  if code=='200':
   a,b=src.lstrip('/'),dst.lstrip('/')
   assert a not in rewrites and b in files and a not in files
   rewrites[a]=b
 reports={};changed={}
 for n,b in files.items():
  if n.startswith('restaurant-os/') and n.endswith('.html'):
   h,recs=modify(b.decode(),n,files,sha,rewrites,expected)
   if recs:changed[n]=h.encode();reports[n]=recs
 assert len(reports['restaurant-os/index.html'])==75
 assert len(reports['restaurant-os/customer.html'])==31
 assert set(changed)==set(reports)
 with zipfile.ZipFile(output,'w',zipfile.ZIP_DEFLATED,compresslevel=9) as z:
  for n in sorted(files):z.writestr(n,changed.get(n,files[n]))
 with zipfile.ZipFile(output) as z:
  assert set(z.namelist())==set(names)
  assert all(z.read(n)==files[n] for n in files if n not in changed)
  for n,rs in reports.items():
   parsed=Parser(z.read(n).decode())
   assert sum('data-bite-sri' in a for _,_,a in parsed.tags)==len(rs)
   for r in rs:assert digest(z.read(r['archive_entry']))==r['sha384']
 out_sha=hashlib.sha256(Path(output).read_bytes()).hexdigest()
 result={'review_only':True,'release_authorized':False,'source_sha256':source_sha,'source_commit':sha,'archive_sha256':out_sha,'entries':len(names),'modified_html':list(changed),'local_script_tags':sum(len(x) for x in reports.values()),'pages':reports}
 Path(report).write_text(json.dumps(result,indent=2)+'\n')
 print(json.dumps({k:v for k,v in result.items() if k!='pages'}))
if __name__=='__main__':main(*sys.argv[1:])
