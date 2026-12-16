// Included inline only in the verified Pages build, before the auth SDK reads the URL.
// This record is a navigation hint. It never establishes a session or pays an order.
const bitePagesCustomerRedirect = (() => {
  const origin = "__BITE_PAGES_ORIGIN__";
  const path = '/restaurant-os/customer';
  const key = 'bite_pages_direct_return_v1';
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  const here = location.origin === origin && [path, path + '.html'].includes(location.pathname);

  function restore() {
    const raw = sessionStorage.getItem(key);
    if (!raw) return;
    sessionStorage.removeItem(key);
    const {id, at, flow} = JSON.parse(raw);
    const age = Date.now() - at;
    if (typeof id !== 'string' || !uuid.test(id) || !Number.isFinite(at) || age < 0 || age > 1800000) return;
    if (!['google', 'signup', 'recovery'].includes(flow)) return;

    // Never override an explicit destination, a payment return or a room link.
    const query = new URLSearchParams(location.search);
    const hash = new URLSearchParams(location.hash.slice(1));
    const code = !location.hash && query.size === 1 && query.get('code');
    const implicit = !location.search && !hash.has('room') &&
      ((hash.get('access_token') && hash.get('refresh_token')) || hash.get('error'));
    if (!code && !implicit) return;
    const type = hash.get('type');
    if (type && type !== (flow === 'google' ? 'social' : flow)) return;

    // Preserve SDK input verbatim. Replace the current entry without making a request.
    const suffix = location.search ? location.search + '&' : '?';
    history.replaceState(history.state, '', path + suffix + 'direct=1&restaurant=' + id + location.hash);
  }

  if (here) {
    try { restore(); } catch { /* Missing or corrupt tab state must not prevent SDK startup. */ }
  }

  return function redirect(flow) {
    if (!here || BITE_SANDBOX_CHECKOUT || (BITE_DIRECT_MODE && !BITE_DIRECT_RESTAURANT_ID)) {
      throw new Error('Customer login requires the configured Pages storefront');
    }
    try {
      sessionStorage.removeItem(key);
      if (BITE_DIRECT_MODE) {
        sessionStorage.setItem(key, JSON.stringify({id: BITE_DIRECT_RESTAURANT_ID, at: Date.now(), flow}));
      }
    } catch { /* Storage may be disabled. The fixed callback still works without a menu hint. */ }
    return origin + path;
  };
})();
