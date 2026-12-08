/* G04: opt-in owner setup assistant; no creation, publishing or import writes. */
(function(root){
'use strict';
const TYPES=['hotel','restaurant','hybrid'];
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const key=u=>'bite_g04_setup:'+u;
const clean=v=>String(v??'').normalize('NFKC').trim();
const storage=()=>{try{return root.localStorage;}catch{return null;}};
const norm=v=>clean(v).toLowerCase();
const validName=v=>typeof v==='string'&&clean(v).length>0&&clean(v).length<=120&&!/[\x00-\x1f\x7f]/.test(v);
function enabled(search){const q=new URLSearchParams(search);return q.getAll('bite_growth').length===1&&q.get('bite_growth')==='setup';}
function scope(ctx,search){
 if(!enabled(search))return null;
 const u=ctx.getUser()?.id,a=ctx.getAccess(),p=a?.property;
 if(!UUID.test(u||'')||a?.isPlatformAdmin||a?.role!=='owner')return null;
 if(!p)return a.needsProperty===true&&Array.isArray(a.memberships)&&a.memberships.length===0&&!a.restaurantId?{user:u,property:null,outlet:null,type:null}:null;
 if(p.role!=='owner'||p.can_configure!==true||!UUID.test(p.id)||!TYPES.includes(p.business_type))return null;
 const outlet=p.business_type!=='hotel'&&UUID.test(a.restaurantId||'')&&p.outlets?.includes(a.restaurantId)&&a.memberships?.some(m=>m.restaurant_id===a.restaurantId&&m.role==='owner')?a.restaurantId:null;
 return {user:u,property:p.id,outlet,type:p.business_type};
}
function recover(storage,s){
 if(!s||s.property)return {kind:'none'};
 try{
  const pending=storage.getItem('bite_initial_property:'+s.user);
  if(pending!==null){
   const a=JSON.parse(pending);
   if(!UUID.test(a?.id||'')||!validName(a?.name)||!TYPES.includes(a.type))return {kind:'blocked'};
   return {kind:'pending',name:a.name,type:a.type};
  }
  const raw=storage.getItem(key(s.user));if(raw===null)return {kind:'none'};
  const d=JSON.parse(raw);
  return d?.v===1&&TYPES.includes(d.type)&&(d.name===''||validName(d.name))?{kind:'draft',name:d.name,type:d.type}:{kind:'blocked'};
 }catch{return {kind:'blocked'};}
}
function remember(storage,s,d){
 if(!s||s.property||!TYPES.includes(d.type)||(d.name!==''&&!validName(d.name)))return false;
 const old=recover(storage,s);if(old.kind==='pending'||old.kind==='blocked')return false;
 try{storage.setItem(key(s.user),JSON.stringify({v:1,type:d.type,name:d.name}));return true;}catch{return false;}
}
function forget(storage,s){if(!s)return false;try{storage.removeItem(key(s.user));return true;}catch{return false;}}
function restore(d,ctx){
 const s=scope(ctx,root.location.search);
 if(!s||s.property)return d;
 const r=recover(storage(),s);
 return ['draft','pending'].includes(r.kind)?{...d,name:r.name,business_type:r.type,capabilities:[...root.BiteCapabilities.defaults[r.type]]}:d;
}
function csv(input){
 if(typeof input!=='string'||input.length>100000)throw Error('size');
 const text=input.replace(/^\uFEFF/,'').replace(/\r\n/g,'\n');
 const rows=[];let row=[],cell='',mode=0;
 const field=()=>{row.push(cell.trim());cell='';mode=0;};
 const finish=()=>{field();if(row.some(Boolean))rows.push(row);row=[];if(rows.length>501)throw Error('rows');};
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(mode===1){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else mode=2;}else if(c==='\n'||c==='\r')throw Error('quoted-newline');else cell+=c;continue;}
  if(c===','){field();continue;}if(c==='\n'){finish();continue;}
  if(mode===2)throw Error('quote');
  if(c==='"'){if(cell.length)throw Error('quote');mode=1;}else cell+=c;
 }
 if(mode===1)throw Error('quote');finish();return rows;
}
const HEAD={menu:['name','category','price','dietary_type'],rooms:['number','room_type','nightly_rate']};
function safeText(s,max){return s.length>0&&s.length<=max&&!/^[=+\-@]/.test(clean(s))&&!/[\x00-\x1f\x7f]/.test(s);}
function price(s){return /^(?:0|[1-9]\d{0,5})(?:\.\d{1,2})?$/.test(s)&&Number(s)>0;}
function preview(kind,input,existing=null){
 const header=Object.hasOwn(HEAD,kind)?HEAD[kind]:null;if(!header)return {error:'kind',rows:[]};
 let rows;try{rows=csv(input);}catch(e){return {error:e.message,rows:[]};}
 if(rows.length<2||rows[0].length!==header.length||rows[0].some((v,i)=>norm(v)!==header[i]))return {error:'header',rows:[]};
 const counts=new Map();for(const r of rows.slice(1))counts.set(norm(r[0]),(counts.get(norm(r[0]))||0)+1);
 const known=Array.isArray(existing)?new Set(existing.map(norm)):null;
 const results=rows.slice(1).map((values,i)=>{
  const issues=[];
  if(values.length!==header.length)issues.push('columns');
  else{
   if(!safeText(values[0],kind==='rooms'?20:120)||!safeText(values[1],kind==='rooms'?60:120))issues.push('text');
   if(!price(values[2]))issues.push('price');
   if(kind==='menu'&&!['veg','egg','nonveg'].includes(values[3]))issues.push('diet');
   if(counts.get(norm(values[0]))>1)issues.push('duplicate-file');
   if(known?.has(norm(values[0])))issues.push('duplicate-existing');
  }
  return {row:i+2,values,issues};
 });
 return {error:null,rows:results,compared:known!==null,valid:results.filter(r=>!r.issues.length).length};
}
function listing(row){
 if(!row)return 'unknown';
 if(row.onboarding_status==='suspended'||row.status==='Suspended')return 'suspended';
 if(row.onboarding_status==='rejected'||row.status==='Rejected')return 'changes';
 if(row.onboarding_status==='pending')return 'pending';
 if(row.onboarding_status==='approved'&&row.status==='Active')return row.is_published===true?'published':row.is_published===false?'approved':'unknown';
 return 'unknown';
}
async function read(ctx,s,kind){
 const current=()=>JSON.stringify(scope(ctx,root.location.search))===JSON.stringify(s);
 if(!s||!s.property||!current())return null;
 if(kind==='listing'){
  if(!s.outlet)return null;
  const r=await ctx.sb.from('restaurants').select('id,onboarding_status,status,is_published,onboarding_rejection_reason').eq('id',s.outlet).maybeSingle();
  return current()&&!r.error&&r.data?.id===s.outlet?r.data:null;
 }
 if(kind==='menu'&&!s.outlet||kind==='rooms'&&s.type==='restaurant'||!Object.hasOwn(HEAD,kind))return null;
 const menu=kind==='menu',col=menu?'name':'number';
 const r=await ctx.sb.from(menu?'menu_items':'bite_rooms').select(col).eq(menu?'restaurant_id':'property_id',menu?s.outlet:s.property).limit(1000);
 return current()&&!r.error&&Array.isArray(r.data)&&r.data.length<1000&&r.data.every(x=>typeof x[col]==='string')?r.data.map(x=>x[col]):null;
}
function mount(host,ctx,draft){
 if(!host)return;host.querySelector('#biteGrowthSetup')?.remove();
 const s=scope(ctx,root.location.search);if(!s)return;
 const doc=host.ownerDocument,box=doc.createElement('section');box.id='biteGrowthSetup';box.className='bh-panel bh-form';Object.assign(box.style,{minWidth:'0',maxWidth:'100%',overflowWrap:'anywhere',gridTemplateColumns:'minmax(0,1fr)'});
 const el=(tag,text,parent=box)=>{const n=doc.createElement(tag);if(text!==undefined)n.textContent=text;parent.append(n);return n;};
 const btn=(text,fn,parent=box)=>{const b=el('button',text,parent);b.type='button';b.className='btn secondary';Object.assign(b.style,{maxWidth:'100%',minWidth:'0',whiteSpace:'normal',overflowWrap:'anywhere'});b.addEventListener('click',fn);return b;};
 const current=()=>box.isConnected&&JSON.stringify(scope(ctx,root.location.search))===JSON.stringify(s);
 const status=el('p','Setup assistant · preview only');status.setAttribute('role','status');
 el('h2','Self-service setup');
 el('p','Use the existing account and Save configuration. No separate registration, import or publish action is created here.');
 if(!s.property){
  const rec=recover(storage(),s);
  el('p',rec.kind==='pending'?'An earlier creation request is pending. Keep its original name and type; retry through the existing setup.':rec.kind==='blocked'?'Saved progress cannot be read. Do not create another property until the earlier request is checked.':rec.kind==='draft'?'Saved name/type restored when setup opens. Review business details again.':'You may remember only business name and type on this device. No contact, tax, menu or room file is stored.');
  btn('Remember setup on this device',()=>{
   if(!current())return;
   const f=host.querySelector('form[data-hotel-form="setup"]');
   const type=f?.querySelector('input[name="business_type"]:checked')?.value||draft.business_type;
   const name=f?.querySelector('input[name="name"]')?.value??draft.name;
   status.textContent=remember(storage(),s,{type,name})?'Name and type saved. Contact/tax details must be reviewed again.':'Not saved. Check pending request or browser storage.';
  });
  btn('Forget remembered name/type',()=>{if(current())status.textContent=forget(storage(),s)?'Remembered name/type cleared. Existing pending request is untouched.':'Could not clear saved progress.';});
 }
 const type=s.type||draft.business_type;
 const list=el('p',type==='hotel'?'Hotel public listing is not verified by this workflow.':!s.outlet?'No verified restaurant outlet linked yet. Account creation does not publish a listing.':'Listing status has not been checked.');
 let listingSerial=0;
 if(s.outlet)btn('Check website listing',async()=>{
  if(!current())return;const ticket=++listingSerial;list.textContent='Checking current listing…';
  try{const row=await read(ctx,s,'listing');if(!current()||listingSerial!==ticket)return;const state=listing(row);
   list.textContent={unknown:'Listing status unavailable. Try again.',pending:'Pending admin review; not published.',changes:'Changes requested; not published.',suspended:'Suspended; not published.',approved:'Approved; publication remains separate.',published:'Recorded as published. Open customer website to check visibility.'}[state];
   if(state==='changes'&&row?.onboarding_rejection_reason)list.append(doc.createTextNode(' '+row.onboarding_rejection_reason));
   if(state==='published'){const a=el('a',' Open customer listing',list);a.href='customer.html?direct=1&restaurant='+encodeURIComponent(s.outlet);}
  }catch{if(current()&&listingSerial===ticket)list.textContent='Listing status unavailable. Try again.';}
 });
 for(const kind of (type==='hybrid'?['menu','rooms']:type==='hotel'?['rooms']:['menu'])){
  const section=el('div',undefined);section.className='bh-panel';Object.assign(section.style,{minWidth:'0',maxWidth:'100%',overflowWrap:'anywhere'});
  el('h3',kind==='menu'?'Menu CSV preview':'Rooms CSV preview',section);
  el('p','Columns: '+HEAD[kind].join(',')+'. Maximum 500 rows. Prices in INR; use positive amounts with up to two decimal places. Menu diet: veg, egg or nonveg. Preview never saves records.',section);
  const area=el('textarea',undefined,section);area.rows=4;area.maxLength=100000;area.setAttribute('aria-label',kind+' CSV text');Object.assign(area.style,{width:'100%',maxWidth:'100%',minWidth:'0'});
  const file=el('input',undefined,section);file.type='file';file.accept='.csv,text/csv';file.setAttribute('aria-label',kind+' CSV file');Object.assign(file.style,{width:'100%',maxWidth:'100%',minWidth:'0'});
  const output=el('div',undefined,section);output.setAttribute('role','status');let serial=0;
  area.addEventListener('input',()=>{serial++;output.replaceChildren();});
  file.addEventListener('change',async()=>{const ticket=++serial;output.replaceChildren();area.value='';const f=file.files?.[0];if(!current()||!f)return;if(f.size>100000){output.textContent='CSV file too large.';return;}try{const text=await f.text();if(current()&&serial===ticket){area.value=text;output.textContent='File loaded locally. Select Preview.';}}catch{if(current()&&serial===ticket)output.textContent='Could not read CSV.';}});
  btn('Preview and check duplicates',async()=>{
   if(!current())return;const ticket=++serial,input=area.value;output.textContent='Checking…';
   let existing=null;try{existing=await read(ctx,s,kind);}catch{}
   if(!current()||serial!==ticket||area.value!==input)return;
   const r=preview(kind,input,existing);output.replaceChildren();
   if(r.error){output.textContent='Invalid CSV: '+r.error+'. Correct the file and retry.';return;}
   el('p',r.valid+' of '+r.rows.length+' rows valid in preview. '+(r.compared?'Compared with returned existing names/numbers; recheck before saving.':'Existing records not verified; duplicate check within file only.')+' Nothing saved.',output);
   for(const row of r.rows.slice(0,50))el('p','Row '+row.row+': '+row.values.join(' | ')+' — '+(row.issues.join(', ')||'valid'),output);
   if(r.rows.length>50)el('p','Showing first 50 rows; all rows validated.',output);
   el('p',kind==='menu'?'Use the existing Menu editor to add reviewed items.':'Use existing Rooms and rate settings to add reviewed rooms.',output);
  },section);
  btn('Clear preview',()=>{if(!current())return;serial++;area.value='';file.value='';output.replaceChildren();},section);
 }
 host.append(box);
}
function complete(ctx,user){if(enabled(root.location.search)&&ctx.getUser()?.id===user)forget(storage(),{user});}
const api={enabled,scope,recover,remember,forget,restore,csv,preview,listing,read,mount,complete};
if(typeof module==='object'&&module.exports)module.exports=api;else root.BiteGrowthSetup=api;
})(typeof window!=='undefined'?window:globalThis);
