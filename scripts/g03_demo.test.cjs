const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const html = fs.readFileSync(path.join(__dirname, '../growth/demo.html'), 'utf8');
const landing = fs.readFileSync(path.join(__dirname, '../growth/business.html'), 'utf8');
const model = html.match(/<script id="demo-model">([\s\S]*?)<\/script>/)[1];
const ctx = {module: {exports: {}}};
vm.runInNewContext(model, ctx);
const M = ctx.module.exports;
const plain = x => JSON.parse(JSON.stringify(x));
const go = (s, kind, args = {}) => {
  const result = M.apply(s, {kind, ...args});
  assert.equal(result.ok, true, result.code);
  return result.state;
};
const deny = (s, kind, args = {}, code) => {
  const before = plain(s);
  const result = M.apply(s, {kind, ...args});
  assert.equal(result.ok, false);
  if (code) assert.equal(result.code, code);
  assert.equal(result.state, s);
  assert.deepEqual(plain(s), before);
};
const values = s => plain(M.metrics(s));

test('three distinct business fixtures; invalid mode rejected', () => {
  const h = M.initial('hotel'), r = M.initial('restaurant'), b = M.initial('hybrid');
  assert.equal(h.rooms.length, 2);
  assert.equal(Object.keys(h.cart).length, 0);
  assert.equal(r.rooms.length, 0);
  assert.equal(Object.keys(r.cart).length, 3);
  assert.equal(b.rooms.length, 2);
  assert.equal(Object.keys(b.cart).length, 3);
  assert.throws(() => M.initial('admin'), /Invalid demo type/);
});
test('hotel check-in records only occupancy and due, not sale or collection', () => {
  const s = go(M.initial('hotel'), 'checkin', {room: '101'});
  assert.deepEqual(values(s), {sales:0,collected:0,due:180000,rooms:1,bills:0,roomOrders:0,checkouts:0});
});
test('duplicate and invalid check-in, unrelated operations denied without mutation', () => {
  const s = go(M.initial('hotel'), 'checkin', {room:'101'});
  deny(s,'checkin',{room:'101'},'roomUnavailable');
  deny(s,'checkin',{room:'999'},'roomUnavailable');
  deny(s,'add',{item:'tea'},'invalid');
  deny(s,'bill',{},'invalid');
  deny(s,'checkout',{room:'102'},'roomInactive');
});
test('hotel checkout once, room reusable and distinct room preserved', () => {
  let s = go(M.initial('hotel'),'checkin',{room:'101'});
  s = go(s,'checkin',{room:'102'});
  s = go(s,'checkout',{room:'101'});
  assert.deepEqual(values(s),{sales:180000,collected:180000,due:220000,rooms:1,bills:0,roomOrders:0,checkouts:1});
  deny(s,'checkout',{room:'101'},'roomInactive');
  s=go(s,'checkin',{room:'101'});
  assert.equal(M.metrics(s).due,400000);
});
test('restaurant quantity changes and integer paise totals', () => {
  let s=M.initial('restaurant');
  s=go(s,'add',{item:'tea'});s=go(s,'add',{item:'tea'});s=go(s,'add',{item:'thali'});
  assert.equal(M.total(s),26000);
  s=go(s,'remove',{item:'tea'});
  assert.equal(M.total(s),22000);
  assert.equal(M.metrics(s).sales,0);
});
test('cart boundaries, invalid item, empty bill and room operations denied', () => {
  let s=M.initial('restaurant');
  deny(s,'remove',{item:'tea'},'empty');deny(s,'bill',{},'empty');
  deny(s,'add',{item:'not-a-menu-item'},'invalid');deny(s,'checkin',{room:'101'},'roomUnavailable');
  for(let i=0;i<20;i++)s=go(s,'add',{item:'tea'});
  deny(s,'add',{item:'tea'},'limit');assert.equal(M.total(s),80000);
});
test('counter sale and collection exact once; cleared cart rejects retry', () => {
  let s=go(M.initial('restaurant'),'add',{item:'thali'});s=go(s,'add',{item:'rice'});
  s=go(s,'bill');assert.deepEqual(values(s),{sales:30000,collected:30000,due:0,rooms:0,bills:1,roomOrders:0,checkouts:0});
  assert.equal(M.total(s),0);deny(s,'bill',{},'empty');
});
test('room posting requires hybrid active target and nonempty cart', () => {
  let s=M.initial('hybrid');deny(s,'roomFood',{room:'101'},'roomInactive');
  s=go(s,'checkin',{room:'101'});deny(s,'roomFood',{room:'101'},'empty');
  s=go(s,'add',{item:'tea'});deny(s,'roomFood',{room:'102'},'roomInactive');
  deny(s,'roomFood',{room:'999'},'roomInactive');
  deny(go(M.initial('restaurant'),'add',{item:'tea'}),'roomFood',{room:'101'},'roomInactive');
});
test('hybrid food posts once to selected folio, checkout never counts food twice', () => {
  let s=go(M.initial('hybrid'),'checkin',{room:'101'});s=go(s,'add',{item:'tea'});s=go(s,'add',{item:'thali'});s=go(s,'roomFood',{room:'101'});
  assert.deepEqual(values(s),{sales:22000,collected:0,due:202000,rooms:1,bills:0,roomOrders:1,checkouts:0});
  deny(s,'roomFood',{room:'101'},'empty');assert.equal(s.rooms[1].food,0);
  s=go(s,'checkout',{room:'101'});
  assert.deepEqual(values(s),{sales:202000,collected:202000,due:0,rooms:0,bills:0,roomOrders:1,checkouts:1});
  deny(s,'checkout',{room:'101'},'roomInactive');deny(s,'roomFood',{room:'101'},'roomInactive');
});
test('hybrid two rooms and counter bill stay reconciled, no cross-room amount', () => {
  let s=go(M.initial('hybrid'),'checkin',{room:'101'});s=go(s,'checkin',{room:'102'});
  s=go(s,'add',{item:'rice'});s=go(s,'roomFood',{room:'102'});
  s=go(s,'add',{item:'tea'});s=go(s,'bill');
  assert.equal(s.rooms[0].food,0);assert.equal(s.rooms[1].food,12000);
  assert.deepEqual(values(s),{sales:16000,collected:4000,due:412000,rooms:2,bills:1,roomOrders:1,checkouts:0});
  s=go(s,'checkout',{room:'101'});s=go(s,'checkout',{room:'102'});
  assert.deepEqual(values(s),{sales:416000,collected:416000,due:0,rooms:0,bills:1,roomOrders:1,checkouts:2});
});
test('successful actions do not mutate previous snapshots; fresh demo is clean', () => {
  const initial=M.initial('hybrid');const before=plain(initial);const next=go(initial,'checkin',{room:'101'});
  assert.deepEqual(plain(initial),before);assert.notEqual(next,initial);
  assert.deepEqual(plain(M.initial('hybrid')),before);
  assert.deepEqual(plain(M.initial('restaurant').cart),{tea:0,thali:0,rice:0});
  assert.equal(M.apply(next,null).ok,false);deny(next,'unknown');
  assert.ok(Object.isFrozen(M.MENU));assert.ok(M.MENU.every(Object.isFrozen));
});
test('history capped at 20 without corrupting totals', () => {
  let s=M.initial('restaurant');for(let i=0;i<25;i++){s=go(s,'add',{item:'tea'});s=go(s,'bill');}
  assert.equal(s.history.length,20);assert.equal(s.bills,25);assert.equal(s.collected,100000);
});
test('isolated demo source no production API, external assets, form or storage', () => {
  assert.match(html,/name="robots" content="noindex,nofollow,noarchive"/);
  assert.match(html,/name="referrer" content="no-referrer"/);
  assert.match(html,/default-src 'none'/);assert.match(html,/connect-src 'none'/);assert.match(html,/form-action 'none'/);
  const scripts=[...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map(x=>x[1]).join('\n');
  assert.doesNotMatch(scripts,/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|localStorage|sessionStorage|indexedDB|cookie|supabase|Cashfree)\b/i);
  assert.doesNotMatch(html,/<form\b|<input\b|<iframe\b|<script\s+src=|https?:\/\//i);
});
test('only new demo entry and return are local, with no query data forwarding', () => {
  assert.equal((landing.match(/href="demo\.html"/g)||[]).length,1);
  assert.equal((html.match(/href="business\.html#preview"/g)||[]).length,1);
  assert.equal((html.match(/href="[^\"]+"/g)||[]).length,2);
});
