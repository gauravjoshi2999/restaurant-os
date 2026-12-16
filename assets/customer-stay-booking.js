(function () {
  'use strict';

  const dialog = document.getElementById('biteStayBooking');
  if (dialog?.dataset.rollout !== 'enabled' || typeof dialog.showModal !== 'function' || typeof sb === 'undefined' || !sb) return;
  const client = sb;
  const params=new URLSearchParams(window.location.search);
  const targetParam=params.get('direct')==='1'?null:params.get('stay_property');
  const targetProperty=typeof targetParam==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(targetParam)?targetParam.toLowerCase():null;

  const searchForm = dialog.querySelector('[data-stay-search]');
  const requestForm = dialog.querySelector('[data-stay-request]');
  const results = dialog.querySelector('[data-stay-results]');
  const destination = dialog.querySelector('[name="stayDestination"]');
  const destinationField = dialog.querySelector('[data-stay-filter]');
  const noMatch = dialog.querySelector('[data-stay-filter-empty]');
  const history = dialog.querySelector('[data-stay-history]');
  const status = dialog.querySelector('[data-stay-status]');
  const selection = dialog.querySelector('[data-stay-selection]');
  const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR' });
  const dateLabel = new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  const labels = { pending: 'Awaiting hotel confirmation', confirmed: 'Confirmed', declined: 'Declined by hotel', withdrawn: 'Withdrawn', cancelled: 'Cancelled' };
  const day = 86400000;
  let searchVersion = 0;
  let historyVersion = 0;
  let selected;
  let retryRequest;

  function indianDate(offset = 0) {
    return new Date(Date.now() + 19800000 + offset * day).toISOString().slice(0, 10);
  }

  function element(tag, content) {
    const item = document.createElement(tag);
    item.textContent = content;
    return item;
  }

  function button(label, action) {
    const item = element('button', label);
    item.type = 'button';
    item.addEventListener('click', action);
    return item;
  }

  function dates(a, z) {
    return dateLabel.format(new Date(a)) + ' to ' + dateLabel.format(new Date(z));
  }

  function setStatus(message) {
    status.textContent = message;
  }

  async function rpc(name, args) {
    const { data, error } = await client.rpc(name, args);
    if (error) throw error;
    return data;
  }

  function clearSelection() {
    selected = null;
    requestForm.hidden = true;
    requestForm.reset();
  }

  function requestSignIn() {
    dialog.close();
    showAuth('login');
  }

  async function refreshHistory() {
    const version = ++historyVersion;
    history.replaceChildren();
    try {
      const { data, error } = await client.auth.getSession();
      if (error) throw error;
      if (version !== historyVersion || !dialog.open) return;
      if (!data.session) {
        history.append(button('Sign in to see your requests', requestSignIn));
        return;
      }
      const items = await rpc('bite_customer_stay_requests');
      if (version !== historyVersion || !dialog.open) return;
      if (!items.length) history.append(element('p', 'No hotel booking requests yet.'));
      for (const item of items) {
        const card = element('article', '');
        card.append(
          element('strong', item.name + ' · ' + item.room_type),
          element('p', dates(item.arrival, item.departure)),
          element('p', labels[item.status] || item.status)
        );
        if (item.confirmed_total != null) card.append(element('p', 'Confirmed total ' + money.format(item.confirmed_total)));
        if (item.status === 'pending') card.append(button('Withdraw request', async event => {
          const control = event.currentTarget;
          control.disabled = true;
          try {
            await rpc('bite_customer_withdraw_stay_request', { p_id: item.id });
            if (dialog.open && version === historyVersion) {
              setStatus('Request withdrawn.');
              await refreshHistory();
            }
          } catch {
            if (dialog.open && version === historyVersion) setStatus('Could not withdraw this request. Refresh and check its status.');
            control.disabled = false;
          }
        }));
        if (item.status === 'confirmed' && item.arrival >= indianDate()) {
          card.append(button('Send masked ID before arrival', () => openIdentityForm(item, card, version)));
        }
        history.append(card);
      }
    } catch {
      if (version === historyVersion && dialog.open) history.append(element('p', 'Could not load your requests. Try Refresh.'));
    }
  }


  async function prepareIdentity(photo) {
    if (!photo?.size || photo.size > 24 * 1024 * 1024 || !['image/jpeg', 'image/png'].includes(photo.type)) {
      throw Error('Choose a JPEG or PNG photo up to 24 MB.');
    }
    const header = new Uint8Array(await photo.slice(0, 8).arrayBuffer());
    const expected = photo.type === 'image/jpeg' ? [255, 216, 255] : [137, 80, 78, 71, 13, 10, 26, 10];
    if (!expected.every((n, i) => header[i] === n)) throw Error('Choose a valid JPEG or PNG photo.');
    const image = await createImageBitmap(photo);
    try {
      if (image.width * image.height > 50000000) throw Error('Choose a lower-resolution ID photo.');
      const scale = Math.min(1, 2200 / Math.max(image.width, image.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(scale * image.width));
      canvas.height = Math.max(1, Math.round(scale * image.height));
      const context = canvas.getContext('2d');
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const output = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.87));
      if (!output?.size || output.size > 4194304) throw Error('The prepared photo is too large. Choose a smaller copy.');
      return output;
    } finally {
      image.close();
    }
  }

  async function identityCommand(id, action, options = {}) {
    return rpc('bite_customer_prearrival_identity', { p_request: id, p_action: action, ...options });
  }

  async function openIdentityForm(item, card, version) {
    if (card.querySelector('form')) return;
    const form = element('form', '');
    card.append(form);
    form.append(element('p', 'Checking photo status…'));
    const current = () => dialog.open && version === historyVersion && form.isConnected;
    try {
      const uploaded = await identityCommand(item.id, 'status');
      if (!current()) return;
      const requested = ['front', 'back'].filter(side => !uploaded.some(x => x.side === side && x.submitted));
      form.replaceChildren();
      if (!requested.length) {
        form.append(element('p', 'Both photos submitted. Reception will review them at check-in.'));
        return;
      }
      form.append(element('p', 'Upload only masked copies of your own ID. Cover unnecessary numbers before taking the photos.'));
      for (const side of requested) {
        const label = element('label', side === 'front' ? 'ID front' : 'ID back');
        const input = element('input', '');
        Object.assign(input, { name: side, type: 'file', accept: 'image/jpeg,image/png', required: true });
        label.append(input);
        form.append(label);
      }
      const consent = element('label', 'I agree to share these masked copies with the hotel for check-in.');
      const checkbox = element('input', '');
      Object.assign(checkbox, { name: 'consent', type: 'checkbox', required: true });
      consent.prepend(checkbox);
      const submit = element('button', 'Submit ID photos');
      submit.type = 'submit';
      const progress = element('p', '');
      progress.setAttribute('role', 'status');
      form.append(consent, submit, progress);
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (submit.disabled || !checkbox.checked) return;
        submit.disabled = true;
        progress.textContent = 'Submitting photos…';
        try {
          for (const side of requested) {
            const photo = await prepareIdentity(form.elements[side].files[0]);
            if (!current()) return;
            const target = await identityCommand(item.id, 'begin', {
              p_side: side, p_mime: photo.type, p_bytes: photo.size, p_consent: true
            });
            if (!current()) return;
            if (target.submitted) continue;
            const upload = await client.storage.from('bite-guest-documents').upload(target.object_path, photo, {
              contentType: photo.type, cacheControl: '0', upsert: false
            });
            if (upload.error && !/already exists|duplicate/i.test(upload.error.message || '')) throw upload.error;
            if (!current()) return;
            await identityCommand(item.id, 'finish', { p_side: side });
          }
          if (current()) form.replaceChildren(element('p', 'Both photos submitted. Reception will review them at check-in.'));
        } catch (error) {
          if (current()) progress.textContent = error.message || 'The photo could not be submitted. Retry or bring your ID to reception.';
        } finally {
          submit.disabled = false;
        }
      });
    } catch {
      if (current()) form.replaceChildren(element('p', 'Online ID upload is unavailable for this booking. Bring your ID to reception.'));
    }
  }

  function updateDeparture() {
    const arrival = searchForm.elements.arrival.value;
    if (!arrival) return;
    const minimum = new Date(Date.parse(arrival) + day).toISOString().slice(0, 10);
    const maximum = new Date(Date.parse(arrival) + 30 * day).toISOString().slice(0, 10);
    const departure = searchForm.elements.departure;
    departure.min = minimum;
    departure.max = maximum;
    if (!departure.value || departure.value < minimum || departure.value > maximum) departure.value = minimum;
  }

  function resetResults() {
    results.replaceChildren();
    destination.value = '';
    destinationField.hidden = true;
    noMatch.hidden = true;
  }

  destination.addEventListener('input', () => {
    clearSelection();
    const term = destination.value.trim().toLocaleLowerCase();
    let count = 0;
    for (const card of results.children) {
      card.hidden = !card.dataset.location.includes(term);
      if (!card.hidden) count++;
    }
    noMatch.hidden = count > 0;
  });

  searchForm.addEventListener('input', event => {
    if (event.target.name === 'arrival') updateDeparture();
    searchVersion++;
    clearSelection();
    resetResults();
    setStatus('');
  });

  searchForm.addEventListener('submit', async event => {
    event.preventDefault();
    const version = ++searchVersion;
    clearSelection();
    resetResults();
    setStatus('Checking availability…');
    const fields = new FormData(searchForm);
    const query = {
      p_arrival: fields.get('arrival'), p_departure: fields.get('departure'),
      p_adults: Number(fields.get('adults')), p_children: Number(fields.get('children'))
    };
    try {
      if(targetParam!==null&&!targetProperty){setStatus('Invalid hotel link. Open Book Hotels from the BITE home page.');return;}
      const offers = await rpc(targetProperty?'bite_public_target_stay_offers_v1':'bite_public_stay_availability',targetProperty?{...query,p_property:targetProperty}:query);
      if(!Array.isArray(offers)||(targetProperty&&offers.some(o=>o.property_id!==targetProperty)))throw Error('Hotel offer scope unavailable.');
      if (version !== searchVersion || !dialog.open) return;
      setStatus(offers.length ? '' : 'No rooms are available for these dates and guest counts.');
      destinationField.hidden = !offers.length;
      for (const offer of offers) {
        const card = element('article', '');
        card.dataset.location = [offer.name, offer.address].filter(Boolean).join(' ').toLocaleLowerCase();
        card.append(
          element('strong', offer.name + ' · ' + offer.room_type),
          element('p', money.format(offer.nightly_rate) + ' per night, plus GST if applicable')
        );
        if (offer.address) card.append(element('p', offer.address));
        card.append(button('Request this room', () => {
          if (requestForm.querySelector('[type="submit"]').disabled) return;
          selected = { ...query, p_property: offer.property_id, p_room_type: offer.room_type, p_nightly_rate: offer.nightly_rate };
          const nights = (Date.parse(query.p_departure) - Date.parse(query.p_arrival)) / day;
          selection.textContent = offer.name + ' · ' + offer.room_type + ' · ' + dates(query.p_arrival, query.p_departure)
            + ' · ' + money.format(nights * offer.nightly_rate) + ' room rent';
          requestForm.hidden = false;
          requestForm.elements.guestName.focus();
        }));
        results.append(card);
      }
    } catch {
      if (version === searchVersion && dialog.open) setStatus('Could not check rooms. Try again in a moment.');
    }
  });

  requestForm.addEventListener('submit', async event => {
    event.preventDefault();
    if (!selected) return;
    const version = searchVersion;
    const submit = requestForm.querySelector('[type="submit"]');
    if (submit.disabled) return;
    const form = new FormData(requestForm);
    const args = { ...selected, p_guest_name: form.get('guestName'), p_phone: form.get('phone') };
    submit.disabled = true;
    try {
      const { data } = await client.auth.getSession();
      if (version !== searchVersion || !dialog.open) return;
      if (!data.session) return requestSignIn();
      const fingerprint = JSON.stringify([data.session.user.id, args]);
      if (retryRequest?.fingerprint !== fingerprint) retryRequest = { fingerprint, id: crypto.randomUUID() };
      const receipt = await rpc('bite_customer_stay_request', { ...args, p_request: retryRequest.id });
      if (typeof receipt !== 'string' || !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(receipt)) {
        throw Error('Booking request receipt missing.');
      }
      retryRequest = null;
      if (version !== searchVersion || !dialog.open) return;
      clearSelection();
      setStatus('Request sent. Check My hotel requests for the hotel’s decision.');
      await refreshHistory();
    } catch (error) {
      if (version !== searchVersion || !dialog.open) return;
      const knownMessage = ['22023', '40001'].includes(error.code) ? error.message : '';
      setStatus(knownMessage || 'Could not send your request. Check My hotel requests or try again.');
    } finally {
      submit.disabled = false;
    }
  });

  function openBooking() {
    searchForm.elements.arrival.min = indianDate();
    searchForm.elements.arrival.max = indianDate(365);
    if (searchForm.elements.arrival.value < indianDate()) searchForm.elements.arrival.value = indianDate();
    updateDeparture();
    if(!dialog.open)dialog.showModal();
    if(targetProperty)setStatus('Showing this hotel only. Choose dates and guest counts.');
    window.syncBiteBodyLock?.();
    void refreshHistory();
  }
  dialog.querySelector('[data-stay-support]').addEventListener('click', () => {
    dialog.close();
    void openAccountView('support');
  });
  dialog.querySelector('[data-close-stay-booking]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-refresh-stay-history]').addEventListener('click', refreshHistory);
  dialog.addEventListener('close', () => {
    searchVersion++;
    historyVersion++;
    clearSelection();
    history.replaceChildren();
    resetResults();
    setStatus('');
    window.syncBiteBodyLock?.();
  });
  client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      retryRequest = null;
      if (dialog.open) dialog.close();
    }
  });
  for (const control of document.querySelectorAll('[data-open-stay-booking]')) {
    control.addEventListener('click', openBooking);
    control.hidden = false;
  }
  if(targetProperty)openBooking();
})();
