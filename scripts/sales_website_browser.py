"""Isolated marketing routes. No external requests, signup, payment or real enquiry."""
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from subprocess import run
from playwright.sync_api import sync_playwright
from build_sales_website import preview
import sys
PAGES=['/','/hotel-management/','/restaurant-pos/','/hotel-restaurant/','/smart-room/','/pricing/','/demo/','/about/','/help/','/contact/','/apps/','/features/','/terms/','/refunds/','/subscription/','/support/']
with TemporaryDirectory() as tmp:
 preview(tmp)
 run([sys.executable,str(Path(__file__).with_name('check_sales_website.py')),tmp],check=True)
 server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=tmp))
 Thread(target=server.serve_forever,daemon=True).start()
 base='http://127.0.0.1:'+str(server.server_port)
 try:
  with sync_playwright() as pw:
   browser=pw.chromium.launch()
   checks=0
   for width in (320,360,390,430,768,1366):
    page=browser.new_page(viewport={'width':width,'height':900})
    errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
    page.route('**/*',lambda route:route.continue_() if route.request.url.startswith(base+'/') else route.abort())
    for path in PAGES:
     page.goto(base+path)
     assert page.locator('h1').count()==1,path
     assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,path)
     assert page.locator('link[rel=canonical]').get_attribute('href')=='https://biteos.pages.dev'+path
     assert not errors,errors
     checks+=1
    page.goto(base+'/pricing/')
    for rooms,chosen in [('25','Plus'),('31','Pro'),('61','Contact BITE')]:
     page.locator('[name=rooms]').fill(rooms)
     assert page.locator('#plan-result').inner_text()==chosen
    page.locator('[name=rooms]').fill('4');page.locator('[name=bills]').fill('0')
    assert page.locator('#plan-result').inner_text()=='Starter'
    page.goto(base+'/demo/?tour=pos')
    assert page.locator('#tab-pos').get_attribute('aria-selected')=='true'
    for label in ('Practice restaurant billing','Add Paneer masala','Create sample KOT','Mark prepared','Settle sample bill'):
     page.get_by_role('button',name=label,exact=True).click()
    assert '₹220' in page.locator('dialog').inner_text()
    page.get_by_role('button',name='Close',exact=True).click()
    page.goto(base+'/contact/')
    for field,value in [('person','Sample Tester'),('mobile','9876543210'),('business','Sample Hotel')]:
     page.locator('[name='+field+']').fill(value)
    page.get_by_role('button',name='Review enquiry').click()
    assert 'Sample Hotel' in page.locator('#review pre').inner_text()
    assert page.locator('#send').get_attribute('href').startswith('https://wa.me/')
    assert not errors,errors
    page.goto(base+'/#pricing');page.wait_for_url(base+'/pricing/')
    page.close()
   browser.close()
   print(f'PASS: {checks} route/viewport renders, six calculator, sample POS, enquiry and legacy redirect flows.')
 finally:server.shutdown();server.server_close()

from owner_pos_notice_browser import check as check_pos_notice
check_pos_notice()

# New static policy checks also run on the actual CI browser.
for name in ('sales_policy_test.py','sales_policy_browser.py'):
 run([sys.executable,str(Path(__file__).with_name(name))],check=True)
