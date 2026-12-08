"""Scoped G05 Chromium checks, isolated HTML, no real URL navigation."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import hashlib
import shutil

SRC=(Path(__file__).resolve().parents[1]/'growth/tools.html').read_bytes()
ID='11111111-1111-4111-8111-111111111111'

def run():
    checks=0; requests=[]; errors=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True)
        for width in (320,360,390,430,1280):
            ctx=browser.new_context(viewport={'width':width,'height':850})
            ctx.route('**/*',lambda r:r.abort())
            page=ctx.new_page();page.on('request',lambda r:requests.append(r.url));page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_content(SRC.decode())
            assert page.locator('#app').is_visible()
            assert page.locator('#batch').input_value()==''
            page.locator('[data-sample=food]').click()
            assert page.locator('#food-result dd').all_text_contents()==['₹60','33.33%','₹200']
            page.locator('#sell').fill('0')
            assert page.locator('#food-result dd').count()==0
            page.locator('[data-calc=food]').click();assert 'greater than zero' in page.locator('#food-result').inner_text()
            page.locator('[data-sample=food]').click()
            page.locator('[data-sample=hotel]').click()
            assert page.locator('#hotel-result dd').all_text_contents()==['70%','₹1,800','₹1,260']
            page.locator('#available').fill('0');page.locator('#sold').fill('0');page.locator('#revenue').fill('0')
            page.locator('[data-calc=hotel]').click()
            assert page.locator('#hotel-result dd').all_text_contents()==['Not applicable']*3
            page.locator('#qr-input').fill('https://example.invalid/room-qr.html?restaurant='+ID)
            page.locator('[data-calc=qr]').click();assert page.locator('#qr-result a').count()==0
            page.locator('#qr-input').fill('https://example.invalid/project/menu-qr.html?restaurant='+ID)
            page.locator('[data-calc=qr]').click()
            assert page.locator('#qr-result a').evaluate_all('(a)=>a.map(x=>x.getAttribute("href"))')==['../menu-qr.html?restaurant='+ID,'../menu-qr-card.html?restaurant='+ID]
            assert 'Publication has not been checked' in page.locator('#qr-result').inner_text()
            page.locator('[data-lang=hi]').click()
            assert page.locator('html').get_attribute('lang')=='hi'
            assert page.locator('[data-hi]').evaluate_all('(a)=>a.every(x=>x.textContent===x.dataset.hi)')
            assert page.locator('#hotel-result dd').all_text_contents()==['लागू नहीं']*3
            assert page.locator('#food-result dd').all_text_contents()==['₹60','33.33%','₹200']
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            page.locator('[data-lang=en]').click()
            assert page.locator('html').get_attribute('lang')=='en'
            assert page.locator('#hotel-result dd').all_text_contents()==['Not applicable']*3
            for k in ('food','hotel','qr'):page.locator('[data-clear='+k+']').click()
            assert page.locator('input').evaluate_all('(a)=>a.every(x=>x.value==="")')
            assert page.locator('.result a,.result dd').count()==0
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            ctx.close();checks+=1;print(f'PASS {width}px: food, hotel, zero denominator, local QR, English/Hindi, stale clearing and reset')
        ctx=browser.new_context(java_script_enabled=False);page=ctx.new_page();page.set_content(SRC.decode())
        assert page.locator('noscript').is_visible();assert page.locator('#app').is_hidden();assert page.locator('a[href="business.html"]').is_visible();ctx.close();checks+=1;print('PASS no-JS fallback and overview link')
        assert not requests,requests;assert not errors,errors;checks+=1;print('PASS zero outgoing requests and uncaught errors in isolated scope')
        browser.close()
    blob=hashlib.sha1(b'blob '+str(len(SRC)).encode()+b'\0'+SRC).hexdigest()
    print(f'G05 CHROMIUM PASS {checks}/{checks}; git blob {blob}; no real route navigation')

if __name__=='__main__':run()
