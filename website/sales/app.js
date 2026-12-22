"use strict";
const $sales=s=>document.querySelector(s);
const legacyRoutes={platform:'/features/',solutions:'/hotel-restaurant/',tour:'/demo/',orders:'/demo/#orders',pricing:'/pricing/',faq:'/help/',enquiry:'/contact/',about:'/about/',setup:'/start',onboarding:'/start',reliability:'/help/',software:'/features/'};
if(location.pathname==='/'&&Object.hasOwn(legacyRoutes,location.hash.slice(1))) location.replace(legacyRoutes[location.hash.slice(1)]);
const planForm=$sales('#plan-finder');
if(planForm){
 const update=()=>{
  const rooms=Number(planForm.elements.rooms.value), bills=Number(planForm.elements.bills.value), days=Number(planForm.elements.days.value);
  const result=$sales('#plan-result');
  if(!planForm.checkValidity()||![rooms,bills,days].every(Number.isInteger)){result.textContent='Enter valid whole numbers within the stated ranges.';return}
  const total=bills*days, starter=1499+Math.ceil(Math.max(0,total-1000)/500)*199;
  const plan=rooms>60?'Contact BITE':rooms>30?'Pro':rooms>15||starter>3999?'Plus':'Starter';
  $sales('#plan-result').textContent=plan;
  $sales('#plan-bills').textContent=total.toLocaleString('en-IN');
  $sales('#plan-cost').textContent=rooms>15?'Not eligible':'₹'+starter.toLocaleString('en-IN');
 };
 planForm.addEventListener('input',update);planForm.addEventListener('submit',e=>e.preventDefault());update();
}
