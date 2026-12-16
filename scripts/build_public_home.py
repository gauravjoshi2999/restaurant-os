"""Build a separate Pages preview from the Website First SEO package. Never deploy."""
import argparse
import base64
import hashlib
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

HOST = "https://biteos.pages.dev"
CUSTOMER = "/restaurant-os/customer"
CSS = """
*{box-sizing:border-box}
:root{--ink:#310e36;--fire:#aa380b;--line:#eadfd7;--paper:#fff9ef}
body{margin:0;color:var(--ink);font:16px/1.55 Arial,sans-serif}
a{color:inherit;text-decoration:none;font-weight:700}
a:hover{text-decoration:underline;text-underline-offset:4px}
:focus-visible{outline:3px solid #007e85;outline-offset:4px}
.skip{position:absolute;top:-200px;left:12px;padding:12px;background:white;z-index:3}
.skip:focus{top:12px}
header,main,footer{width:min(1160px,92%);margin:auto}
header,nav,footer,.actions,.feature,.band{display:flex;align-items:center;gap:22px}
header,footer,.band{justify-content:space-between}
header{padding:15px 0}
header img{width:104px;display:block}
nav a,footer a{font-size:15px;padding:12px 0}
nav a:last-child{border:1px solid #dccbdc;border-radius:30px;padding:10px 17px}
.hero{background:linear-gradient(110deg,#fff6e5 38%,#ffe4bb);border-radius:32px;display:grid;grid-template-columns:53% 47%;overflow:hidden;align-items:center}
.copy{padding:clamp(28px,4vw,56px) 0 clamp(28px,4vw,56px) clamp(28px,4vw,56px);z-index:1}
small{color:var(--fire);font-size:12px;font-weight:bold;letter-spacing:2px}
small:before{content:'';display:inline-block;width:26px;height:2px;background:currentColor;margin:0 9px 4px 0}
h1,h2,h3,p{margin:0}
h1,h2{font-family:Georgia,'Times New Roman',serif;line-height:1.02;letter-spacing:-.045em}
h1{font-size:clamp(44px,5.5vw,78px);margin:16px 0}
em{color:var(--fire)}
p{color:#594456;margin-top:9px}
.copy p{max-width:425px;font-size:18px}
.actions{margin-top:25px;gap:12px;flex-wrap:wrap}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;padding:14px 21px;border-radius:32px;background:var(--ink);color:white;min-height:48px}
.btn:hover{background:#56215b;text-decoration:none}
.light,.light:hover{background:white;color:var(--ink);box-shadow:inset 0 0 0 1px #d8bbae}
.light:hover{background:#fff2dc}
.art{align-self:stretch;position:relative;min-height:350px;isolation:isolate}
.art svg{position:absolute;bottom:0;width:100%;height:100%}
.art img{position:absolute;object-fit:contain}
.palace{width:79%;right:4%;bottom:12%}
.art .plate{width:43%;aspect-ratio:1;object-fit:cover;border:7px solid white;border-radius:50%;left:0;bottom:5%;transform:rotate(-11deg);box-shadow:0 12px 26px #602b1733}
.art .side{width:23%;left:34%;bottom:2%;border-width:5px}
.bell{bottom:3%;left:0;width:45%}
section{margin:50px auto}
h2{font-size:clamp(32px,3.3vw,46px)}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin-top:23px}
.feature{border:1px solid var(--line);border-radius:22px;overflow:hidden;padding:19px;gap:18px}
a.feature:hover{border-color:#bc5d29;text-decoration:none;box-shadow:0 8px 23px #5417330d}
.feature img{width:28%;aspect-ratio:1;object-fit:cover;border-radius:15px;background:var(--paper)}
.feature img[src$=svg]{object-fit:contain}
h3{font-size:21px;line-height:1.2;letter-spacing:-.5px}
.feature p{font-size:15px;font-weight:400}
.more{display:block;color:var(--fire);margin-top:11px;font-size:15px}
.band{background:var(--ink);color:white;border-radius:23px;padding:36px 4%}
.band p{color:#f4dcec}
.band .btn{flex:none}
.faq{max-width:850px}
.faq h2{margin-bottom:20px}
details{border-bottom:1px solid var(--line)}
summary{padding:18px 0;cursor:pointer;font-weight:bold;display:flex;justify-content:space-between;gap:12px;align-items:center}
summary::-webkit-details-marker{display:none}
summary:after{content:'+';font-size:23px;color:var(--fire)}
details[open] summary:after{content:'−'}
details p{margin:0 0 20px;max-width:66ch}
footer{border-top:1px solid var(--line);padding:22px 0;flex-wrap:wrap;gap:14px}
footer a{font-size:14px}
footer strong{margin-right:auto}
@media(max-width:930px){
.feature{align-items:flex-start;flex-direction:column}
.feature img{width:100%;aspect-ratio:2.6}
.copy{padding:26px 0 26px 24px}.btn{padding:13px 16px;font-size:15px}
}
@media(max-width:720px){
header{padding:12px 0}header img{width:79px}nav{gap:14px}nav a{font-size:14px}nav a:last-child{padding:10px 12px}
nav a:first-child{display:none}
.hero,.grid{grid-template-columns:1fr}
.hero{border-radius:22px;background:linear-gradient(165deg,#fff8ec 30%,#ffe4bd)}
.copy{padding:24px 18px 0}
h1{font-size:clamp(37px,10.8vw,58px);margin:10px 0}
.copy p{font-size:16px}
.actions{margin-top:16px;gap:8px}
.btn{font-size:14px;padding:12px 14px;gap:6px}
.art{min-height:0;height:clamp(182px,57vw,290px);margin-top:5px}
.art .plate{width:36%;left:4%}.art .side{width:19%;left:32%}
.palace{width:66%;right:5%;bottom:10%}
.bell{width:36%;left:5%}
section{margin:33px auto}.grid{gap:13px;margin-top:16px}
.feature{padding:13px;gap:14px;flex-direction:row;align-items:center}
.feature img{width:29%;aspect-ratio:.84}
h3{font-size:18px}.feature p{font-size:14px;margin-top:5px}
.band{flex-direction:column;align-items:flex-start;padding:25px}
footer strong{width:100%}
}
@media(max-width:370px){nav{gap:8px}nav a{font-size:13px}.btn{padding:11px;font-size:13px}.copy{padding:20px 13px 0}}
"""
ASSETS = '/restaurant-os/assets/'
ART = """
<svg viewBox="0 0 500 390" preserveAspectRatio="none" aria-hidden="true">
<circle cx="305" cy="205" r="142" fill="#ffc568"/>
<path fill="#efad78" d="M0 290 Q90 177 161 250 T344 248 Q443 154 525 194V400H0Z"/>
<path fill="#cd7351" d="M0 320 Q110 226 230 308 T510 229V400H0Z"/>
<path fill="#a84235" d="M0 359 Q160 305 296 343 T510 304V400H0Z"/>
<path stroke="#793c37" stroke-width="3" stroke-linecap="round" fill="none" d="M116 100q10 -3 16 7q3 -10 14 -11 M151 79q7 -2 12 6q3 -9 11 -9 M415 110q11 -2 17 7q3 -12 17 -12"/>
</svg>
<img class="palace" src="/restaurant-os/assets/owner-home-palace.svg" alt="">
"""
HOME_FAQ = [
    ("क्या मेन्यू देखने के लिए लॉग इन करना होगा?", "Explore food से रेस्टोरेंट और मेन्यू देखें। अपने अकाउंट की जानकारी देखने के लिए Customer पेज पर लॉग इन करें।"),
    ("क्या कमरा तुरंत बुक हो जाएगा?", "Find a stay में तारीख और मेहमानों की संख्या चुनें। अनुरोध भेजने पर पैसे नहीं कटते। होटल की पुष्टि के बाद ही कमरा तय होगा।"),
    ("अपने अनुरोध की स्थिति कहाँ देखें?", "Customer पेज पर उसी अकाउंट से लॉग इन करें जिससे अनुरोध भेजा था। Book Hotels खोलें और My hotel requests में Refresh दबाएँ।"),
]
BUSINESS_FAQ = [
    ("Owner login किसके लिए है?", "पहले से अधिकृत होटल और रेस्टोरेंट संचालक अपने अकाउंट से लॉग इन कर सकते हैं। ग्राहक के लिए Explore Bite चुनें।"),
    ("क्या स्टाफ को पूरा हिसाब दिखेगा?", "स्टाफ के लिए अलग अधिकृत अकाउंट इस्तेमाल करें। उपलब्ध जानकारी और काम उस अकाउंट की अनुमति पर निर्भर हैं। अपना पासवर्ड साझा न करें।"),
    ("क्या यहाँ नया होटल प्रकाशित कर सकते हैं?", "इस पेज से नई लिस्टिंग प्रकाशित नहीं होती। यह पहले से जुड़े व्यवसायों के लिए है।"),
]


