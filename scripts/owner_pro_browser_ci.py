"""Chromium acceptance runner for the explicitly isolated GitHub CI service only.

Local interactive review uses the managed Sites preview and CUA. This script
never opens a production URL, uses credentials, or sends business mutations.
"""
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import hashlib
import json
import os
import subprocess
import tempfile
import threading

from playwright.sync_api import sync_playwright
from owner_checkin_mobile_qa import check_mobile_checkin

ROOT = Path(__file__).resolve().parents[1]
WIDTHS = [320, 360, 390, 430, 768, 820, 1024, 1280, 1440, 1600]
CAPTURE_ROUTES = {'home', 'hotel', 'hotel-folio', 'hotel-invoice', 'hotel-group', 'guest-id', 'checkin', 'new-bill', 'orders', 'daily-book', 'purchases', 'inventory', 'payroll', 'settings', 'subscription'}
REFERENCE_SHA = '52b67593964e882809486132a6d906211de18e0cb67c65385581ff017097176b'

def check_legacy_host_layout(page, artifacts):
    """Verify actual outer-grid bounds, hiding and restoration on synthetic data."""
    page.wait_for_function('''() => [...document.getElementById('biteOwnerProfessional').shadowRoot.querySelectorAll('link[rel="stylesheet"]')].every(link=>link.sheet)''')
    checks = []
    for width in [1348, 320, 390, 760, 768, 1600]:
        page.set_viewport_size({'width': width, 'height': 1000})
        for route in ['home', 'hotel', 'pos']:
            page.evaluate('async id => { await window.qaOwner.app.go(id); }', route)
            result = page.evaluate('''() => {
                const parent=document.getElementById('mainApp'),host=document.getElementById('biteOwnerProfessional');
                const p=parent.getBoundingClientRect(),h=host.getBoundingClientRect(),app=host.shadowRoot.getElementById('app'),a=app.getBoundingClientRect();
                return {parentDisplay:getComputedStyle(parent).display,gridColumns:getComputedStyle(parent).gridTemplateColumns,
                    viewportWidth:document.documentElement.clientWidth,parentWidth:p.width,hostWidth:h.width,appWidth:a.width,
                    parentLeft:p.left,hostLeft:h.left,appLeft:a.left,
                    hostOverflow:host.scrollWidth>host.clientWidth+1,bodyOverflow:document.documentElement.scrollWidth>innerWidth+1,
                    legacyHidden:[...parent.querySelectorAll('[data-qa-legacy]')].every(el=>getComputedStyle(el).display==='none')};
            }''')
            checks.append({'width': width, 'route': route, **result})
            assert abs(result['parentWidth']-result['viewportWidth']) <= 1, checks[-1]
            assert abs(result['hostWidth']-result['parentWidth']) <= 1, checks[-1]
            assert abs(result['appWidth']-result['hostWidth']) <= 1, checks[-1]
            assert abs(result['hostLeft']-result['parentLeft']) <= 1, checks[-1]
            assert abs(result['appLeft']-result['hostLeft']) <= 1, checks[-1]
            assert result['legacyHidden'] and not result['hostOverflow'] and not result['bodyOverflow'], checks[-1]
            if width in [390, 1348] and route == 'home':
                page.screenshot(path=str(artifacts / f'legacy-wrapper-{width}-home.png'), full_page=True)
    for width in [390, 1348]:
        page.set_viewport_size({'width': width, 'height': 1000})
        for hidden_style in ['display:none', 'display: none']:
            result = page.evaluate('''style => {
                const main=document.getElementById('mainApp'),before=main.getAttribute('style');main.setAttribute('style',style);
                const hidden=getComputedStyle(main).display==='none'&&document.getElementById('biteOwnerProfessional').getBoundingClientRect().width===0;
                if(before===null)main.removeAttribute('style');else main.setAttribute('style',before);return {hidden};
            }''', hidden_style)
            assert result['hidden'], (width, hidden_style, result)
            checks.append({'width': width, 'guard': hidden_style, **result})
        result = page.evaluate('''() => {
            document.body.classList.add('bite-session-check');
            const hidden=getComputedStyle(document.getElementById('mainApp')).display==='none'&&document.getElementById('biteOwnerProfessional').getBoundingClientRect().width===0;
            document.body.classList.remove('bite-session-check');return {hidden};
        }''')
        assert result['hidden'], (width, 'session guard', result)
        checks.append({'width': width, 'guard': 'session check', **result})
        result = page.evaluate('''() => {
            window.BiteOwnerProfessional.clear();const main=document.getElementById('mainApp');
            return {hostRemoved:!document.getElementById('biteOwnerProfessional'),flagRemoved:!main.hasAttribute('data-owner-professional'),
                classRemoved:!document.body.classList.contains('bite-owner-professional'),parentDisplay:getComputedStyle(main).display,
                gridColumns:getComputedStyle(main).gridTemplateColumns,legacyMainVisible:getComputedStyle(main.querySelector('.main')).display!=='none'};
        }''')
        assert result['hostRemoved'] and result['flagRemoved'] and result['classRemoved'] and result['legacyMainVisible'], result
        assert result['parentDisplay'] == ('block' if width <= 760 else 'grid'), result
        if width > 760:
            assert result['gridColumns'].split()[0] == '252px', result
        checks.append({'width': width, 'guard': 'clear restores legacy', **result})
        page.evaluate('''async () => {
            await window.BiteOwnerProfessional.sync();window.qaOwner.app=window.BiteOwnerProfessional.getApp();
            await window.qaOwner.app.go('home');
        }''')
        page.wait_for_function('window.qaOwner.app.ready("shell")')
    return checks

