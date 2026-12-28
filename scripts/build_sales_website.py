"""Multi-page BITE business entry, preserving the exact verified #506 application archive.
Use --preview DIR for local synthetic public-page checks (no backend or real accounts).
"""
from pathlib import Path
import hashlib, base64, json, re, sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from html import escape
from sales_policy_pages import add_policy_pages, policy_headers
ROOT=Path(__file__).resolve().parents[1]
BASE='1917ad19ddd01a725754c79c5c9ff48ffbef0c6de48cf4375d059eca96a50772'
PREVIOUS='4b40af1d5351b634e3cd078a8c747b51494dd7c4'
ORIGIN='https://biteos.pages.dev'
WEB=ROOT/'website/hospitality'
SALES=ROOT/'website/sales'
PAGES={
 '':('Home','Hotel & Restaurant Management Software','Run rooms, restaurant bills, Smart Room QR and your daily accounts in one BITE workspace.'),
 'hotel-management':('Hotels','Hotel Management Software for Independent Hotels','Front desk, reservations, guest register, checkout and housekeeping for independent hotels.'),
 'restaurant-pos':('Restaurant POS','Restaurant POS and Billing Software','Dine-in, takeaway, room-service billing, menu setup and collection records for Indian restaurants.'),
 'hotel-restaurant':('Hotel + Restaurant','Combined Hotel and Restaurant Management','Connect reception, food service and guest folios without duplicating room food revenue.'),
 'smart-room':('Smart Room','Smart Room QR Guest Service','Stay-authorized QR food and service requests with staff-confirmed room billing.'),
 'pricing':('Pricing','BITE Subscription Plans and Pricing','Compare Starter, Plus and Pro catalog prices, room limits and estimated POS usage. New sales are on hold.'),
 'demo':('Demo','Interactive Hotel and Restaurant Software Demo','Try sample hotel check-in, restaurant POS, room service and WhatsApp order workflows without payment.'),
 'about':('About','About BITE','BITE for independent Indian hospitality businesses.'),
 'help':('Help','BITE Help and Frequently Asked Questions','Understand setup, trial eligibility, Smart Room, payment holds and support.'),
 'contact':('Contact','Contact BITE Business Support','Request a product walkthrough, setup help or pricing enquiry.'),
 'features':('Features','BITE Platform Features','Explore hotel front desk, POS, Smart Room, daily book and staff tools.'),
 'apps':('Apps','BITE Android Apps and Browser Access','Use the browser workspace. Android updates will be distributed only after verification.')
}
def sri(data):return 'sha384-'+base64.b64encode(hashlib.sha384(data).digest()).decode()
def url(key):return '/'+key+'/' if key else '/'
def link(key,label,kind='secondary'):return f'<a class="btn {kind}" href="{url(key)}">{label}</a>'
def start(label='Start private hotel trial'):return f'<a class="btn primary" href="/start">{label}</a>'
def card(title,copy,dest,label='Learn more'):
 return f'<article class="sales-card"><h3>{title}</h3><p>{copy}</p>{link(dest,label)}</article>'
def cards(items):return '<div class="sales-grid">'+''.join(card(*x) for x in items)+'</div>'
def section(title,body):return f'<section class="wrap section"><div class="section-head"><div><h2>{title}</h2></div></div>{body}</section>'
def hero(k,title,copy,lines,primary,secondary):
 return f'<section class="wrap sales-hero"><div><div class="eyebrow">{PAGES[k][0].upper()}</div><h1>{title}</h1><p>{copy}</p><div class="cta-row">{primary}{secondary}</div></div><div class="sales-visual"><h2>{lines[0]}</h2>'+''.join(f'<div class="sales-line">{v}</div>' for v in lines[1:])+'</div></section>'
