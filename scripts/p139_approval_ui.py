"""P139 only. Exercise the actual Super Admin event handlers without a network or credentials."""
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

SOURCE=Path(__file__).resolve().parents[1]/"assets/super-admin-workspace.js"
FIXTURE="""scenario=>{
 const state=window.audit={reads:0,writes:0,confirmations:0,wrong:[],scenario};
 const job={id:'j',order_id:'o',customer_id:'c',restaurant_id:'r',status:'pending_approval',attempts:0,
  approved_at:null,approved_by:null,auto_authorized_at:null,auto_rule:null,amount:'48.60',
  provider_refund_id:'bite_rf_'+'b'.repeat(32),provider_checked_at:'2026-01-01',updated_at:'2026-01-01',provider_status:'NOT_INITIATED'};
 const order={id:'o',order_code:'CHECK-1',customer_id:'c',restaurant_id:'r',is_demo:false,channel:'Own Platform',status:'Cancelled',amount:48.6};
 const ledger={id:'f',order_id:'o',restaurant_id:'r',is_demo:false,channel:order.channel,currency:'INR',payment_status:'paid',
  settlement_status:'not_ready',refund_amount_actual:'0.00',customer_payable_amount:48.6};
 const user={id:'admin'};
 if(scenario==='missing-ledger-amount')ledger.refund_amount_actual=null;
 if(scenario==='other-restaurant')job.restaurant_id='other';
 if(scenario==='fractional-paise')job.amount='48.601';
 if(scenario==='prior-attempt')job.attempts=1;
 if(scenario==='paid-out')ledger.settlement_status='paid';
 if(scenario==='auto-job')job.auto_authorized_at=job.updated_at;
 if(scenario==='approved')job.status='approved';
 const record={bite_refund_jobs:job,orders:order,order_financials:ledger};
 window.confirm=text=>{state.confirmations++;state.text=text;return scenario!=='cancel'};
 const sb={from(table){
  const q={select(){return q},eq(){return q},order(){return q},range(){return {data:table==='bite_refund_jobs'?[job]:[]}},
   limit(){return {data:scenario==='settled-during-check'?[{order_financial_id:'f'}]:[]}},
   single(){return {data:structuredClone(record[table])}},maybeSingle(){return q.single()},
   then(resolve){resolve({data:[]})}};
  return q;
 },auth:{getUser(){return {data:{user:scenario==='other-session'?{id:'other'}:user}}}},
 functions:{async invoke(name,{body}){
  if(name!=='bite-auto-refund'||body.action!=='preflight'||body.order_id!=='o')state.wrong.push('unexpected function');
  state.reads++;
  if(scenario==='stale')job.updated_at='2026-01-02';
  if(scenario==='changed-ref')job.provider_refund_id='bite_rf_'+'a'.repeat(32);
  if(scenario==='changed-order')order.status='Completed';
  if(scenario==='other-actor')user.id='other';
  if(scenario==='navigation')BiteSuperAdmin.clear();
  if(scenario==='offline')return {error:'network'};
  await new Promise(resolve=>setTimeout(resolve,8));
  return {data:{status:'preflight',result:'PAID_MATCHES_NO_REFUND',refund_sent:false,
   refund_created:scenario==='incomplete'?undefined:false,live_refunds_enabled:scenario==='auto-enabled',
   existing_refund_count:scenario==='duplicate'?1:0,existing_refund_status:null}};
 }},async rpc(name,args){
  if(name!=='bite_admin_refund_decision'||args.p_job_id!==job.id||args.p_approve!==true||!args.p_note)state.wrong.push('unexpected RPC');
  state.writes++;
  if(scenario==='lost-reply')throw Error('lost');
  Object.assign(job,{status:'approved',approved_at:'2026-01-02',approved_by:scenario==='readback-mismatch'?'someone':'admin'});
  return {data:null};
 }};
 BiteSuperAdmin.init({sb,getAccess:()=>({role:'super_admin',isPlatformAdmin:true}),getUser:()=>user,getState:()=>({restaurants:[]})});
 return BiteSuperAdmin.open('financials');
}"""
hidden=['missing-ledger-amount','other-restaurant','fractional-paise','prior-attempt','auto-job','paid-out','approved']
blocked=['offline','duplicate','incomplete','auto-enabled','other-session','stale','changed-ref','changed-order','settled-during-check']
aborted=['other-actor','navigation','cancel']
unknown=['lost-reply','readback-mismatch']
cases=hidden+blocked+aborted+unknown+['success']
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH') or None)
    page=browser.new_page(viewport={'width':360,'height':800},offline=True)
    page.set_default_timeout(3000)
    failures=[]
    page.on("pageerror",lambda e:failures.append(str(e)))
    page.on("request",lambda r:failures.append("unexpected network"))
    for case in cases:
        page.goto("about:blank")
        page.set_content('<div id="mainApp"><div class="main"><div class="content"><section id="financials"></section></div></div></div>')
        page.add_script_tag(content=SOURCE.read_text())
        page.evaluate(FIXTURE,case)
        page.locator('[data-sa-tab=refunds]').click()
        page.locator('[data-sa-action=detail]').click()
        page.get_by_text('Refund details',exact=True).wait_for()
        btn=page.locator('[data-sa-action=approve-refund]')
        assert btn.count()==int(case not in hidden),case
        if case not in hidden:
            btn.evaluate("b=>{b.click();if(b.disabled)b.dispatchEvent(new MouseEvent('click',{bubbles:true}))}")
            if case in blocked+unknown+['success']:
                pattern='Approval blocked' if case in blocked else 'Decision unconfirmed' if case in unknown else 'Super Admin approval recorded'
                page.wait_for_function("s=>document.querySelector('#saMessage')?.textContent.startsWith(s)",arg=pattern)
            elif case!='cancel':
                page.wait_for_timeout(60)
        result=page.evaluate('audit')
        assert not failures and not result['wrong'],(case,failures,result)
        assert result['writes']==int(case in unknown+['success']), (case,result)
        assert result['reads']==int(case not in hidden+['cancel']), (case,result)
        if case not in hidden:
            assert result['confirmations']==1 and '48.60' in result['text'] and 'CHECK-1' in result['text'],case
        if case in unknown:
            assert btn.is_disabled(),case
        if case=='success':
            assert not btn.count() and 'No refund sent' in page.locator('#saMessage').inner_text()
    browser.close()
    print("P139_APPROVAL_UI_PASS",len(cases),"cases, offline Chromium, simulated responses, zero provider requests")
