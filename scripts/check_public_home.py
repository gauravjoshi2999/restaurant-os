"""Run only the new website integration against synthetic in-memory fixtures.
All network requests are intercepted. Never sign in or create a live record.
"""
from pathlib import Path
import os
import sys
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect

src, root = (Path(v).resolve() for v in sys.argv[1:3])
changed = {str(p.relative_to(src)) for p in src.rglob('*') if p.is_file()
           and p.read_bytes() != (root / p.relative_to(src)).read_bytes()}
assert changed == {'_headers', '_redirects', 'robots.txt', 'sitemap.xml', 'restaurant-os/customer.html', 'restaurant-os/contact.html'}
assert (root / '_redirects').read_bytes() == (src / '_redirects').read_bytes().split(b'\n', 1)[1]
assert (root / '_headers').read_bytes().startswith((src / '_headers').read_bytes())
assert all(f'https://biteos.pages.dev/{p}\n' not in (root/'_headers').read_text()
           for p in ['restaurant-os/', 'owner','admin','join'])
assert '/restaurant-os/</loc>' not in (root / 'sitemap.xml').read_text()
assert '/join</loc>' not in (root / 'sitemap.xml').read_text()
doc = (root/'restaurant-os/customer.html').read_text()
assert doc.count("sb.from('customer_support_tickets').insert(") == 1
assert 'window.location.origin+\'/restaurant-os/customer\'' in doc
assert '<iframe' not in doc and 'data-open-stay-booking' not in doc.split('id="homeView"')[1].split('id="menuView"')[0]
base = 'https://preview.invalid'
disabled = False
errors = []
denied = []

# Synthetic, isolated renderer. No auth provider, remote database or checkout.
STUB = r"""
(() => {
 let session = null;
 const listeners=[], tickets=[], requests=[], writes=[], activity=[];
 const id = '00000000-0000-4000-a000-000000000001';
 const offer = {name:'Fixture Inn',address:'Test Town',room_type:'Garden',nightly_rate:1350,property_id:id};
 const ok = data=>({data,error:null});
 function query(table) {
   let filters={};
   const q = new Proxy({}, {get(t,k){
     if(k==='insert')return async record=>{
       writes.push({table,record});
       if (table!=='customer_support_tickets'||!session||record.customer_id!==session.user.id) throw Error('unexpected insert');
       if (window.fixture.delay) await new Promise(r=>window.fixture.finish=r);
       if (window.fixture.fail)throw Error('dropped');
       if (tickets.some(t=>t.id===record.id)) return {error:{code:'23505'}};
       tickets.push({...record,created_at:new Date().toISOString(),status:'Open'});
       if (window.fixture.loseResponse)throw Error('ack dropped');
       return ok(null);
     };
     if(k==='eq') return (a,b)=>{filters[a]=b;return q};
     const rows=()=>tickets.filter(t=>Object.entries(filters).every(([a,b])=>t[a]===b));
     if(k==='maybeSingle'||k==='single')return async()=>ok(table==='customer_support_tickets'?rows()[0]||null:null);
     if(k==='then') return resolve=>resolve(ok(table==='customer_support_tickets'?rows():table==='menu_items'?[{id:'item1',restaurant_id:id,name:'Fixture Dosa',price:120,is_vegetarian:true,is_available:true,category:'South Indian',dietary_type:'veg'}]:[]));
     return ()=>q;
   }});return q;
 }
 const client={
   auth:{onAuthStateChange(fn){listeners.push(fn);return {data:{subscription:{unsubscribe(){}}}}},
     async getSession(){return ok({session})},async getUser(){return ok({user:session?.user})}},
   channel(){return {on(){return this},subscribe(){return this},unsubscribe(){}}},removeChannel(){},
   from:query, async rpc(name,params){
     activity.push(name);
     if(name==='bite_storefront')return ok({restaurants:[{id,name:'Fixture Kitchen',is_open:true,is_active:true,address:'Test Town',serviceable:true,cuisine:'Veg',delivery_enabled:true}],categories:[]});
     if(name==='bite_public_stay_availability')return ok([offer]);
     if(name==='bite_customer_stay_requests')return ok(requests);
     if(name==='bite_customer_stay_request'){
       if(!session)throw Error('no user');
       requests.push({...offer,arrival:params.p_arrival,departure:params.p_departure,status:'pending',id:params.p_request});return ok(params.p_request);
     }
     return ok([]);
   }
 };
 window.supabase={createClient:()=>client};
 window.fixture={activity,writes,tickets,requests,change(uid){
   session=uid?{user:{id:uid,email:'synthetic@example.invalid',user_metadata:{}}}:null;
   for(const cb of listeners)cb(uid?'SIGNED_IN':'SIGNED_OUT',session);
 }};
})();
"""


