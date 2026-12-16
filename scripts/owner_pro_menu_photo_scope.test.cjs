const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const src=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-restaurant.js'),'utf8');
function slice(start,end){const a=src.indexOf(start),b=src.indexOf(end,a+start.length);assert.ok(a>=0&&b>a,'source boundaries: '+start);return src.slice(a,b);}
const listReset=slice("route('menu',",'\n').length; // verify list route exists
const listLine=src.split('\n').findIndex(l=>l.startsWith("route('menu',"));
assert.ok(listReset>0&&listLine>=0);
const reset=src.split('\n')[listLine+1];
assert.match(reset,/menuEditor=null;/);
const editor=slice('let menuEditor=null','\nfunction variantRow(').trimEnd();
const clear=slice('function clear(){','\n');
const handlers=slice("on('r-photo-file',",'\nasync function publishPhoto(').trimEnd();
const source=editor+'\n'+clear+'\n'+handlers+'\nfunction listMenu(){'+reset+'}\n({getEditor,clear,listMenu})';
function fixture(){
 const R={menu:[{id:'a',photo:'https://example.invalid/a.jpg'},{id:'b',photo:'https://example.invalid/b.jpg'}]},actions={},created=[],revoked=[],preview={innerHTML:''};
 let scope={key:'scope1'},allowed=true;
 const A={p:{id:'a'},view:'menu-item',_navigationSequence:1,scope:()=>scope,current:s=>s===scope,can:permission=>permission==='menu'&&allowed,uid:p=>p+'-synthetic'};
 const ctx={R,A,stopOrderClock:()=>{},stopPendingRing:()=>{},product:id=>R.menu.find(x=>x.id===id),on:(id,fn)=>actions[id]=fn,checkPhoto:f=>f.check,e:String,art:x=>x.photo||'empty',document:{getElementById:()=>preview},URL:{createObjectURL:f=>{const u='blob:'+f.name;created.push(u);return u;},revokeObjectURL:u=>revoked.push(u)}};
 const api=vm.runInNewContext(source,ctx);api.getEditor();
 function pick(name){let resolve,reject;const file={name,check:new Promise((r,j)=>{resolve=r;reject=j;})};const done=actions['r-photo-file']({}, {files:[file]});return{file,done,resolve,reject};}
 return {R,A,created,revoked,preview,pick,remove:()=>actions['r-photo-remove'](),editor:api.getEditor,clear:api.clear,list:api.listMenu,changeScope:()=>scope={key:'scope2'},revoke:()=>allowed=false};
}
async function valid(f,name){const p=f.pick(name);p.resolve();await p.done;return p.file;}
function untouched(f){assert.equal(f.R.photoFile??null,null);assert.equal(f.created.length,0);}
test('latest selection wins when old validation completes last',async()=>{const f=fixture(),old=f.pick('old'),fresh=f.pick('fresh');fresh.resolve();await fresh.done;old.resolve();await old.done;assert.equal(f.R.photoFile,fresh.file);assert.equal(f.editor().data.photo,'blob:fresh');assert.deepEqual(f.created,['blob:fresh']);});
test('remove invalidates pending selection',async()=>{const f=fixture(),old=f.pick('old');f.remove();old.resolve();await old.done;untouched(f);assert.equal(f.R.photoRemove,true);assert.equal(f.editor().data.photo,'');});
test('late selection cannot attach to another dish',async()=>{const f=fixture(),old=f.pick('old');f.A.p.id='b';f.A._navigationSequence++;f.editor();old.resolve();await old.done;untouched(f);assert.equal(f.editor().data.photo,'https://example.invalid/b.jpg');});
test('navigation away and back to same dish invalidates old validation',async()=>{const f=fixture(),old=f.pick('old');f.A._navigationSequence+=2;old.resolve();await old.done;untouched(f);});
test('late selection cannot survive changed account/property',async()=>{const f=fixture(),old=f.pick('old');f.changeScope();old.resolve();await old.done;untouched(f);});
test('late selection cannot survive revoked menu permission',async()=>{const f=fixture(),old=f.pick('old');f.revoke();old.resolve();await old.done;untouched(f);});
test('stale invalid file cannot interrupt newer valid preview',async()=>{const f=fixture(),old=f.pick('invalid');const fresh=await valid(f,'fresh');old.reject(Error('invalid image'));await old.done;assert.equal(f.R.photoFile,fresh);assert.deepEqual(f.created,['blob:fresh']);});
test('pending validated file does not leak to another dish',async()=>{const f=fixture();await valid(f,'first');f.A.p.id='b';f.editor();assert.equal(f.R.photoFile,null);assert.equal(f.R.photoURL,null);assert.equal(f.R.photoRemove,false);assert.deepEqual(f.revoked,['blob:first']);assert.equal(f.editor().data.photo,'https://example.invalid/b.jpg');});
test('pending removal does not leak to another dish',()=>{const f=fixture();f.remove();f.A.p.id='b';f.editor();assert.equal(f.R.photoRemove,false);assert.equal(f.editor().data.photo,'https://example.invalid/b.jpg');});
test('cancel to menu discards pending photo and preview URL',async()=>{const f=fixture();await valid(f,'first');f.list();assert.equal(f.R.photoFile,null);assert.equal(f.R.photoURL,null);assert.deepEqual(f.revoked,['blob:first']);});
test('workspace clear discards pending file and removal flag',async()=>{const f=fixture();await valid(f,'first');f.clear();assert.equal(f.R.photoFile,null);assert.equal(f.R.photoURL,null);assert.equal(f.R.photoRemove,false);assert.deepEqual(f.revoked,['blob:first']);});
test('workspace clear invalidates in-flight validation even before route changes',async()=>{const f=fixture(),old=f.pick('old');f.clear();old.resolve();await old.done;untouched(f);});
test('invalid current replacement keeps previous valid photo',async()=>{const f=fixture(),file=await valid(f,'first'),bad=f.pick('bad');bad.reject(Error('invalid image'));await assert.rejects(bad.done,/invalid image/);assert.equal(f.R.photoFile,file);assert.equal(f.editor().data.photo,'blob:first');assert.deepEqual(f.revoked,[]);});
test('valid selection and explicit remove still work',async()=>{const f=fixture();const file=await valid(f,'first');assert.equal(f.R.photoFile,file);assert.equal(f.editor().data.photo,'blob:first');f.remove();assert.equal(f.R.photoFile,null);assert.equal(f.R.photoRemove,true);assert.equal(f.editor().data.photo,'');assert.deepEqual(f.revoked,['blob:first']);});
