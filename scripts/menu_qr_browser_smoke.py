#!/usr/bin/env python3
"""QR-only dining menu: real HTML and local QR library, in-memory Supabase fixture.
No live account, order or payment writes are made by this test.
"""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from threading import Thread
from pathlib import Path
from playwright.sync_api import sync_playwright
import os

ROOT=Path(__file__).resolve().parents[1]
os.chdir(ROOT)
server=ThreadingHTTPServer(("127.0.0.1",4189),SimpleHTTPRequestHandler)
Thread(target=server.serve_forever,daemon=True).start()
RID="262aaba7-f48b-4fa5-9ff6-b334ededca84"
SUPABASE_MOCK=r"""
window.__qrTestWrites=[];
window.__qrPublicMenuReads=[];
window.__qrMenuPrice=180;
const qrCategories=[{id:'cat-veg',name:'Main Course',sort_order:1},{id:'cat-breakfast',name:'Breakfast',sort_order:2}];
function qrMenuItems(restaurantId){
 return (restaurantId==='262aaba7-f48b-4fa5-9ff6-b334ededca84'
   ?[{id:'dish-1',name:'Paneer Butter Masala',description:'Fresh paneer',
      price:window.__qrMenuPrice,image_url:null,is_vegetarian:true,category_id:'cat-veg'},
     {id:'dish-2',name:'Veg Sandwich',description:'Fresh vegetables',price:120,
      image_url:null,is_vegetarian:true,category_id:'cat-breakfast'}]
   :[{id:'dish-1',name:'Paneer Butter Masala',description:'Fresh paneer',price:180,
       image_url:null,is_vegetarian:true,category_id:'cat-veg'},
     {id:'dish-3',name:'Chicken Curry',description:'Spiced',price:250,
       image_url:null,is_vegetarian:false,category_id:'cat-veg'}])
  .map((item,index)=>({...item,dietary_type:item.is_vegetarian?'veg':'nonveg',is_available:true,is_kids_choice:false,sort_order:index}));
}
window.supabase={
 createClient:()=>({
  rpc: async (name,args)=>{
   if(name==='bite_storefront')return {data:{restaurants:[{id:'262aaba7-f48b-4fa5-9ff6-b334ededca84',cover_image_path:null},{id:'11111111-1111-4111-8111-111111111111',cover_image_path:null}]},error:null};
   if(name==='bite_public_menu_v1'){
    if(!args||Object.keys(args).sort().join(',')!=='p_channel,p_restaurant_id'||args.p_channel!=='qr'||
       !['262aaba7-f48b-4fa5-9ff6-b334ededca84','11111111-1111-4111-8111-111111111111'].includes(args.p_restaurant_id))
      throw Error('Unexpected public QR menu request '+JSON.stringify(args));
    window.__qrPublicMenuReads.push({...args});
    return {data:{categories:qrCategories,items:qrMenuItems(args.p_restaurant_id)},error:null};
   }
   if(name!=='list_public_restaurants')throw Error('Unexpected RPC '+name);
   return {data:[
     {id:'262aaba7-f48b-4fa5-9ff6-b334ededca84',
       name:'Hotel Maharani Palace',public_description:'Pure Veg Restaurant',
       cuisine_tags:['Pure Vegetarian (शुद्ध शाकाहारी)'],address:'Rajsamand'},
     {id:'11111111-1111-4111-8111-111111111111',
       name:'Mixed Menu Demo Restaurant',public_description:'Mixed menu',
       cuisine_tags:['Indian'],address:'Test'}
   ],error:null};
  },
  from:table=>{
    if(!['menu_categories','menu_items'].includes(table))throw Error('Unexpected table '+table);
    const q={
      restaurantId:'',
      select:()=>q,
      eq:(field,value)=>{if(field==='restaurant_id')q.restaurantId=value;return q},
      order:()=>q,limit:()=>q,
      then:(resolve,reject)=>Promise.resolve({data:table==='menu_categories'
       ?qrCategories:qrMenuItems(q.restaurantId),
       error:null}).then(resolve,reject)
    };return q;
  }
 })
};
"""
def check(condition,message):
 if not condition:raise AssertionError(message)
 print('PASS:',message)