def offline(route):
    u = urlsplit(route.request.url)
    if u.hostname != 'preview.invalid':
        if route.request.method != 'GET':
            denied.append(u.hostname)
        if u.hostname == 'cdn.jsdelivr.net' and 'supabase' in u.path:
            return route.fulfill(body=STUB, content_type='application/javascript')
        return route.abort()
    path = root/u.path.lstrip('/')
    if path.is_dir():
        path = path/'index.html'
    if not path.suffix:
        path = path.with_suffix('.html')
    assert root in path.resolve().parents
    if disabled and path.suffix == '.html':
        return route.fulfill(content_type='text/html',body=path.read_text().replace('data-rollout="enabled"','data-rollout="disabled"'))
    return route.fulfill(path=path) if path.is_file() else route.abort()


def verify(page):
    page.set_default_timeout(3400)
    page.on('pageerror', lambda err: errors.append(str(err)[:125]))
    page.route('**/*',offline)
    page.goto(base+'/')
    assert not errors, errors
    assert page.locator('html').get_attribute('data-bite-sri-result')=='pass'
    assert page.locator('#restaurantGrid').get_by_text('Fixture Kitchen',exact=True).count()
    page.evaluate('window.documentIdentity="same-customer"')
    def go(place):
        page.locator('#bitePlaces a[data-place="'+place+'"]').click()
        assert page.evaluate('window.documentIdentity')=='same-customer'
        assert page.evaluate('document.body.dataset.place')==place
    page.click('#restaurantGrid .restaurant')
    expect(page.locator('#menuItems')).to_contain_text('Fixture Dosa')
    page.click('#menuItems [data-add]')
    expect(page.locator('#menuItems [data-menu-dec]')).to_be_visible()
    go('stays')
    assert not page.locator('#cartFloating').is_visible()
    go('food')
    expect(page.locator('#cartFloating')).to_be_visible()
    page.click('#restaurantGrid .restaurant')
    expect(page.locator('#menuItems [data-menu-dec]')).to_be_visible()
    page.click('#menuItems [data-menu-dec]')
    go('food')
    for width in [320,360,390,430,1280]:
        page.set_viewport_size({'width':width,'height':844})
        for place in ['food','stays','business','about','contact']:
            go(place)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'), (width,place)
            assert page.evaluate("document.querySelector('#bitePlaces').scrollWidth<=document.querySelector('#bitePlaces').clientWidth"),width
            assert not page.locator('iframe').count()
            if place=='food':
                assert page.locator('#homeView').is_visible()
                assert not page.locator('[data-open-stay-booking]:visible,#biteStayBooking:visible').count()
            if place=='stays':
                assert page.locator('[data-stay-search]').is_visible()
                assert not page.locator('#homeView').is_visible()
            if os.getenv('BITE_RENDER_DIR') and width in (320,390,1280):
                page.screenshot(path=os.path.join(os.environ['BITE_RENDER_DIR'], str(width)+place+'.png'))
    print('Native storefront, same document and mobile routes verified',flush=True)
    go('stays')
    page.click('[data-stay-search] button')
    page.click('[data-stay-results] button')
    expect(page.locator('#authModal')).to_be_visible()
    assert page.evaluate('fixture.requests.length')==0
    page.evaluate("fixture.change('user-a')")
    expect(page.locator('#authModal')).to_be_hidden()
    page.click('[data-stay-results] button')
    page.fill('input[name=guestName]','Synthetic guest')
    page.fill('input[name=phone]','9000000000')
    page.click('[data-stay-request] button')
    expect(page.locator('[data-stay-history]')).to_contain_text('Awaiting hotel confirmation')
    assert page.evaluate('fixture.requests.length')==1
    page.fill('input[name=adults]','3')
    assert not page.locator('[data-stay-results] button').count()
    go('business')
    page.click('.bp-actions [data-place="join"]')
    assert page.evaluate('window.documentIdentity')=='same-customer'
    def fill(text='Please explain the billing setup.'):
        page.select_option('#biteJoinForm select','Hotel')
        page.fill('input[name=businessName]','Synthetic Inn')
        page.fill('input[name=city]','Test Town')
        page.fill('#biteJoinForm textarea',text)
    fill('             ')
    page.click('#biteJoinForm [type=submit]')
    assert not page.evaluate('fixture.writes.length')
    fill()
    page.evaluate('fixture.fail=true')
    page.click('#biteJoinForm [type=submit]')
    expect(page.locator('#bpStatus')).to_contain_text('confirm delivery')
    page.evaluate("""() => {fixture.fail=false;fixture.loseResponse=true;fixture.delay=true;
      const form=document.querySelector('#biteJoinForm');form.requestSubmit();form.requestSubmit()}""")
    page.wait_for_function('!!fixture.finish')
    page.evaluate('fixture.finish()')
    expect(page.locator('#bpStatus')).to_contain_text('Enquiry sent')
    writes = page.evaluate('fixture.writes')
    assert len(writes)==2 and writes[0]==writes[1]
    assert writes[1]['table']=='customer_support_tickets'
    row=writes[1]['record']
    assert row['customer_id']=='user-a' and row['category']=='Other' and row['order_id'] is None
    assert 'Synthetic Inn' in row['subject'] and 'Test Town' in row['message']
    assert page.evaluate('fixture.tickets.length')==1
    page.evaluate("fixture.tickets[0].admin_response='Please confirm your city.'")
    assert not page.evaluate("JSON.stringify([localStorage,sessionStorage,location.href]).includes('Synthetic Inn')")
    page.click('[data-page=join] [data-bite-help]')
    expect(page.locator('#customerSupportList')).to_contain_text('Partner enquiry')
    expect(page.locator('#customerSupportList')).to_contain_text('Please confirm your city.')
    assert page.evaluate('window.documentIdentity')=='same-customer'
    go('business')
    page.click('.bp-actions [data-place="join"]')
    page.click('#bpAnother')
    fill('Different question for this team.')
    page.evaluate('fixture.finish=null;fixture.loseResponse=false')
    page.click('#biteJoinForm [type=submit]')
    page.wait_for_function('!!fixture.finish')
    page.evaluate("fixture.change('user-b')")
    page.evaluate('fixture.finish()')
    expect(page.locator('#bpStatus')).to_be_empty()
    expect(page.locator('#biteJoinForm textarea')).to_have_value('')
    page.evaluate('fixture.change(null)')
    assert page.locator('#bpSignIn').is_visible() and not page.locator('#biteJoinForm').is_visible()
    go('contact')
    page.click('[data-page=contact] .bp-main')
    expect(page.locator('#authModal')).to_be_visible()
    page.evaluate("fixture.change('user-c')")
    expect(page.locator('#customerSupportForm')).to_be_visible()
    assert not page.locator('#customerSupportList').get_by_text('Synthetic Inn',exact=False).count()
    assert page.evaluate('window.documentIdentity')=='same-customer'
    print('Synthetic booking and ticket flow, ownership, retries and delayed response verified',flush=True)
    for path in ['stays','business','join','about','contact','help','privacy','site-map','restaurant-os/customer#hotels']:
        page.goto(base+'/'+path)
        assert page.locator('html').get_attribute('data-bite-sri-result')=='pass'
        assert page.evaluate('document.body.dataset.place')==('stays' if '#' in path else path)
    for url in ['?direct=1#hotels','?code=synthetic#hotels','?payment_id=synthetic#stays','#stay=invalid']:
        page.goto(base+'/restaurant-os/customer'+url)
        assert not page.locator('#biteStayBooking').is_visible()
    page.goto(base+'/stays?utm_source=campaign')
    assert page.locator('[data-stay-search]').is_visible()
    page.goto(base+'/business')
    page.click('.bp-actions [data-place="join"]')
    page.evaluate('BiteWeb.rememberLogin()')
    page.goto(base+'/restaurant-os/customer?code=synthetic')
    page.evaluate("fixture.change('user-d')")
    expect(page.locator('#biteJoinForm')).to_be_visible()
    assert not page.evaluate('fixture.writes.length')
    page.goto(base+'/restaurant-os/customer')
    page.set_viewport_size({'width':390,'height':844})
    page.click('#homeBottomNav [data-place=stays]')
    assert page.locator('#biteStayBooking').is_visible()
    page.click('#homeBottomNav [data-place=business]')
    page.go_back()
    expect(page.locator('#biteStayBooking')).to_be_visible()
    page.go_forward()
    expect(page.locator('[data-page=business]')).to_be_visible()
    assert not errors, errors
    global disabled
    disabled=True
    page.goto(base+'/stays')
    assert page.locator('#biteStayOff').is_visible()
    assert not page.locator('[data-stay-search]').is_visible()
    assert not denied and not errors,(denied,errors)
    print('Entry URLs, SRI, disabled rollout and QR/auth/payment isolation verified',flush=True)


with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    try:
        verify(browser.new_page(service_workers='block'))
    finally:
        browser.close()
