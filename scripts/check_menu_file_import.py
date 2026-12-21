"""Isolated owner setup file-import regression; no hosted accounts or writes."""
from pathlib import Path
from urllib.parse import urlsplit
import mimetypes, os
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parents[1]/'website/owner-entry'
STUB="""const fixture={calls:[]};window.supabase={createClient(){const u={id:'fixture',email:'test@example.invalid',email_confirmed_at:true};const ok=data=>({data,error:null});return {auth:{async getSession(){return ok({session:{user:u}})},async getUser(){return ok({user:u})}},async rpc(name,arg){if(name==='is_platform_admin')return ok(false);if(name==='bite_owner_context')return ok([]);fixture.calls.push({name,arg});throw Error('Unexpected write')},from(){return {select(){return {async eq(){return ok([])}}}}}}}};"""
def run():
    fails=[]
    with sync_playwright() as p:
        b=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
        ctx=b.new_context(service_workers='block',viewport={'width':320,'height':800})
        page=ctx.new_page()
        page.on('pageerror',lambda e:fails.append(str(e)))
        def serve(r):
            u=urlsplit(r.request.url)
            if u.netloc=='cdn.jsdelivr.net' and u.path.endswith('/umd/supabase.js'):
                return r.fulfill(content_type='text/javascript',body=STUB)
            name=u.path.removeprefix('/owner-entry/') if u.path.startswith('/owner-entry/') else 'start.html' if u.path=='/start' else ''
            if u.netloc!='biteos.pages.dev' or name not in ['start.html','start.js','owner.css','mark.svg','hotel.webp']:
                fails.append(u.path);return r.abort()
            r.fulfill(content_type=mimetypes.guess_type(name)[0],body=(ROOT/name).read_bytes())
        ctx.route('**/*',serve)
        page.goto('https://biteos.pages.dev/start')
        expect(page.locator('h1')).to_have_text('Your business')
        page.locator('[value=restaurant]').check()
        for k,v in dict(owner='Test owner',name='Test property',phone='9000000000',city='Test',address='Test road').items():
            page.locator(f'[name={k}]').fill(v)
        page.locator('#form [type=submit]').click()
        page.locator('[name=tables]').fill('3')
        field=page.locator('[name=menu]')
        field.fill('Existing, 20, veg')
        file=page.locator('#menuFile')
        def upload(s,name='menu.csv'):
            file.set_input_files({'name':name,'mimeType':'text/csv','buffer':s.encode()})
        upload('name,price,diet\nTea,20,veg\nTea,30,veg')
        expect(page.locator('#result')).to_contain_text('row 3')
        expect(field).to_have_value('Existing, 20, veg')
        upload('\ufeffname,price,diet\r\n"Paneer, spicy",150,veg\r\n"Tea ""small""",25,veg')
        expect(page.locator('#result')).to_contain_text('Imported 2 items')
        expect(field).to_have_value('Paneer, spicy\t150.00\tveg\nTea "small"\t25.00\tveg')
        upload('name,price,diet\nRoti,0,veg')
        expect(page.locator('#result')).to_contain_text('row 2')
        expect(field).to_have_value('Paneer, spicy\t150.00\tveg\nTea "small"\t25.00\tveg')
        upload('name,price,diet\n'+'\n'.join('Item '+str(i)+',20,veg' for i in range(251)))
        expect(page.locator('#result')).to_contain_text('row 252')
        expect(field).to_have_value('Paneer, spicy\t150.00\tveg\nTea "small"\t25.00\tveg')
        upload('A,20,veg','menu.xlsx')
        expect(page.locator('#result')).to_contain_text('CSV or TSV')
        upload('name\tprice\tdiet\nPoha\t60\tveg\nEgg curry\t150\tegg','menu.tsv')
        expect(page.locator('#result')).to_contain_text('Imported 2 items')
        expect(field).to_have_value('Poha\t60.00\tveg\nEgg curry\t150.00\tegg')
        assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
        page.locator('#language').click()
        expect(field).to_have_value('Poha\t60.00\tveg\nEgg curry\t150.00\tegg')
        page.locator('#language').click()
        page.locator('#form [type=submit]').click()
        expect(page.locator('h1')).to_have_text('Review and confirm')
        expect(page.locator('#body')).to_contain_text('Menu items')
        assert page.evaluate('fixture.calls.length===0 && localStorage.length===0')
        b.close()
    assert not fails,fails
    print('PASS CSV/TSV import: BOM, headers, quoted commas/quotes, invalid duplicate/price/extension preserve draft, language toggle and review, no RPC writes')
if __name__=='__main__':run()
