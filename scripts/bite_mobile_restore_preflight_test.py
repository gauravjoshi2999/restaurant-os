import os, pathlib, subprocess, tempfile, unittest
SCRIPT = pathlib.Path(__file__).with_name('bite-mobile-restore-preflight.sh')
class Preflight(unittest.TestCase):
    def run_case(self, mode):
        with tempfile.TemporaryDirectory() as d:
            p = pathlib.Path(d); (p/'bin').mkdir(); (p/'share'/'extension').mkdir(parents=True); (p/'share'/'extension'/'pg_cron.control').touch(); (p/'backup.gpg').write_bytes(b'synthetic fixture')
            stubs={
                'gpg': "#!/bin/bash\nprintf 'marker\\n'\nhead -c 200000 /dev/zero\nif [[ $CASE == gpgfail ]]; then exit 1; fi\n",
                'pg_restore': '''#!/bin/bash
if [[ $1 == --version ]]; then echo 'pg_restore (PostgreSQL) 17.12'; exit 0; fi
[[ $1 == --list ]] || exit 99
IFS= read -r marker
[[ $marker == marker ]] || exit 98
if [[ $CASE == empty ]]; then echo '; no entries'; exit 0; fi
cat <<'LIST'
; Archive metadata
12; 1259 10 TABLE public synthetic_confidential_table postgres
13; 0 10 TABLE DATA public synthetic_confidential_table postgres
14; 1259 11 TABLE private hidden_fixture postgres
15; 0 11 TABLE DATA private hidden_fixture postgres
16; 1259 12 TABLE auth users postgres
17; 0 12 TABLE DATA auth users postgres
18; 0 13 TABLE DATA storage objects postgres
19; 0 14 TABLE DATA cron job postgres
20; 0 15 TABLE DATA vault secrets postgres
21; 0 0 TABLE ATTACH public attachment postgres
LIST
if [[ $CASE == restorefail ]]; then exit 1; fi
''',
                'postgres': '#!/bin/bash\n[[ $1 == --version ]] || exit 99\necho "postgres (PostgreSQL) 17.12"\n',
                'pg_config': '#!/bin/bash\n[[ $1 == --sharedir ]] || exit 99\necho "$FIXTURE/share"\n',
            }
            for name, body in stubs.items():
                f=p/'bin'/name; f.write_text(body); f.chmod(0o700)
            env=dict(os.environ, PATH=str(p/'bin')+':'+os.environ['PATH'], FIXTURE=d, CASE=mode, HOME=d, TMPDIR=d)
            result=subprocess.run(['bash',str(SCRIPT),str(p/'backup.gpg')],env=env,text=True,capture_output=True,timeout=10)
            self.assertFalse(list(p.glob('bite-preflight.*')))
            self.assertNotIn('synthetic_confidential_table',result.stdout+result.stderr)
            self.assertNotIn('hidden_fixture',result.stdout+result.stderr)
            return result
    def test_success_drains_large_remaining_stream(self):
        r=self.run_case('ok'); self.assertEqual(r.returncode,0,r.stdout+r.stderr)
        self.assertIn('ARCHIVE TOC ENTRIES: 10',r.stdout)
        self.assertIn('public: TABLE DEFINITIONS 1; TABLE DATA ENTRIES 1',r.stdout)
        self.assertIn('private: TABLE DEFINITIONS 1; TABLE DATA ENTRIES 1',r.stdout)
        self.assertIn('auth.users DATA: LISTED',r.stdout)
        self.assertIn('auth.identities DATA: NOT LISTED',r.stdout)
        self.assertIn('storage.objects DATA: LISTED',r.stdout)
        self.assertIn('LOCAL EXTENSION CONTROL pg_cron: PRESENT',r.stdout)
        self.assertIn('LOCAL EXTENSION CONTROL pg_net: NOT FOUND',r.stdout)
        self.assertIn('RESTORE NOT RUN',r.stdout)
    def test_gpg_integrity_failure_suppresses_report(self):
        r=self.run_case('gpgfail'); self.assertNotEqual(r.returncode,0); self.assertNotIn('ARCHIVE TOC ENTRIES',r.stdout); self.assertIn('NOT VERIFIED',r.stderr)
    def test_failed_list_suppresses_report(self):
        r=self.run_case('restorefail'); self.assertNotEqual(r.returncode,0); self.assertNotIn('ARCHIVE TOC ENTRIES',r.stdout); self.assertIn('NOT VERIFIED',r.stderr)
    def test_empty_inventory_fails(self):
        r=self.run_case('empty'); self.assertNotEqual(r.returncode,0); self.assertNotIn('INVENTORY COMPLETE',r.stdout)
    def test_missing_input_fails_without_command(self):
        r=subprocess.run(['bash',str(SCRIPT),'/nonexistent-dump.gpg'],text=True,capture_output=True); self.assertNotEqual(r.returncode,0); self.assertIn('Usage:',r.stdout)
if __name__ == '__main__': unittest.main(verbosity=2)
