const reject=()=>{throw Error('Invalid pre check-in')};
function str(value,limit,pattern,optional=false){
 if(typeof value!=='string'||value.length>limit||(!optional&&!value.trim())||/[<>\u0000-\u001f]/.test(value)||limit!==64&&/\d{12}/.test(value.replace(/\D/g,''))||pattern&&!pattern.test(value))reject();
 return value.trim();
}
function photo(value){
 if(typeof value!=='string'||value.length>465000||value.length<64||!/^[A-Za-z0-9+/]+={0,2}$/.test(value))reject();
 const b=atob(value);
 if(!b.startsWith('\xff\xd8\xff')||!b.endsWith('\xff\xd9'))reject();
 return value;
}
export function validate(input){
 const {token,data:d,revision}=input;
 if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))reject();
 const args={p_token:token,p_revision:null,p_data:null,p_front:null,p_back:null};
 if(input.action==='summary')return args;
 if(input.action!=='submit'||typeof revision!=='string'||!/^[a-f0-9-]{36}$/.test(revision)||!d||d.policy!==true||d.privacy!==true||d.masked!==true||!Array.isArray(d.companions)||d.companions.length>24)reject();
 if(!['Aadhaar','Passport','Driving licence','Voter ID'].includes(d.idType))reject();
 const digits=/^[A-Za-z0-9]{4}$/;
 const out={notice:str(d.notice,64,/^[a-f0-9]{64}$/),policy:true,privacy:true,masked:true,name:str(d.name,100),phone:str(String(d.phone||'').replace(/^\+91(?=\d{10}$)/,''),14,/^\+?\d{7,11}$/),city:str(d.city,260),country:str(d.country,60),time:str(d.time,5,/^(?:[01]\d|2[0-3]):[0-5]\d$/),request:str(d.request,320,null,true),companions:d.companions.map(v=>str(v,100)),idType:d.idType,last4:str(d.last4,4,d.idType==='Aadhaar'?/^\d{4}$/:digits)};
 if(d.idType!=='Aadhaar'){args.p_front=photo(input.front);args.p_back=photo(input.back)}
 else if(input.front||input.back)reject();
 if(d.foreign===true||out.country.toLowerCase()!=='india'){
 if(out.idType!=='Passport'||!['visa','oci','exempt'].includes(d.permission))reject();
 const date=x=>{const v=str(x,10,/^\d{4}-\d\d-\d\d$/);if(new Date(v).toISOString().slice(0,10)!==v)reject();return v};
 out.foreign={nationality:out.country,document_type:'passport',document_last4:out.last4,document_expiry:date(d.passportExpiry),visa_status:d.permission,permission_last4:d.permission==='exempt'?'':str(d.visa,4,digits),visa_expiry:d.permission==='visa'?date(d.visaExpiry):''};
 }
 return {...args,p_revision:revision,p_data:out};
}
