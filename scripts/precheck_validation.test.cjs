const {test}=require('node:test'),assert=require('node:assert/strict');
test('guest pre-check-in consent, masking, privacy and stage boundaries',async()=>{
 const {validate}=await import('../supabase/functions/bite-precheck/validation.mjs');
 const data={notice:'0'.repeat(64),name:'Example',phone:'0000000000',city:'Example',country:'India',time:'12:00',request:'',companions:[],policy:true,privacy:true,masked:true,idType:'Aadhaar',last4:'0000'};
 const body={action:'submit',token:'a'.repeat(64),revision:'00000000-0000-4000-8000-000000000000',data};
 for(const key of ['policy','privacy','masked'])assert.throws(()=>validate({...body,data:{...data,[key]:false}}));
 for(const extra of [{action:'approve'},{front:'image'},{token:''},{data:{...data,last4:'000000000000'}},{data:{...data,country:'France'}},{data:{...data,request:'0000 0000 0000'}}])assert.throws(()=>validate({...body,...extra}));
 const clean=validate({...body,data:{...data,property_id:'ignored',stay:'ignored',phase:'approved'}});
 assert.deepEqual(clean.p_data,data);assert.equal(clean.p_front,null);
});
