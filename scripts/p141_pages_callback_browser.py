"""One offline Chromium check across the two H01 HTML versions and shared static assets.
No external login, order, SDK credentials, backend session or provider operation.
"""
import json
import mimetypes
import os
from pathlib import Path
from urllib.parse import urlsplit

from playwright.sync_api import sync_playwright
from p141_pages_callback_pair import APP, ORIGIN, INPUT, read_zip, require, routes, sha

BASE = ORIGIN + '/' + APP + 'customer'
RID = '10000000-0000-4000-8000-000000000001'
ITEM = '10000000-0000-4000-8000-000000000002'
DIRECT = '?direct=1&restaurant=' + RID
# Only the backend boundary is substituted. Use both packaged HTML documents verbatim.
SDK = r"""
const venue = {id:'RID_VALUE',name:'Review Menu',is_open:true,accepts_pickup:true,
  accepts_delivery:true,is_active:true,is_vegetarian:true,minimum_order:0};
const dish = {id:'ITEM_VALUE',restaurant_id:venue.id,name:'Review dish',
  is_available:true,price:10,is_vegetarian:true,dietary_type:'veg'};
window.reviewTargets=[];
window.supabase={createClient(){return {
 auth:{
  onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}}),
  getSession:async()=>({data:{session:null}}),
  signInWithOAuth:async req=>{
    if(req.provider!=='google')throw Error('Wrong auth path');
    window.reviewTargets.push(req.options.redirectTo);
    return {data:{},error:null};
  }
 },
 rpc:async name=>{
   if(name==='bite_storefront')return {data:{restaurants:[venue],categories:[]},error:null};
   return {data:null,error:{message:'Offline review only'}};
 },
 from(name){
   const answer={data:name==='menu_items'?[dish]:[],error:null};
   const q={then:(resolve,reject)=>Promise.resolve(answer).then(resolve,reject)};
   for(const k of ['select','eq','order','limit','in','is','neq','gte','lte','range','maybeSingle'])q[k]=()=>q;
   return q;
 }
}}};
""".replace('RID_VALUE', RID).replace('ITEM_VALUE', ITEM)


def run(browser, old, new, versions):
    # Model an old HTML response while the host already serves the other release.
    # A separate document load in this tab consumes the callback on the new side.
    tree = versions[new]
    routing = routes(tree)
    documents, errors, missed, forbidden = [], [], [], []
    context = browser.new_context(offline=True, service_workers='block', viewport={'width': 390, 'height': 844})
    context.add_init_script(SDK)

    def serve(route):
        req = route.request
        parts = urlsplit(req.url)
        key = parts.path.lstrip('/')
        if parts.path == '/auth/v1/settings' and req.method in ('OPTIONS', 'GET'):
            return route.fulfill(status=200, headers={'Access-Control-Allow-Origin': ORIGIN,
                'Access-Control-Allow-Headers': 'apikey,content-type', 'Access-Control-Allow-Methods': 'GET,OPTIONS'},
                json={'external': {'google': True}})
        if req.method != 'GET':
            forbidden.append(req.method)
            return route.abort()
        if req.url.startswith(ORIGIN + '/'):
            if key == APP+'customer':
                which = old if not documents else new
                documents.append(which)
                return route.fulfill(status=200, content_type='text/html; charset=utf-8',
                                     body=versions[which][APP+'customer.html'])
            target = routing.get(key, key)
            if target in tree:
                mime = mimetypes.guess_type(target)[0] or 'application/octet-stream'
                return route.fulfill(status=200, content_type=mime, body=tree[target])
            if req.resource_type in ('script', 'stylesheet'):
                missed.append(key)
        # No third-party script, connection, email or real payment session.
        if req.resource_type == 'script':
            return route.fulfill(status=200, content_type='application/javascript', body='')
        return route.abort()

    context.route('**/*', serve)
    page = context.new_page()
    page.on('pageerror', lambda err: errors.append(str(err).splitlines()[0][:100]))
    page.set_default_timeout(10000)
    try:
        page.goto(BASE + DIRECT + '&unrelated=discard')
        require(page.locator('meta[name="bite-customer-build"]').get_attribute('content') == INPUT[old][0],
                'Wrong initial document')
        page.locator('#biteClientVersionAlert button[aria-label="Dismiss update"]').click()
        page.locator('#menuItems [data-add="' + ITEM + '"]').first.click()
        before = page.evaluate("readSavedCustomerCart()")
        require(before and before['restaurantId'] == RID and before['items'] == {ITEM: 1}, 'Initial cart mismatch')
        page.evaluate("showAuth('login')")
        page.locator('#googleAuthBtn').click()
        require(page.evaluate('window.reviewTargets') == [BASE], 'Callback must contain only the fixed path')
        # A denied return exercises real error cleanup without impersonating an authenticated user.
        page.goto('about:blank')
        page.goto(BASE + '#error=access_denied')
        page.locator('#menuItems [data-menu-dec="' + ITEM + '"]').first.wait_for(state='attached')
        require(page.url == BASE+DIRECT, 'Direct context not restored or auth fragment retained')
        require(page.locator('meta[name="bite-customer-build"]').get_attribute('content') == INPUT[new][0],
                'Wrong return document')
        require(page.evaluate('activeRestaurant?.id') == RID and page.evaluate('readSavedCustomerCart()') == before,
                'Menu or saved cart changed across callback')
        require(page.evaluate("sessionStorage.getItem('bite_pages_direct_return_v1')") is None,
                'Replayed navigation hint')
        require(page.locator('#authError').inner_text().strip() != '' and not page.locator('#biteClientVersionAlert').count(),
                'Unclear cancellation or repeated update prompt')
        require(documents == [old, new] and not errors and not missed and not forbidden,
                'Unexpected document, script failure or attempted write')
        print('P141_CALLBACK_CROSSOVER', old, 'to', new, 'menu=retained cart=retained outcome=cancelled')
    finally:
        if errors or missed or forbidden:
            print('Page diagnostics', errors[:3], 'missing local resources', len(missed), 'writes', len(forbidden))
        context.close()


def check(directory):
    manifest = json.loads((directory/'callback-pair.json').read_text())
    trees = {}
    for role in INPUT:
        path = directory/(role+'-callback-REVIEW-ONLY.zip')
        require(sha(path.read_bytes()) == manifest['packages'][role]['sha256'], 'Artifact mismatch')
        trees[role] = read_zip(path)
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ['CHROMIUM_PATH'], headless=True)
        print('Offline Chrome', browser.version)
        for left, right in [('candidate','fallback'), ('fallback','candidate')]:
            run(browser, left, right, trees)
        browser.close()
    print('P141_CALLBACK_OFFLINE_CROSSOVER_VERIFIED')


if __name__ == '__main__':
    check(Path('out'))
