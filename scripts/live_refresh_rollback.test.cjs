'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../assets/bite-live-refresh.js'),'utf8');
const current='b'.repeat(40),previous='a'.repeat(40),newer='c'.repeat(40);
function harness({built=current,scope='partner',hidden=false}={}){
 let sha=built,offline=false,failed=false,notices=[],navigation=[],reads=[],listeners={};
 let doc;
 const element=tag=>({tag,id:'',style:{},children:[],setAttribute(){},append(...nodes){this.children.push(...nodes)},remove(){notices=notices.filter(n=>n!==this)}});
 doc={hidden,querySelector:()=>({content:built}),createElement:element,getElementById:id=>notices.find(n=>n.id===id)||null,
  addEventListener:(name,fn)=>listeners[name]=fn,body:{appendChild:n=>notices.push(n)}};
 const url=new URL('https://example.invalid/restaurant-os/?bite_app='+scope+'&keep=1#work');
 const location={search:url.search,href:url.href,replace:v=>navigation.push(v)};
 const fetch=async(u,options)=>{reads.push([u,options.cache]);if(offline)throw Error('synthetic offline');return{ok:!failed,json:async()=>({sha})}};
 vm.runInNewContext(source,{document:doc,window:{addEventListener:(name,fn)=>listeners[name]=fn},location,URL,URLSearchParams,fetch,Date,setInterval(){},setTimeout(){}});
 return {doc,async check(value){sha=value;await listeners.focus?.()},setOffline(v){offline=v},setFailed(v){failed=v},notice:()=>notices[0],count:()=>notices.length,navigation,reads};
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
