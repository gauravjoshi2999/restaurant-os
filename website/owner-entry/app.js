const biteAliases=new Map(Object.entries({'पनीर':'paneer',panir:'paneer',paneer:'paneer','दाल':'dal',daal:'dal','रोटी':'roti','चावल':'rice',chawal:'rice','चाय':'tea',chai:'tea','आलू':'aloo',alu:'aloo','जीरा':'jeera',jira:'jeera','मसाला':'masala','बटर':'butter','नान':'naan','तड़का':'tadka','तड़का':'tadka','लस्सी':'lassi','सब्जी':'sabzi',sabji:'sabzi','थाली':'thali','मटर':'matar',mutter:'matar','दही':'curd',dahi:'curd','कढ़ाई':'kadai',kadhai:'kadai'}));
const biteTerms=v=>String(v??'').normalize('NFKC').toLowerCase().replace(/[\p{L}\p{M}]+/gu,s=>biteAliases.get(s)||s);
const $=s=>document.querySelector(s), paths={menu:'M3 6h18M3 12h18M3 18h18',user:'M5 21v-2a7 5 0 0 1 14 0v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',play:'M4 12a8 8 0 1 1 16 0 8 8 0 1 1-16 0M10 9l5 3-5 3z',bed:'M2 5v15m0-5h20v5M3 11h7v4m0-7h8q4 0 4 4v3M5 9h2',bill:'M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2zM9 9h6m-6 5h4',book:'M5 3h14v18H5zM8 3v18m3-13h5m-5 4h4',team:'M2 20q0-6 7-6t7 6M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M17 4q5 3 0 6m1 4q4 1 4 6'}
const icon=k=>'<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[k]+'"/></svg>'
document.querySelectorAll('i').forEach(i=>i.innerHTML=icon(i.dataset.icon))
function nav(open){$('#links').classList.toggle('open',open);$('#menu').setAttribute('aria-expanded',open)}
$('#menu').onclick=()=>nav(!$('#links').classList.contains('open'))
$('nav').addEventListener('click',e=>{if(e.target.closest('a, .try'))nav(false)})
const modules=[
['bed','Front desk','See which rooms are ready','Check guests in, record advances and add room service to the right folio. Review one bill at checkout.','Room register',[['101 · Deluxe','Occupied'],['102 · Single','Ready'],['103 · Suite','Cleaning']]],
['bill','Restaurant POS','Bill a table or a room','Find menu items, change quantities and choose dine-in, takeaway or room service. Share the receipt on WhatsApp.','Table 4',[['2 × Veg thali','₹420'],['2 × Chaas','₹80'],['Bill total','₹500']]],
['book','Daily book','Close the day with clear totals','Track cash, digital payments and expenses across the hotel and restaurant. Review each business day from 11 AM to 11 AM.','Daily summary',[['Cash received','₹8,500'],['Digital payments','₹5,000'],['Expenses','₹1,200']]],
['team','Staff','Keep track of each shift','Mark attendance and half days, manage leave, and review advances before salary day.','Attendance',[['Front desk · Neha','Present'],['Kitchen · Ravi','Half day'],['Service · Ajay','On leave']]]]
const line=(a,b)=>'<div class="row line"><span>'+a+'</span><b>'+b+'</b></div>'
function view(n){$('#tabs').innerHTML=modules.map(([k,label],i)=>'<button aria-pressed="'+(n===i)+'" data-n="'+i+'">'+icon(k)+label+'</button>').join('')
let [,,title,copy,head,rows]=modules[n];$('#info').innerHTML='<h3>'+title+'</h3><p>'+copy+'</p>';$('#preview').innerHTML='<b>'+head+'</b><small>Sample dashboard</small>'+rows.map(r=>line(...r)).join('')}
$('#tabs').onclick=e=>{let b=e.target.closest('button');if(b){view(+b.dataset.n);$('#tabs').children[b.dataset.n].focus()}};view(0)
let stage=0,qty=2,billed=0
const dlg=$('dialog')
function render(){
let amount='₹'+qty*210,cur=line('Veg thali · ₹210','<span class="qty"><button aria-label="Remove one" data-inc="-1" '+(qty===1?'disabled':'')+'>−</button>'+qty+'<button aria-label="Add one" data-inc="1" '+(qty===20?'disabled':'')+'>+</button></span>')+line('Total',amount)
let steps=[
['Restaurant · Table 4','Make a bill','Mewar Kitchen · Dine-in',cur,'Create bill'],
['Restaurant · #1042','Bill ready','Create a menu link for this restaurant to include with the WhatsApp receipt.',line('Paid','₹'+billed),'Create order link'],
['WhatsApp preview','Mewar Kitchen','Thank you for dining with us! Your bill #1042 is ₹'+billed+'. Use the link below to order directly from our kitchen.',line('Order link','Mewar Kitchen menu'),'Open link as customer'],
['Customer · Pickup','Mewar Kitchen','Choose a quantity for your next pickup order.',cur,'Send demo order'],
['Restaurant · Inbox','New pickup request','The order came through your WhatsApp link. Confirm it to send it to your kitchen.',line(qty+' × Veg thali',amount),'Accept order'],
['Restaurant · Kitchen','Order accepted','The kitchen ticket is ready. The customer can now see that the restaurant accepted the order.',line('Pickup #1043',amount),'Restart demo']]
let [role,title,copy,body,action]=steps[stage]
$('#demo').innerHTML='<b>'+role+'</b><h3>'+title+'</h3><p>'+copy+'</p>'+body+'<button class="primary" id="next">'+action+'</button>'
}
function reset(){qty=2;billed=0;stage=0;render()}
$('#close').onclick=()=>dlg.close()
$('#demo').onclick=e=>{if(e.target.dataset.inc){qty+=Number(e.target.dataset.inc);render()}else if(e.target.id==='next'){if(stage===0)billed=qty*210;if(stage===2)qty=1;if(stage===5)reset();else{stage++;render()}$('#next').focus()}}
const solutions=[
['One checkout for the room and dinner','When the guest in room 102 orders dinner, the kitchen sees the request and reception sees the charge after delivery.','Check in a guest with an advance','Review a room QR order','Settle room rent and meals together','Try combined billing'],
['Know which room is ready','See which rooms are occupied, vacant or being cleaned. Record an advance and check the balance before handing over the final bill.','Check room readiness','Record a guest advance','Settle the room and send it for cleaning','Try hotel checkout'],
['Keep repeat orders at your counter','Make a table bill, then share your own menu link with the receipt. Your team decides whether to accept the next pickup order.','Prepare a table bill','Preview a WhatsApp receipt','Confirm a direct pickup order','Try restaurant POS']]
function choose(n){let [h,p,a,b,c,d]=solutions[n];document.querySelectorAll('[data-type]').forEach((el,i)=>el.setAttribute('aria-pressed',i===n))
$('.solution img').hidden=n===2;$('.billpaper').hidden=n!==2
$('#solution').innerHTML='<h3>'+h+'</h3><p>'+p+'</p><ul class="checks"><li>'+[a,b,c].join('</li><li>')+'</li></ul><button class="primary">'+d+'</button>'
$('#solution button').onclick=()=>n===2?food():hotel(n===1)}
$('.choice').onclick=e=>{if(e.target.dataset.type)choose(+e.target.dataset.type)};choose(0)
function openDemo(){if(!dlg.open)dlg.showModal();dlg.scrollTop=0}
function food(){reset();openDemo();$('#next').focus()}
const panel=$('#demo')
function pick(){panel.innerHTML='<h3>Choose your demo</h3><p>Try a shift at Mewar Kitchen & Hotel.</p><button class="primary" id="combined">Hotel + room service</button><button class="outline" id="rooms">Hotel check-in & checkout</button><button class="outline" id="pos">POS + WhatsApp order</button><button class="outline" id="practicePos">Practice restaurant billing</button>';openDemo()
$('#combined').onclick=()=>hotel(false);$('#rooms').onclick=()=>hotel(true);$('#pos').onclick=food;$('#combined').focus();$('#practicePos').onclick=practicePOS}
function hotel(only=false){
let step=0,advance=500
function draw(){
let meal=only?0:420
let ledger=line('Room 102 · 1 night','₹1,500')+(only?'':line('Delivered · 2 thalis','₹420'))+line('Advance','− ₹'+advance)+line('Balance','₹'+(1500+meal-advance))
let [label,heading,body,cta]=[
['Reception · Room 102','Check in a guest',line('Deluxe · Ready','₹1,500 / night')+'<label for="advance">Advance received</label><select id="advance"><option value="0">₹0</option><option value="500" selected>₹500</option><option value="1000">₹1,000</option></select>','Confirm check-in'],
['Guest · Room 102','Order from the room','<p>Sample menu after a guest scans the room QR.</p>'+line('2 × Veg thali','₹420')+line('Food on room bill','₹0'),'Request room service'],
['Kitchen · Room 102','Food request received',line('2 × Veg thali','₹420')+line('Food on room bill','₹0'),'Accept and prepare'],
['Staff · Room 102','Confirm delivery','<p>Verify the room and items before posting this charge.</p>'+line('2 × Veg thali','₹420')+line('Food on room bill','₹0'),'Delivered · Add ₹420 to room'],
['Reception · Room 102','Review checkout',ledger,'Collect ₹'+(1500+meal-advance)+' & check out'],
['Housekeeping · Room 102','Checkout complete',line('Balance','₹0')+line('Room status','Cleaning'),'Choose another demo']
][step]
panel.innerHTML='<b>'+label+'</b><h3>'+heading+'</h3>'+body+'<button class="primary" id="proceed">'+cta+'</button>'
$('#proceed').onclick=()=>{if(step===5)return pick();if(step===0)advance=Number($('#advance').value);step=only&&step===0?4:step+1;draw()}
openDemo();(step===0?$('#advance'):$('#proceed')).focus()
}draw()}
document.querySelectorAll('.try').forEach(b=>b.onclick=pick)
document.querySelectorAll('.hotel').forEach(b=>b.onclick=()=>hotel(false))
$('.food').onclick=food
document.addEventListener('keydown',e=>{if(e.key==='Escape')nav(false)})
const enquiry=$('#lead'),review=$('#review'),phone=enquiry.elements.mobile
let message=''
phone.oninput=()=>phone.setCustomValidity('')
enquiry.onsubmit=e=>{
 e.preventDefault()
 const v=Object.fromEntries(new FormData(enquiry))
 const num=v.mobile.replace(/[\s()-]/g,'').replace(/^(?:\+91|91|0)(?=\d{10}$)/,'')
 if(!/^[6-9]\d{9}$/.test(num)){phone.setCustomValidity('Enter a valid 10-digit Indian mobile number.');phone.reportValidity();return}
 const email=v.via==='email'
 message=['Hello Bite, I have a business enquiry.','Name: '+v.person.trim(),'Mobile: +91 '+num,'Business: '+v.business.trim(),'Type: '+v.kind,'Interested in: '+v.interest,v.message.trim()].filter(Boolean).join('\n')
 $('#recipient').textContent='To '+enquiry.elements.via.selectedOptions[0].textContent
 $('#review pre').textContent=message
 $('#send').textContent=email?'Open email app':'Open WhatsApp'
 $('#send').href=(email?'mailto:biteadmin123@gmail.com?subject=Bite%20business%20enquiry&body=':'https://wa.me/'+v.via+'?text=')+encodeURIComponent(message)
 enquiry.hidden=true;review.hidden=false;$('#copyState').textContent='';$('#send').focus()
}
$('#editLead').onclick=()=>{review.hidden=true;enquiry.hidden=false;$('#send').removeAttribute('href');$('#review pre').textContent='';enquiry.elements.person.focus()}
$('#copyLead').onclick=async()=>{try{await navigator.clipboard.writeText(message);$('#copyState').textContent='Message copied.'}catch{$('#copyState').textContent='Select the message above to copy it manually.'}}
const socialLinks=[]
for(const {label,url} of socialLinks){if(!url.startsWith('https://'))continue;const link=document.createElement('a');link.textContent=label;link.href=url;link.target='_blank';link.rel='noopener noreferrer';$('#social').append(link);$('#social').hidden=false}