def check_guest_precheck(browser, base, public):
    """Independent mobile contexts with synthetic responses only. Never contact a hosted API."""
    import secrets
    import shutil
    for ext in ('html','js'):
        name='bite-arrival.'+ext
        shutil.copyfile(ROOT / 'assets' / name,public / name)
    # Keep the CI fixture on loopback, including all fetch requests.
    for path in (public / 'bite-arrival.html', public / 'bite-arrival.js'):
        path.write_text(path.read_text().replace('https://wedbgpybbgsszcmffoha.supabase.co',base))
    token=secrets.token_hex(32)
    submissions=[]
    def respond(route):
        data=route.request.post_data_json
        if data.get('token') != token or submissions:
            return route.fulfill(status=400,json={'unavailable':True})
        if data['action']=='summary':
            return route.fulfill(json=dict(name='Synthetic Hotel',arrival='2030-01-01',departure='2030-01-02',adults=1,children=0,reference='example',terms='Example policy',privacy='Example privacy',revision='example',notice='example'))
        submissions.append(data)
        route.fulfill(json={'submitted':True})
    contexts=[]
    try:
        url=base+'/bite-arrival.html#'+token
        for width in (320,360):
            ctx=browser.new_context(viewport={'width':width,'height':760},is_mobile=True,has_touch=True)
            contexts.append(ctx)
            ctx.route(base+'/functions/v1/bite-precheck',respond)
            page=ctx.new_page()
            page.goto(url)
            page.locator('form').wait_for(state='visible',timeout=5000)
            assert '#' not in page.url
        first=contexts[0].pages[0]
        first.locator('#lang').click()
        for field,value in [('name','Synthetic Guest'),('phone','0000000000'),('city','Synthetic address'),('time','12:00')]:
            first.locator('input[name='+field+'],textarea[name='+field+']').fill(value)
        submit=first.locator('button[type=submit]')
        submit.click()
        first.locator('input[name=last4]').fill('0000')
        first.locator('input[name=masked]').check()
        submit.click()
        first.locator('input[name=policy]').check()
        first.locator('input[name=privacy]').check()
        submit.click()
        first.locator('#done').wait_for(state='visible',timeout=5000)
        assert len(submissions)==1 and submissions[0]['data']['name']=='Synthetic Guest'
        assert submissions[0]['front'] is None and submissions[0]['back'] is None
        second=contexts[1].pages[0]
        second.goto('about:blank')
        second.goto(url)
        second.get_by_text('Link unavailable',exact=False).wait_for(timeout=5000)
        assert not second.locator('form').is_visible()
        print('PASS guest arrival UI with two independent mobile contexts and synthetic transport',flush=True)
    finally:
        for ctx in contexts:
            ctx.close()

