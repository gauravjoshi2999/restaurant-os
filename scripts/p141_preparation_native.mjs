// New native preparation phase only. No production, old suites, or provider call.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {root,loadLocalConfig,connect,api,rpc,deniedRpc,expectOK,evidence} from './owner_pro_supabase_lib.mjs';
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const config=await loadLocalConfig(process.argv[2]);
const db=await connect(config);
const checks=[];
const done=n=>{checks.push(n);console.log('PASS '+n)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const readName='bite_hotel_cutover_preparation_read_v1';
const writeName='bite_hotel_cutover_preparation_command_v1';
const read=(a,p)=>rpc(config,a,readName,{p_property:p});
const body=(p,action,revision)=>({p_property:p,p_action:action,p_expected:revision});
const send=(a,b)=>api(config,a,'/rest/v1/rpc/'+writeName,{method:'POST',body:b});
const deny=(a,b,c=['42501'])=>deniedRpc(config,a,writeName,b,c);
const call=(a,b)=>rpc(config,a,writeName,b);
async function pinned(path,expected){
 const bytes=await readFile(root+path);
 assert.equal(createHash('sha1').update(Buffer.from('blob '+bytes.length+'\0')).update(bytes).digest('hex'),expected,path);
 return bytes.toString('utf8');
}
async function account(label){
 const email='prep-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 const u=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Isolated '+label,role:'platform_admin'}}}),'local synthetic account');
 const s=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'native local login');
 assert.equal(s.user.id,u.id);
 const actor={id:u.id,email,token:s.access_token};
 assert.equal(expectOK(await api(config,actor,'/auth/v1/user'),'native current session').id,u.id);
 return actor;
}
async function countEvents(p){
 return (await db.query('select count(*)::int n from private.bite_public_presence_events_v1 where property_id=$1',[p])).rows[0].n;
}
async function awaitBlockers(pid,min=1){
 // Query other backend PIDs only. Prove actual lock contention, not timing guesses.
 for(let i=0;i<80;i++){
  const rows=(await db.query("select pid,pg_blocking_pids(pid) blockers from pg_stat_activity where pid<>pg_backend_pid() and wait_event_type='Lock'")).rows;
  const known=new Set([pid]);
  for(let j=0;j<rows.length;j++)for(const r of rows)if(r.blockers.some(b=>known.has(b)))known.add(r.pid);
  if(known.size-1>=min){console.log('HTTP_LOCK_PROOF blocked='+String(known.size-1));return}
  await sleep(100);
 }
 throw Error('Actual blocked HTTP backend(s) not observed');
}
async function withHolder(work){
 const holder=await connect(config);
 try{
  await holder.query('begin');
  await holder.query("set local statement_timeout='15s'");
  await work(holder);
 }finally{await holder.query('rollback').catch(()=>{});await holder.end()}
}
const routes=async()=>(await db.query("select n.nspname,p.proname,md5(pg_get_functiondef(p.oid)) hash, p.proacl::text acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('private','public') and p.proname in ('bite_public_stay_availability','bite_customer_stay_request','is_restaurant_public','guard_restaurant_publication','guard_restaurant_approval_fields') order by 1,2,3")).rows;
try{
 await pinned('docs/qa/v1-release-source-lock-20261214.json','2d0455f99349a527ac1d2b111e0c7cdcb7c4414e');
 const full=await pinned('docs/sql/property_public_presence_candidate.sql','5e232facd06c52b39bc0ae9d3296947963a39563');
 const lines=full.split('\n');
 assert.match(lines[138],/^CREATE FUNCTION private\.bite_property_public_presence_v1/);
 assert.match(lines[228],/^REVOKE ALL ON FUNCTION private\.bite_property_public_presence_v1/);
 const candidate=await pinned('docs/qa/p141_hotel_cutover_preparation_candidate.sql','11c073f31fe3293e6de7d9c400d25922b0bb4e39');
 const before=await routes();assert.ok(before.length>=5);
 assert.equal((await db.query('select count(*)::int n from auth.users')).rows[0].n,0);
 await db.query('begin');
 try{
  await db.query(lines.slice(0,64).concat(lines.slice(138,229)).join('\n'));
  await db.query(candidate);
  assert.deepEqual(await routes(),before);
  await db.query('commit');
 }catch(e){await db.query('rollback');throw e}
 await db.query("notify pgrst, 'reload schema'");
 const owner=await account('owner'),admin=await account('admin'),outsider=await account('outsider');
 await db.query('insert into public.platform_admins(user_id) values($1)',[admin.id]);
 const hotel=await rpc(config,owner,'bite_create_property',{p_name:'Isolated consent hotel',p_type:'hotel',p_request:randomUUID()});
 await db.query("update public.bite_properties set address='Isolated public address' where id=$1",[hotel]);
 await rpc(config,owner,'bite_property_command',{p_property:hotel,p_action:'room_save',p_payload:{number:'QA101',room_type:'Isolated room',nightly_rate:1200,adults:2,children:0},p_request:randomUUID()});
 await rpc(config,owner,'bite_owner_publish_room_type',{p_property:hotel,p_room_type:'Isolated room',p_nightly_rate:1200});
 await db.query('insert into private.bite_hotel_cutover_scope_v1(property_id,owner_id,admin_id) values($1,$2,$3)',[hotel,owner.id,admin.id]);
 for(let i=0;;i++){
  const ready=await api(config,admin,'/rest/v1/rpc/'+readName,{method:'POST',body:{p_property:null}});
  if(ready.data?.code!=='PGRST202'){assert.equal(expectOK(ready,'native scoped discovery').property_id,hotel);break}
  assert.ok(i<40);await sleep(250);
 }
 await deniedRpc(config,outsider,readName,{p_property:null});
 await deny(outsider,body(hotel,'submit',0));
 await deniedRpc(config,null,readName,{p_property:hotel},['42501','PGRST202']);
 done('Native authenticated API scope and unrelated/anonymous denial');
 // Keep setup state minimal: one genuine local Auth consent to exercise pending races.
 assert.equal((await call(owner,body(hotel,'submit',0))).revision,1);
 await withHolder(async holder=>{
  await holder.query('lock table public.platform_admins in row exclusive mode');
  const result=await send(admin,body(hotel,'approve',1));
  assert.equal(result.ok,false);assert.equal(result.data?.code,'55P03');
  assert.equal((await read(owner,hotel)).revision,1);
  await holder.query('rollback');
 });
 assert.equal(await countEvents(hotel),1);
 done('Actual role-writer transaction conflicts with NOWAIT guard; no event or revision change');
 await withHolder(async holder=>{
  const pid=(await holder.query('select pg_backend_pid() pid')).rows[0].pid;
  await holder.query('select id from public.bite_properties where id=$1 for update',[hotel]);
  const pending=send(admin,body(hotel,'approve',1));
  try{
   await awaitBlockers(pid);
   await holder.query('delete from public.platform_admins where user_id=$1',[admin.id]);
   await holder.query('commit');
   const result=await pending;
   assert.equal(result.ok,false);assert.equal(result.data?.code,'42501');
  }finally{await holder.query('rollback').catch(()=>{});await pending.catch(()=>{})}
 });
 assert.equal(expectOK(await api(config,admin,'/auth/v1/user'),'same JWT still authenticated').id,admin.id);
 await deny(admin,body(hotel,'approve',1));
 assert.equal(await countEvents(hotel),1);
 done('Actual HTTP lock wait and committed Admin revocation deny in-flight and subsequent same-JWT action');
 await db.query('insert into public.platform_admins(user_id) values($1)',[admin.id]);
 await withHolder(async holder=>{
  const pid=(await holder.query('select pg_backend_pid() pid')).rows[0].pid;
  await holder.query('select singleton from private.bite_hotel_cutover_scope_v1 for update');
  const requests=[send(admin,body(hotel,'approve',1)),send(admin,body(hotel,'approve',1))];
  try{
   await awaitBlockers(pid,2);
   await holder.query('commit');
   const results=await Promise.all(requests);
   assert.equal(results.filter(x=>x.ok).length,1);
   assert.equal(results.find(x=>x.ok).data.revision,2);
   assert.equal(results.find(x=>!x.ok).data.code,'40001');
  }finally{await holder.query('rollback').catch(()=>{});await Promise.allSettled(requests)}
 });
 assert.equal(await countEvents(hotel),2);
 assert.equal((await read(owner,hotel)).revision,2);
 done('Two actual concurrent HTTP approvals serialize; one success, one stale rejection, one new event');
 // Test absence of a forbidden grant while an actual command transaction holds
 // the new table guard. No sleep-based correctness assertion.
 await withHolder(async holder=>{
  await holder.query("select set_config('request.jwt.claim.sub',$1,true)",[owner.id]);
  await holder.query('set local role authenticated');
  const result=(await holder.query('select public.bite_hotel_cutover_preparation_command_v1($1,$2,$3) result',[hotel,'confirm',2])).rows[0].result;
  assert.equal(result.revision,3);
  const writer=await connect(config);
  try{
   await writer.query('begin');
   await writer.query("set local lock_timeout='500ms'");
   let blocked=false;
   try{await writer.query('insert into public.platform_admins(user_id) values($1)',[owner.id])}catch(e){assert.equal(e.code,'55P03');blocked=true}
   assert.ok(blocked,'Concurrent role elevation must be blocked');
  }finally{await writer.query('rollback');await writer.end()}
  await holder.query('rollback');
 });
 assert.equal(await countEvents(hotel),2);
 assert.equal((await read(owner,hotel)).revision,2);
 assert.deepEqual(await routes(),before);
 done('Concurrent grant insertion blocked during confirmation transaction; rollback leaves consent unchanged and legacy route definitions intact');
 await evidence('p141-preparation-native',{status:'passed',source:'disposable native Auth/PostgREST and real PG transactions',checks,release_authorized:false,remote_deployment:false,previous_suites_rerun:0});
 console.log('P141_NATIVE_CONSENT_CONCURRENCY_PASS '+checks.length+'/'+checks.length);
}finally{await db.end()}
