// Offline mock-only checks. No network, accounts, transactions or production data.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const code = fs.readFileSync(process.argv[2] || `${__dirname}/client.js`, 'utf8');
const prop = '00000000-0000-4000-8000-000000000001';
const readName = 'bite_hotel_cutover_preparation_read_v1';
const commandName = 'bite_hotel_cutover_preparation_command_v1';
const refresh = 'Refresh verified preparation status';
const submit = 'Record consent for future cutover';
const approve = 'Approve preparation';
const confirm = 'Confirm future cutover';
const withdraw = 'Withdraw preparation consent';
const abort = 'Abort preparation';
const wait = () => new Promise(resolve => setImmediate(resolve));
const base = (role, revision, state, stopped) => ({version:1,mode:'preparation_only',property_id:prop,actor_role:role,name:'Mock',revision,state,ready:true,advancement_stopped:stopped,public_route_changed:false,public_visibility_verified:false,legacy_withdrawal_requires_separate_action:true});
function node(tag){return {tag,textContent:'',children:[],isConnected:true,handlers:{},append(...x){this.children.push(...x)},replaceChildren(...x){this.children=x},setAttribute(){},addEventListener(k,v){this.handlers[k]=v}};}
async function setup(first, role=first.actor_role, handler){
  const target=node('root'); const calls=[]; let state=first, active=true, confirmation=true;
  const window={confirm:()=>confirmation};
  vm.runInNewContext(code,{window,document:{createElement:node}});
  const client={rpc:async (name,args)=>{calls.push({name,args}); if(name===readName)return {data:state}; assert.equal(name,commandName); if(handler)return handler(args,s=>state=s); throw Error('unexpected write');}};
  const dispose=window.BiteHotelCutoverStopFenceReview.mount(target,{client,propertyId:prop,role,isCurrent:()=>active});
  await wait();
  const buttons=()=>target.children.filter(n=>n.tag==='button').map(n=>n.textContent);
  const button=label=>target.children.find(n=>n.tag==='button'&&n.textContent===label);
  const click=async label=>{const b=button(label);assert.ok(b,label);await b.handlers.click();await wait()};
  return {target,calls,buttons,button,click,dispose,setActive:v=>active=v,setConfirmation:v=>confirmation=v,setState:v=>state=v};
}
for(const [title,role,rev,state,enabled,stopped] of [
 ['owner initial','owner',0,'not_started',[refresh,submit],[refresh]],
 ['owner reviewed','owner',2,'admin_reviewed',[refresh,confirm,withdraw],[refresh,withdraw]],
 ['admin pending','admin',1,'consent_recorded',[refresh,approve,abort],[refresh,abort]],
 ['owner confirmed','owner',3,'confirmed_for_cutover',[refresh,withdraw],[refresh,withdraw]]
]){
 test(title+' stop disables advancement only',async()=>{
  const x=await setup(base(role,rev,state,false)); assert.deepEqual(x.buttons(),enabled);
  x.setState(base(role,rev,state,true)); await x.click(refresh);assert.deepEqual(x.buttons(),stopped);
  assert.ok(x.target.children.some(n=>n.textContent.includes('Cutover preparation stopped.')));
  assert.equal(x.calls.filter(c=>c.name===commandName).length,0);
 });
}
for(const [title,flag] of [['missing',undefined],['malformed','false']])test(title+' stop flag fails closed',async()=>{const x=await setup(base('owner',0,'not_started',flag));assert.deepEqual(x.buttons(),[refresh]);assert.ok(x.target.children.some(n=>n.textContent.includes('Preparation status unavailable')));});
test('stale button blocked by server, refresh only, no retry',async()=>{
 const x=await setup(base('owner',2,'admin_reviewed',false),'owner',(_,set)=>{set(base('owner',2,'admin_reviewed',true));return {error:{code:'55000'}}});
 const stale=x.button(confirm);await x.click(confirm);assert.deepEqual(x.buttons(),[refresh,withdraw]);await stale.handlers.click();await wait();assert.equal(x.calls.filter(c=>c.name===commandName).length,1);assert.equal(x.calls.filter(c=>c.name===readName).length,2);
});
for(const [role,rev,state,label,action] of [['owner',2,'admin_reviewed',withdraw,'withdraw'],['admin',1,'consent_recorded',abort,'abort']])test('authorized '+action+' retained under stop',async()=>{
 const x=await setup(base(role,rev,state,true),role,(args,set)=>{assert.equal(args.p_action,action);assert.equal(args.p_expected,rev);set(base(role,rev+1,'preparation_aborted',true));return {data:{version:1,mode:'preparation_only',property_id:prop,revision:rev+1,state:'preparation_aborted',public_route_changed:false,public_visibility_verified:false}}});
 await x.click(label);assert.deepEqual(x.buttons(),[refresh]);assert.equal(x.calls.filter(c=>c.name===commandName).length,1);
});
test('wrong-property read fails closed',async()=>{const x=await setup({...base('owner',0,'not_started',false),property_id:'00000000-0000-4000-8000-000000000002'});assert.deepEqual(x.buttons(),[refresh]);});
test('stale action after context invalidation does not call server',async()=>{const x=await setup(base('owner',0,'not_started',false));const b=x.button(submit);x.setActive(false);await b.handlers.click();assert.equal(x.calls.length,1);});
