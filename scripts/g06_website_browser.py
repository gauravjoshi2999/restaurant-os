"""G06 only. Real Chromium; synthetic preview and injected mock RPCs, no network."""
from pathlib import Path
import hashlib
import re
import shutil
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
PRE=(ROOT/'growth/website.html').read_text()
PUB=(ROOT/'growth/property.html').read_text()
CLIENT=(ROOT/'assets/owner-growth-website.js').read_text()
A='11111111-1111-4111-8111-111111111111'
B='22222222-2222-4222-8222-222222222222'
R='33333333-3333-4333-8333-333333333333'
FIXTURE='''<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:12px;font:16px system-ui}button,textarea,input,select{font:inherit;max-width:100%}.bh-panel,.sa-card{border:1px solid #ddd;padding:12px;min-width:0}</style><main id="owner"></main><main id="admin"></main></html>'''
BOOT=r'''src=>{const ids={user:'11111111-1111-4111-8111-111111111111',property:'22222222-2222-4222-8222-222222222222',outlet:'33333333-3333-4333-8333-333333333333'};let access={role:'owner',property:{id:ids.property,role:'owner',can_configure:true,business_type:'hybrid'}},state={property_id:ids.property,type:'hybrid',name:'Sample Inn',description:'',area:'',business_phone:'',outlet_id:null,outlets:[ids.outlet],revision:0,status:'draft',consent:false,eligible:false};const calls=[];const root={location:{search:'?bite_growth=website'},document};new Function('window',src)(root);const ctx={getUser:()=>({id:ids.user}),getAccess:()=>access,sb:{rpc:async(name,args)=>{calls.push({name,args});if(name.endsWith('queue_v1'))return {data:[{property_id:ids.property,name:state.name,status:state.status}]};if(name.endsWith('status_v1'))return {data:{...state}};if(name.endsWith('manage_v1')){if(args.p_expected_revision!==state.revision)return {error:{code:'40001'}};const a=args.p_action;if(a==='submit'){state={...state,description:args.p_description,area:args.p_area,business_phone:args.p_business_phone,outlet_id:args.p_outlet,consent:args.p_consent,status:'pending',eligible:true,revision:state.revision+1};}else if(a==='withdraw'){state={...state,consent:false,eligible:false,status:'paused',revision:state.revision+1};}else{state={...state,status:{approve:'approved',publish:'published',pause:'paused'}[a],revision:state.revision+1};}return {data:{...state}};}return {error:{code:'unknown'}};}}};window.fx={calls,ids,state:()=>({...state}),owner:()=>{access={role:'owner',property:{id:ids.property,role:'owner',can_configure:true,business_type:'hybrid'}};root.BiteGrowthWebsite.clear();root.BiteGrowthWebsite.mountOwner(document.querySelector('#owner'),ctx);},admin:()=>{access={role:'super_admin',isPlatformAdmin:true};root.BiteGrowthWebsite.clear();root.BiteGrowthWebsite.mountAdmin(document.querySelector('#admin'),ctx);},deny:()=>{access={role:'manager'};root.BiteGrowthWebsite.mountOwner(document.querySelector('#owner'),ctx);}};}'''

