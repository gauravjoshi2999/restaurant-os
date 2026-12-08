"""G10 only: actual Chromium, synthetic local preview, no navigation or production calls."""
from pathlib import Path
from playwright.sync_api import sync_playwright
import hashlib
import shutil

SRC=(Path(__file__).resolve().parents[1]/'growth/help.html').read_bytes()

def run():
    checks=0; requests=[]; errors=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True)
        for width in (320,360,390,430,1280):
            ctx=browser.new_context(viewport={'width':width,'height':850});ctx.route('**/*',lambda r:r.abort())
            page=ctx.new_page();page.on('request',lambda r:requests.append(r.url));page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_content(SRC.decode())
            assert page.locator('#app').is_visible()
            assert page.locator('#steps input').count()==4
            assert page.locator('#step-rooms').count()==1
            assert page.locator('#step-menu').count()==0
            page.locator('#step-setup').check();assert '1 / 4' in page.locator('#progress').inner_text()
            page.locator('#issue').select_option('rooms');page.locator('#classify').click()
            assert page.locator('#answer h3').inner_text()=='Rooms and check-in'
            assert page.locator('#answer a').get_attribute('href')=='demo.html'
            page.locator('#type').select_option('restaurant');assert page.locator('#step-rooms').count()==0
            assert page.locator('#step-menu').count()==1 and '0 / 4' in page.locator('#progress').inner_text()
            page.locator('#classify').click();assert page.locator('#answer h3').inner_text()=='Human review needed'
            page.locator('#type').select_option('hybrid');assert page.locator('#steps input').count()==5
            page.locator('#issue').select_option('payment');page.locator('#classify').click()
            assert page.locator('#answer h3').inner_text()=='Priority human review'
            assert 'No ticket has been opened.' in page.locator('#answer').inner_text()
            page.locator('#issue').select_option('security');page.locator('#classify').click()
            assert page.locator('#answer h3').inner_text()=='Urgent human review'
            assert not page.locator('#onboarding').is_checked() and not page.locator('#product_tips').is_checked()
            page.locator('#onboarding').check();assert '1 sample categories' in page.locator('#consent-status').inner_text()
            page.locator('#product_tips').check();assert '2 sample categories' in page.locator('#consent-status').inner_text()
            page.locator('#step-setup').check();page.locator('[data-lang=hi]').click()
            assert page.locator('html').get_attribute('lang')=='hi'
            assert page.locator('[data-hi]').evaluate_all('(els)=>els.every(e=>e.textContent===e.dataset.hi)')
            assert page.locator('#step-setup').is_checked() and page.locator('#onboarding').is_checked()
            assert page.locator('#answer h3').inner_text()=='à¤¤à¤¤à¥à¤à¤¾à¤² à¤®à¤¾à¤¨à¤µ à¤¸à¤®à¥à¤à¥à¤·à¤¾'
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            page.locator('#withdraw').click();assert not page.locator('#onboarding').is_checked() and not page.locator('#product_tips').is_checked()
            page.locator('[data-lang=en]').click();assert page.locator('#answer h3').inner_text()=='Urgent human review'
            assert page.locator('html').get_attribute('lang')=='en'
            page.locator('#issue').select_option('menu');assert page.locator('#answer').is_hidden()
            page.locator('#reset').click();assert '0 / 5' in page.locator('#progress').inner_text()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            ctx.close();checks+=1;print(f'PASS {width}px: three learning paths, human escalation, bilingual, consent, reset and layout')
        ctx=browser.new_context(java_script_enabled=False);page=ctx.new_page();page.set_content(SRC.decode())
        assert page.locator('noscript').is_visible() and page.locator('#app').is_hidden()
        assert page.locator('a[href="business.html"]').is_visible();ctx.close();checks+=1;print('PASS no-JS fallback')
        assert not requests,requests;assert not errors,errors;checks+=1;print('PASS no outgoing requests and no uncaught errors')
        browser.close()
    blob=hashlib.sha1(b'blob '+str(len(SRC)).encode()+b'\0'+SRC).hexdigest()
    print(f'G10 CHROMIUM {checks}/{checks} PASS; help blob {blob}; in-memory only')
if __name__=='__main__':run()
