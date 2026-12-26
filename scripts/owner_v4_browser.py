"""Only local fixtures. Block every external request, including WhatsApp."""
import json, mimetypes, subprocess, sys, tempfile
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

def check(browser, root, lang, active):
    page = browser.new_page(viewport={'width':360,'height':800},service_workers="block")
    page.set_default_timeout(4000)
    errors=[]
    page.on('pageerror',lambda error: errors.append(str(error)))
    def stub(route):
        url=urlsplit(route.request.url)
        if url.hostname!='isolated.invalid':
            errors.append('unexpected outbound connection')
            return route.abort()
        path=root/(url.path.lstrip('/')or'index.html')
        assert path.resolve().is_relative_to(root) and path.is_file(), path.name
        body=path.read_bytes()
        if path.name=='owner_pro_hotel_data.json' and active:
            o=json.loads(body)
            o['guest_service_inbox']={'food':[],'assistance':[]}
            for guest in o['guests']:
                guest['phone']='9876500000'
            for s in o['stays']:
                if (s.get('registration') or {}).get('guest_snapshot'):
                    s['registration']['guest_snapshot']['phone']='9876500000'
            body=json.dumps(o).encode()
        route.fulfill(content_type=mimetypes.guess_type(path.name)[0] or 'text/plain',body=body)
    page.route('**/*',stub)
    page.goto('https://isolated.invalid/?embedded=1')
    page.wait_for_function('window.qaOwner?.app?.deskRooms?.()?.total === 7')
    if page.evaluate('window.qaOwner.app.s.uiLanguage')!=lang:
        page.evaluate('window.qaOwner.app.go("language-settings")')
        page.locator('select[name="language"]').select_option(lang)
        page.locator('form[data-form="save-interface-language"] button[type="submit"]').click()
        page.wait_for_function("v=>window.qaOwner.app.s.uiLanguage===v",arg=lang)
        page.evaluate('window.qaOwner.app.go("home")')
    assert page.evaluate('window.qaOwner.app.s.uiLanguage')==lang
    assert page.locator('.ops-stat').count()>=4
    page.locator('.ops-head-actions [data-act="h-booking-new"]').click()
    page.locator('form[data-form="h-booking-save"]').wait_for()
    page.evaluate('window.qaOwner.app.close()')
    assert page.locator('.dial b').inner_text()=='29%'
    page.locator('.room-filters button').nth(1).click()
    assert page.locator('.ops-room').count()==2
    page.locator('.ops-room').first.click()
    page.wait_for_function('window.qaOwner.app.view==="room-detail"')
    link=page.locator('[data-act="h-smart-room-link"]')
    assert link.count()==int(active)
    if active:
        page.evaluate("""() => {
          const q=window.qaOwner, a=q.app;
          q.rpcFixtures.bite_room_guest_issue_v1={token:'a'.repeat(64),expires_at:new Date(Date.now()+300000).toISOString()};
          window.open=(target,where,options)=>{window.testShare={target,where,options}};
          a.copy=text=>{window.testCopy=text};
        }""")
        link.click()
        page.locator('[data-act="confirm-now"]').click()
        share=page.locator('.smart-stay-share')
        share.wait_for()
        assert not page.evaluate('!!window.testShare')
        share.locator('button').first.click()
        page.wait_for_function('!!window.testCopy')
        assert page.evaluate("window.testCopy===location.origin+'/room-guest.html#room='+'a'.repeat(64)")
        share.locator('button').nth(1).click()
        page.wait_for_function('!!window.testShare')
        assert page.evaluate("""()=>{
          const t=window.testShare,u=new URL(t.target);
          return u.origin==='https://wa.me'&&u.pathname==='/919876500000'&&u.searchParams.get('text').endsWith(window.testCopy)
            && t.options==='noopener,noreferrer'&&!JSON.stringify(localStorage).includes('a'.repeat(64))
            &&!JSON.stringify(sessionStorage).includes('a'.repeat(64))&&window.qaOwner.calls.filter(c=>c.name==='bite_room_guest_issue_v1').length===1;
        }""")
        page.evaluate("""()=>{const a=window.qaOwner.app;window.testShare=null;
          window.testStay=a.s.hotel.stays.find(v=>v.roomId===a.p.id&&v.status==='inhouse');window.testStay.status='checkedout';
        }""")
        share.locator('button').nth(1).click()
        assert not page.evaluate('!!window.testShare')
        page.evaluate("""()=>{const a=window.qaOwner.app;
            window.testStay.status='inhouse';a.close();
        }""")
        assert not page.locator('.smart-stay-share').count()
        page.evaluate("""async()=>{const a=window.qaOwner.app;await a.go('hotel-stay',{id:a.s.hotel.stays.find(v=>v.status==='inhouse').id})}""")
        assert page.locator('.smart-stay-actions [data-act="h-smart-room-link"]').count()==1
    print('Smart Room availability, filter and navigation',lang,active,flush=True)
    for width in (320,360,390,430,768,1366):
        page.set_viewport_size({'width':width,'height':900})
        results=page.evaluate('window.qaOwner.audit()')
        failed=[item for item in results if item['actualRoute']!=item['id'] or any(item.get(k) for k in ('issue','error','overflow','missingActions','missingForms'))]
        assert len(results)==71 and not failed, (width,lang,len(results),failed[:3])
        assert not errors, errors[:3]
        print(lang,width,len(results),'routes rendered without page overflow or missing handlers',flush=True)
    page.close()

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as d, sync_playwright() as p:
        subprocess.run([sys.executable,str(Path(__file__).with_name('build_owner_pro_browser_qa.py')),d],check=True)
        browser=p.chromium.launch(executable_path=sys.argv[1] if len(sys.argv)>1 else None)
        check(browser,Path(d)/'public','hi',True)
        check(browser,Path(d)/'public','en',False)
        browser.close()
