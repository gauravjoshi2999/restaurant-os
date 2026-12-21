"use strict";
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>[...r.querySelectorAll(s)];
const solutions={hotel:{title:'A clearer view of every room.',items:['Guest register, room availability and checkout','Housekeeping and room status','Daily collection overview']},mixed:{title:'Reception and kitchen, in sync.',items:['Room and restaurant billing in one workspace','Staff-confirmed food charges to the room','Smart Room QR requests and status tracking']},restaurant:{title:'Keep every bill moving.',items:['Dine-in, takeaway and menu management','Fast item search and quantity controls','Cashbook and staff workflows']}};
function solutionRender(key){const s=solutions[key];$$('.solution-tab').forEach(b=>{let active=b.dataset.solution===key;b.classList.toggle('is-active',active);b.setAttribute('aria-selected',active)});$('#solution-info').innerHTML='<h3>'+s.title+'</h3><ul>'+s.items.map(x=>'<li>'+x+'</li>').join('')+'</ul>'}solutionRender('hotel');$$('.solution-tab').forEach(b=>b.addEventListener('click',()=>solutionRender(b.dataset.solution)));
const toggle=$('.menu-toggle');toggle.onclick=()=>{const open=$('#nav').classList.toggle('open');toggle.setAttribute('aria-expanded',open);toggle.setAttribute('aria-label',open?'Close navigation':'Open navigation')};$$('#nav a').forEach(a=>a.onclick=()=>{$('#nav').classList.remove('open');toggle.setAttribute('aria-expanded','false');toggle.setAttribute('aria-label','Open navigation')});
if('IntersectionObserver'in window&&!matchMedia('(prefers-reduced-motion:reduce)').matches){document.documentElement.classList.add('js');const io=new IntersectionObserver(entries=>entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('seen');io.unobserve(e.target)}}),{threshold:.07});$$('.reveal').forEach(e=>io.observe(e))}else $$('.reveal').forEach(e=>e.classList.add('seen'));
const roomGuide={
 ready:['Guest check-in','Choose a ready room, enter guest details and record the advance.'],
 occupied:['In-house services','Verify the active stay before linking a service request or a bill.'],
 cleaning:['Housekeeping','Track the cleaning task and mark the room ready when work is complete.'],
 reserved:['Arrival planning','Review the booking dates and guest details before assigning a room.']
};
for(const button of $$('[data-room]'))button.addEventListener('click',()=>{
 const [title,copy]=roomGuide[button.dataset.room];
 for(const b of $$('[data-room]')){
  b.setAttribute('aria-pressed',String(b===button));
  b.classList.toggle('selected',b===button);
 }
 $('#hero-bill .bill-state').textContent=button.textContent;
 $('#hero-bill h4').textContent=title;
 $('#hero-bill p').textContent=copy;
});
const tour={
 rooms:['From arrival to checkout','Check which rooms are ready and keep charges connected to the right stay.','Choose a ready room','Verify guest details and record the advance','Review the folio and settle at checkout','Check-in demo','checkin'],
 pos:['From order to bill','Find dishes by name or code in English or Hindi. Choose the service channel before billing.','Select a table, takeaway or room','Check items, quantities and prices','Print the kitchen ticket and review the bill','Practise billing','billing'],
 smart:['Smart Room QR','The printed QR identifies a room. It does not grant access to guest information.','Confirm access with a private stay link','Request a service or order from the hotel','Staff confirm delivery before any food charge','Try room service','service'],
 cash:['Review the business day','Follow sales, receipts and expenses separately. The day runs from 11 AM until 11 AM the following day.','Review hotel and restaurant sales','Compare cash and digital receipts','Check expenses before closing the day','Explore a checkout','checkin'],
 staff:['Manage a shift','Keep attendance and pay records organised. Staff see work according to their assigned permissions.','Review attendance and leave requests','Record an advance or bonus','Review salary and payment history','Discuss staff setup','contact']
};
function switchTab(key){
 const [title,desc,a,b,c,label,mode]=tour[key];
 for(const tab of $$('[data-tab]')){
  const selected=key===tab.dataset.tab;
  tab.setAttribute('aria-selected',String(selected));tab.tabIndex=selected?0:-1;
 }
 // Only the fixed product catalogue is rendered as HTML.
 const target=$('#tour-content');
 target.setAttribute('aria-labelledby','tab-'+key);
 target.innerHTML='<div class="tour-layout"><div class="tour-main"><div class="eyebrow">OWNER WORKSPACE</div><h3>'+title+'</h3><p>'+desc+'</p>'+
 (mode==='contact'?'<a href="#enquiry" class="btn primary">'+label+'</a>':'<button class="btn primary" data-practice="'+mode+'">'+label+'</button>')+
 '</div><ol class="tour-panel">'+[a,b,c].map((step,i)=>'<li><b>0'+(i+1)+'</b>'+step+'</li>').join('')+'</ol></div>';
}
for(const tab of $$('[data-tab]')){
 tab.id='tab-'+tab.dataset.tab;tab.setAttribute('aria-controls','tour-content');
 tab.onclick=()=>switchTab(tab.dataset.tab);
}
switchTab('rooms');
for(const trigger of $$('[data-tour]'))trigger.onclick=()=>{
 switchTab(trigger.dataset.tour);
 $('#tour').scrollIntoView({block:'start'});
 $('#tab-'+trigger.dataset.tour).focus({preventScroll:true});
};
for(const list of $$('[role=tablist]')){
 const tabs=$$('[role=tab]',list);
 tabs.forEach((tab,i)=>{
  if(tab.dataset.solution){
   tab.id='sol-'+tab.dataset.solution;tab.setAttribute('aria-controls','solution-info');
   const sync=()=>{$('#solution-info').setAttribute('aria-labelledby',tab.id);for(const b of tabs)b.tabIndex=b===tab?0:-1};
   if(i===0)sync();
   tab.addEventListener('click',sync);
  }
  tab.addEventListener('keydown',e=>{
   const n=tabs.length,which={ArrowLeft:(i+n-1)%n,ArrowRight:(i+1)%n,Home:0,End:n-1}[e.key];
   if(!Number.isInteger(which))return;
   e.preventDefault();tabs[which].focus();tabs[which].click();
  });
 });
}
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&$('#nav').classList.contains('open')){toggle.click();toggle.focus();}
});
document.addEventListener('click',e=>{
 if($('#nav').classList.contains('open')&&!e.target.closest('#nav,.menu-toggle'))toggle.click();
});
const practiceURL=new URL('practice.js',document.currentScript.src);
let loading=false;
document.addEventListener('click',async e=>{
 const button=e.target.closest('button[data-practice]');
 if(!button||loading)return;
 loading=true;button.setAttribute('aria-busy','true');
 const status=$('#practice-status');status.hidden=true;
 try{
  const module=await import(practiceURL.href);
  if(button.isConnected)module.start(button.dataset.practice);
 }catch{
  status.textContent='Practice could not load. Check your connection and try again.';status.hidden=false;
 }finally{button.removeAttribute('aria-busy');loading=false;}
});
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