def feature(icon, heading, body, action='', url=''):
    tag = 'a' if url else 'div'
    link = f' href="{url}"' if url else ''
    more = f'<span class="more">{action} →</span>' if action else ''
    return f"""<{tag} class="feature"{link}><img src="{ASSETS}{icon}" alt="">
<div><h3>{heading}</h3><p lang="hi">{body}</p>{more}</div></{tag}>"""


def page(business):
    if business:
        path, title = '/business', 'Bite for Business | Restaurant POS &amp; hotel management'
        label, headline = 'BITE FOR BUSINESS', 'One desk for<br><em>rooms &amp; bills.</em>'
        intro = 'चेक-इन से खाने के बिल तक, अपने होटल और रेस्टोरेंट का काम एक जगह संभालें।'
        nav = '<a href="/">Explore Bite →</a>'
        actions = '<a class="btn" href="/restaurant-os/">Owner login →</a><a class="btn light" href="#features">See features</a>'
        art = '<img class="bell" src="/restaurant-os/assets/owner-home-service-bell.svg" alt="">'
        heading = 'Inside your workspace'
        cards = feature('owner-home-ledger.svg', 'Restaurant POS', 'मेन्यू संभालें, बिल बनाएँ और दिन की बिक्री का हिसाब देखें।')
        cards += feature('owner-home-service-bell.svg', 'Hotel operations', 'खाली कमरे देखें, चेक-इन दर्ज करें और रूम सर्विस का हिसाब रखें।')
        band = ('Looking for a room or a meal?', 'खाने का मेन्यू और कमरे की जानकारी ग्राहक पेज पर देखें।', '/', 'Explore Bite')
        questions = BUSINESS_FAQ
        share = "bite-selected-icon.png"
    else:
        path, title = '/', 'Bite | Local restaurant menus &amp; hotel stays'
        label, headline = 'EAT. REPEAT.', 'A bite to eat.<br><em>A place to stay.</em>'
        intro = 'अपने आस-पास के रेस्टोरेंट का मेन्यू देखें या ठहरने के लिए कमरा खोजें।'
        nav = '<a href="/business">For business →</a>'
        actions = '<a class="btn" href="/restaurant-os/customer">Explore food →</a><a class="btn light" href="/restaurant-os/customer#hotels">Find a stay →</a>'
        art = '<img class="plate" src="/restaurant-os/assets/food/curry-800.jpg" alt=""><img class="plate side" src="/restaurant-os/assets/food/dessert-200.jpg" alt="">'
        heading = 'Explore with Bite'
        cards = feature('food/dosa-800.jpg', 'Restaurants', 'मेन्यू में व्यंजन और उनकी कीमतें देखें।', 'Browse menus', CUSTOMER)
        cards += feature('owner-home-palace.svg', 'Hotel stays', 'कमरे का अनुरोध भेजें। होटल की पुष्टि ज़रूरी है।', 'Check dates', CUSTOMER + '#hotels')
        band = ('Bite for Business', 'अपने होटल के कमरे, रेस्टोरेंट के बिल और रोज़ की बिक्री संभालें।', '/business', 'Business tools')
        questions = HOME_FAQ
        share = 'food/curry-800.jpg'
    faq = ''.join(f'<details><summary>{q}</summary><p>{a}</p></details>' for q, a in questions)
    return f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><meta name="description" lang="hi" content="{intro}">
