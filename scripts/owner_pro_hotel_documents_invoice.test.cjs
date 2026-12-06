'use strict';
// Actual professional adapter + existing protected copy / PDF helpers; synthetic
// scope, storage and DOM boundaries only. No production records or network calls.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),crypto=require('node:crypto');
const {File}=require('node:buffer');
const {harness}=require('./owner_pro_hotel.test.cjs');
const base=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/owner_pro_hotel_data.json'),'utf8'));
const fixturePDF=()=>new File(['%PDF-1.4\nsynthetic private test copy\n%%EOF'],'private-test.pdf',{type:'application/pdf',lastModified:1000});

async function setup(prepare=()=>{}){
 const workspace=structuredClone(base);prepare(workspace);const h=harness(workspace),{A,root,state,context}=h;
 const events=[],documents=new Map(),objects=new Map(),requests=new Map(),control={finishFailures:0},timers=[];
 let modal,createdURLs=0;
 const doc={
  querySelector(){return null;},getElementById(){return null;},
  body:{append(){}},
  createElement(tag){
   if(tag==='canvas')return {width:0,height:0,getContext(){return {fillStyle:'',font:'',strokeStyle:'',fillRect(){},measureText(text){return {width:String(text).length*13};},fillText(text){events.push({type:'pdf-text',text});},beginPath(){},moveTo(){},lineTo(){},stroke(){}};},toDataURL(){return 'data:image/jpeg;base64,/9j/2Q==';}};
   assert.equal(tag,'a');return {href:'',download:'',hidden:false,click(){events.push({type:'download',name:this.download,url:this.href});},remove(){}};
  }
 };
 root.document=doc;context.document=doc;context.File=File;context.atob=atob;
 context.DOMParser=class {parseFromString(html){events.push({type:'invoice-html',html});const text=html.replace(/<style[\s\S]*?<\/style>/g,'').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();return {body:{children:[{tagName:'P',nodeName:'P',childNodes:[{nodeType:3,textContent:text}],children:[]}]}};}};
 root.URL={createObjectURL(blob){const url='blob:private-test-'+(++createdURLs);events.push({type:'url-create',url,blob});return url;},revokeObjectURL(url){events.push({type:'url-revoke',url});}};
 root.setTimeout=fn=>{timers.push(fn);return timers.length;};root.location={assign(url){events.push({type:'handoff',url});}};
 root.navigator={onLine:true,canShare:()=>true,async share(data){events.push({type:'native-share',data});if(control.shareError)throw control.shareError;}};
 root.BiteHospitality={prop:()=>({...h.property,role:state.role}),getWorkspace:()=>workspace};
 root.BiteOwner={day:value=>String(value||'2026-11-30').slice(0,10)};
 const clone=v=>structuredClone(v),rpc=async(name,args)=>{
  events.push({type:'rpc',name,args:clone(args)});
  if(control.beforeRPC)await control.beforeRPC(name,args);
  if(name==='bite_owner_pro_hotel_workspace')return clone(workspace);
  if(name==='bite_guest_document_list')return [...documents.values()].filter(d=>d.guestId===args.p_guest&&d.status!=='deleted').map(clone);
  if(name!=='bite_guest_document_command')throw Error('Unexpected RPC '+name);
  const id=args.p_document,old=documents.get(id);
  if(args.p_action==='begin'){
   if(old){assert.equal(old.kind,args.p_details.kind);assert.equal(old.byte_size,args.p_details.byte_size);assert.equal(old.mime_type,args.p_details.mime_type);return clone(old);}
   const row={id,guestId:args.p_guest,...args.p_details,status:'pending',can_finish:true,object_path:args.p_property+'/'+args.p_guest+'/'+id+'.pdf',created_at:'2026-11-30T10:00:00Z'};documents.set(id,row);return clone(row);
  }
  assert(old,'Document command has a recorded identity');
  if(args.p_action==='finish'){
   if(control.finishFailures-->0)throw Error('Synthetic lost finish response');
   if(!objects.has(old.object_path))throw Error('Saved upload is not present');
   old.status='ready';return clone(old);
  }
  if(args.p_action==='forget'){assert(!objects.has(old.object_path),'Forget follows storage removal');old.status='deleted';return clone(old);}
  throw Error('Unexpected document action');
 };
 A.ctx.sb={rpc:async(name,args)=>({data:await rpc(name,args),error:null}),functions:{async invoke(name,{body}){events.push({type:'invoke',name,body:clone(body)});assert.equal(name,'guest-document-copy');const d=documents.get(body.p_document);return {data:objects.get(d.object_path),error:null};}},storage:{from(bucket){assert.equal(bucket,'bite-guest-documents');return {
  async upload(objectPath,file,options){events.push({type:'upload',objectPath,options:clone(options)});if(control.uploadFailure)return {data:null,error:Error('Synthetic upload failed')};if(objects.has(objectPath))return {data:null,error:Error('Object already exists')};objects.set(objectPath,file);return {data:{path:objectPath},error:control.uploadLostResponse?Error('Synthetic lost upload response'):null};},
  async remove(paths){events.push({type:'remove',paths:[...paths]});for(const p of paths)objects.delete(p);return {data:paths,error:null};}
 };}}};
 A.rpc=async(name,args)=>{const scope=A.scope(),value=await rpc(name,args);A.assertCurrent(scope);return value;};
 A.idempotent=async(action,payload,send)=>{const fingerprint=JSON.stringify(payload),existing=requests.get(action);if(existing&&existing.fingerprint!==fingerprint)throw Error('Previous request is pending');const saved=existing||{id:crypto.randomUUID(),fingerprint};requests.set(action,saved);events.push({type:'request',action,id:saved.id,payload:clone(payload)});const result=await send(saved.id);requests.delete(action);return result;};
 A.recoverRequest=async(action,find)=>{const r=requests.get(action);if(r&&await find(r.id)){requests.delete(action);return true;}return false;};
 A._modalSequence=0;A.modal=o=>{modal?.onClose?.();modal=o;A.dialog=o;A._modalSequence++;};A.close=()=>{modal?.onClose?.();modal=null;A._modalSequence++;};A.go=async(id,p={})=>{A.close();A.view=id;A.p=p;};A.toast=text=>events.push({type:'toast',text});
 A.values=form=>form.values||form;
 for(const file of ['owner-guest-documents.js','owner-hotel-accounts.js','owner-hotel-billing.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../assets',file),'utf8'),context);
 root.BiteGuestDocuments.init(A.ctx);
 await h.module.load(A.scope());
 const guest=h.A.s.hotel.guests[0];
 function addCopy(overrides={}){const file=fixturePDF(),id=crypto.randomUUID(),row={id,guestId:guest.id,kind:'supporting_record',mime_type:file.type,byte_size:file.size,status:'ready',can_finish:true,object_path:h.property.id+'/'+guest.id+'/'+id+'.pdf',created_at:'2026-11-30T10:00:00Z',...overrides};documents.set(id,row);if(row.status==='ready')objects.set(row.object_path,file);return row;}
 const formFor=file=>({elements:{copy:{files:[file]}}});
 return {...h,workspace,events,documents,objects,requests,control,timers,guest,addCopy,formFor};
}

