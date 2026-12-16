"""Only the new readback decision logic. No deployment or prior suite."""
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from urllib.parse import urlsplit
from unittest.mock import patch
from zipfile import ZipFile
import re
import sys
import p141_pages_readback as readback
from p141_pages_readback import verify, expected, pair, base, version, check

def browser_checks(folder):
    # Independent of expected(): derive the requested URLs directly from HTML.
    urls = []
    for role in pair:
        with ZipFile(folder/(role+'-listing-REVIEW-ONLY.zip')) as z:
            html = z.read('restaurant-os/index.html').decode()
            scripts = re.findall(r'<script src="\./([^"]*/(?:public-presence|owner-pro-settings|super-admin-workspace)\.js\?v=[^"]+)"', html)
            check(len(scripts) == 3, 'Missing controller')
            urls.extend(base+src for src in scripts)
    check(len(set(urls)) == 6, 'Missing paired browser targets')
    for role in pair:
        data = expected(folder, role)
        for bad in (None, *urls):
            for defect in (('ok',) if bad is None else ('bytes', 'mime')):
                calls = []

                def fetch(path):
                    calls.append(path)
                    if path == bad and defect == 'bytes':
                        return b'wrong cached controller', 'application/javascript'
                    if path == bad and defect == 'mime':
                        return data[path], 'text/html'
                    mime = ('application/json' if path == version else 'application/javascript'
                            if urlsplit(path).path.endswith('.js') else 'text/html')
                    return data[path], mime

                try:
                    result = verify(fetch, folder, role)
                except ValueError as error:
                    check(bad is not None and bad in calls and str(error).endswith(bad),
                          'Unrelated readback failure')
                else:
                    check(bad is None and result == 'STATIC_IDENTITY_MATCH'
                          and all(calls.count(url) == 1 for url in urls), 'False match')
    # Check the real urllib request construction without any HTTP request.
    with patch.object(readback, 'build_opener') as opener:
        response = opener.return_value.open.return_value.__enter__.return_value
        response.status = 200
        response.read.return_value = b'fixture'
        for url in urls:
            response.geturl.return_value = readback.origin+url
            readback.get(url)
            request = opener.return_value.open.call_args.args[0]
            check(request.full_url == readback.origin+url and not request.has_header('Cache-control'),
                  'Browser query lost or cache bypassed')
            readback.get(url, revalidate=True)
            fresh = opener.return_value.open.call_args.args[0]
            check(fresh.full_url == request.full_url and fresh.get_header('Cache-control') == 'no-cache',
                  'Missing independent revalidation')
        for invalid in (urls[0]+'&other=x', urls[0]+'#x', base+'../x', '//elsewhere.invalid/x',
                        urls[0]+'%0a', version+'?v=extra'):
            try:
                readback.get(invalid)
            except ValueError as error:
                check(str(error) == 'Unexpected path', 'Invalid URL reached transport')
            else:
                raise AssertionError('Invalid target accepted')
        check(opener.call_count == 2*len(urls), 'Unexpected outbound attempt')
    with patch.object(readback, 'get', return_value=(b'probe', 'text/html')), \
         patch.object(readback, 'probe', readback.sha256(b'probe').hexdigest()), \
         patch.object(sys, 'argv', ['readback', str(folder), '--expect', 'candidate', '--observe-only']):
        try:
            with redirect_stdout(StringIO()):
                readback.main()
        except SystemExit as exc:
            check(exc.code == 2, 'Observation must block release')
        else:
            raise AssertionError('Probe reported success')
    current = expected(folder, 'candidate')
    for stale in (False, True):
        seen = []
        def cached(path, *, revalidate=False):
            seen.append(revalidate)
            if path==urls[0] and revalidate==stale:
                return b'stale', 'text/javascript'
            return current[path], ('application/json' if path==version else 'text/javascript'
                                   if urlsplit(path).path.endswith('.js') else 'text/html')
        with patch.object(readback, 'get', cached), patch.object(sys, 'argv',
                ['readback', str(folder), '--expect', 'candidate']):
            try:
                readback.main()
            except ValueError as exc:
                check(str(exc).endswith(urls[0]) and seen[0] is False and seen[-1]==stale,
                      'Wrong cache observation')
            else:
                raise AssertionError('Stale response accepted')
    print('NEW_BROWSER_URLS_BOTH_ROLES_6_EXACT_QUERIES_24_NEGATIVES_AND_PROBE_REJECTED')


def main():
    folder=Path('pair')
    browser_checks(folder)
    if '--browser-only' in sys.argv[1:]:
        return
    copies={role:expected(folder,role) for role in pair}
    for role,data in copies.items():
        other=copies['candidate' if role=='fallback' else 'fallback']
        stale=next(k for k in data if k.endswith('.js') and pair[role][0] not in k)
        for fail in (None, 'other-role', 'changed-mid-read', 'wrong-content-type', 'stale-path-html'):
            calls=[]
            def fetch(path):
                calls.append(path)
                mime='application/json' if path==version else 'text/javascript' if urlsplit(path).path.endswith('.js') else 'text/html'
                if fail=='other-role' or (fail=='changed-mid-read' and len(calls)>1 and path==version):
                    return other[path],mime
                if fail=='wrong-content-type' and path==base+'customer':
                    return data[path],'application/json'
                if fail=='stale-path-html' and path==stale:
                    return data[base],mime
                return data[path],mime
            try:
                res=verify(fetch,folder,role)
            except ValueError:
                if fail is None:
                    raise
            else:
                check(fail is None and res=='STATIC_IDENTITY_MATCH' and len(calls)==len(data)+1,
                      'Defective deployment must be rejected')
    print('NEW_READBACK_WRONG_ROLE_MIXED_VERSION_CONTENT_TYPE_AND_CACHE_REJECTED')
if __name__=='__main__':
    main()