def run():
    checks=0; requests=[]; errors=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True)
        for width in (320,360,390,430,1280):
            ctx=browser.new_context(viewport={'width':width,'height':850});ctx.route('**/*',lambda route:route.abort());page=ctx.new_page();page.on('request',lambda r:requests.append(r.url));page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_content(PRE)
            assert page.locator('#app').is_visible()
            for t in ('hotel','restaurant','hybrid'):
                page.locator('#type').select_option(t);page.locator('#reset').click()
                assert page.locator('#public h1').count()==0
                assert page.locator('#publish').is_disabled()
                page.locator('#description').fill('<img src=x onerror=alert(1)>')
                page.locator('#submit').click();assert 'denied' in page.locator('#status').inner_text()
                page.locator('#consent').check();page.locator('#submit').click();assert page.locator('#publish').is_disabled()
                page.locator('#approve').click();assert page.locator('#public h1').count()==0
                page.locator('#publish').click();assert page.locator('#public h1').is_visible();assert page.locator('#public img').count()==0
                assert page.locator('#public').get_by_text('Stay enquiry',exact=True).count()==(t!='restaurant')
                assert page.locator('#public').get_by_text('Restaurant menu',exact=True).count()==(t!='hotel')
                assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
                page.locator('#withdraw').click();assert page.locator('#public h1').count()==0
            page.locator('[data-lang=hi]').click();assert page.locator('html').get_attribute('lang')=='hi';assert page.locator('[data-hi]').evaluate_all('(a)=>a.every(x=>x.textContent===x.dataset.hi)');assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.locator('[data-lang=en]').click();assert page.locator('html').get_attribute('lang')=='en'
            ctx.close();checks+=1;print(f'PASS {width}px: all 3 business types, consent, separate approval, publish, withdrawal, literal text and bilingual preview')
        ctx=browser.new_context(viewport={'width':320,'height':850});ctx.route('**/*',lambda r:r.abort());page=ctx.new_page();page.on('request',lambda r:requests.append(r.url));page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(FIXTURE);page.evaluate(BOOT,CLIENT)
        page.evaluate('fx.owner()');page.get_by_role('button',name='Refresh website status').click();page.get_by_role('heading',name='Sample Inn - hybrid').wait_for();page.get_by_role('button',name='Submit for review').click();page.get_by_text('Explicit consent required.').wait_for();page.get_by_label('Public description (one paragraph)').fill('Approved business text');page.get_by_label('Public area (optional)').fill('Sample area');page.get_by_label('Linked restaurant outlet').select_option(R);page.get_by_role('checkbox').check();page.get_by_role('button',name='Submit for review').click();page.get_by_text('pending | revision 1',exact=False).wait_for();assert page.evaluate('fx.state().revision')==1
        page.evaluate('fx.admin()');page.get_by_role('button',name='Refresh website status').click();page.get_by_label('Select submitted property').select_option(B);page.get_by_role('button',name='Approve exact revision').click();page.get_by_text('approved | revision 2',exact=False).wait_for();page.get_by_role('button',name='Publish approved revision').click();page.get_by_text('published | revision 3',exact=False).wait_for();assert page.get_by_role('link',name='Open approved website candidate').get_attribute('href')=='growth/property.html?property='+B
        page.evaluate('fx.owner()');page.get_by_role('button',name='Refresh website status').click();page.get_by_role('button',name='Withdraw consent').click();page.get_by_text('paused | revision 4',exact=False).wait_for();assert page.get_by_role('link',name='Open approved website candidate').count()==0;assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.evaluate('fx.deny()');assert page.locator('#biteGrowthWebsiteOwner').count()==0
        assert page.evaluate("fx.calls.filter(x=>x.name.endsWith('manage_v1')).map(x=>[x.args.p_action,x.args.p_expected_revision])")==[['submit',0],['approve',1],['publish',2],['withdraw',3]]
        ctx.close();checks+=1;print('PASS existing-client mock Owner/Admin UI, separate actions, exact revisions, consent withdrawal and role denial')
        # Public source scripts executed verbatim with injected location and mocked fetch;
        # remove script tags and CSP only in fixture to avoid actual production navigation.
        scripts=re.findall(r'<script[^>]*>([\s\S]*?)</script>',PUB)
        markup=re.sub(r'<script[^>]*>[\s\S]*?</script>','',PUB);markup=re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]*>','',markup)
        ctx=browser.new_context(viewport={'width':320,'height':850});ctx.route('**/*',lambda r:r.abort());page=ctx.new_page();page.on('request',lambda r:requests.append(r.url));page.on('pageerror',lambda e:errors.append(str(e)));page.set_content(markup)
        page.evaluate('''({scripts,id,outlet})=>{let data={property_id:id,type:'hybrid',name:'Approved sample',description:'<img src=x onerror=alert(1)>',area:'Public area',business_phone:'+919876543210',outlet_id:outlet,private_guest:'SECRET'},calls=[];const mocked=async(url,opts)=>{calls.push({url,body:opts.body,cache:opts.cache,credentials:opts.credentials});return {ok:true,json:async()=>data};};new Function(scripts[0])();new Function('location','fetch',scripts[1])({search:'?property='+id},mocked);window.pubfx={calls,set:d=>data=d};}''',{'scripts':scripts,'id':B,'outlet':R})
        page.get_by_role('heading',name='Approved sample').wait_for();assert page.locator('#site img').count()==0;assert 'SECRET' not in page.locator('#site').inner_text();assert page.get_by_role('link',name='View menu').get_attribute('href')=='../menu-qr.html?restaurant='+R;assert page.get_by_role('link',name='Call business').get_attribute('href')=='tel:+919876543210';assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');assert page.evaluate('pubfx.calls[0].cache')=='no-store';assert page.evaluate('pubfx.calls[0].credentials')=='omit';assert page.evaluate('JSON.parse(pubfx.calls[0].body).p_property')==B
        page.evaluate('pubfx.set(null)');page.get_by_role('button',name='Refresh website').click();page.get_by_text('Website is not published or is unavailable.').wait_for();assert page.locator('#site h1').count()==0;assert page.locator('#site a').count()==0
        ctx.close();checks+=1;print('PASS exact public renderer with injected mock read: allowlist, canonical links, no cached details after withdrawal')
        browser.close()
    assert not requests,requests;assert not errors,errors;checks+=1;print('PASS zero real requests and uncaught page errors in isolated fixtures')
    print(f'G06 CHROMIUM PASS {checks}/{checks}; no PostgreSQL execution or physical device acceptance')
if __name__=='__main__':run()