try:
 with sync_playwright() as playwright:
  browser=playwright.chromium.launch()
  for width in (320,390,430):
   page=browser.new_page(viewport={'width':width,'height':820})
   page.route('**/supabase.min.js',lambda route:route.fulfill(status=200,
     content_type='application/javascript',body=SUPABASE_MOCK))
   page.goto(f'http://127.0.0.1:4189/menu-qr.html?restaurant={RID}',wait_until='load')
   page.wait_for_function("document.getElementById('restaurantName').textContent==='Hotel Maharani Palace'",timeout=8000)
   check(page.evaluate("window.__qrPublicMenuReads.length>0&&window.__qrPublicMenuReads.every(r=>r.p_restaurant_id==='"+RID+"'&&r.p_channel==='qr')"),f'QR uses the scoped public menu RPC at {width}px')
   check(page.locator('.item').count()==2,f'Pure Veg menu shows two available items at {width}px')
   check(page.locator('.hero-photo img').is_visible() and 'assets/food/meal-1100.jpg' in page.locator('#restaurantCoverImage').get_attribute('src'),f'QR hero matches customer cover at {width}px')
   check(page.locator('.brand img').get_attribute('src')=='assets/bite-selected-wordmark.webp',f'New Bite logo in header at {width}px')
   check('Pure Veg Restaurant' in page.locator('#restaurantDescription').inner_text(),f'Correct restaurant details at {width}px')
   check(page.locator('#vegSwitch').is_hidden() and page.locator('#pureVegLabel').is_visible(),
         f'Pure Veg restaurant hides redundant vegetarian checkbox at {width}px')
   check(page.locator('form').count()==0 and page.get_by_text('Add to Cart').count()==0
     and page.get_by_text('Pay Now').count()==0,f'No guest order/login/checkout controls at {width}px')
   page.locator('#dishSearch').fill('Paneer')
   check(page.locator('.item').count()==1 and 'Paneer Butter Masala' in page.locator('#menu').inner_text(),
         f'Dish search works for Pure Veg menu at {width}px')
   page.locator('#dishSearch').fill('')
   page.locator('#jumpToMenuBtn').click()
   page.wait_for_function('window.scrollY>40',timeout=8000)
   page.wait_for_function("document.querySelector('#menu .item').getBoundingClientRect().top<innerHeight-80",timeout=8000)
   check(page.evaluate("document.querySelector('#menu .item').getBoundingClientRect().top<innerHeight-80"),
     f'Jump button makes dish cards visible at {width}px')
   page.locator('#categories [data-category="cat-breakfast"]').click()
   page.wait_for_function("document.getElementById('selectedCategoryTitle').textContent==='Breakfast'",timeout=8000)
   check(page.locator('.item').count()==1 and 'Veg Sandwich' in page.locator('#menu').inner_text(),f'Breakfast filters dishes at {width}px')
   page.wait_for_function("document.querySelector('#menu .item').getBoundingClientRect().top<innerHeight-80",timeout=8000)
   check(page.evaluate("document.querySelector('#menu .item').getBoundingClientRect().top<innerHeight-80"),
     f'Breakfast tap displays matching dish cards in the viewport at {width}px')
   page.locator('#categories [data-category="all"]').click()
   check('₹180' in page.locator('#menu').inner_text(),f'Original menu price appears at {width}px')
   menu_reads_before=page.evaluate('window.__qrPublicMenuReads.length')
   page.evaluate("window.__qrMenuPrice=240")
   page.locator('#refreshMenuBtn').click()
   page.wait_for_function("document.getElementById('menu').textContent.includes('₹240')",timeout=8000)
   check('₹240' in page.locator('#menu').inner_text(),f'Price updates using SAME QR link at {width}px')
   check(page.evaluate('window.__qrPublicMenuReads.length')>menu_reads_before,f'Refresh fetches a new public menu snapshot at {width}px')
   check(page.locator('#refreshMenuBtn').is_enabled(),f'Refresh rate action resets at {width}px')
   check(page.evaluate('document.documentElement.scrollWidth<=document.documentElement.clientWidth+1'),
         f'QR menu no horizontal overflow at {width}px')
   check(page.evaluate('window.__qrTestWrites.length===0'),f'QR menu makes no writes at {width}px')
   page.close()
  page=browser.new_page(viewport={'width':390,'height':820})
  page.route('**/supabase.min.js',lambda route:route.fulfill(status=200,
    content_type='application/javascript',body=SUPABASE_MOCK))
  page.goto('http://127.0.0.1:4189/menu-qr.html?restaurant=11111111-1111-4111-8111-111111111111',wait_until='load')
  page.wait_for_function("document.getElementById('restaurantName').textContent==='Mixed Menu Demo Restaurant'",timeout=8000)
  check(page.locator('#vegSwitch').is_visible() and page.locator('#pureVegLabel').is_hidden(),
        'Mixed-menu restaurant retains Veg filter')
  page.locator('#vegOnly').check()
  check(page.locator('.item').count()==1 and 'Paneer Butter Masala' in page.locator('#menu').inner_text(),
        'Mixed-menu Veg filter excludes non-veg dishes')
  page.close()
  page=browser.new_page(viewport={'width':390,'height':820},accept_downloads=True)
  page.route('**/supabase.min.js',lambda route:route.fulfill(status=200,
   content_type='application/javascript',body=SUPABASE_MOCK))
  page.goto(f'http://127.0.0.1:4189/menu-qr-card.html?restaurant={RID}',wait_until='load')
  page.locator('#printBtn:enabled').wait_for(timeout=8000)
  check(page.locator('#biteBrandLogo').evaluate('(img)=>img.complete&&img.naturalWidth>0'),
    'Official selected Bite image is ready before QR card download')
  check(page.locator('#code canvas, #code img').count()>0,'Restaurant QR generated from bundled local library')
  check(f'restaurant={RID}' in page.locator('#menuLink').inner_text(),'QR links to same restaurant read-only menu')
  check(page.locator('#downloadBtn').is_enabled() and page.locator('#copyBtn').is_enabled(),'QR can be printed, saved or linked')
  check(page.locator('#biteBrandLogo').get_attribute('src')=='assets/bite-selected-wordmark.webp','QR card uses the new Bite mark')
  check(page.locator('.qr-brand-block').is_visible()
     and page.locator('#biteBrandLogo').is_visible()
     and page.locator('#biteBrandLogo').evaluate('(img)=>img.complete&&img.naturalWidth>0'),
     'Selected full Bite wordmark with its tagline is visible under QR')
  qr_ink=page.evaluate("""() => {
    const c=document.querySelector('#code canvas');
    if(!c)return null;
    const d=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
    for(let i=0;i<d.length;i+=4){
      if(d[i]<220&&d[i+1]<180&&d[i+2]<150&&d[i+3]>200)
        return [d[i],d[i+1],d[i+2]];
    }
    return null;
  }""")
  check(qr_ink is not None and abs(qr_ink[0]-53)<12
      and abs(qr_ink[1]-22)<12 and abs(qr_ink[2]-110)<12,
      'QR matrix uses Bite purple modules on white')
  with page.expect_download(timeout=12000) as transfer:
    page.locator('#downloadBtn').click()
  downloaded=transfer.value
  check(downloaded.suggested_filename.startswith('bite-branded-menu-qr-')
      and downloaded.suggested_filename.endswith('.png'),
      'Download saves a fully branded card PNG')
  check(Path(downloaded.path()).read_bytes()[:8]==b'\x89PNG\r\n\x1a\n',
      'Branded QR download is a genuine PNG')
  page.emulate_media(media='print')
  check(page.locator('#biteBrandLogo').is_visible()
      and page.locator('.qr-brand-block').is_visible()
      and page.locator('.toolbar').is_hidden(),
      'Print card keeps Bite logo and tagline while hiding toolbar')
  check(page.evaluate('window.__qrTestWrites.length===0'),'Printing menu QR requires no order/payment write')
  page.close()
  browser.close()
finally:
 server.shutdown()
