/* Bite Owner mobile navigation. Presentation only; existing showPage and access guards remain authoritative. */
(function(root){
  'use strict';
  const tabs=[
    {page:'overview',label:'Home',icon:'home'},
    {page:'orders',label:'Orders',icon:'orders'},
    {page:'pos',label:'POS',icon:'pos'},
    {page:'menu',label:'Menu',icon:'menu'},
    {page:'more',label:'More',icon:'more'}
  ];
  const icons={
    home:'<path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
    hotel:'<rect x="3" y="9" width="18" height="10" rx="2"/><path d="M5 9V6a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v3M3 19v2m18-2v2M7 12h3m4 0h3"/>',
    orders:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
    pos:'<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 9h10M7 13h5M15 13h2M15 17h2"/>',
    menu:'<path d="M5 5h14M5 10h14M5 15h9M5 20h9"/>',
    more:'<circle cx="5" cy="5" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="19" cy="5" r="1"/><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="19" r="1"/><circle cx="12" cy="19" r="1"/><circle cx="19" cy="19" r="1"/>'
  };
  // H01 (45-page Owner V3 master): one Accounts group and one Business Tools group.
  // These are navigation entries into the existing canonical modules, not new ledgers.
  const sections=Object.freeze([
    {heading:'Accounts',items:[
      ['daily-book','Daily Book','Day summary, collections & closing','▤'],
      ['expenses','Expenses','Kharcha and payment history','₹'],
      ['khata','Customer Khata','Udhaar and collections','↔'],
      ['cashbook','Cashbook','Cash / UPI receipts and movements','▣'],
      ['owner-settlements','Settlements & Refunds','Online payments, refund & bank status','↻'],
      ['purchases','Suppliers','Purchases and supplier dues','▥']
    ]},
    {heading:'Business tools',items:[
      ['menu','Menu','Food items and prices','☷'],
      ['inventory','Inventory','Stock and availability','▥'],
      ['hr','Staff','Attendance, leave and salary','♙'],
      ['reports','Reports','Sales and business reports','▤'],
      ['reviews','Reviews','Customer ratings and feedback','☆'],
      ['settings','Settings','Business settings and modules','⚙']
    ]}
  ]);
  // Public mobile navigation follows the owner's *actual* capabilities.
  // Hidden routes stay available in More; server route guards remain authoritative.
  function approvedHomeTabs(property,allowed){
    const pages=new Set(Array.isArray(allowed)?allowed:[]);
    const home={page:'overview',label:'Home',icon:'home'};
    const more={page:'more',label:'More',icon:'more'};
    if(!property)return tabs;
    const hotel=pages.has('rooms'),restaurant=pages.has('pos')||pages.has('orders');
    const selected=[home];
    if(hotel)selected.push({page:'rooms',label:'Hotel',icon:'hotel'});
    if(restaurant&&pages.has('orders'))selected.push({page:'orders',label:'Orders',icon:'orders'});
    if(restaurant&&pages.has('pos'))selected.push({page:'pos',label:'POS',icon:'pos'});
    if(!hotel&&!restaurant){
      // A restricted owner may still have legitimate non-Hotel routes.
      const first=['hotel-register','menu'].find(page=>pages.has(page));
      if(first)selected.push({page:first,label:first==='menu'?'Menu':'Hotel',icon:first==='menu'?'menu':'hotel'});
    }
    selected.push(more);
    return selected;
  }
  function navigationState(role,page,moreOpen=false){
    const visible=role==='owner';
    return {visible,showBack:visible&&(moreOpen||page!=='overview'),
      active:visible?(moreOpen?'more':tabs.some(t=>t.page===page&&t.page!=='more')?page:'more'):null};
  }
  function init(doc){
    if(!doc||doc.getElementById('biteOwnerBottomNav'))return;
    const app=doc.getElementById('mainApp');
    const header=app?.querySelector('.main > .top');
    const side=app?.querySelector('.side');
    const menuButton=header?.querySelector('.sidebar-toggle');
    const pageTitle=doc.getElementById('pageTitle');
    const content=app?.querySelector('.main > .content');
    if(!app||!header||!side||!menuButton||!pageTitle||!content)return;
    const mobile=()=>!!root.matchMedia?.('(max-width:760px)').matches;
    const currentPage=()=>app.querySelector('.page.active:not([hidden])')?.id||'overview';
    const currentSection=()=>app.querySelector('.page.active:not([hidden])');
    let moreOpen=false,previousTitle='Overview';
    // Remember the parent tab when More opens, so the child page Back always
    // returns to More, and the next Back returns to the original tab.
    let moreEntryPage=null,moreChildPage=null,moreRestored=false;

    const back=doc.createElement('button');
    back.type='button';back.className='bite-owner-back';
    back.setAttribute('aria-label','Pichhle section par wapas');
    back.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="m14 5-7 7 7 7M7 12h14"/></svg>';
    header.insertBefore(back,menuButton);

    // Real More workspace: the same owner-only routes, without opening the sidebar.
    const moreScreen=doc.createElement('section');
    moreScreen.id='biteOwnerMoreScreen';moreScreen.className='bite-owner-more-screen';
    moreScreen.hidden=true;moreScreen.setAttribute('aria-label','More owner business tools');
    const moreHead=doc.createElement('header');
    moreHead.className='bite-more-head';
    const moreTitle=doc.createElement('h1');moreTitle.textContent='More';
    const moreIntro=doc.createElement('p');moreIntro.textContent='Accounts aur business tools — ek hi jagah.';
    moreHead.append(moreTitle,moreIntro);moreScreen.append(moreHead);
    // Use the existing selected Bite identity and current business name on Home.
    const homeLogo=doc.createElement('img');
    homeLogo.id='biteOwnerHomeLogo';
    homeLogo.src='assets/bite-selected-icon.png';
    homeLogo.alt='Bite';
    homeLogo.width=38;homeLogo.height=38;homeLogo.hidden=true;
    const homeProperty=doc.createElement('button');
    homeProperty.type='button';
    homeProperty.setAttribute('aria-expanded','false');
    homeProperty.addEventListener('click',()=>root.BiteOwnerSubscription?.propertyMenu(homeProperty));
    homeProperty.id='biteOwnerHomeProperty';
    homeProperty.setAttribute('aria-live','polite');
    homeProperty.hidden=true;
    const homeBrand=doc.createElement('span');
    homeBrand.id='biteOwnerHomeBrand';
    homeBrand.innerHTML='<strong>Bite</strong><small>Eat. Repeat.</small>';
    homeBrand.hidden=true;
    header.append(homeLogo,homeBrand,homeProperty);
    // Preserve the real selector and its existing change handler; move it to More on mobile.
    const propertySlot=doc.createElement('section');
    propertySlot.id='biteOwnerPropertySwitchSection';
    propertySlot.className='bite-more-group bite-owner-property-group';
    propertySlot.hidden=true;
    const propertyHeading=doc.createElement('h2');
    propertyHeading.textContent='Switch business';
    propertySlot.append(propertyHeading);
    moreHead.after(propertySlot);
    const propertyAnchor=doc.createComment('Original property switcher position');
    let propertyHolder=null;
    function syncPropertySwitcher(){
      const holder=doc.getElementById('bitePropertySelect')?.closest('.bh-property-switch');
      if(!holder)return;
      if(!propertyHolder){propertyHolder=holder;holder.before(propertyAnchor)}
      const count=holder.querySelectorAll('select option').length;
      if(mobile()&&doc.body.dataset.role==='owner'){
        if(holder.parentNode!==propertySlot)propertySlot.append(holder);
        propertySlot.hidden=count<2;
        holder.hidden=count<2;
      }else{
        if(propertyAnchor.parentNode&&holder.previousSibling!==propertyAnchor)propertyAnchor.after(holder);
        propertySlot.hidden=true;
        holder.hidden=count===0;
      }
    }
    function syncHomeIdentity(){
      const property=root.BiteHospitality?.prop?.();
      const show=doc.body.dataset.role==='owner'&&mobile()&&!moreOpen&&currentPage()==='overview'&&!!property;
      homeLogo.hidden=!show;
      homeBrand.hidden=!show;
      homeProperty.hidden=!show;
      if(show){
        homeProperty.textContent=property.name||'Your business';
        homeProperty.disabled=property.role!=='owner';
        homeProperty.setAttribute('aria-label',homeProperty.textContent+(homeProperty.disabled?'':' property menu'));
      }
    }
    for(const section of sections){
      const group=doc.createElement('section');group.className='bite-more-group';
      const h=doc.createElement('h2');h.textContent=section.heading;group.append(h);
      const grid=doc.createElement('div');grid.className='bite-more-grid';
      for(const [page,label,description,icon] of section.items){
        const button=doc.createElement('button');button.type='button';
        button.className='bite-more-item';button.dataset.ownerRoute=page;
        const glyph=doc.createElement('span');glyph.className='bite-more-item-icon';
        glyph.setAttribute('aria-hidden','true');glyph.textContent=icon;
        const copy=doc.createElement('span');copy.className='bite-more-item-copy';
        const strong=doc.createElement('strong');strong.textContent=label;
        const small=doc.createElement('small');small.textContent=description;
        copy.append(strong,small);
        const arrow=doc.createElement('span');arrow.className='bite-more-item-arrow';
        arrow.setAttribute('aria-hidden','true');arrow.textContent='›';
        button.append(glyph,copy,arrow);
        button.addEventListener('click',()=>{
          if(doc.body.dataset.role!=='owner'||!mobile())return;
          const property=root.BiteHospitality?.prop?.();
          const allowed=property?root.BiteHospitality?.routeList?.({role:'owner',property}):null;
          if(Array.isArray(allowed)&&!allowed.includes(page))return;
          moreChildPage=page;
          closeMore();
          if(typeof root.showPage==='function')void root.showPage(page);
        });
        grid.append(button);
      }
      group.append(grid);moreScreen.append(group);
    }
    const prefs=doc.createElement('section');prefs.className='bite-more-group';
    const prefsTitle=doc.createElement('h2');prefsTitle.textContent='App';
    const languageSlot=doc.createElement('div');languageSlot.className='bite-more-languages';
    prefs.append(prefsTitle,languageSlot);
    const logoutButton=doc.createElement('button');logoutButton.type='button';
    logoutButton.className='bite-more-logout';logoutButton.textContent='Logout';
    logoutButton.addEventListener('click',()=>{
      if(doc.body.dataset.role==='owner'&&typeof root.logout==='function')void root.logout();
    });
    prefs.append(logoutButton);moreScreen.append(prefs);content.append(moreScreen);
    const languageRow=doc.querySelector('.bite-language-row');
    const languageControls=languageRow?.querySelector('.bite-language-controls');
    const stageSource=doc.querySelector('#overview .od-live .od-stages');
    const priority=doc.querySelector('#overview .od-owner-priority');
    const priorityList=doc.getElementById('ownerPriorityOrders');
    const stageMarker=stageSource?doc.createComment('Owner stage buttons original location'):null;
    if(stageSource&&stageMarker)stageSource.before(stageMarker);
    const priorityHeading=priority?.querySelector('.od-priority-title');
    if(priorityHeading&&!priorityHeading.querySelector('.bite-owner-view-orders')){
      const seeAll=doc.createElement('button');seeAll.type='button';
      seeAll.className='bite-owner-view-orders';seeAll.textContent='Sab orders ›';
      seeAll.addEventListener('click',()=>{if(typeof root.showPage==='function')void root.showPage('orders')});
      priorityHeading.append(seeAll);
    }
    function syncResponsive(){
      const ownerMobile=doc.body.dataset.role==='owner'&&mobile();
      syncPropertySwitcher();
      syncHomeIdentity();
      if(languageControls&&languageRow){
        if(ownerMobile&&languageControls.parentNode!==languageSlot)languageSlot.append(languageControls);
        else if(!ownerMobile&&languageControls.parentNode!==languageRow)languageRow.append(languageControls);
      }
      if(stageSource&&stageMarker&&priorityList){
        if(ownerMobile&&stageSource.parentNode!==priority)priority.insertBefore(stageSource,priorityList);
        else if(!ownerMobile&&stageMarker.parentNode&&stageSource.parentNode!==stageMarker.parentNode)stageMarker.after(stageSource);
      }
      if(!ownerMobile&&moreOpen)closeMore();
    }
    function openMore(restoring=false){
      if(doc.body.dataset.role!=='owner'||!mobile())return;
      if(typeof root.toggleSidebar==='function')root.toggleSidebar(false);
      if(moreOpen)return;
      if(!restoring){moreEntryPage=currentPage();moreChildPage=null;}
      moreRestored=restoring;
      previousTitle=pageTitle.textContent;
      moreOpen=true;moreScreen.hidden=false;app.dataset.biteMoreOpen='true';
      currentSection()?.setAttribute('aria-hidden','true');
      pageTitle.textContent='More';
      sync();
      if(typeof root.scrollTo==='function')root.scrollTo({top:0,behavior:'instant'});
    }
    function closeMore(){
      if(!moreOpen)return;
      moreOpen=false;moreScreen.hidden=true;delete app.dataset.biteMoreOpen;
      currentSection()?.setAttribute('aria-hidden','false');
      pageTitle.textContent=previousTitle;
      sync();
    }
    const nav=doc.createElement('nav');
    nav.id='biteOwnerBottomNav';nav.className='bite-owner-bottom-nav';
    nav.setAttribute('aria-label','Restaurant owner quick navigation');
    let activeTabs=tabs;
    function buildTabs(){
    nav.replaceChildren();
    nav.style.gridTemplateColumns='repeat('+activeTabs.length+',minmax(0,1fr))';
    activeTabs.forEach(tab=>{
      const button=doc.createElement('button');
      button.type='button';button.dataset.bitePage=tab.page;
      button.className='bite-owner-tab';
      button.setAttribute('aria-label',tab.page==='pos'?'POS billing workspace kholein':tab.page==='menu'?'Menu aur prices manage karein':tab.page==='more'?'Baaki owner sections kholein':tab.label);
      const graphic=doc.createElement('span');graphic.className='bite-owner-tab-icon';
      graphic.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">'+icons[tab.icon]+'</svg>';
      const label=doc.createElement('span');label.className='bite-owner-tab-label';
      const hybrid=root.BiteHospitality?.prop?.()?.business_type==='hybrid';
      label.textContent=tab.label;
      button.append(graphic,label);nav.append(button);
      button.addEventListener('click',()=>{
        if(doc.body.dataset.role!=='owner')return;
        if(tab.page==='more'){openMore();return}
        closeMore();
        moreChildPage=null;moreRestored=false;moreEntryPage=null;
        // POS is a canonical workspace. Opening a new bill remains the explicit
        // action inside POS; existing Home one-tap billing remains available.
        if(typeof root.showPage==='function'){
          void Promise.resolve(root.showPage(tab.page)).then(()=>{
            // Owner taps Orders to see urgent new confirmations first; keep
            // other filters available in Orders itself.
            if(tab.page==='orders'&&typeof root.setOrderStatus==='function')root.setOrderStatus('new');
          }).catch(error=>root.console?.warn?.('Owner tab could not open',error));
        }
      });
    });
    }
    buildTabs();
    app.append(nav);

    const drawerLogout=doc.createElement('button');
    drawerLogout.type='button';drawerLogout.className='bite-owner-drawer-logout';
    drawerLogout.textContent='Logout';
    drawerLogout.addEventListener('click',()=>{if(doc.body.dataset.role==='owner'&&typeof root.logout==='function')void root.logout()});
    side.append(drawerLogout);

    const history=[];
    let lastPage=currentPage();
    let pendingBack=false;
    let navigationScope=null;
    function sync(){
      const property=root.BiteHospitality?.prop?.();
      const nextScope=doc.body.dataset.role+'|'+(property?.id||'');
      if(navigationScope!==nextScope){
        navigationScope=nextScope;
        history.length=0;moreChildPage=null;moreEntryPage=null;moreRestored=false;pendingBack=false;
        lastPage=currentPage();
        if(moreOpen){closeMore();return;}
      }
      const page=currentPage();
      syncHomeIdentity();
      if(doc.body.dataset.role!=='owner'&&moreOpen)closeMore();
      if(doc.body.dataset.role!=='owner'){moreChildPage=null;moreEntryPage=null;moreRestored=false;}
      const state=navigationState(doc.body.dataset.role,page,moreOpen);
      const currentProperty=root.BiteHospitality?.prop();
      if(currentProperty&&state.visible){
        state.active=moreOpen?'more':activeTabs.some(t=>t.page===page)?page:'more';
        // Hybrid Hotel subpages belong to Hotel, not More; the route remains unchanged.
        if(!moreOpen&&['hybrid','hotel'].includes(currentProperty.business_type)&&
           ['rooms','hotel-register','reservations','guests','housekeeping','folios','room-service'].includes(page)&&
           activeTabs.some(t=>t.page==='rooms'))state.active='rooms';
      }
      nav.hidden=!state.visible;
      drawerLogout.hidden=!state.visible;
      back.hidden=!state.showBack;
      if(moreOpen&&pageTitle.textContent!=='More'){closeMore();return;}
      if(state.visible&&page!==lastPage){
        if(page==='overview')history.length=0;
        else if(!pendingBack)history.push(lastPage);
        lastPage=page;pendingBack=false;
      }
      nav.querySelectorAll('button[data-bite-page]').forEach(button=>{
        const active=button.dataset.bitePage===state.active;
        button.classList.toggle('active',active);
        if(active&&button.dataset.bitePage!=='more')button.setAttribute('aria-current','page');
        else button.removeAttribute('aria-current');
      });
      const more=nav.querySelector('[data-bite-page="more"]');
      if(more)more.setAttribute('aria-expanded',String(moreOpen));
    }
    back.addEventListener('click',()=>{
      if(doc.body.dataset.role!=='owner')return;
      if(moreOpen){
        const restore=moreRestored;
        closeMore();
        if(restore){
          moreRestored=false;moreChildPage=null;
          const target=moreEntryPage||'overview';moreEntryPage=null;
          history.length=0;pendingBack=true;
          if(typeof root.showPage==='function')void root.showPage(target);
        }
        return;
      }
      if(mobile()&&moreChildPage===currentPage()){
        openMore(true);
        return;
      }
      const property=root.BiteHospitality?.prop?.();
      const allowed=property?root.BiteHospitality?.routeList?.({role:'owner',property}):null;
      let target=history.pop()||'overview';
      while(Array.isArray(allowed)&&!allowed.includes(target)&&history.length)target=history.pop();
      if(Array.isArray(allowed)&&!allowed.includes(target))target='overview';
      pendingBack=true;
      if(typeof root.showPage==='function')void root.showPage(target);
    });
    // showPage updates the title after activating a section; this also catches
    // navigation from existing dashboard shortcuts and the full drawer.
    const titleObserver=new MutationObserver(sync);
    titleObserver.observe(pageTitle,{childList:true,characterData:true,subtree:true});
    const roleObserver=new MutationObserver(()=>{syncResponsive();sync()});
    roleObserver.observe(doc.body,{attributes:true,attributeFilter:['data-role']});
    const drawerObserver=new MutationObserver(sync);
    drawerObserver.observe(side,{attributes:true,attributeFilter:['class']});
    root.addEventListener?.('resize',syncResponsive);
    root.addEventListener?.('bite:capabilities',()=>{
      syncPropertySwitcher();
      syncHomeIdentity();
      const p=root.BiteHospitality?.prop();
      const allowed=p?root.BiteHospitality.routeList({role:'owner',property:p}):null;
      activeTabs=p?approvedHomeTabs(p,allowed):tabs;buildTabs();
      moreScreen.querySelectorAll('[data-owner-route]').forEach(b=>{
        b.hidden=!!allowed&&!allowed.includes(b.dataset.ownerRoute);
      });
      // Do not leave blank headings for disabled business modules.
      moreScreen.querySelectorAll('.bite-more-group').forEach(group=>{
        if(group.id==='biteOwnerPropertySwitchSection'||group.id==='bitePropertyMore')return;
        if(group.querySelector('.bite-more-grid'))group.hidden=![...group.querySelectorAll('[data-owner-route]')].some(b=>!b.hidden);
      });
      let extra=doc.getElementById('bitePropertyMore');
      if(extra)extra.remove();
      if(p){
        extra=doc.createElement('section');extra.id='bitePropertyMore';extra.className='bite-more-group';
        const heading=doc.createElement('h2');heading.textContent='Property operations';extra.append(heading);
        const grid=doc.createElement('div');grid.className='bite-more-grid';
        for(const [page,label,description,icon] of root.BiteHospitality.getMore()){
          if(activeTabs.some(t=>t.page===page)||moreScreen.querySelector('[data-owner-route="'+page+'"]'))continue;
          const b=doc.createElement('button');b.type='button';b.className='bite-more-item';b.dataset.ownerRoute=page;
          const glyph=doc.createElement('span');glyph.className='bite-more-item-icon';glyph.textContent=icon;glyph.setAttribute('aria-hidden','true');
          const copy=doc.createElement('span');copy.className='bite-more-item-copy';const strong=doc.createElement('strong');strong.textContent=label;const small=doc.createElement('small');small.textContent=description;copy.append(strong,small);
          b.append(glyph,copy);b.addEventListener('click',()=>{
            if(doc.body.dataset.role!=='owner'||!mobile())return;
            const actual=root.BiteHospitality?.prop?.();
            const scoped=actual?root.BiteHospitality?.routeList?.({role:'owner',property:actual}):null;
            if(Array.isArray(scoped)&&!scoped.includes(page))return;
            moreChildPage=page;closeMore();
            if(typeof root.showPage==='function')void root.showPage(page);
          });grid.append(b);
        }
        extra.append(grid);moreHead.after(extra);
      }
      sync();
    });
    doc.addEventListener('keydown',event=>{if(event.key==='Escape'&&moreOpen){event.preventDefault();closeMore()}});
    syncResponsive();sync();
    if(root.BiteHospitality?.prop())root.dispatchEvent(new Event('bite:capabilities'));
  }
  const api={tabs,sections,approvedHomeTabs,navigationState,init};
  if(typeof module!=='undefined'&&module.exports)module.exports=api;
  else {
    root.BiteOwnerMobileNavigation=api;
    if(typeof document!=='undefined'){
      if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',()=>init(document),{once:true});
      else init(document);
    }
  }
})(typeof window!=='undefined'?window:globalThis);
