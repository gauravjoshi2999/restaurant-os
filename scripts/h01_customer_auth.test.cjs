'use strict';
// Run only the Pages projection and its customer navigation code. No service requests.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const vm = require('node:vm');

test('Pages direct login has one exact callback and restores only a fresh tab hint', () => {
  const base = 'https://bite-ci-synthetic.pages.dev/restaurant-os/customer';
  const id = '10000000-0000-4000-8000-000000000001';
  const direct = '?direct=1&restaurant=' + id;
  const page = execFileSync('python3', ['-c', [
    'from h01_pages_links import project_customer_auth, Path',
    'from sys import argv',
    'print(project_customer_auth(Path("../customer.html").read_text(encoding="utf-8"), argv[1]))'
  ].join('\n'), new URL(base).origin], {cwd:__dirname, encoding:'utf8'});
  assert.ok(page.includes("const redirectTo=bitePagesCustomerRedirect('google')"));
  assert.ok(page.includes("resetPasswordForEmail(email,{redirectTo:bitePagesCustomerRedirect('recovery')"));
  assert.ok(page.includes("emailRedirectTo:bitePagesCustomerRedirect('signup')"));
  const start = page.indexOf('const bitePagesCustomerRedirect =');
  const end = page.indexOf('if(BITE_SANDBOX_CHECKOUT)', start);
  assert.ok(start > 0 && end > start);
  const source = page.slice(start, end);
  const saved = new Map();
  const sessionStorage = {
    getItem:k=>saved.get(k), setItem:(k,v)=>saved.set(k,v), removeItem:k=>saved.delete(k)
  };
  function load(url) {
    const location = new URL(url);
    const history = {replaceState:(_,__,u)=>{location.href = new URL(u,location).href;}};
    const document = {documentElement:{classList:{add(){}}}, querySelector:()=>null};
    const window = {supabase:{createClient:()=>({})}};
    return vm.runInNewContext(source + '\n({redirect:bitePagesCustomerRedirect, id:BITE_DIRECT_RESTAURANT_ID, url:location.href})',
      {location, window, document, history, sessionStorage, URLSearchParams, SUPABASE_URL:null, SUPABASE_KEY:null});
  }
  const open = flow => load(base + direct + '&discard=anything').redirect(flow);
  for (const flow of ['google','signup','recovery']) {
    assert.equal(open(flow), base);
    const record = JSON.parse([...saved.values()][0]);
    assert.deepEqual(record, {id, at:record.at, flow});
    const callback = load(base + '?code=opaque%2Bvalue');
    assert.equal(callback.id, id);
    assert.equal(callback.url, base + '?code=opaque%2Bvalue&' + direct.slice(1));
    assert.equal(load(base + '?code=replay').id, null);
  }
  open('google');
  assert.equal(load(base + '#error=access_denied').url, base + direct + '#error=access_denied');
  for (const suffix of ['', '?live_checkout_return=ignored', '#room=ignored', '?code=a&code=b',
    '?code=a&live_checkout_return=ignored', '#error=expired&type=recovery']) {
    open('google');
    assert.equal(load(base + suffix).url, base + suffix);
  }
  open('signup');
  const [key, value] = [...saved][0];
  for (const at of [Date.now()-1800001, Date.now()+60000]) {
    saved.set(key, JSON.stringify({...JSON.parse(value), at}));
    assert.equal(load(base + '?code=expired').id, null);
  }
  assert.throws(()=>load(base.replace('https://','https://preview.')).redirect('google'));
});
