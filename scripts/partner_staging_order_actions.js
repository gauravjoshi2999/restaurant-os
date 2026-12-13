// Isolated Partner QA only; injected into the verified staging entry.
const ownerOrderActionsPending=new Set();
async function acceptAndStartOrder(id){return advanceOrder(id,'Accepted');}
async function advanceOrder(id,next){
 const user=currentUser?.id,restaurant=access.restaurantId,property=access.property?.id;
 const current=()=>!!user&&currentUser?.id===user&&access.role==='owner'&&access.restaurantId===restaurant&&access.property?.id===property;
 if(!current()||!restaurant||!['Accepted','Rejected'].includes(next)||ownerOrderActionsPending.has(id))return false;
 const eligible=()=>state.orders.find(o=>o.id===id&&o.restaurant===restaurant&&o.status==='Received'&&/^QA19-[AR]$/.test(o.code)&&o.amount===0&&o.isDemo===false&&o.channel==='Own Platform'&&o.customerNote==='Staging QA only - INR 0 - no customer or payment');
 if(!eligible()||!BiteOwnerOrderBurst.paidOrderIds(state.financials,restaurant).has(id))return false;
 ownerOrderActionsPending.add(id);
 try{
  let note=null;
  if(next==='Rejected'){
   const reason=await BiteOwnerOrders.requestReason(document,next);
   if(typeof reason!=='string'||!reason.trim())return false;
   note=reason.trim().slice(0,240);
  }
  if(!current()||!eligible()||!BiteOwnerOrderBurst.paidOrderIds(state.financials,restaurant).has(id))return false;
  const {data,error}=await sb.rpc('bite_owner_notification_order_action',{p_order_id:id,p_restaurant_id:restaurant,p_action:next,p_reason:note});
  if(!current())return false;
  if(error||data?.ok!==true||data.status!==next||data.order_id!==id){
   alert('Order action not confirmed. Refresh and verify.');return false;
  }
  showOrderLiveToast('Test order '+next+' successfully.');
  return true;
 }catch(err){if(current())alert('Order action not confirmed. Refresh and verify.');return false;}
 finally{
  try{if(current())await loadCloudData();}catch(err){console.warn('QA refresh failed');}
  ownerOrderActionsPending.delete(id);
 }
}
