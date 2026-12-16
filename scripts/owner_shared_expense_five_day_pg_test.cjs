'use strict';
// Explicit local-only disposable database. Never accepts an application database name.
const fs=require('node:fs'),path=require('node:path'),{randomUUID}=require('node:crypto');
if(process.env.BITE_ALLOW_DISPOSABLE_PG!=='1'||!['127.0.0.1','localhost','::1'].includes(process.env.PGHOST))throw Error('Explicit disposable local PostgreSQL required');
const {Client}=require(process.env.BITE_QA_PG_MODULE||'pg');
const root=path.resolve(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8');
const database='bite_pro_shared_expense_'+randomUUID().replace(/-/g,'');
const quoted='"'+database+'"';
async function main(){
 const admin=new Client({database:'postgres'});let created=false,c;
 await admin.connect();
 try{
  await admin.query('CREATE DATABASE '+quoted);created=true;
  c=new Client({database});await c.connect();
  await c.query(read('scripts/owner_pro_operations_pg_fixture.sql'));
  await c.query(read('supabase/migrations/20261130022055_owner_professional_operations.sql'));
  const parts=read('scripts/owner_shared_expense_five_day_pg_test.sql').split('-- APPLY SHARED EXPENSE CANDIDATE HERE');
  if(parts.length!==2)throw Error('Expected exactly one candidate marker');
  await c.query(parts[0]);
  const patch=read('supabase/owner_shared_expense_projection_candidate.sql');
  await c.query(patch);
  await c.query(patch); // repeated candidate application is safe
  const result=await c.query(parts[1]);
  console.log('PASS shared expense before/after: restaurant 6000 -> 10999, hotel 9349, hybrid 15349, 10 bills, 12 payments, 5 closings, unchanged source hashes');
 }finally{
  try{if(c)await c.end();}finally{try{if(created)await admin.query('DROP DATABASE '+quoted+' WITH (FORCE)');}finally{await admin.end();}}
 }
}
main().catch(e=>{console.error(e);process.exitCode=1;});
