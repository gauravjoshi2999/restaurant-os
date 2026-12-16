"""Package only public runtime files. QA fixtures, source docs, SQL and credentials are excluded."""
from pathlib import Path
import shutil
import os
import json
root=Path(__file__).resolve().parents[1];out=root/'dist/site'
if out.exists():shutil.rmtree(out)
out.mkdir(parents=True)
for name in ['index.html','customer.html','menu-qr.html','menu-qr-card.html','room-qr-card.html','room-guest.html','owner-feedback.html','delivery.html','contact.html','maharani-photo-credits.html','robots.txt','sitemap.xml','android-update-check.js','android-updates.json']:
 source=root/name
 if source.exists():shutil.copy2(source,out/name)
shutil.copytree(root/'assets',out/'assets',ignore=shutil.ignore_patterns('*.md'))
sha = os.environ.get('BITE_DEPLOY_SHA', '')
if len(sha) == 40 and all(ch in '0123456789abcdef' for ch in sha):
 for name in ('index.html', 'customer.html'):
  page = out/name
  if page.is_file():
   page.write_text(page.read_text(encoding='utf-8').replace('__BITE_BUILD_SHA__', sha), encoding='utf-8')
 (out/'bite-deploy-version.json').write_text(json.dumps({'sha': sha}), encoding='utf-8')
pages_origin = os.environ.get('BITE_VERIFIED_PAGES_ORIGIN')
if pages_origin is not None:
 from h01_pages_links import apply_pages_links
 apply_pages_links(out, pages_origin, sha)
assert (out/'index.html').is_file()
assert (out/'menu-qr.html').is_file() and (out/'menu-qr-card.html').is_file()
assert (out/'room-qr-card.html').is_file() and (out/'room-guest.html').is_file()
assert (out/'assets/room-qr-entry.js').is_file() and (out/'assets/customer-smart-room.js').is_file()
assert (out/'assets/vendor/qrcode.min.js').is_file()
assert not (out/'supabase').exists() and not (out/'scripts').exists() and not (out/'qa').exists()
print('Packaged public runtime files in dist/site; test fixtures and source records excluded.')
