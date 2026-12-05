/* Bite WebView deployment freshness check. No automatic reload while users work. */
(function () {
  const scope = new URLSearchParams(location.search).get('bite_app');
  if (scope !== 'partner' && scope !== 'admin') return;
  const built = document.querySelector('meta[name="bite-deploy-sha"]')?.content;
  const hasStamp = Boolean(built && /^[a-f0-9]{40}$/.test(built));
  let latestSeen = hasStamp ? built : '';
  let dismissed = '';
  let checking = false;
  async function check() {
    if (checking || document.hidden) return;
    checking = true;
    let deadline;
    try {
      const controller = typeof AbortController === 'function' ? new AbortController() : null;
      // Bound the whole request, including reading the response body. Even a
      // WebView which ignores abort must release the check for the next retry.
      const data = await Promise.race([
        (async () => {
          const options = {cache:'no-store'};
          if (controller) options.signal = controller.signal;
          const response = await fetch('./bite-deploy-version.json?t=' + Date.now(), options);
          return response.ok ? await response.json() : null;
        })(),
        new Promise(resolve => {
          deadline = setTimeout(() => {
            resolve(null);
            try { controller?.abort(); } catch (_) {}
          }, 8000);
        })
      ]);
      if (document.hidden) return;
      if (typeof data?.sha !== 'string' || !/^[a-f0-9]{40}$/.test(data.sha)) return;
      latestSeen = data.sha;
      if (!hasStamp) return;
      const existing = document.getElementById('bite-refresh-notice');
      if (data.sha === built) { dismissed = ''; existing?.remove(); return; }
      if (data.sha === dismissed) { existing?.remove(); return; }
      if (existing) return;
      const notice = document.createElement('div');
      notice.id = 'bite-refresh-notice';
      notice.setAttribute('role','status');
      notice.style.cssText = 'position:fixed;bottom:12px;left:12px;right:12px;z-index:2147483647;padding:13px;background:#17253c;color:#fff;border-radius:12px;box-shadow:0 5px 22px #0004;font:14px system-ui;display:flex;gap:10px;align-items:center;flex-wrap:wrap';
      const message = document.createElement('span');
      message.textContent = 'Bite ka naya website update taiyar hai. Apna kaam save karke refresh karein.';
      message.style.flex = '1 1 180px';
      const refresh = document.createElement('button');
      refresh.type = 'button';
      refresh.textContent = 'Refresh';
      refresh.style.cssText = 'background:#e63842;color:white;border:0;border-radius:8px;padding:10px 14px;font-weight:700';
      refresh.onclick = function () { if (latestSeen === built || document.getElementById('bite-refresh-notice') !== notice) return; const url = new URL(location.href); url.searchParams.set('bite_web_refresh', latestSeen.slice(0, 12)); location.replace(url.href); };
      const later = document.createElement('button');
      later.type = 'button';
      later.textContent = 'Baad mein';
      later.style.cssText = 'background:transparent;color:white;border:1px solid #fff8;border-radius:8px;padding:9px';
      later.onclick = function () { if (document.getElementById('bite-refresh-notice') !== notice) return; dismissed = latestSeen; notice.remove(); };
      notice.append(message, refresh, later);
      document.body.appendChild(notice);
    } catch (_) { /* offline: keep the current page usable */ }
    finally { clearTimeout(deadline); checking = false; }
  }
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
  window.addEventListener('focus', check);
  window.addEventListener('online', check);
  // Recheck when returning to the app, and periodically while it stays open.
  window.addEventListener('pageshow', check);
  setInterval(check, 120000);
  setTimeout(check, 5000);
})();
