"""Run on the built zip only. Intercept every request, never access hosted accounts."""
import mimetypes
import os
import sys
from urllib.parse import urlsplit
from zipfile import ZipFile
from playwright.sync_api import sync_playwright, expect

ORIGIN = 'https://biteos.pages.dev'
STUB = r"""
const fixture={calls:[],mode:'new',uid:'',properties:[],signup:''};
window.supabase={createClient(url,key,{auth:options}){
  fixture.options=options;
  if(!key.startsWith('sb_publishable_') || url.includes('%'))throw Error('Unconfigured');
  const result=data=>({data,error:null});
  const user=()=>({id:fixture.uid,email:'test@example.invalid',email_confirmed_at:fixture.mode!=='unverified'});
  return {auth:{
    async getSession(){return result({session:fixture.uid?{user:user()}:null})},
    async getUser(){return result({user:user()})},
    async signInWithPassword(){fixture.uid='owner1';return result({session:{user:user()}})},
    async signUp(o){fixture.signup=o.options.emailRedirectTo;return result({session:null})},
    async signOut(){fixture.uid='';return result(null)}
  },async rpc(name,o){
    if(name==='is_platform_admin')return result(fixture.mode==='admin');
    if(name==='bite_owner_context')return result(fixture.properties);
    if(name!=='bite_start_owner_v1')throw Error('Unexpected operation');
    fixture.calls.push(o);fixture.properties=[{id:'prop1',role:'owner'}];
    if(fixture.mode==='lost')throw Error('lost response');
    return result('prop1');
  },from(t){if(t!=='restaurant_members')throw Error('Unknown read');
    return {select(){return {async eq(){return fixture.mode==='offline'?{error:{}}:result(fixture.mode==='staff'?[{role:'staff'}]:[])}}}}}}
}};
"""


