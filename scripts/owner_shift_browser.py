"""Run against the synthetic directory created by build_owner_pro_browser_qa.py.
All network requests are intercepted. WhatsApp opens are captured in memory only.
"""
import os
from pathlib import Path
import sys,json,mimetypes
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
target=sys.argv[1]
d=Path(target)/'public'
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CHROMIUM_BIN'))
 page=b.new_page(viewport={'width':360,'height':820},service_workers='block');page.set_default_timeout(6500)
 err=[];page.on('pageerror',lambda e:err.append(str(e)))
 def route(r):
  u=urlsplit(r.request.url)
  if u.hostname!='audit.invalid':return r.abort()
  f=d/(u.path[1:] or 'index.html')
  if not f.is_file():return r.abort()
  body=f.read_bytes()
  if f.name=='fixture.js':
   body=body.replace(b'calls.push({name,args});',b"""calls.push({name,args});
   if(name==='bite_pc_staff'){
   const id=hotel.stays.find(x=>x.status==='reserved').id;
   if(args.p_action==='list')return {data:{enabled:true,rows:{[id]:{status:'approved',revision:'v1',expires:new Date(Date.now()+900000).toISOString()}}}};
   if(['prefill','review'].includes(args.p_action))return {data:{revision:'v1',data:{name:'Audit Synthetic',phone:'9000000000',city:'Sample town',country:'India',time:'16:10',companions:[],request:'extra water',last4:'1234',idType:'Aadhaar'}}};
   }
   """)
  if f.name=='owner_pro_hotel_data.json':
   h=json.loads(body);h['guest_service_inbox']={'intake_enabled':True,'assistance':[],'food':[]}
   body=json.dumps(h).encode()
  if f.name=='owner_pro_restaurant_data.json':
   o=json.loads(body)
   for x in o['tables']['orders']:
    if x.get('channel')=='Own Platform' and x['status']=='Ready':x.update(status='Handed Over',order_date='2024-01-01T01:00:00Z',order_code='OLDTEST',delivery_type='delivery')
   body=json.dumps(o).encode()
  r.fulfill(body=body,content_type=mimetypes.guess_type(f.name)[0] or 'text/plain')
 page.add_init_script("window.tones=0;const nativeStart=OscillatorNode.prototype.start;OscillatorNode.prototype.start=function(...args){window.tones++;return nativeStart.apply(this,args)}")
 page.route('**/*',route)
 page.goto('https://audit.invalid/?embedded=1');page.wait_for_function('window.qaOwner?.app?.deskRooms?.()?.total===7')
 page.evaluate("""()=>{window.A=qaOwner.app;window.res=qaOwner.hotel.stays.find(x=>x.status==='reserved').id;
 window.occ=qaOwner.hotel.stays.find(x=>x.status==='in_house').id;window.inn=qaOwner.hotel.stays.find(x=>x.status==='in_house').room_id;
 window.gotoA=async (v,p)=>{await A.go(v,p||{})};
 window.sheet=()=>document.getElementById("biteOwnerProfessional").shadowRoot.getElementById('app').innerText;}""")
 def go(k,arg='{}'):page.evaluate("gotoA('"+k+"',"+arg+")")
 def act(k):return page.locator('[data-act="'+k+'"]')
 def body():return page.evaluate('sheet()')
 go('reservation-detail','{id:res}')
 assert act('h-start').count()==0
 page.evaluate("window.prevHospitality=BiteHospitality; window.open=(url)=>{window.share=url};A.copy=v=>{window.copied=v}")
 page.add_script_tag(content=(Path(__file__).resolve().parents[1]/'assets/owner-hospitality.js').read_text())
 page.evaluate("window.BiteHospitality={...BiteHospitality,...prevHospitality}")
 act('h-booking-welcome').click()
 preview=page.locator('[name="welcome_preview"]')
 preview.wait_for()
 assert 'Welcome to' in preview.input_value()
 page.locator('[name="location"]').fill('https://www.google.com/maps/search/?api=1&query=Example')
 page.locator('[name="consent"]').check()
 page.locator('form[data-form="h-booking-welcome-send"] [type="submit"]').click()
 page.wait_for_function("window.copied?.includes('Hotel location:') && !window.share")
 page.evaluate('A.close()')
 print("Welcome reviewed and copied locally")
 page.locator('[data-act="h-pc"][data-args*="prefill"]').first.click()
 page.locator('[name="guestName"]').first.wait_for()
 assert page.evaluate("A.view")=='checkin'
 assert [page.locator('[name="'+n+'"]').first.input_value() for n in ['guestName','phone','city','idLast4','idType']]==['Audit Synthetic','9000000000','Sample town','1234','Aadhaar']
 print("One approved check-in, prefill retained")
 go('orders')
 assert 'OLDTEST' not in body()
 act('r-filter-orderStatus').filter(has_text='24').first.click()
 assert 'OLDTEST' in body()
 print("Stale delivery still in review")
 go('notifications')
 count=act('notification-dismiss').count()
 assert count>=2
 act('notification-dismiss').first.click()
 assert act('notification-dismiss').count()==count-1
 act('notifications-clear').click()
 assert not page.evaluate("A.s.inbox.length")
 page.locator('[data-act="notification-filter"][data-args*="hidden"]').click()
 assert act('notification-restore').count()==count
 act('notification-restore').first.click()
 assert page.evaluate("A.s.inbox.length")==1
 go('notification-settings')
 act('bite-test-signature').click()
 page.wait_for_function("window.tones>=3 && A.s.settings.sound")
 print("Dismiss, clear, restore, browser bell scheduled")
 go('room-detail','{id:inn}')
 assert act('h-cancel').count()==1
 page.locator(".h-stay-fix summary").first.click()
 act('h-cancel').first.click()
 page.locator('form[data-form="h-cancel-save"]').wait_for()
 page.evaluate('A.close()')
 go('hotel-stay','{id:occ}')
 assert act('h-cancel').count()==1
 print("Cancellation form available from occupied room and stay")
 go('settings')
 panel=page.locator('.owner-fix-list')
 assert panel.locator('button').count()==13
 for i in range(13):
  panel.locator('summary').click()
  link=panel.locator('button').nth(i)
  view=json.loads(link.get_attribute("data-args"))["id"]
  link.click()
  page.wait_for_function("id=>A.view===id",arg=view)
  go('settings')
 print('13 owner correction routes')
 go('room-detail','{id:inn}')
 page.evaluate("""()=>{qaOwner.rpcFixtures.bite_room_guest_issue_v1={token:'a'.repeat(64),expires_at:new Date(Date.now()+300000).toISOString()}}""")
 act('h-smart-room-link').first.click()
 act('confirm-now').click()
 share=page.locator('.smart-stay-share')
 share.wait_for()
 share.locator('button').first.click()
 page.wait_for_function("window.copied===location.origin+'/room-guest.html#room='+'a'.repeat(64)")
 share.locator('button').nth(1).click()
 page.wait_for_function("!!window.share && new URL(share).origin==='https://wa.me' && new URL(share).searchParams.get('text').endsWith(copied)")
 assert not err,err
 print("Smart Room private link copied and WhatsApp preview intercepted")
 b.close()
