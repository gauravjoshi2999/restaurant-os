"""Synthetic Owner browser. Denies all external network calls."""
import os, sys, mimetypes
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

root = Path(sys.argv[1]).resolve() / 'public'
with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
    page = browser.new_page(viewport={'width':360,'height':800},service_workers='block')
    page.set_default_timeout(3500)
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    def serve(route):
        url = urlsplit(route.request.url)
        if url.hostname != 'desk.invalid':
            return route.abort()
        file = (root/(url.path[1:] or 'index.html')).resolve()
        assert file.is_relative_to(root) and file.is_file()
        route.fulfill(body=file.read_bytes(),content_type=mimetypes.guess_type(file.name)[0] or 'text/plain')
    page.route('**/*',serve)
    page.goto('https://desk.invalid/?embedded=1')
    page.wait_for_function('window.qaOwner?.app?.deskRooms?.()?.total===7')
    page.evaluate("""() => {
      const A=window.A=qaOwner.app,orig=A.rpc.bind(A);
      const choices=[{id:'qr',label:'Hotel QR',preferred:true},{id:'staff',label:'Shift A',personal:true}];
      const data={from:'2026-12-01',to:'2026-12-01',accounts:choices.map((x,i)=>({...x,kind:i?'personal':'business',balance:i?300000:0,opening:0,closing:i?300000:0,pending:0,active:true})),
       rows:[{day:'2026-12-01',account_id:'staff',kind:'payment',method:'UPI',cents:300000,source:'hotel',status:'confirmed',reference:'EXAMPLE'},
       {day:'2026-12-01',entry:'entry1',kind:'refund',method:'UPI',cents:-100,source:'pos_return',status:'confirmed'}],audit:[]};
      window.sent=[];
      A.rpc=async (name,o)=>{
       if(name==='bite_pa_read_v1')return o.p_mode==='report'?data:o.p_mode==='alerts'?{personal:1,missing:1}:choices;
       if(name==='bite_pa_manage_v1'||name==='bite_pa_receive_v1'){sent.push(o);return {order_id:'demo',id:'demo'};}
       if(name==='bite_owner_pos_quote_v1')return {quote_token:'sample',lines:o.p_lines.map(l=>({...l,item_name:'Tea',unit_price:100,base_unit_price:100,line_total:100,options:[]}))};
       return orig(name,o);
      };
      A.invalidate('operations','restaurant','hotel');
    }""")
    def act(name):
        return page.locator('[data-act="'+name+'"]')
    def form(name):
        return page.locator('form[data-form="'+name+'"]')
    def go(name):
        page.evaluate('v=>A.go(v)',name)
    def submit(name):
        form(name).locator('[type=submit]').click()
    for width in [320,360,390,430,1280]:
        page.set_viewport_size(dict(width=width,height=820))
        go('reports')
        act('pa-open').click()
        form('pa-add').wait_for()
        assert page.locator('dialog').evaluate('d=>d.scrollWidth<=d.clientWidth+1')
        act('pa-ledger').last.click()
        assert 'EXAMPLE' in page.locator('dialog').inner_text()
        if width==360:
            with page.expect_download() as result:
                act('pa-csv').click()
            assert 'EXAMPLE' in Path(result.value.path()).read_text()
            act('pa-share').click()
            link=page.locator('dialog a').get_attribute('href')
            assert link.startswith('https://wa.me/') and 'EXAMPLE' not in link
        page.evaluate('A.close()')
    print('PASS mobile and desktop reports, CSV and WhatsApp summary preview')
    for view in ['daily-book','cashbook','reports']:
        go(view)
        act('pa-open').click()
        form('pa-add').wait_for()
        page.evaluate('A.close()')
    act('pa-open').click()
    form('pa-add').locator('[name=label]').fill('Alternate QR')
    submit('pa-add')
    page.wait_for_function("sent.some(x=>x.p_action==='add')")
    for action in ['transfer','expense']:
        act('pa-move').nth(0 if action=='transfer' else 1).click()
        f=form('pa-save')
        if action=='transfer':
            f.locator('[name=to]').select_option('qr')
        f.locator('[name=amount]').fill('250.50')
        f.locator('[name=memo]').fill('Test reference')
        f.locator('[name=checked]').check()
        submit('pa-save')
        page.wait_for_function("a=>sent.some(x=>x.p_action===a&&x.p_payload.paise===25050)",arg=action)
    form('pa-assign').locator('[name=id]').select_option('staff')
    form('pa-assign').locator('[name=memo]').fill('Checked')
    submit('pa-assign')
    page.wait_for_function("sent.some(x=>x.p_action==='assign')")
    form('pa-add').wait_for()
    page.evaluate('A.close()')
    print('PASS create, transfer, expense and unmatched forms')
    go('hotel')
    room=page.locator('article.h-room').filter(has=page.locator('.h-room-number',has_text='103'))
    room.locator('.h-quick:not([open]) summary').click()
    room.locator('.h-quick [data-act=h-payment]').click()
    f=form('h-payment-save')
    assert f.locator('select[name=accountNote]').input_value()=='Hotel QR'
    f.locator('[name=accountNote]').select_option('Shift A')
    f.locator('[name=method]').select_option('upi')
    f.locator('[name=amount]').fill('10')
    f.locator('[name=reference]').fill('TEST')
    submit('h-payment-save')
    act('confirm-now').click()
    page.wait_for_function("sent.some(x=>x.p_action==='payment'&&x.p_choices.online==='staff')")
    page.wait_for_function('!A.busy')
    print('PASS Hotel UPI selector through confirmation')
    page.evaluate("""async()=>{
      await A.startPOS({channel:'takeaway'});
      const p=A.s.restaurant.menu.find(x=>x.available&&x.channels.pos);
      await A.forms['r-item-save']({menuId:p.id,variant:p.variants[0].id,qty:'1'});
      await A.actions['r-payment']();
    }""")
    f=form('r-issue')
    f.locator('[name=method]').select_option('split')
    f.locator('[name=pa_upi]').select_option('Shift A')
    assert f.locator('[name=pa_card]').input_value()=='Hotel QR'
    for name,value in [('cash','10'),('upi','60'),('card','30'),('reference','TEST-SPLIT')]:
        f.locator('[name='+name+']').fill(value)
    f.locator('[name=confirmed]').check()
    submit('r-issue')
    page.wait_for_function("sent.some(x=>x.p_action==='pos'&&x.p_choices.UPI==='staff'&&x.p_choices.Card==='qr'&&x.p_payload.tenders.length===3)")
    assert not errors,errors
    print('PASS POS split tender independent UPI and Card selections')
    browser.close()
