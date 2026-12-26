'use strict';
(() => {
 const $=id=>document.getElementById(id);
 const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const origin='https://biteos.pages.dev';
 const dashboard='/restaurant-os/';
 const state={kind:'hybrid',owner:'',name:'',phone:'',city:'',address:'',groups:[],tables:0,menu:'',diet:'veg'};
 let client,identity='',busy=false,screen='begin',lang='en',email='',requestId='',ready=null;
 const hi=(en,h)=>lang==='hi'?h:en;
 const hotel=()=>state.kind!=='restaurant',food=()=>state.kind!=='hotel';
 const kindLabels=()=>({hybrid:hi('Hotel & restaurant','होटल और रेस्टोरेंट'),hotel:hi('Hotel','होटल'),restaurant:hi('Restaurant or café','रेस्टोरेंट या कैफ़े')});
 const btn=(id,txt,cls='link')=>'<button type="button" data-action="'+id+'" class="'+cls+'">'+txt+'</button>';
 const inp=(k,label,attrs='',value=state[k])=>'<label class="field">'+label+'<input name="'+k+'" value="'+esc(value)+'" '+attrs+'></label>';
 const duo=(a,b)=>'<div class="two">'+a+b+'</div>';
 const submit=label=>'<button type="submit" class="solid wide">'+label+'</button>';
 const info=s=>'<div class="previewtip">'+s+'</div>';
 const header=(title,desc)=>'<h1>'+title+'</h1><p>'+desc+'</p>';
 const loginLink=()=>'<a href="'+dashboard+'">'+hi('Owner login','मालिक लॉगिन')+'</a>';
 const line=(a,b)=>'<div class="between line"><span>'+a+'</span><b>'+esc(b)+'</b></div>';
 const text=(k,label,len)=>inp(k,label,'required maxlength="'+len+'"');
 function note(message,bad=true){
   $('result').textContent=message;
   $('result').className=message?(bad?'alert spacer':'previewtip spacer'):'';
   if(message)$('result').focus();
 }
 function lock(flag){
   busy=flag;
   const fs=$('fields');if(fs)fs.disabled=flag;
   $('language').disabled=flag;$('low').querySelectorAll('button').forEach(el=>el.disabled=flag);
   $('body').setAttribute('aria-busy',String(flag));
 }
 function group(g,i){
   return '<div class="group">'+textRow('category',hi('Room type','कमरे का प्रकार'),g.type,60)+
     inp('numbers',hi('Room numbers, comma separated','कमरा नंबर, कॉमा से अलग करें'),'required maxlength="330" placeholder="101, 102, 103"',g.numbers)+
     inp('rate',hi('Nightly rate in ₹','किराया प्रति रात ₹'),'required type="number" min="1" max="9999999" step=".01" inputmode="decimal"',g.rate)+
     duo(inp('adults',hi('Adults','वयस्क'),'type="number" required min="1" max="20"',g.adults),
         inp('children',hi('Children','बच्चे'),'type="number" required min="0" max="20"',g.children))+
     btn('remove:'+i,hi('Remove type','यह प्रकार हटाएँ'))+'</div>';
 }
 function textRow(name,label,v,n){return inp(name,label,'required maxlength="'+n+'"',v)}
 function menuFields(){
   return '<h2>'+hi('Restaurant application','रेस्टोरेंट आवेदन')+'</h2>'+info(hi('You can add tables and items later. Internal POS and public restaurant listing have separate requirements.','टेबल और आइटम बाद में भी जोड़ सकते हैं। निजी POS और सार्वजनिक लिस्टिंग की शर्तें अलग हैं।'))+
   inp('tables',hi('Number of tables','टेबल की संख्या'),'required type="number" min="0" max="150" inputmode="numeric"')+
   '<label class="field">'+hi('Import CSV / TSV (optional)','CSV / TSV फ़ाइल से मेन्यू जोड़ें (वैकल्पिक)')+'<input id="menuFile" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values"><small>'+hi('Choose a spreadsheet exported as UTF-8 CSV or TSV. Valid rows replace the menu draft below; review them before submitting.','स्प्रेडशीट को UTF-8 CSV या TSV में सेव करें। सही लाइनें नीचे के मेन्यू ड्राफ्ट को बदलेंगी; जमा करने से पहले जाँचें।')+'</small></label>'+
   '<label class="field">'+hi('Paste menu (optional)','मेन्यू पेस्ट करें (वैकल्पिक)')+'<textarea rows="5" name="menu" maxlength="25000" placeholder="Tea, 20, veg&#10;Egg curry, 150, egg">'+esc(state.menu)+'</textarea><small>'+hi('Up to 250 rows. Name, price and veg / egg / nonveg. Use commas or spreadsheet tabs.','250 लाइन तक। नाम, कीमत और veg / egg / nonveg को कॉमा या टैब से अलग करें।')+'</small></label>';
 }
 function formBody(){
   switch(screen){
   case 'begin':return '<p>'+hi('Checking your session…','सेशन जाँचा जा रहा है…')+'</p>';
   case 'register':case 'signin':{
     const reg=screen==='register';
     return header(reg?hi('Create your account','अपना अकाउंट बनाएँ'):hi('Continue your setup','सेटअप जारी रखें'),
       reg?hi('Use your own email. Confirm it before adding your property. No card required.','अपने ईमेल की पुष्टि करके बिज़नेस जोड़ें। कार्ड की ज़रूरत नहीं है।'):hi('Use your verified email and password. Existing owners can go straight to their dashboard.','अपने सत्यापित ईमेल और पासवर्ड से लॉगिन करें।'))+
       inp('email',hi('Email','ईमेल'),'type="email" required maxlength="180" autocomplete="email"',email)+
       inp('password',hi('Password','पासवर्ड'),'type="password" '+(reg?'minlength="10" autocomplete="new-password"':'autocomplete="current-password"')+' required','')+
       (reg?'<small>'+hi('At least 10 characters. Use a unique password.','कम से कम 10 अक्षर और अलग पासवर्ड रखें।')+'</small>':'')+
       submit(reg?hi('Create account','अकाउंट बनाएँ'):hi('Sign in','लॉगिन करें'))+
       btn(reg?'signin':'register',reg?hi('Already registered? Continue setup','पहले से अकाउंट है? सेटअप जारी रखें'):hi('Create an account','नया अकाउंट बनाएँ'));
   }
   case 'verify':return header(hi('Check your email','ईमेल देखें'),hi('If registration is available, open the confirmation email, then sign in to finish setup. If you already have an account, sign in directly.','पुष्टि का ईमेल खोलें, फिर वापस आकर लॉगिन करें। पहले से खाता है तो सीधे लॉगिन करें।'))+btn('signin',hi('Continue to sign in','लॉगिन करें'),'solid')+btn('register',hi('Change email','ईमेल बदलें'));
   case 'profile':return header(hi('Your business','आपका बिज़नेस'),hi('One private workspace for your first property.','अपनी पहली प्रॉपर्टी के लिए एक निजी डैशबोर्ड।'))+
     '<div class="choice">'+Object.entries(kindLabels()).map(([k,v])=>'<label><input type="radio" name="kind" value="'+k+'" '+(k===state.kind?'checked':'')+'>'+v+'</label>').join('')+'</div>'+
     text('owner',hi('Owner name','मालिक का नाम'),80)+text('name',hi('Business name','बिज़नेस का नाम'),100)+
     duo(inp('phone',hi('Contact mobile','मोबाइल नंबर'),'required type="tel" autocomplete="tel-national" pattern="[6-9][0-9]{9}" maxlength="10" placeholder="10 digits" inputmode="tel"'),text('city',hi('City','शहर'),80))+
     inp('address',hi('Business address','बिज़नेस का पता'),'required minlength="3" maxlength="300"')+submit(hi('Continue','आगे बढ़ें'));
   case 'inventory':return header(esc(state.name),hi('Add only real business details. You can finish inventory later.','सिर्फ़ सही जानकारी भरें। बाकी सेटअप बाद में कर सकते हैं।'))+
     (hotel()?'<h2>'+hi('Rooms & rates','कमरे और किराया')+'</h2><small>'+hi('Up to 15 rooms. Add rooms of the same type and rate together.','अधिकतम 15 कमरे। एक जैसे किराये और प्रकार के कमरे साथ जोड़ें।')+'</small><div id="rows">'+state.groups.map(group).join('')+'</div>'+btn('add',hi('+ Add room type','+ कमरे का प्रकार जोड़ें'),'outline'):'')+
     (food()?menuFields():'')+submit(hi('Review details','जानकारी जाँचें'))+btn('profile',hi('Back','पीछे'));
   case 'review':return header(hi('Review and confirm','जाँचकर पुष्टि करें'),hi('This saves real records to your business.','यह जानकारी आपके असली बिज़नेस में सेव होगी।'))+
     '<div>'+line(kindLabels()[state.kind],state.name)+line(hi('Owner','मालिक'),state.owner)+line(hi('Phone','फ़ोन'),state.phone)+line(hi('Address','पता'),state.address+', '+state.city)+
     (hotel()?line(hi('Rooms','कमरे'),ready.rooms.length):'')+(food()?line(hi('Tables','टेबल'),ready.tables)+line(hi('Menu items','आइटम'),ready.menu.length):'')+'</div>'+
     info(conditions())+submit(food()?(hotel()?hi('Start trial & submit application','ट्रायल शुरू करें और आवेदन भेजें'):hi('Submit restaurant application','रेस्टोरेंट आवेदन भेजें')):hi('Start private hotel trial','निजी होटल ट्रायल शुरू करें'))+btn('inventory',hi('Edit details','जानकारी बदलें'));
   case 'done':return header(hi('Your workspace is ready','आपका डैशबोर्ड तैयार है'),hi('Sign in with this email whenever you return.','अगली बार इसी ईमेल से लॉगिन करें।'))+
     (hotel()?'<div class="success">'+hi('Private hotel trial started. See Subscription in your owner settings for usage and dates.','निजी होटल ट्रायल शुरू हुआ। उपयोग और तारीखें सेटिंग्स में Subscription में देखें।')+'</div>':'')+
     (food()?info(hi('Restaurant application submitted. No public listing was created. ','रेस्टोरेंट आवेदन जमा हुआ। सार्वजनिक लिस्टिंग नहीं बनी है। ')+posNotice()):'')+openDesk();
   case 'linked':return header(hi('Account already linked','अकाउंट पहले से जुड़ा है'),hi('Open your dashboard. For POS, check the linked outlet, your permissions and your available billing allowance.','डैशबोर्ड खोलें। POS के लिए जुड़ा आउटलेट, अपनी अनुमति और बची हुई बिल सीमा जाँचें।'))+openDesk();
   case 'retry':return header(hi('Check your account','अपना अकाउंट जाँचें'),hi('We could not confirm the last step. Recheck before trying again.','पिछले चरण की पुष्टि नहीं हो पाई। फिर से जाँचें।'))+btn('check',hi('Check status','स्थिति जाँचें'),'solid');
   }
 }
 function openDesk(){return '<a class="solid" href="'+dashboard+'">'+hi('Open owner dashboard','मालिक डैशबोर्ड खोलें')+'</a>'}
 function posNotice(){
   return hotel()
     ? hi('For internal bills, open POS. A linked outlet, billing permission and available trial or plan allowance are required.','निजी बिल के लिए POS खोलें। जुड़ा आउटलेट, बिलिंग की अनुमति और ट्रायल या प्लान में बची बिल सीमा ज़रूरी है।')
     : hi('Restaurant-only accounts have no hotel trial. Internal POS requires a linked outlet, billing permission and an active plan with bills remaining. Contact BITE support for activation.','केवल रेस्टोरेंट को होटल ट्रायल नहीं मिलता। निजी POS के लिए जुड़ा आउटलेट, बिलिंग अनुमति और सक्रिय प्लान में बची बिल सीमा ज़रूरी है। सेवा शुरू करने के लिए BITE सहायता से संपर्क करें।');
 }
 function conditions(){return (hotel()?hi('30-day private hotel trial. No payment or automatic renewal. ','30 दिन का निजी होटल ट्रायल। कोई भुगतान या ऑटो रिन्यूअल नहीं। '):'')+(food()?posNotice()+' ':'')+hi('Public listing and online sales stay off.','सार्वजनिक लिस्टिंग और ऑनलाइन बिक्री बंद रहेंगी।')}
 function draw(next=screen){
   screen=next;
   const labels=[hi('Account','अकाउंट'),hi('Business','बिज़नेस'),hi('Setup','सेटअप'),hi('Review','समीक्षा'),hi('Dashboard','डैशबोर्ड')];
   const n=({profile:1,inventory:2,review:3,done:4,linked:4})[screen]||0;
   document.documentElement.lang=lang==='hi'?'hi':'en-IN';
   $('language').textContent=hi('हिन्दी','English');$('help').textContent=hi('Help','सहायता');
   $('railTitle').textContent=hi('Set up Bite','Bite सेटअप');$('terms').textContent=conditions();
   $('steps').innerHTML=labels.map((x,i)=>'<li '+(i===n?'aria-current="step"':i<n?'class="done"':'')+'><span>'+(i+1)+'</span>'+x+'</li>').join('');
   $('bar').innerHTML=labels.map((x,i)=>'<span class="'+(i<=n?'done':'')+'"></span>').join('');
   $('body').innerHTML='<div class="overline">'+(n+1)+' / 5 · '+labels[n]+'</div><form id="form"><fieldset class="stack" id="fields">'+formBody()+'</fieldset></form>';
   $('low').innerHTML=identity?btn('logout',hi('Sign out here','यहाँ लॉगआउट करें')):loginLink();
   lock(busy);note('');window.scrollTo(0,0);
 }
 function capture(){
   const v=new FormData($('form'));
   if(v.has('email'))email=v.get('email').trim();
   if(screen==='profile')for(const k of ['owner','kind','phone','city','name','address'])state[k]=v.get(k).trim();
   if(screen==='inventory'){
     if(hotel())state.groups=v.getAll('category').map((type,i)=>({type:type.trim(),...Object.fromEntries(['numbers','rate','adults','children'].map(k=>[k,v.getAll(k)[i].trim()]))}));
     if(food()){state.menu=v.get('menu');state.tables=+v.get('tables')}
   }
 }
 // Keep the existing validation limits and registration data contract.
 function parseMenu(value,fromFile=false){
   const menu=[],names=new Set();
   const lines=(fromFile?value.replace(/^\uFEFF/,''):value).split(/\r?\n/);
   let first=true;
   for(const [row,raw] of lines.entries()){
     if(!raw.trim())continue;
     const fail=()=>Error(hi('Check menu row ','मेन्यू लाइन जाँचें ')+(row+1));
     const parts=(fromFile?splitMenuFileRow(raw,fail):raw.split(raw.includes('\t')?'\t':',')).map(s=>s.trim());
     if(first&&fromFile&&parts.map(x=>x.toLowerCase()).join(',')==='name,price,diet'){first=false;continue}
     first=false;
     const [name,price,group]=parts,k=(name||'').toLowerCase();
     const diet=(group||'').toLowerCase().replace(/[-_ ]/g,'');
     if(parts.length!==3||!name||name.length>100||/[\t\r\n]/.test(name)||names.has(k)||!/^[1-9]\d{0,5}(\.\d{1,2})?$/.test(price)||!['veg','nonveg','egg'].includes(diet)||menu.length>=250)throw fail();
     menu.push({name,price:Number(price),diet});names.add(k);
   }
   return menu;
 }
 function splitMenuFileRow(raw,fail){
   // CSV permits quoted commas and escaped quotes; reject multiline fields.
   const sep=raw.includes('\t')?'\t':',';
   const cells=[];let value='',quoted=false,closed=false;
   for(let i=0;i<raw.length;i++){
     const c=raw[i];
     if(quoted){
       if(c==='"'&&raw[i+1]==='"'){value+='"';i++}
       else if(c==='"'){quoted=false;closed=true}
       else value+=c;
     }else if(c===sep){cells.push(value);value='';closed=false}
     else if(closed){if(c!==' ')throw fail()}
     else if(c==='"'&&!value.trim()){value='';quoted=true}
     else if(c==='"')throw fail();
     else value+=c;
   }
   if(quoted)throw fail();
   cells.push(value);return cells;
 }
 document.addEventListener('change',async event=>{
   const input=event.target;
   if(input.id!=='menuFile'||screen!=='inventory'||busy||!food())return;
   const file=input.files?.[0],field=$('form').elements.menu,original=field.value,actor=identity;
   if(!file)return;
   const current=()=>input.isConnected&&screen==='inventory'&&!busy&&identity===actor&&input.files?.[0]===file&&$('form').elements.menu===field&&field.value===original;
   try{
     if(!/\.(csv|tsv)$/i.test(file.name)||file.size>100000)throw Error(hi('Use a CSV or TSV file under 100 KB.','100 KB तक की CSV या TSV फ़ाइल चुनें।'));
     const rows=parseMenu(await file.text(),true);
     if(!current())return;
     if(!rows.length)throw Error(hi('The file has no menu items.','फ़ाइल में कोई मेन्यू आइटम नहीं है।'));
     const draft=rows.map(r=>[r.name,r.price.toFixed(2),r.diet].join('\t')).join('\n');
     if(draft.length>25000)throw Error(hi('Menu exceeds 25,000 characters.','मेन्यू 25,000 अक्षरों से अधिक है।'));
     field.value=draft;
     note(hi('Imported '+rows.length+' items into your draft. Review before submitting.','ड्राफ्ट में '+rows.length+' आइटम जोड़े गए। भेजने से पहले जाँचें।'),false);
   }catch(error){if(current())note(error.message||hi('Could not read file.','फ़ाइल नहीं पढ़ पाए।'))}
   finally{if(input.isConnected&&input.files?.[0]===file)input.value=''}
 });
 function prepare(){
   const rooms=[],menu=[],ids=new Set();
   if(hotel())for(const g of state.groups)for(const n of g.numbers.split(',')){
     let number=n.trim(),k=number.toLowerCase();
     if(!g.type||!number||number.length>20||ids.has(k)||rooms.length>=15)throw Error(hi('Check room types and numbers. Up to 15 unique rooms.','प्रकार और नंबर जाँचें। 15 अलग कमरे ही जोड़ें।'));
     rooms.push({number,type:g.type,rate:Number(g.rate),adults:+g.adults,children:+g.children});ids.add(k);
   }
   if(food())menu.push(...parseMenu(state.menu));
   const {name,owner,phone,city,address}=state;
   return {type:state.kind,name,owner,phone,city,address,rooms,menu,tables:food()?state.tables:0};
 }
 function dataOf(response){
   if(response.error)throw response.error;
   return response.data;
 }
 async function inspect(){
   const session=dataOf(await client.auth.getSession()).session;
   if(!session){
     if(identity)throw Error('expired');
     return 'guest';
   }
   const user=dataOf(await client.auth.getUser()).user;
   if(!user || !user.id || session.user.id!==user.id || (identity && user.id!==identity))throw Error('changed');
   identity=user.id;
   if(user.is_anonymous || !user.email_confirmed_at || !user.email)return 'denied';
   if(dataOf(await client.rpc('is_platform_admin'))!==false)return 'denied';
   const [properties,members]=await Promise.all([
     client.rpc('bite_owner_context'),client.from('restaurant_members').select('restaurant_id,role').eq('user_id',identity)
   ]).then(results=>results.map(dataOf));
   if(!Array.isArray(properties)||!Array.isArray(members))throw Error('access');
   return properties.length || members.length?'linked':'new';
 }
 async function resume(){
   const status=await inspect();
   if(status==='guest')return draw(new URLSearchParams(location.search).get('signin')==='1'?'signin':'register');
   if(status==='denied'){
     draw('retry');
     return note(hi('Use a verified, non-admin business email.','सत्यापित बिज़नेस ईमेल से लॉगिन करें। एडमिन अकाउंट मान्य नहीं है।'));
   }
   draw(status==='linked'?'linked':ready?'review':'profile');
 }
 async function authenticate(password){
   const reg=screen==='register';
   const result=reg?await client.auth.signUp({email,password,options:{emailRedirectTo:origin+'/auth-return'}}):
     await client.auth.signInWithPassword({email,password});
   if(result.error){
     if(result.error.status===429)return note(hi('Too many attempts. Please wait and try again.','कुछ देर बाद दोबारा कोशिश करें।'));
     return note(reg?hi('Could not register. Check the email and password, or sign in if registered.','रजिस्ट्रेशन नहीं हुआ। ईमेल और पासवर्ड जाँचें या लॉगिन करें।'):
       hi('Check your email confirmation and sign-in details.','ईमेल की पुष्टि और लॉगिन विवरण जाँचें।'));
   }
   if(reg&&!result.data.session)return draw('verify');
   await resume();
 }
 async function save(){
   if(!identity||!ready||!requestId)throw Error('missing');
   const status=await inspect();
   if(status==='linked')return draw('linked');
   if(status!=='new')throw Error('session');
   const result=await client.rpc('bite_start_owner_v1',{p_actor:identity,p_request:requestId,p_setup:ready});
   if(result.error?.code==='22023'){
     draw('inventory');return note(hi('Check business and inventory details.','बिज़नेस और सेटअप की जानकारी जाँचें।'));
   }
   const pid=dataOf(result);
   const properties=dataOf(await client.rpc('bite_owner_context'));
   if(!pid||!Array.isArray(properties)||!properties.some(p=>p.id===pid&&p.role==='owner'))throw Error('unconfirmed');
   draw('done');
 }
 async function run(fn){
   if(busy)return;
   lock(true);note(hi('Please wait…','कृपया प्रतीक्षा करें…'),false);
   try{await fn()}catch{
     draw('retry');note(hi('We could not verify your access or save status. Check your connection or sign in again.','सेशन या सेव होने की पुष्टि नहीं हुई। इंटरनेट जाँचें या फिर से लॉगिन करें।'));
   }finally{lock(false)}
 }
 document.addEventListener('submit',event=>{
   event.preventDefault();
   if(busy)return;
   capture();
   if(screen==='register'||screen==='signin'){
     const input=$('form').elements.password;
     const password=input.value;input.value='';
     return run(()=>authenticate(password));
   }
   if(screen==='profile'){
     if(!state.name||!state.owner||!state.city||state.address.length<3)return note(hi('Complete all fields.','सभी जानकारी भरें।'));
     return draw('inventory');
   }
   if(screen==='inventory'){
     try{ready=prepare()}catch(error){return note(error.message)}
     requestId=crypto.randomUUID();
     return draw('review');
   }
   if(screen==='review')run(save);
 });
 document.addEventListener('click',event=>{
   const button=event.target.closest('button');
   if(busy||!button||(!button.dataset.action&&button.id!=='language'))return;
   capture();
   if(button.id==='language'){lang=lang==='en'?'hi':'en';return draw()}
   const [action,i]=button.dataset.action.split(':');
   if(action==='logout')return run(async()=>{
     const {error}=await client.auth.signOut({scope:'local'});
     if(error)throw error;
     location.replace('/start');
   });
   if(action==='check')return run(boot);
   if(['signin','register','profile','inventory'].includes(action))return draw(action);
   if(action==='add'){
     if(state.groups.length>=15)return note(hi('Limit of 15 rooms.','अधिकतम 15 कमरे जोड़ें।'));
     state.groups.push({type:'',numbers:'',rate:'',adults:2,children:0});
   }
   if(action==='remove')state.groups.splice(+i,1);
   draw();
   if(action==='add')$('rows').lastElementChild.querySelector('input').focus();
 });
 async function boot(){
   if(location.origin!==origin||!window.supabase){
     draw('begin');
     $('fields').innerHTML=header(hi('Registration unavailable','रजिस्ट्रेशन उपलब्ध नहीं है'),hi('Use the secure Bite website and check your connection.','सुरक्षित Bite वेबसाइट और इंटरनेट कनेक्शन जाँचें।'))+
       '<a class="solid" href="'+origin+'/start">'+hi('Open Bite','Bite खोलें')+'</a>';
     return;
   }
   if(!client)client=window.supabase.createClient('%%URL%%','%%KEY%%',{auth:{
     storageKey:'bite.web.owner.v1',persistSession:true,autoRefreshToken:true,detectSessionInUrl:false
   }});
   await resume();
 }
 draw();run(boot);
})();
