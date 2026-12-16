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
body{margin:0;background:#fffaf4;color:#2b1134;font:16px/1.55 Arial,sans-serif}
main,header,footer{width:min(1080px,91%);margin:auto}
header,footer,.link{display:flex;align-items:center;justify-content:space-between;gap:12px}
header{padding:20px 0}
header img{display:block;width:104px}
a{color:inherit;text-decoration:none;font-weight:bold}
a:hover{text-decoration:underline}
a:focus-visible{outline:3px solid #007683;outline-offset:3px}
header>a:last-child,footer a{font-size:14px;padding:12px 0}
article{border-radius:28px;overflow:hidden;background:#30113c;color:white;display:grid;grid-template-columns:1fr 46%;align-items:center}
article>div{padding:clamp(24px,4vw,54px)}
article img{width:100%;height:100%;object-fit:cover;min-height:0}
small{font-weight:bold;letter-spacing:2px;color:#ffbc7b}
h1{font-size:clamp(36px,5vw,64px);letter-spacing:-.045em;line-height:1.08;margin:16px 0}
em{font-style:normal;color:#ffab60}
p{margin:8px 0 0}
section{display:grid;grid-template-columns:1fr 1fr;gap:18px;margin:20px 0}
.link{background:white;border:1px solid #eddfd7;border-radius:20px;padding:24px}
.link:hover{border-color:#ae4100;text-decoration:none}
.link b{font-size:22px;letter-spacing:-.5px}
.link span{display:block;font-size:15px;font-weight:400;color:#614e60;margin-top:4px}
i{font:24px Arial;background:#ffebdc;color:#962f00;border-radius:50%;padding:8px 12px}
aside{padding:25px 4%;background:#ffebdc;border-radius:20px}
aside a{display:inline-block;padding:12px 20px;background:#35103e;color:white;border-radius:30px;margin-top:14px}
footer{padding:12px 0 25px;font-size:14px}
@media(max-width:680px){
article,section{grid-template-columns:1fr}
article img{height:145px;grid-row:1}
article>div{padding:22px}
header{padding:12px 0}header img{width:82px}
section{gap:10px;margin:14px 0}
.link{padding:16px}.link b{font-size:20px}
h1{margin:10px 0}footer{flex-wrap:wrap}
}
"""
HOME = """
<section aria-label="Explore Bite">
<a class="link" href="/restaurant-os/customer"><div><b>Explore food</b>
<span lang="hi">रेस्टोरेंट और उनके मेन्यू देखें।</span></div><i aria-hidden="true">→</i></a>
<a class="link" href="/restaurant-os/customer#hotels"><div><b>Find a stay</b>
<span lang="hi">कमरे का अनुरोध भेजें। होटल की पुष्टि ज़रूरी है।</span></div><i aria-hidden="true">→</i></a>
</section>
<aside><strong>Run a hotel or restaurant?</strong>
<p lang="hi">बिलिंग, कमरे और रोज़ का हिसाब एक जगह संभालें।</p>
<a href="/business">Bite for Business →</a></aside>
"""
BUSINESS = """
<section aria-label="Tools for owners">
<div class="link"><div><b>Restaurant POS</b><span lang="hi">मेन्यू संभालें, बिल बनाएँ और दिन की बिक्री देखें।</span></div></div>
<div class="link"><div><b>Hotel operations</b><span lang="hi">चेक-इन से चेकआउट तक कमरे और रूम सर्विस का हिसाब रखें।</span></div></div>
</section>
<aside><strong>Already using Bite?</strong>
<p lang="hi">अपने अधिकृत अकाउंट से लॉग इन करें। उपलब्ध सुविधाएँ आपकी भूमिका पर निर्भर हैं।</p>
<a href="/restaurant-os/">Owner login →</a></aside>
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


def page(business):
    path = '/business' if business else '/'
    title = 'Bite for Business | Hotel & restaurant management' if business else 'Bite | Local restaurant menus & hotel stays'
    nav = '<a href="/">Explore Bite →</a>' if business else '<a href="/business">For business →</a>'
    headline = 'Your rooms.<br><em>Your restaurant.</em>' if business else 'Local food.<br><em>Local stays.</em>'
    intro = 'अपने होटल और रेस्टोरेंट का काम एक जगह संभालें।' if business else 'आज क्या खाना है, कहाँ ठहरना है?'
    return f"""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{title}</title><meta name="description" content="{intro}">
<link rel="canonical" href="{HOST}{path}">
<link rel="icon" href="/restaurant-os/assets/bite-selected-icon.png">
<link rel="stylesheet" href="/bite-home.css">
</head><body>
<header><a href="/"><img src="/restaurant-os/assets/bite-selected-wordmark.webp" alt="Bite home"></a>{nav}</header>
<main><article><div><small>{'BITE FOR BUSINESS' if business else 'EAT. REPEAT.'}</small>
<h1>{headline}</h1><p lang="hi">{intro}</p></div>
<img src="/restaurant-os/assets/food/meal-800.jpg" alt=""></article>
{BUSINESS if business else HOME}</main>
<footer>Bite · Eat. Repeat.<a href="/restaurant-os/contact">Contact &amp; support</a></footer>
</body></html>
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
                     'restaurant-os/assets/food/meal-800.jpg']:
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
