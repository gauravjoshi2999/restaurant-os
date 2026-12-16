// P141 delta only. Use actual native Auth, hotel commands and stay-scoped RPCs.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile,writeFile,unlink} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {root,loadLocalConfig,connect,api,rpc,expectOK,evidence} from './owner_pro_supabase_lib.mjs';

assert.equal(process.env.BITE_OWNER_PRO_DISPOSABLE,'1');
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const config=await loadLocalConfig(process.argv[2]),db=await connect(config);
const mode=process.argv[3],statePath=process.argv[4];
const call=(actor,name,body)=>rpc(config,actor,name,body);
const propertyCmd=(actor,property,action,payload)=>call(actor,'bite_property_command',{p_property:property,p_action:action,p_payload:payload,p_request:randomUUID()});
const hotelCmd=(actor,property,action,payload)=>call(actor,'bite_owner_pro_hotel_command',{p_property:property,p_action:action,p_payload:payload,p_request:randomUUID()});
const folioEntries=async folio=>(await db.query('select id,kind,status,amount from public.bite_folio_entries where folio_id=$1 order by id',[folio])).rows;
const requests=async stay=>(await db.query('select task_id,request_key,service,phase from private.bite_guest_assistance_requests where stay_id=$1 order by task_id',[stay])).rows;
const signatures={
 bite_room_guest_entry_v1:['uuid,text',['p_room','p_token']],
 bite_room_guest_view_v1:['text',['p_token']],
 bite_room_guest_quote_v1:['text,uuid,jsonb',['p_token','p_restaurant','p_lines']],
 bite_guest_food_list_v1:['text',['p_token']],
 bite_guest_food_submit_v1:['text,uuid,uuid,jsonb,text',['p_token','p_restaurant','p_request','p_lines','p_quote_token']],
 bite_guest_assistance_list_v1:['text',['p_token']],
 bite_guest_assistance_submit_v1:['text,uuid,text,text',['p_token','p_request','p_service','p_note']]
};
async function verifyContracts(){
 for(const [name,[args,params]] of Object.entries(signatures)){
  const r=(await db.query("select p.proargnames as params, has_function_privilege('anon',p.oid,'execute') as a, has_function_privilege('authenticated',p.oid,'execute') as u from pg_proc p where p.oid=to_regprocedure($1)",['public.'+name+'('+args+')'])).rows;
  assert.deepEqual(r,[{params,a:true,u:true}],name+' signature/grants drift');
  const overloads=(await db.query("select count(*)::int n from pg_proc p join pg_namespace s on s.oid=p.pronamespace where s.nspname='public' and p.proname=$1",[name])).rows[0].n;
  assert.equal(overloads,1,name+' ambiguous overload');
 }
}
async function setup(){
 await verifyContracts();
 await db.query("notify pgrst, 'reload schema'");
 for(let i=0;;i++){
  const r=await api(config,null,'/rest/v1/rpc/bite_owner_professional_preferences',{method:'POST',body:{p_property:randomUUID()}});
  if(r.data?.code!=='PGRST202')break;
  assert.ok(i<40,'Native schema reload timed out');await new Promise(r=>setTimeout(r,250));
 }
 const email='p141-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 const user=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Synthetic rollback Owner'}}}),'fixture Auth user');
 const login=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'fixture login');
 assert.equal(login.user.id,user.id);
 const owner={id:user.id,token:login.access_token};
 const name='Synthetic Rollback Hotel',roomNumber='QA-ROLLBACK-71',note='P141 one durable water request';
 const property=await call(owner,'bite_create_property',{p_name:name,p_type:'hotel',p_request:randomUUID()});
 const guest=(await propertyCmd(owner,property,'guest_save',{full_name:'Synthetic rollback guest',phone:'9000000012',address:'Synthetic permanent address',country:'India'})).id;
 const room=(await propertyCmd(owner,property,'room_save',{number:roomNumber,room_type:'Synthetic room',floor:'1',nightly_rate:1000,adults:2,children:0})).id;
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1cAAAAASUVORK5CYII=','base64');
 const docs=[];
 for(let i=0;i<2;i++){
  const id=randomUUID(),args={p_property:property,p_guest:guest,p_document:id};
  const started=await call(owner,'bite_guest_document_command',{...args,p_action:'begin',p_details:{kind:'masked_id',mime_type:'image/png',byte_size:png.length,redacted_confirmed:true}});
  const path=started.object_path.split('/').map(encodeURIComponent).join('/');
  expectOK(await api(config,owner,'/storage/v1/object/bite-guest-documents/'+path,{method:'POST',headers:{'content-type':'image/png','cache-control':'0','x-upsert':'false'},body:png}),'fixture private ID');
  const finished=await call(owner,'bite_guest_document_command',{...args,p_action:'finish'});
  assert.equal(finished.status,'ready');docs.push(id);
 }
 const dates=(await db.query("select (now() at time zone 'Asia/Kolkata')::date::text arrival,((now() at time zone 'Asia/Kolkata')::date+1)::text departure")).rows[0];
 const spec={mode:'reserve',...dates,arrival_time:'12:00',departure_time:'11:00',rooms:[{room_id:room,nightly_rate:1000,adults:1,children:0}]};
 const quote=await call(owner,'bite_owner_pro_hotel_quote',{p_property:property,p_payload:spec});
 const booking=await hotelCmd(owner,property,'book',{guest_id:guest,quote:spec,quote_hash:quote.hash});
 const stay=booking.stays[0];
 const ws=await call(owner,'bite_owner_pro_hotel_workspace',{p_property:property});
 const version=ws.stays.find(x=>x.id===stay.id).owner_pro_version;
 const checkin={...spec,mode:'checkin',stay_id:stay.id};
 const cq=await call(owner,'bite_owner_pro_hotel_quote',{p_property:property,p_payload:checkin});
 await hotelCmd(owner,property,'book',{guest_id:guest,quote:checkin,quote_hash:cq.hash,expected_version:version,registration:{flow_version:3,male:1,female:0,children:0,arrived_from:'Synthetic origin',next_destination:'Synthetic destination',transport:'Other',id_front:docs[0],id_back:docs[1],guest_snapshot:{full_name:'Synthetic rollback guest',phone:'9000000012',country:'India',address:'Synthetic permanent address',email:'',id_type:'Masked ID',id_last4:'1234'},additional_ids:[]}});
 const after=await call(owner,'bite_owner_pro_hotel_workspace',{p_property:property});
 assert.equal(after.stays.find(x=>x.id===stay.id).status,'in_house');
 const folio=stay.folio_id;
 const totals=after.folios.find(x=>x.id===folio).totals;
 assert.ok(Number(totals.balance)>0);
 const issued=await call(owner,'bite_room_guest_issue_v1',{p_property:property,p_stay:stay.id});
 assert.match(issued.token,/^[a-f0-9]{64}$/);
 assert.equal((await requests(stay.id)).length,0);
 const state={api:config.API_URL,anon:config.ANON_KEY,owner,property,room,roomNumber,stay:stay.id,folio,token:issued.token,name,note,balance:Number(totals.balance),entries:await folioEntries(folio)};
 const tmp=join(process.env.RUNNER_TEMP,'bite-p141-'+randomUUID()+'.json');
 try{
  await writeFile(tmp,JSON.stringify(state),{mode:0o600});
  console.log('P141_SYNTHETIC_STAY_READY; seven exact native RPC contracts verified; historical suites not invoked');
  execFileSync('python',['scripts/smart_room_cached_rollback.py',tmp,process.argv[2]],{cwd:root,stdio:'inherit',timeout:180000});
  const r=await requests(stay.id);
  assert.equal(r.length,1);assert.equal(r[0].service,'water');assert.equal(r[0].phase,'cancelled');
  const end=await call(owner,'bite_owner_pro_hotel_workspace',{p_property:property});
  assert.equal(end.stays.find(x=>x.id===stay.id).status,'checked_out');
  assert.equal(Number(end.folios.find(x=>x.id===folio).totals.balance),0);
  await verifyContracts();
  await evidence('smart-room-cached-rollback',{status:'passed',candidate:process.env.GITHUB_SHA,fallback:process.env.FALLBACK_SHA,cached:process.env.CACHED_SHA,sevenRpcContractsPreserved:true,oneWaterRequestAcrossSwitch:true,canonicalCheckout:true,cachedAndFreshGuestAccessRevoked:true,oldSuitesRerun:0,scope:'loopback actual Chromium and native Supabase; no hosted release, actual handset or production data'});
  console.log('P141_SMART_ROOM_CACHED_NATIVE_ROLLBACK_PASS');
 }finally{await unlink(tmp).catch(()=>{});}
}
async function checkout(){
 assert.ok(statePath);
 const s=JSON.parse(await readFile(statePath,'utf8'));
 assert.equal(s.api,config.API_URL);
 const r=await requests(s.stay);
 assert.equal(r.length,1);assert.equal(r[0].service,'water');assert.equal(r[0].phase,'requested');
 assert.deepEqual(await folioEntries(s.folio),s.entries,'free request and frontend switch must not post money');
 const result=await hotelCmd(s.owner,s.property,'checkout',{stay_ids:[s.stay],expected_balance:s.balance,cash:s.balance,upi:0,card:0,apply_deposit:false,deposit_returned:false,allow_credit:false});
 assert.ok(result.stays[0].invoice?.number);
 console.log('P141_CANONICAL_CHECKOUT_AFTER_SWITCH_OK');
}
try{
 if(mode==='checkout')await checkout();
 else {assert.equal(mode,'setup');await setup();}
}finally{await db.end();}
