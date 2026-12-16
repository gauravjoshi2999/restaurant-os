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
:root{color-scheme:light;--ink:#201e24;--rule:#e8e5e4;--muted:#615f66;--accent:#953105}
body{margin:0;background:white;color:var(--ink);font:16px/1.5 "DM Sans",Arial,sans-serif}
a{color:inherit;text-decoration:none}
a:focus-visible,summary:focus-visible,input:focus-visible+label{outline:3px solid #1587d2;outline-offset:4px}
.skip{position:absolute;left:12px;top:-300px;z-index:5;background:white;padding:16px}
.skip:focus{top:12px}
header,main,footer{width:min(1160px,calc(100% - 40px));margin:auto}
header,nav,footer,.brand,.link,.eyebrow,.btn,.invite,.panel-title,.line,.item{display:flex;align-items:center}
header,footer,.invite,.panel-title,.line{justify-content:space-between}
header{min-height:78px;gap:12px}
.brand{gap:12px}
.brand img{display:block;width:92px;height:auto}
.brand span{border-left:1px solid #d8d9dd;padding-left:13px;font-weight:700;letter-spacing:-.3px}
nav{gap:24px;font-size:14px;font-weight:650}
.link{gap:7px;min-height:44px;line-height:1.25}
.link:hover,footer a:hover{text-decoration:underline;text-underline-offset:4px}
.icon{width:20px;height:20px;flex:none;vertical-align:middle}
h1,h2,h3,p{margin:0}
h1,h2,h3{line-height:1.12;letter-spacing:-.045em}
h1{font-size:clamp(2rem,4vw,3.6rem)}
h2{font-size:clamp(1.65rem,3vw,2.3rem)}
p{color:var(--muted)}
[lang=hi]{font-family:"Noto Sans Devanagari","Nirmala UI",sans-serif;letter-spacing:0}
.intro{margin:32px 0 24px}
.intro p{margin-top:9px;font-size:17px}
.actions{display:grid;grid-template-columns:1fr 1fr;gap:22px}
.destination{position:relative;isolation:isolate;overflow:hidden;display:flex;align-items:flex-end;padding:clamp(24px,3vw,40px);min-height:clamp(320px,32vw,420px);border-radius:24px;color:white;background:#29150c}
.destination img,.landscape,.destination:after{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-2}
.destination:after{content:"";z-index:-1;background:linear-gradient(5deg,#190c06f7 2%,#190e09c4 40%,#200e0000 88%)}
.stays{background:#073a3b}
.stays:after{background:linear-gradient(5deg,#032728 4%,#043131be 42%,transparent 76%)}
.destination .eyebrow,.destination h2{text-shadow:0 1px 5px #0005}
.eyebrow{gap:9px;font-weight:700;font-size:12px;letter-spacing:.14em}
.destination h2{font-size:clamp(32px,3vw,44px);margin:11px 0 20px}
.btn{display:inline-flex;justify-content:center;gap:16px;background:#fff;color:#1e1611;font-weight:700;font-size:15px;padding:13px 21px;border-radius:80px;min-height:48px}
.btn .icon{width:18px}
.destination:hover .btn{background:#fff0dd}
.note{display:flex;align-items:flex-start;gap:8px;font-size:14px;margin:18px 0;color:var(--muted)}
.note .icon{width:17px;height:19px}
.invite{border:1px solid var(--rule);border-radius:18px;margin:32px 0;padding:22px 26px;gap:18px;flex-wrap:wrap}
.invite .item{gap:16px}
.invite .item>.icon{width:48px;height:48px;padding:12px;background:#fff0e6;border-radius:14px;color:#ab420b}
.invite h2{font-size:20px;letter-spacing:-.025em}
.invite p{margin-top:5px;font-size:15px}
.invite .link{color:var(--accent);font-weight:700}
.faq{margin:60px auto;max-width:860px}
.faq h2{margin-bottom:20px}
details{border-bottom:1px solid var(--rule)}
summary{padding:18px 0;cursor:pointer;font-weight:600;display:flex;justify-content:space-between;gap:12px;align-items:center}
summary::-webkit-details-marker{display:none}
summary:after{content:'+';font:24px Arial;color:var(--accent)}
details[open] summary:after{content:'−'}
details p{margin:0 0 20px;max-width:66ch}
footer{border-top:1px solid var(--rule);padding:22px 0;flex-wrap:wrap;gap:8px 18px}
footer a{font-size:14px;display:flex;align-items:center;min-height:44px}
footer strong{margin-right:auto}
.business{--ink:#121e34;--muted:#485668;--accent:#096552;--rule:#dce4e7;font-family:Inter,Arial,sans-serif}
.workspace{display:grid;grid-template-columns:1fr 1fr;align-items:center;gap:5%;position:relative;isolation:isolate;background:linear-gradient(115deg,#101b33 15%,#113045 65%,#09524e);color:white;border-radius:22px;padding:clamp(30px,5vw,68px);overflow:hidden}
.workspace:before{content:"";position:absolute;z-index:-1;width:85%;aspect-ratio:1;right:-28%;top:-75%;border-radius:50%;background:repeating-radial-gradient(circle,transparent 0 23px,#83f2d519 24px 25px)}
.workspace .eyebrow{color:#86e8cf;letter-spacing:.16em}
.workspace h1{line-height:1.08;letter-spacing:-.043em;font-size:clamp(34px,4vw,58px);margin:18px 0}
.workspace h1 span{color:#8eefd5}
.workspace p{color:#e2edf5;font-size:17px;max-width:41ch}
.workspace .btn{color:#0a2f2b;background:#8df0d0;border-radius:11px;margin-top:24px;gap:10px;padding:14px 23px}
.workspace .btn:hover{background:#c3ffea}
.workspace .btn .icon:last-child{margin-left:17px}
.panel{color:var(--ink);background:white;border-radius:18px;padding:24px;box-shadow:0 16px 48px #03182e36}
.panel h2{font-size:20px;letter-spacing:-.035em}
.panel-title{margin-bottom:18px;gap:6px}
.panel-title span{color:#506070;font-size:11px;font-weight:600;letter-spacing:.07em}
.switch{display:grid;grid-template-columns:1fr 1fr 1fr;gap:4px;background:#eef2f6;padding:4px;border-radius:11px}
.switch label{display:grid;place-items:center;font-size:14px;cursor:pointer;min-height:44px;border-radius:8px;font-weight:600;color:#506070}
.switch input{position:absolute;width:1px;height:1px;opacity:0}
.switch input:checked+label{color:#0b574b;background:white;box-shadow:0 1px 4px #20384b20}
.view{display:none}
.panel:has(#rooms:checked) #room-view,.panel:has(#pos:checked) #pos-view,.panel:has(#book:checked) #book-view{display:block}
@supports not selector(:has(*)){.view{display:block}.switch{display:none}}
.line{gap:16px;justify-content:flex-start;padding:19px 0;border-bottom:1px solid #e4e9ee}
.line:last-child{border:0;padding-bottom:4px}
.line .icon{width:44px;height:44px;border-radius:12px;background:#e4f7f2;color:#087764;padding:10px}
.line:nth-child(2) .icon{background:#edf1ff;color:#4154ab}
.line:nth-child(3) .icon{background:#fff3e3;color:#91500f}
.line b{display:block;font-size:15px;letter-spacing:-.025em}
.line [lang=hi]{display:block;font-size:14px;color:#506070;margin-top:4px}
.business .faq{margin-top:50px}
@media(max-width:930px){
.workspace{padding:30px;gap:24px;grid-template-columns:.95fr 1.05fr}
.panel{padding:18px}
.actions{gap:14px}
}
@media(max-width:760px){
header,main,footer{width:calc(100% - 32px)}
header{min-height:68px;gap:5px}
.brand img{width:78px}
nav{gap:15px;font-size:13px}
.link{gap:5px}
nav .icon{width:16px}
.intro{margin:16px 2px 20px}
.intro h1{font-size:clamp(29px,7vw,39px)}
.intro p{font-size:15px;margin-top:6px}
.actions{grid-template-columns:1fr;gap:15px}
.destination{min-height:clamp(228px,62vw,310px);border-radius:19px;padding:22px}
.destination h2{font-size:29px;margin:6px 0 14px}
.eyebrow{font-size:11px}
.btn{padding:11px 17px;font-size:14px;min-height:44px}
.invite{padding:18px;gap:8px;margin:26px 0}
.invite .item{gap:12px}
.invite h2{font-size:18px}
.invite p{font-size:14px}
.invite .link{font-size:15px}
.faq,.business .faq{margin:36px 3px}
footer strong{width:100%}
.business .brand{gap:8px}
.business .brand span{font-size:14px;padding-left:9px}
.business .brand img{width:67px}
.business main{width:100%}
.business .faq{padding:0 17px}
.business nav .link:first-child{display:none}
.workspace{border-radius:0;grid-template-columns:1fr;gap:26px;padding:32px 18px 24px;background:linear-gradient(150deg,#111c35 20%,#10354a 70%,#09514f)}
.workspace:before{top:-19%;right:-52%;width:123%}
.workspace h1{font-size:clamp(32px,8.7vw,48px);margin:14px 0}
.workspace p{font-size:16px}
.workspace .btn{margin-top:20px;width:100%}
.workspace .btn .icon:last-child{margin-left:auto}
.line{gap:12px;padding:14px 0}
.line .icon{width:38px;height:38px;padding:9px}
.panel h2{font-size:18px}
.panel-title{margin-bottom:14px}
.switch label{font-size:13px}
}
@media(max-width:359px){
nav{gap:10px}.destination{padding:18px}
.destination h2{font-size:27px}.panel{padding:14px}.panel h2{font-size:16px}
.line [lang=hi]{font-size:13px}.switch label{font-size:12px}.workspace{padding:26px 14px 18px}
}
"""
ASSETS = '/restaurant-os/assets/'
ICONS = {
    'arrow': 'M4 12h16m-6-6 6 6-6 6',
    'out': 'M5 19 18 6M6 6h12v12',
    'food': 'M4 3v6a3 3 0 0 0 6 0V3M7 3v18M19 21V3q-5 4-5 12h5',
    'bed': 'M3 20V6m0 11h18v3M3 13h18v4M5 13V9q0-2 2-2h10q2 0 2 2v4m-7-5v5',
    'info': 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6m0-10v.5',
    'shop': 'M4 11v10h16V11M3 4h18l1 5a3.3 3.3 0 0 1-6.6 0A3.4 3.4 0 0 1 8.6 9 3.3 3.3 0 0 1 2 9ZM9 21v-6h6v6',
    'lock': 'M5 10h14v11H5ZM8 10V7a4 4 0 1 1 8 0v3m-4 4v3',
    'key': 'M14 12a5.5 5.5 0 1 0-2-2L3 19v3h4v-3h3v-3zM17 7h.5',
    'bill': 'M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2zM9 9h6m-6 5h4',
    'chart': 'M3 3v18h18M8 16v-5m5 5V5m5 11V9',
    'book': 'M5 3h15v18H5a2 2 0 0 1 0-4h15M3 19V5a2 2 0 0 1 2-2M8 8h7',
    'check': 'M21 12a9 9 0 1 1-9-9M9 11l3 3 9-10',
    'menu': 'M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1',
}


def icon(name):
    return (f'<svg aria-hidden="true" class="icon" viewBox="0 0 24 24" fill="none" '
            f'stroke="currentColor" stroke-width="1.8" stroke-linecap="round" '
            f'stroke-linejoin="round"><path d="{ICONS[name]}"/></svg>')


# Original sunset artwork for the hotel category. No property or availability claims.
LANDSCAPE = """
<svg viewBox="0 0 640 420" class="landscape" aria-hidden="true" preserveAspectRatio="xMidYMid slice">
<defs>
<linearGradient id="sky" x2="0" y2="1">
<stop stop-color="#78bfc1"/><stop offset=".25" stop-color="#ffdb9d"/>
<stop offset=".48" stop-color="#ff986b"/><stop offset="1" stop-color="#458d8c"/>
</linearGradient>
<linearGradient id="water" x2="0" y2="1">
<stop stop-color="#e6b687"/><stop offset=".5" stop-color="#409998"/><stop offset="1" stop-color="#0b525c"/>
</linearGradient>
</defs>
<path fill="url(#sky)" d="M0 0H640V420H0Z"/>
<circle cx="452" cy="127" r="56" fill="#fff6ce"/>
<path fill="#fff2ca" opacity=".7" d="M268 63l66-4 34 2 43 4zM502 81l53-3 48 5zM67 107l93-6 128 6z"/>
<path fill="#c38b74" d="M0 42l57 35 46 10 50 39 46-17 29 6 51-25 20 5 66 39 39-11 64 26 43-12 59-37 70-15v156H0z"/>
<path fill="#708887" d="M0 66l59 14 47 23 24 6 50 29 63 2 36 18 60-10 41 9 87 27 75-22 98-61v125H0z"/>
<path fill="#417578" d="M0 80l45 13 72 38 53 7 61 25 78 6 56 10 48 22 74-16 87-49 66-18v100H0z"/>
<path fill="#14585e" d="M640 92l-43 29-21 3-38 29-36 10-48 29-80 15h266z"/>
<path fill="url(#water)" d="M0 206h640v214H0z"/>
<path fill="#ffdda0" d="M449 208l52 4-103 2zM431 219l53 2-76 3zM459 232l-56 3 99 2zM429 248l64 3-92 1zM372 262l144 1-63-5zM390 283l96 3-14-5z"/>
<path fill="#093942" d="M0 91l71 31 48 37 30 6 47 24 70 19 118 6-198 19L0 254z"/>
<g stroke="#164c51" stroke-width="3" fill="none" stroke-linecap="round">
<path d="M300 71q12-3 19 7 5-12 19-14M341 94q8-1 13 6 1-9 12-11M276 46q7-2 12 4 3-7 10-8"/>
</g>
<path fill="#0b4649" d="M640 202l-74 11-19 16-48 14 110 6 31 9z"/>
<path fill="#072a33" d="M640 265l-109 13-44 19-67 15-51 36L0 238v182h640z"/>
<path fill="#103d42" d="M475 268l53-69 51 60h61v51H475z"/>
<path fill="#08272f" d="M458 268l66-84 63 73h53v20h-68l-47-57-46 58z"/>
<path fill="#ffda95" d="M502 264l22-31v31zM529 233l23 31h-23zM501 271h23v22h-23zM530 271h24v22h-24zM579 280h16v13h-16z"/>
<path fill="#052d34" d="M631 285l-14-16-45 6 20-25-21 3 23-31-19 5 25-36-16 5 25-46-9 3 16-53 24 81v104z"/>
</svg>
"""
HOME_FAQ = [
    ("क्या मेन्यू देखने के लिए लॉग इन करना होगा?", "बिना लॉग इन किए Browse menus से रेस्टोरेंट का मेन्यू देखें। अपने अकाउंट की जानकारी के लिए Customer पेज पर लॉग इन करें।"),
    ("क्या कमरा तुरंत बुक हो जाएगा?", "Find a room से तारीख और मेहमानों की संख्या चुनें। अनुरोध भेजने पर पैसे नहीं कटते। होटल की पुष्टि के बाद ही कमरा तय होगा।"),
    ("अपने अनुरोध की स्थिति कहाँ देखें?", "Customer पेज पर उसी अकाउंट से लॉग इन करें जिससे अनुरोध भेजा था। Book Hotels खोलें और My hotel requests में Refresh दबाएँ।"),
]
BUSINESS_FAQ = [
    ("Owner login किसके लिए है?", "पहले से अधिकृत होटल और रेस्टोरेंट संचालक अपने अकाउंट से लॉग इन कर सकते हैं। ग्राहक के लिए Explore Bite चुनें।"),
    ("क्या स्टाफ को पूरा हिसाब दिखेगा?", "स्टाफ के लिए अलग अधिकृत अकाउंट इस्तेमाल करें। उपलब्ध जानकारी और काम उस अकाउंट की अनुमति पर निर्भर हैं। अपना पासवर्ड साझा न करें।"),
    ("क्या यहाँ नया होटल प्रकाशित कर सकते हैं?", "इस पेज से नई लिस्टिंग प्रकाशित नहीं होती। यह पहले से जुड़े व्यवसायों के लिए है।"),
]


def discovery():
    return f"""
<div class="intro"><h1>Food &amp; stays</h1>
<p lang="hi">आज क्या खाना है, कहाँ ठहरना है?</p></div>
<div class="actions">
<a class="destination" href="{CUSTOMER}">
<img src="{ASSETS}food/curry-800.jpg" width="800" height="533" alt="" fetchpriority="high">
<div><span class="eyebrow">{icon('food')} RESTAURANTS</span>
<h2 lang="hi">अपना स्वाद चुनें</h2>
<span class="btn">Browse menus {icon('arrow')}</span></div></a>
<a class="destination stays" href="{CUSTOMER}#hotels">{LANDSCAPE}
<div><span class="eyebrow">{icon('bed')} HOTELS</span>
<h2 lang="hi">ठहरने की जगह खोजें</h2>
<span class="btn">Find a room {icon('arrow')}</span></div></a>
</div>
<p class="note" lang="hi">{icon('info')} कमरा होटल की पुष्टि के बाद ही तय होगा।</p>
<aside class="invite"><div class="item">{icon('shop')}<div><h2>Run a hotel or restaurant?</h2>
<p lang="hi">बिलिंग और कमरों का काम एक जगह संभालें।</p></div></div>
<a href="/business" class="link">Bite for Business {icon('out')}</a></aside>"""


MODULES = [
    ('rooms', 'Rooms', 'room-view', [
        ('bed', 'Room status', 'खाली और भरे हुए कमरे देखें'),
        ('key', 'Guest check-in', 'अतिथि की एंट्री और कमरा दर्ज करें'),
        ('bill', 'Checkout', 'किराया और खाने का बिल मिलाएँ')]),
    ('pos', 'POS', 'pos-view', [
        ('menu', 'Menu', 'व्यंजन और कीमतें संभालें'),
        ('bill', 'New bill', 'खाने का बिल बनाएँ'),
        ('bed', 'Room service', 'खाने का खर्च सही कमरे में जोड़ें')]),
    ('book', 'Daily book', 'book-view', [
        ('chart', 'Sales', 'दिन की बिक्री देखें'),
        ('book', 'Expenses', 'रोज़ के खर्च दर्ज करें'),
        ('check', 'Daily closing', 'दिन का हिसाब मिलाएँ')]),
]


def workspace():
    tabs, panels = [], []
    for index, (key, name, target, rows) in enumerate(MODULES):
        selected = ' checked' if index == 0 else ''
        tabs.append(f'<input type="radio" id="{key}" name="module" aria-controls="{target}"{selected}>'
                    f'<label for="{key}">{name}</label>')
        items = ''.join(f'<div class="line">{icon(symbol)}<div><b>{title}</b>'
                        f'<span lang="hi">{desc}</span></div></div>' for symbol, title, desc in rows)
        panels.append(f'<div class="view" id="{target}" role="group" aria-label="{name}">{items}</div>')
    return f"""
<div class="workspace">
<div><div class="eyebrow">{icon('shop')} BITE FOR BUSINESS</div>
<h1>Manage your hotel<br><span>&amp; restaurant.</span></h1>
<p lang="hi">चेक-इन, खाने के बिल और रोज़ का हिसाब एक ही जगह संभालें।</p>
<a class="btn" href="/restaurant-os/">{icon('lock')} Owner login {icon('arrow')}</a></div>
<section class="panel"><div class="panel-title"><h2 id="features">Owner tools</h2><span>PREVIEW</span></div>
<div class="switch" role="radiogroup" aria-labelledby="features">{''.join(tabs)}</div>
{''.join(panels)}</section></div>"""


def page(business):
    if business:
        path, title = '/business', 'Bite for Business | Restaurant POS &amp; hotel management'
        intro = 'चेक-इन से खाने के बिल तक, अपने होटल और रेस्टोरेंट का काम एक जगह संभालें।'
        nav = f'<a class="link" href="/">Explore Bite {icon("out")}</a>'
        badge = '<span>Business</span>'
        body, questions, share = workspace(), BUSINESS_FAQ, 'bite-selected-icon.png'
    else:
        path, title = '/', 'Bite | Local restaurant menus &amp; hotel stays'
        intro = 'अपने आस-पास के रेस्टोरेंट का मेन्यू देखें या ठहरने के लिए कमरा खोजें।'
        nav = f'<a class="link" href="/business">For business {icon("out")}</a>'
        badge = ''
        body, questions, share = discovery(), HOME_FAQ, 'food/curry-800.jpg'
    faq = ''.join(f'<details><summary>{q}</summary><p>{a}</p></details>' for q, a in questions)
    return f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><meta name="description" lang="hi" content="{intro}">
<meta name="theme-color" content="#ffffff">
<meta property="og:type" content="website"><meta property="og:site_name" content="Bite">
<meta property="og:title" content="{title}"><meta property="og:description" content="{intro}">
<meta property="og:url" content="{HOST}{path}"><meta property="og:image" content="{HOST}{ASSETS}{share}">
<link rel="canonical" href="{HOST}{path}">
<link rel="icon" href="{ASSETS}bite-selected-icon.png">
<link rel="stylesheet" href="/bite-home.css">
</head><body class="{'business' if business else 'discovery'}">
<a href="#main" class="skip">Skip to content</a>
<header><a href="/" class="brand"><img src="{ASSETS}bite-selected-wordmark.webp" width="760" height="313" alt="Bite home">{badge}</a>
<nav aria-label="Main"><a class="link" href="#help">Help</a>{nav}</nav></header>
<main id="main">{body}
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
                     'restaurant-os/assets/food/curry-800.jpg']:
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
