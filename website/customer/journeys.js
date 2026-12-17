// Web release only. The real customer app owns food, login, orders, cart and support.
(() => {
  'use strict';
  if (typeof BITE_DIRECT_MODE === 'undefined' || BITE_DIRECT_MODE || BITE_SANDBOX_CHECKOUT ||
      typeof sb === 'undefined' || !sb) return;
  const get = id => document.getElementById(id);
  const shell = get('bitePages'), top = get('bitePlaces'), foot = get('bitePublicFooter');
  const nativeMain = get('homeView').closest('main');
  const dialog = get('biteStayBooking'), slot = get('biteStaySlot');
  const entry = slot.querySelector('[data-open-stay-booking]');
  const bookingEnabled = dialog?.dataset.rollout === 'enabled' && entry && !entry.hidden && !entry.disabled;
  const all = [...shell.querySelectorAll('[data-page]')];
  const foodPath = '/restaurant-os/customer';
  const routes = new Map(all.map(el => [el.dataset.page, el]));
  const aliases = new Map([['#hotels','stays'],['#stays','stays'],['#food','food'],['#business','business'],
    ['#join','join'],['#about','about'],['#contact','contact'],['#help','help'],['#privacy','privacy'],['#map','site-map']]);
  const key = 'bite.public.auth.destination.v1';
  const pathOf = id => id === 'food' ? foodPath : '/' + id;
  const fields = get('biteJoinForm'), status = get('bpStatus');
  const submit = fields.querySelector('button[type=submit]');
  let page = 'food', changing = false, generation = 0, sent = false, pendingHelp = false;
  let signedInId = activeCustomerId, pendingId = null;
  let visit = 0;
  const visiblePage = () => {
    const params = new URLSearchParams(location.search);
    if ([...params.keys()].some(k=>!/^utm_(source|medium|campaign|term|content)$/.test(k)) ||
        (location.hash && (location.search || !aliases.has(location.hash)))) return 'food';
    if (aliases.has(location.hash)) return aliases.get(location.hash);
    const name = location.pathname.slice(1).replace(/\.html$/, '');
    return routes.has(name) ? name : 'food';
  };
  function protectedContext() {
    return document.body.dataset.guestStayOpen || new URLSearchParams(location.hash.slice(1)).has('stay') ||
      get('checkoutModal')?.classList.contains('show') || get('authModal')?.classList.contains('show') ||
      document.querySelector('dialog[open]:not(#biteStayBooking)');
  }
  const brand = document.querySelector('.customer-brand');
  brand.href = foodPath;
  brand.dataset.place = 'food';
  for (const item of foot.children) {
    if (item.tagName === 'DIV') get('bpDirectory').append(item.cloneNode(true));
  }
  const bottom = get('homeBottomNav');
  const foodButton = bottom.querySelector('[data-nav="home"]');
  foodButton.dataset.place = 'food';
  foodButton.innerHTML = '<strong aria-hidden="true">⌂</strong>Food';
  for (const [place, label, symbol] of [['stays','Stays','M3 19V5m0 10h18v4M6 11V8h5v3m2 0V8h4a4 4 0 014 4v3H3'],
    ['business','Business','M3 10l2-6h14l2 6M5 13v7h14v-7M3 10q3 5 6 0 3 5 6 0 3 5 6 0M10 20v-5h4v5']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.place = place;
    button.innerHTML = '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="'+symbol+'"/></svg>'+label;
    bottom.insertBefore(button, bottom.querySelector('[data-nav="orders"]'));
  }
  document.documentElement.classList.add('bite-web');
  top.hidden = false;
  if (bookingEnabled) {
    slot.append(dialog);
    get('biteStayOff').hidden = true;
  }

  function updateEnquiry() {
    get('bpSignIn').hidden = !!signedInId;
    fields.hidden = !signedInId || sent;
    get('bpAnother').hidden = !signedInId || !sent;
  }
  function resetEnquiry() {
    generation++;
    fields.reset();
    fields.querySelector('fieldset').disabled = false;
    for (const el of fields.querySelectorAll('input,textarea')) el.setCustomValidity('');
    status.textContent = '';
    submit.textContent = 'Send enquiry';
    pendingId = null;
    sent = false;
    updateEnquiry();
  }
  function rememberLogin() {
    try {
      if (['stays','join','business','contact','help'].includes(page)) {
        sessionStorage.setItem(key, JSON.stringify({page, at:Date.now(), help:pendingHelp}));
      } else sessionStorage.removeItem(key);
    } catch { /* No private inputs or account IDs go into browser storage. */ }
  }
  function recoverLogin() {
    let intent;
    try {
      intent = JSON.parse(sessionStorage.getItem(key));
      sessionStorage.removeItem(key);
    } catch { return; }
    if (!intent || !['stays','join','business','contact','help'].includes(intent.page) ||
        !Number.isFinite(intent.at) || Date.now() < intent.at || Date.now()-intent.at > 900000 ||
        location.pathname !== foodPath || !signedInId || page !== 'food' || protectedContext() ||
        ['payment_id','order_id','payment','stay','direct','type'].some(k=>BITE_DIRECT_PARAMS.has(k)) ||
        document.body.dataset.view === 'menu' || biteRestoringAuthReturn) return;
    navigate(intent.page, 'replaceState');
    if (intent.help === true) help();
  }
  function sessionChanged() {
    if (signedInId !== activeCustomerId) {
      const previous = signedInId;
      signedInId = activeCustomerId;
      resetEnquiry();
      if (previous) {
        get('customerSupportForm').reset();
        get('customerSupportError').textContent = '';
        biteSupportRetryTicket = null;
      }
      if (page === 'stays' && bookingEnabled) {
        if (previous) {
          dialog.dispatchEvent(new Event('bite-reset-stay'));
          if (dialog.open) dialog.close();
        }
        if (dialog.open) dialog.querySelector('[data-refresh-stay-history]').click();
        else {
          // SIGNED_OUT also closes the native dialog. Reopen only the public search.
          setTimeout(() => {
            if (page === 'stays' && !dialog.open && !protectedContext()) entry.click();
          },0);
        }
      }
    }
    if (signedInId && pendingHelp) {
      pendingHelp = false;
      const initiated = visit;
      setTimeout(() => { if (signedInId && initiated === visit) help(); }, 0);
    } else if (signedInId) recoverLogin();
  }
  function help() {
    if (!activeCustomerId) { pendingHelp = true; showAuth('login'); return; }
    pendingHelp = false;
    void openAccountView('support');
  }
  function paint(name, nativeView) {
    const extra = routes.has(name);
    page = name;
    document.body.dataset.place = name;
    if (!extra) document.body.dataset.place = 'food';
    nativeMain.hidden = extra;
    shell.hidden = !extra;
    foot.hidden = !extra && nativeView !== 'home';
    for (const el of all) el.hidden = el.dataset.page !== name;
    if (name !== 'stays' && dialog?.open) {
      dialog.dispatchEvent(new Event('bite-reset-stay'));
      dialog.close();
    }
    if (name === 'stays' && bookingEnabled && !dialog.open) {
      get('biteStayOff').hidden = true;
      entry.click();
      if (!dialog.open) get('biteStayOff').hidden = false;
    }
    const active = name === 'join' ? 'business' :
      (!extra && !['home','menu'].includes(nativeView) ? '' : name);
    for (const el of document.querySelectorAll('#bitePlaces [data-place],#homeBottomNav [data-place]')) {
      const on = el.dataset.place === active;
      el.classList.toggle('active', on);
      if (on) el.setAttribute('aria-current','page'); else el.removeAttribute('aria-current');
    }
    const title = extra ? routes.get(name).querySelector('h1').innerText.replace(/\s+/g,' ') : 'Food & restaurants';
    document.title = title + ' | Bite';
    const canonical = document.querySelector('link[rel=canonical]');
    canonical.href = new URL(pathOf(name), canonical.href).href;
    updateEnquiry();
  }
  function nativeViewChanged(view) {
    if (changing || view === 'website') return;
    if (page !== 'food') {
      pendingHelp = false;
      history.replaceState(null, '', foodPath);
    }
    paint('food',view);
  }
  function navigate(name, mode, focus = true) {
    if (name !== 'food' && !routes.has(name)) return;
    visit++;
    pendingHelp = false;
    if (mode && location.pathname+location.search+location.hash !== pathOf(name))
      history[mode](null, '', pathOf(name));
    changing = true;
    try {
      // Invalidate late account reads when the user moves to another tab.
      ++customerAccountViewSequence;
      const view = name === 'food' ? 'home' : 'website';
      showCustomerView(view);
      paint(name,view);
    } finally { changing = false; }
    if (focus) {
      const heading = routes.get(name)?.querySelector('h1') || get('homeView').querySelector('h1');
      if (heading) {heading.tabIndex = -1; heading.focus({preventScroll:true});}
      window.scrollTo(0,0);
    }
  }
  window.BiteWeb = {nativeViewChanged, sessionChanged, rememberLogin};
  document.addEventListener('click', event => {
    const link = event.target.closest('[data-place]:is(a,button)');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey ||
        event.shiftKey || event.altKey) return;
    if (protectedContext()) { event.preventDefault(); return; }
    event.preventDefault();
    event.stopPropagation();
    navigate(link.dataset.place,'pushState');
  },true);
  for (const link of shell.querySelectorAll('[data-bite-help]')) link.addEventListener('click',help);
  get('bpSignIn').querySelector('button').addEventListener('click',()=>showAuth('login'));
  get('bpAnother').addEventListener('click',resetEnquiry);
  window.addEventListener('popstate',()=>{
    if (!protectedContext()) navigate(visiblePage(), null);
  });
  // One deliberate signed-in submission. Use the native support writer and its
  // ownership-qualified receipt lookup, never a privileged key or an owner role.
  fields.addEventListener('input',e=>e.target.setCustomValidity(''));
  fields.addEventListener('submit', async event => {
    event.preventDefault();
    if (page !== 'join' || sent || fields.hidden || fields.querySelector('fieldset').disabled) return;
    if (biteSupportSubmitPending) { status.textContent = 'A support request is still being sent. Please wait.'; return; }
    const user = activeCustomerId;
    if (!user || user !== signedInId) { sessionChanged(); return; }
    const epoch = generation, start = visit;
    const current = () => signedInId === user && activeCustomerId === user && generation === epoch;
    for (const field of fields.querySelectorAll('input,textarea')) {
      field.value = field.value.trim();
      if (field.value.length < field.minLength) {
        field.setCustomValidity('Please enter at least '+field.minLength+' characters.');
        field.reportValidity();
        return;
      }
    }
    if (!fields.reportValidity()) return;
    const {businessName, businessType, city, question} = fields.elements;
    const subject = 'Partner enquiry · '+businessType.value+' · '+businessName.value;
    const message = ['Business: '+businessName.value,'Type: '+businessType.value,'City: '+city.value,'',question.value].join('\n');
    if (subject.length > 120 || message.length > 2000) { status.textContent = 'Please shorten your enquiry.'; return; }
    const signature = JSON.stringify([subject,message]);
    biteSupportSubmitPending = true;
    fields.querySelector('fieldset').disabled = true;
    submit.textContent = 'Sending…';
    status.textContent = '';
    try {
      const { data, error } = await sb.auth.getSession();
      if (!current() || start !== visit) return;
      if (error || data?.session?.user?.id !== user) {
        resetEnquiry();
        status.textContent = 'Session changed. Sign in again before sending.';
        return;
      }
      if (pendingId?.signature !== signature) pendingId = {signature, id:crypto.randomUUID()};
      await biteWriteOwnedSupport(pendingId.id, user, 'Other', null, subject, message);
      if (!current()) return;
      pendingId = null;
      fields.reset();
      sent = true;
      status.textContent = 'Enquiry sent. Read the reply in My support requests.';
      updateEnquiry();
      if (page === 'join') status.focus();
    } catch {
      if (current()) status.textContent = 'We couldn’t confirm delivery. Check My support requests before trying again.';
    } finally {
      biteSupportSubmitPending = false;
      if (current()) {fields.querySelector('fieldset').disabled = false; submit.textContent = 'Send enquiry';}
    }
  });
  const first = visiblePage();
  if (first !== 'food' && !protectedContext()) navigate(first, null, false);
  else paint('food', document.body.dataset.view || 'home');
  sessionChanged();
})();
