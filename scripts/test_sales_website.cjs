const {chromium}=require('playwright');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH?{executablePath:process.env.CHROMIUM_PATH}:{}),args:['--no-sandbox']});
 const base=process.env.BITE_SALES_URL||'http://127.0.0.1:8765';
 const paths=['/','/hotel-management/','/restaurant-pos/','/hotel-restaurant/','/smart-room/','/pricing/','/demo/','/about/','/help/','/contact/','/apps/','/features/','/terms/','/refunds/','/subscription/','/support/'];
 let checks=0;
 for(const width of [320,360,390,430,768,1366]){
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  for(const path of paths){
   await page.goto(base+path);
   await page.waitForLoadState('load');
   assert.equal(await page.locator('h1').count(),1,path);
   assert.equal(await page.locator('link[rel=canonical]').getAttribute('href'),'https://biteos.pages.dev'+path);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),width+' '+path+' overflow');
   assert.ok(await page.locator('main').innerText());
   assert.equal(errors.length,0,errors.join(';'));
   const links=await page.locator('a[href]').evaluateAll(as=>as.map(x=>x.getAttribute('href')));
   for(const href of links.filter(x=>paths.includes(x)))assert.ok(paths.includes(href));
   checks++;
  }
  await page.goto(base+'/pricing/');
  await page.locator('[name=rooms]').fill('25');assert.equal(await page.locator('#plan-result').innerText(),'Plus');
  await page.locator('[name=rooms]').fill('31');assert.equal(await page.locator('#plan-result').innerText(),'Pro');
  await page.locator('[name=rooms]').fill('61');assert.equal(await page.locator('#plan-result').innerText(),'Contact BITE');
  await page.locator('[name=rooms]').fill('4');await page.locator('[name=bills]').fill('0');assert.equal(await page.locator('#plan-result').innerText(),'Starter');
  await page.goto(base+'/demo/?tour=pos');assert.equal(await page.locator('#tab-pos').getAttribute('aria-selected'),'true');
  await page.getByRole('button',{name:'Practice restaurant billing',exact:true}).click();
  await page.getByRole('button',{name:'Add Paneer masala'}).click();
  await page.getByRole('button',{name:'Create sample KOT'}).click();
  await page.getByRole('button',{name:'Mark prepared'}).click();
  await page.getByRole('button',{name:'Settle sample bill'}).click();
  assert.ok((await page.locator('dialog').innerText()).includes('₹220'));
  await page.getByRole('button',{name:'Close',exact:true}).click();
  await page.goto(base+'/contact/');
  await page.locator('[name=person]').fill('Sample Tester');
  await page.locator('[name=mobile]').fill('9876543210');
  await page.locator('[name=business]').fill('Sample Hotel');
  await page.getByRole('button',{name:'Review enquiry'}).click();
  assert.ok((await page.locator('#review pre').innerText()).includes('Sample Hotel'));
  assert.ok((await page.locator('#send').getAttribute('href')).startsWith('https://wa.me/'));
  assert.equal(errors.length,0,errors.join(';'));
  await page.close();
 }
 const page=await browser.newPage();await page.goto(base+'/#pricing');await page.waitForURL(base+'/pricing/');
 assert.equal(await page.locator('h1').innerText(),'Clear plans for your business.');
 await browser.close();console.log('PASS: '+checks+' route/viewport renders, 6 calculator + demo + enquiry flows, legacy pricing redirect.');
})().catch(e=>{console.error(e);process.exit(1)});
