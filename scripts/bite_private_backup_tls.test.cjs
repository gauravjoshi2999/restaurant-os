'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),{spawnSync,execFileSync}=require('node:child_process');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'bite-tls-qa-'));
const home=path.join(root,'home'),bin=path.join(root,'bin'),keyring=path.join(home,'gnupg');
for(const dir of [home,bin,keyring])fs.mkdirSync(dir,{mode:0o700});
const env={PATH:bin+':'+process.env.PATH,HOME:home,GNUPGHOME:keyring,LC_ALL:'C',PGHOST:'unused.invalid',PGUSER:'synthetic',PGDATABASE:'synthetic',PGSSLMODE:'verify-full'};
const stub=(name,body)=>fs.writeFileSync(path.join(bin,name),'#!/usr/bin/env bash\nset -eu\n'+body+'\n',{mode:0o700});
stub('pg_dump','printf %s "${PGGSSENCMODE:-unset}" > "$QA_MARKER"; printf "synthetic\n"');
stub('pg_restore','test "$(cat)" = synthetic');
let fingerprint;
test.before(()=>{execFileSync('gpg',['--batch','--pinentry-mode','loopback','--passphrase','','--quick-generate-key','BITE Synthetic TLS QA','rsa2048','encr','0'],{env,stdio:'pipe',timeout:30000});fingerprint=execFileSync('gpg',['--batch','--with-colons','--fingerprint','--list-keys'],{env,encoding:'utf8'}).split('\n').find(x=>x.startsWith('fpr:')).split(':')[9];});
test.after(()=>{spawnSync('gpgconf',['--kill','gpg-agent'],{env,timeout:5000});fs.rmSync(root,{recursive:true,force:true});});
function run(overrides){const out=fs.mkdtempSync(path.join(root,'out-')),marker=out+'-marker';const r=spawnSync('bash',[path.join(__dirname,'bite-private-backup.sh'),out,fingerprint],{env:{...env,...overrides,QA_MARKER:marker},encoding:'utf8',timeout:20000});assert.ifError(r.error);return {r,out,marker};}
for(const [name,overrides] of [
 ['service overrides TLS',{PGSERVICE:'synthetic'}],
 ['URI database',{PGDATABASE:'postgresql://localhost/postgres?sslmode=disable'}],
 ['keyword database',{PGDATABASE:'dbname=postgres sslmode=disable'}],
 ['socket host',{PGHOST:'/tmp'}],
 ['abstract socket host',{PGHOST:'@synthetic'}],
 ['multiple hosts',{PGHOST:'unused.invalid,localhost'}],
 ['host address override',{PGHOSTADDR:'127.0.0.1'}],
 ['multiple ports',{PGPORT:'5432,5433'}]
])test('P140 rejects '+name+' before dump',()=>{const {r,out,marker}=run(overrides);assert.notEqual(r.status,0);assert.equal(fs.existsSync(marker),false);assert.deepEqual(fs.readdirSync(out),[]);});
test('P140 forces TLS transport instead of GSS preference on direct TCP',()=>{const {r,out,marker}=run({PGGSSENCMODE:'prefer',PGPORT:'5432'});assert.equal(r.status,0,r.stderr);assert.equal(fs.readFileSync(marker,'utf8'),'disable');assert.equal(fs.readdirSync(out).length,2);});