test('retained private list uses authenticated copy Edge and revokes download URLs',async()=>{
 const h=await setup(),row=h.addCopy();
 await h.A.actions['h-guest-documents']({id:h.guest.id});
 assert.match(h.A.dialog.body,/प्रति डाउनलोड/);assert.match(h.A.dialog.body,/h-document-upload/);assert.match(h.A.dialog.body,/h-document-remove/);
 await h.A.actions['h-document-download']({id:h.guest.id,documentId:row.id});
 const call=h.events.find(x=>x.type==='invoke');assert.equal(call.name,'guest-document-copy');assert.equal(call.body.p_guest,h.guest.id);assert.equal(call.body.p_property,h.property.id);assert.equal(call.body.p_document,row.id);
 assert.equal(h.events.filter(x=>x.type==='download').length,1);assert.match(h.events.find(x=>x.type==='download').name,/\.pdf$/);
 const url=h.events.find(x=>x.type==='url-create').url;h.A.close();assert(h.events.some(x=>x.type==='url-revoke'&&x.url===url));
 assert(!fs.readFileSync(path.join(__dirname,'../assets/owner-pro-hotel.js'),'utf8').match(/getPublicUrl|createSignedUrl/));
});

test('upload checks masking, saves privately, and confirms a lost upload response',async()=>{
 const h=await setup(),file=fixturePDF(),values={id:h.guest.id,kind:'supporting_record',redacted_confirmed:'yes'};
 await assert.rejects(()=>h.A.forms['h-document-upload']({...values,redacted_confirmed:''},h.formFor(file)),/masked/);
 assert.equal(h.events.filter(x=>x.type==='upload').length,0);
 h.control.uploadLostResponse=true;
 await h.A.forms['h-document-upload'](values,h.formFor(file));
 const begun=h.events.find(x=>x.type==='rpc'&&x.args?.p_action==='begin');assert.equal(begun.args.p_details.redacted_confirmed,true);assert.equal(begun.args.p_details.mime_type,'application/pdf');
 assert.equal(h.documents.get(begun.args.p_document).status,'ready');
 const upload=h.events.find(x=>x.type==='upload');assert.equal(upload.options.upsert,false);assert.equal(upload.options.cacheControl,'0');
 assert.equal(h.requests.size,0);assert.match(h.A.dialog.body,/निजी प्रति सुरक्षित सहेजी गई/);
});