def run(base, candidate):
    with ZipFile(base) as before, ZipFile(candidate) as z:
        for path in before.namelist():
            if path.startswith(('restaurant-os/', 'google')):
                assert before.read(path) == z.read(path), path
        files = {path: z.read(path) for path in z.namelist()}
    assert b'/restaurant-os/customer' not in files['index.html'] + files['sitemap.xml']
    assert b'/start?signin=1' in files['auth-return.html']
    assert b'/stays / 302' in files['_redirects'] and b'/join /start 302' in files['_redirects']
    assert b'%%' not in files['owner-entry/start.js']
    failures = []
    csp = files['_headers'].decode().split('Content-Security-Policy: ')[-1].splitlines()[0]

    def serve(route):
        url = urlsplit(route.request.url)
        if url.netloc == 'cdn.jsdelivr.net' and url.path.endswith('/umd/supabase.js'):
            return route.fulfill(content_type='text/javascript', body=STUB)
        path = url.path.lstrip('/') or 'index.html'
        if path in ('start', 'privacy', 'auth-return'):
            path += '.html'
        if url.netloc not in ('biteos.pages.dev', 'preview.biteos.pages.dev') or path not in files:
            failures.append(url.path)
            return route.abort()
        headers = {'Content-Security-Policy': csp} if path == 'start.html' else {}
        route.fulfill(content_type=mimetypes.guess_type(path)[0], headers=headers, body=files[path])

    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'))
        ctx = browser.new_context(service_workers='block')
        ctx.route('**/*', serve)
        page = ctx.new_page()
        page.set_default_timeout(3000)
        page.on('pageerror', lambda e: failures.append(str(e)))
        loc, js = page.locator, page.evaluate

        def width_ok():
            assert js('document.documentElement.scrollWidth<=innerWidth+1'), js(
                '[innerWidth,document.documentElement.scrollWidth,document.querySelector("h1")?.textContent]')

        def fill(name, value):
            loc(f'[name="{name}"]').fill(value)

        def submit():
            loc('#form [type=submit]').click()

        def login(mode='new', signup=False):
            page.goto(ORIGIN + '/start' + ('' if signup else '?signin=1'))
            js('m=>fixture.mode=m', mode)
            if signup:
                fill('email', 'fixture@example.invalid')
                fill('password', 'test-only-value')
                submit()
                assert js('fixture.signup') == ORIGIN + '/auth-return'
                loc('[data-action=signin]').click()
            fill('email', 'fixture@example.invalid')
            fill('password', 'test-only-value')
            submit()
            assert js('fixture.options.storageKey') == 'bite.web.owner.v1'
            assert not js('fixture.options.detectSessionInUrl')

        for width in (320, 360, 390, 430, 768, 1366):
            page.set_viewport_size({'width': width, 'height': 800})
            page.goto(ORIGIN)
            width_ok()
            assert js('Array.from(document.links).filter(a=>a.hash&&a.origin===location.origin).every(a=>document.getElementById(a.hash.slice(1)))')
            assert loc('nav a.login').get_attribute('href') == '/restaurant-os/'
            assert loc('.hero .start').get_attribute('href') == '/start'
            page.goto(ORIGIN + '/start')
            expect(loc('h1')).to_have_text('Create your account')
            width_ok()
            loc('#language').click()
            expect(loc('h1')).to_have_text('अपना अकाउंट बनाएँ')
            width_ok()
        page.goto(ORIGIN)
        loc('.hero .try').click()
        expect(loc('dialog')).to_be_visible()
        loc('#close').click()
        fill('person', 'QA')
        fill('business', 'Test')
        fill('mobile', '9000000000')
        loc('#lead [type=submit]').click()
        assert loc('#send').get_attribute('href').startswith('https://wa.me/917426819484?text=')
        page.goto('https://preview.biteos.pages.dev/start')
        expect(loc('h1')).to_have_text('Registration unavailable')
        for mode, heading in [('staff','Account already linked'), ('offline','Check your account'),
                              ('admin','Check your account'), ('unverified','Check your account')]:
            login(mode)
            expect(loc('h1')).to_have_text(heading)
            assert not js('fixture.calls.length')
        for kind, mode in [('hotel','new'), ('restaurant','new'), ('hybrid','new'), ('hotel','lost'), ('hotel','switch')]:
            page.set_viewport_size({'width': 320, 'height': 780})
            login(mode, signup=True)
            width_ok()
            loc(f'[value="{kind}"]').check()
            for k, v in dict(owner='Test owner',name='Test property',phone='9000000000',city='Test',address='Test road').items():
                fill(k,v)
            submit()
            if kind != 'restaurant':
                loc('[data-action=add]').click()
                fill('category','Deluxe')
                fill('numbers','101, 101')
                fill('rate','1700')
                submit()
                expect(loc('#result')).to_contain_text('unique')
                fill('numbers','101, 102')
            if kind != 'hotel':
                fill('tables','2')
                fill('menu','Tea, 25, veg\nTea, 30, veg')
                submit()
                expect(loc('#result')).to_contain_text('row 2')
                fill('menu','Tea, 25, veg\nOmelette\t55\tegg\nChicken, 240, non-veg')
            width_ok()
            submit()
            expect(loc('h1')).to_have_text('Review and confirm')
            width_ok()
            if mode == 'switch':
                js("fixture.uid='owner2'")
            submit()
            if mode == 'switch':
                expect(loc('h1')).to_have_text('Check your account')
                assert not js('fixture.calls.length')
                continue
            if mode == 'lost':
                loc('[data-action=check]').click()
                expect(loc('h1')).to_have_text('Account already linked')
            else:
                expect(loc('h1')).to_have_text('Your workspace is ready')
            width_ok()
            assert loc('#fields a.solid').get_attribute('href') == '/restaurant-os/'
            call, = js('fixture.calls')
            setup = call['p_setup']
            assert call['p_actor']=='owner1' and setup['type']==kind
            assert len(setup['rooms']) == (0 if kind=='restaurant' else 2)
            assert len(setup['menu']) == (0 if kind=='hotel' else 3)
            if kind!='hotel':
                assert setup['menu'][-1]['diet']=='nonveg'
            assert not js('localStorage.length')
        browser.close()
    assert not failures, failures
    print('PASS owner setup, session isolation, enquiry, recovery, approvals copy, responsive pages, existing release bytes')


if __name__ == '__main__':
    from check_owner_release_styles import check
    from check_owner_policies import check as check_policies
    run(*sys.argv[1:])
    check(sys.argv[2])
    check_policies(sys.argv[2])