<meta name="theme-color" content="#fff9ef">
<meta property="og:type" content="website"><meta property="og:site_name" content="Bite">
<meta property="og:title" content="{title}"><meta property="og:description" content="{intro}">
<meta property="og:url" content="{HOST}{path}"><meta property="og:image" content="{HOST}{ASSETS}{share}">
<link rel="canonical" href="{HOST}{path}">
<link rel="icon" href="{ASSETS}bite-selected-icon.png">
<link rel="stylesheet" href="/bite-home.css">
</head><body>
<a href="#main" class="skip">Skip to content</a>
<header><a href="/"><img src="{ASSETS}bite-selected-wordmark.webp" alt="Bite home"></a>
<nav aria-label="Main"><a href="#features">Overview</a><a href="#help">Help</a>{nav}</nav></header>
<main id="main"><div class="hero"><div class="copy"><small>{label}</small>
<h1>{headline}</h1><p lang="hi">{intro}</p><div class="actions">{actions}</div></div>
<div class="art" aria-hidden="true">{ART}{art}</div></div>
<section id="features"><h2>{heading}</h2><div class="grid">{cards}</div></section>
<aside class="band"><div><h2>{band[0]}</h2><p lang="hi">{band[1]}</p></div>
<a class="btn light" href="{band[2]}">{band[3]} →</a></aside>
<section class="faq" id="help"><h2>Help &amp; support</h2><div lang="hi">{faq}
<details id="privacy"><summary>निजी जानकारी से जुड़ी मदद कैसे लें?</summary>
<p>Customer पेज पर अपने अकाउंट में Help &amp; Support खोलें और निजी जानकारी से जुड़ा अनुरोध भेजें। पासवर्ड या OTP कभी साझा न करें।</p></details>
</div></section></main>
<footer><strong>Bite · Eat. Repeat.</strong><a href="/restaurant-os/customer">Customer</a>
<a href="#help">Help &amp; privacy</a><a href="/restaurant-os/contact">Business information</a></footer>
</body></html>
"""


# Only use the existing rollout-enabled control. Do not touch auth or QR parameters.
STAY = """(() => {
  if (location.hash !== '#hotels' || location.search) return;
  const entry = document.querySelector('#homeView [data-open-stay-booking]');
  const dialog = document.getElementById('biteStayBooking');
  if (dialog?.dataset.rollout === 'enabled' && !dialog.open &&
      entry && !entry.hidden && !entry.disabled && !document.querySelector('dialog[open]')) {
    entry.click();
  }
})();
"""


def build(source, output):
    source, output = source.resolve(), output.resolve()
    if output.exists() or source in output.parents or any(p.is_symlink() for p in source.rglob('*')):
        raise ValueError('Use an unpacked package and a fresh, separate destination')
    with TemporaryDirectory(dir=output.parent) as tmp:
        root = Path(tmp) / 'preview'
        shutil.copytree(source, root)
        for path in ['restaurant-os/index.html', 'restaurant-os/contact.html',
                     'restaurant-os/assets/bite-selected-icon.png',
                     'restaurant-os/assets/bite-selected-wordmark.webp',
                     'restaurant-os/assets/owner-home-service-bell.svg',
                     'restaurant-os/assets/owner-home-palace.svg',
                     'restaurant-os/assets/owner-home-ledger.svg',
                     'restaurant-os/assets/food/dosa-800.jpg',
                     'restaurant-os/assets/food/curry-800.jpg',
                     'restaurant-os/assets/food/dessert-200.jpg']:
            if not (root / path).is_file():
                raise ValueError(path)
        redirect = root / '_redirects'
        first, sep, rest = redirect.read_bytes().partition(b'\n')
        if first != b'/ /restaurant-os/customer 302' or not sep:
            raise ValueError('Review root redirect changes')
        redirect.write_bytes(rest)
        headers = root / '_headers'
        if not headers.read_text().startswith('/*\n  X-Robots-Tag: noindex, nofollow\n'):
            raise ValueError('Unexpected indexing policy')
        for route in ['/', '/business']:
            with headers.open('a') as f:
                f.write(f'\n{HOST}{route}\n  ! X-Robots-Tag\n')
        for name, marker, addition in [
            ('robots.txt', 'Allow: /$\n', 'Allow: /bite-home.css$\nAllow: /business$\n'),
            ('sitemap.xml', '</urlset>', ''.join(
                f'  <url><loc>{HOST}{path}</loc></url>\n' for path in ['/', '/business']))]:
            file = root / name
            raw = file.read_text()
            if raw.count(marker) != 1 or '/business' in raw:
                raise ValueError(name)
            file.write_text(raw.replace(marker, addition + marker))
        contact = root / 'restaurant-os/contact.html'
        original = contact.read_bytes()
        back = b'href="./index.html"'
        if original.count(back) != 1:
            raise ValueError('Review contact navigation')
        contact.write_bytes(original.replace(back, b'href="/"'))
        digest = base64.b64encode(hashlib.sha384(STAY.encode()).digest()).decode()
        customer = root / 'restaurant-os/customer.html'
        data = customer.read_bytes()
        end = b'</body></html>'
        if data.count(end) != 1 or b'/assets/customer-stay-booking.js?' not in data or b'bite-home-stay' in data:
            raise ValueError('Review customer stay entry')
        script = f'<script src="/restaurant-os/assets/bite-home-stay.js" integrity="sha384-{digest}" data-bite-sri="1"></script>\n'
        customer.write_bytes(data.replace(end, script.encode() + end))
        for name, value in [('index.html', page(False)), ('business.html', page(True)),
                            ('bite-home.css', CSS), ('restaurant-os/assets/bite-home-stay.js', STAY)]:
            with (root / name).open('xb') as f:
                f.write(value.encode())
        root.rename(output)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    build(args.source, args.output)