test('interrupted finish reuses one document ID and pending recovery clears its request',async()=>{
 const h=await setup(),file=fixturePDF(),values={id:h.guest.id,kind:'supporting_record',redacted_confirmed:'yes'};
 h.control.finishFailures=1;
 await assert.rejects(()=>h.A.forms['h-document-upload'](values,h.formFor(file)),/finish response/);
 assert.equal(h.documents.size,1);assert.equal(h.requests.size,1);
 const id=[...h.documents.keys()][0];await h.A.actions['h-guest-documents']({id:h.guest.id});assert.match(h.A.dialog.body,/Saved upload जाँचें/);
 await h.A.actions['h-document-finish']({id:h.guest.id,documentId:id});
 assert.equal(h.documents.size,1);assert.equal(h.documents.get(id).status,'ready');assert.equal(h.requests.size,0);
 // A failed byte upload is also retried under the identical server document ID.
 h.control.uploadFailure=true;await assert.rejects(()=>h.A.forms['h-document-upload']({...values,kind:'travel_record'},h.formFor(file)),/upload failed/);
 const before=h.events.filter(x=>x.type==='request').at(-1).id;h.control.uploadFailure=false;
 await h.A.forms['h-document-upload']({...values,kind:'travel_record'},h.formFor(file));
 assert.equal(h.events.filter(x=>x.type==='request').at(-1).id,before);assert.equal(h.documents.size,2);
});

test('private copy writes and Owner deletion recheck current permission and confirmation',async()=>{
 const h=await setup(),row=h.addCopy();
 h.state.role='receptionist';h.state.perms=['guest_register'];
 await h.A.actions['h-guest-documents']({id:h.guest.id});assert(!h.A.dialog.body.includes('data-form="h-document-upload"'));assert(!h.A.dialog.body.includes('data-act="h-document-remove"'));
 await assert.rejects(()=>h.A.actions['h-document-remove']({id:h.guest.id,documentId:row.id}),/Owner/);
 await assert.rejects(()=>h.A.forms['h-document-upload']({id:h.guest.id,kind:'supporting_record',redacted_confirmed:'yes'},h.formFor(fixturePDF())),/अनुमति/);
 h.state.role='owner';await h.A.actions['h-document-remove']({id:h.guest.id,documentId:row.id});assert(h.A.confirmed);assert.equal(h.events.filter(x=>x.type==='remove').length,0);
 h.state.role='manager';h.state.perms=['guest_register'];await assert.rejects(()=>h.A.confirmed.onConfirm(),/Owner/);assert.equal(h.events.filter(x=>x.type==='remove').length,0);
 h.state.role='owner';await h.A.confirmed.onConfirm();assert.equal(h.documents.get(row.id).status,'deleted');
 const remove=h.events.findIndex(x=>x.type==='remove'),forget=h.events.findIndex(x=>x.type==='rpc'&&x.args?.p_action==='forget');assert(remove<forget);assert.match(h.A.dialog.body,/निजी प्रति हटा दी गई/);
});

test('scope change during retained-copy read suppresses stale modal and download',async()=>{
 const h=await setup(),row=h.addCopy();
 h.control.beforeRPC=async name=>{if(name==='bite_guest_document_list')h.state.key='scope-other';};
 await assert.rejects(()=>h.A.actions['h-guest-documents']({id:h.guest.id}),/stale scope/);
 assert(!h.A.dialog);assert.equal(h.events.filter(x=>x.type==='url-create').length,0);
 h.state.key='scope-a';await assert.rejects(()=>h.A.actions['h-document-download']({id:h.guest.id,documentId:row.id}),/stale scope/);assert.equal(h.events.filter(x=>x.type==='invoke').length,0);
});

