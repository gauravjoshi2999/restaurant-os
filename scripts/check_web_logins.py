"""Offline tests of the assembled HTML. All requests are intercepted before navigation."""
import os
import sys
import mimetypes
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile
from playwright.sync_api import sync_playwright,expect

origin='https://biteos.pages.dev'
food='/restaurant-os/customer'
desk='/restaurant-os/'
admin=desk+'?bite_app=admin'
shop='00000000-0000-4000-a000-000000000001'
stub=r"""
(() => {
 const ok=data=>({data,error:null});
 const shop='00000000-0000-4000-a000-000000000001';
 window.probe={sent:[],reads:[],out:[],options:null};
 window.supabase={createClient(_url,_key,{auth:options}){
   probe.options=options;
   const k=options.storageKey;
   const who=()=>localStorage.getItem(k);
   const user=()=>who()?{id:who(),email:'fixture@example.invalid',user_metadata:{},app_metadata:{}}:null;
   const session=()=>who()?{user:user()}:null;
   const listeners=[];
   function signal(e){for(const fn of listeners)fn(e,session())}
   const auth={
     onAuthStateChange(fn){listeners.push(fn);return {data:{subscription:{unsubscribe(){}}}}},
     async getSession(){return ok({session:session()})},
     async getUser(){if(who()==='network')return {error:{message:'offline'}};
       return ok({user:who()==='stale'?{id:'changed'}:user()})},
     async signOut(o){probe.out.push(o?.scope);localStorage.removeItem(k);signal('SIGNED_OUT');return ok(null)},
     async signInWithPassword(o){localStorage.setItem(k,o.email.split('@')[0]);return ok({session:session()})},
     async signInWithOAuth(o){probe.sent.push(o.options.redirectTo);return ok(null)},
     async resetPasswordForEmail(_,o){probe.sent.push(o.redirectTo);return ok(null)},
     async signUp(o){probe.sent.push(o.options.emailRedirectTo);return ok({session:null})},
     async verifyOtp(){return {error:{message:'expired'},data:{session:null}}},
     async exchangeCodeForSession(){return {error:{message:'invalid'},data:{session:null}}}
   };
   if(options.detectSessionInUrl && location.hash.includes('type=recovery') && location.hash.includes('access_token=fixture&')){
     localStorage.setItem(k,'reset');setTimeout(()=>signal('PASSWORD_RECOVERY'),20);
   }
   function from(table){
     probe.reads.push(table);
     let data=[];
     if(table==='restaurant_members'&&who()==='owner') data=[{role:'owner',restaurant_id:shop,user_id:'owner'}];
     if(table==='restaurants'&&who()==='owner')data=[{id:shop,name:'Fixture'}];
     let q=new Proxy({}, {get(_,key){
       if(['insert','update','upsert','delete'].includes(key))return ()=>{throw Error('write blocked')};
       if(key==='then')return (resolve)=>resolve(ok(data));
       if(key==='single'||key==='maybeSingle')return async()=>ok(data[0]||null);
       return ()=>q
     }});return q;
   }
   const channel=()=>({on(){return this},subscribe(){return this},unsubscribe(){}});
   return {auth,from,channel,removeChannel(){},functions:{invoke:async()=>ok({})},
    async rpc(name){
      probe.reads.push(name);
      if(name==='is_platform_admin')return ok(who()==='admin');
      if(name==='bite_owner_context')return ok(who()==='staff'?[{id:shop,role:'manager',name:'Fixture',outlets:[],capabilities:[]}]:[]);
      if(name==='bite_storefront')return ok({restaurants:[{id:shop,name:'Fixture',is_open:true,is_active:true,serviceable:true}],menu_items:[]});
      return ok([]);
    }};
 }};
})();
"""
with ZipFile(sys.argv[1]) as arc:
    files={n:arc.read(n) for n in arc.namelist()}
assert len(files)==700
errors=[]
blocked=[]


