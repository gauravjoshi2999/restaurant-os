"""Chromium integration with the real stay dialog and a synthetic booking service."""
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]
PAGE = (ROOT / 'customer.html').read_text()
ENTRY = re.search(r'<div class="bite-stay-entry">.*?</div>', PAGE).group()
DIALOG = re.search(r'<dialog id="biteStayBooking".*?</dialog>', PAGE, re.S).group()
SERVICE = """
let mode = 'normal', session = {user:{id:'fixture-user'}}, calls = [], ids = [];
const offer={property_id:'property-a',name:'Fixture Hotel',room_type:'Double',address:'Test City',nightly_rate:1250};
const sb = { auth:{getSession:async()=>({data:{session}}),onAuthStateChange(){}},
  rpc:async(name,args)=>{
    calls.push(name);
    if(name==='bite_customer_stay_requests')return {data:[]};
    if(name==='bite_public_target_stay_offers_v1'){
      if(args.p_property!=='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')throw Error('wrong target');
      if(mode==='hidden')return {data:[]};
      return {data:[{...offer,property_id:mode==='wrong-target'?'other':args.p_property}]};
    }
    if(name==='bite_public_stay_availability'){
      if(mode==='unavailable')return {error:{message:'offline'}};
      return {data:[offer]};
    }
    if(name==='bite_customer_stay_request'){
      ids.push(args.p_request);
      return {data:mode==='missing' ? null : '00000000-0000-4000-8000-000000000001'};
    }
    throw Error(name);
  }
};
function openAccountView(target){ window.supportTarget=target; }
function showAuth(){ window.signInRequested=true; }
"""


def fixture(page, rollout):
    page.set_content('<meta name="viewport" content="width=device-width,initial-scale=1">'
                     + ENTRY + DIALOG.replace('data-rollout="enabled"', f'data-rollout="{rollout}"'))
    page.add_style_tag(path=str(ROOT / 'assets/customer-stay-booking.css'))
    page.add_script_tag(content=SERVICE)
    page.add_script_tag(path=str(ROOT / 'assets/customer-stay-booking.js'))


def run():
    with sync_playwright() as driver:
        launch = {}
        if os.getenv('BITE_TEST_CHROMIUM'):
            launch['executable_path'] = os.environ['BITE_TEST_CHROMIUM']
        browser = driver.chromium.launch(**launch)
        for width in (320, 360, 390, 430):
            page = browser.new_page(viewport={'width': width, 'height': 800})
            # Provide a secure loopback origin for the production idempotency key generator.
            page.route('http://localhost/**', lambda route: route.fulfill(body='<html></html>'))
            page.goto('http://localhost/')
            fixture(page, 'enabled')
            entry = page.get_by_role('button', name='Book Hotels')
            entry.click()
            dialog = page.get_by_role('dialog')
            expect(dialog).to_be_visible()
            assert dialog.evaluate('d=>d.scrollWidth<=d.clientWidth && d.getBoundingClientRect().height>=innerHeight-1')
            dialog.get_by_role('button', name='Find rooms').click()
            result = dialog.get_by_role('button', name='Request this room')
            expect(result).to_be_visible()
            destination = dialog.get_by_role('searchbox')
            destination.fill('unknown')
            expect(result).to_be_hidden()
            destination.fill('test city')
            result.click()
            dialog.get_by_label('Guest name').fill('Fixture customer')
            dialog.get_by_label('Mobile number').fill('9999999999')
            send = dialog.get_by_role('button', name='Send booking request')
            page.evaluate("mode='missing'")
            send.click()
            expect(dialog.get_by_role('status')).to_contain_text('Could not send')
            page.evaluate("mode='normal'")
            send.click()
            expect(dialog.get_by_role('status')).to_contain_text('Request sent')
            assert page.evaluate('ids.length===2 && ids[0]===ids[1]')
            page.evaluate("mode='unavailable'")
            dialog.get_by_role('button', name='Find rooms').click()
            expect(dialog.get_by_role('status')).to_contain_text('Could not check rooms')
            page.keyboard.press('Escape')
            expect(dialog).to_be_hidden()
            expect(entry).to_be_focused()
            entry.click()
            dialog.get_by_role('button', name='Booking support').click()
            assert page.evaluate("window.supportTarget==='support' && !document.querySelector('dialog').open")
            page.close()
            print(f'PASS {width}px: search, filter, quoted offer, retry, support and return')
        page = browser.new_page()
        page.route('http://localhost/**', lambda route: route.fulfill(body='<html></html>'))
        page.goto('http://localhost/?stay_property=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa')
        fixture(page, 'enabled')
        dialog = page.get_by_role('dialog')
        expect(dialog).to_be_visible()
        dialog.get_by_role('button', name='Find rooms').click()
        expect(dialog.get_by_role('button', name='Request this room')).to_be_visible()
        assert page.evaluate("calls.includes('bite_public_target_stay_offers_v1') && !calls.includes('bite_public_stay_availability')")
        page.evaluate("mode='hidden'")
        dialog.get_by_role('button', name='Find rooms').click()
        expect(dialog.get_by_role('status')).to_contain_text('No rooms are available')
        page.evaluate("mode='wrong-target'")
        dialog.get_by_role('button', name='Find rooms').click()
        expect(dialog.get_by_role('status')).to_contain_text('Could not check rooms')
        expect(dialog.get_by_role('button', name='Request this room')).to_have_count(0)
        page.close()
        print('PASS scoped customer link, hidden hotel and wrong-property response')
        page = browser.new_page()
        fixture(page, 'disabled')
        expect(page.locator('[data-open-stay-booking]')).to_be_hidden()
        assert page.evaluate('calls.length===0')
        print('PASS disabled rollout: hidden entry, zero hotel calls')
        browser.close()


if __name__ == '__main__':
    run()