test('issued download creates real PDF bytes from immutable snapshot and original tax',async()=>{
 const h=await setup(),folio=h.workspace.folios.find(f=>f.status==='settled'&&f.invoice_snapshot),stay=h.A.s.hotel.stays.find(s=>s.folioId===folio.id),snapshot=structuredClone(folio.invoice_snapshot);
 h.A.s.property.name='Changed current hotel';h.property.tax_profile={gstin:'CHANGED-CURRENT',room_rate:99};stay.totals.balance=123;
 await h.A.actions['h-invoice']({ids:[stay.id]});await h.A.actions['h-invoice-download']({});
 const pdf=h.events.find(x=>x.type==='url-create').blob;assert.equal(pdf.type,'application/pdf');assert.match(pdf.name,/^Bite-Invoice-.*\.pdf$/);const bytes=await pdf.text();assert.match(bytes,/^%PDF-1\.4/);assert.match(bytes,/\/Type \/Catalog/);assert.match(bytes,/startxref/);
 const actual=h.events.find(x=>x.type==='invoice-html').html,expected=h.root.BiteHotelAccounts.billHTML(snapshot);assert.equal(actual,expected);assert(!actual.includes('Changed current hotel'));assert(!actual.includes('CHANGED-CURRENT'));
 assert.deepEqual(folio.invoice_snapshot,snapshot);assert.equal(h.events.filter(x=>x.type==='rpc'&&x.name!=='bite_owner_pro_hotel_workspace').length,0);
});

test('multi-room export retains separate original invoice numbers and excludes proforma',async()=>{
 const h=await setup(),issued=h.A.s.hotel.stays.filter(s=>s.invoice?.number),open=h.A.s.hotel.stays.find(s=>!s.invoice?.number);
 assert(issued.length>=2);await h.A.actions['h-invoice']({ids:issued.map(s=>s.id)});await h.A.actions['h-invoice-download']({});
 assert.match(h.A.dialog.title,/हर कमरे/);for(const s of issued)assert(h.A.dialog.body.includes(s.invoice.number));assert.equal(h.events.filter(x=>x.type==='download').length,0);
 await h.A.actions['h-invoice-pdf']({id:issued[1].id});assert.equal(h.events.filter(x=>x.type==='download').length,1);
 await h.A.actions['h-invoice']({ids:[open.id]});await assert.rejects(()=>h.A.actions['h-invoice-pdf']({id:open.id}),/Proforma/);assert.equal(h.events.filter(x=>x.type==='download').length,1);
});

test('native invoice sharing requires review, exact snapshot message, and honest cancellation',async()=>{
 const h=await setup(),s=h.A.s.hotel.stays.find(s=>s.invoice?.number);await h.A.actions['h-invoice']({ids:[s.id]});await h.A.actions['h-invoice-share']({});
 assert.match(h.A.dialog.body,/h-invoice-share-native/);assert.match(h.A.dialog.body,/PDF वहाँ खुद जोड़ें/);assert.equal(h.events.filter(x=>x.type==='native-share').length,0);
 await assert.rejects(()=>h.A.forms['h-invoice-share-native']({phone:'9876543210'},{}),/पुष्टि/);
 const values={phone:'9876543210',reviewed:'yes',message:'Tampered current summary'};
 await h.A.forms['h-invoice-share-native'](values,{querySelector:()=>null});
 const share=h.events.find(x=>x.type==='native-share');assert.equal(share.data.files[0].type,'application/pdf');assert(share.data.text.includes(s.invoice.number));assert(!share.data.text.includes('Tampered'));assert(share.data.text.includes('Due at issue'));
 const check={checked:true};await h.A.actions['h-invoice-share-phone']({}, {closest:()=>({elements:{reviewed:check}})});assert.equal(check.checked,false);
 h.control.shareError=Object.assign(Error('Cancelled'),{name:'AbortError'});assert.equal(await h.A.forms['h-invoice-share-native'](values,{querySelector:()=>null}),false);assert(h.events.some(x=>x.type==='toast'&&x.text==='शेयर करना रद्द हुआ।'));
 h.root.navigator.canShare=()=>false;const count=h.events.filter(x=>x.type==='native-share').length;assert.equal(await h.A.forms['h-invoice-share-native'](values,{querySelector:()=>null}),false);assert.equal(h.events.filter(x=>x.type==='native-share').length,count);
});

