// Integrated Owner Claim/Auth acceptance only. No prior food or booking suite is executed.
import assert from 'node:assert/strict';
import { randomUUID,createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { root,loadLocalConfig,connect,api,rpc,expectOK,evidence } from './owner_pro_supabase_lib.mjs';
const config=await loadLocalConfig(process.argv[2]);
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED,'1');
const db=await connect(config),checks=[];
const done=n=>{checks.push(n);console.log('PASS '+n)};
const call=(a,n,b)=>rpc(config,a,n,b);
async function account(label,signup=false){
 const email='claim-'+label+'-'+randomUUID()+'@example.invalid',password=randomUUID()+'aA9!';
 let u;
 if(signup){
  const data=expectOK(await api(config,null,'/auth/v1/signup',{method:'POST',body:{email,password,data:{full_name:'Synthetic '+label}}}),'native public signup');
  u=data.user||data;assert.ok(u.id,'Native signup identity');
  expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users/'+u.id,{method:'PUT',body:{email_confirm:true}}),'confirm synthetic email');
 }else u=expectOK(await api(config,{token:config.SERVICE_ROLE_KEY},'/auth/v1/admin/users',{method:'POST',body:{email,password,email_confirm:true,user_metadata:{full_name:'Synthetic '+label}}}),'create synthetic user');
 const s=expectOK(await api(config,null,'/auth/v1/token?grant_type=password',{method:'POST',body:{email,password}}),'native password login');assert.equal(s.user.id,u.id);return{id:u.id,token:s.access_token};
}
try{
 const sources=[["docs/sql/universal_property_directory_candidate.sql","c27b8b7740f009a5682a727ee8afa5fd1c64811b"],["docs/sql/property_public_presence_candidate.sql","5e232facd06c52b39bc0ae9d3296947963a39563"],["docs/sql/property_stay_preview_mapping_candidate.sql","5aefd2f11723003a41a574fb5780adf183f2ede1"],["docs/sql/owner_outlet_claim_candidate.sql","712a1d7df49a933ad65e1fa93783206af7259b1f"]];
 await db.query('BEGIN');
 try{for(const [path,expected] of sources){const b=await readFile(root+path);assert.equal(createHash('sha1').update(Buffer.from('blob '+b.length+'\0')).update(b).digest('hex'),expected,'Candidate drift: '+path);await db.query(b.toString('utf8'));}await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}
 await db.query("notify pgrst, 'reload schema'");
 const owner=await account('owner',true),other=await account('other'),admin=await account('admin');
 await db.query('insert into public.platform_admins(user_id) values($1)',[admin.id]);
 const ids={};for(const type of ['restaurant','hotel','hybrid']){
  const payload={p_name:'Synthetic Claim Registration '+type,p_type:type,p_request:randomUUID()};
  ids[type]=await call(owner,'bite_create_property',payload);
  assert.equal(await call(owner,'bite_create_property',payload),ids[type]);
 }
 const dir=await call(admin,'bite_admin_property_directory_v1',{p_type:'all',p_search:'Synthetic Claim Registration',p_offset:0});
 assert.equal(dir.total_count,3);
 for(const type of Object.keys(ids)){assert.ok(dir.rows.some(x=>x.id===ids[type]&&x.business_type===type&&x.outlet_count===0));}
 done('Actual public Auth signup and email-confirmed native login, three property types, registration replay and real Admin directory');
 const prop=ids.restaurant,payload={p_property:prop,p_request:randomUUID()};
 const claim=await call(owner,'bite_request_outlet_claim_v1',payload);
 assert.equal(claim.property_id,prop);assert.equal(claim.status,'Open');
 const ticket=expectOK(await api(config,admin,'/rest/v1/owner_support_tickets?id=eq.'+claim.ticket_id+'&select=id,property_id,restaurant_id,owner_id,status,subject'),'Admin canonical support row');
 assert.equal(ticket.length,1);assert.equal(ticket[0].property_id,prop);assert.equal(ticket[0].restaurant_id,null);assert.equal(ticket[0].owner_id,owner.id);
 const own=expectOK(await api(config,owner,'/rest/v1/owner_support_tickets?id=eq.'+claim.ticket_id+'&select=id,status'),'Owner ticket view');assert.equal(own.length,1);
 const events=expectOK(await api(config,admin,'/rest/v1/owner_support_ticket_events?ticket_id=eq.'+claim.ticket_id+'&select=event_kind,actor_id'),'Admin ticket audit');
 assert.equal(events.filter(x=>x.event_kind==='Opened'&&x.actor_id===owner.id).length,1);
 done('Real signed-in property Owner claim reaches existing Admin support queue with actual RLS/audit');
 const [retry,fresh]=await Promise.all([call(owner,'bite_request_outlet_claim_v1',payload),call(owner,'bite_request_outlet_claim_v1',{p_property:prop,p_request:randomUUID()})]);
 assert.equal(retry.ticket_id,claim.ticket_id);assert.equal(fresh.ticket_id,claim.ticket_id);
 const state=await call(owner,'bite_outlet_claim_status_v1',{p_property:prop});assert.equal(state.ticket_id,claim.ticket_id);assert.equal(state.linked,false);
 const foreign=expectOK(await api(config,other,'/rest/v1/owner_support_tickets?id=eq.'+claim.ticket_id+'&select=id'),'Foreign RLS query');assert.equal(foreign.length,0);
 for(const actor of [null,other,admin]){const response=await api(config,actor,'/rest/v1/rpc/bite_request_outlet_claim_v1',{method:'POST',body:{p_property:prop,p_request:randomUUID()}});assert.equal(response.ok,false);}
 const after=(await db.query("select (select count(*)::int from public.bite_property_outlets where property_id=any($1::uuid[])) outlets,(select count(*)::int from public.owner_support_tickets where property_id=$2) tickets,(select count(*)::int from private.bite_public_presence_events_v1 where property_id=any($1::uuid[])) publication_events",[Object.values(ids),prop])).rows[0];
 assert.deepEqual(after,{outlets:0,tickets:1,publication_events:0});
 done('Native HTTP parallel retries and cross-tenant/anonymous/Admin denial; no outlet, consent or publication mutation');
 await evidence('v1-combined-owner-claim',{status:'passed',checks,oldTestsRerun:0,scope:'disposable native Auth/REST and actual reviewed support schema; no real ownership evidence or mapping'});
 console.log('V1_COMBINED_OWNER_CLAIM_NATIVE_3_PASS');
}catch(e){await evidence('v1-combined-owner-claim',{status:'failed',checks,oldTestsRerun:0});throw e}finally{await db.end()}
