(function () {
  'use strict';

  const dialog = document.getElementById('biteStayBooking');
  const client = sb;
  if (!dialog) return;

  const searchForm = dialog.querySelector('[data-stay-search]');
  const requestForm = dialog.querySelector('[data-stay-request]');
  const results = dialog.querySelector('[data-stay-results]');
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
    const { data } = await client.auth.getSession();
    if (version !== historyVersion || !dialog.open) return;
    if (!data.session) {
      history.append(button('Sign in to see your requests', requestSignIn));
      return;
    }
    try {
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
        history.append(card);
      }
    } catch {
      if (version === historyVersion && dialog.open) history.append(element('p', 'Could not load your requests. Try Refresh.'));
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

  searchForm.addEventListener('input', event => {
    if (event.target.name === 'arrival') updateDeparture();
    searchVersion++;
    clearSelection();
    results.replaceChildren();
    setStatus('');
  });

  searchForm.addEventListener('submit', async event => {
    event.preventDefault();
    const version = ++searchVersion;
    clearSelection();
    results.replaceChildren();
    setStatus('Checking availability…');
    const fields = new FormData(searchForm);
    const query = {
      p_arrival: fields.get('arrival'), p_departure: fields.get('departure'),
      p_adults: Number(fields.get('adults')), p_children: Number(fields.get('children'))
    };
    try {
      const offers = await rpc('bite_public_stay_availability', query);
      if (version !== searchVersion || !dialog.open) return;
      setStatus(offers.length ? '' : 'No rooms are available for these dates and guest counts.');
      for (const offer of offers) {
        const card = element('article', '');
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
      await rpc('bite_customer_stay_request', { ...args, p_request: retryRequest.id });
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

  document.querySelectorAll('[data-open-stay-booking]').forEach(control => control.addEventListener('click', () => {
    searchForm.elements.arrival.min = indianDate();
    searchForm.elements.arrival.max = indianDate(365);
    if (searchForm.elements.arrival.value < indianDate()) searchForm.elements.arrival.value = indianDate();
    updateDeparture();
    dialog.showModal();
    window.syncBiteBodyLock?.();
    void refreshHistory();
  }));
  dialog.querySelector('[data-close-stay-booking]').addEventListener('click', () => dialog.close());
  dialog.querySelector('[data-refresh-stay-history]').addEventListener('click', refreshHistory);
  dialog.addEventListener('close', () => {
    searchVersion++;
    historyVersion++;
    clearSelection();
    history.replaceChildren();
    results.replaceChildren();
    setStatus('');
    window.syncBiteBodyLock?.();
  });
  client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') {
      retryRequest = null;
      if (dialog.open) dialog.close();
    }
  });
})();