def main():
    if os.environ.get('CI') != 'true':
        raise SystemExit('CI only. Use sites-preview and CUA for local browser verification.')
    subprocess.run(['python', str(ROOT / 'scripts/arrival_recovery_browser.py')], check=True)
    reference = ROOT / 'qa/reference/bite-owner-interactive-preview.html'
    assert hashlib.sha256(reference.read_bytes()).hexdigest() == REFERENCE_SHA
    artifacts = ROOT / 'artifacts/owner-professional'
    artifacts.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='bite-owner-pro-') as folder:
        destination = Path(folder)
        subprocess.run(['python', str(ROOT / 'scripts/build_owner_pro_browser_qa.py'), str(destination)], check=True)
        handler = partial(SimpleHTTPRequestHandler, directory=str(destination / 'public'))
        server = ThreadingHTTPServer(('127.0.0.1', 0), handler)
        worker = threading.Thread(target=server.serve_forever, daemon=True)
        worker.start()
        base = f'http://127.0.0.1:{server.server_port}'
        checks = []
        try:
            with sync_playwright() as playwright:
                browser = playwright.chromium.launch()
                check_guest_precheck(browser, base, destination / 'public')
                checkin_widths = check_mobile_checkin(browser, base)
                page = browser.new_page(viewport={'width': 1440, 'height': 1000}, device_scale_factor=1)
                errors = []
                page.on('pageerror', lambda error: errors.append(str(error)))
                page.goto(base + '/?embedded=1')
                page.wait_for_function('window.qaOwner?.app && window.qaOwner.app.ready("shell")')
                routes = page.evaluate('Object.keys(window.qaOwner.app.routes)')
                assert len(routes) == 71, routes
                assert not set(routes) & {'market-comparison','preview-guide','function-explorer','layout-guide','empty-state','loading-state','offline-state'}
                assert 'language-settings' in routes
                visibility = page.evaluate('''async () => {
                    const app = window.qaOwner.app;
                    const previous = app.s.settings.roomService;
                    const visible = () => Array.from(app.dom.querySelectorAll('.menu-item'))
                        .some(button => JSON.parse(button.dataset.args).id === 'room-service');
                    try {
                        app.s.settings.roomService = true;
                        await app.go('more');
                        const enabled = visible();
                        app.s.settings.roomService = false;
                        await app.go('more');
                        return [enabled, visible()];
                    } finally {
                        app.s.settings.roomService = previous;
                        await app.go('home');
                    }
                }''')
                assert visibility == [True, False], ('L120', visibility)

                assert page.locator('[data-act="screen-improvement"]').count() == 0
                for retired in ['market-comparison','preview-guide','function-explorer','loading-state']:
                    page.evaluate('async id => { await window.qaOwner.app.go(id); }', retired)
                    assert page.evaluate('window.qaOwner.app.view') == 'more'
                page.evaluate('async () => { await window.qaOwner.app.go("language-settings"); }')
                assert page.locator('form[data-form="save-interface-language"]').count() == 1
                page.locator('select[name="language"]').select_option('en')
                page.locator('form[data-form="save-interface-language"] button[type="submit"]').click()
                page.wait_for_function('window.qaOwner.app.s.uiLanguage === "en"')
                page.evaluate('async () => { await window.qaOwner.app.go("home"); }')
                assert 'Today’s work' in page.locator('.home-welcome').inner_text()
                # P133: reload the same local fixture, not just its DOM. The selected
                # user/property preference must survive a new app instance.
                page.reload(wait_until='domcontentloaded')
                page.wait_for_function('window.qaOwner?.app && window.qaOwner.app.ready("shell")')
                assert page.evaluate('window.qaOwner.app.s.uiLanguage') == 'en'
                assert 'Today’s work' in page.locator('.home-welcome').inner_text()
                english_date = page.evaluate('window.qaOwner.app.date("2026-11-30")')
                assert not any('\u0900' <= char <= '\u097f' for char in english_date), english_date
                assert '30' in english_date and '2026' in english_date, english_date
                # Reproduce the reported English Rooms screen at phone width.
                # This region contains only system-generated UI, not guest names or room notes.
                page.set_viewport_size({'width': 390, 'height': 900})
                page.evaluate('async () => { await window.qaOwner.app.go("hotel"); }')
                english_board = ' '.join(page.locator('.h-nav, .h-command, .metrics, .h-filters').all_inner_texts())
                for label in ['Rooms & guests', 'Room service', 'New check-in', 'Family / group',
                              'Available rooms', 'Occupied rooms', 'Ready for check-in', 'Arrivals today',
                              'Checkouts today', 'occupied', 'available', 'arriving today']:
                    assert label in english_board, (label, english_board)
                assert not any('\u0900' <= char <= '\u097f' for char in english_board), english_board
                assert page.locator('.h-room .h-room-meta').count() > 0
                for label in page.locator('.h-room .h-room-meta').all_inner_texts():
                    assert not any('\u0900' <= char <= '\u097f' for char in label), label
                page.screenshot(path=str(artifacts / 'english-rooms-390.png'))
                page.set_viewport_size({'width': 1440, 'height': 1000})
                page.evaluate('async () => { await window.qaOwner.app.go("checkin"); }')
                assert page.locator('label').filter(has_text='Guest name').count() > 0
                assert 'Guest & ID' in page.locator('.h-stepper').inner_text()
                assert 'Add both photos.' in page.locator('.h-file-note').inner_text()
                assert not any('\u0900' <= char <= '\u097f' for char in page.locator('.h-summary').inner_text())
                assert page.locator('.h-doc-card input[type="file"][capture="environment"]').count() >= 2
                assert page.locator('.h-doc-card input[type="file"][accept="image/jpeg,image/png,application/pdf"]').count() >= 2
                page.evaluate('async () => { await window.qaOwner.app.go("pos"); }')
                assert 'New bill' in page.locator('#main').inner_text()
                assert 'Open bills' in page.locator('#main').inner_text()
                page.evaluate('async () => { await window.qaOwner.app.go("settings"); }')
                assert 'Business profile' in page.locator('#main').inner_text()
                page.evaluate('async () => { await window.qaOwner.app.go("language-settings"); }')
                page.locator('select[name="language"]').select_option('hi')
                page.locator('form[data-form="save-interface-language"] button[type="submit"]').click()
                page.wait_for_function('window.qaOwner.app.s.uiLanguage === "hi"')
                page.evaluate('async () => { await window.qaOwner.app.go("home"); }')
                assert 'आज का काम' in page.locator('.home-welcome').inner_text()
                page.reload(wait_until='domcontentloaded')
                page.wait_for_function('window.qaOwner?.app && window.qaOwner.app.ready("shell")')
                assert page.evaluate('window.qaOwner.app.s.uiLanguage') == 'hi'
                assert 'आज का काम' in page.locator('.home-welcome').inner_text()
                hindi_date = page.evaluate('window.qaOwner.app.date("2026-11-30")')
                assert any('\u0900' <= char <= '\u097f' for char in hindi_date), hindi_date
                assert '30' in hindi_date and '2026' in hindi_date, hindi_date
                print('PASS P133 English/Hindi Settings choice survives reload; shared date presentation follows language.',flush=True)
                page.evaluate('async () => { await window.qaOwner.app.go("hotel"); }')
                hindi_board = page.locator('.h-command').inner_text()
                assert 'कमरे और मेहमान' in hindi_board and 'कमरे भरे' in hindi_board and 'नया चेक-इन' in hindi_board, hindi_board
                page.evaluate('async () => { await window.qaOwner.app.go("settings"); }')
                assert 'होटल की जानकारी' in page.locator('#main').inner_text()
                assert not [c for c in page.evaluate('window.qaOwner.calls') if c['name'] in ['bite_owner_subscription_catalog','bite_property_trial_usage','bite_owner_subscription_history']], 'Home must not wait for plan or billing reports'
                # Measure actual synthetic server reads across compatible Owner screens,
                # rather than merely checking whether a loading animation is visible.
                workspace_reads = page.evaluate('''async () => {
                    const q=window.qaOwner,a=q.app,counts={};
                    for(const [module,rpc,routes] of [
                      ['hotel','bite_owner_pro_hotel_workspace',['hotel','reservations','guest-register']],
                      ['operations','owner_operations_workspace',['daily-book','expenses','cashbook']],
                      ['restaurant','bite_owner_restaurant_contract_v1',['pos','menu','held-bills']],
                      ['shell','bite_owner_professional_preferences',['home','more','language-settings']]
                    ]){
                      a.invalidate(module);
                      const before=q.calls.filter(c=>c.name===rpc).length;
                      for(const route of routes){
                        await a.go(route);
                        if(a.view!==route||a._errors[module]||!a.ready(module))throw Error('Workspace not ready: '+route);
                      }
                      const shared=q.calls.filter(c=>c.name===rpc).length-before;
                      await a.reload(module);
                      const forced=q.calls.filter(c=>c.name===rpc).length-before;
                      counts[module]={shared,forced};
                    }
                    return counts;
                }''')
                assert all(v == {'shared': 1, 'forced': 2} for v in workspace_reads.values()), workspace_reads
                print('PASS shared workspace read counts (3 pages, one shared read, one forced refresh):', workspace_reads, flush=True)
                # Exercise the exact reported route sequence in actual Chromium.
                # The data transport is synthetic and read-only; no order is issued.
                fast_switch = page.evaluate('''async () => {
                    const q=window.qaOwner,a=q.app,rpc='bite_owner_restaurant_contract_v1';
                    const count=()=>q.calls.filter(c=>c.name===rpc).length;
                    const main=()=>document.getElementById('biteOwnerProfessional').shadowRoot.getElementById('main');
                    const open=async(id,p={})=>{
                        await a.go(id,p);
                        if(a.view!==id||!a.ready('restaurant')||a._errors.restaurant||a._pageError||main().querySelector('.state-skeleton'))throw Error('Route not usable: '+id);
                    };
                    a.invalidate('restaurant');const initial=count();
                    await open('new-bill');
                    if(!main().querySelector('.r-menu-grid button[data-act="r-item"]'))throw Error('POS menu missing');
                    await open('orders');
                    if(!main().querySelector('.r-order-board'))throw Error('Online queue missing');
                    const cold=count()-initial;
                    await open('new-bill');await open('orders');
                    const warm=count()-initial;
                    const id=a.s.restaurant.orders[0]?.id;if(!id)throw Error('Expected synthetic order');
                    await open('order-detail',{id});await open('orders');
                    const detail=count()-initial;
                    await open('pos-history');const full=count()-initial;
                    if(!a.s.restaurant.bills.length)throw Error('Full ledger missing');
                    await open('new-bill');await open('orders');const covered=count()-initial;
                    return {cold,warm,detail,full,covered};
                }''')
                assert fast_switch == {'cold':2,'warm':2,'detail':2,'full':3,'covered':3}, fast_switch
                print('PASS independent New POS Bill and Bite orders read reuse, cached detail and complete receipt history:',fast_switch,flush=True)
                # P126: capture an actual pending scoped report request, then retire
                # its workspace. An old export action and late response must fail closed.
                # This simulates the scope boundary in memory; production switches reload.
                report_switch = page.evaluate('''async () => {
                    const q=window.qaOwner,a=q.app,oldProperty=q.access.property,oldRpc=a.ctx.sb.rpc;
                    await a.go('reports');
                    const scope=a.scope(),host=document.getElementById('biteOwnerProfessional');
                    let release,started,exports=0,pending;
                    const gate=new Promise(resolve=>release=resolve);
                    const began=new Promise(resolve=>started=resolve);
                    try{
                        a.download=()=>{exports++;};
                        a.ctx.sb.rpc=async(name,args)=>{
                            if(name==='owner_operations_workspace'&&args.p_property===scope.propertyId){started(args);await gate;}
                            return oldRpc(name,args);
                        };
                        pending=a.reload('operations').then(()=>null,error=>error.code||error.message);
                        const args=await began;
                        q.access.property={...oldProperty,id:'f6300000-0000-4000-8000-000000000001'};
                        const oldScopeCurrent=a.current(scope);
                        await a.dispatch('action','op-export',{kind:'report'},null);
                        window.BiteOwnerProfessional.clear();
                        release();
                        const late=await pending;
                        return {oldScopeCurrent,exports,oldHostRemoved:!host.isConnected,late,originalProperty:args.p_property===scope.propertyId};
                    }finally{
                        release();
                        if(pending)await pending;
                        a.ctx.sb.rpc=oldRpc;q.access.property=oldProperty;
                        window.BiteOwnerProfessional.clear();
                        await window.BiteOwnerProfessional.sync();
                        q.app=window.BiteOwnerProfessional.getApp();
                        await q.app.go('home');
                    }
                }''')
                assert report_switch == {'oldScopeCurrent':False,'exports':0,'oldHostRemoved':True,'late':'BITE_STALE_SCOPE','originalProperty':True}, report_switch
                print('PASS P126 delayed report response and stale export blocked; old host retired:',report_switch,flush=True)
                host_checks = check_legacy_host_layout(page, artifacts)
                print(f'PASS Owner Professional legacy wrapper: {len(host_checks)} full-width, hidden-session and unmount checks.', flush=True)
                for width in WIDTHS:
                    page.set_viewport_size({'width': width, 'height': 1000})
                    for route in routes:
                        page.evaluate('async id => { const q=window.qaOwner;await q.app.go(id,q.routeParams[id]||{}); }', route)
                        result = page.evaluate('''() => {
                            const q=window.qaOwner,a=q.app,s=document.getElementById('biteOwnerProfessional').shadowRoot,m=s.getElementById('main');
                            return {route:a.view,issues:a.issues,loadError:a._errors[a.routes[a.view].module]||null,
                              overflow:m.scrollWidth>m.clientWidth+1,
                              bodyOverflow:document.documentElement.scrollWidth>innerWidth+1,
                              missingContent:[...(q.requiredMarkup[a.view]||[]).filter(selector=>!m.querySelector(selector)),...(q.requiredText[a.view]&&!m.textContent.includes(q.requiredText[a.view])?['Expected invoice number']:[])],
                              missingActions:[...s.querySelectorAll('[data-act]')].map(n=>n.dataset.act).filter(id=>!a.actions[id]),
                              missingForms:[...s.querySelectorAll('form[data-form]')].map(n=>n.dataset.form).filter(id=>!a.forms[id])};
                        }''')
                        checks.append({'width': width, 'expectedRoute': route, **result})
                        if route in CAPTURE_ROUTES:
                            page.screenshot(path=str(artifacts / f'{width}-{route}.png'), full_page=True)
                # The application performs no backend writes in this harness;
                # these controls must open authentic editors and review dialogs.
                # Verify keyboard focus in a real dialog, closing, and navigation.
                page.set_viewport_size({'width': 390, 'height': 900})
                page.evaluate('window.qaOwner.app.go("home")')
                page.locator('.property-button').click()
                assert page.locator('dialog[open]').count() == 1
                assert page.evaluate('document.getElementById("biteOwnerProfessional").shadowRoot.activeElement !== null')
                page.screenshot(path=str(artifacts / '390-property-dialog.png'), full_page=True)
                page.get_by_role('button', name='बंद करें', exact=True).click()
                assert page.locator('dialog[open]').count() == 0
                # Open real inner editors/review dialogs without submitting writes.
                dialog_cases = [('operating-hours','zone-edit','form[data-form="save-zone"]'),('support','ticket-new','form[data-form="ticket-create"]'),
                                ('notification-settings','device-test-open','[data-act="device-test-send"]'),('expenses','op-expense-edit','form[data-form="op-expense-save"]'),
                                ('purchases','op-purchase-edit','form[data-form="op-purchase-save"]'),('inventory','op-stock-edit','form[data-form="op-stock-save"]'),
                                ('staff','op-staff-edit','form[data-form="op-staff-save"]'),('room-detail','h-room-note','form[data-form="h-room-note-save"]')]
                for width in [320,390,1440]:
                    page.set_viewport_size({'width':width,'height':900})
                    for route,action,expected_content in dialog_cases:
                        page.evaluate('async id=>{const q=window.qaOwner;await q.app.go(id,q.routeParams[id]||{});}',route)
                        page.locator(f'[data-act="{action}"]').first.click()
                        assert page.locator('dialog[open]').count()==1, (width,route,action)
                        assert page.locator('dialog[open]').locator(expected_content).count()==1, (width,route,action,'Expected editor content missing')
                        detail=page.evaluate('''()=>{const a=window.qaOwner.app,s=document.getElementById('biteOwnerProfessional').shadowRoot,d=s.getElementById('dialog');return {dialog: true,route:a.view,issues:[],loadError:null,overflow:d.scrollWidth>d.clientWidth+1,bodyOverflow:document.documentElement.scrollWidth>innerWidth+1,missingActions:[...d.querySelectorAll('[data-act]')].map(n=>n.dataset.act).filter(id=>!a.actions[id]),missingForms:[...d.querySelectorAll('form[data-form]')].map(n=>n.dataset.form).filter(id=>!a.forms[id])};}''')
                        checks.append({'width':width,'expectedRoute':route,'action':action,**detail})
                        page.screenshot(path=str(artifacts/f'{width}-dialog-{action}.png'),full_page=True)
                        page.get_by_role('button',name='बंद करें',exact=True).click()
                        assert page.locator('dialog[open]').count()==0
                # Audit every registered route in English at the reported phone width.
                # This synthetic read-only pass reports candidate UI text, not real guest data.
                # Do not silently treat bilingual language choices or business content as translation failures.
                page.set_viewport_size({'width': 390, 'height': 900})
                page.evaluate('async () => { await window.qaOwner.app.go("language-settings"); }')
                page.locator('select[name="language"]').select_option('en')
                page.locator('form[data-form="save-interface-language"] button[type="submit"]').click()
                page.wait_for_function('window.qaOwner.app.s.uiLanguage === "en"')
                for mobile_width in (320, 360, 390, 430):
                    page.set_viewport_size({'width': mobile_width, 'height': 900})
                    page.evaluate('async () => { await window.qaOwner.app.go("notification-settings"); }')
                    panel = page.locator('[data-device-panel]')
                    assert panel.is_visible(), mobile_width
                    assert not any('\u0900' <= char <= '\u097f' for char in panel.inner_text()), (mobile_width, panel.inner_text())
                page.set_viewport_size({'width': 390, 'height': 900})
                english_audit = []
                for route in routes:
                    result = page.evaluate(r'''async id => {
                        const q=window.qaOwner,a=q.app,start=performance.now(),before=q.calls.length;
                        await a.go(id,q.routeParams[id]||{});
                        const s=document.getElementById('biteOwnerProfessional').shadowRoot,m=s.getElementById('main');
                        const candidates=new Set();
                        const protectedSelector='.record-main,.record-title,.record-meta,.h-stay-identity,.order-card,.guest-profile,.data-table tbody,.invoice-preview,.receipt-preview,[data-bite-user-value]';
                        for(const el of m.querySelectorAll('h1,h2,h3,h4,button,label,legend,th,.note span,.metric-label,.metric-note,.eyebrow,.h-section-title')){
                            if(el.closest(protectedSelector)||el.getClientRects().length===0)continue;
                            const nodes=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
                            while(nodes.nextNode()){
                                const node=nodes.currentNode,parent=node.parentElement;
                                if(parent?.closest(protectedSelector)||parent?.closest('option,textarea,input'))continue;
                                const value=(node.nodeValue||'').trim();
                                if(/[\u0900-\u097f]/u.test(value))candidates.add(value);
                            }
                        }
                        const module=a.routes[a.view].module;
                        return {route:a.view,expectedRoute:id,language:a.s.uiLanguage,ready:a.ready(module),
                            loadError:a._errors[module]||a._pageError||null,
                            overflow:m.scrollWidth>m.clientWidth+1,
                            bodyOverflow:document.documentElement.scrollWidth>innerWidth+1,
                            syntheticElapsedMs:Math.round(performance.now()-start),syntheticRpcCalls:q.calls.length-before,
                            reviewCandidates:[...candidates].sort()};
                    }''', route)
                    english_audit.append(result)
                assert len(english_audit) == len(routes)
                english_route_failures = [row for row in english_audit if row['route'] != row['expectedRoute'] or row['language'] != 'en' or not row['ready'] or row['loadError'] or row['overflow'] or row['bodyOverflow']]
                english_report = {'scope': 'Synthetic authenticated Owner fixture, 390px viewport; not physical-device latency or full translation certification', 'routes': len(english_audit), 'route_failures': english_route_failures, 'routes_with_review_candidates': sum(bool(row['reviewCandidates']) for row in english_audit), 'checks': english_audit}
                print('English mobile audit:', json.dumps({'routes':english_report['routes'],'routes_with_review_candidates':english_report['routes_with_review_candidates'],'route_failures':len(english_route_failures)}), flush=True)
                (artifacts / 'english-owner-audit.json').write_text(json.dumps(english_report, ensure_ascii=False, indent=2))
                assert not english_route_failures, json.dumps(english_route_failures, ensure_ascii=False)
                # Read-only approved reference screenshots for visual comparison.
                # Target the actual authenticated views with read-only, synthetic departure statuses.
                page.evaluate("""async () => {
                  const q=window.qaOwner,h=q.rpcFixtures.bite_owner_pro_hotel_workspace;
                  h.departures={rooms:{},owner_delay:30,checkout:'11:00',audit_time:'02:00',auto_extend:false,smart_extend:false,policy:{},revision:null};
                  h.server_time=new Date().toISOString();
                  const x=new Date(Date.now()+19800000).toISOString().slice(0,10);
                  h.stays.filter(s=>s.status==='in_house').forEach((s,i)=>{
                    s.departure=x;s.day_use=false;s.expected_checkout_at=new Date(Date.now()+(i===0?-100:25)*60000).toISOString();
                    h.departures.rooms[s.id]={extension_time:'11:00',locked:false,next:i===0?new Date(Date.now()+300000).toISOString():null,reviewed:true};
                  });
                  await q.app.go('hotel');await q.app.reload('hotel');
                }""")
                for width in [320,360,390,430,768,1280]:
                    page.set_viewport_size({'width':width,'height':900})
                    page.evaluate("async lang=>{qaOwner.app.s.uiLanguage=lang;await qaOwner.app.go('hotel')}",'en' if width in [360,1280] else 'hi')
                    assert page.locator('.dep-card').count() >= 2, (width,'departure alerts')
                    assert not page.locator('.dep-card,.dep-desk,.dep-card button').evaluate_all('(items)=>items.filter(el=>el.scrollWidth>el.clientWidth+2).map(el=>el.className)'), (width,'departure overflow')
                    page.screenshot(path=str(artifacts/f'{width}-departures.png'),full_page=True)
                    for selector in ['h-dep-policy','h-decision','h-dep-review']:
                        page.locator(f'[data-act="{selector}"]').first.click(timeout=3500)
                        dialog=page.locator('dialog[open]')
                        assert dialog.count()==1 and dialog.evaluate('d=>d.scrollWidth<=d.clientWidth+2'),(width,selector)
                        if selector=='h-dep-policy':
                            assert not dialog.locator('input[name=auto]').is_checked()
                            dialog.locator('button[type=submit]').click()
                            assert not page.locator('dialog[open] input[name=auto]').count(), 'Expected policy confirmation'
                        page.keyboard.press('Escape')
                    if width==390:
                        for op in ['late','extend','left','hold']:
                            page.locator('[data-act=h-decision][data-args*="'+op+'"]').first.click(timeout=3500)
                            dialog=page.locator('dialog[open]')
                            dialog.locator('[name=reason]').fill('Synthetic check')
                            if op=='late':
                                dialog.locator('[name=until]').fill('23:59')
                            dialog.locator('button[type=submit]').click()
                            assert not page.locator('dialog[open] [name=reason]').count(),op
                            assert 'Synthetic check' in page.locator('dialog[open]').inner_text(),op
                            page.keyboard.press('Escape')
                assert not errors,errors
                print('Departure desk verified across six widths with owner policy off and confirmation before writes')
                ref = browser.new_page(viewport={'width': 1440, 'height': 1000})
                ref.goto(base + '/reference.html')
                ref.screenshot(path=str(artifacts / 'reference-1440-home.png'), full_page=True)
                ref.set_viewport_size({'width': 390, 'height': 900})
                ref.screenshot(path=str(artifacts / 'reference-390-home.png'), full_page=True)
                browser.close()
            failed = [row for row in checks if row['route'] != row['expectedRoute'] or row['issues'] or row['loadError'] or row['overflow'] or row['bodyOverflow'] or row['missingActions'] or row['missingForms'] or row.get('missingContent')]
            report = {'reference_sha256': REFERENCE_SHA, 'scope': 'synthetic read-only frontend; database semantics tested separately', 'widths': WIDTHS, 'route_renders': sum(not row.get('dialog') for row in checks), 'inner_dialog_checks': sum(bool(row.get('dialog')) for row in checks), 'checkin_mobile_widths': checkin_widths, 'legacy_host_checks': host_checks, 'english_owner_audit': english_report, 'runtime_errors': errors, 'failures': failed, 'checks': checks}
            (artifacts / 'browser-evidence.json').write_text(json.dumps(report, ensure_ascii=False, indent=2))
            assert not errors, errors
            assert not failed, json.dumps(failed, ensure_ascii=False, indent=2)
            print(f'PASS Owner Professional: {report["route_renders"]} route renders at 10 widths; {report["inner_dialog_checks"]} inner-dialog checks; registered handlers; no horizontal page overflow.')
        finally:
            server.shutdown()
            server.server_close()

if __name__ == '__main__':
    main()
