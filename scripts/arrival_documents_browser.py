"""Regression for a form button named like the back of an ID. No network or real documents."""
from playwright.sync_api import sync_playwright
import os
from pathlib import Path
from urllib.parse import urlsplit

r=Path(__file__).resolve().parents[1]/'assets'
t='b'*64
submissions=[]
def handle(rt):
 u=urlsplit(rt.request.url)
 if u.hostname=='audit.invalid' and u.path in ['/bite-arrival.html','/bite-arrival.js']:return rt.fulfill(path=r/u.path[1:])
 if u.path=='/functions/v1/bite-precheck':
  if rt.request.method=='OPTIONS':return rt.fulfill(status=204,headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type'})
  d=rt.request.post_data_json
  if d['action']=='summary':
   result=dict(arrival='2026-12-26',departure='2026-12-27',name='Example',adults=2,children=0,notice='test',terms='Terms',privacy='Privacy',reference='example',revision='test',reason='arrival' if submissions else '')
  else:
   submissions.append(d)
   result=dict(submitted=True)
  return rt.fulfill(json=result,headers={'Access-Control-Allow-Origin':'*'})
 rt.abort()
with sync_playwright() as sp:
 b=sp.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
 for idx in range(2):
  p=b.new_page(viewport={'width':[320,390,360][idx],'height':800});p.route('**/*',handle);p.set_default_timeout(4600)
  p.goto('https://audit.invalid/bite-arrival.html#'+t)
  p.locator('form').wait_for()
  if idx:p.locator('#lang').click()
  field=lambda n:p.locator('[name="'+n+'"]')
  for n,v in dict(name='Synthetic Arrival',phone='9000000000',city='Sample Address',time='16:10' if idx else '15:00',request='Water').items():field(n).fill(v)
  p.locator('#others input').fill('Other Adult')
  go=p.locator('[type=submit]');go.click()
  if idx:
   field('kind').select_option('out')
   for n,v in dict(country='France',passportExpiry='2030-10-10',visa='1234',visaExpiry='2028-12-12').items():field(n).fill(v)
   import base64
   blob=base64.b64decode(p.evaluate("""()=>{let c=document.createElement('canvas');c.width=400;c.height=260;let ctx=c.getContext('2d');ctx.fillStyle='#bbb';ctx.fillRect(0,0,400,260);ctx.fillStyle='#555';ctx.fillText('TEST placeholder',55,75);return c.toDataURL('image/jpeg').split(',')[1]}"""))
   for k in ('front','back'):field(k).set_input_files({'name':'test.jpg','mimeType':'image/jpeg','buffer':blob})
  else:assert not field('front').is_visible()
  field('last4').fill('1234');field('masked').check();go.click();field('policy').check();field('privacy').check()
  assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
  go.click()
  p.locator('#done').wait_for()
  p.close()
 b.close()
assert len(submissions)==2
a,foreign=submissions
assert a['front'] is None and a['back'] is None and a['data']['idType']=='Aadhaar'
assert foreign['data']['idType']=='Passport' and foreign['data']['foreign']
assert all(foreign[k].startswith('/9j/') for k in ('front','back'))
assert all(d['data']['companions']==['Other Adult'] and d['data']['policy'] and d['data']['privacy'] for d in submissions)
print('Domestic without photos and foreign with both synthetic JPEGs submitted.')