test('WhatsApp is explicit text handoff; revoked finance or closed share cannot send',async()=>{
 const h=await setup(),s=h.A.s.hotel.stays.find(s=>s.invoice?.number);await h.A.actions['h-invoice']({ids:[s.id]});await h.A.actions['h-invoice-share']({});
 const form={values:{phone:'9876543210',reviewed:'yes'}},el={closest:()=>form};
 await h.A.actions['h-invoice-whatsapp']({},el);const url=new URL(h.events.find(x=>x.type==='handoff').url);assert.equal(url.origin,'https://wa.me');assert.equal(url.pathname,'/919876543210');assert(url.searchParams.get('text').includes(s.invoice.number));assert(!url.searchParams.get('text').includes('blob:'));
 h.state.role='receptionist';h.state.perms=['guest_register'];await assert.rejects(()=>h.A.actions['h-invoice-whatsapp']({},el),/Folio access/);assert.equal(h.events.filter(x=>x.type==='handoff').length,1);
 h.state.role='owner';h.A.close();await assert.rejects(()=>h.A.forms['h-invoice-share-native'](form.values,{}),/फिर खोलें/);assert.equal(h.events.filter(x=>x.type==='native-share').length,0);
});

test('P049 issued guest PDF drawing, native share and WhatsApp text omit private identity and token fields',async()=>{
 const markers=['SYNTHETIC_PRIVATE_FULL_ID_049','SYNTHETIC_PRIVATE_ID_PHOTO_049','SYNTHETIC_PRIVATE_STAY_TOKEN_049','SYNTHETIC_PRIVATE_ACCOUNT_NOTE_049'];
 const [id,photo,token,note]=markers;
 const h=await setup(w=>{
  const folio=w.folios.find(f=>f.status==='settled'&&f.invoice_snapshot),snapshot=folio.invoice_snapshot;
  snapshot.guest={...snapshot.guest,id_number:id,id_front:photo,id_back:photo,private_guest_token:token};
  snapshot.registration={full_id_number:id,id_photo:photo,guest_token:token};
  snapshot.guest_token=token;snapshot.private_documents=[{object_path:photo}];
  for(const entry of snapshot.entries||[])entry.account_note=note;
  const stay=w.stays.find(s=>s.folio_id===folio.id||s.id===folio.stay_id);
  if(stay)stay.registration={...stay.registration,id_front:photo,id_back:photo,full_id_number:id,guest_token:token};
  for(const guest of w.guests||[])Object.assign(guest,{id_number:id,private_document:photo,guest_token:token});
 });
 const folio=h.workspace.folios.find(f=>f.status==='settled'&&f.invoice_snapshot),s=h.A.s.hotel.stays.find(x=>x.folioId===folio.id);
 assert(s?.invoice?.number);
 await h.A.actions['h-invoice']({ids:[s.id]});await h.A.actions['h-invoice-download']({});
 const form={values:{phone:'9876543210',reviewed:'yes'}};
 await h.A.actions['h-invoice-share']({});
 await h.A.actions['h-invoice-whatsapp']({}, {closest:()=>form});
 await h.A.forms['h-invoice-share-native'](form.values,{querySelector:()=>null});
 const native=h.events.find(e=>e.type==='native-share'),wa=new URL(h.events.find(e=>e.type==='handoff').url),waText=wa.searchParams.get('text');
 const html=h.events.filter(e=>e.type==='invoice-html').map(e=>e.html).join(' '),rendered=h.events.filter(e=>e.type==='pdf-text').map(e=>e.text).join(' ');
 assert.equal(native.data.files[0].type,'application/pdf');
 assert(html.includes(s.invoice.number));assert(rendered.includes(s.invoice.number));assert(waText.includes(s.invoice.number));assert(native.data.text.includes(s.invoice.number));
 for(const mark of markers)for(const exported of [html,rendered,waText,native.data.text])assert(!exported.includes(mark),'Private identity marker must never enter guest-facing export');
 assert(!waText.includes('blob:'));assert(!waText.includes('token='));
});

