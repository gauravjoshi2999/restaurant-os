// PP11 + real customer stay dialog on synthetic native Supabase; no old publication assertions.
import assert from 'node:assert/strict';
import { randomUUID, createHash } from 'node:crypto';
import { readFile, writeFile, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { root, loadLocalConfig, connect, api, rpc, expectOK, evidence } from './owner_pro_supabase_lib.mjs';
const config=await loadLocalConfig(process.argv[2]);
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const db=await connect(config), checks=[];
const done=n=>{checks.push(n);console.log('PASS '+n)};
const call=(a,n,b)=>rpc(config,a,n,b);
const command=(a,p,action,payload)=>call(a,'bite_property_command',{p_property:p,p_action:action,p_payload:payload,p_request:randomUUID()});
const listing=(p,action,rev)=>({p_property:p,p_channel:'hotel',p_outlet:null,p_action:action,p_expected:rev,p_note:''});
const tmp=join(process.env.RUNNER_TEMP,'bite-pp11-browser-'+randomUUID()+'.json');
async function account(label){
 const email='pp11-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 const u=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Synthetic '+label}}}),'create synthetic user');
 const s=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'native login');
 assert.equal(s.user.id,u.id);return {id:u.id,email,token:s.access_token};
}
async function race(owner,property,ids){
 const holder=await connect(config);let pending=[];
 try{
  const pid=(await holder.query('select pg_backend_pid() pid')).rows[0].pid;
  await holder.query('BEGIN');await holder.query("set local statement_timeout='15s'");
  await holder.query('select id from public.bite_properties where id=$1 for update',[property]);
  pending=ids.map(id=>api(config,owner,'/rest/v1/rpc/bite_owner_decide_stay_request',{method:'POST',body:{p_property:property,p_id:id,p_confirm:true}}));
  let blocked=[];
  for(let i=0;i<70;i++){
   blocked=(await db.query("with recursive waits(pid) as (select $1::int union select a.pid from pg_stat_activity a join waits w on w.pid=any(pg_blocking_pids(a.pid))) select pid from waits where pid<>$1",[pid])).rows;
   if(blocked.length>=2)break;
   await new Promise(r=>setTimeout(r,100));
  }
  assert.ok(blocked.length>=2,'two distinct HTTP database sessions must wait on canonical property lock');
  console.log('PP11_LOCK_PROOF holder='+pid+' waiters='+blocked.map(x=>x.pid).join(','));
  await holder.query('COMMIT');return await Promise.all(pending);
 }finally{
  await holder.query('ROLLBACK').catch(()=>{});await Promise.allSettled(pending);await holder.end();
 }
}
async function browser(phase,state){
 await writeFile(tmp,JSON.stringify({api:config.API_URL,anon:config.ANON_KEY,...state}),{mode:0o600});
 execFileSync('python',['scripts/v1_pp11_customer_browser.py',tmp,phase],{cwd:root,stdio:'inherit',timeout:120000});
}
try{
 // Install closed reviewed V1 SQL as dependencies, not execute old assertions.
 await db.query('BEGIN');
 try{
  for(const [path,expected] of [
   ['docs/sql/universal_property_directory_candidate.sql','c27b8b7740f009a5682a727ee8afa5fd1c64811b'],
   ['docs/sql/property_public_presence_candidate.sql','5e232facd06c52b39bc0ae9d3296947963a39563'],
   ['docs/sql/property_stay_preview_mapping_candidate.sql','5aefd2f11723003a41a574fb5780adf183f2ede1']]){
   const bytes=await readFile(root+path);
   assert.equal(createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex'),expected,path);
   await db.query(bytes.toString('utf8'));console.log('DEPENDENCY',path,expected);
  }
  await db.query('COMMIT');
 }catch(e){await db.query('ROLLBACK');throw e}
 await db.query("notify pgrst, 'reload schema'");
 console.log('RETAINED_NATIVE_PUBLICATION_CLOSED; NO PREVIOUS ASSERTIONS RUN');
 const owner=await account('owner'),admin=await account('admin'),a=await account('customer-a'),b=await account('customer-b'),other=await account('other-owner');
 await db.query('insert into public.platform_admins(user_id) values($1)',[admin.id]);
 const property=await call(owner,'bite_create_property',{p_name:'Synthetic PP11 Hotel',p_type:'hotel',p_request:randomUUID()});
 await db.query("update public.bite_properties set address='Synthetic Test City' where id=$1",[property]);
 const room=(await command(owner,property,'room_save',{number:'PP111',room_type:'PP11 Single Inventory',nightly_rate:1200,adults:2,children:0})).id;
 await call(owner,'bite_owner_publish_room_type',{p_property:property,p_room_type:'PP11 Single Inventory',p_nightly_rate:1200});
 // Wait only for actual PostgREST schema cache before the fixture lifecycle.
 for(let i=0;;i++){const res=await api(config,owner,'/rest/v1/rpc/bite_property_listing_command_v1',{method:'POST',body:listing(property,'submit',0)});if(res.data?.code==='PGRST202'){assert.ok(i<40);await new Promise(r=>setTimeout(r,250));continue}expectOK(res,'fixture submit');break}
 await call(admin,'bite_property_listing_command_v1',listing(property,'approve',1));
 await call(owner,'bite_property_listing_command_v1',listing(property,'publish',2));
 const date=(await db.query("select ((now() at time zone 'Asia/Kolkata')::date+12)::text arrival,((now() at time zone 'Asia/Kolkata')::date+14)::text departure")).rows[0];
 const actors=[a,b];
 // Both actual browser dialogs send a request for the single physical room.
 await browser('request',{actors,property,date});
 const records=(await db.query("select id,customer_id,status,stay_id from private.bite_customer_stay_requests where property_id=$1 order by customer_id",[property])).rows;
 assert.equal(records.length,2);assert.ok(records.every(x=>x.status==='pending'&&x.stay_id===null));
 assert.equal((await db.query('select count(*)::int n from public.bite_stays where property_id=$1',[property])).rows[0].n,0);
 done('Two real customer dialog HTTP submissions create two pending requests, not fabricated reservations');
 const replies=await race(owner,property,records.map(x=>x.id));
 assert.equal(replies.filter(x=>x.ok).length,1);
 const failed=replies.find(x=>!x.ok);assert.match(failed.data?.message??'',/No room of this type is still available/);
 const after=(await db.query("select id,customer_id,status,stay_id,confirmed_total from private.bite_customer_stay_requests where property_id=$1 order by customer_id",[property])).rows;
 const win=after.find(x=>x.status==='confirmed'),lose=after.find(x=>x.status==='pending');assert.ok(win?.stay_id&&lose&&!lose.stay_id);
 assert.equal(replies.find(x=>x.ok).data,win.stay_id);
 const stays=(await db.query("select id,room_id,guest_id,arrival::text,departure::text,nightly_rate,room_tax_rate,status from public.bite_stays where property_id=$1",[property])).rows;
 assert.equal(stays.length,1);assert.equal(stays[0].room_id,room);assert.equal(stays[0].id,win.stay_id);assert.equal(stays[0].arrival,date.arrival);assert.equal(stays[0].departure,date.departure);assert.equal(Number(stays[0].nightly_rate),1200);
 assert.equal(Number(win.confirmed_total),2400+Math.round(2400*Number(stays[0].room_tax_rate))/100);
 assert.equal((await db.query('select count(*)::int n from public.bite_guests where property_id=$1',[property])).rows[0].n,1);
 done('PP11 competing requests: exactly one canonical stay/guest, loser stays pending, exact amount and room/date');
 const replay=await race(owner,property,[win.id,win.id]);
 assert.ok(replay.every(x=>x.ok&&x.data===win.stay_id));
 assert.equal((await db.query("select count(*)::int n from public.bite_property_commands where property_id=$1 and action='reserve'",[property])).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from public.bite_stays where property_id=$1',[property])).rows[0].n,1);
 const denied=await api(config,other,'/rest/v1/rpc/bite_owner_decide_stay_request',{method:'POST',body:{p_property:property,p_id:lose.id,p_confirm:true}});
 assert.equal(denied.ok,false);assert.equal(denied.data?.code,'42501');
 done('PP11 simultaneous identical confirmation returns same stay, one reserve command; cross-tenant confirmation denied');
 await browser('history',{actors,property,date,winner:win.customer_id,loser:lose.customer_id,total:Number(win.confirmed_total)});
 const final=(await db.query('select status,stay_id from private.bite_customer_stay_requests where id=$1',[lose.id])).rows[0];assert.equal(final.status,'withdrawn');assert.equal(final.stay_id,null);
 assert.equal((await db.query('select count(*)::int n from public.bite_stays where property_id=$1',[property])).rows[0].n,1);
 done('Actual customer browser shows confirmed total only for winner, loser pending then withdrawn, no availability after booking');
 assert.equal(checks.length,4);
 await evidence('v1-pp11-customer-native',{status:'passed',checks,scope:'native HTTP + exact customer stay dialog DOM and script, not full storefront',oldPublicationAssertionsRerun:0});
 console.log('V1_PP11_CUSTOMER_NATIVE_4_PASS');
}catch(e){await evidence('v1-pp11-customer-native',{status:'failed',checks,oldPublicationAssertionsRerun:0});throw e}
finally{await unlink(tmp).catch(()=>{});await db.end()}
