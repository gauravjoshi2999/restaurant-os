/* A13 Owner Support: separate from customer support, no financial operations. */
(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.BiteOwnerSupport=api;
})(typeof window!=='undefined'?window:globalThis,function(){
 'use strict';
 const categories=['Orders','POS','Accounts','Hotel','Technical','Other'];
 const statuses=['Open','In Progress','Resolved','Closed'];
 const fields='id,restaurant_id,owner_id,category,subject,message,status,admin_response,created_at,updated_at';
 let ctx=null,scope='',epoch=0,pending=null,busy=false,host=null,loadSeq=0;
 function identity(a,u){
  if(!u?.id)return '';
  if(a?.role==='super_admin')return 'admin:'+u.id;
  if(a?.role==='owner'&&a.restaurantId)return 'owner:'+u.id+':'+a.restaurantId;
  return '';
 }
 function current(){return ctx?identity(ctx.getAccess(),ctx.getUser()):'';}
 function clear(){epoch++;loadSeq++;scope='';pending=null;busy=false;host?.remove();host=null;}
 function sync(){
  const key=current();
  if(key!==scope){clear();scope=key;}
  return key;
 }
 function init(options){clear();ctx=options;}
 function node(tag,value){const e=document.createElement(tag);if(value!=null)e.textContent=String(value);return e;}
 function button(label,fn){const b=node('button',label);b.type='button';b.className='btn secondary';b.style.minHeight='44px';b.onclick=fn;return b;}
 function control(tag,name,label,options){
  const l=node('label',label);l.style.display='grid';l.style.gap='4px';
  const e=node(tag);e.name=name;e.required=true;e.style.cssText='width:100%;min-width:0;box-sizing:border-box;font-size:16px';
  if(options)for(const value of options){const o=node('option',value);o.value=value;e.append(o);}
  l.append(e);return {label:l,input:e};
 }
 function normalize(category,subject,message){
  const s=String(subject||'').trim(),m=String(message||'').trim();
  if(!categories.includes(category)||s.length<3||s.length>120||m.length<5||m.length>2000)throw Error('Choose a category, subject 3–120 and message 5–2000 characters.');
  return {category,subject:s,message:m};
 }
 function matching(row,request,userId){
  return !!row&&row.id===request.id&&row.restaurant_id===request.restaurant_id&&row.owner_id===userId&&row.category===request.category&&row.subject===request.subject&&row.message===request.message;
 }
 async function createOrRecover(client,request,userId){
  let row;
  try{
   const result=await client.from('owner_support_tickets').insert(request).select(fields).single();
   if(!result.error)row=result.data;
  }catch(_){}
  if(matching(row,request,userId))return row;
  const lookup=await client.from('owner_support_tickets').select(fields).eq('id',request.id).eq('restaurant_id',request.restaurant_id).eq('owner_id',userId).maybeSingle();
  if(lookup.error||!matching(lookup.data,request,userId))throw Error('Ticket not confirmed. Keep this form and retry the same request.');
  return lookup.data;
 }
 async function readHistory(client,ticketId){
  const {data,error,count}=await client.from('owner_support_ticket_events').select('id,ticket_id,event_kind,previous_status,status,response,occurred_at',{count:'exact'}).eq('ticket_id',ticketId).order('id',{ascending:false}).limit(100);
  if(error||!Array.isArray(data)||data.some(e=>e.ticket_id!==ticketId))throw Error('Ticket history could not be verified.');
  return {events:data,count:count??data.length};
 }
 // Read-only thread extension. Old deployments keep the original event history
 // while the additive migration is pending; no fabricated replies or attachments.
 async function readThread(client,ticketId){
  const history=await readHistory(client,ticketId);
  const sources=[['messages','owner_support_messages','id,ticket_id,actor_id,action,message,created_at,result_status'],['attachments','owner_support_attachments','id,ticket_id,object_path,filename,mime_type,size_bytes,actor_id,created_at']];
  const out={...history,messages:[],attachments:[],messageCount:0,attachmentCount:0,warnings:[]};
  const reads=await Promise.all(sources.map(async([key,table,columns])=>({key,result:await client.from(table).select(columns,{count:'exact'}).eq('ticket_id',ticketId).order('created_at',{ascending:false}).limit(100)})));
  for(const {key,result}of reads){
   if(result.error){if(['42P01','42703','PGRST204','PGRST205'].includes(result.error.code)){out.warnings.push(key+' history is unavailable until the support upgrade is applied.');continue;}throw Error('Support '+key+' could not be verified.');}
   if(!Array.isArray(result.data)||result.data.some(x=>x.ticket_id!==ticketId))throw Error('Support '+key+' scope could not be verified.');
   out[key]=result.data;out[key==='messages'?'messageCount':'attachmentCount']=result.count??result.data.length;
  }
  return out;
 }
 async function updateTicket(client,row,status,response){
  const reply=String(response||'').trim();
  if(!statuses.includes(status)||reply.length>2000||!row.updated_at)throw Error('Invalid reply or ticket revision. Refresh first.');
  const result=await client.from('owner_support_tickets').update({status,admin_response:reply||null}).eq('id',row.id).eq('updated_at',row.updated_at).select(fields).maybeSingle();
  if(result.error||!result.data||result.data.id!==row.id||result.data.status!==status||result.data.admin_response!==(reply||null))throw Error('Update not confirmed. Refresh to check the latest ticket before saving again.');
  return result.data;
 }
 function mount(page){
  const key=sync(),admin=key.startsWith('admin:');
  if(!key||page!==(admin?'support':'settings'))return;
  const target=document.getElementById(page);if(!target||!target.classList.contains('active'))return;
  if(host?.isConnected){return;}
  if(busy)return; // Wait for the in-flight request instead of mounting a second disabled form.
  const version=epoch,access=ctx.getAccess(),userId=ctx.getUser().id,rid=access.restaurantId;
  host=node('section');host.id='biteOwnerSupportPanel';host.className='card';host.style.cssText='display:grid;gap:12px;min-width:0;overflow-wrap:anywhere;margin:16px 0';
  const panel=host;
  const valid=()=>version===epoch&&current()===key&&host===panel&&panel.isConnected;
  const info=node('p',''),list=node('div');info.setAttribute('role','status');list.style.cssText='display:grid;gap:12px;min-width:0';
  panel.append(node('h3',admin?'Business Owner support':'Help & Support'),node('p',admin?'Owner tickets are separate from customer requests.':'Send restaurant issues to Bite. Never include passwords, guest IDs, card or bank details.'));
  const refresh=button('Refresh tickets',()=>void load());
  let form,controls,send;
  if(!admin){
   form=node('form');form.style.cssText='display:grid;gap:12px;min-width:0';
   controls=[control('select','category','Category',categories),control('input','subject','Subject'),control('textarea','message','Describe the issue')];
   controls[1].input.maxLength=120;controls[2].input.maxLength=2000;controls[2].input.rows=4;
   if(pending){for(const c of controls)c.input.value=pending[c.input.name];}
   send=node('button',pending?'Retry same ticket':'Create ticket');send.type='submit';send.className='btn';send.style.minHeight='44px';
   const lock=()=>{for(const c of controls)c.input.disabled=!!pending||busy;send.disabled=busy;send.textContent=busy?'Checking…':pending?'Retry same ticket':'Create ticket';};
   form.append(...controls.map(c=>c.label),send);lock();
   form.onsubmit=async event=>{
    event.preventDefault();if(!valid()||busy)return;
    try{
     if(!pending)pending={id:crypto.randomUUID(),restaurant_id:rid,...normalize(...controls.map(c=>c.input.value))};
     busy=true;lock();info.textContent='Checking ticket confirmation…';
     const ticket=await createOrRecover(ctx.sb,pending,userId);
     if(version!==epoch||current()!==key)return;
     pending=null;
     if(!valid())return;
     form.reset();info.textContent='Ticket confirmed: '+ticket.id;
     await load(true);
    }catch(e){if(valid())info.textContent=e.message||'Ticket not confirmed. Retry.';}
    finally{if(version===epoch){busy=false;if(valid())lock();else if(current()===key)mount(page);}}
   };
   panel.append(form);
  }
  panel.append(refresh,info,list);target.prepend(panel);
  async function load(keepNotice=false){
   if(!valid())return;
   const sequence=++loadSeq,active=()=>valid()&&sequence===loadSeq;
   if(!keepNotice)info.textContent='Loading tickets…';
   list.replaceChildren();refresh.disabled=true;
   try{
    let q=ctx.sb.from('owner_support_tickets').select(fields+(admin?',property_id':''),{count:'exact'}).order('created_at',{ascending:false}).limit(100);
    if(!admin)q=q.eq('restaurant_id',rid).eq('owner_id',userId);
    let response=await q;
    if(admin&&response.error&&['42703','PGRST204'].includes(response.error.code))response=await ctx.sb.from('owner_support_tickets').select(fields,{count:'exact'}).order('created_at',{ascending:false}).limit(100);
    const {data,error,count}=response;
    if(!active())return;
    if(error||!Array.isArray(data)||(!admin&&data.some(t=>t.restaurant_id!==rid||t.owner_id!==userId)))throw Error('Ticket list unavailable.');
    for(const row of data){
     const card=node('article');card.style.cssText='display:grid;gap:8px;border:1px solid #ddd;border-radius:12px;padding:12px;min-width:0;white-space:pre-wrap';
     const meta=node('small',row.category+' · '+row.status+' · '+row.created_at),answered=node('p',row.admin_response?'Bite: '+row.admin_response:'Awaiting Bite response');
     card.append(node('strong',row.subject),meta,node('small','Ticket '+row.id),node('p',row.message),answered);
     const history=node('details'),summary=node('summary','Case history'),timeline=node('div');
     summary.style.cssText='cursor:pointer;min-height:44px;padding:10px 0';timeline.style.cssText='display:grid;gap:8px';
     const historyNotice=node('p');historyNotice.setAttribute('role','status');timeline.append(historyNotice);
     history.append(summary,timeline);
     let historyVersion=0;
     async function openHistory(){
      const sequence=++historyVersion,live=()=>valid()&&card.isConnected&&history.open&&sequence===historyVersion;
      if(!live())return;
      timeline.replaceChildren(historyNotice);historyNotice.textContent='Loading case history…';
      try{
       const thread=await readThread(ctx.sb,row.id);if(!live())return;const {events,count}=thread;
       historyNotice.textContent=events.length?'Showing '+events.length+' of '+count+' recorded events.':'No recorded history yet; earlier events may predate history tracking.';
       for(const event of events){
        const entry=node('div');entry.style.cssText='border-left:2px solid #ddd;padding-left:10px';
        entry.append(node('strong',event.event_kind==='Opened'?'Ticket opened':(event.previous_status===event.status?'Reply updated':event.previous_status+' → '+event.status)),node('small',' · '+new Date(event.occurred_at).toLocaleString('en-IN')));
        if(event.response)entry.append(node('p',event.response));
        timeline.append(entry);
       }
       if(thread.messages.length){
        timeline.append(node('strong','Owner updates · '+thread.messages.length+' of '+thread.messageCount));
        for(const message of thread.messages){const entry=node('div');entry.style.cssText='border-left:2px solid #e85b24;padding-left:10px';entry.append(node('strong',message.action==='reply'?'Owner reply':message.action==='resolve'?'Owner marked resolved':'Owner reopened'),node('small',' · '+new Date(message.created_at).toLocaleString('en-IN')),node('p',message.message));timeline.append(entry);}
       }
       if(thread.attachments.length){
        timeline.append(node('strong','Private screenshots · '+thread.attachments.length+' of '+thread.attachmentCount));
        for(const attachment of thread.attachments){
         const entry=node('div'),notice=node('small');entry.append(node('strong',attachment.filename),node('small',' · '+new Date(attachment.created_at).toLocaleString('en-IN')));
         const open=button('View private screenshot',async()=>{
          if(!live())return;open.disabled=true;notice.textContent='Opening private screenshot…';
          try{const result=await ctx.sb.storage.from('bite-support-screenshots').createSignedUrl(attachment.object_path,120);if(!live())return;if(result.error||!result.data?.signedUrl||!/^https:\/\//.test(result.data.signedUrl))throw Error('Screenshot URL could not be confirmed');
           const img=node('img');img.src=result.data.signedUrl;img.alt='Support screenshot: '+attachment.filename;img.loading='lazy';img.referrerPolicy='no-referrer';img.style.cssText='display:block;max-width:100%;max-height:500px;object-fit:contain;margin-top:8px';img.onerror=()=>{if(live())notice.textContent='Screenshot expired or unavailable. Reopen the history to retry.';};entry.append(img);notice.textContent='Private preview; link expires shortly.';
          }catch(error){if(live()){notice.textContent='Screenshot unavailable. Try again.';open.disabled=false;}}
         });entry.append(open,notice);timeline.append(entry);
        }
       }
       for(const warning of thread.warnings)timeline.append(node('small',warning));
      }catch(e){if(live())historyNotice.textContent='History unavailable. Close and reopen to retry.';}
     }
     history.ontoggle=()=>{if(history.open)void openHistory();else{historyVersion++;timeline.replaceChildren(historyNotice);historyNotice.textContent='';}};
     card.append(history);
     if(admin){
      card.append(node('small',row.restaurant_id?'Restaurant '+row.restaurant_id:'Hotel property '+(row.property_id||'scope unavailable')));
      const st=control('select','status','Status',statuses),reply=control('textarea','response','Bite response');
      reply.input.required=false;reply.input.maxLength=2000;reply.input.rows=3;reply.input.value=row.admin_response||'';st.input.value=row.status;
      const result=node('p');result.setAttribute('role','status');let saving=false;
      const save=button('Save status & reply',async()=>{
       if(!valid()||saving||!card.isConnected)return;
       saving=true;save.disabled=true;result.textContent='Saving…';
       try{const saved=await updateTicket(ctx.sb,row,st.input.value,reply.input.value);if(valid()&&card.isConnected){Object.assign(row,saved);meta.textContent=row.category+' · '+row.status+' · '+row.created_at;answered.textContent=row.admin_response?'Bite: '+row.admin_response:'Awaiting Bite response';result.textContent='Update confirmed.';if(history.open)void openHistory();}}
       catch(e){if(valid()&&card.isConnected)result.textContent=e.message;}
       finally{saving=false;if(valid()&&card.isConnected)save.disabled=false;}
      });
      card.append(st.label,reply.label,save,result);
     }
     list.append(card);
    }
    if(!data.length)list.append(node('p','No tickets yet.'));
    if(!keepNotice)info.textContent='Showing '+data.length+' of '+(count??data.length)+' tickets.';
   }catch(e){if(active())info.textContent='Support unavailable. Refresh or contact Bite via the existing Contact page.';}
   finally{if(active())refresh.disabled=false;}
  }
  void load();
 }
 return {init,mount,clear,sync,identity,normalize,matching,createOrRecover,updateTicket,readHistory,readThread};
});