test('P048/P065 issued hotel bill print popup failure and repeated print/PDF retain original snapshot without a new transaction',async()=>{
 const h=await setup(),folio=h.workspace.folios.find(f=>f.status==='settled'&&f.invoice_snapshot),stay=h.A.s.hotel.stays.find(s=>s.folioId===folio.id),snapshot=structuredClone(folio.invoice_snapshot);
 assert(stay?.invoice?.number);await h.A.actions['h-invoice']({ids:[stay.id]});
 h.A.s.property.name='SYNTHETIC_NEW_HOTEL_NAME';h.property.tax_profile={gstin:'SYNTHETIC_NEW_TAX_PROFILE',room_rate:99};stay.totals.balance=123;
 const original=h.root.BiteHotelAccounts.billHTML(snapshot),windows=[],beforeRPC=h.events.filter(x=>x.type==='rpc').length;
 assert(original.includes(snapshot.number));assert(!original.includes('SYNTHETIC_NEW_TAX_PROFILE'));assert(!original.includes('SYNTHETIC_NEW_HOTEL_NAME'));
 h.root.open=()=>null;
 await assert.rejects(()=>h.A.actions['h-invoice-print']({}),/pop-ups/i);
 assert.equal(windows.length,0);assert.equal(h.events.filter(x=>x.type==='download').length,0);
 h.root.open=(url,target)=>{
  assert.equal(url,'');assert.equal(target,'_blank');
  const capture={html:'',closed:0};
  const win={opener:h.root,document:{write(html){capture.html+=html;},close(){capture.closed++;}}};
  windows.push({capture,win});return win;
 };
 await h.A.actions['h-invoice-print']({});await h.A.actions['h-invoice-print']({});
 assert.equal(windows.length,2);
 for(const {capture,win} of windows){assert.equal(capture.html,original);assert.equal(capture.closed,1);assert.equal(win.opener,null);assert.match(capture.html,/Print \/ Save PDF/);}
 await h.A.actions['h-invoice-download']({});await h.A.actions['h-invoice-download']({});
 const downloads=h.events.filter(x=>x.type==='download'),pdfs=h.events.filter(x=>x.type==='url-create');
 assert.equal(downloads.length,2);assert.equal(pdfs.length,2);assert.equal(downloads[0].name,downloads[1].name);
 for(const p of pdfs){assert.equal(p.blob.type,'application/pdf');assert.match(await p.blob.text(),/^%PDF-1\.4/);}
 assert.deepEqual(h.events.filter(x=>x.type==='invoice-html').map(x=>x.html),[original,original]);
 h.state.role='receptionist';h.state.perms=['guest_register'];
 await assert.rejects(()=>h.A.actions['h-invoice-print']({}),/access|permission|अनुमति/i);
 await assert.rejects(()=>h.A.actions['h-invoice-download']({}),/access|permission|अनुमति/i);
 assert.equal(windows.length,2);assert.equal(h.events.filter(x=>x.type==='download').length,2);
 assert.equal(h.events.filter(x=>x.type==='rpc').length,beforeRPC);
 assert.equal(h.requests.size,0);assert.deepEqual(folio.invoice_snapshot,snapshot);
});

test('P138 authorized existing hotel PDF and folio CSV export remain read-only and reject stale property or revoked finance',async()=>{
 const h=await setup(),folio=h.workspace.folios.find(f=>f.status==='settled'&&f.invoice_snapshot),stay=h.A.s.hotel.stays.find(s=>s.folioId===folio.id),original=structuredClone(h.workspace);
 const csv=[],copies=[];h.A.csv=rows=>JSON.stringify(rows);h.A.download=(name,content)=>csv.push({name,content});h.A.copy=value=>copies.push(value);
 const calls=h.events.filter(x=>x.type==='rpc').length;
 await h.A.actions['h-invoice']({ids:[stay.id]});
 await h.A.actions['h-invoice-download']({});await h.A.actions['h-invoice-download']({});
 await h.A.actions['h-folio-export']({id:stay.id});await h.A.actions['h-folio-export']({id:stay.id});
 assert.equal(csv.length,2);assert.deepEqual(csv[0],csv[1]);assert.match(csv[0].name,/^bite-folio-/);assert.match(csv[0].content,/Amount INR/);
 const outputs=h.events.filter(x=>x.type==='download');assert.equal(outputs.length,2);assert.equal(outputs[0].name,outputs[1].name);assert.match(outputs[0].name,/^Bite-Invoice-/);
 assert.deepEqual(h.events.filter(x=>x.type==='invoice-html').map(x=>x.html),[h.root.BiteHotelAccounts.billHTML(folio.invoice_snapshot),h.root.BiteHotelAccounts.billHTML(folio.invoice_snapshot)]);
 await assert.rejects(()=>h.A.actions['h-folio-export']({id:'unknown-stay'}),/ठहराव/);
 h.state.key='another-property';
 for(const [id,args] of [['h-invoice',{ids:[stay.id]}],['h-invoice-download',{}],['h-invoice-pdf',{id:stay.id}],['h-invoice-print',{}],['h-invoice-copy',{}],['h-invoice-share',{}],['h-folio-export',{id:stay.id}]])await assert.rejects(()=>h.A.actions[id](args),/Property/);
 h.state.key='scope-a';h.state.role='receptionist';h.state.perms=['guest_register'];
 for(const [id,args] of [['h-invoice-download',{}],['h-invoice-copy',{}],['h-folio-export',{id:stay.id}]])await assert.rejects(()=>h.A.actions[id](args),/Folio access/);
 assert.equal(csv.length,2);assert.equal(copies.length,0);assert.equal(h.events.filter(x=>x.type==='download').length,2);
 assert.equal(h.events.filter(x=>x.type==='rpc').length,calls);assert.deepEqual(h.workspace,original);assert.equal(h.requests.size,0);
});

