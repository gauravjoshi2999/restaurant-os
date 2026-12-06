'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const locale=require('../assets/owner-pro-i18n.js');
test('observed mobile guest account and checkout labels resolve in English',()=>{
 for(const [hi,en] of Object.entries({
 'ठहराव का हिसाब':'Stay account','खाना और अतिरिक्त':'Food and extras','लागू टैक्स':'Applicable tax','मिल चुके':'Amount received','Charge की जानकारी':'Charge details','तारीख और agreed rent बदलें':'Change dates and agreed rent','पुराना / नया देखें':'Review old and new values','जारी किया guest bill':'Issued guest bill','सुरक्षित server snapshot':'Saved server snapshot','नाम या रेफ़रेंस खोजें':'Search name or reference','अभी लेना':'Amount to collect now','चेकआउट और bills दर्ज हुए।':'Checkout and bills recorded.'})){
 assert.equal(locale.translate(hi,'en'),en);
 assert.equal(locale.translate(hi,'hi'),hi);
 }
 assert.equal(locale.translate('Guest Name 123','en'),'Guest Name 123');
});
test('responsive daily account labels localize at render boundary',()=>{
 const source=fs.readFileSync(path.join(__dirname,'../assets/owner-pro-operations.js'),'utf8');
 assert.ok(source.includes('data-label="${E(A.localize(headers[i]))}"'));
 assert.ok(source.includes('E(A.localize(kindLabel(x.kind)))'));
 assert.ok(source.includes('aria-label="${E(A.localize(placeholder))}"'));
});
