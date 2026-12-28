"""Static contract for generated sales pages (works without a browser)."""
from html.parser import HTMLParser
from pathlib import Path
import hashlib, base64, sys, xml.etree.ElementTree as ET
from urllib.parse import urlsplit
root=Path(sys.argv[1])
pages=['','hotel-management','restaurant-pos','hotel-restaurant','smart-room','pricing','demo','about','help','contact','apps','features','terms','refunds','subscription','support']
routes={'/'+p+'/' if p else '/' for p in pages}
protected={'/start','/restaurant-os/','/restaurant-os/contact','/privacy'}
class Page(HTMLParser):
 def __init__(self):super().__init__();self.ids=set();self.links=[];self.h1=0;self.canonical=[];self.assets=[]
 def handle_starttag(self,t,a):
  a=dict(a)
  if 'id' in a:
   assert a['id'] not in self.ids,a['id']
   self.ids.add(a['id'])
  if t=='h1':self.h1+=1
  if t=='a' and 'href' in a:self.links.append(a['href'])
  if t=='link' and a.get('rel')=='canonical':self.canonical.append(a['href'])
  if (t=='script' and 'src' in a) or (t=='link' and a.get('rel')=='stylesheet'):self.assets.append((a.get('src',a.get('href')),a.get('integrity')))
for slug in pages:
 path=root/slug/'index.html';src=path.read_text();p=Page();p.feed(src)
 assert p.h1==1,(slug,p.h1)
 assert p.canonical==['https://biteos.pages.dev'+('/'+slug+'/' if slug else '/')],slug
 for href in p.links:
  u=urlsplit(href)
  if not u.scheme and href.startswith('/'):assert u.path in routes|protected,(slug,href)
  if href.startswith('#'):assert href[1:] in p.ids,(slug,href)
 for path,integrity in p.assets:
  data=(root/path.lstrip('/')).read_bytes()
  assert integrity=='sha384-'+base64.b64encode(hashlib.sha384(data).digest()).decode(),path
 assert "form-action 'none'" in src and "connect-src 'none'" in src
 assert '/restaurant-os/' in p.links and '/start' in p.links
 for policy in ('terms','refunds','subscription','support'):assert '/'+policy+'/' in p.links,(slug,policy)
 if slug in ('terms','refunds','subscription','support'):
  assert '<script' not in src.lower() and '<form' not in src.lower(),slug
  assert 'href="/"' in src
  if slug in ('refunds','support'):assert 'mailto:' in src
pricing=(root/'pricing/index.html').read_text()
for value in ['1,499','3,999','6,999','₹399/month','₹699/month','₹199 for 500 bills','public sales on hold','Sales disabled','plan-finder']:
 assert value in pricing,value
assert 'id="lead"' in (root/'contact/index.html').read_text()
assert 'id="practice-body"' in (root/'demo/index.html').read_text()
assert '\u20b91,499' in (root/'index.html').read_text()
urls={x.text for x in ET.parse(root/'sitemap.xml').getroot().iter('{http://www.sitemaps.org/schemas/sitemap/0.9}loc')}
assert {'https://biteos.pages.dev'+p for p in routes}<=urls
print('PASS: 16 independent pages, canonical URLs, navigation, duplicate IDs, asset integrity, preserved CSP, pricing, demo and contact, sitemap.')

# Test Cloudflare-hosted routes, not merely file existence under Python HTTPServer.
redirects=[line.split() for line in (root/'_redirects').read_text().splitlines() if line.strip() and not line.lstrip().startswith('#')]
assert not any(rule[0] in routes for rule in redirects), 'Cloudflare redirect overrides a canonical sales page'
for slug in ('about','contact','help'):
 for suffix in ('','.html'):
  assert [r for r in redirects if r[0]=='/'+slug+suffix]==[['/'+slug+suffix,'/'+slug+'/','302']],slug
headers=(root/'_headers').read_text()
assert '/*\n  X-Robots-Tag: noindex, nofollow\n' in headers
for route in routes:
 assert f'https://biteos.pages.dev{route}\n  ! X-Robots-Tag\n' in headers,route
header_path=None
for line in headers.splitlines():
 if line and not line[0].isspace():header_path=line
 if line.strip()=='! X-Robots-Tag':assert header_path and header_path.startswith('https://biteos.pages.dev/'),header_path
print('PASS: Cloudflare canonical routes and legacy aliases, production-only indexing; preview remains noindex.')

assert 'id="grievance"' in (root/'support/index.html').read_text()
assert '/support/#grievance' in (root/'terms/index.html').read_text()
assert 'New paid subscriptions are currently closed' in (root/'subscription/index.html').read_text()
print('PASS: four linked static policy pages, no scripts or forms, grievance anchor and sales hold.')