def pricing():
 plans=[('Starter','1,499','15 rooms','1,000 POS bills per year','Annual catalog offer enabled; public sales on hold.',''),('Plus','3,999','30 rooms','No POS limit in catalog','Sales disabled.','₹399/month'),('Pro','6,999','60 rooms','No POS limit in catalog','Sales disabled.','₹699/month')]
 return section('Compare the catalog plans','<p>Published catalog amounts. New paid sign-ups remain on hold; confirm applicable taxes, renewal and final total before purchase.</p><div class="sales-grid">'+''.join(f'<article class="sales-card"><h2>{name}</h2><strong class="sales-price">₹{price}<small> / year</small></strong><p>{monthly or "Annual only"}</p><ul><li>{rooms}</li><li>{pos}</li><li>Hotel checkout under plan terms</li></ul><div class="sales-status">{status}</div>{link("contact","Ask about "+name)}</article>' for name,price,rooms,pos,status,monthly in plans)+'</div><div class="sales-callout"><div><b>POS recharge · ₹199 for 500 bills</b><p class="sales-small">Catalog offer; currently unavailable for sale.</p></div>'+link('contact','Ask about recharge')+'</div>')+section('Find the right plan','''<div class="sales-calc"><form id="plan-finder" class="sales-card"><label>Rooms (0 for restaurant only)<input name="rooms" type="number" min="0" max="1000" value="10" required></label><label>POS bills per operating day<input name="bills" type="number" min="0" max="10000" value="20" required></label><label>Operating days per year<input name="days" type="number" min="1" max="365" value="365" required></label></form><div class="sales-result" aria-live="polite"><p>Suggested catalog plan</p><h2 id="plan-result">—</h2><p>Estimated annual bills: <b id="plan-bills">—</b></p><p>Starter with recharge: <b id="plan-cost">—</b></p><p>Illustrative only. Recharge and additional plans are disabled. No purchase or charge occurs here.</p><a class="btn secondary" href="/contact/">Discuss this plan</a></div></div>''')
