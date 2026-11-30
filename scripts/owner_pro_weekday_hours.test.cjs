'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const discovery=require('../assets/customer-discovery.js');
const schedule=require('../assets/customer-scheduled-delivery.js');
const experience=require('../assets/customer-restaurant-experience.js');
const restaurant={opening_time:'18:00:00',closing_time:'02:00:00',owner_open_weekdays:[1],accepts_delivery:true,accepts_scheduled_delivery:true,scheduled_lead_minutes:90,scheduled_horizon_days:3};
test('overnight weekly day remains the opening day in discovery, slots and closing notice',()=>{
 const mondayLate=Date.parse('2026-11-30T18:00:00Z');
 const tuesdayEarly=Date.parse('2026-11-30T20:00:00Z');// 01:30 IST
 const tuesdayEvening=Date.parse('2026-12-01T14:00:00Z');
 const mondayEarly=Date.parse('2026-11-29T20:00:00Z');
 for(const time of [mondayLate,tuesdayEarly]){
  assert.equal(discovery.isClosed(restaurant,time),false);
  assert.equal(schedule.withinHours(restaurant,time),true);
 }
 assert.equal(experience.closingSoonMinutes(restaurant,tuesdayEarly),30);
 for(const time of [tuesdayEvening,mondayEarly]){
  assert.equal(discovery.isClosed(restaurant,time),true);
  assert.equal(schedule.withinHours(restaurant,time),false);
  assert.equal(experience.closingSoonMinutes(restaurant,time),null);
 }
 assert.equal(discovery.isClosed(restaurant,Date.parse('2026-11-30T20:30:00Z')),true);// Exact close
});
test('empty weekly schedule is closed every day; default legacy days preserve existing rules',()=>{
 const instant=Date.parse('2026-11-30T14:00:00Z');
 const closed={...restaurant,owner_open_weekdays:[]};
 assert.equal(discovery.isClosed(closed,instant),true);
 assert.deepEqual(schedule.generateSlots(closed,instant),[]);
 assert.equal(experience.minsUntilClosing(closed,instant),null);
 for(const malformed of [null,[0],[8],['1'],[null]])assert.equal(discovery.isClosed({...restaurant,owner_open_weekdays:malformed},instant),true);
 assert.equal(discovery.isClosed({...restaurant,owner_open_weekdays:undefined},instant),false);
 assert.equal(schedule.withinHours({...restaurant,owner_open_weekdays:undefined},instant),true);
});
test('generated future slots never offer a disabled opening weekday',()=>{
 const slots=schedule.generateSlots(restaurant,Date.parse('2026-11-29T12:00:00Z'));
 assert(slots.length>0);
 assert(slots.every(x=>schedule.withinHours(restaurant,Date.parse(x.iso))));
 assert.deepEqual([...new Set(slots.map(x=>x.dayKey))],['2026-11-30','2026-12-01']);
 assert(slots.filter(x=>x.dayKey==='2026-12-01').every(x=>new Date(Date.parse(x.iso)+330*60*1000).getUTCHours()<2));
});
test('public live-hour refresh reads weekdays and only falls back for missing RPC',()=>{
 const html=fs.readFileSync('customer.html','utf8');
 const refresh=html.slice(html.indexOf('async function refreshActiveRestaurantHoursForCart()'),html.indexOf('function cartEntries()'));
 assert.match(refresh,/rpc\('bite_storefront',\{p_postal_code:null\}\)/);
 assert.match(refresh,/response\.error&&response\.error\.code==='PGRST202'/);
 assert.match(refresh,/'owner_open_weekdays'/);
 assert.match(refresh,/if\(response\.error\)throw response\.error/);
});
test('weekday migration preserves verified guard bodies and never changes payment activation',()=>{
 const sql=fs.readFileSync('supabase/migrations/20261130024641_owner_professional_weekday_hours.sql','utf8');
 for(const name of ['bite_prepare_live_checkout','bite_validate_scheduled_delivery_v1','bite_prepare_checkout_v3_priced_candidate','bite_storefront'])assert(sql.includes("pg_get_functiondef('public."+name));
 assert.match(sql,/coalesce\(v_scheduled_for,now\(\)\)/);
 assert.match(sql,/array\[1,2,3,4,5,6,7\]::smallint\[\]/);
 assert.doesNotMatch(sql,/bite_finalize_verified_live_checkout|cashfree|update public\.orders/i);
});