test('P035 revoked guest-register access during final private copy validation prevents download',async()=>{
 const h=await setup(),row=h.addCopy({kind:'masked_id'});
 await h.A.actions['h-guest-documents']({id:h.guest.id});
 const validate=h.root.BiteGuestDocuments.validate;
 h.root.BiteGuestDocuments.validate=async(...args)=>{const result=await validate(...args);h.state.role='receptionist';h.state.perms=[];return result;};
 await assert.rejects(()=>h.A.actions['h-document-download']({id:h.guest.id,documentId:row.id}),/अनुमति/);
 assert.equal(h.events.filter(x=>x.type==='download').length,0);
 assert.equal(h.events.filter(x=>x.type==='url-create').length,0);
 assert.equal(h.documents.get(row.id).status,'ready');
 assert(h.objects.has(row.object_path));
});

test('P031/P035 pending camera selections cannot overwrite a newer side or a changed returning guest',async()=>{
 const h=await setup(w=>{w.guests.push({...structuredClone(w.guests[0]),id:'11111111-2222-4333-8444-555555555555',full_name:'Synthetic other guest'});});
 const d=()=>h.A.s.hotel.draft;
 await h.A.actions['h-use-guest-checkin']({id:h.guest.id});
 const form={isConnected:true,values:{}};
 h.A.dom.getElementById=id=>id==='h-checkin-form'?form:null;
 h.root.BiteGuestDocuments.prepare=f=>f.prepared;
 function select(side,name){
  let resolve,reject;const file=new File([fixturePDF()],'synthetic-'+name+'.pdf',{type:'application/pdf'});
  file.prepared=new Promise((r,j)=>{resolve=()=>r(file);reject=j;});
  const el={files:[file],value:'fake',isConnected:true,closest:()=>form};
  return {promise:h.A.actions['h-id-file']({side},el),resolve,reject,el};
 }
 const slow=select('front','old'),latest=select('front','new');latest.resolve();await latest.promise;
 const newURL=d().front;slow.resolve();await slow.promise;assert.equal(d().front,newURL);
 const before=h.events.filter(x=>x.type==='url-create').length;
 const stale=select('back','old-guest');
 const other=h.A.s.hotel.guests.find(x=>x.id!==h.guest.id);
 await h.A.actions['h-repeat-pick']({id:other.id});stale.resolve();await stale.promise;
 assert.equal(d().guestId,other.id);assert.equal(d().front,other.front);assert.equal(d().back,other.back);
 assert.equal(h.events.filter(x=>x.type==='url-create').length,before);
 assert(h.events.some(x=>x.type==='url-revoke'&&x.url===newURL));
 const p=select('front','front'),q=select('back','back');q.resolve();await q.promise;p.resolve();await p.promise;
 const valid={front:d().front,back:d().back};assert.match(valid.front,/^blob:/);assert.match(valid.back,/^blob:/);
 const invalid=select('front','invalid');invalid.reject(Error('Synthetic invalid copy'));await assert.rejects(invalid.promise,/invalid copy/);assert.equal(d().front,valid.front);assert.equal(invalid.el.value,'');
 const advancing=select('back','too-late');d().step=2;advancing.resolve();await advancing.promise;assert.equal(d().back,valid.back);d().step=1;
 const denied=select('front','revoked');h.state.role='receptionist';h.state.perms=[];denied.resolve();await assert.rejects(denied.promise,/अनुमति/);assert.equal(d().front,valid.front);
 assert.equal(h.documents.size,0);assert.equal(h.objects.size,0);assert.equal(h.events.filter(x=>x.type==='request').length,0);
});