def pages(source,assets):
 sections=re.findall(r'<section\b[\s\S]*?</section>',source)
 if len(sections)!=13:raise ValueError('Unexpected hospitality sections')
 h,trust,platform,solutions,tour,workflow,reliability,onboard,oldpricing,faq,reach,enquiry,final=sections
 h=h.replace('Great hospitality.<br><span class="accent">Smarter operations.</span>','Your hotel &amp; restaurant.<br><span class="accent">One connected workspace.</span>').replace('Get started</a>','Start private hotel trial</a>').replace('Explore the platform','Try the interactive demo').replace('Your hotel, your restaurant and everything in between. One connected workspace for the business you run every day.','Manage rooms, food bills, guest services and business accounts in one system. Starter catalog pricing from ₹1,499/year; new paid sign-ups are on hold.')
 ct=cards([('Hotel front desk','Manage check-in, occupancy, checkout and guest records.','hotel-management','Explore hotels'),('Restaurant POS','Practise billing, kitchen tickets and payment recording.','restaurant-pos','Explore POS'),('Smart Room QR','Guest requests, room service and staff-confirmed food charges.','smart-room','Explore Smart Room')])
 pages={
 '':h+trust+section('Choose the tools for your business',ct)+section('Know the price before you decide','<div class="sales-callout"><div><h3>Starter · ₹1,499/year</h3><p>30-day private hotel trial, up to 15 rooms. Eligible hotel trials include internal POS for a linked restaurant. Paid sign-ups on hold.</p></div>'+link('pricing','Compare plans','primary')+'</div>'),
 'hotel-management':hero('hotel-management','A clearer view of every room.','Manage reception, check-in and checkout, housekeeping and guest charges with one connected workspace.', ['Hotel front desk','Room availability and guest register','Booking and advance records','Checkout and housekeeping'],start(),'<a class="btn secondary" href="/demo/?tour=rooms">Try check-in demo</a>')+section('Run the front desk',cards([('Rooms & reservations','Review availability and assign ready rooms.','demo','Practise check-in'),('Folio & checkout','Review room charges, food and collections before settlement.','hotel-restaurant','See combined workflow'),('Staff & daily reports','Manage designated access and review your daily records.','help','Setup guidance')]))+onboard,
 'restaurant-pos':hero('restaurant-pos','Keep every restaurant bill moving.','For restaurants, cafés and dhabas: manage your menu, dine-in, takeaway and room-service billing.', ['Restaurant POS','Search and select menu items','Create sample KOT and receipt','Review daily collections'],'<a class="btn primary" href="/demo/?tour=pos">Practise billing</a>',link('contact','Request restaurant access'))+section('See the billing workflow',cards([('Menu management','Set up the menu and choose permitted service channels.','demo','Try sample menu'),('Counter billing','Record quantities and applicable payment methods.','demo','Try sample billing'),('Daily book','Review collections and expenses with your accounts.','pricing','Compare plans')]))+section('Restaurant access','<p>Internal POS requires a linked outlet, billing permission and a remaining trial or plan allowance. Restaurant-only accounts need an active plan. Public listings require separate approval. Practise billing without an account or payment.</p>'+link('contact','Discuss restaurant setup','primary')),
 'hotel-restaurant':hero('hotel-restaurant','Reception and kitchen, in sync.','Use one workspace for rooms, restaurant bills and staff-confirmed guest service charges.', ['The connected business','Hotel front desk','Restaurant POS','Room folio and daily book'],start(),link('demo','Try combined demo'))+workflow+solutions,
 'smart-room':hero('smart-room','A better room-service experience.','The guest scans a room QR, verifies the active stay and requests available services from their own hotel.', ['Smart Room QR','Stay-specific authorization','Authorized staff track requests','Food charges follow delivery confirmation'],'<a class="btn primary" href="/demo/?tour=smart">Try guest service demo</a>',link('contact','Discuss QR setup'))+section('From request to room bill','<div class="sales-steps"><article><h3>1. Verify stay</h3><p>Room QR identifies the room; private stay access is required.</p></article><article><h3>2. Request service</h3><p>Guest selects an available hotel service or menu item.</p></article><article><h3>3. Staff confirms</h3><p>Authorised staff track and confirm delivery.</p></article><article><h3>4. Review checkout</h3><p>Confirmed food charges are linked to the existing room folio.</p></article></div>'),
 'pricing':hero('pricing','Clear plans for your business.','Compare the existing subscription catalog and estimate a suitable plan before talking to BITE.', ['Start without a card','30-day private hotel trial','Up to 15 rooms','Restaurant-only POS needs an active plan'],start(),link('contact','Ask about activation'))+pricing(),
 'demo':hero('demo','Try BITE before you decide.','Explore sample tasks for reception, restaurant billing and room service. Nothing here changes real guest records or processes payment.', ['Interactive practice','Hotel check-in and checkout','Restaurant POS and KOT','Smart Room guest service'],start(),link('pricing','Compare plans'))+tour+section('Ready to set up your own property?',start()+link('contact','Request a walkthrough')),
 'about':hero('about','Built for independent hospitality.','BITE brings practical hotel and restaurant workflows into one workspace for Indian businesses.', ['BITE Eat. Repeat.','Independent hotels and guest houses','Restaurants, cafés and dhabas','Hotel + restaurant businesses'],link('contact','Talk to BITE','primary'),link('demo','Explore the product'))+reliability+reach,
 'help':'<section class="wrap sales-hero"><div><div class="eyebrow">HELP CENTRE</div><h1>How can we help?</h1><p>Find product, pricing and setup guidance.</p></div></section>'+faq+section('Getting started and support',cards([('Property setup','Choose your business type and configure your workspace.','contact','Get help'),('Practice first','Try sample tasks without signing in.','demo','Open demo'),('Subscriptions','Read prices, availability and plan limits.','pricing','View plans')]))+onboard,
 'contact':'<section class="wrap sales-hero"><div><div class="eyebrow">BUSINESS SUPPORT</div><h1>Talk to BITE.</h1><p>Request a walkthrough or guidance on your property setup.</p></div></section>'+enquiry,
 'features':hero('features','Everything works together.','Explore the connected workspace and pick the tools that match your business.', ['Platform','Hotel front desk','Restaurant POS','Smart Room and daily book'],start(),link('demo','Try the product'))+platform,
 'apps':hero('apps','Access BITE from your devices.','The existing web workspace is available on phone, tablet and desktop. Android app updates and signing verification are required before new APK distribution.', ['Use BITE on the web','Owner login','Private hotel trial','Verified app release pending'], '<a class="btn primary" href="/restaurant-os/">Owner login</a>',link('contact','Ask about apps'))}
 nav='<nav id="nav" aria-label="Main navigation">'+''.join(f'<a href="{url(k)}" {{CURRENT:{k}}}>{PAGES[k][0]}</a>' for k in ['','hotel-management','restaurant-pos','smart-room','pricing','demo','contact'])+'</nav>'
 header=re.search(r'<header\b[\s\S]*?</header>',source)[0]
 header=re.sub(r'<nav\b[\s\S]*?</nav>',lambda _:nav,header).replace('href="#enquiry"','href="/contact/"').replace('href="#top"','href="/"').replace('Request a demo','Talk to BITE')
 footer='<footer><div class="wrap footer-grid"><div><a class="brand" href="/">BITE · Eat. Repeat.</a><p>Hotel and restaurant management for independent businesses in India.</p></div><div><b>Products</b>'+''.join(f'<a href="{url(k)}">{PAGES[k][0]}</a>' for k in ['hotel-management','restaurant-pos','hotel-restaurant','smart-room','features'])+'</div><div><b>Explore</b>'+''.join(f'<a href="{url(k)}">{PAGES[k][0]}</a>' for k in ['pricing','demo','about','apps','help'])+'</div><div><b>Access & support</b><a href="/start">Get started</a><a href="/restaurant-os/">Owner login</a><a href="/contact/">Contact</a><a href="/privacy">Privacy &amp; legal</a><a href="/restaurant-os/contact">Business details</a></div></div><div class="wrap footer-bottom">© 2026 BITE. Eat. Repeat.</div></footer>'
 dialog=re.search(r'<dialog\b[\s\S]*?</dialog>\s*<div id="practice-status"[^>]*></div>',source)[0]
 # Reuse original contact and tour logic; no fabricated claims or checkout.
 mapping={'platform':'features','solutions':'hotel-restaurant','tour':'demo','pricing':'pricing','faq':'help','enquiry':'contact','about':'about','onboarding':'help','setup':'help','top':''}
 out={}
 for k,body in pages.items():
  body=re.sub(r'href="#([\w-]+)"',lambda m:'href="'+url(mapping[m[1]])+'"' if m[1] in mapping else m[0],body)
  if k!='demo':
   body=re.sub(r'<button([^>]*?)data-tour="(\w+)"([^>]*)>([\s\S]*?)</button>',lambda m:f'<a{m[1]}href="/demo/?tour={m[2]}"{m[3]}>{m[4]}</a>',body)
  head=re.search(r'<head>[\s\S]*?</head>',source)[0]
  head=re.sub(r'<title>.*?</title>',f'<title>{escape(PAGES[k][1])} | BITE</title>',head)
  head=re.sub(r'name="description" content="[^"]*"',f'name="description" content="{escape(PAGES[k][2],quote=True)}"',head)
  head=re.sub(r'rel="canonical" href="[^"]*"',f'rel="canonical" href="{ORIGIN+url(k)}"',head)
  head=re.sub(r'<link rel="stylesheet"[^>]*>|<script defer src="[^"]*"[^>]*></script>','',head)
  for name,data in assets.items():
   if name.endswith('.css'):tag=f'<link rel="stylesheet" href="/{name}" integrity="{sri(data)}">'
   elif name.endswith('/app.js') or name.endswith('/sales.js'):tag=f'<script defer src="/{name}" integrity="{sri(data)}"></script>'
   else:continue
   head=head.replace('</head>',tag+'</head>')
  bar=re.sub(r'\{CURRENT:([^}]*)\}',lambda m:'aria-current="page"' if m[1]==k else '',header)
  page='<!doctype html><html lang="en">'+head+'<body>'+bar+'<main id="top">'+body+'</main>'+footer+(dialog if k=='demo' else '')+'</body></html>'
  out[(k+'/' if k else '')+'index.html']=page.encode()
 return out
