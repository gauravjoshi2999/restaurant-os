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
test('translates accessible control descriptions without touching user-entered values',()=>{
 const attrs={'aria-label':'रद्द करें',title:'सेव करें'};
 const control={type:'text',value:'Guest booking #42',getAttribute(k){return Object.hasOwn(attrs,k)?attrs[k]:null;},setAttribute(k,v){attrs[k]=v;}};
 const root={querySelectorAll(selector){return selector.startsWith('button[aria-label]')?[control]:[];}};
 locale.apply(root,'en');
 assert.equal(attrs['aria-label'],'Cancel');
 assert.equal(attrs.title,'Save');
 assert.equal(control.value,'Guest booking #42');
});
test('translates safe UI text and never updates input values or order names',()=>{
 const amount={nodeType:3,nodeValue:'₹510'},caption={nodeType:3,nodeValue:'रद्द करें'},button={childNodes:[caption],querySelectorAll(){return []},closest(){return null}};
 const root={querySelectorAll(selector){if(selector.startsWith('h1'))return [button];return [];}};
 locale.apply(root,'en');assert.equal(caption.nodeValue,'Cancel');assert.equal(amount.nodeValue,'₹510');
});

test('English selection covers practical check-in and returning guest ID labels',()=>{
 const labels={'देश / nationality':'Country / nationality','ईमेल · वैकल्पिक':'Email · optional','OCI धारक (केवल लागू हो तो)':'OCI cardholder (if applicable)','पुरानी ID सुरक्षित देखें':'View saved ID securely','चेक-इन तारीख':'Check-in date','चेकआउट तारीख':'Checkout date','आगमन समय':'Arrival time','प्रस्थान समय':'Departure time','कैमरे से फोटो':'Take photo','कहाँ से आए':'Arriving from','अगला गंतव्य':'Next destination'};
 for(const [source,want] of Object.entries(labels))assert.equal(locale.translate(source,'en'),want,source);
});
test('switching from normalized Hindi UI back to English does not strand a Hindi alias',()=>{
 assert.equal(locale.translate('आने की तारीख','en'),'Check-in date');
 assert.equal(locale.translate('जाने की तारीख','en'),'Checkout date');
 assert.equal(locale.translate('Check-in date','hi'),'आने की तारीख');
 assert.equal(locale.translate('Amit Kumar','en'),'Amit Kumar');
 assert.equal(locale.translate('₹510','en'),'₹510');
});
test('English presentation includes ID-card help text without changing guest input',()=>{
 const nodes=[{nodeType:3,nodeValue:'सुरक्षित संग्रह में'},{nodeType:3,nodeValue:'कैमरे से फोटो'}];
 const card={childNodes:nodes,querySelectorAll(){return []},closest(){return null}};
 const root={querySelectorAll(selector){return selector.includes('.h-doc-head')?[card]:[];}};
 locale.apply(root,'en');
 assert.deepEqual(nodes.map(n=>n.nodeValue),['Saved securely','Take photo']);
});

test('Hotel POS and operations main actions have English coverage',()=>{const labels={'नई बुकिंग':'New booking','कोई Held बिल नहीं':'No held bills','रिफंड की जाँच':'Review refund','गिनती और मिलान':'Count and reconcile','Ticket वापस खोलें':'Reopen ticket','Screen load नहीं हुई':'Screen failed to load'};for(const [key,value] of Object.entries(labels))assert.equal(locale.translate(key,'en'),value);});

test('common server feedback has English labels',()=>{assert.equal(locale.translate('Server की पुष्टि का इंतज़ार है…','en'),'Waiting for server confirmation…');assert.equal(locale.translate('काम की पुष्टि नहीं हुई। Record refresh करके जाँचें।','en'),'Action not confirmed. Refresh the record and verify.');});


test('English Rooms board translates the screenshot-reported labels',()=>{
 const expected={'कमरे और मेहमान':'Rooms & guests','नया चेक-इन':'New check-in','परिवार / ग्रुप':'Family / group','उपलब्ध कमरे':'Available rooms','रूम सर्विस':'Room service','पक्की बुकिंग':'Confirmed bookings','बिल की जाँच बाकी':'Bill review pending','अगले मेहमान के लिए तैयार':'Ready for the next guest'};
 for(const [label,en] of Object.entries(expected)){assert.equal(locale.translate(label,'en'),en,label);assert.equal(locale.translate(label,'hi'),label,label);}
 assert.equal(locale.translate('Synthetic guest name','en'),'Synthetic guest name');
});


test('English operational forms cover hotel, POS, accounts, settings and timeout feedback',()=>{
 const pairs={"जानकारी समय पर नहीं मिली। इंटरनेट जाँचकर फिर कोशिश करें।":"Records did not load in time. Check your connection and retry.","कमरा अभी उपलब्ध नहीं है":"Room is currently unavailable","Stay date से":"Stay date from","हाउसकीपिंग बंद है":"Housekeeping is disabled","कमरे के बिल में जोड़ें":"Charge to room","रिपोर्ट की तारीख":"Report date","खर्च का भुगतान दर्ज करें":"Record expense payment","Preferences सेव करें":"Save preferences"};
 for(const [key,value] of Object.entries(pairs))assert.equal(locale.translate(key,'en'),value,key);
 assert.equal(locale.translate('महारानी पैलेस','en'),'महारानी पैलेस');
});
