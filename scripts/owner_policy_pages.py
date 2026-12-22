"""Render public policies to static pages without loading owner authentication."""
from html import escape
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'website/owner-entry/policies'
PAGES = {
    'terms': ('Terms & Conditions', 'How to use Bite for your hotel or restaurant, manage staff access and look after business records.'),
    'refunds': ('Refunds & Cancellations', 'How to cancel your software plan, report an incorrect debit or ask for a refund.'),
    'subscription': ('Subscription & Renewal', 'What the Starter plan includes, when access begins and how to renew it yourself.'),
    'privacy': ('Privacy Policy', 'What information Bite uses, who handles it and how to request a change.'),
    'support': ('Customer Support & Grievances', 'Contact the Bite team for setup, account and billing questions or raise a formal complaint.'),
}


def render():
    template = (ROOT / 'page.html').read_text(encoding='utf-8')
    for slug, (title, description) in PAGES.items():
        links = []
        for path, (name, _) in PAGES.items():
            selected = ' aria-current="page"' if path == slug else ''
            links.append(f'<a href="/{path}"{selected}>{escape(name)}</a>')
        page = template.replace('@@title@@', escape(title)).replace('@@slug@@', slug)
        page = page.replace('@@description@@', escape(description)).replace('@@nav@@', '\n'.join(links))
        page = page.replace('@@article@@', ((ROOT.parent if slug == 'privacy' else ROOT) / (slug + '.html')).read_text(encoding='utf-8'))
        if '@@' in page:
            raise ValueError('Unresolved policy template fields')
        yield slug + '.html', page