def app(source):
 source=source.replace("solutionRender('hotel');","if($('#solution-info'))solutionRender('hotel');")
 source=source.replace("switchTab('rooms');","if($('#tour-content')){ const key=new URLSearchParams(location.search).get('tour'); switchTab(Object.hasOwn(tour,key)?key:'rooms'); }")
 source=source.replace("const enquiry=$('#lead'),review=$('#review'),phone=enquiry.elements.mobile","if($('#lead')){\nconst enquiry=$('#lead'),review=$('#review'),phone=enquiry.elements.mobile")+"\n}\n"
 return source.encode()
def make(source,original_app,practice,style,image,revision):
 prefix='owner-entry/sales-'+revision+'/'
 assets={prefix+'styles.css':style,prefix+'sales.css':(SALES/'styles.css').read_bytes(),prefix+'app.js':app(original_app),prefix+'sales.js':(SALES/'app.js').read_bytes(),prefix+'practice.js':practice,prefix+'hospitality.webp':image}
 result=pages(source,assets)
 result.update(assets)
 result['sitemap.xml']=('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+''.join('<url><loc>'+ORIGIN+url(k)+'</loc></url>' for k in PAGES)+'</urlset>').encode()
 return add_policy_pages(result)
# Cloudflare follows explicit redirects before matching static page assets.
# Replace only the nine known legacy marketing rules; retain all app rules.
LEGACY_MARKETING_REDIRECTS={"about":"about","contact":"enquiry","help":"faq"}
def sales_redirects(raw):
 lines=raw.decode().splitlines(keepends=True)
 for slug,anchor in LEGACY_MARKETING_REDIRECTS.items():
  for suffix in ('','.html','/'):
   old=f'/{slug}{suffix} /#{anchor} 302\n'
   if lines.count(old)!=1:raise ValueError(f'Expected one pinned legacy rule: {old.strip()}')
   index=lines.index(old)
   # Canonical page is a real directory: do not redirect it at all.
   lines[index]='' if suffix=='/' else f'/{slug}{suffix} /{slug}/ 302\n'
 return ''.join(lines).encode()
def sales_headers(raw):
 # New SEO routes only on the exact production origin; previews stay noindex.
 if b'https://biteos.pages.dev/\n  ! X-Robots-Tag\n' not in raw:raise ValueError('Missing pinned production-only root index rule')
 for slug in PAGES:
  if slug:
   entry=f'{ORIGIN}/{slug}/\n  ! X-Robots-Tag\n'.encode()
   if entry in raw:raise ValueError('Unexpected existing route rule')
   raw+=entry
 return policy_headers(raw)
def build(base,revision,dest):
 if not re.fullmatch('[a-f0-9]{40}',revision) or revision==PREVIOUS:raise ValueError('New full revision required')
 if hashlib.sha256(Path(base).read_bytes()).hexdigest()!=BASE:raise ValueError('Expected verified #506 archive')
 with ZipFile(base) as z: files={n:z.read(n) for n in z.namelist()}
 if len(files)!=753:raise ValueError('Unexpected base archive size')
 source=files['index.html'].decode()
 old=re.search(r'<script defer src="/([^"]+/)app.js"',source)
 if not old:raise ValueError('Missing known original public assets')
 p=old[1]
 patch=make(source,files[p+'app.js'].decode(),files[p+'practice.js'],files[p+'styles.css'],files[p+'hospitality.webp'],revision)
 if any(n in files and n not in ['index.html','sitemap.xml'] for n in patch):raise ValueError('Route collision; inspect before deployment')
 if 'sitemap.xml' in files:
  import xml.etree.ElementTree as ET
  oldmap=ET.fromstring(files['sitemap.xml']);newmap=ET.fromstring(patch['sitemap.xml']);ns='{http://www.sitemaps.org/schemas/sitemap/0.9}'
  if oldmap.tag!=ns+'urlset':raise ValueError('Unexpected sitemap format')
  known={x.findtext(ns+'loc') for x in oldmap}
  for x in newmap:
   if x.findtext(ns+'loc') not in known:oldmap.append(x)
  ET.register_namespace('',ns[1:-1]);patch['sitemap.xml']=ET.tostring(oldmap,encoding='utf-8',xml_declaration=True)
 files.update(patch)
 files['_redirects']=sales_redirects(files['_redirects'])
 files['_headers']=sales_headers(files['_headers'])
 version=json.loads(files['owner-entry/version.json']);version['entry']=revision
 files['owner-entry/version.json']=json.dumps(version,sort_keys=True).encode()
 with ZipFile(dest,'x') as z:
  for n,v in sorted(files.items()):z.writestr(ZipInfo(n,(2026,12,22,0,0,0)),v,compress_type=ZIP_DEFLATED)
 print(revision,len(files),hashlib.sha256(Path(dest).read_bytes()).hexdigest())
def preview(dest):
 import ast
 a=ast.parse((ROOT/'scripts/build_hospitality.py').read_text())
 ns={'re':re}
 exec(compile(ast.Module(body=[n for n in a.body if isinstance(n,ast.FunctionDef) and n.name=='practice'],type_ignores=[]),'<existing practice>','exec'),ns)
 practice=ns['practice']
 files=make((WEB/'index.html').read_text(),(WEB/'app.js').read_text(),practice((ROOT/'website/owner-entry/app.js').read_text()),(WEB/'styles.css').read_bytes(),(WEB/'hospitality.webp').read_bytes(),'preview')
 # Test representative hosting rules locally, including the pinned legacy paths.
 fixture=''.join(f'/{slug}{suffix} /#{anchor} 302\n' for slug,anchor in LEGACY_MARKETING_REDIRECTS.items() for suffix in ('','.html','/'))
 files['_redirects']=sales_redirects(fixture.encode())
 files['_headers']=sales_headers(b'/*\n  X-Robots-Tag: noindex, nofollow\nhttps://biteos.pages.dev/\n  ! X-Robots-Tag\n')
 for k,v in files.items():
  p=Path(dest)/k;p.parent.mkdir(parents=True,exist_ok=True);p.write_bytes(v)
if __name__=='__main__':
 if len(sys.argv)==3 and sys.argv[1]=='--preview':preview(sys.argv[2])
 else:build(*sys.argv[1:])
