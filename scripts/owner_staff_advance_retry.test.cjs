const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { webcrypto, randomUUID } = require('node:crypto');
const core = fs.readFileSync(process.env.BITE_P119_CORE || path.join(__dirname,'../assets/owner-pro-core.js'),'utf8');
const operations = fs.readFileSync(process.env.BITE_P119_OPERATIONS || path.join(__dirname,'../assets/owner-pro-operations.js'),'utf8');
const start = core.indexOf('      async idempotent('), stop = core.indexOf('      hasPendingRequest(',start);
const opStart = operations.indexOf('  async function execute(action,payload'), opStop = operations.indexOf('  for(const [name,action] of Object.entries(commandNames))',opStart);
assert.ok(start>=0 && opStart>=0);
const method = core.slice(start,stop<0?core.length:stop);
const execute = operations.slice(opStart,opStop<0?operations.length:opStop);
function fixture(){
  const storage=new Map(), ledger=new Map(), calls=[];
  let response='exact', confirmed=0;
  const root={crypto:webcrypto,localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}};
  const A={scope:()=>({userId:'owner',propertyId:'property',restaurantId:'outlet'}),assertCurrent:()=>{},uid:randomUUID,
    mutate:async(_key,operation)=>{const value=await operation();confirmed++;return value;},
    rpc:async(_name,args)=>{
      const id=args.p_request;calls.push(id);
      if(response==='rejected')throw Object.assign(Error('Invalid amount'),{code:'22023'});
      if(!ledger.has(id))ledger.set(id,args.p_payload.amount);
      if(response==='lost')throw Error('Connection lost after commit');
      if(response==='null')return null;
      if(response==='empty')return {};
      if(response==='foreign')return {id:'different-request'};
      return {id};
    }};
  const context=vm.createContext({A,O:{ready:true},root,TextEncoder});
  vm.runInContext('Object.assign(A,({'+method+'}));\n'+execute+'\nthis.run=execute;',context);
  const payload={id:'staff',amount:'100',month:'2026-12',day:'2026-12-05',method:'cash',reference:'Synthetic advance'};
  return {storage,ledger,calls,payload,run:(p=payload)=>context.run('staff_advance',p),set:v=>{response=v;},confirmed:()=>confirmed};
}
for(const shape of ['null','empty','foreign'])test('P119 ambiguous '+shape+' response retains exact advance request and replays once',async()=>{
  const f=fixture();f.set(shape);await assert.rejects(f.run(),/not confirmed/i);
  assert.equal(f.storage.size,1);assert.equal(f.ledger.size,1);assert.equal(f.confirmed(),0);
  f.set('exact');const result=await f.run();assert.equal(result.id,f.calls[0]);assert.equal(f.calls[1],f.calls[0]);
  assert.equal(f.ledger.size,1);assert.equal(f.storage.size,0);assert.equal(f.confirmed(),1);
});
test('P119 ambiguous response blocks changed amount before another write',async()=>{
  const f=fixture();f.set('null');await assert.rejects(f.run(),/not confirmed/i);f.set('exact');
  await assert.rejects(f.run({...f.payload,amount:'200'}));assert.equal(f.calls.length,1);assert.equal(f.ledger.size,1);assert.equal(f.storage.size,1);
});
test('P119 lost transport replays original request exactly once',async()=>{
  const f=fixture();f.set('lost');await assert.rejects(f.run(),/Connection lost/);f.set('exact');await f.run();
  assert.equal(f.calls[0],f.calls[1]);assert.equal(f.ledger.size,1);assert.equal(f.storage.size,0);
});
test('P119 definitive validation rejection clears retry without ledger entry',async()=>{
  const f=fixture();f.set('rejected');await assert.rejects(f.run(),/Invalid amount/);assert.equal(f.storage.size,0);assert.equal(f.ledger.size,0);
});
test('P119 exact response confirms and clears retry',async()=>{
  const f=fixture();const result=await f.run();assert.equal(result.id,f.calls[0]);assert.equal(f.storage.size,0);assert.equal(f.ledger.size,1);assert.equal(f.confirmed(),1);
});
