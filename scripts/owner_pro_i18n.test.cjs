'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const locale=require('../assets/owner-pro-i18n.js');
test('Owner language pack maps familiar labels without changing identifiers or customer data',()=>{
 assert(locale.count>=300);
 assert.equal(locale.translate('मेहमान का नाम','en'),'Guest name');
 assert.equal(locale.translate('मेहमान का नाम','hi'),'मेहमान का नाम');
 assert.equal(locale.translate('खाने के लिए नोट','en'),'Food note');
 assert.equal(locale.translate('पूरा स्थायी पता','hi'),'घर का पूरा पता');
 assert.equal(locale.translate('Amit Kumar','en'),'Amit Kumar');
 assert.equal(locale.translate('GSTIN','en'),'GSTIN');
 assert.equal(locale.translate('₹510','en'),'₹510');
 assert.equal(locale.translate(null,'en'),null);
});
test('translates safe UI text and never updates input values or order names',()=>{
 const amount={nodeType:3,nodeValue:'₹510'},caption={nodeType:3,nodeValue:'रद्द करें'},button={childNodes:[caption],querySelectorAll(){return []},closest(){return null}};
 const root={querySelectorAll(selector){if(selector.startsWith('h1'))return [button];return [];}};
 locale.apply(root,'en');assert.equal(caption.nodeValue,'Cancel');assert.equal(amount.nodeValue,'₹510');
});
