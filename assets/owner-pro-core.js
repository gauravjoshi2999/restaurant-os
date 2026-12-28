/* BITE Owner Professional. Exact reference primitives; real authenticated app lifecycle. */
(function (root) {
  'use strict';
  const factories = new Map();
  // Reuse the currency formatter only. Never retain a tenant value or a formatted balance.
  const inr = new Intl.NumberFormat('en-IN',{maximumFractionDigits:2});
  const realDocument = root.document;
  const assetBase = realDocument?.currentScript?.src ? new URL('.', realDocument.currentScript.src).href : 'assets/';
  const legacyRoutes = {overview:'home',rooms:'hotel','hotel-register':'checkin',guests:'guest-register',folios:'guest-bills',checkouts:'checkout','owner-settlements':'settlements',hr:'staff'};
  let ctx, app, host, generation = 0, syncRequest = 0;
  const icons={home:'<path d="m3 10 9-7 9 7v10h-6v-7H9v7H3z"/>',hotel:'<path d="M4 21V4h16v17M2 21h20M8 8h1m6 0h1M8 12h1m6 0h1m-5 9v-5h4v5"/>',bed:'<path d="M3 19v3m18-3v3M3 10v9h18v-9M5 10V4h14v6M3 14h18M7 8h3m4 0h3"/>',pos:'<rect x="4" y="2" width="16" height="20" rx="3"/><path d="M7 6h10v4H7zm1 8h1m6 0h1m-8 4h1m6 0h1"/>',orders:'<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2h6v2M9 9h6m-6 4h6m-6 4h3"/>',more:'<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',search:'<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',bell:'<path d="M6 8a6 6 0 0 1 12 0c0 7 3 7 3 9H3c0-2 3-2 3-9m4 12h4"/>',down:'<path d="m6 9 6 6 6-6"/>',back:'<path d="m14 6-6 6 6 6"/>',close:'<path d="m6 6 12 12M18 6 6 18"/>',plus:'<path d="M12 5v14M5 12h14"/>',check:'<path d="m4 12 5 5L20 5"/>',calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M8 2v6m8-6v6M3 11h18m-13 5h2m4 0h2"/>',wallet:'<path d="M3 5h17v15H3V5zm0 0V3h14m3 7h-6v5h6m-3-2.5h.01"/>',rupee:'<path d="M6 4h12M6 8h12M8 4c7 0 7 8 0 8H6l10 9"/>',receipt:'<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM9 8h6m-6 4h6m-6 4h3"/>',users:'<circle cx="9" cy="7" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3m1-17a3 3 0 0 1 0 6m2 4a5 5 0 0 1 3 4v3"/>',user:'<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',box:'<path d="m3 7 9-4 9 4v10l-9 4-9-4zm0 0 9 4 9-4m-9 4v10M7 5l10 4"/>',truck:'<path d="M3 5h11v12H3zM14 9h4l3 4v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',chart:'<path d="M4 3v18h17M8 16v-4m5 4V8m5 8V5"/>',settings:'<path d="m9 3-1 4-4 1v8l4 1 1 4h6l1-4 4-1V8l-4-1-1-4z"/><circle cx="12" cy="12" r="3"/>',shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6zM8 11l3 3 5-5"/>',clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',edit:'<path d="m16 3 5 5L9 20H4v-5zm-2 2 5 5"/>',copy:'<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16H3V3h13v1"/>',download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5"/>',upload:'<path d="M12 16V4m-5 5 5-5 5 5M4 16v5h16v-5"/>',print:'<path d="M6 8V3h12v5M6 17H3V8h18v9h-3M6 14h12v7H6zm11-3h1"/>',menu:'<path d="M4 4h6a3 3 0 0 1 3 3v14a4 4 0 0 0-4-2H4zm16 0h-4a3 3 0 0 0-3 3m0 14a4 4 0 0 1 4-2h3V4M6 8h3m-3 4h3m7-4h2m-2 4h2"/>',table:'<rect x="3" y="5" width="18" height="10" rx="2"/><path d="M6 15v6m12-6v6M8 5V2m8 3V2"/>',food:'<path d="M5 3v7a3 3 0 0 0 6 0V3M8 3v18m10-18c-3 2-4 6-2 9h3V3m0 9v9"/>',cleaning:'<path d="m16 3-6 10m-2-1 7 4-5 6-7-4zm-3 8 3-5m1 6 3-5"/>',star:'<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z"/>',help:'<circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 4m0 4h.01"/>',document:'<path d="M5 3h9l5 5v13H5zM14 3v6h5M8 13h8m-8 4h6"/>',spark:'<path d="m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5z"/>',link:'<path d="m9 15 6-6M7 14l-2 2a4 4 0 0 0 6 6l4-4m-5-8 4-4a4 4 0 0 1 6 6l-2 2"/>',mail:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 6 9 7 9-7"/>',phone:'<path d="m7 3 3 5-2 2a15 15 0 0 0 6 6l2-2 5 3c0 3-2 5-5 4C9 19 5 15 3 8 2 5 4 3 7 3"/>',refresh:'<path d="M20 8a8 8 0 1 0 0 8M20 3v5h-5"/>',filter:'<path d="M3 5h18M6 12h12m-8 7h4"/>',lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2"/>',credit:'<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 10h18M7 15h3"/>',globe:'<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',history:'<path d="M3 4v5h5M3 9a9 9 0 1 1 1 9m8-11v5l4 2"/>'};

  function signature(context) {
    const a=context?.getAccess?.()||{}, p=a.property||{}, user=context?.getUser?.();
    return JSON.stringify([user?.id||'',a.role||'',!!a.isPlatformAdmin,p.id||'',a.restaurantId||'',p.role||'',p.can_configure,
      [...(p.capabilities||[])].sort(),[...(p.permissions||[])].sort(),
      (a.memberships||[]).map(m=>[m.restaurant_id,m.role]).sort((x,y)=>String(x).localeCompare(String(y)))]);
  }
  function minorUnits(value) {
    const text=String(value??'').trim();
    if(!/^-?\d+(?:\.\d{1,2})?$/.test(text))throw Error('राशि दो decimal तक सही भरें।');
    const negative=text.startsWith('-'),parts=text.replace(/^-/,'').split('.');
    const n=Number(parts[0])*100+Number((parts[1]||'').padEnd(2,'0'));
    if(!Number.isSafeInteger(n))throw Error('राशि सीमा से अधिक है।');
    return negative?-n:n;
  }
  function permission(context, value) {
    const a=context?.getAccess?.()||{},p=a.property;
    if(!context?.getUser?.()?.id||a.isPlatformAdmin||a.role!=='owner'||!p?.id)return false;
    if(!value)return true;
    const capabilities=new Set(p.capabilities||[]),permissions=new Set(p.permissions||[]);
    const own=p.role==='owner',has=c=>capabilities.has(c),allow=k=>own||permissions.has(k);
    const rid=a.restaurantId;
    const outlet=!!rid&&(a.memberships||[]).some(m=>m.restaurant_id===rid);
    if(value.startsWith('cap:'))return has(value.slice(4));
    if(value.startsWith('perm:'))return allow(value.slice(5));
    const aliases={
      settings:own&&p.can_configure!==false,
      guestEntry:has('guest_register')&&['guest_entry','reservation_entry','checkin'].some(allow),
      expenseEntry:allow('expense_entry')||allow('expenses'),
      finance:has('reporting')&&allow('reporting'),
      pos:outlet&&has('restaurant_pos')&&allow('pos_entry'),
      orders:outlet&&has('online_food_orders')&&allow('orders_manage'),
      menu:outlet&&has('restaurant_menu')&&allow('menu_manage'),
      staff:has('staff_management')&&['staff_management','staff_entry','salary_manage'].some(allow)
    };
    return Object.hasOwn(aliases,value)?aliases[value]:allow(value);
  }

  // Only a reviewed manual-food attempt is retained. No guest identity, prices,
  // credentials, free-text notes or local financial ledger are stored.
  const roomFoodUUID=x=>typeof x==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(x);
  const exactKeys=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
  const manualFoodPayloadValid=p=>exactKeys(p,['stay','restaurant','lines','quoteToken'])&&roomFoodUUID(p.stay)&&roomFoodUUID(p.restaurant)&&/^[a-f0-9]{32}$/.test(p.quoteToken||'')&&Array.isArray(p.lines)&&p.lines.length>=1&&p.lines.length<=30&&p.lines.every(l=>exactKeys(l,['menu_item_id','quantity','option_choice_ids','note'])&&roomFoodUUID(l.menu_item_id)&&Number.isInteger(l.quantity)&&l.quantity>=1&&l.quantity<=20&&Array.isArray(l.option_choice_ids)&&l.option_choice_ids.length<=100&&l.option_choice_ids.every(roomFoodUUID)&&new Set(l.option_choice_ids).size===l.option_choice_ids.length&&l.note==='');
  const manualFoodResultValid=r=>roomFoodUUID(r?.id)&&['requested','in_progress','ready','completed','cancelled'].includes(r.status)&&r.posted===(r.status==='completed');
  const manualFoodKey=s=>'bite_pro_manual_room_food:'+JSON.stringify([s.userId,s.propertyId]);
  function readManualFood(key){
    let raw,attempt;
    try{raw=root.localStorage.getItem(key);if(raw===null)return null;attempt=JSON.parse(raw);}catch{throw Error('Previous food request cannot be verified. Ask reception/owner to review before placing another request.');}
    if(!exactKeys(attempt,['request','payload'])||!roomFoodUUID(attempt.request)||!manualFoodPayloadValid(attempt.payload))throw Error('Previous food request cannot be verified. Ask reception/owner to review before placing another request.');
    return {raw,attempt};
  }
  function localDay(){return root.BiteOwner?.day?.()||new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
  function businessDay(value=new Date()){const d=new Date(value);if(!Number.isFinite(d.getTime()))throw Error('Invalid timestamp.');return new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(d.getTime()-11*60*60*1000));}
  function initialState(context) {
    const a=context.getAccess(),p=a.property,user=context.getUser(),today=localDay();
    let uiLanguage='hi';try{if(root.localStorage.getItem('bite_owner_ui_language:'+user.id+':'+p.id)==='en')uiLanguage='en';}catch{}
    return {version:1,uiLanguage,mode:p.business_type,role:p.role,property:{id:p.id,name:p.name||'',city:'',address:p.address||'',phone:p.phone||'',email:'',gstin:p.tax_profile?.gstin||'',pureVeg:null},
      ownerName:user.user_metadata?.full_name||user.user_metadata?.name||'Owner',
      settings:{housekeeping:false,roomService:(p.capabilities||[]).includes('room_service'),tables:(p.capabilities||[]).includes('dine_in'),inventory:(p.capabilities||[]).includes('inventory'),
        gst:!!p.tax_profile?.reviewed,roomTax:p.tax_profile?.room_rate??0,foodTax:null,businessStart:'11:00',checkoutTime:String(p.checkout_time||'11:00').slice(0,5),checkinTime:String(p.checkin_time||'12:00').slice(0,5),dayUse:false,language:'hi',invoicePrefix:'BITE',receiptFooter:'',invoiceSize:'80mm'},
      permissions:{},period:{from:root.BiteOwner?.businessDay?.()||businessDay(),to:root.BiteOwner?.businessDay?.()||businessDay()},customers:[],sales:[],ledger:[],audit:[],inbox:[],supportTickets:[],changeRequests:[],connectionPreviews:{},subscription:{status:'loading',plan:null,history:[]},prefs:{},hours:{open:'',close:'',days:[],online:false},serviceZones:[]};
  }
  function domFacade(shadow) {
    return new Proxy(shadow,{get(target,key){
      if(key==='getElementById')return id=>target.getElementById(id);
      if(key==='createElement')return realDocument.createElement.bind(realDocument);
      if(key==='createTextNode')return realDocument.createTextNode.bind(realDocument);
      if(key==='body')return target;
      if(key==='documentElement')return host;
      if(key==='activeElement')return target.activeElement;
      const value=target[key];return typeof value==='function'?value.bind(target):value;
    }});
  }
  function makeApp(shadow) {
    const resources=new Map(),locks=new Set(),invalid=new Set();
    let orderPoll=null,queuedOrderRead=null;
    const readKey=(resource,request)=>JSON.stringify(resource.readKey?resource.readKey(request):[request.view,request.params||{}]);
    // Partitioned reads are opt-in: each partial projection must update disjoint
    // data. A complete projection supersedes the partial slots; any partial
    // update retires the complete slot. Other modules retain one cache entry.
    const entries=resource=>[resource,...(resource.readSlots?.values()||[])];
    const entryFor=(resource,request)=>{
      const part=resource.readPartition?.(request);if(!part||part==='full')return resource;
      const slots=resource.readSlots||=new Map();if(!slots.has(part))slots.set(part,{});return slots.get(part);
    };
    const matchesRead=(resource,request,entry=resource)=>{const requested=readKey(resource,request);return entry.routeKey===requested||!!(entry.routeKey&&resource.readCovers?.(JSON.parse(entry.routeKey),JSON.parse(requested)));};
    const fresh=(name,resource,scope,request)=>entries(resource).some(entry=>!entry.readFailed&&entry.loadedRevision===(resource.readRevision||0)&&entry.key===scope.key&&matchesRead(resource,request,entry)&&!!entry.loadedAt&&Date.now()-entry.loadedAt<(typeof resource.readTtlMs==='function'?resource.readTtlMs(request):(resource.readTtlMs??30000)));
    const A={ctx,dom:domFacade(shadow),s:initialState(ctx),routes:{},actions:{},forms:{},p:{},view:'home',trail:[],issues:[],version:'1.0-production',today:localDay(),businessDay:root.BiteOwner?.businessDay?.()||businessDay(),_module:'shell',_navigationSequence:0,_modalSequence:0,_loading:false,_errors:{},_destroyed:false};
    Object.assign(A,{
e(v){return String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));},
money(n){return '₹'+inr.format(Number(n)||0);},
moneyPaise(n){return this.money((Number(n)||0)/100);},
localize(v){return globalThis.BiteOwnerLocale?.translate(v,this.s.uiLanguage)??v;},
localizeDOM(el){if(host){host.lang=this.s.uiLanguage;const skip=host.shadowRoot?.querySelector('.skip');if(skip)skip.textContent=this.s.uiLanguage==='en'?'Skip to main content':'मुख्य स्क्रीन पर जाएँ';}globalThis.BiteOwnerLocale?.apply(el,this.s.uiLanguage);},
date(v){if(!v)return '—';const d=new Date(String(v).slice(0,10)+'T12:00:00');return isNaN(d)?String(v):d.toLocaleDateString(this.s.uiLanguage==='en'?'en-IN':'hi-IN',{day:'numeric',month:'short',year:'numeric',calendar:'gregory',numberingSystem:'latn'});},
icon(n){return '<svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[n]||icons.document)+'</svg>';},
btn(label,act,args={},kind='primary',ic=''){return '<button type="button" class="btn '+this.e(kind)+'" data-act="'+this.e(act)+'" data-args="'+this.e(JSON.stringify(args))+'">'+(ic?this.icon(ic):'')+'<span>'+this.e(this.localize(label))+'</span></button>';},
nav(label,id,p={},kind='secondary',ic=''){return this.btn(label,'navigate',{id,p},kind,ic);},
badge(l,t='gray'){return '<span class="badge '+this.e(t)+'">'+this.e(this.localize(l))+'</span>';},
metric(l,v,n='',t=''){return '<div class="metric '+this.e(t)+'"><span class="metric-label">'+this.e(this.localize(l))+'</span><strong>'+this.e(v)+'</strong>'+(n?'<span class="metric-note">'+this.e(this.localize(n))+'</span>':'')+'</div>';},
panel(t,b,a='',cl=''){return '<section class="panel '+this.e(cl)+'"><header class="panel-head"><h2>'+this.e(this.localize(t))+'</h2>'+(a?'<div class="actions">'+a+'</div>':'')+'</header><div class="panel-body">'+b+'</div></section>';},
empty(t,b,a=''){return '<div class="empty">'+this.icon('document')+'<h3>'+this.e(this.localize(t))+'</h3><p>'+this.e(this.localize(b))+'</p>'+a+'</div>';},
note(t,tone='info'){return '<div class="note '+this.e(tone)+'">'+this.icon(tone==='success'?'check':'help')+'<span>'+this.e(this.localize(t))+'</span></div>';},
field(label,name,value='',o={}){const E=this.e,L=v=>this.localize(v);const id='f-'+name.replace(/[^a-zA-Z0-9_-]/g,'-')+'-'+(this._fieldSequence=(this._fieldSequence||0)+1);let attrs=' id="'+E(id)+'" name="'+E(name)+'"';for(const k of ['min','max','step','placeholder','accept','capture','rows','pattern','minlength','maxlength','inputmode','autocomplete','list'])if(o[k]!==undefined)attrs+=' '+k+'="'+E(k==='placeholder'?L(o[k]):o[k])+'"';for(const k of ['required','disabled','readonly','multiple'])if(o[k])attrs+=' '+k;if(o.change)attrs+=' data-change="'+E(o.change)+'"';if(o.input)attrs+=' data-input="'+E(o.input)+'"';if(o.args)attrs+=' data-args="'+E(JSON.stringify(o.args))+'"';const type=o.type||'text';let control;if(type==='select'){control='<select'+attrs+'>'+((o.options||[]).map(x=>{const v=typeof x==='object'?x.value:x,l=typeof x==='object'?x.label:x;return '<option value="'+E(v)+'"'+(String(v)===String(value)?' selected':'')+'>'+E(L(l))+'</option>';}).join(''))+'</select>';}else if(type==='textarea'){control='<textarea'+attrs+'>'+E(value)+'</textarea>';}else if(type==='checkbox'){return '<label class="check-row"><input type="checkbox"'+attrs+(value?' checked':'')+'><span><strong>'+E(L(label))+'</strong>'+(o.hint?'<small>'+E(L(o.hint))+'</small>':'')+'</span></label>';}else{control='<input type="'+E(type)+'"'+attrs+(type==='file'?'':' value="'+E(value)+'"')+'>';}return '<label class="field'+(o.className?' '+E(o.className):'')+'" for="'+E(id)+'"><span>'+E(L(label))+(o.required?' <b aria-hidden="true">*</b>':'')+'</span>'+control+(o.hint?'<small>'+E(L(o.hint))+'</small>':'')+'</label>';},
tabs(items,current,act){return '<div class="tabs" role="group">'+items.map(x=>'<button type="button" class="tab '+(x.value===current?'active':'')+'" data-act="'+this.e(act)+'" data-args="'+this.e(JSON.stringify({value:x.value}))+'">'+this.e(this.localize(x.label))+(x.count!==undefined?'<span>'+this.e(x.count)+'</span>':'')+'</button>').join('')+'</div>';},
values(f){const out={};for(const [k,v]of new FormData(f)){if(out[k]===undefined)out[k]=v;else out[k]=Array.isArray(out[k])?[...out[k],v]:[out[k],v];}return out;},
csv(rows){return '\ufeff'+rows.map(r=>r.map(v=>{let s=String(v??'');if(/^[\t\r\n]|^\s*[=+@]/.test(s)||(/^-/.test(s)&&!/^[-]?[0-9., ]+$/.test(s)))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}).join(',')).join('\r\n');}
});
    Object.assign(A,{
      uid(){return root.crypto.randomUUID();},
      paise:minorUnits,
      money(value){if(value===null||value===undefined||!Number.isFinite(Number(value)))return '—';return '₹'+inr.format(Number(value));},
      moneyPaise(value){return Number.isSafeInteger(value)?this.money(value/100):'—';},
      can(value){return !this._destroyed&&(!this._mountedKey||this._mountedKey===signature(ctx))&&permission(ctx,value);},
      scope(){const a=ctx.getAccess(),p=a.property||{};return {userId:ctx.getUser()?.id,propertyId:p.id,restaurantId:a.restaurantId||null,role:p.role,key:signature(ctx),version:generation};},
      current(scope){return !this._destroyed&&scope?.version===generation&&(!this._mountedKey||scope.key===this._mountedKey)&&scope.key===signature(ctx);},
      assertCurrent(scope){if(!this.current(scope))throw Object.assign(Error('Account या property बदल गई है। Current workspace फिर खोलें।'),{code:'BITE_STALE_SCOPE'});},
      route(id,meta,render){if(this.routes[id])throw Error('Duplicate Owner route: '+id);this.routes[id]={...meta,module:this._module,render};},
      on(id,callback,required){this.actions[id]=callback;(this._actionMeta||={})[id]={required,module:this._module};},
      form(id,callback,required){this.forms[id]=callback;(this._formMeta||={})[id]={required,module:this._module};},
      allowed(id){
        const route=this.routes[id];
        if(!route||route.section==='hotel'&&!this.can('cap:hotel_rooms'))return false;
        return !route.permission||this.can(route.permission);
      },
      reviewReady(view){
        if(!this.routes[view]||!this.allowed(view))return false;
        const resource=resources.get(this.routes[view].module);
        return !!resource&&fresh(this.routes[view].module,resource,this.scope(),{view,params:{}});
      },
      ready(name){const resource=resources.get(name);return !resource?.load||entries(resource).some(entry=>!!entry.loadedAt&&!entry.readFailed&&entry.key===signature(ctx)&&matchesRead(resource,{view:this.view,params:this.p||{}},entry));},
      refresh(){
        if(this._destroyed||!this.render)return;
        const active=shadow.activeElement,editable=active&&['INPUT','TEXTAREA','SELECT'].includes(active.tagName)&&active.closest?.('#app');
        const matches=editable?[...shadow.querySelectorAll('input,textarea,select')].filter(n=>n.name===active.name&&n.tagName===active.tagName):[];
        const focus=editable?{name:active.name,tag:active.tagName,index:matches.indexOf(active),start:active.selectionStart,end:active.selectionEnd}:null;
        this.render();
        if(focus&&!active.isConnected){const next=[...shadow.querySelectorAll('input,textarea,select')].filter(n=>n.name===focus.name&&n.tagName===focus.tag)[focus.index];if(next&&!next.disabled){next.focus({preventScroll:true});if(typeof focus.start==='number'&&next.setSelectionRange)try{next.setSelectionRange(focus.start,focus.end);}catch{}}}
      },
      async go(id,params={},options={}){
        id=legacyRoutes[id]||id;
        if(['preview-guide','market-comparison','function-explorer','layout-guide','empty-state','loading-state','offline-state'].includes(id))id='more';
        if(!this.routes[id])return this.unavailable('यह स्क्रीन उपलब्ध नहीं है।','Current workspace refresh करके फिर खोलें।');
        if(locks.size)return this.toast('एक request की पुष्टि बाकी है। उसके बाद screen बदलें।');
        const navigation=++this._navigationSequence,scope=this.scope();
        for(const resource of resources.values()){if(await resource.leave?.(this.view,id)===false)return;this.assertCurrent(scope);if(navigation!==this._navigationSequence)return;}
        if(!options.replace&&(this.view!==id||JSON.stringify(this.p)!==JSON.stringify(params)))this.trail.push({id:this.view,p:this.p});
        this.view=id;this.p=params;this.close(true);this._pageError='';
        root.clearInterval?.(orderPoll);
        orderPoll=null;
        if(['orders','order-detail','hotel','housekeeping','room-service','home','notifications'].includes(id)&&this.allowed(id)){
          orderPoll=root.setInterval?.(()=>{
            if(this.view==='home'&&this.resumeOverview){
              if(realDocument?.visibilityState!=='hidden'&&root.navigator?.onLine!==false)this.resumeOverview();
            }else void this.refreshOpenOrderQueue();
          },30000);
        }
        const method=options.replace?'replaceState':'pushState';
        try{root.history[method]({biteOwnerProfessional:true,id,params},'','#owner/'+id);}catch{}
        const module=this.routes[id].module,resource=resources.get(module);
        // Reuse only a current, successfully read shared workspace. Expired or invalidated
        // snapshots must be re-read before presenting another screen as current.
        if(resource?.readKey&&!fresh(module,resource,scope,{view:id,params}))for(const entry of entries(resource))if(matchesRead(resource,{view:id,params},entry))entry.loadedAt=0;
        delete this._errors[module];const alreadyReady=this.ready(module);
        this.refresh();root.scrollTo?.({top:0,behavior:'instant'});
        options.onRender?.();
        if(!this.allowed(id))return;
        let changed=true;
        try{changed=(await this.loadModule(module,false,{view:id,params},{initialRenderDone:true}))!==false;}catch(error){if(navigation===this._navigationSequence&&this.current(scope)&&error.code!=='BITE_STALE_SCOPE')this._pageError=error.message;}
        if((changed||!alreadyReady)&&navigation===this._navigationSequence&&this.current(scope)&&this.view===id)this.refresh();
      },
      async back(){const previous=this.trail.pop()||{id:'home',p:{}};return this.go(previous.id,previous.p,{replace:true});},
      async loadModule(name,force=false,explicitRequest=null,options={}){
        const resource=resources.get(name);if(!resource?.load)return;
        const scope=this.scope(),request=explicitRequest?{view:explicitRequest.view,params:structuredClone(explicitRequest.params||{})}:{view:this.view,params:structuredClone(this.p||{})};
        this.assertCurrent(scope);if(!this.can())throw Error('Owner session required.');
        const routeKey=readKey(resource,request),promiseKey=scope.key+':'+routeKey,revision=resource.readRevision||0,entry=entryFor(resource,request);
        const visible=()=>!explicitRequest||(this.routes[this.view]?.module===name&&readKey(resource,{view:this.view,params:this.p||{}})===routeKey);
        if(resource.promise){
          if(resource.promiseKey===promiseKey&&resource.promiseRevision===revision)return resource.promise;
          try{await resource.promise;}catch(error){if(!this.current(scope))throw error;}
          this.assertCurrent(scope);return this.loadModule(name,force,explicitRequest,options);
        }
        if(!force&&fresh(name,resource,scope,request)){if(visible())delete this._errors[name];return false;}
        resource.promiseKey=promiseKey;resource.promiseRevision=revision;(this.loading||={})[name]=true;if(!options.initialRenderDone&&visible())this.refresh();
        resource.promise=(async()=>{
          try{await resource.load(scope,request);this.assertCurrent(scope);if(resource.readPartition)for(const other of entries(resource))if(other!==entry&&(entry===resource||other===resource))other.loadedAt=0;entry.key=scope.key;entry.routeKey=routeKey;entry.loadedAt=Date.now();entry.readFailed=false;entry.loadedRevision=revision;if((resource.readRevision||0)===revision)invalid.delete(name);if(visible())delete this._errors[name];}
          catch(error){if(this.current(scope)){entry.readFailed=true;entry.loadedAt=0;if(resource.readPartition)for(const other of entries(resource))if(other!==entry&&(entry===resource||other===resource))other.loadedAt=0;if(visible())this._errors[name]=error.message||'Records load नहीं हुए।';}throw error;}
          finally{resource.promise=null;if(this.loading)this.loading[name]=false;}
        })();
        return resource.promise;
      },
      async refreshOpenOrderQueue(){
        const view=this.view,scope=this.scope(),navigation=this._navigationSequence;
        const hotel=resources.get('hotel');
        const module=['orders','order-detail'].includes(view)?'restaurant':(['hotel','housekeeping','room-service'].includes(view)||(['home','notifications'].includes(view)&&this.can('cap:hotel_rooms')&&this.can('perm:hotel_rooms')))&&hotel?.load&&(hotel.queueEnabled?.()||!this.ready('hotel'))?'hotel':null;
        if(!module||!this.allowed(view)||!this.current(scope)||
           this.busy||this.modalOptions||root.navigator?.onLine===false||
           realDocument?.visibilityState==='hidden')return;
        const pending=resources.get(module)?.promise;
        if(pending){
          // A new event can arrive after the in-flight SELECT captured its snapshot.
          // Coalesce such events into one trailing read, not an overlapping request.
          if(queuedOrderRead?.pending===pending&&queuedOrderRead.scope.key===scope.key&&
             queuedOrderRead.navigation===navigation)return queuedOrderRead.followup;
          const ticket={pending,scope,navigation};
          queuedOrderRead=ticket;
          ticket.followup=(async()=>{
            try{await pending;}catch{} // One event-driven retry after a failed read.
            if(queuedOrderRead!==ticket)return;
            queuedOrderRead=null;
            if(this.current(scope)&&this._navigationSequence===navigation)
              await this.refreshOpenOrderQueue();
          })();
          return ticket.followup;
        }
        if(this.loading?.[module])return;
        const previousReadError=this._errors[module];
        try{
          await this.loadModule(module,true,{view,params:this.p},{initialRenderDone:true});
        }catch(error){
          if(error.code==='BITE_STALE_SCOPE')return;
          // loadModule records the read failure and exposes the existing Retry action.
        }
        if(this.current(scope)&&this._navigationSequence===navigation&&!this.modalOptions&&!this.busy){
          if(previousReadError&&this._pageError===previousReadError&&!this._errors[module]&&this.ready(module))this._pageError='';
          this.refresh();
        }
      },
      async preloadRoute(id){
        if(this._destroyed||this.busy||this.modalOptions||this.view!=='home'||!this.routes[id]||!this.allowed(id)||root.navigator?.onLine===false)return false;
        const scope=this.scope(),name=this.routes[id].module;
        // Join an identical read on a fast return to Home. Never queue a
        // speculative load behind another view's different request.
        const resource=resources.get(name);
        if(resource?.promise){
          const key=scope.key+':'+readKey(resource,{view:id,params:{}});
          if(resource.promiseKey!==key||resource.promiseRevision!==(resource.readRevision||0))return false;
        }
        try{await this.loadModule(name,false,{view:id,params:{}});return this.current(scope);}catch(error){return false;}
      },
      invalidate(...names){for(const name of names.flat()){invalid.add(name);const resource=resources.get(name);if(resource)resource.readRevision=(resource.readRevision||0)+1;}},
      notices(){const rows=[];for(const resource of resources.values())if(entries(resource).some(entry=>entry.key===signature(ctx)&&entry.loadedAt&&!entry.readFailed)&&typeof resource.notices==='function')rows.push(...resource.notices());return [...new Map(rows.map(row=>[row.id,row])).values()];},
      async reload(name){
        const names=name?(Array.isArray(name)?name:[name]):[this.routes[this.view]?.module||'shell'];
        const scope=this.scope(),navigation=this._navigationSequence;
        const stillHere=()=>this.current(scope)&&navigation===this._navigationSequence;
        try{
          for(const n of [...new Set(names)])await this.loadModule(n,true);
          if(stillHere())this._pageError='';
        }finally{
          // Render the current error/Retry state on failure too, without repainting another route or property.
          if(stillHere())this.refresh();
        }
      },
      async rpc(name,args){const scope=this.scope();this.assertCurrent(scope);if(!this.can())throw Error('Owner session required.');const response=await ctx.sb.rpc(name,args);this.assertCurrent(scope);if(response.error)throw response.error;return response.data;},
      async command(action,payload){const scope=this.scope();this.assertCurrent(scope);if(!this.can())throw Error('Owner session required.');const data=await root.BiteHospitality.command(action,payload);this.assertCurrent(scope);return data;},
      async idempotent(action,payload,send){
        const scope=this.scope(),canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])])):value;
        const bytes=new TextEncoder().encode(JSON.stringify(canonical(payload))),digest=await root.crypto.subtle.digest('SHA-256',bytes);
        this.assertCurrent(scope);
        const fingerprint=Array.from(new Uint8Array(digest),byte=>byte.toString(16).padStart(2,'0')).join('');
        const key=['bite_pro_request',scope.userId,scope.propertyId,scope.restaurantId||'',action].join(':');
        let saved,raw;try{raw=root.localStorage.getItem(key);saved=raw===null?null:JSON.parse(raw);if(raw!==null&&(!saved||typeof saved.id!=='string'||!saved.id.trim()||typeof saved.fingerprint!=='string'))throw Error('Invalid retry record.');}catch{throw Error('Safe retry details पढ़े नहीं गए। Request नहीं भेजी गई।');}
        if(saved&&saved.fingerprint!==fingerprint)throw Error('पहली request की पुष्टि बाकी है। वही details फिर भेजें या saved record जाँचें।');
        if(!saved){saved={id:this.uid(),fingerprint};try{raw=JSON.stringify(saved);root.localStorage.setItem(key,raw);}catch{throw Error('Safe retry storage उपलब्ध नहीं है। Request नहीं भेजी गई।');}}
        const clearOwnRequest=()=>{try{if(root.localStorage.getItem(key)===raw)root.localStorage.removeItem(key);}catch{/* A confirmed server response must not become a failed mutation because local cleanup failed. */}};
        try{this.assertCurrent(scope);const result=await send(saved.id);this.assertCurrent(scope);clearOwnRequest();return result;}
        catch(error){if(['P0001','42501','P0002','40001'].includes(error.code)||/^(22|23)/.test(error.code||''))clearOwnRequest();throw error;}
      },
      hasPendingRequest(action){
        const scope=this.scope(),key=['bite_pro_request',scope.userId,scope.propertyId,scope.restaurantId||'',action].join(':');
        try{return root.localStorage.getItem(key)!==null;}catch{return false;}
      },
      async recoverRequest(action,findConfirmed){
        const scope=this.scope(),key=['bite_pro_request',scope.userId,scope.propertyId,scope.restaurantId||'',action].join(':');
        this.assertCurrent(scope);
        let saved,raw;try{raw=root.localStorage.getItem(key);saved=JSON.parse(raw||'null');}catch{return false;}
        if(!saved||typeof saved.id!=='string'||!saved.id.trim()||typeof saved.fingerprint!=='string')return false;
        const confirmed=await findConfirmed(saved.id);this.assertCurrent(scope);
        // A delayed recovery response must not remove a replacement request.
        try{if(confirmed===true&&root.localStorage.getItem(key)===raw){root.localStorage.removeItem(key);return true;}}catch{/* Keep unresolved recovery visible when the journal cannot be cleared. */}return false;
      },
      manualFoodPermission(){const s=this.scope();return this.can('cap:hotel_rooms')&&this.can('perm:hotel_rooms')&&['owner','manager','receptionist'].includes(s.role)&&(this.can('perm:checkin')||this.can('perm:stay_manage'));},
      manualFoodPending(){
        if(!this.manualFoodPermission())throw Error('Reception permission required.');
        const scope=this.scope();this.assertCurrent(scope);
        return readManualFood(manualFoodKey(scope))?.attempt||null;
      },
      // Property/user scope (not selected outlet) and an exclusive browser lock
      // keep an unresolved request from being replaced in a second tab.
      async manualFoodSend(payload){
        const scope=this.scope(),key=manualFoodKey(scope);this.assertCurrent(scope);
        if(!this.manualFoodPermission())throw Error('Reception permission required.');
        if(root.navigator?.onLine===false)throw Error('Offline. Food request not sent.');
        if(!root.navigator?.locks?.request)throw Error('Safe retry is unavailable in this browser. Use a supported reception browser.');
        if(payload!==undefined&&!manualFoodPayloadValid(payload))throw Error('Invalid reviewed food request.');
        return root.navigator.locks.request(key,{mode:'exclusive',ifAvailable:true},async lock=>{
          if(!lock)throw Error('Another tab is checking this food request. Do not submit again.');
          this.assertCurrent(scope);if(!this.manualFoodPermission())throw Error('Reception permission required.');
          let saved=readManualFood(key),fresh=!saved;
          if(saved&&payload!==undefined)throw Error('Previous food request is unresolved. Check or retry that request first.');
          if(!saved){
            if(payload===undefined)throw Error('No unresolved food request on this device.');
            if(!this.can('cap:room_service')||!this.can('cap:charge_to_room'))throw Error('Room food is not enabled.');
            const attempt={request:this.uid(),payload:JSON.parse(JSON.stringify(payload))},raw=JSON.stringify(attempt);
            try{root.localStorage.setItem(key,raw);if(root.localStorage.getItem(key)!==raw)throw Error('Write not retained');}catch{throw Error('Safe retry storage unavailable. Food request not sent.');}
            saved={raw,attempt};
          }
          const a=saved.attempt,p=a.payload,base={p_property:scope.propertyId,p_stay:p.stay,p_request:a.request};
          const clear=()=>{try{if(root.localStorage.getItem(key)===saved.raw)root.localStorage.removeItem(key);}catch{/* Preserve the confirmed server result or original rejection; retain the unresolved journal for recovery if cleanup fails. */}};
          let result;
          // A retry first asks the authoritative server, even for a closed stay.
          // If no record is returned, resend the exact same key and payload.
          if(!fresh){
            result=await this.rpc('bite_guest_food_manual_recover_v1',base);this.assertCurrent(scope);
            if(result!==null){if(!manualFoodResultValid(result))throw Error('Request recovery not confirmed.');clear();return result;}
          }
          try{
            result=await this.rpc('bite_guest_food_manual_submit_v1',{...base,p_restaurant:p.restaurant,p_lines:p.lines,p_quote_token:p.quoteToken});
          }catch(error){
            // A known database rejection on the first (never retried) attempt
            // can be reviewed afresh. A previously ambiguous attempt remains
            // blocked until its exact outcome is verified; never mint a new key.
            if(fresh&&this.current(scope)&&['42501','22023','23505','40001','P0001','P0002'].includes(error?.code))clear();
            throw error;
          }
          this.assertCurrent(scope);
          if(!manualFoodResultValid(result))throw Error('Food request not confirmed. Check or retry the same request.');
          clear();return result;
        });
      },
      async mutate(key,operation,options={}){
        if(locks.has(key)||locks.size)return false;
        const scope=this.scope(),dialogVersion=this._modalSequence;
        if(options.permission&&!this.can(options.permission))return this.fail(Error('इस काम की अनुमति नहीं है।'));
        if(root.navigator?.onLine===false)return this.fail(Error('Offline हैं। यह बदलाव भेजा नहीं गया। Internet आने पर retry करें।'));
        locks.add(key);this.busy=true;this.setPending(true);let confirmed=false;
        try{
          const result=await operation();this.assertCurrent(scope);confirmed=true;
          this.invalidate(...(options.invalidate||['hotel','restaurant','operations','shell']));
          if(options.close&&dialogVersion===this._modalSequence)this.close(true);
          let loadError;
          if(options.reload)try{await this.reload(options.reload);}catch(error){loadError=error;}
          this.assertCurrent(scope);
          if(loadError){this._pageError='बदलाव server पर सेव हुआ है; नया record पढ़ना बाकी है। Refresh करें।';this.refresh();this.toast(this._pageError);}
          else if(options.success)this.toast(options.success);
          root.dispatchEvent?.(new CustomEvent('bite:professional-change',{detail:{propertyId:scope.propertyId,restaurantId:scope.restaurantId,key}}));
          return result===undefined?true:result;
        }catch(error){if(this.current(scope))this.fail(error,confirmed?'बदलाव सेव हुआ है। Details refresh करें।':null);return false;}
        finally{locks.delete(key);this.busy=locks.size>0;if(this.current(scope))this.setPending(this.busy);}
      },
      setPending(pending){
        host?.setAttribute('aria-busy',String(pending));
        for(const node of shadow.querySelectorAll('button,input,select,textarea')){
          if(pending){if(!node.disabled){node.dataset.proPending='1';node.disabled=true;}}
          else if(node.dataset.proPending){node.disabled=false;delete node.dataset.proPending;}
        }
        const status=shadow.getElementById('request-status');if(status){status.textContent=pending?this.localize('Server की पुष्टि का इंतज़ार है…'):'';status.hidden=!pending;}
      },
      fail(error,message){
        if(error?.code==='BITE_STALE_SCOPE')return false;
        const text=this.localize(message||error?.message||'काम की पुष्टि नहीं हुई। Record refresh करके जाँचें।');
        let target=shadow.getElementById('action-error');
        if(!target){target=realDocument.createElement('div');target.id='action-error';target.className='note danger';target.setAttribute('role','alert');(shadow.querySelector('#dialog[open] .modal-body')||shadow.getElementById('main')||shadow.getElementById('app')).prepend(target);}
        target.textContent=text;target.tabIndex=-1;target.focus();this.toast(text);return false;
      },
      unavailable(title,reason){this.modal({title,body:this.note(reason||'इस काम का सुरक्षित backend अभी उपलब्ध नहीं है। कोई बदलाव नहीं किया गया।','warning'),footer:this.btn('समझ गया','close-modal',{},'secondary')});return false;},
      modal(options){
        this.modalOptions?.onClose?.();
        const dialog=shadow.getElementById('dialog');this._modalSequence++;this.modalOptions=options;this._modalScope=this.scope();this._modalPermission=this.routes[this.view]?.permission;this._modalOpener=shadow.activeElement;
        dialog.classList.toggle('wide',!!options.wide);
        dialog.innerHTML='<header class="modal-head"><div><h2 id="modal-title" tabindex="-1">'+this.e(options.title)+'</h2>'+(options.subtitle?'<p>'+this.e(options.subtitle)+'</p>':'')+'</div><button class="icon-btn" type="button" data-act="close-modal" aria-label="बंद करें">'+this.icon('close')+'</button></header><div class="modal-body">'+options.body+'</div>'+(options.footer?'<footer class="modal-footer">'+options.footer+'</footer>':'');
        this.localizeDOM(dialog);
        if(!dialog.open)dialog.showModal();dialog.querySelector('[autofocus],input:not([type=hidden]),select,textarea,#modal-title')?.focus();
      },
      close(force=false){
        if(locks.size&&!force)return this.toast('Request की पुष्टि आने दें।');
        this.modalOptions?.onClose?.();
        const dialog=shadow.getElementById('dialog'),opener=this._modalOpener;
        if(dialog?.open)dialog.close();if(dialog)dialog.innerHTML='';this.modalOptions=null;this._confirm=null;this._modalScope=null;this._modalSequence++;
        if(opener?.isConnected)opener.focus();
        if(!force&&this.view==='home')this.resumeOverview?.();
      },
      confirm(options){
        const scope=this.scope(),required=this.routes[this.view]?.permission;
        this.modal({title:options.title,body:options.body||'',onClose:options.onClose,footer:this.btn('रद्द करें','close-modal',{},'secondary')+this.btn(options.label||'पुष्टि करें','confirm-now',{},options.danger?'danger':'primary')});
        this._confirm={scope,required,callback:options.onConfirm,sequence:this._modalSequence};
      },
      toast(message){const node=shadow.getElementById('toast');if(!node)return;node.textContent=this.localize(message);node.classList.add('show');clearTimeout(this._toastTimer);this._toastTimer=setTimeout(()=>node.classList.remove('show'),4500);},
      download(name,content,mime='text/csv;charset=utf-8'){
        const blob=content instanceof Blob?content:new Blob([content],{type:mime}),url=URL.createObjectURL(blob),anchor=realDocument.createElement('a');
        anchor.href=url;anchor.download=name;realDocument.body.append(anchor);anchor.click();anchor.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
      },
      print(title,html){
        let area=realDocument.getElementById('biteProPrint');if(!area){area=realDocument.createElement('section');area.id='biteProPrint';realDocument.body.append(area);}
        area.innerHTML='<h1>'+this.e(title)+'</h1>'+html;realDocument.body.classList.add('bite-pro-printing');
        const clean=()=>{realDocument.body.classList.remove('bite-pro-printing');area.replaceChildren();root.removeEventListener('afterprint',clean);};
        root.addEventListener('afterprint',clean);root.print();
      },
      async copy(text){try{await root.navigator.clipboard.writeText(String(text));this.toast('कॉपी हो गया');}catch{this.modal({title:'कॉपी करें',body:'<textarea class="copy-area" readonly>'+this.e(text)+'</textarea>'});}},
      async dispatch(kind,name,args,element){
        const callback=(kind==='form'?this.forms:this.actions)[name],entry=(kind==='form'?this._formMeta:this._actionMeta)?.[name]||{};
        if(!callback)return this.unavailable('यह काम उपलब्ध नहीं है।','इस control का production handler उपलब्ध नहीं है। कोई बदलाव नहीं किया गया।');
        try{
          if(!['close-modal','navigate','back'].includes(name)){
            if(this._modalScope)this.assertCurrent(this._modalScope);
            if((entry.required&&!this.can(entry.required))||(this._modalPermission&&this.modalOptions&&!this.can(this._modalPermission))||!this.allowed(this.view))throw Error('इस काम की अनुमति नहीं है। Workspace refresh करें।');
          }
          return await callback(args,element);
        }catch(error){return this.fail(error);}
      }
    });
    for(const key of Object.keys(A))if(typeof A[key]==='function')A[key]=A[key].bind(A);
    A.on('navigate',({id,p})=>A.go(id,p||{}));A.on('back',()=>A.back());A.on('close-modal',()=>A.close());
    A.on('confirm-now',async()=>{const confirmation=A._confirm;if(!confirmation)return false;A.assertCurrent(confirmation.scope);if(confirmation.required&&!A.can(confirmation.required))throw Error('Permission changed.');const result=await confirmation.callback?.();if(result!==false&&A._modalSequence===confirmation.sequence)A.close();return result;});
    A.on('pro-retry',()=>A.reload());
    for(const [name,factory] of factories){A._module=name;resources.set(name,factory(A)||{});}A._module='shell';
    shadow.addEventListener('keydown',event=>{
      if((event.ctrlKey||event.metaKey)&&!event.altKey&&!event.repeat&&!event.isComposing&&event.key?.toLowerCase()==='k'&&!A.busy&&!A.modalOptions&&!locks.size&&A.actions['global-search']){
        event.preventDefault();void A.dispatch('action','global-search',{},event.target);return;
      }
      if(event.key!=='Enter'||event.isComposing||event.repeat||event.keyCode===229||event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey)return;
      if(A.view!=='new-bill'||A.busy||A.modalOptions||locks.size||!event.target.matches?.('[data-pos-key]'))return;
      event.preventDefault();
      const id=A.posEnter?.(event.target.value);
      if(id)void A.dispatch('action','r-quick-add',{id},event.target);
    });
    shadow.addEventListener('input',event=>{
      const form=event.target.closest?.('form[data-form="r-menu-save"]');
      if(form&&A.view==='menu-item')A.menuReview?.(form);
    });
    shadow.addEventListener('click',event=>{
      const skip=event.composedPath().find(node=>node?.nodeType===1&&node.matches?.('a.skip'));
      if(skip){event.preventDefault();const main=shadow.getElementById('main');if(main){main.tabIndex=-1;main.focus();main.scrollIntoView({block:'start'});}return;}
      const target=event.composedPath().find(node=>node?.nodeType===1&&node.matches?.('[data-act]'));
      if(!target||target.disabled)return;event.preventDefault();let args={};try{args=JSON.parse(target.dataset.args||'{}');}catch{return A.fail(Error('Invalid action arguments.'));}
      void A.dispatch('action',target.dataset.act,args,target);
    });
    for(const type of ['input','change'])shadow.addEventListener(type,event=>{
      const target=event.target,action=target?.dataset?.[type];if(!action)return;
      let args={};try{args=JSON.parse(target.dataset.args||'{}');}catch{return A.fail(Error('Invalid control arguments.'));}
      void A.dispatch('action',action,{...args,value:target.type==='checkbox'?target.checked:target.value},target);
    });
    shadow.addEventListener('submit',event=>{const form=event.target;if(!form.matches?.('form[data-form]'))return;event.preventDefault();if(locks.size)return;if(form.reportValidity())void A.dispatch('form',form.dataset.form,A.values(form),form);});
    shadow.getElementById('dialog').addEventListener('cancel',event=>{event.preventDefault();A.close();});
    shadow.getElementById('dialog').addEventListener('click',event=>{const dialog=event.target;if(dialog.id!=='dialog')return;const r=dialog.getBoundingClientRect();if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)A.close();});
    A.destroy=()=>{root.clearInterval?.(orderPoll);A._destroyed=true;A.close(true);clearTimeout(A._toastTimer);for(const resource of resources.values())resource.clear?.();for(const key of Object.keys(A.s))delete A.s[key];};
    return A;
  }
  function isLocalPreview(){return ['localhost','127.0.0.1','[::1]'].includes(root.location?.hostname);}
  // A failed preference read and a real legacy choice are different outcomes.
  // Retry only a known transient transport/server failure; never retry or override denied access.
  function transientPreferenceFailure(result){
    const status=Number(result?.status);
    const code=String(result?.error?.code||'');
    if([401,403,404,406].includes(status)||['42501','PGRST301','PGRST116','42P01'].includes(code))return false;
    return [0,429,500,502,503,504].includes(status)||/failed to fetch|network error|networkerror|load failed|fetch failed|timeout|timed out/i.test(String(result?.error?.message||''));
  }
  async function readWorkspacePreference(context,isCurrent,wait=()=>new Promise(resolve=>root.setTimeout(resolve,350))){
    const property=context.getAccess()?.property;
    if(!property?.id||!isCurrent())return 'stale';
    for(let attempt=0;attempt<2;attempt++){
      let result;
      try{result=await context.sb.from('bite_property_ui_preferences').select('owner_workspace').eq('property_id',property.id).maybeSingle();}
      catch(error){result={error,status:undefined};}
      if(!isCurrent())return 'stale';
      if(result&&!result.error){
        if(result.data?.owner_workspace==='professional')return 'professional';
        if(result.data?.owner_workspace==='legacy')return 'legacy';
        return 'not_configured';
      }
      if(attempt===0&&transientPreferenceFailure(result)){
        await wait();
        if(!isCurrent())return 'stale';
        continue;
      }
      return 'unavailable';
    }
    return 'unavailable';
  }
  function clearRolloutNotice(){realDocument?.getElementById('biteOwnerWorkspaceNotice')?.remove();}
  function showRolloutNotice(status){
    clearRolloutNotice();
    if(!['unavailable','not_configured','no_property'].includes(status))return;
    const content=realDocument?.querySelector('#mainApp .content');
    if(!content)return;
    const box=realDocument.createElement('div');
    box.id='biteOwnerWorkspaceNotice';box.setAttribute('role','status');
    box.style.cssText='border:1px solid #f0c7bd;background:#fff5f2;color:#873825;border-radius:10px;padding:12px;margin:0 0 12px;font-size:13px;line-height:1.4';
    box.textContent=status==='unavailable'?'Professional Dashboard ki setting abhi verify nahi hui. Stable Dashboard khula hai. Kaam save karke page refresh karein.':status==='no_property'?'Is account ke liye authorized property workspace nahi mila. Stable Dashboard khula hai. Apni Owner property aur account check karein.':'Is property ke liye Professional Dashboard selection nahi mila. Stable Dashboard khula hai.';
    content.prepend(box);
  }
  async function rolloutEnabled(context,request,scopeKey){
    if(isLocalPreview()&&new URLSearchParams(root.location.search).get('owner_ui')==='professional')return 'professional';
    return readWorkspacePreference(context,()=>request===syncRequest&&signature(context)===scopeKey);
  }
  async function sync(options={}){
    const request=++syncRequest,a=ctx?.getAccess?.(),user=ctx?.getUser?.(),scopeKey=signature(ctx);
    if(!user?.id||a?.role!=='owner'||a?.isPlatformAdmin||user.app_metadata?.must_change_password===true){clear();return false;}
    if(!a?.property?.id){clear();showRolloutNotice('no_property');return false;}
    if(app&&app.scope().key===app._mountedKey)return true;
    // Erase the previous account/property before awaiting the new pilot preference.
    if(app)clear(false);
    const rollout=await rolloutEnabled(ctx,request,scopeKey);
    if(request!==syncRequest||signature(ctx)!==scopeKey||rollout==='stale')return false;
    if(rollout!=='professional'){showRolloutNotice(rollout);return false;}
    clear(false);generation++;
    host=realDocument.createElement('div');host.id='biteOwnerProfessional';host.lang='hi';host.className='bite-owner-professional-host';
    const shadow=host.attachShadow({mode:'open'});
    for(const file of ['owner-pro.css','owner-pro-hotel.css','owner-pro-restaurant.css','owner-pro-operations.css']){const link=realDocument.createElement('link');link.rel='stylesheet';link.href=new URL(file,assetBase).href;shadow.append(link);}
    const shell=realDocument.createElement('div');shell.innerHTML='<a href="#main" class="skip">मुख्य स्क्रीन पर जाएँ</a><div id="app"></div><dialog id="dialog" aria-labelledby="modal-title"></dialog><div id="request-status" class="request-status" role="status" hidden></div><div class="toast" id="toast" role="status" aria-live="polite"></div>';shadow.append(shell);
    const main=realDocument.getElementById('mainApp');main.append(host);main.dataset.ownerProfessional='true';realDocument.body.classList.add('bite-owner-professional');
    app=makeApp(shadow);app._mountedKey=app.scope().key;const language=app.s.uiLanguage;try{root.localStorage.setItem('bite_owner_boot_language',language);}catch{}root.biteSetOwnerBootLanguage?.(language);
    const id=root.location.hash.replace(/^#(?:owner\/)?/,'');
    const mounted=app;
    await mounted.go(mounted.routes[id]?id:'home',{}, {replace:true,onRender:()=>{if(app===mounted&&request===syncRequest&&signature(ctx)===scopeKey)options.onRender?.();}});return app===mounted&&signature(ctx)===scopeKey;
  }
  function clear(increment=true){clearRolloutNotice();if(increment)syncRequest++;generation++;app?.destroy();app=null;host?.remove();host=null;realDocument?.body.classList.remove('bite-owner-professional');const main=realDocument?.getElementById('mainApp');if(main)delete main.dataset.ownerProfessional;}
  const api={register(name,factory){if(factories.has(name))throw Error('Duplicate Owner module '+name);factories.set(name,factory);},init(context){ctx=context;},sync,clear,active(){return !!app;},busy(){return !!app?.busy;},hasDialog(){return !!app?.modalOptions;},navigate(id,params){return app?.go(legacyRoutes[id]||id,params);},preloadPOS(){const target=app;if(!target||target.view!=='home'||!target.allowed('new-bill'))return;const scope=target.scope();const run=()=>{if(app===target&&target.current(scope)&&target.view==='home'&&realDocument?.visibilityState!=='hidden')void target.preloadRoute('new-bill');};if(typeof root.requestIdleCallback==='function')root.requestIdleCallback(run,{timeout:1500});else root.setTimeout(run,250);},refresh(){
    if(!app)return;
    app.invalidate('hotel','restaurant','operations','shell');
    // Legacy housekeeping and workspace reads can finish after Professional
    // starts. Their event invalidates the revision of those in-flight reads.
    if(app.view==='home'&&app.current(app.scope()))app.resumeOverview?.();
  },getApp(){return app;}};
  // The open professional queue has its own projection. Refresh it from canonical
  // records even when the Android notification or a Realtime event was missed.
  let orderRefreshTimer;
  function scheduleQueueRead(){
    const target=app;
    if(!target||!['orders','order-detail','hotel','housekeeping','room-service','home','notifications'].includes(target.view)||orderRefreshTimer)return;
    orderRefreshTimer=root.setTimeout(()=>{
      orderRefreshTimer=null;
      if(target===app)void target.refreshOpenOrderQueue();
    },250);
  }
  root.addEventListener?.('bite:order-queue-changed',scheduleQueueRead);
  root.addEventListener?.('online',()=>{
    if(app?.view==='home'&&app.resumeOverview)app.resumeOverview();
    else scheduleQueueRead();
  });
  realDocument?.addEventListener?.('visibilitychange',()=>{if(realDocument.visibilityState==='visible')scheduleQueueRead();});
  root.BiteOwnerProfessional=api;
  root.addEventListener?.('popstate',event=>{if(app&&event.state?.biteOwnerProfessional)void app.go(event.state.id,event.state.params||{},{replace:true});});
  root.addEventListener?.('bite:owner-summary',()=>api.refresh());
  if(typeof module!=='undefined'&&module.exports)module.exports={signature,minorUnits,permission,initialState,businessDay,makeApp,readWorkspacePreference,transientPreferenceFailure};
})(typeof window!=='undefined'?window:globalThis);
