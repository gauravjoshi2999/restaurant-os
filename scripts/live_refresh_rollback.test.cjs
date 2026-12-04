'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/bite-live-refresh.js'),'utf8');
const current='b'.repeat(40),previous='a'.repeat(40),newer='c'.repeat(40);
function harness({built=current,scope='partner',hidden=false,withAbort=true}={}){
 let sha=built,offline=false,failed=false,notices=[],navigation=[],reads=[],listeners={};
 let doc,stall,releaseStall,timerId=0;const timers=new Map(),signals=[];
 const element=tag=>({tag,id:'',style:{},children:[],setAttribute(){},append(...nodes){this.children.push(...nodes)},remove(){notices=notices.filter(n=>n!==this)}});
 doc={hidden,querySelector:()=>({content:built}),createElement:element,getElementById:id=>notices.find(n=>n.id===id)||null,
  addEventListener:(name,fn)=>listeners[name]=fn,body:{appendChild:n=>notices.push(n)}};
 const url=new URL('https://example.invalid/restaurant-os/?bite_app='+scope+'&keep=1#work');
 const location={search:url.search,href:url.href,replace:v=>navigation.push(v)};
 const fetch=async(u,options)=>{
  reads.push([u,options.cache]);signals.push(options.signal);
  if(offline)throw Error('synthetic offline');
  const snapshot=sha,stage=stall;stall=null;
  const response={ok:!failed,json:async()=>stage==='body'?await new Promise(resolve=>{releaseStall=()=>resolve({sha:snapshot})}):({sha:snapshot})};
  if(stage==='fetch')return await new Promise(resolve=>{releaseStall=()=>resolve(response)});
  return response;
 };
 vm.runInNewContext(source,{document:doc,window:{addEventListener:(name,fn)=>listeners[name]=fn},location,URL,URLSearchParams,fetch,Date,
  AbortController:withAbort?AbortController:undefined,setInterval(){},setTimeout(fn,ms){const id=++timerId;timers.set(id,{fn,ms});return id},clearTimeout(id){timers.delete(id)}});
 return {doc,async check(value){sha=value;await listeners.focus?.()},setOffline(v){offline=v},setFailed(v){failed=v},notice:()=>notices[0],count:()=>notices.length,navigation,reads,signals,
  stallNext(stage){stall=stage},expire(){const pending=[...timers].filter(([,t])=>t.ms===8000);assert.equal(pending.length,1);for(const [id,t] of pending){timers.delete(id);t.fn()}},release(){assert.equal(typeof releaseStall,'function');releaseStall()},deadlines:()=>[...timers.values()].filter(t=>t.ms===8000).length};
}
test('P141 old or rolled-back SHA is detected without automatic reload or losing working URL',async()=>{
 for(const scope of ['partner','admin']){
  const h=harness({scope});await h.check(previous);assert.equal(h.count(),1);assert.equal(h.navigation.length,0);
  await h.check(previous);assert.equal(h.count(),1);h.notice().children[1].onclick();
  const u=new URL(h.navigation[0]);assert.equal(u.searchParams.get('bite_web_refresh'),previous.slice(0,12));assert.equal(u.searchParams.get('bite_app'),scope);assert.equal(u.searchParams.get('keep'),'1');assert.equal(u.hash,'#work');
  assert.ok(h.reads.every(([u,c])=>u.startsWith('./bite-deploy-version.json?t=')&&c==='no-store'));
 }
});
test('P141 rollback to the currently open build removes stale update notice without navigation',async()=>{
 const h=harness();await h.check(newer);assert.equal(h.count(),1);const staleButton=h.notice().children[1];
 await h.check(current);assert.equal(h.count(),0);staleButton.onclick();assert.equal(h.navigation.length,0);
 await h.check(newer);assert.equal(h.count(),1);
});
test('P141 dismiss tracks the latest observed release and a later rollback offers the changed release',async()=>{
 const h=harness();await h.check(newer);await h.check(previous);assert.equal(h.count(),1);
 h.notice().children[2].onclick();assert.equal(h.count(),0);await h.check(previous);assert.equal(h.count(),0);
 await h.check(newer);assert.equal(h.count(),1);await h.check(current);assert.equal(h.count(),0);await h.check(previous);assert.equal(h.count(),1);
});
test('P141 invalid marker, offline, failed response, hidden page and unsupported scope do not navigate',async()=>{
 const h=harness();await h.check('bad');await h.check([previous]);assert.equal(h.count(),0);h.setOffline(true);await h.check(previous);assert.equal(h.count(),0);h.setOffline(false);h.setFailed(true);await h.check(previous);assert.equal(h.count(),0);h.setFailed(false);h.doc.hidden=true;await h.check(previous);assert.equal(h.count(),0);h.doc.hidden=false;await h.check(previous);assert.equal(h.count(),1);assert.equal(h.navigation.length,0);
 for(const opts of [{built:'__BITE_BUILD_SHA__'},{scope:'customer'}]){const p=harness(opts);await p.check(previous);assert.equal(p.count(),0);assert.equal(p.navigation.length,0);}
});

test('P141 stalled freshness fetch times out, retries and ignores a late old result',async()=>{
 const h=harness();h.stallNext('fetch');const stuck=h.check(newer);h.expire();await stuck;
 assert.equal(h.signals[0].aborted,true);assert.equal(h.count(),0);assert.equal(h.deadlines(),0);
 await h.check(previous);assert.equal(h.count(),1);h.release();await Promise.resolve();await Promise.resolve();
 h.notice().children[1].onclick();assert.equal(new URL(h.navigation[0]).searchParams.get('bite_web_refresh'),previous.slice(0,12));
 assert.equal(h.deadlines(),0);
});
test('P141 stalled version body times out even without AbortController and no late notice returns',async()=>{
 const h=harness({withAbort:false});h.stallNext('body');const stuck=h.check(newer);
 await Promise.resolve();h.expire();await stuck;assert.equal(h.count(),0);
 await h.check(previous);assert.equal(h.count(),1);await h.check(current);assert.equal(h.count(),0);
 h.release();await Promise.resolve();await Promise.resolve();assert.equal(h.count(),0);assert.equal(h.navigation.length,0);assert.equal(h.deadlines(),0);
});
test('P141 a check that completes while app is hidden does not create a notice',async()=>{
 const h=harness();h.stallNext('fetch');const checking=h.check(newer);h.doc.hidden=true;h.release();await checking;
 assert.equal(h.count(),0);assert.equal(h.deadlines(),0);h.doc.hidden=false;
 await h.check(newer);assert.equal(h.count(),1);assert.equal(h.navigation.length,0);
});
