"""G04 only: exact helper in real Chromium with synthetic Owner DOM and mocked reads."""
from pathlib import Path
import hashlib
import shutil
from playwright.sync_api import sync_playwright

SRC=(Path(__file__).resolve().parents[1]/'assets/owner-growth-setup.js').read_bytes()
FIXTURE='''<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><style>*{box-sizing:border-box}body{margin:12px;font:16px system-ui}button,input,textarea{font:inherit;max-width:100%}button{min-height:44px}.bh-panel{padding:8px;border:1px solid #ddd;overflow-wrap:anywhere}.bh-form{display:grid;gap:8px}</style><main id="business-modules"><form data-hotel-form="setup"><label>Business <input name="name" value="Sample Inn"></label></form></main></html>'''
BOOT=r'''src=>{const ids={a:'11111111-1111-4111-8111-111111111111',p:'33333333-3333-4333-8333-333333333333',r:'44444444-4444-4444-8444-444444444444'};const m=new Map(),calls=[];const root={location:{search:'?bite_growth=setup'},localStorage:{getItem:k=>m.has(k)?m.get(k):null,setItem:(k,v)=>m.set(k,v),removeItem:k=>m.delete(k)},BiteCapabilities:{defaults:{hotel:['rooms'],restaurant:['pos'],hybrid:['rooms','pos']}}};new Function('window',src)(root);let access,user={id:ids.a},listing={id:ids.r,onboarding_status:'approved',status:'Active',is_published:false};const ctx={getUser:()=>user,getAccess:()=>access,sb:{from:t=>{calls.push(t);return{select:c=>({eq:(k,v)=>({limit:()=>({data:t==='menu_items'?[{name:'Tea'}]:[{number:'101'}]}),maybeSingle:()=>({data:listing})})})}}}};const host=document.querySelector('#business-modules');function render(type,hasProperty=true){access={role:'owner',needsProperty:!hasProperty,property:hasProperty?{id:ids.p,role:'owner',can_configure:true,business_type:type,outlets:type==='hotel'?[]:[ids.r]}:null,restaurantId:hasProperty&&type!=='hotel'?ids.r:null,memberships:hasProperty&&type!=='hotel'?[{restaurant_id:ids.r,role:'owner'}]:[]};root.BiteGrowthSetup.mount(host,ctx,{business_type:type,name:''});}window.g04={render,calls,root,m,ids,ctx,setListing:r=>listing=r,deny:()=>{access.role='staff';root.BiteGrowthSetup.mount(host,ctx,{business_type:'hybrid'});}};}'''


def run():
    errors=[]; requests=[]; count=0
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True)
        for width in (320,360,390,430,1280):
            ctx=browser.new_context(viewport={'width':width,'height':850})
            ctx.route('**/*',lambda r:r.abort())
            page=ctx.new_page();page.on('request',lambda r:requests.append(r.url));page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_content(FIXTURE);page.evaluate(BOOT,SRC.decode())
            page.evaluate("g04.render('hotel')")
            assert page.get_by_role('heading',name='Rooms CSV preview').is_visible()
            assert page.get_by_role('heading',name='Menu CSV preview').count()==0
            page.get_by_role('textbox',name='rooms CSV text').fill('number,room_type,nightly_rate\n101,Deluxe,1800\n102,Suite,2200')
            page.get_by_role('button',name='Preview and check duplicates').click()
            page.get_by_text('1 of 2 rows valid in preview.',exact=False).wait_for()
            assert page.get_by_text('duplicate-existing',exact=False).is_visible()
            page.evaluate("g04.render('restaurant')")
            assert page.get_by_role('heading',name='Rooms CSV preview').count()==0
            page.locator('input[aria-label="menu CSV file"]').set_input_files({'name':'menu.csv','mimeType':'text/csv','buffer':b'name,category,price,dietary_type\nTea,Drinks,40,veg\nRice,Main,100,veg'})
            page.get_by_text('File loaded locally.',exact=False).wait_for()
            page.get_by_role('button',name='Preview and check duplicates').click()
            page.get_by_text('1 of 2 rows valid in preview.',exact=False).wait_for()
            page.get_by_role('button',name='Check website listing').click()
            page.get_by_text('Approved; publication remains separate.').wait_for()
            assert page.get_by_role('link',name='Open customer listing').count()==0
            page.evaluate("g04.setListing({id:g04.ids.r,onboarding_status:'approved',status:'Active',is_published:true})")
            page.get_by_role('button',name='Check website listing').click()
            assert page.get_by_role('link',name='Open customer listing').get_attribute('href')=='customer.html?direct=1&restaurant=44444444-4444-4444-8444-444444444444'
            page.evaluate("g04.setListing({id:g04.ids.r,onboarding_status:'rejected',onboarding_rejection_reason:'<img src=x onerror=alert(1)>'})")
            page.get_by_role('button',name='Check website listing').click()
            page.get_by_text('Changes requested; not published.',exact=False).wait_for()
            assert page.locator('#biteGrowthSetup img').count()==0
            assert page.get_by_role('link',name='Open customer listing').count()==0
            page.evaluate("g04.render('hybrid')")
            assert page.get_by_role('heading',name='Menu CSV preview').is_visible()
            assert page.get_by_role('heading',name='Rooms CSV preview').is_visible()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
            page.evaluate("g04.render('hybrid',false)")
            page.get_by_role('button',name='Remember setup on this device').click()
            page.get_by_text('Name and type saved.',exact=False).wait_for()
            assert page.evaluate("JSON.parse(g04.m.get('bite_g04_setup:'+g04.ids.a)).name")=='Sample Inn'
            page.get_by_role('button',name='Forget remembered name/type').click()
            assert page.evaluate('g04.m.size')==0
            page.get_by_role('textbox',name='menu CSV text').fill('name,category,price,dietary_type\nTea,Drinks,40,veg')
            page.get_by_role('button',name='Preview and check duplicates').first.click()
            page.get_by_text('Existing records not verified;',exact=False).wait_for()
            page.get_by_role('button',name='Clear preview').first.click()
            assert page.get_by_role('textbox',name='menu CSV text').input_value()==''
            page.evaluate('g04.deny()');assert page.locator('#biteGrowthSetup').count()==0
            ctx.close();count+=1;print(f'PASS {width}px synthetic Owner: type panels, CSV/file preview, scoped listing, literal rejection, remember/forget, reset, role denial')
        browser.close()
    assert not requests, requests
    assert not errors, errors
    count+=1;print('PASS zero network requests and uncaught page errors in fixture')
    blob=hashlib.sha1(b'blob '+str(len(SRC)).encode()+b'\0'+SRC).hexdigest()
    print(f'G04 CHROMIUM {count}/{count} PASS, helper git blob {blob}; mock Owner only, no actual URL navigation')

if __name__=='__main__':
    run()
