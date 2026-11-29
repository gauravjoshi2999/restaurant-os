/* Bite Super Admin — source-backed, read-only pilot release gate.
 * Aggregate row counts are NOT evidence of Cashfree bank settlement,
 * refund bank credit, or native Android notification delivery. */
(function(root){
  'use strict';
  const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const ISSUE_URL='https://github.com/gauravjoshi2999/restaurant-os/issues/124';
  async function count(client,table,filters=[],columns='id'){
    if(!client?.from)throw Error('Authenticated source unavailable');
    let query=client.from(table).select(columns,{count:'exact',head:true});
    for(const [method,...args] of filters){
      if(!['eq','in','not'].includes(method)||typeof query[method]!=='function')throw Error('Invalid source filter');
      query=query[method](...args);
    }
    const {count:total,error}=await query;
    if(error)throw Error('Could not verify '+table);
    if(!Number.isSafeInteger(total)||total<0)throw Error('Incomplete '+table+' count');
    return total;
  }
  async function load(client,isCurrent){
    if(typeof isCurrent!=='function'||!isCurrent())throw Error('Admin session unavailable');
    const refunds=[
      ['eq','orders.channel','Own Platform'],['eq','orders.is_demo',false],
      ['in','status',['pending_approval','approved','processing','submitted','failed']]
    ];
    const checked=['not','provider_checked_at','is',null];
    const countRefunds=(...filters)=>count(client,'bite_refund_jobs',[...refunds,...filters],'id,orders!inner()');
    const [providerChecks,settlements,refundsAwaiting,refundsChecked,refundsNotInitiated]=await Promise.all([
      count(client,'bite_provider_checks'),
      count(client,'restaurant_settlements'),
      countRefunds(),
      countRefunds(checked),
      countRefunds(checked,['eq','provider_status','NOT_INITIATED'])
    ]);
    if(!isCurrent())throw Error('Admin session changed');
    const refundProgress=refundsNotInitiated<=refundsChecked&&refundsChecked<=refundsAwaiting
      ?{checked:refundsChecked,notInitiated:refundsNotInitiated}:null;
    return {providerChecks,settlements,refundsAwaiting,refundProgress};
  }
  function render(data){
    const stat=(heading,value,note)=>'<div class="sa-pilot-stat"><small>'+esc(heading)+'</small><strong>'+
       esc(Number.isSafeInteger(value)?value:'Unavailable')+'</strong><span>'+esc(note)+'</span></div>';
    const review=(tab,label)=>'<button type="button" class="btn secondary" data-sa-attention="financials" data-filter="'+tab+'">'+label+'</button>';
    const progress=data?.refundProgress;
    const refundNote=progress&&data.refundsAwaiting>0
      ?progress.checked+' of '+data.refundsAwaiting+' checked with Cashfree · '+progress.notInitiated+' reported as not initiated'
      :data?.refundsAwaiting===0?'No website refunds need follow-up.':'Refund check progress is unavailable. Refresh to retry.';
    return '<section class="sa-card sa-pilot" aria-label="Pilot launch readiness" data-sa-pilot-readiness>'+
       '<div class="sa-pilot-head"><h2>Pilot Launch Readiness</h2>'+
       '<p>Bank reconciliation and signed-in device checks are pending.</p></div>'+
       '<div class="sa-pilot-stats">'+
       stat('Saved Cashfree checks',data?.providerChecks,'Review collections and match merchant deposits to bank records.')+
       stat('Restaurant settlement records',data?.settlements,'Match restaurant payouts to bank records.')+
       stat('Refunds awaiting follow-up',data?.refundsAwaiting,refundNote)+
       '</div><div class="sa-pilot-actions">'+review('payments','Review payments')+
       review('settlements','Review pending settlements')+review('refunds','Review refunds')+'</div>'+
       '<a class="sa-pilot-link" target="_blank" rel="noopener noreferrer" href="'+ISSUE_URL+
       '">View pilot acceptance checklist</a></section>';
  }
  async function mount({client,container,isCurrent}={}){
    if(!container||typeof isCurrent!=='function'||!isCurrent())return;
    container.textContent='Checking pilot evidence from verified Admin sources…';
    try{
      const result=await load(client,isCurrent);
      if(!isCurrent())return;
      container.innerHTML=render(result);
    }catch(e){
      if(!isCurrent())return;
      container.innerHTML='<section class="sa-card sa-pilot" role="status"><h2>Pilot Launch Readiness</h2>'+
       '<p>Could not load pilot evidence. Refresh Home to retry.</p>'+
       '<a class="sa-pilot-link" target="_blank" rel="noopener noreferrer" href="'+ISSUE_URL+
       '">Review the pilot acceptance checklist</a></section>';
    }
  }
  const api={count,load,render,mount};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.BitePilotReadiness=api;
})(typeof window!=='undefined'?window:globalThis);
