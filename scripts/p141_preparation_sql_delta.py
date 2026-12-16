"""Run only preparation SQL delta in a disposable PostgreSQL service.
Reuse exact legacy fixture prefix, not its historical assertions or full candidate.
"""
from pathlib import Path
import hashlib
import os
import subprocess

def blob(path):
    raw = Path(path).read_bytes()
    return hashlib.sha1(("blob %d\0" % len(raw)).encode()+raw).hexdigest()

def run():
    assert os.environ.get('GITHUB_ACTIONS') == 'true'
    assert os.environ.get('PGHOST') == '127.0.0.1'
    assert os.environ.get('PGDATABASE') == 'bite_p141_preparation_ci'
    assert os.environ.get('PGUSER') == 'postgres'
    assert blob('docs/qa/v1-release-source-lock-20261214.json') == '2d0455f99349a527ac1d2b111e0c7cdcb7c4414e'
    path = 'docs/sql/property_public_presence_candidate.sql'
    assert blob(path) == '5e232facd06c52b39bc0ae9d3296947963a39563'
    fixture_path = 'scripts/property_public_presence_pg_test.sql'
    assert blob(fixture_path) == '20d60840ffe271e0fe3b6c010df47c87c25895e4'
    fixture = Path(fixture_path).read_text()
    anchor = "SELECT pg_temp.ok(jsonb_array_length(public.bite_public_stay_availability(current_date+1,current_date+2,2,0))=2,'BEFORE:"
    assert fixture.count(anchor) == 1
    prefix = fixture.split(anchor)[0]
    assert prefix.count('BEGIN;') == 1 and '\\ir' not in prefix
    lines = Path(path).read_text().splitlines(keepends=True)
    assert lines[4].startswith('CREATE TABLE private.bite_hotel_publication_v1')
    assert lines[138].startswith('CREATE FUNCTION private.bite_property_public_presence_v1')
    assert lines[228].startswith('REVOKE ALL ON FUNCTION private.bite_property_public_presence_v1')
    split = ''.join(lines[:64]+lines[138:229])
    assert 'CREATE FUNCTION public.' not in split and 'CREATE OR REPLACE FUNCTION public.' not in split
    setup = """CREATE ROLE anon NOLOGIN;
CREATE ROLE authenticated NOLOGIN;
CREATE SCHEMA auth;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $f$
SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $f$;
GRANT USAGE ON SCHEMA auth TO anon,authenticated;
"""
    candidate = Path('docs/qa/p141_hotel_cutover_preparation_candidate.sql').read_text()
    assert 'SHARE MODE NOWAIT' in candidate
    test = Path('scripts/p141_preparation_sql_delta_test.sql').read_text()
    # Capture legacy definitions before the split, so even an accidental route
    # mutation in the candidate cannot make the continuity assertion vacuous.
    pre = """SELECT set_config('qa.legacy_before_split',(SELECT md5(string_agg(pg_get_functiondef(p.oid),'' ORDER BY n.nspname,p.proname)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.proname IN ('bite_public_stay_availability','bite_customer_stay_request','is_restaurant_public','guard_restaurant_publication','guard_restaurant_approval_fields')),true);
"""
    post = """SELECT pg_temp.ok((SELECT md5(string_agg(pg_get_functiondef(p.oid),'' ORDER BY n.nspname,p.proname)) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace WHERE n.nspname IN ('public','private') AND p.proname IN ('bite_public_stay_availability','bite_customer_stay_request','is_restaurant_public','guard_restaurant_publication','guard_restaurant_approval_fields'))=current_setting('qa.legacy_before_split'),'installation preserves legacy route definitions');
"""
    subprocess.run(['psql','-X','-v','ON_ERROR_STOP=1'],input=setup+prefix+pre+split+candidate+post+test,text=True,check=True)
    print('P141_ONLY_NEW_PREPARATION_DELTA_EXECUTED',flush=True)

if __name__=='__main__':
    run()
