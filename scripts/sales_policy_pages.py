"""Static sales policy pages. No checkout, script, account or provider action."""
from pathlib import Path
from html import escape
import re
import hashlib
import base64
import xml.etree.ElementTree as ET

ORIGIN = 'https://biteos.pages.dev'
POLICIES = {
    'terms': ('Terms of use', 'Terms for BITE hotel and restaurant management software.'),
    'refunds': ('Refunds and cancellations', 'How to request a review of a BITE software payment or cancellation.'),
    'subscription': ('Subscription and renewal', 'Trial, Starter plan, verified activation and manual renewal.'),
    'support': ('Support and grievances', 'BITE business support and grievance contact.'),
}
SALES_ROUTES = ('', 'hotel-management', 'restaurant-pos', 'hotel-restaurant', 'smart-room', 'pricing', 'demo', 'about', 'help', 'contact', 'features', 'apps')
FRAGMENTS = Path(__file__).resolve().parents[1] / 'website/sales/policies'
MARKER = '<a href="/privacy">Privacy &amp; legal</a>'
POLICY_LINKS = ''.join(f'<a href="/{key}/">{escape(title)}</a>' for key, (title, _) in POLICIES.items())

def policy_asset():
    data = (FRAGMENTS / 'styles.css').read_bytes()
    path = 'owner-entry/policies-' + hashlib.sha256(data).hexdigest()[:20] + '.css'
    integrity = 'sha384-' + base64.b64encode(hashlib.sha384(data).digest()).decode()
    return path, data, integrity

def add_policy_pages(files):
    """Return an additive overlay only; reject an unexpected or already-patched entry."""
    out = dict(files)
    for slug in SALES_ROUTES:
        path = f'{slug}/index.html' if slug else 'index.html'
        page = out[path].decode('utf-8')
        if page.count(MARKER) != 1 or any(f'href="/{key}/"' in page for key in POLICIES):
            raise ValueError(f'Unexpected policy-link baseline: {path}')
        out[path] = page.replace(MARKER, MARKER + POLICY_LINKS).encode()
    home = out['index.html'].decode('utf-8')
    head = re.search(r'<head>[\s\S]*?</head>', home).group(0)
    footer = re.search(r'<footer\b[\s\S]*?</footer>', home).group(0)
    head = re.sub(r'<script\b[^>]*>[\s\S]*?</script>', '', head, flags=re.I)
    style_path, style_data, integrity = policy_asset()
    if style_path in out: raise ValueError('Existing policy style asset')
    out[style_path] = style_data
    head = head.replace('</head>', f'<link rel="stylesheet" href="/{style_path}" integrity="{integrity}"></head>')
    for slug, (title, description) in POLICIES.items():
        path = f'{slug}/index.html'
        if path in out or f'{slug}.html' in out or slug in out:
            raise ValueError(f'Existing policy route: {slug}')
        fragment = (FRAGMENTS / f'{slug}.html').read_text(encoding='utf-8')
        if re.search(r'<(?:script|form|iframe)\b|\bon\w+\s*=', fragment, re.I):
            raise ValueError(f'Executable policy fragment: {slug}')
        page_head, n = re.subn(r'<title>.*?</title>', f'<title>{escape(title)} | BITE</title>', head, count=1)
        if n != 1: raise ValueError('Missing title')
        page_head, n = re.subn(r'name="description" content="[^"]*"', f'name="description" content="{escape(description, quote=True)}"', page_head, count=1)
        if n != 1: raise ValueError('Missing description')
        page_head, n = re.subn(r'rel="canonical" href="[^"]*"', f'rel="canonical" href="{ORIGIN}/{slug}/"', page_head, count=1)
        if n != 1: raise ValueError('Missing canonical')
        out[path] = ('<!doctype html><html lang="en">' + page_head + '<body class="sales-policy-page"><header><div class="wrap"><a class="brand" href="/">BITE · Eat. Repeat.</a></div></header><main id="top"><section class="wrap section"><a href="/">Back to BITE</a><article class="sales-card"><h1>' + escape(title) + '</h1>' + fragment + '</article></section></main>' + footer + '</body></html>').encode()
    ns = '{http://www.sitemaps.org/schemas/sitemap/0.9}'
    root = ET.fromstring(out['sitemap.xml'])
    if root.tag != ns + 'urlset': raise ValueError('Unexpected sitemap')
    known = {node.findtext(ns + 'loc') for node in root}
    for slug in POLICIES:
        canonical = f'{ORIGIN}/{slug}/'
        if canonical in known: raise ValueError(f'Policy already in sitemap: {slug}')
        ET.SubElement(ET.SubElement(root, ns + 'url'), ns + 'loc').text = canonical
    ET.register_namespace('', ns[1:-1])
    out['sitemap.xml'] = ET.tostring(root, encoding='utf-8', xml_declaration=True)
    return out

def policy_headers(raw):
    for slug in POLICIES:
        entry = f'{ORIGIN}/{slug}/\n  ! X-Robots-Tag\n'.encode()
        if entry in raw: raise ValueError('Policy route already indexed')
        raw += entry
    return raw
