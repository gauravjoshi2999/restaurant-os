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


test('detail and workflow language additions cover missing source labels',()=>{
 const expected={"पहचान":"Identification","Advance मिला":"Advance received","फोन":"Phone","मोबाइल":"Mobile","ID सामने":"ID front","ID पीछे":"ID back","ज़िम्मेदारी":"Assigned to","Advance जमा":"Advance deposit","अभी":"Current","बाकी departure":"Remaining departure","रकम":"Amount","कुल":"Total","कमरे का प्रकार":"Room type","बेस किराया ₹":"Base rate (₹)","अधिकतम वयस्क":"Maximum adults","अधिकतम बच्चे":"Maximum children","संग्रहित करने का कारण":"Reason for archiving","संग्रहित करें":"Archive","Tax सहित room quote":"Room quote including tax","बुकिंग सहेजें":"Save booking","बदलाव सहेजें":"Save changes","कुल advance / security से रखना ₹":"Amount to retain from advance / security (₹)","वापसी reference":"Refund reference","Cancellation की पुष्टि":"Confirm cancellation","वापस की राशि":"Refund amount","Cancellation दर्ज करें":"Record cancellation","नई कुल राशि ₹ · tax सहित":"New total (₹), including tax","पहले":"Before","बाद में":"After","रकम ₹":"Amount (₹)","तरीका":"Method","मिले हुए भुगतान की पुष्टि":"Confirm payment received","Receipt दर्ज करें":"Record receipt","इस receipt से लौटाया":"Refunded from this receipt","बिल में बाकी":"Outstanding bill balance","कार्रवाई":"Action","कारण / सहमति":"Reason / consent","चुनी charges":"Selected charges","पुरानी receipt से allocation":"Allocation from existing receipt","Payer में बाकी":"Payer balance","Security से लगाया":"Applied from security deposit","Security लौटाई":"Security deposit returned","Guest Khata में":"To guest account","प्रति":"Copy","आकार":"Size","मूल bill":"Original bill","मूल register में मिला":"Received in original register","मिलने की तारीख":"Date received","मूल तरीका":"Original method","पुरानी अवधि":"Historical period","उपलब्ध guest credit":"Available guest credit","मूल receipt":"Original receipt","सभी charges और receipts":"All charges and receipts","नाम, शहर और दोनों ID":"Name, city and both ID copies","बढ़ाएँ, घटाएँ या rate सुधारें":"Extend, shorten or correct the rate","राशि और room history सुरक्षित":"Preserve the amount and room history","प्रिंट, कॉपी और डाउनलोड":"Print, copy and download","रकम और security निपटाएँ":"Settle the balance and security deposit","इसी मेहमान का अगला ठहराव":"Next stay for this guest","पहले और बाद का हिसाब देखें":"Review before and after amounts","उपलब्ध तारीखें चुनें":"Choose available dates","उपलब्ध कमरे में transfer":"Transfer to an available room","अगली शिफ्ट के लिए जानकारी":"Information for the next shift","कमरे की DND स्थिति":"Room do-not-disturb status","इस कमरे का इतिहास":"History of this room","अलग जमा और वापसी का हिसाब":"Separate deposit and refund records","खाली कमरे को संग्रहित करें":"Archive a vacant room","दोनों ID की जाँच करके चेक-इन":"Verify both ID copies before check-in","तारीख, कमरा, किराया या लोग":"Dates, room, rate or guests","कारण और advance का निपटारा":"Reason and advance settlement","Hotel के सत्यापित records पढ़े जा रहे हैं…":"Loading verified hotel records…","Folio की अनुमति नहीं है":"Folio access is not permitted","Owner से वर्तमान property की अनुमति जाँचें।":"Ask the owner to review permissions for this property.","इस screen की permission नहीं है":"You do not have access to this screen","आपके account का role और property access server से तय होता है।":"Your account role and property access are determined by the server.","जोड़ी जा सकने वाली अतिरिक्त चीज़ें":"Available add-ons","चल रहे":"Active","पूरे":"Completed","सभी प्रकार":"All types","कोई रिफंड अनुरोध नहीं है।":"There are no refund requests.","Provider refund स्थिति":"Provider refund status","ऑर्डर के बाद":"After ordering","केवल देखने के लिए":"View only","उत्तर बाकी":"Reply pending","ड्राफ्ट तैयार":"Draft ready","प्रकाशित नहीं हुआ":"Not published","यही रिकॉर्ड CSV":"Export these records as CSV","काउंटर POS":"Counter POS","Bite ऑनलाइन":"Bite online","व्यंजन के अनुसार":"By dish","इस अवधि में आइटम बिक्री नहीं":"No item sales in this period","प्राप्त भुगतान के तरीके":"Payment methods received","अमान्य राशि।":"Invalid amount.","मौजूदा बिल सुरक्षित रखें?":"Keep the current bill?","सेव करके नया बिल":"Save and start a new bill","बिल का संदर्भ":"Bill reference","बिना टेबल":"No table","यह सेवा उपलब्ध नहीं है।":"This service is unavailable.","छूट की जाँच":"Review discount","बिल Hold पर रखें":"Hold bill","Held बिल रद्द करें":"Cancel held bill","आइटम के अनुसार बिल बाँटें":"Split bill by items","बिल की अंतिम जाँच":"Final bill review","कैसे दर्ज करें":"Recording method","बिल बदलें":"Edit bill","अंतर का कारण लिखें":"Enter the reason for the difference","Closing की अंतिम जाँच":"Final closing review","मैंने गिनती और अंतर जाँच लिया है":"I have checked the count and difference","पुराना दिन दोबारा खोला गया":"Previous day reopened","दोबारा खोलने का कारण":"Reason for reopening","Cash closing दोबारा खोलें":"Reopen cash closing","Settlement और refunds":"Settlements and refunds","Payout की जाँच":"Review payout","मिलान की तारीख":"Reconciliation date","सप्लायर खाते":"Supplier accounts","सप्लायर भुगतान":"Supplier payment","किस बिल के लिए":"For which bill","खरीद और माल की प्राप्ति":"Purchases and goods received","खरीद रद्द करें":"Cancel purchase","रद्द करने का कारण":"Cancellation reason","स्टॉक का नियंत्रण":"Stock control","स्टॉक लेजर":"Stock ledger","जाँच का नोट":"Review note","Stock adjustment की पुष्टि":"Confirm stock adjustment","Recipes और ingredient use":"Recipes and ingredient usage","कितने serving के लिए":"Number of servings","नोट / scope":"Note / scope","कितने portion बनाए":"Portions prepared","Batch / उपयोग reference":"Batch / usage reference","Ingredient use की जाँच":"Review ingredient usage","Recipe use का विवरण":"Recipe usage details","Wastage और नुकसान":"Wastage and losses","Wastage दर्ज करें":"Record wastage","मात्रा (आइटम की base unit)":"Quantity (item base unit)","Restaurant Owner access चाहिए।":"Restaurant owner access is required.","हर दिन बंद रखें?":"Keep closed every day?","हर दिन बंद रखें":"Keep closed every day","Restaurant cover publish करें?":"Publish restaurant cover?","Cover publish करें":"Publish cover","Bite suggested photo लगाएँ?":"Use a Bite-suggested photo?","Suggested photo लगाएँ":"Use suggested photo","Delivery area हटाएँ?":"Remove delivery area?","Area हटाएँ":"Remove area","Account access सेव करें":"Save account access","Provider checkout खोलें":"Open provider checkout","Payment amount और plan की पुष्टि करें।":"Confirm payment amount and plan.","Receipt पहले खोलें।":"Open the receipt first."};
 for(const [key,value] of Object.entries(expected))assert.equal(locale.translate(key,'en'),value,key);
});
test('nested protected business values are not rewritten even when they equal a translation label',()=>{
 const label={nodeType:3,nodeValue:'रद्द करें'},value={nodeType:3,nodeValue:'रद्द करें'};
 const protectedPart={childNodes:[value],closest(selector){return selector.includes('[data-bite-user-value]')?this:null;}};
 const control={childNodes:[label],closest(){return null;},querySelectorAll(){return [protectedPart];}};
 const root={querySelectorAll(selector){return selector.startsWith('h1')?[control]:[];}};
 locale.apply(root,'en');assert.equal(label.nodeValue,'Cancel');assert.equal(value.nodeValue,'रद्द करें');
});
