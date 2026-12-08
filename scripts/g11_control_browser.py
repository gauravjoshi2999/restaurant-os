"""G11 only: actual Chromium, generated synthetic dashboard from real shadow engines."""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parents[1]
CODE="""const {integrated}=require('./scripts/g11_fixture.cjs');const {renderGrowthCentre}=require('./growth/server/growth-control-centre.cjs');(async()=>{const f=await integrated(),e=f.make();console.log(JSON.stringify({founder:renderGrowthCentre(await e.snapshot('founder')),admin:renderGrowthCentre(await e.snapshot('admin'))}));})().catch(e=>{console.error(e);process.exitCode=1;});"""

def run():
    data=json.loads(subprocess.check_output(['node','-e',CODE],cwd=ROOT,text=True))
    errors=[];requests=[];checks=0
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=shutil.which('chromium'),headless=True)
        for width in (320,360,390,430,1280):
            ctx=browser.new_context(viewport={'width':width,'height':850})
            ctx.route('**/*',lambda route:route.abort())
            page=ctx.new_page();page.on('request',lambda r:requests.append(r.url));page.on('pageerror',lambda e:errors.append(str(e)))
            page.set_content(data['founder'])
            assert page.get_by_role('heading',name='Growth Control Centre').is_visible()
            assert page.get_by_text('SYNTHETIC ONLY - NO-GO - activation OFF').is_visible()
            assert page.locator('[data-section]').count()==6
            assert page.locator('[data-section=funnel]').get_by_text('66.67%',exact=True).is_visible()
            assert page.locator('[data-section=referrals]').get_by_text('INR 10.00',exact=True).is_visible()
            assert page.locator('[data-section=contributors]').get_by_text('INR 100.00',exact=True).is_visible()
            assert page.locator('[data-section=support] dt').all_text_contents()==['open','urgent','priority','human','help']
            assert page.get_by_text('P140 full private recovery',exact=False).is_visible()
            assert page.locator('button,form,input,script,a').count()==0
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            assert 'PRIVATE' not in page.locator('body').inner_text()
            page.set_content(data['admin'])
            assert page.locator('[data-section=contributors]').get_by_text('Restricted - Founder only').is_visible()
            assert page.locator('[data-section=contributors] dd').count()==0
            assert 'INR 100.00' not in page.locator('body').inner_text()
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth'),width
            ctx.close();checks+=1;print(f'PASS {width}px: six panels, exact synthetic values, blockers, Founder-only earnings, no actions and responsive layout')
        browser.close()
    assert not requests,requests
    assert not errors,errors
    checks+=1;print('PASS zero outgoing requests and uncaught errors')
    src=(ROOT/'growth/server/growth-control-centre.cjs').read_bytes()
    blob=hashlib.sha1(b'blob '+str(len(src)).encode()+b'\0'+src).hexdigest()
    print(f'G11 CHROMIUM {checks}/{checks} PASS; engine git blob {blob}; no actual navigation or Auth')

if __name__=='__main__':run()
