"""Target only new policy routes; no real account, transaction or message."""
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Thread
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from functools import partial
from playwright.sync_api import sync_playwright
from build_sales_website import preview
import os

with TemporaryDirectory() as dest:
    preview(dest)
    server=ThreadingHTTPServer(('127.0.0.1',0),partial(SimpleHTTPRequestHandler,directory=dest))
    Thread(target=server.serve_forever,daemon=True).start()
    base='http://127.0.0.1:'+str(server.server_port)
    try:
        with sync_playwright() as pw:
            browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None,args=['--no-sandbox'])
            checked=0
            for width in (320,360,390,430,768,1366):
                page=browser.new_page(viewport={'width':width,'height':900},java_script_enabled=False)
                page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base+'/') else r.abort())
                for slug in ('terms','refunds','subscription','support'):
                    page.goto(base+'/'+slug+'/')
                    assert page.locator('h1').count()==1
                    assert page.locator('main').inner_text().strip()
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(slug,width)
                    assert page.locator('script').count()==0 and page.locator('form').count()==0
                    assert page.locator('link[rel=canonical]').get_attribute('href')=='https://biteos.pages.dev/'+slug+'/'
                    checked+=1
                page.goto(base+'/terms/')
                page.get_by_role('link',name='raise a grievance').click()
                assert page.url.endswith('/support/#grievance')
                assert page.locator('#grievance').is_visible()
                page.close()
            browser.close()
            print(f'PASS: {checked} new policy route/viewport checks and six grievance links with JavaScript disabled.')
    finally:
        server.shutdown();server.server_close()