def offline(route):
    req=route.request
    u=urlsplit(req.url)
    if req.method!='GET':
        blocked.append(req.method)
        return route.abort()
    if u.hostname=='cdn.jsdelivr.net' and 'supabase-js' in u.path:
        return route.fulfill(body=stub,content_type='application/javascript')
    if u.hostname.endswith('.supabase.co') and u.path=='/auth/v1/settings':
        return route.fulfill(json={'external':{'google':True}},headers={'Access-Control-Allow-Origin':origin})
    if u.hostname!='biteos.pages.dev':
        return route.abort()
    key=u.path[1:]
    if not key or key.endswith('/'):key+='index.html'
    if not Path(key).suffix:key+='.html'
    if key not in files:
        return route.abort()
    return route.fulfill(body=files[key],content_type=mimetypes.guess_type(key)[0] or 'application/octet-stream')


with sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
    ctx=b.new_context(viewport={'width':360,'height':780},service_workers='block')
    ctx.route('**/*',offline)
    p=ctx.new_page()
    p.set_default_timeout(4700)
    p.on('pageerror',lambda e:errors.append(str(e)[:145]))

    def go(path):
        p.goto(origin+path)
        if not path.startswith('/auth-return'):
            assert p.locator('html').get_attribute('data-bite-sri-result')=='pass',errors
        assert not errors,errors

    def read(expr):
        return p.evaluate(expr)

    def sign_in(actor):
        p.fill('#authEmail',actor+'@example.invalid')
        p.fill('#authPassword','synthetic-only')
        p.click('#authSubmit')

    def rejected(actor):
        sign_in(actor)
        expect(p.locator('#authError')).to_be_visible()
        assert not p.locator('#mainApp').is_visible()
        assert read("probe.out.at(-1)==='local' && !probe.reads.includes('orders')"),read('probe')
        assert not errors,errors

    go('/')
    read("localStorage.setItem('sb-legacy-auth-token','ignored')")
    assert read('probe.options.storageKey')=='bite.web.customer.v1'
    p.click('#loginBtn')
    p.click('#googleAuthBtn')
    assert read('probe.sent')==[origin+food]
    go('/stays')
    p.get_by_role('button',name='Sign in to see your requests').click()
    p.click('#googleAuthBtn')
    assert read('probe.sent')==[origin+food]
    assert read("JSON.parse(sessionStorage.getItem('bite.public.auth.destination.v1')).page")=='stays'
    go('/join')
    p.get_by_role('button',name='Sign in to enquire').click()
    p.click('#googleAuthBtn')
    assert read('probe.sent')==[origin+food]
    assert read("JSON.parse(sessionStorage.getItem('bite.public.auth.destination.v1')).page")== 'join'
    go(food+'?direct=1&restaurant='+shop)
    read("showAuth('login')")
    p.click('#googleAuthBtn')
    assert read('probe.sent')==[origin+food]
    assert read("!sessionStorage.getItem('bite.public.auth.destination.v1')")
    go(food+'#error=access_denied')
    assert read('BITE_DIRECT_RESTAURANT_ID')==shop
    assert read("!sessionStorage.getItem('bite_pages_direct_return_v1')")
    read("showAuth('reset-request')")
    p.fill('#customerEmail','fixture@example.invalid')
    p.click('#authSubmit')
    assert read('probe.sent')==[origin+food]
    read("showAuth('signup')")
    p.fill('#customerName','Fixture')
    p.fill('#customerEmail','fixture@example.invalid')
    p.fill('#customerPassword','synthetic-only')
    p.click('#authSubmit')
    assert read('probe.sent')==[origin+food,origin+food]
    go(food+'?order_id=fixture')
    assert not read('BITE_DIRECT_MODE')
    read("localStorage.setItem(probe.options.storageKey,'customer')")
    print('P009 customer, business, direct QR, cancellation, reset and order isolation',flush=True)

    go(desk)
    expect(p.locator('#authTitle')).to_have_text('Owner & staff sign in')
    assert read("probe.options.storageKey==='bite.web.owner.v1' && !currentUser")
    assert not p.locator('#authSwitch').is_visible()
    rejected('customer')
    rejected('admin')
    assert read("localStorage.getItem('bite.web.customer.v1')")== 'customer'
    sign_in('owner')
    expect(p.locator('#mainApp')).to_be_visible()
    assert read("access.restaurantId && access.role==='owner'")
    assert read("biteWorkspace.allows({role:'owner',isPlatformAdmin:false,property:{id:'assigned'}})")
    assert not read("biteWorkspace.allows({role:'owner',isPlatformAdmin:false,needsProperty:true})")
    print('Owner assignment required, customer and admin denied before data load',flush=True)

    go(admin)
    expect(p.locator('#authTitle')).to_have_text('Admin sign in')
    assert read("probe.options.storageKey==='bite.web.admin.v1' && !currentUser")
    rejected('customer')
    rejected('owner')
    rejected('stale')
    sign_in('admin')
    expect(p.locator('#mainApp')).to_be_visible()
    assert read("access.isPlatformAdmin===true && access.role==='super_admin'")
    go(food)
    assert read("activeCustomerId==='customer'")
    p.click('#loginBtn')
    assert read("probe.out[0]==='local' && !localStorage.getItem('bite.web.customer.v1') && localStorage.getItem('bite.web.owner.v1')==='owner' && localStorage.getItem('bite.web.admin.v1')==='admin'")
    print('Three concurrent sessions, local customer logout and mismatched identity',flush=True)

    go(desk)
    expect(p.locator('#mainApp')).to_be_visible()
    read("localStorage.setItem(probe.options.storageKey,'network')")
    go(desk)
    expect(p.locator('#authSessionRetry')).to_be_visible()
    assert not p.locator('#mainApp').is_visible()
    assert read("!probe.out.length && localStorage.getItem(probe.options.storageKey)==='network'")
    read("localStorage.removeItem('bite.web.owner.v1');localStorage.removeItem('bite.web.admin.v1')")
    for target in (desk,admin):
        go(target)
        p.click('#forgotPasswordBtn')
        p.fill('#recoveryEmail','fixture@example.invalid')
        p.click('#sendRecoveryBtn')
        assert read('probe.sent')==[origin+target]
        read("localStorage.removeItem('bite_recovery_next_attempt')")
    read("localStorage.setItem('bite.web.admin.v1','admin')")
    go(admin+'&token_hash=expired&type=recovery')
    expect(p.locator('#authError')).to_be_visible()
    assert not p.locator('#recoveryPanel').is_visible() and not p.locator('#mainApp').is_visible()
    go('/about')
    go(admin+'#access_token=fixture&refresh_token=fixture&type=recovery')
    expect(p.locator('#recoveryPanel')).to_be_visible()
    assert p.url==origin+admin
    assert read("biteWorkspace.canReset({id:'reset'}) && !biteWorkspace.canReset({id:'different'})")
    print('P134 slow connection, exact password returns, expired and verified recovery',flush=True)

    go('/auth-return#access_token=fixture&refresh_token=fixture&type=signup&next=ignored')
    assert p.url==origin+'/auth-return'
    expect(p.get_by_role('heading',name='Continue to Bite')).to_be_visible()
    assert not read("typeof window.supabase!=='undefined'")
    go('/help')
    go('/auth-return#access_token=fixture&refresh_token=fixture&token_type=bearer&type=invite&next=ignored')
    p.wait_for_url(origin+desk+'#**')
    assert 'next=' not in p.url and read("probe.options.storageKey==='bite.web.owner.v1'")
    assert not errors and not blocked,(errors,blocked)
    print('Fallback strips unknown data and preserves only same-origin invitation handling')
    b.close()
