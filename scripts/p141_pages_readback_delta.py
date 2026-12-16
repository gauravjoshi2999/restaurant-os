"""Only the new readback decision logic. No deployment or prior suite."""
from pathlib import Path
from p141_pages_readback import verify, expected, pair, base, version, check

def main():
    folder=Path('pair')
    copies={role:expected(folder,role) for role in pair}
    for role,data in copies.items():
        other=copies['candidate' if role=='fallback' else 'fallback']
        stale=next(k for k in data if k.endswith('.js') and pair[role][0] not in k)
        for fail in (None, 'other-role', 'changed-mid-read', 'wrong-content-type', 'stale-path-html'):
            calls=[]
            def fetch(path):
                calls.append(path)
                mime='application/json' if path==version else 'text/javascript' if path.endswith('.js') else 'text/html'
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
                check(fail is None and res=='STATIC_IDENTITY_MATCH' and len(calls)==6,
                      'Defective deployment must be rejected')
    print('NEW_READBACK_WRONG_ROLE_MIXED_VERSION_CONTENT_TYPE_AND_CACHE_REJECTED')
if __name__=='__main__':
    main()
