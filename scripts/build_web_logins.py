"""Apply web-only login boundaries to the exact deployed Website First package."""
from pathlib import Path
import base64
import hashlib
import re
import sys
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED

AUTH = Path(__file__).resolve().parents[1] / 'website/auth'
SOURCE = '1002cf403bd02be1bd415d15e1517b3577d09cdc393bc382189a2c3eea55b211'
PAGES = ['index', 'restaurant-os/customer', 'stays', 'business', 'join', 'about',
         'contact', 'help', 'privacy', 'site-map']
DESK = 'restaurant-os/index.html'


def replace(s, old, new, count=1):
    if s.count(old) != count:
        raise ValueError('Unexpected build input near '+old[:48])
    return s.replace(old, new)


def customer(s):
    client = 'const sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY);'
    s = replace(s, client, (AUTH/'customer-return.js').read_text() + """
const sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{
 auth:{storageKey:'bite.web.customer.v1',persistSession:true,autoRefreshToken:true,
       detectSessionInUrl:location.pathname==='/restaurant-os/customer'}
});""")
    before = "(BITE_DIRECT_MODE?window.location.origin+window.location.pathname+window.location.search:window.location.origin+'/restaurant-os/customer')"
    for prefix, flow in [('const redirectTo=', 'google'), ('resetPasswordForEmail(email,{redirectTo:', 'recovery'), ('emailRedirectTo:', 'signup')]:
        s = replace(s, prefix+before, prefix+"bitePagesCustomerRedirect('"+flow+"')")
    s = replace(s, 'sb.auth.signOut()', "sb.auth.signOut({scope:'local'})", 2)
    return s


def workspace(s):
    s = replace(s, 'const sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:true}});',
                (AUTH/'workspace.js').read_text() + '\nconst sb=window.supabase.createClient(SUPABASE_URL,SUPABASE_KEY,{auth:biteWorkspace.auth});')
    s = replace(s, '<div class="auth-actions">', '<div class="auth-actions" hidden>')
    s = replace(s, '</head>', '<style>#authScreen .auth-actions[hidden]{display:none!important}</style>\n</head>')
    s = replace(s, "document.getElementById('authSwitch').addEventListener('click',()=>setAuthMode(!isSignup));", '')
    s = replace(s, "function setAuthMode(signup){isSignup=signup;", "function setAuthMode(){const signup=false;isSignup=false;")
    s = replace(s, "signup?'Create your account':'Login to your account'",'biteWorkspace.title')
    s = replace(s, "signup?'Create a secure account for your workspace.':'Mobile number ya email se login karein.'",'biteWorkspace.subtitle')
    # Only the customer application handles public registration. Keep the
    # existing password/mobile and invited-user flows on the protected entry.
    part = s[s.index('let result;if(isSignup){result=await sb.auth.signUp('):s.index("if(identifier.includes('@'))result=await sb.auth.signInWithPassword")]
    if len(part)>650 or not part.endswith('}else{'):
        raise ValueError('Unexpected signup path')
    s = replace(s, part, 'let result;{')
    s = replace(s, 'const redirectTo=location.origin+location.pathname;', 'const redirectTo=biteWorkspace.callback();')
    s = replace(s, "if(!verifiedSession.data?.session?.user){status.textContent=", "if(!biteWorkspace.canReset(verifiedSession.data?.session?.user)){status.textContent=")
    s = replace(s, "history.replaceState(null,'',location.pathname);await sb.auth.signOut();", "history.replaceState(null,'',biteWorkspace.path);await sb.auth.signOut();")
    s = replace(s, "sb.auth.onAuthStateChange((event)=>{if(event==='PASSWORD_RECOVERY')showRecoveryPanel()});", """
sb.auth.onAuthStateChange((event,session)=>{
 if(event==='PASSWORD_RECOVERY')biteWorkspace.recovered(session);
 if(currentUser && session?.user?.id && currentUser.id!==session.user.id){
   document.body.classList.add('bite-session-check');
   document.getElementById('mainApp').style.display='none';
   currentUser=null;
   location.reload();
 }
});""")
    marker = 'try{await loadAccessContext();if(currentUser!==user)return;'
    s = replace(s, marker, """try{
 const verified=await sb.auth.getUser();
 if(currentUser!==user)return;
 if(verified.error)throw Error('Account verification unavailable. Please reconnect.');
 if(!verified.data?.user?.id||verified.data.user.id!==user.id)return await biteWorkspace.deny();
 currentUser=user=verified.data.user;
 await loadAccessContext();
 if(currentUser!==user)return;
 if(!biteWorkspace.allows(access))return await biteWorkspace.deny();
 """)
    s = replace(s, 'if(access.isPlatformAdmin){access.role=',
                'if(access.isPlatformAdmin!==biteWorkspace.admin){access.role=null;access.restaurantId=null;return}\n if(access.isPlatformAdmin){access.role=')
    s = replace(s, "else if(access.memberships.length===0){access.role='owner';access.restaurantId=null;access.needsProperty=true}",
                "else if(access.memberships.length===0){access.role=null;access.restaurantId=null;return}")
    s = replace(s, "bootAuthType=new URLSearchParams(window.location.hash.slice(1)).get('type')||new URLSearchParams(window.location.search).get('type')",
                "bootAuthType=biteWorkspace.invited?'invite':null")
    s = replace(s, 'orderAlertsEnabled=false;await sb.auth.signOut();currentUser=null;',
                "orderAlertsEnabled=false;const exit=await sb.auth.signOut({scope:'local'});if(exit?.error){alert('Sign out could not be confirmed. Please reconnect and try again.');return}currentUser=null;")
    old = s[s.index("if(location.hash.includes('type=recovery')||location.search.includes('type=recovery')"):s.index('else if(session?.user)await activateSession(session.user);')]
    if 'verifyOtp(' not in old or 'exchangeCodeForSession' not in old or len(old)>2400:
        raise ValueError('Unexpected recovery path')
    s = replace(s, old, 'if(await biteWorkspace.handleRecovery())return;')
    return s


def landing():
    html = (AUTH/'return.html').read_text()
    for tag in ('script','style'):
        code, = re.findall('<'+tag+'>(.*?)</'+tag+'>',html,re.S)
        digest = base64.b64encode(hashlib.sha256(code.encode()).digest()).decode()
        html = replace(html, '%%'+tag.upper()+'%%','sha256-'+digest)
    return html.encode()


def build(source, output):
    if hashlib.sha256(source.read_bytes()).hexdigest()!=SOURCE:
        raise ValueError('Expected the signed-off Website First 496 package')
    with ZipFile(source) as z:
        files = {name:z.read(name) for name in z.namelist()}
    if len(files)!=699 or 'auth-return.html' in files:
        raise ValueError('Unexpected entry list')
    for route in PAGES:
        key = route+'.html'
        files[key] = customer(files[key].decode()).encode()
    files[DESK] = workspace(files[DESK].decode()).encode()
    files['auth-return.html'] = landing()
    with ZipFile(output,'x') as z:
        for name in sorted(files):
            info = ZipInfo(name,date_time=(2026,12,17,0,0,0))
            info.external_attr=0o100644<<16
            z.writestr(info,files[name],compress_type=ZIP_DEFLATED,compresslevel=9)
    print(len(files),hashlib.sha256(output.read_bytes()).hexdigest())


if __name__=='__main__':
    build(*map(Path,sys.argv[1:]))
