"""Assemble the Website First review candidate. Does not publish or change the source."""
import argparse
import base64
import hashlib
import re
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

WEB = Path(__file__).resolve().parents[1] / 'website/customer'
HOST = 'https://biteos.pages.dev'
CUSTOMER = '/restaurant-os/customer'
PUBLIC = ('stays', 'business', 'about', 'contact', 'help', 'privacy', 'site-map')
BASE = '566a46fbaddfadd3c2e3210b58b8b8101a7316e2'
CUSTOMER_HASH = 'ed2f911df1b0a7d0ee1940a1c3919e124dd07809b1d31b7f4646a1ae2ca47394'
STAY_HASH = 'e2f34ddad9a4de30e84f694ceb9cb5f8e12d767439ddf51bccb29dda77148115'


def sha(data):
    return hashlib.sha256(data).hexdigest()


def sri(data):
    return 'sha384-' + base64.b64encode(hashlib.sha384(data).digest()).decode()


def change(text, old, new, count=1):
    if text.count(old) != count:
        raise ValueError('Review changed integration point: ' + old[:55])
    return text.replace(old, new)


def native_support(html):
    # Both forms use one exact write + owner-checked retry path from the input.
    start = html.index('  let saved=false;', html.index('const requestId=biteSupportTicketId('))
    end = html.index('  if(activeCustomerId!==requestedUserId)return;', start)
    block = html[start:end]
    if block.count("sb.from('customer_support_tickets').insert(") != 1 or block.count('biteSupportFindExisting(') != 2:
        raise ValueError('Review support receipt handling')
    routine = ('async function biteWriteOwnedSupport(requestId,requestedUserId,category,orderId,subject,message){\n'
               '  if(!requestedUserId||requestedUserId!==activeCustomerId)throw Error("Session changed");\n'
               + block + '}\n')
    html = change(html, block, '  await biteWriteOwnedSupport(requestId,requestedUserId,category,orderId,subject,message);\n')
    marker = "$('customerSupportForm')?.addEventListener('submit',async e=>{"
    html = change(html, marker, routine + marker)
    # An admin using Customer should see only their own customer support history.
    listing = "sb.from('customer_support_tickets').select('id,category,subject,message,status,admin_response,created_at,updated_at')"
    return change(html, listing, listing + ".eq('customer_id',userId)")


def embedded_stays(text):
    # Non-modal rendering only. Preserve the upstream rollout check, selection,
    # validated booking, withdrawal, pre-arrival and private history code.
    text = change(text, '    dialog.showModal();', '    dialog.show();')
    text = change(text, "    dialog.close();\n    showAuth('login');", "    showAuth('login');")
    text = change(text, "        card.append(button('Request this room', () => {",
                  "        card.append(button('Request this room', () => {\n"
                  "          if (!activeCustomerId) return requestSignIn();")
    text = change(text, "      if (!data.session) return requestSignIn();",
                  "      if (!data.session || data.session.user.id !== activeCustomerId) return requestSignIn();")
    text = change(text, "    dialog.close();\n    void openAccountView('support');",
                  "    if (!activeCustomerId) return requestSignIn();\n    void openAccountView('support');")
    # Clean at close time. An old queued close event must not clear a newly opened search.
    text = change(text, "  dialog.addEventListener('close', () => {", "  function clearStayView() {")
    text = change(text, "  });\n  client.auth.onAuthStateChange((event) => {",
                  "  }\n  dialog.addEventListener('close', () => { if (!dialog.open) clearStayView(); });\n"
                  "  dialog.addEventListener('bite-reset-stay', () => {retryRequest=null;clearStayView();});\n"
                  "  client.auth.onAuthStateChange((event) => {")
    return text


