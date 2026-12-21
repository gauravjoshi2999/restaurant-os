"""Offline public-entry practice POS regression; no actual network or storage."""
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
import mimetypes
import os
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parents[1]/'website/owner-entry'

def run():
    failures=[]
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'),args=['--no-sandbox'])
        ctx=browser.new_context(service_workers='block')
        def serve(route):
            u=urlsplit(route.request.url)
            if u.netloc!='biteos.pages.dev' or route.request.method!='GET':
                failures.append(route.request.url);return route.abort()
            name=u.path.removeprefix('/owner-entry/') if u.path.startswith('/owner-entry/') else 'index.html' if u.path=='/' else ''
            if name in ['hotel.webp','desk.webp','mark.svg']:
                return route.fulfill(status=200,content_type='image/svg+xml',body='<svg xmlns="http://www.w3.org/2000/svg"/>')
            if name not in ['index.html','app.js','style.css']:
                failures.append(u.path);return route.abort()
            route.fulfill(content_type=mimetypes.guess_type(name)[0],body=(ROOT/name).read_bytes())
        ctx.route('**/*', serve)
        page=ctx.new_page()
        page.on('pageerror',lambda e: failures.append(str(e)))
        for width in [320,360,390,430,768,1366]:
            page.set_viewport_size({'width':width,'height':800})
            page.goto('https://biteos.pages.dev/')
            page.locator('.hero .try').click()
            page.locator('#practicePos').click()
            expect(page.locator('#practiceKot')).to_be_disabled()
            page.locator('#practiceSearch').fill('<script>')
            expect(page.locator('#practiceMenu')).to_contain_text('No matching')
            page.locator('#practiceSearch').fill('thali')
            page.get_by_role('button',name='Add Veg thali').click()
            page.get_by_role('button',name='Add Veg thali').click()
            page.locator('#practiceSearch').fill('roti')
            page.get_by_role('button',name='Add Roti').click()
            page.locator('#practiceSearch').fill('thali')
            page.get_by_role('button',name='Remove Veg thali').click()
            expect(page.locator('#practiceCart')).to_contain_text('₹225')
            page.locator('#practiceService').select_option('Takeaway')
            expect(page.locator('#practiceTableWrap')).to_be_hidden()
            assert page.locator('dialog').evaluate('(e)=>e.scrollWidth<=e.clientWidth+1')
            page.locator('#practiceKot').click()
            expect(page.locator('.practice-ticket')).to_contain_text('Takeaway')
            expect(page.locator('.practice-ticket')).to_contain_text('1 × Roti')
            page.locator('#practiceReady').click()
            page.locator('#practiceTender').select_option('UPI')
            page.locator('#practiceSettle').click()
            expect(page.locator('.practice-ticket')).to_contain_text('Recorded UPI')
            expect(page.locator('#practiceControls')).to_contain_text('₹225')
            expect(page.locator('#practiceControls')).to_contain_text('Bills completed')
            page.locator('#practiceReset').click()
            expect(page.locator('#practiceKot')).to_be_disabled()
            page.locator('#practiceBack').click()
            page.locator('#combined').click()
            expect(page.locator('#demo')).to_contain_text('Check in a guest')
            page.locator('#close').click()
            assert page.evaluate('localStorage.length===0 && sessionStorage.length===0')
        browser.close()
    assert not failures, failures
    print('PASS: 6 responsive widths; simulated POS search, empty cart, quantity, KOT, settlement, reset, existing combined demo; no external requests or session storage')

if __name__=='__main__':
    run()