// A browser-only practice counter. It intentionally does not import the Owner
// runtime, access session/storage, send requests or create canonical records.
function practicePOS(){
 const menu=[['Veg thali',210],['Dal fry',140],['Paneer masala',220],['Roti',15],['Rice',90],['Chaas',40],['Tea',25],['Poha',60]];
 const cart=new Map();
 let phase='draft',total=0,tender='Cash',service='Dine-in',table='Table 1';
 const money=n=>'₹'+n.toLocaleString('en-IN');
 panel.innerHTML='<b>Practice counter · sample outlet</b><h3>Restaurant POS</h3><p>Make a sample KOT and settle a sample bill. Prices are illustrative totals; no tax or payment is processed.</p><div id="practiceControls"></div><button class="outline" id="practiceBack">Choose another demo</button>';
 const controls=$('#practiceControls');
 $('#practiceBack').onclick=pick;
 function draw(){
   const rows=[...cart.entries()].map(([i,q])=>line(q+' × '+menu[i][0],money(menu[i][1]*q))).join('');
   total=[...cart.entries()].reduce((n,[i,q])=>n+menu[i][1]*q,0);
   if(phase==='draft'){
     controls.innerHTML='<label for="practiceService">Order type</label><select id="practiceService"><option>Dine-in</option><option>Takeaway</option></select><div id="practiceTableWrap"><label for="practiceTable">Table</label><select id="practiceTable"><option>Table 1</option><option>Table 2</option><option>Table 3</option></select></div><label for="practiceSearch">Search menu</label><input type="search" id="practiceSearch" placeholder="Search dishes" autocomplete="off"><div class="practice-menu" id="practiceMenu"></div><div class="practice-cart" aria-live="polite" id="practiceCart"></div><button class="primary" id="practiceKot" disabled>Create sample KOT</button>';
     $('#practiceService').value=service;$('#practiceTable').value=table;
     $('#practiceTableWrap').hidden=service!=='Dine-in';
     $('#practiceService').onchange=e=>{service=e.target.value;$('#practiceTableWrap').hidden=service!=='Dine-in'};
     $('#practiceTable').onchange=e=>table=e.target.value;
     function paintMenu(){
       const query=biteTerms($('#practiceSearch').value.trim());
       const matches=menu.map(([name,price],i)=>({name,price,i})).filter(x=>biteTerms(x.name).includes(query));
       $('#practiceMenu').innerHTML=matches.length?matches.map(({name,price,i})=>'<div class="row practice-item"><span>'+name+'<small>'+money(price)+'</small></span><span class="qty"><button data-remove="'+i+'" aria-label="Remove '+name+'" '+(!cart.has(i)?'disabled':'')+'>−</button><span>'+ (cart.get(i)||0) +'</span><button data-add="'+i+'" aria-label="Add '+name+'" '+((cart.get(i)||0)>=20?'disabled':'')+'>+</button></span></div>').join(''):'<p>No matching sample dishes.</p>';
       total=[...cart.entries()].reduce((n,[i,q])=>n+menu[i][1]*q,0);
       $('#practiceCart').innerHTML=line('Items',[...cart.values()].reduce((a,b)=>a+b,0))+line('Sample total',money(total));
       $('#practiceKot').disabled=!cart.size;
     }
     $('#practiceSearch').oninput=paintMenu;
     $('#practiceMenu').onclick=e=>{
       const button=e.target.closest('button');if(!button||button.disabled)return;
       const add=button.hasAttribute('data-add'),i=Number(add?button.dataset.add:button.dataset.remove);
       if(!Number.isInteger(i)||!menu[i])return;
       const next=(cart.get(i)||0)+(add?1:-1);if(next<0||next>20)return;
       if(next)cart.set(i,next);else cart.delete(i);
       const attr=add?'data-add':'data-remove';paintMenu();
       const same=controls.querySelector('['+attr+'="'+i+'"]');if(same&&!same.disabled)same.focus();else controls.querySelector('[data-add="'+i+'"]')?.focus();
     };
     $('#practiceKot').onclick=()=>{if(!cart.size||phase!=='draft')return;phase='kitchen';draw()};
     paintMenu();$('#practiceSearch').focus();
   }else if(phase==='kitchen'){
     controls.innerHTML='<div class="practice-ticket"><b>KOT · Sample #1</b><small>'+service+(service==='Dine-in'?' · '+table:'')+'</small>'+rows+line('Total',money(total))+'</div><button class="primary" id="practiceReady">Mark prepared</button>';
     $('#practiceReady').onclick=()=>{if(phase!=='kitchen')return;phase='payment';draw()};$('#practiceReady').focus();
   }else if(phase==='payment'){
     controls.innerHTML='<div class="practice-ticket"><b>Ready for settlement</b>'+rows+line('Sample total',money(total))+'</div><label for="practiceTender">Recorded payment method (simulation)</label><select id="practiceTender"><option>Cash</option><option>UPI</option><option>Card</option></select><button class="primary" id="practiceSettle">Settle sample bill</button>';
     $('#practiceTender').value=tender;
     $('#practiceSettle').onclick=()=>{if(phase!=='payment')return;tender=$('#practiceTender').value;phase='receipt';draw()};$('#practiceTender').focus();
   }else{
     controls.innerHTML='<div class="practice-ticket"><b>Sample receipt · not a tax invoice</b>'+rows+line('Recorded '+tender,money(total))+line('Balance',money(0))+'</div><h3>Practice daily book</h3>'+line('Bills completed',1)+line('Sample collections',money(total))+'<button class="primary" id="practiceReset">Reset practice counter</button>';
     $('#practiceReset').onclick=practicePOS;$('#practiceReset').focus();
   }
 }
 openDemo();draw();
}
