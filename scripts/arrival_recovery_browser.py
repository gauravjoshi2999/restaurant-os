"""Exercise the guest browser against the real request validator without external traffic."""
import json, os, subprocess
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
ASSETS=ROOT/'assets'
def run():
    with sync_playwright() as pw:
        browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
        sends=[]
        reads=[]
        def route(rt):
            url=urlsplit(rt.request.url)
            if url.hostname=='arrival.invalid' and url.path in ['/bite-arrival.html','/bite-arrival.js']:
                content=(ASSETS/url.path[1:]).read_text().replace('https://wedbgpybbgsszcmffoha.supabase.co','https://arrival.invalid')
                return rt.fulfill(body=content,content_type='text/html' if url.path.endswith('html') else 'text/javascript')
            if url.path!='/functions/v1/bite-precheck':
                return rt.abort()
            headers={'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'content-type'}
            if rt.request.method=='OPTIONS':
                return rt.fulfill(status=204,headers=headers)
            req=rt.request.post_data_json
            if req['action']=='summary':
                reads.append(req)
                if len(reads)==1:
                    return rt.abort()
                if len(reads)>3:
                    return rt.fulfill(status=400,headers=headers,json={'unavailable':True})
                return rt.fulfill(headers=headers,json=dict(arrival='2030-06-02',departure='2030-06-03',
                    name='Example',adults=1,children=0,notice='a'*64,terms='Terms',privacy='Privacy',
                    reference='demo',revision='00000000-0000-4000-8000-000000000000'))
            sends.append(req)
            return rt.fulfill(headers=headers,json={'submitted':True})
        def fresh():
            p=browser.new_page(viewport={'width':320,'height':330},has_touch=True,is_mobile=True,service_workers='block')
            p.set_default_timeout(7500)
            p.add_init_script('AbortSignal.timeout=undefined')
            p.route('**/*',route)
            p.goto('https://arrival.invalid/bite-arrival.html#'+'b'*64)
            assert '#' not in p.url
            return p
        first=fresh()
        first.locator('#retry-summary').wait_for()
        retry=first.locator('#retry-summary')
        recovered=retry.is_visible()
        print('Manual network recovery',recovered)
        if recovered:
            first.locator('#lang').click()
            assert 'Retry' in retry.inner_text()
            retry.click()
            first.locator('form').wait_for()
            assert len(reads)==2 and reads[0]==reads[1]
        first.close()
        p=fresh()
        p.locator('form').wait_for()
        field=lambda name:p.locator('[name="'+name+'"]')
        for k,v in dict(name='Synthetic Guest',phone='0000000000',city='House 20\nExample',time='12:00',request='Water\nNo ice').items():
            field(k).fill(v)
        submit=p.locator('button[type=submit]')
        submit.click()
        field('kind').select_option('out')
        field('visa').fill('XXXX')
        field('passportExpiry').fill('2032-11-01')
        field('visaExpiry').fill('2032-10-01')
        field('kind').select_option('in')
        field('idType').select_option('Aadhaar')
        field('last4').fill('0000')
        field('masked').check()
        submit.click()
        field('policy').check()
        field('privacy').check()
        assert p.evaluate('document.documentElement.scrollWidth<=innerWidth')
        submit.dblclick()
        p.locator('#done').wait_for()
        assert len(sends)==1
        data=sends[0]['data']
        hidden=set(data)&{'visa','permission','passportExpiry','visaExpiry'}
        print('Hidden fields sent',sorted(hidden))
        validator=subprocess.run(['node','--input-type=module','-e',"""
        import {validate} from './supabase/functions/bite-precheck/validation.mjs';
        import fs from 'node:fs';
        validate(JSON.parse(fs.readFileSync(0,'utf8')));
        """],cwd=ROOT,input=json.dumps(sends[0]),text=True,capture_output=True)
        print('Real input validator accepted',validator.returncode==0)
        assert not validator.returncode and not hidden and recovered
        assert data['city']=='House 20 Example' and data['request']=='Water No ice'
        p.close()
        closed=fresh()
        closed.get_by_text('Link unavailable',exact=False).wait_for()
        assert not closed.locator('form').is_visible() and not closed.locator('#retry-summary').is_visible()
        assert len(sends)==1 and len(reads)==4
        browser.close()
        print('PASS 320x330, retry, discarded hidden fields, multiline, double tap and revoked link')
if __name__=='__main__':
    run()
