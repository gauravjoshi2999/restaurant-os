"""Front desk and business-day audit. Block all external requests and financial writes."""
import json, os, sys, mimetypes
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve()/'public'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
    page = browser.new_page(viewport={'width':360,'height':800}, service_workers='block')
    page.set_default_timeout(5000)
    errors = []
    page.on('pageerror',lambda e:errors.append(str(e)))
    def serve(route):
        u = urlsplit(route.request.url)
        if u.hostname != 'desk.invalid': return route.abort()
        f = (root/(u.path[1:] or 'index.html')).resolve()
        assert f.is_relative_to(root) and f.is_file()
        data = f.read_bytes()
        if f.name == 'owner_pro_hotel_data.json':
            h = json.loads(data)
            h['server_time'] = '2026-11-30T10:59:59+05:30'
            h['tasks'].append(dict(h['tasks'][0],assigned_to=None,status='pending',id='test-open',owner_title='Clean 106',room_id=h['rooms'][5]['id']))
            h['owner_events'][0].update(kind='charge_edit',reason='<b>test correction</b>')
            data = json.dumps(h).encode()
        if f.name == 'owner_pro_operations_data.json':
            o = json.loads(data)
            def row(kind,amount,source='hotel',method=None,day='2026-11-29',**kw):
                return dict(kind=kind,amountPaise=amount,source=source,method=method,day=day,**kw)
            o['ledger']=[row('sale',111100),row('sale',22200,'pos'),row('collection',50000,method='cash'),
                row('collection',42000,method='upi'),row('collection',1200,method='cash',depositApplied=True),
                row('refund',3000),row('expense',7000),row('sale',999900,day='2026-11-28')]
            o['cashClosings']=[dict(day='2026-11-29',status='closed',expectedPaise=40000,countedPaise=30000,variancePaise=-10000,note='Drawer short')]
            data = json.dumps(o).encode()
        route.fulfill(body=data,content_type=mimetypes.guess_type(f.name)[0] or 'text/plain')
    page.route('**/*',serve)
    page.goto('https://desk.invalid/?embedded=1')
    page.wait_for_function('window.qaOwner?.app?.deskRooms?.()?.total===7')
    page.evaluate("window.A=qaOwner.app")
    def go(name):
        page.evaluate('name=>A.go(name)',name)
    def act(name):
        return page.locator('[data-act="'+name+'"]')
    def room(number):
        return page.locator('article.h-room').filter(has=page.locator('.h-room-number',has_text=str(number)))
    def quick(number,action):
        r=room(number)
        r.locator('.h-quick:not([open]) summary').click()
        r.locator('.h-quick [data-act="'+action+'"]').click()
    def close():
        page.evaluate('A.close()')
    go('hotel')
    for action,form in [('h-amend','h-amend-review'),('h-extra','h-extra-save'),('h-payment','h-payment-save'),('h-move','h-move-review')]:
        go('hotel')
        quick(103,action)
        page.locator('form[data-form="'+form+'"]').wait_for()
        assert page.locator('form[data-form="'+form+'"] [name="id"]').input_value()==page.evaluate("A.s.hotel.stays.find(s=>s.roomId===A.s.hotel.rooms[2].id&&s.status==='inhouse').id")
        close()
        print('Correct stay',action)
    go('hotel')
    quick(103,'h-checkout-start')
    page.wait_for_function("A.view==='checkout'&&A.s.hotel.checkout.ids.length===1")
    assert page.evaluate('A.s.hotel.checkout.ids[0]===qaOwner.hotel.stays[0].id')
    go('hotel')
    room(103).locator('[data-act=h-open-folio]').click()
    page.locator('.h-ledger-strip').wait_for()
    assert [v.replace(',','').strip() for v in page.locator('.h-ledger-strip strong').all_text_contents()][:3]==[page.evaluate('x=>A.moneyPaise(x)',x).replace(',','').strip() for x in [100000,20000,80000]]
    page.locator('.h-folio-review button').click()
    page.wait_for_function("A.view==='hotel-group'")
    print('Folio, active room checkout and group account')
    go('hotel')
    quick(105,'h-hk-edit')
    assert page.locator('form[data-form=h-hk-save] select[name=roomId]').input_value()==page.evaluate('qaOwner.hotel.rooms[4].id')
    close()
    act('h-unassigned').click()
    page.wait_for_function("A.view==='housekeeping'")
    assert page.locator('.h-service-card').count()==1 and 'Clean 106' in page.locator('.h-service-card').inner_text()
    page.locator('.h-service-card [data-act=h-hk-edit]').click()
    assert page.locator('form[data-form=h-hk-save] select[name=roomId]').input_value()==page.evaluate('qaOwner.hotel.rooms[5].id')
    close()
    print('Cleaning assigned to selected room and open list isolated')
    go('hotel')
    act('h-board-late').click()
    assert page.locator('article.h-room').count()==2
    act('h-board-status').first.click()
    page.locator('[data-change=h-board-date]').fill('2026-12-01')
    assert page.locator('article.h-room .h-quick').count()==0
    assert page.locator('article.h-room [data-act=h-open-folio]').count()==0
    print('Overdue filter, projected rooms never show active financial actions')
    room(105).locator('[data-act=h-booking-new]').click()
    assert page.locator('form[data-form=h-booking-save] [name=arrival]').input_value()=='2026-12-01'
    assert page.locator('form[data-form=h-booking-save] [name=departure]').input_value()=='2026-12-02'
    close()
    page.evaluate('A.s.hotel.filters.date=A.today')
    for lang in ('en','hi'):
        page.evaluate('lang=>{A.s.uiLanguage=lang}',lang)
        for width in [320,360,390,430,768,1366]:
            page.set_viewport_size(dict(width=width,height=820))
            go('hotel')
            room(103).locator('summary').first.click()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            act('h-day-audit').first.click()
            audit=page.locator('.h-night')
            audit.wait_for()
            assert audit.evaluate('n=>n.scrollWidth<=n.clientWidth+1'), width
            text=audit.inner_text().replace(',','')
            assert '2026-11-29' in text and 'Drawer short' in text and '9999' not in text, text
            for amount in [133300,50000,42000,-10000,7000,3000]:
                assert page.evaluate('x=>A.moneyPaise(x)',amount).replace(',','') in text, (text,amount)
            assert not audit.locator('li b').count() and '<b>test correction</b>' in audit.locator('li').first.text_content()
            audit.locator('[data-act=h-day-audit]').last.click()
            page.wait_for_function("document.getElementById('biteOwnerProfessional').shadowRoot.querySelector('.h-night')?.innerText.includes('2026-11-28')")
            assert '9999' in audit.inner_text().replace(',','') and '1333' not in audit.inner_text().replace(',','')
            close()
            print('Day report, previous date, variance, no duplicate deposit',lang,width)
    for view in ('daily-book','cashbook'):
        go('hotel')
        act('h-day-audit').first.click()
        page.locator('.h-night [data-act=h-day-audit]').last.click()
        page.locator('.h-night [data-act=op-audit-source][data-args*="'+view+'"]').click()
        page.wait_for_function('name=>A.view===name&&A.ready("operations")',arg=view)
        if view=='daily-book':
            assert page.evaluate("A.s.period.from===A.s.period.to&&A.s.period.to==='2026-11-28'")
        else:
            assert page.locator('[name=cashDay]').input_value()=='2026-11-28'
    print('Previous day retained when opening Daily Book or Cashbook')
    go('hotel')
    page.evaluate("qaOwner.hotel.server_time='2026-11-30T11:00:00+05:30'")
    act('h-day-audit').first.click()
    page.locator('.h-night').wait_for()
    assert '2026-11-30' in page.locator('.h-night').inner_text()
    close()
    page.evaluate("qaOwner.operations.rights.finance=false")
    act('h-day-audit').first.click()
    page.locator('dialog [data-act=h-day-audit]').wait_for()
    assert page.locator('.h-night').count()==0
    close()
    page.evaluate("window.oldCan=A.can;A.can=function(x){return !['perm:folios','finance','perm:payment_entry'].includes(x)&&oldCan.call(A,x)};A.refresh()")
    assert act('h-day-audit').count()==0 and not page.locator('.h-quick [data-act=h-payment]').count()
    assert page.evaluate("!qaOwner.calls.some(x=>/command|_save$|_submit$/.test(x.name))")
    assert not errors,errors
    print('11 AM boundary and missing finance rights fail closed, zero writes')
    browser.close()