def enhance(root):
    customer = root / 'restaurant-os/customer.html'
    controller = root / 'restaurant-os/__bite_release' / BASE / 'assets/customer-stay-booking.js'
    html = customer.read_bytes()
    js = controller.read_bytes()
    if sha(html) != CUSTOMER_HASH or sha(js) != STAY_HASH:
        raise ValueError('Unreviewed customer or stay input. Reconcile before packaging.')
    html = native_support(html.decode())
    assets = root / 'restaurant-os/assets'

    def asset(name, data):
        target = 'bite-web-' + sha(data)[:16] + '-' + name
        with (assets / target).open('xb') as f:
            f.write(data)
        return '/restaurant-os/assets/' + target, sri(data)

    css = (WEB / 'public.css').read_text()
    for image in ('lake.webp', 'hospitality.webp', 'feast.webp'):
        url, _ = asset(image, (WEB / image).read_bytes())
        css = change(css, '@@' + image + '@@', url)
    css_url, css_hash = asset('public.css', css.encode())
    app_url, app_hash = asset('journeys.js', (WEB / 'journeys.js').read_bytes())
    url, digest = asset('stay.js', embedded_stays(js.decode()).encode())
    original = f'./__bite_release/{BASE}/assets/customer-stay-booking.js?v=20261203-book-hotels1'
    html = change(html, f'src="{original}" integrity="{sri(js)}"', f'src="{url}" integrity="{digest}"')
    html = change(html, '</head>', f'<link rel="stylesheet" href="{css_url}" integrity="{css_hash}">\n</head>')
    html = change(html, '</body></html>', f'<script src="{app_url}" integrity="{app_hash}" data-bite-sri="1"></script>\n</body></html>')
    entry = re.search(r'<div class="bite-stay-entry">.*?</button></div>', html)[0]
    html = change(html, entry, '')
    html = change(html, '<button type="button" class="bite-stay-open" data-open-stay-booking hidden aria-haspopup="dialog" aria-controls="biteStayBooking">My hotel requests</button>', '')
    html = change(html, '<button type="button" data-close-stay-booking aria-label="Close hotel stays">Close</button>',
                  '<button type="button" data-close-stay-booking hidden>Close</button>')
    sections = change((WEB / 'sections.html').read_text(), '%%STAY_CONTROL%%', entry)
    html = change(html, '<main class="wrap content">', sections + '<main class="wrap content">')
    html = change(html, '<footer class="footer">', (WEB / 'footer.html').read_text() + '<footer class="footer">')
    html = change(html, 'href="contact.html"', 'href="/contact" data-place="contact"', 2)
    html = change(html, '<h2>Aaj kya khayenge?</h2>', '<h2>Explore by dish</h2>')
    html = change(html, 'Khane ka mood?<br><em>Take a Bite.</em>', 'Find your<br><em>next bite.</em>')
    html = change(html, 'Apne aas-paas ka swaad, apni pasand ka khana.<br>Discover local restaurants, all in one place.',
                  'Discover local restaurants and explore their menus.')
    html = change(html, 'Thali, pizza ya apna favourite restaurant...', 'Dish or restaurant')
    # Local route selection never grants access. Use the existing exact customer
    # callback and keep the QR flow untouched. Never add the enquiry to the URL.
    auth = "window.location.origin+window.location.pathname+(BITE_DIRECT_MODE?window.location.search:'')"
    html = change(html, auth, f"(BITE_DIRECT_MODE?window.location.origin+window.location.pathname+window.location.search:window.location.origin+'{CUSTOMER}')", 3)
    html = change(html, 'const {error}=await sb.auth.signInWithOAuth(',
                  'window.BiteWeb?.rememberLogin();\n  const {error}=await sb.auth.signInWithOAuth(')
    html = change(html, 'function showCustomerView(view){', 'function showCustomerView(view){window.BiteWeb?.nativeViewChanged(view);')
    html = change(html, 'function setCustomerSession(session){',
                  'function setCustomerSession(session){queueMicrotask(()=>window.BiteWeb?.sessionChanged());')
    titles = {
        'stays': ('Hotel stays in Rajsamand', 'Find rooms for your dates and track requests with participating hotels.'),
        'business': ('Bite for business', 'Explore restaurant billing, hotel rooms and the daily book.'),
        'join': ('Join Bite', 'Send a private business enquiry to the Bite team.'),
        'about': ('About Bite', 'Local dining and independent stays in Rajsamand.'),
        'contact': ('Contact Bite', 'Contact Bite Help and Support or enquire about joining.'),
        'help': ('Help centre', 'Help with menus, room requests and order status.'),
        'privacy': ('Privacy and data', 'How Bite handles enquiries and room requests.'),
        'site-map': ('Site map', 'Find Bite services and support.'),
    }
    # Each entry loads the same customer document. Only the public route differs.
    # Relative pinned assets and version checks always resolve in /restaurant-os/.
    alias = change(html, '<head>', '<head>\n<base href="/restaurant-os/">')
    customer.write_text(alias)
    for name in ('index', *titles):
        doc = alias
        if name != 'index':
            title, description = titles[name]
            doc = re.sub('<title>[^<]+</title>', f'<title>{title} | Bite</title>', doc, count=1)
            doc = re.sub(r'(<meta (?:name="description"|property="og:description") content=")[^"]+', r'\g<1>'+description, doc)
            doc = re.sub(r'(<meta property="og:title" content=")[^"]+', r'\g<1>'+title, doc)
            doc = change(doc, HOST + CUSTOMER + '"', HOST + '/' + name + '"', 2)
        with (root / (name + '.html')).open('x') as f:
            f.write(doc)


def build(source, output):
    source, output = source.resolve(), output.resolve()
    if output.exists() or source in output.parents or any(p.is_symlink() for p in source.rglob('*')):
        raise ValueError('Use an unpacked package and a fresh, separate destination')
    with TemporaryDirectory(dir=output.parent) as tmp:
        root = Path(tmp) / 'review'
        shutil.copytree(source, root)
        enhance(root)
        redirect = root / '_redirects'
        first, sep, rest = redirect.read_bytes().partition(b'\n')
        if first != b'/ /restaurant-os/customer 302' or not sep:
            raise ValueError('Review root redirect changes')
        redirect.write_bytes(rest)
        headers = root / '_headers'
        if not headers.read_text().startswith('/*\n  X-Robots-Tag: noindex, nofollow\n'):
            raise ValueError('Unexpected indexing policy')
        with headers.open('a') as f:
            for name in ('', *PUBLIC):
                f.write(f'\n{HOST}/{name}\n  ! X-Robots-Tag\n')
        robots = root / 'robots.txt'
        robots.write_text(change(robots.read_text(), 'Allow: /$\n',
                                 'Allow: /$\n'+''.join(f'Allow: /{k}$\n' for k in PUBLIC)))
        sitemap = root / 'sitemap.xml'
        sitemap.write_text(change(sitemap.read_text(), '</urlset>',
                                  ''.join(f'  <url><loc>{HOST}/{k}</loc></url>\n' for k in PUBLIC)+'</urlset>'))
        contact = root / 'restaurant-os/contact.html'
        contact.write_text(change(contact.read_text(), 'href="./index.html"', 'href="/restaurant-os/customer"'))
        root.rename(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    build(args.source, args.output)
