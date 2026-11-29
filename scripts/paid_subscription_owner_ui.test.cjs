const {test}=require('node:test');
const assert=require('node:assert/strict');
const {normalizeCatalog,paidOffers}=require('../assets/owner-subscription.js');
const entries=[['starter_year',149900,12,1000,15],['plus_month',39900,1,null,30],['plus_year',399900,12,null,30],['pro_month',69900,1,null,60],['pro_year',699900,12,null,60]];
const catalog=normalizeCatalog({version:1,offers:[...entries.map(([offer_code,amount_paise,billing_months,pos_bill_limit,room_limit])=>({offer_code,amount_paise,billing_months,pos_bill_limit,room_limit,currency:'INR',hotel_checkout_unlimited:true,extra_pos_bills:null})),{offer_code:'pos_recharge_500',amount_paise:19900,currency:'INR',extra_pos_bills:500}]});
test('real public catalog supplies correct checkout version and tier',()=>{
 assert.equal(catalog.starter_year.catalog_version,1);
 assert.equal(catalog.starter_year.tier,'starter');
 assert.equal(catalog.pos_recharge_500.tier,null);
});
test('paid offers respect server availability, room limit, pending renewal and recharge eligibility',()=>{
 const available_offer_codes=Object.keys(catalog);
 const list=(state,type='hybrid')=>paidOffers({available_offer_codes,active_rooms:0,...state},catalog,type).map(o=>o.offer_code);
 assert.deepEqual(list({available_offer_codes:[]}),[]);
 assert.deepEqual(list({active_rooms:31}),['pro_month','pro_year']);
 assert.deepEqual(list({next_term:{},active_term:{offer:{tier:'starter'}}}),['pos_recharge_500']);
 assert.deepEqual(list({next_term:{},active_term:{offer:{tier:'starter'}}},'hotel'),[]);
});
