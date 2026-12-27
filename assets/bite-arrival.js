(()=>{
'use strict';
const $=s=>document.querySelector(s),f=$('form'),fields=f.elements,panels=[...document.querySelectorAll('section')];
// The back button and the ID photo share a form collection key. Select the file input explicitly.
const backImage=f.querySelector('input[type=file][name=back]');
let token=location.hash.slice(1),en=false,step=0,info,busy=false;
history.replaceState(null,'',location.pathname);
const retry=document.createElement('button');
retry.id='retry-summary';retry.type='button';retry.hidden=true;
$('#summary').after(retry);
let loading=false;
const isToken=()=>/^[0-9a-f]{64}$/.test(token);
const t=x=>x.split('|')[+en],err=msg=>{$('#err').textContent=msg;scrollTo(0,0)};
function paint(){
 document.documentElement.lang=en?'en':'hi';$('#lang').textContent=en?'हिन्दी':'English';
 for(const x of document.querySelectorAll('[data-l]'))x.textContent=t(x.dataset.l);
 retry.textContent=t('फिर कोशिश करें|Retry');
 if(!retry.hidden)$('#summary').textContent=t('बुकिंग की जाँच अधूरी है। इंटरनेट जाँचकर फिर कोशिश करें।|Booking check interrupted. Check your connection and try again.');
 $('#step').textContent=t('प्री चेक-इन|Pre check-in')+' · '+(step+1)+' / 3';$('progress').value=step+1;
 $('#back').hidden=!step;panels.forEach((x,i)=>x.hidden=i!==step);
 $('button[type=submit]').textContent=busy?t('भेज रहे हैं…|Sending…'):step===2?t('जमा करें|Submit'):t('आगे →|Continue →');
 if(info){
 const correction={arrival:'आने का समय|Arrival time',identity:'पहचान पत्र|Identity',guest:'मेहमान की जानकारी|Guest details'};
 $('#summary').textContent=info.arrival+' → '+info.departure+' · '+info.adults+t(' वयस्क| adults')+' · '+info.children+t(' बच्चे| children')+' · #'+info.reference+(info.reason?' · '+t('सुधारें|Correct')+' '+t(correction[info.reason])+t('। गोपनीयता के लिए पिछली जानकारी हटा दी गई है। कृपया पूरा फॉर्म फिर भरें।|. For privacy, the previous submission was cleared. Please complete the full form again.') :'');
 $('#notice').textContent=info.terms+'\n\n'+info.privacy;
 }
}
function adjust(){
 const foreign=fields.kind.value==='out';
 if(foreign)fields.idType.value='Passport';
 fields.idType.disabled=foreign;
 const aad=fields.idType.value==='Aadhaar';
 fields.last4.pattern=aad?'[0-9]{4}':'[A-Za-z0-9]{4}';
 $('#extra').hidden=!foreign;$('#aad').hidden=!aad;$('#uploads').hidden=aad;
 fields.visa.parentElement.hidden=fields.permission.value==='exempt';
 fields.visaExpiry.parentElement.hidden=fields.permission.value!=='visa';
}
f.onchange=e=>{
 if(['kind','idType'].includes(e.target.name)){fields.front.value=backImage.value=fields.last4.value=''}
 if(!['policy','privacy'].includes(e.target.name))fields.privacy.checked=fields.policy.checked=false;
 if(['front','back','kind','idType'].includes(e.target.name))fields.masked.checked=false;
 adjust();
};
$('#lang').onclick=()=>{en=!en;paint()};
$('#back').onclick=()=>{if(!busy&&step){step--;paint();err('')}};
async function post(body){
 if(!isToken())throw Error();
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),22000);
 try{
 const res=await fetch('https://wedbgpybbgsszcmffoha.supabase.co/functions/v1/bite-precheck',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,...body}),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});
 if(!res.ok){
  const error=new Error();
  error.denied=res.status>=400&&res.status<500&&res.status!==408;
  throw error;
 }
 return await res.json();
 }finally{clearTimeout(timer)}
}
async function photo(file){
 if(!file||!['image/jpeg','image/png'].includes(file.type)||file.size>8000000)throw Error();
 const img=await createImageBitmap(file);
 try{
 const c=document.createElement('canvas'),scale=Math.min(1,1250/Math.max(img.width,img.height));
 c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);
 c.getContext('2d').drawImage(img,0,0,c.width,c.height);
 for(const q of [.84,.7,.55]){const s=c.toDataURL('image/jpeg',q).split(',')[1];if(s&&s.length<=465000)return s}
 throw Error();
 }finally{img.close()}
}
f.onsubmit=async e=>{
 e.preventDefault();if(busy||!info)return;
 for(const field of panels[step].querySelectorAll('input,textarea,select'))if(!field.closest('[hidden]')&&!field.reportValidity())return;
 if(step<2){step++;paint();err('');return}
 const data=Object.fromEntries(new FormData(f));
 // Match the single-line fields accepted by the pre-check-in validator.
 for(const key of ['city','request'])data[key]=data[key].replace(/[\r\n\t]+/g,' ').trim();
 data.foreign=data.kind==='out';
 if(!data.foreign){
  data.country='India';
  for(const key of ['passportExpiry','permission','visa','visaExpiry'])delete data[key];
 }else{
  if(data.permission==='exempt')delete data.visa;
  if(data.permission!=='visa')delete data.visaExpiry;
 }
 data.idType=fields.idType.value;
 data.companions=[...$('#others').querySelectorAll('input')].map(x=>x.value);
 for(const k of ['masked','policy','privacy'])data[k]=fields[k].checked;
 delete data.front;delete data.back;data.notice=info.notice;
 busy=true;paint();$('button[type=submit]').disabled=true;
 try{
 const front=data.idType==='Aadhaar'?null:await photo(fields.front.files[0]),back=front?await photo(backImage.files[0]):null;
 const r=await post({action:'submit',revision:info.revision,data,front,back});
 if(!r.submitted)throw Error();
 token='';f.reset();f.hidden=true;$('#done').hidden=false;err('');
 }catch{err(t('जमा होने की पुष्टि नहीं हुई। विवरण, फोटो और लिंक जाँचें या रिसेप्शन से संपर्क करें।|Submission unconfirmed. Check details, images and link or contact reception.'))}
 finally{busy=false;$('button[type=submit]').disabled=false;paint()}
};
// Retry only the read. Keep the link in memory and never replay a submission.
async function loadBooking(){
 if(loading||info)return;
 loading=true;retry.hidden=true;
 $('#summary').textContent=t('बुकिंग जाँच रहे हैं…|Checking booking…');
 try{
 const r=await post({action:'summary'});
 if(!r?.revision||!r.notice||!Number.isInteger(r.adults)||r.adults<1||r.adults>25)throw Error();
 info=r;$('#hotel').textContent=r.name;
 for(let i=1;i<r.adults;i++){
 const label=document.createElement('label');label.innerHTML=`<span data-l="वयस्क साथी ${i} का नाम|Adult companion ${i} name"></span><input maxlength="100" required>`;$('#others').append(label);
 }
 f.hidden=false;adjust();paint();
 }catch(error){
  if(error.denied||!isToken()){
   token='';
   $('#summary').textContent='लिंक उपलब्ध नहीं है। रिसेप्शन से संपर्क करें। · Link unavailable. Contact reception.';
  }else{
   retry.hidden=false;paint();
  }
 }finally{loading=false}
}
retry.onclick=loadBooking;
paint();loadBooking();
})();
