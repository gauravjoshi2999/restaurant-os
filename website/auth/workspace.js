// Pages only. A route selects a sign-in form and storage namespace, never a grant.
// Membership, property capabilities, admin RPC and RLS remain authoritative.
const biteWorkspace = (() => {
  const params = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  const admin = params.get('bite_app') === 'admin';
  const path = '/restaurant-os/' + (admin ? '?bite_app=admin' : '');
  const role = admin ? 'admin' : 'owner';
  const type = fragment.get('type') || params.get('type');
  const invited = !admin && type === 'invite';
  const recovery = type === 'recovery' || params.has('token_hash') || params.has('code');
  const implicit = !!(fragment.get('access_token') && fragment.get('refresh_token'));
  const auth = {
    storageKey:'bite.web.' + role + '.v1',
    persistSession:true, autoRefreshToken:true,
    detectSessionInUrl: implicit && (invited || type === 'recovery')
  };
  const title = admin ? 'Admin sign in' : 'Owner & staff sign in';
  const subtitle = admin ? 'Use your authorised administrator account.' : 'Use the account linked to your restaurant or hotel.';
  const desk = id => document.getElementById(id);
  desk('authTitle').textContent=title;
  desk('authSubtitle').textContent=subtitle;
  desk('authSwitchLabel').hidden=true;
  desk('authSwitch').hidden=true;
  const help = desk('authScreen').querySelector('.auth-help');
  if (help) {
    help.textContent = admin ? 'Restricted to authorised Bite administrators.' : 'New to Bite? ';
    if (!admin) {
      const link = document.createElement('a');
      link.href='/join';
      link.textContent='Send a business enquiry';
      help.append(link);
    }
  }

  function callback() {
    if (location.origin !== 'https://biteos.pages.dev') throw Error('Use the live Bite website for password reset.');
    return location.origin + path;
  }
  function allows(a) {
    if (admin) return a.isPlatformAdmin === true && a.role === 'super_admin';
    return a.isPlatformAdmin === false && a.role === 'owner' && !a.needsProperty &&
      (!!a.property?.id || (!!a.restaurantId && a.memberships.some(m =>
        m.restaurant_id === a.restaurantId && m.role === 'owner')));
  }
  async function deny() {
    currentUser=null;
    access={isPlatformAdmin:false,role:null,memberships:[]};
    desk('mainApp').style.display='none';
    desk('authScreen').style.display='flex';
    desk('authSessionRetry').hidden=true;
    desk('authPassword').value='';
    let failed=false;
    try { const result=await sb.auth.signOut({scope:'local'}); failed=!!result?.error; }
    catch { failed=true; }
    setAuthMode(false);
    showAuthError(failed ? 'Access denied. Sign-out could not be confirmed. Reconnect and try again.' :
      admin ? 'Admin access is required. Please use an authorised account.' :
      'No owner or staff access for this account. Use your assigned business login.');
  }
  // A recovery link must establish its own session. An unrelated saved session
  // cannot be substituted for an invalid or expired password reset link.
  let recoverUser=null;
  function recovered(session) {
    if (!recovery || !session?.user?.id) return;
    recoverUser=session.user.id;
    history.replaceState(null,'',path);
    showRecoveryPanel();
  }
  async function handleRecovery() {
    if (!recovery) return false;
    if (implicit && type === 'recovery') {
      // Only the SDK PASSWORD_RECOVERY event can accept an implicit recovery.
      if (!recoverUser) {
        history.replaceState(null,'',path);
        setAuthMode(false);
        showAuthError('Waiting for a verified reset link. If it has expired, request a new one.');
      }
      return true;
    }
    history.replaceState(null,'',path);
    try {
      let result;
      if (params.get('token_hash')) {
        result=await sb.auth.verifyOtp({token_hash:params.get('token_hash'),type:'recovery'});
      } else if (params.get('code')) {
        result=await sb.auth.exchangeCodeForSession(params.get('code'));
      }
      if (!result?.data?.session?.user?.id || result.error) throw Error();
      recovered(result.data.session);
    } catch {
      setAuthMode(false);
      showAuthError('This reset link is invalid or expired. Please request a new one.');
    }
    return true;
  }
  return {admin,auth,title,subtitle,callback,allows,deny,path,invited,recovered,handleRecovery,
    canReset:user=>!!recoverUser && recoverUser===user?.id};
})();
