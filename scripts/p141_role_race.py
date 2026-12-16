"""Exercise the post-cutover role race with two backends and the actual
production-candidate client. No legacy package, linked DB or provider."""
import os
from subprocess import run
from p141_stop_release_delta import (require, pinned, sql, open_tx, end_tx, command,
                                     actor, prop, admin, owner)
from p141_hotel_cutover_delta import expected
from p141_postcommit_delta import canonical_setup, listing
from p141_postcommit_review import release_body

def read_as(uid):
    return 'BEGIN;\n'+actor(uid)+f"""
SELECT public.bite_property_public_presence_v1({prop});ROLLBACK;"""

def view(uid, verb):
    # Synthetic rows only. No data printed. The model produces the actual RPC args.
    raw=sql(read_as(uid))
    rendered=run(['node','-e',"""
const {readFileSync}=require('node:fs'),assert=require('node:assert/strict');
require('./client/assets/public-presence.js');
const p=JSON.parse(readFileSync(0,'utf8')),api=globalThis.BitePublicPresence;
const m=api.model(p,p.property_id,p.admin);
const a=m.actions.find(x=>x.channel==='hotel'&&x.verb===process.argv[1]);
assert.ok(a);
const payload=api.args(m,a.key);
assert.equal(payload.p_property,p.property_id);
assert.equal(payload.p_action,process.argv[1]);
assert.equal(payload.p_channel,'hotel');
assert.equal(payload.p_outlet,null);
console.log(payload.p_expected);
""",verb],input=raw,capture_output=True,text=True,check=True)
    return int(rendered.stdout.strip())

def main():
    require(os.getenv('GITHUB_ACTIONS')=='true' and os.getenv('GITHUB_REPOSITORY')==
            'gauravjoshi2999/restaurant-os','CI only')
    pinned('client/assets/public-presence.js','db488beb62a5fc3fa05c8f1a927992a0aa1589bb')
    pinned('scripts/p141_postcommit_review.py','6809133cb227856ccccf91b709770742e3a7b1a6')
    pinned('scripts/p141_route_contract.py','22618d6660430f8fd99f38a898f982e3e6e39e8d')
    sql("SELECT current_database()='bite_p141_stop_ci' AND current_setting('server_version_num')::int/10000=17"
        " AND to_regnamespace('private') IS NULL AND to_regnamespace('auth') IS NULL;",expected='t')
    sql(canonical_setup())
    sql("UPDATE public.bite_properties SET capabilities=ARRAY[]::text[] WHERE id='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';")
    for a,r in [('submit',0),('approve',1),('confirm',2)]:
        sql('BEGIN;\n'+command(a,r)+'COMMIT;')
    sql(expected+'BEGIN;\n'+release_body()+'\nCOMMIT;')
    for a in ('pause','submit'):
        sql('BEGIN;\n'+listing(owner,a,view(owner,a))+'COMMIT;')
    revision=view(admin,'approve')
    require(revision==5,'Wrong client revision')
    # A pending membership change for the reviewer must block approval.
    writer,_=open_tx(f"INSERT INTO public.bite_property_members VALUES ({prop},{admin},'owner',true);")
    try:
        sql("BEGIN;SET LOCAL statement_timeout='1s';\n"+listing(admin,'approve',revision),error='55P03')
    finally:
        end_tx(writer,'ROLLBACK')
    require(view(admin,'approve')==revision,'Approval advanced across an unresolved role change')
    sql('BEGIN;\n'+listing(admin,'approve',revision)+'COMMIT;')
    print('NEW_UNCOMMITTED_REVIEWER_MEMBERSHIP_BLOCKS_APPROVAL',flush=True)
    pub=view(owner,'publish')
    require(pub==6,'Wrong post-approval client revision')
    writer,_=open_tx(f"DELETE FROM public.platform_admins WHERE user_id={admin};")
    try:
        sql("BEGIN;SET LOCAL statement_timeout='1s';\n"+listing(owner,'publish',pub),error='55P03')
    finally:
        end_tx(writer,'ROLLBACK')
    # Reverse order: the independent grant cannot be changed under the
    # publishing transaction. Neither session is allowed to wait indefinitely.
    publisher,_=open_tx(listing(owner,'publish',pub))
    try:
        sql("BEGIN;SET LOCAL lock_timeout='120ms';"+f"DELETE FROM public.platform_admins WHERE user_id={admin};",error='55P03')
    finally:
        end_tx(publisher,'COMMIT')
    sql("SELECT count(*)=7 AND count(DISTINCT revision)=7 FROM private.bite_public_presence_events_v1;"
        "SELECT revision=7 AND state='published' FROM private.bite_hotel_publication_v1;",expected='t\nt')
    require(view(owner,'pause')==7,'Release readback disagrees with client')
    print('NEW_ADMIN_REVOKE_BOTH_LOCK_ORDERS_AND_PAGES_RPC_HANDOFF',flush=True)
if __name__=='__main__':
    main()