test('P031 removing one check-in copy preserves the other side and guest history, even with an outstanding retake',async()=>{
 const h=await setup(),A=h.A,form={isConnected:true,values:{guestName:'Typed name'}},element={isConnected:true,closest:()=>form};
 await A.actions['h-use-guest-checkin']({id:h.guest.id});
 A.dom.getElementById=id=>id==='h-checkin-form'?form:null;
 const d=A.s.hotel.draft,originalBack=d.back,originalGuestBack=h.guest.back;
 let finish;
 h.root.BiteGuestDocuments.prepare=()=>new Promise(resolve=>{finish=resolve;});
 const file=fixturePDF();
 const pending=A.actions['h-id-file']({side:'back'},{...element,files:[file],value:'chosen'});
 d.maskedConfirmed=true;
 await A.actions['h-checkin-id-remove']({side:'back'},element);
 finish(file);await pending;
 assert.equal(d.front,h.guest.front);assert.equal(d.back,'');assert.equal(d.maskedConfirmed,false);
 assert.equal(h.guest.back,originalGuestBack);assert.equal(d.guestName,'Typed name');
 assert.equal(h.events.filter(e=>e.type==='url-create').length,0);
 h.root.BiteGuestDocuments.prepare=async()=>file;
 await A.actions['h-id-file']({side:'back'},{...element,files:[file],value:'chosen'});
 const replacement=d.back;assert.match(replacement,/^blob:/);assert.notEqual(replacement,originalBack);
 await A.actions['h-checkin-id-remove']({side:'back'},element);
 assert.equal(d.back,'');assert(h.events.some(e=>e.type==='url-revoke'&&e.url===replacement));
 assert.equal(h.events.filter(e=>e.type==='upload'||e.type==='remove'||e.type==='request').length,0);
});

test('P048 multi-room invoice export fails closed on missing or duplicate stay selections',async()=>{
 const h=await setup(),issued=h.A.s.hotel.stays.filter(s=>s.invoice?.number);
 assert(issued.length>=2);
 const s=issued[0],missing='synthetic-unknown-stay';
 const beforeRPC=h.events.filter(x=>x.type==='rpc').length;
 for(const ids of [[s.id,missing],[s.id,s.id],[missing]]){
  await h.A.actions['h-invoice']({ids});
  for(const action of ['h-invoice-print','h-invoice-download','h-invoice-share','h-invoice-copy']){
   await assert.rejects(()=>h.A.actions[action]({}),/Bill unavailable/);
  }
 }
 assert.equal(h.events.filter(x=>['download','url-create','native-share','handoff'].includes(x.type)).length,0);
 assert.equal(h.events.filter(x=>x.type==='rpc').length,beforeRPC);
 assert.equal(h.requests.size,0);
 await h.A.actions['h-invoice']({ids:issued.slice(0,2).map(s=>s.id)});
 await h.A.actions['h-invoice-download']({});
 for(const row of issued.slice(0,2))assert(h.A.dialog.body.includes(row.invoice.number));
});

test('P126 stale hotel invoice workspace cannot render or export another property cached bill',async()=>{
 const h=await setup(),s=h.A.s.hotel.stays.find(row=>row.invoice?.number);
 assert(s?.invoice?.number);
 await h.A.actions['h-invoice']({ids:[s.id]});
 assert(h.A.routes['hotel-invoice'].render().includes(s.invoice.number));
 const beforeRPC=h.events.filter(x=>x.type==='rpc').length;
 h.state.key='scope-other';
 assert(!h.A.routes['hotel-invoice'].render().includes(s.invoice.number));
 for(const action of ['h-invoice-print','h-invoice-download','h-invoice-copy','h-invoice-share']){
  await assert.rejects(()=>h.A.actions[action]({}),/Property/);
 }
 assert.equal(h.events.filter(x=>['url-create','download','handoff','native-share'].includes(x.type)).length,0);
 assert.equal(h.events.filter(x=>x.type==='rpc').length,beforeRPC);
 h.state.key='scope-a';h.A.current=()=>false;
 assert(!h.A.routes['hotel-invoice'].render().includes(s.invoice.number));
 await assert.rejects(()=>h.A.actions['h-invoice-download']({}),/stale scope/);
 assert.equal(h.events.filter(x=>['url-create','download','handoff','native-share'].includes(x.type)).length,0);
 assert.equal(h.events.filter(x=>x.type==='rpc').length,beforeRPC);
});
