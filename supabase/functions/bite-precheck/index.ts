import {createClient} from 'npm:@supabase/supabase-js@2.119.0';
import {validate} from './validation.mjs';
const origin=Deno.env.get('BITE_PC_ORIGIN')||'https://biteos.pages.dev';
const headers={'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'content-type','Access-Control-Allow-Methods':'POST, OPTIONS','Cache-Control':'no-store','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
Deno.serve(async req=>{
 const denied=()=>Response.json({unavailable:true},{status:400,headers});
 if(req.headers.get('origin')!==origin)return denied();
 if(req.method==='OPTIONS')return new Response(null,{headers,status:204});
 if(req.method!=='POST'||!req.body||req.headers.get('content-type')?.split(';')[0]!=='application/json')return denied();
 try{
 const reader=req.body.getReader(),decoder=new TextDecoder();
 let n=0,text='';
 for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>960000){await reader.cancel();return denied()}text+=decoder.decode(value,{stream:true})}
 const args=validate(JSON.parse(text+decoder.decode()));
 const client=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data,error}=await client.rpc('bite_pc_guest',args);
 return error?denied():Response.json(data,{headers});
 }catch{return denied()}
});
