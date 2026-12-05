window.BiteOwnerProfessional.register('operations', function(A){
  const document=A.dom;
  'use strict';
  const E=A.e.bind(A), M=A.moneyPaise.bind(A), F=A.field.bind(A), B=A.btn.bind(A), N=A.nav.bind(A), DAY=A.today, BUSINESS_DAY=A.businessDay||DAY;
  const clone=x=>JSON.parse(JSON.stringify(x)), sum=(xs,fn)=>xs.reduce((n,x)=>n+Number(typeof fn==='function'?fn(x):x[fn]||0),0);
  const paise=v=>Math.round(Number(v||0)*100), qty=v=>Math.round(Number(v||0)*1000)/1000;
  const todayTime=()=>new Date().toISOString(), eq=(a,b)=>String(a)===String(b), positive=n=>Number.isFinite(n)&&n>0;
  const O=emptyState();
  // Index only the current authorized workspace. Rebuild after a confirmed read and
  // drop all references on clear. Keep first-match and original row-order semantics.
  const firstBy=(rows,key)=>{const map=new Map();for(const row of rows||[])if(!map.has(row[key]))map.set(row[key],row);return map;};
  const groupBy=(rows,key)=>{const map=new Map();for(const row of rows||[]){const id=row[key];if(!map.has(id))map.set(id,[]);map.get(id).push(row);}return map;};
  const indexWorkspace=()=>({expenses:firstBy(O.expenses,'id'),customers:firstBy(O.customers,'id'),suppliers:firstBy(O.suppliers,'id'),stock:firstBy(O.stock,'id'),staff:firstBy(O.staff,'id'),supplierBills:groupBy(O.purchases,'supplierId'),supplierExpenses:groupBy(O.expenses,'supplierId'),supplierPayments:groupBy(O.supplierPayments,'supplierId'),customerLedger:groupBy(O.customerLedger,'customerId'),cashLedger:groupBy(O.ledger,'day')});
  let I=indexWorkspace();
  const state=key=>(O.filters[key] ||= {q:'',status:'all'}), currentDay=x=>x.day||x.date||DAY;
  const period=()=>A.s.period||{from:BUSINESS_DAY,to:BUSINESS_DAY};
  const inRange=x=>currentDay(x)>=period().from&&currentDay(x)<=period().to;
  const workspace=x=>{if(A.s.mode==='hybrid')return true;const expense=x.ref?I.expenses.get(x.ref):null;const scope=x.workspace||expense?.workspace||(x.source==='hotel'?'hotel':['pos','online','supplier'].includes(x.source)?'restaurant':'shared');return scope==='shared'||scope===A.s.mode;};
  const ledger=()=>O.ledger.filter(inRange).filter(workspace);
  const moneyAmount=x=>Number(x.amountPaise||0);
  const searchRows=(rows,key,fields)=>{const f=state(key),q=f.q.trim().toLowerCase();return rows.filter(x=>!q||fields.map(k=>typeof k==='function'?k(x):x[k]).join(' ').toLowerCase().includes(q));};
  const statusBadge=(label,tone)=>A.badge(label,tone||(/^(Paid|Approved|Present|Matched|Received|Active)(\b|$)/i.test(label)?'green':/^(Rejected|Declined|Absent|Cancelled)(\b|$)/i.test(label)?'red':'orange'));
  const cell=(title,sub='')=>`<strong>${E(title)}</strong>${sub?`<span class="record-meta">${E(sub)}</span>`:''}`;
  const table=(headers,rows)=>rows.length?`<div class="table-wrap op-table"><table class="data-table"><thead><tr>${headers.map(x=>`<th>${E(x)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((x,i)=>`<td data-label="${E(headers[i])}">${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`:A.empty('इस दृश्य में कोई रिकॉर्ड नहीं','तारीख या खोज बदलें, या नया रिकॉर्ड जोड़ें।');
  const metrics=items=>`<div class="metrics">${items.map(x=>A.metric(...x)).join('')}</div>`;
  const detail=pairs=>`<div class="detail-grid">${pairs.map(([k,v])=>`<div class="detail-item"><span class="muted small">${E(k)}</span><strong>${v}</strong></div>`).join('')}</div>`;
  const form=(name,body,label,hidden={})=>`<form data-form="${name}">${Object.entries(hidden).map(([k,v])=>`<input type="hidden" name="${E(k)}" value="${E(v)}">`).join('')}${body}<div class="form-actions">${B('वापस','op-close',{},'secondary')}<button class="btn primary" type="submit">${E(label)}</button></div></form>`;
  const grid=html=>`<div class="form-grid">${html}</div>`;
  const token=()=>A.uid('OP');
  const rowActions=buttons=>`<div class="actions">${buttons}</div>`;
  const options=items=>items.map(x=>({value:x.id,label:x.name}));
  const moneyField=(label,name,value=0,extra={})=>F(label,name,value/100,{type:'number',min:0,step:.01,required:true,...extra});
  const methodField=(selected='cash')=>F('भुगतान का तरीका','method',selected,{type:'select',options:[{value:'cash',label:'Cash · नकद'},{value:'upi',label:'UPI'},{value:'bank',label:'Bank transfer'},{value:'card',label:'Card'}]});
  const methodLabel=method=>({cash:'Cash',upi:'UPI',bank:'Bank',card:'Card',credit:'Credit'})[method]||method;
  const methodAccount=method=>method==='cash'?'Cash drawer':method==='bank'?'Bank account':'Digital receipts';
  const kindLabel=kind=>({sale:'बिक्री','sale-adjustment':'बिक्री में सुधार',collection:CT('दर्ज जमा','Recorded inflow'),expense:'भुगतान किया',refund:'Refund दिया','deposit-in':'Deposit लिया','deposit-out':'Deposit लौटाया',transfer:'Transfer'})[kind]||kind;
  const sourceLabel=source=>({hotel:'Hotel',pos:'POS',online:'Online',supplier:'Supplier',payroll:'Staff',manual:'Manual'})[source]||source;
  const tabs=(section)=>{const all={accounts:[['daily-book','दिन का हिसाब'],['expenses','खर्च'],['khata','ग्राहक खाता'],['cashbook','Cash closing'],['settlements','Settlement']],stock:[['inventory','स्टॉक'],['purchases','खरीद'],['suppliers','सप्लायर'],['recipes','Recipes'],['wastage','Wastage']],staff:[['staff','टीम'],['attendance','हाजिरी'],['leave','छुट्टी'],['payroll','वेतन']]};return `<nav class="op-nav" aria-label="${section}">${all[section].filter(([id])=>section!=='stock'||A.s.settings.inventory!==false||['purchases','suppliers'].includes(id)).map(([id,label])=>N(label,id,{},A.view===id?'primary':'ghost')).join('')}</nav>`;};
  const search=(key,placeholder='नाम या रेफ़रेंस खोजें')=>`<label class="op-search">${A.icon('search')}<input type="search" data-input="op-search" data-op-search="${E(key)}" data-args="${E(JSON.stringify({key}))}" value="${E(state(key).q)}" placeholder="${E(placeholder)}" aria-label="${E(placeholder)}"></label>`;
  const filter=(key,items)=>A.tabs(items.map(x=>({value:x[0],label:x[1]})),state(key).status,'op-filter-'+key);
  const defineFilter=key=>A.on('op-filter-'+key,({value})=>{state(key).status=value;A.refresh();});
  ['expenses','suppliers','purchases','inventory','staff','leave','settlements','reports','wastage','khata'].forEach(defineFilter);
  const dates=()=>`<div class="toolbar op-dates"><div class="actions">${B('आज','op-quick-period',{value:'today'},'ghost')}${B('7 दिन','op-quick-period',{value:'week'},'ghost')}${B('इस महीने','op-quick-period',{value:'month'},'ghost')}${B(CT('पिछला महीना','Last month'),'op-quick-period',{value:'last-month'},'ghost')}${B('तारीख चुनें','op-period',{},'secondary','calendar')}</div><strong class="small">${E(A.date(period().from))} — ${E(A.date(period().to))}</strong></div>`;
  const csv=(filename,headers,rows)=>A.download(filename,A.csv([headers,...rows]));
  const salesAmount=xs=>sum(xs.filter(x=>x.kind==='sale'||x.kind==='sale-adjustment'),'amountPaise');
  const collectionAmount=xs=>sum(xs.filter(x=>x.kind==='collection'),'amountPaise');
  const expenseAmount=x=>sum(x.payments,'amountPaise'),expenseDue=x=>Math.max(0,x.amountPaise-expenseAmount(x));
  const expenseStatus=x=>expenseDue(x)===0?'paid':expenseAmount(x)>0?'partial':'unpaid';
  const supplier=id=>I.suppliers.get(id),stock=id=>I.stock.get(id),staff=id=>I.staff.get(id);
  const stockQty=x=>Number(x?.quantity||0);
  const purchaseTotal=x=>x.totalPaise??Math.round(sum(x.lines,l=>l.quantity*l.ratePaise)),purchasePaid=x=>sum(x.payments,'amountPaise'),purchaseDue=x=>x.status==='cancelled'?0:Math.max(0,purchaseTotal(x)-purchasePaid(x));
  const purchaseStatus=x=>x.status==='cancelled'?'cancelled':x.lines.every(l=>l.received>=l.quantity)?'received':x.lines.some(l=>l.received>0)?'partial':'ordered';
  const supplierBills=id=>(I.supplierBills.get(id)||[]).filter(x=>x.status!=='cancelled');
  const supplierExpenses=id=>(I.supplierExpenses.get(id)||[]).slice();
  const supplierDue=id=>Math.max(0,(supplier(id)?.openingPaise||0)-sum((I.supplierPayments.get(id)||[]).filter(x=>x.billId==='opening'),'amountPaise'))+sum(supplierBills(id),purchaseDue)+sum(supplierExpenses(id),expenseDue);
  const noteReasons=['Physical count','Damage','Entry correction','Other'];
  A.on('op-close',()=>A.close());
  A.on('op-search',({key},el)=>{state(key).q=el.value;const p=el.selectionStart;A.refresh();const next=document.querySelector(`[data-op-search="${key}"]`);if(next){next.focus();next.setSelectionRange(p,p);}});
  A.on('op-period',()=>A.modal({title:'रिपोर्ट की तारीख',body:form('op-period-save',grid(F('शुरू','from',period().from,{type:'date',required:true})+F('अंत','to',period().to,{type:'date',required:true})),'तारीख लागू करें')}));
  const CT=(hi,en)=>A.s.uiLanguage==='en'?en:hi;
  const manualCorrection=ledgerId=>O.ready&&O.rights.financeWrite===true&&O.manualCorrectionVersion===1&&Array.isArray(O.manualCorrectionRows)?O.manualCorrectionRows.find(x=>x.ledgerId===ledgerId&&typeof x.version==='string'):null;
  A.on('op-ledger-detail',({id})=>{const x=O.ledger.find(y=>y.id===id);if(!x)return;A.modal({title:'लेन-देन का विवरण',subtitle:x.ref||x.id,body:detail([['प्रकार',E(kindLabel(x.kind))],['राशि',M(x.amountPaise)],['रिकॉर्ड की तारीख',E(A.date(x.day))],['तरीका',E(methodLabel(x.method||'—'))],['स्रोत',E(sourceLabel(x.source))],['खाता',E(x.account||'—')]])+A.note(x.description||'Source-linked recorded entry')+`<div class="form-actions">${B('इस रिकॉर्ड का CSV','op-ledger-export',{id},'secondary')}${manualCorrection(x.id)?B(CT('बदलें','Edit'),'op-manual-edit',{ledgerId:x.id},'secondary')+B(CT('हटाएँ','Delete'),'op-manual-delete',{ledgerId:x.id},'danger','trash'):''}</div>`});});
  function manualEditor(ledgerId,remove=false){const x=manualCorrection(ledgerId);if(!x)throw Error('Current independent manual cashbook entry is unavailable.');const methods=['Cash','UPI','Card','Bank Transfer',...(x.source==='restaurant'?['Other']:[])];A.modal({title:remove?CT('गलत कैशबुक एंट्री हटाएँ','Delete mistaken cashbook entry'):CT('कैशबुक एंट्री बदलें','Edit cashbook entry'),subtitle:x.description,body:form(remove?'op-manual-delete-save':'op-manual-edit-save',A.note(CT('सिर्फ दर्ज हुई manual entry सुधरेगी। कोई वास्तविक बैंक ट्रांसफर या रिफंड नहीं होगा। मूल जानकारी audit में रहेगी।','Only the recorded manual entry changes. No bank transfer or refund is performed. The original is retained in the audit.'))+detail([[CT('तारीख','Date'),E(A.date(x.day))],[CT('रकम','Amount'),M(x.amountPaise)],[CT('दिशा','Direction'),x.direction==='in'?CT('अंदर','In'):CT('बाहर','Out')]])+(remove?'':grid(F(CT('तारीख','Date'),'day',x.day,{type:'date',required:true,max:BUSINESS_DAY})+moneyField(CT('रकम (₹)','Amount (₹)'),'amount',x.amountPaise,{min:.01})+F(CT('श्रेणी','Category'),'category',x.category,{required:true,maxlength:80})+F(CT('विवरण','Description'),'description',x.description,{required:true,maxlength:250,type:'textarea'})+F(CT('तरीका','Method'),'method',x.method,{type:'select',options:methods})+(x.source==='hotel'?F(CT('खाता नोट','Account note'),'accountNote',x.accountNote||'',{maxlength:80}):'')))+F(CT('सुधार का कारण','Correction reason'),'reason','',{required:true,type:'textarea',minlength:3,maxlength:500})+F(CT('मैं पुष्टि करता हूँ','Confirm correction'),'reviewed','',{type:'checkbox',required:true}),remove?CT('हटाएँ','Delete'):CT('सहेजें','Save'),{id:x.id,source:x.source,ledgerId:x.ledgerId,expectedVersion:x.version,token:token()})});}
  A.on('op-manual-edit',({ledgerId})=>manualEditor(ledgerId,false));
  A.on('op-manual-delete',({ledgerId})=>manualEditor(ledgerId,true));
  A.on('op-ledger-export',({id})=>{const x=O.ledger.find(y=>y.id===id);if(x)csv('bite-transaction.csv',['Date','Reference','Kind','Source','Method','Amount INR'],[[x.day,x.ref,x.kind,x.source,x.method,x.amountPaise/100]]);});

  // ACCOUNTS: all totals follow posted source events, not independent counters.
  A.route('daily-book',{title:'दिन का हिसाब',subtitle:'बिक्री, मिली रकम और किए गए भुगतान का साफ़ हिसाब।',section:'accounts',icon:'book',permission:'finance'},()=>{
    const rows=ledger(),sales=salesAmount(rows),collections=collectionAmount(rows),payments=sum(rows.filter(x=>x.kind==='expense'||x.kind==='refund'),'amountPaise');
    return tabs('accounts')+dates()+accountingReviewButton()+metrics([['बिक्री',M(sales),CT('अंतिम होटल बिल, अलग POS और ऑनलाइन फूड','Final hotel bills, standalone POS and online food')],[CT('दर्ज जमा (जाँच बाकी)','Recorded inflows (review)'),M(collections),CT('शुरुआती शेष और मैन्युअल जमा शामिल हो सकते हैं','Opening balances and manual entries may be included'),'orange'],['भुगतान / refund',M(payments),'Actual outflows'],['जमा सुरक्षा राशि',M(O.depositHeldPaise),'चुनी हुई अंतिम तारीख तक held']])+A.panel('हर स्रोत का हिसाब',table(['रेफ़रेंस','प्रकार','तरीका','राशि','विवरण'],searchRows(rows,'daily',['ref','description','source']).map(x=>[cell(x.ref||x.id,x.description),E(kindLabel(x.kind)),E(methodLabel(x.method||'—')),M(x.amountPaise),B('खोलें','op-ledger-detail',{id:x.id},'ghost')])),rowActions(search('daily')+B('CSV डाउनलोड','op-export',{kind:'daily'},'secondary','download')))+A.note('बिक्री: अंतिम hotel bill और standalone POS एक बार। Timestamp वाले records का दिन सुबह 11 बजे बदलता है; चुनी हुई accounting dates अपने दिन पर रहती हैं। जमा राशि बिक्री नहीं है।')+A.note(CT('दर्ज जमा का कुल सत्यापित ग्राहक भुगतान नहीं है। मूल स्रोत और बैंक मिलान अलग जाँचें।','Recorded inflows are not verified customer receipts. Review original sources and bank reconciliation separately.'));
  });
  A.route('expenses',{title:'खर्च और भुगतान',subtitle:'बिल, उसकी रसीद और बाकी भुगतान एक जगह।',section:'accounts',icon:'receipt',permission:'finance'},()=>{
    const all=O.expenses.filter(inRange).filter(x=>workspace({workspace:x.workspace})),f=state('expenses');let rows=searchRows(all,'expenses',['title','id','category']);if(f.status!=='all')rows=rows.filter(x=>f.status==='missing'?!x.receipt:expenseStatus(x)===f.status);
    return tabs('accounts')+dates()+metrics([['कुल खर्च',M(sum(all,'amountPaise')),`${all.length} ${A.s.uiLanguage==='en'?(all.length===1?'bill':'bills'):'बिल'}`],['बिलों पर भुगतान',M(sum(all,expenseAmount)),'इन बिलों पर अब तक'],['बाकी भुगतान',M(sum(all,expenseDue)),'Part-paid + unpaid','orange'],['रसीद बाकी',String(all.filter(x=>!x.receipt).length),'फ़ाइल जोड़ सकते हैं']])+A.panel('खर्च रजिस्टर',`<div class="toolbar">${search('expenses','खर्च / category खोजें')}${filter('expenses',[['all','सभी'],['unpaid','बाकी'],['partial','आंशिक'],['paid','Paid'],['missing','रसीद नहीं']])}</div>`+table(['खर्च','तारीख','कुल / बाकी','स्थिति','कार्रवाई'],rows.map(x=>[cell(x.title,x.category),E(A.date(x.day)),`${M(x.amountPaise)}<span class="record-meta">${M(expenseDue(x))} बाकी</span>`,A.badge(expenseStatus(x)==='paid'?'Paid':expenseStatus(x)==='partial'?'आंशिक':'बाकी',expenseStatus(x)==='paid'?'green':'orange'),B('विवरण','op-expense-detail',{id:x.id},'ghost')])),rowActions(B('खर्च जोड़ें','op-expense-edit',{},'primary','plus')+B('CSV','op-export',{kind:'expenses'},'secondary')));
  });
  function expenseEditor(id){const x=O.expenses.find(y=>y.id===id)||{id:'',title:'',day:DAY,category:'Kitchen',workspace:A.s.mode==='hotel'?'hotel':'restaurant',amountPaise:0,note:'',supplierId:''};A.modal({title:x.id?'खर्च बदलें':'नया खर्च',body:form('op-expense-save',grid(F('खर्च का नाम','title',x.title,{required:true})+moneyField('कुल बिल (₹)','amount',x.amountPaise,{min:.01})+F('बिल की तारीख','day',x.day,{type:'date',required:true})+F('Category','category',x.category,{type:'select',options:['Kitchen','Utilities','Housekeeping','Repairs','Travel','Other']})+F('Workspace','workspace',x.workspace,{type:'select',options:[{value:'hotel',label:'Hotel'},{value:'restaurant',label:'Restaurant'},{value:'shared',label:'Shared'}]})+F('सप्लायर (वैकल्पिक)','supplierId',x.supplierId,{type:'select',disabled:!!x.payments?.length,options:[{value:'',label:'कोई नहीं'},...options(O.suppliers)]})+F('नोट','note',x.note,{type:'textarea',rows:2})+(!x.id?F('Payment status','initialMethod','unpaid',{type:'select',options:[{value:'unpaid',label:'Pay later · अभी बाकी'},{value:'cash',label:'Paid now · Cash'},{value:'upi',label:'Paid now · UPI'},{value:'bank',label:'Paid now · Bank'}]}):'')+F('रसीद की तस्वीर','receipt','',{type:'file',accept:'image/png,image/jpeg,image/webp,application/pdf',hint:'निजी receipt storage में सेव; अधिकतम 2 MB.'}))+A.note('Pay later में केवल बिल बनता है। Paid now चुनने पर खर्च और वास्तविक payment की अलग entries बनती हैं।'),'खर्च सेव करें',{id:x.id,token:token()})});}
  A.on('op-expense-edit',({id})=>expenseEditor(id));
  const paymentCorrection=(id,paymentId)=>O.ready&&O.rights.financeWrite===true&&O.expensePaymentCorrectionVersion===1&&Array.isArray(O.expensePaymentCorrectionRows)?O.expensePaymentCorrectionRows.find(x=>x.billId===id&&x.id===paymentId&&typeof x.version==='string'):null;
  let expenseDetailSequence=0;
  async function expenseDetail(id){const sequence=++expenseDetailSequence,scope=A.scope(),modalSequence=A._modalSequence,navigation=A._navigationSequence,view=A.view;const x=O.expenses.find(y=>y.id===id);if(!x)return;let receiptData=x.receipt?.data;if(x.receipt?.path){const r=await A.ctx.sb.storage.from(x.receipt.bucket||'bite-owner-receipts').createSignedUrl(x.receipt.path,120);A.assertCurrent(scope);if(sequence!==expenseDetailSequence||modalSequence!==A._modalSequence||navigation!==A._navigationSequence||view!==A.view||O.expenses.find(y=>y.id===id)!==x)return;if(r.error)throw r.error;receiptData=r.data.signedUrl;}A.modal({title:x.title,subtitle:x.id,body:detail([['बिल की तारीख',E(A.date(x.day))],['कुल रकम',M(x.amountPaise)],['दर्ज भुगतान',M(expenseAmount(x))],['बाकी',M(expenseDue(x))]])+`<p class="muted">${E(x.note||'कोई अतिरिक्त नोट नहीं')}</p>`+(x.receipt?`<div class="op-receipt">${x.receipt.type==='application/pdf'?`<a class="btn secondary" href="${E(receiptData)}" target="_blank" rel="noopener noreferrer">PDF रसीद खोलें</a>`:`<img src="${E(receiptData)}" alt="खर्च की सुरक्षित रसीद">`}<span>${E(x.receipt.name)}</span></div>`:A.note('इस खर्च में रसीद की तस्वीर अभी नहीं जोड़ी गई है।'))+A.panel('भुगतान इतिहास',table(['तारीख','तरीका','रेफ़रेंस','राशि',CT('सुधार','Correction')],x.payments.map(p=>[E(A.date(p.day)),E(methodLabel(p.method)),E(p.reference),M(p.amountPaise),paymentCorrection(x.id,p.id)?rowActions(B(CT('बदलें','Edit'),'op-payment-correct',{id:x.id,paymentId:p.id,kind:'edit'},'secondary')+B(CT('हटाएँ','Void'),'op-payment-correct',{id:x.id,paymentId:p.id,kind:'void'},'danger')):'—'])))+(x.history?.length?A.panel('बदलाव का इतिहास',table(['समय','क्या बदला'],x.history.map(v=>[E(v.at.slice(0,16).replace('T',' ')),E(v.changes)]))):'')+rowActions(B('बदलें / रसीद जोड़ें','op-expense-edit',{id},'secondary')+(canDeleteExpense(x)?B('हटाएँ / Delete','op-expense-delete',{id},'danger','trash'):'')+(expenseDue(x)>0?B('भुगतान दर्ज करें','op-expense-pay',{id}):A.badge('पूरा भुगतान दर्ज','green')))});}
  A.on('op-payment-correct',({id,paymentId,kind})=>{const x=paymentCorrection(id,paymentId),bill=I.expenses.get(id);if(!x||!bill||!['edit','void'].includes(kind))throw Error('Current expense payment correction unavailable');const max=(expenseDue(bill)+x.amountPaise)/100,method=({'Cash':'cash','UPI':'upi','Card':'card','Bank Transfer':'bank'})[x.method];A.modal({title:kind==='edit'?CT('गलत भुगतान रिकॉर्ड सुधारें','Correct mistaken payment record'):CT('गलत दर्ज भुगतान हटाएँ','Void mistaken payment record'),subtitle:bill.title,body:form('op-payment-correct-save',A.note(CT('केवल गलत दर्ज भुगतान का रिकॉर्ड बदलें। यदि वास्तविक पैसा दिया गया था और अब वापस मिला है, यह विकल्प इस्तेमाल न करें। कोई पैसा ट्रांसफर नहीं होगा।','Only correct a mistakenly recorded payment. Do not use for a genuine payment that was later refunded. No money will be transferred.'))+detail([[CT('मूल रकम','Original amount'),M(x.amountPaise)],[CT('मूल तारीख','Original date'),E(A.date(x.day))],[CT('मूल तरीका','Original method'),E(x.method)]])+(kind==='edit'?grid(moneyField(CT('सही रकम (₹)','Correct amount (₹)'),'amount',x.amountPaise,{min:.01,max})+F(CT('सही तारीख','Actual date'),'day',x.day,{type:'date',required:true,min:bill.day,max:BUSINESS_DAY})+methodField(method)+F(CT('सही रेफ़रेंस','Correct reference'),'reference',x.reference||'',{required:true,maxlength:250})):A.note(CT('गलत भुगतान हटने पर खर्च की बाकी राशि बढ़ेगी।','The unpaid bill balance will increase when this mistaken payment is removed.')))+F(CT('सुधार का कारण','Correction reason'),'reason','',{type:'textarea',required:true,minlength:8,maxlength:500})+F(CT('मूल भुगतान रिकॉर्ड गलत था','The original recorded payment was incorrect'),'mistakenRecord','',{type:'checkbox',required:true})+F(CT('मैं सुधार की पुष्टि करता हूँ','Confirm correction'),'reviewed','',{type:'checkbox',required:true}),kind==='edit'?CT('सुधार सहेजें','Save correction'):CT('गलत भुगतान हटाएँ','Void mistaken payment'),{id,paymentId,correctionKind:kind,expectedVersion:x.version,token:token()})});});
  function canDeleteExpense(x){return !!x&&O.ready&&O.expenseDeleteVersion===1&&O.rights.financeWrite===true&&Array.isArray(O.expenseDeleteIds)&&O.expenseDeleteIds.includes(x.id)&&typeof x.updatedAt==='string'&&x.updatedAt.length>0;}
  A.on('op-expense-detail',({id})=>expenseDetail(id));
  A.on('op-expense-delete',({id})=>{const x=I.expenses.get(id);if(!canDeleteExpense(x))throw Error('This expense cannot be deleted. Refresh the current record.');A.modal({title:'खर्च हटाएँ / Delete expense',subtitle:x.title,body:form('op-expense-deleted',A.note('Only an independent unpaid bill can be deleted. Original details and reason remain in the audit log. No payment is reversed.')+detail([['बिल की तारीख',E(A.date(x.day))],['कुल रकम',M(x.amountPaise)]])+F('हटाने का कारण / Reason','reason','',{type:'textarea',required:true,minlength:3,maxlength:500})+F('मैं पुष्टि करता हूँ / Confirm deletion','reviewed','',{type:'checkbox',required:true}), 'खर्च हटाएँ',{id:x.id,expectedUpdated:x.updatedAt,token:token()})});});
  A.on('op-expense-pay',({id})=>{const x=O.expenses.find(y=>y.id===id);A.modal({title:'खर्च का भुगतान दर्ज करें',subtitle:x.title,body:form('op-expense-payment',A.note(`बाकी ${M(expenseDue(x))}। पहले से किए गए भुगतान की जानकारी दर्ज करें।`)+grid(moneyField('दी गई रकम (₹)','amount',expenseDue(x),{min:.01,max:expenseDue(x)/100})+F('भुगतान की तारीख','day',DAY,{type:'date',required:true})+methodField()+F('रेफ़रेंस / नोट','reference','',{required:true,placeholder:'Cash voucher या bank reference'})),'भुगतान सेव करें',{id,token:token()})});});

  // Customer statements retain opening balances, due sources and receipt allocation.
  const customer=id=>I.customers.get(id);
  function customerEntries(id){return (I.customerLedger.get(id)||[]).slice().sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id));}
  const customerBalance=id=>customer(id)?.balancePaise||0;
  A.route('khata',{title:'ग्राहक खाता',subtitle:'किसका कितना बाकी है, और किस बिल से आया है।',section:'accounts',icon:'users',permission:'finance'},()=>{const rows=searchRows(O.customers,'khata',['name','id','note']).filter(x=>state('khata').status!=='due'||customerBalance(x.id)>0);return tabs('accounts')+(A.s.mode!=='restaurant'?A.panel('Hotel guest credit',A.note('Hotel की बाकी उसके मूल folio पर सुरक्षित है।')+N('Guest Khata खोलें','guest-bills',{filter:'credit'},'secondary')):'')+metrics([['कुल ग्राहक बाकी',M(sum(O.customers,c=>customerBalance(c.id))),'Opening + credit − collections','orange'],['बाकी वाले ग्राहक',String(O.customers.filter(c=>customerBalance(c.id)>0).length),'Source-linked accounts'],['आज जमा',M(sum(O.customerLedger.filter(l=>l.day===DAY),'credit')),'Receipt date के अनुसार']])+A.panel('ग्राहक सूची',`<div class="toolbar">${search('khata','ग्राहक खोजें')}${filter('khata',[['all','सभी'],['due','रकम बाकी']])}</div>`+table(['ग्राहक','नोट','बाकी','कार्रवाई'],rows.map(x=>[cell(x.name,x.id),E(x.note||'—'),M(customerBalance(x.id)),N('खाता खोलें','customer-ledger',{id:x.id},'ghost')])),B('ग्राहक जोड़ें','op-customer-edit',{},'primary'));});
  A.route('customer-ledger',{title:'ग्राहक का स्टेटमेंट',subtitle:'हर जमा और बाकी का मूल रेफ़रेंस।',section:'accounts',icon:'book',permission:'finance'},()=>{const x=A.p.id?customer(A.p.id):O.customers[0];if(!x)return A.empty('ग्राहक नहीं है','पहले एक ग्राहक जोड़ें',N('ग्राहक सूची','khata'));let running=0;const entries=customerEntries(x.id),brought=sum(entries.filter(e=>e.day<period().from),e=>e.debit-e.credit);const rows=entries.filter(inRange).map(e=>{running+=e.debit-e.credit;return[E(A.date(e.day)),cell(e.ref,e.description),e.debit?M(e.debit):'—',e.credit?M(e.credit):'—',M(brought+running)];});return N('सभी ग्राहक','khata',{},'ghost')+`<div class="op-heading"><div><h2>${E(x.name)}</h2><p>${E(x.note||'')}</p></div><div class="actions">${B('ग्राहक बदलें','op-customer-edit',{id:x.id},'secondary')}${B('बाकी जोड़ें','op-customer-due',{id:x.id},'secondary')}${B('जमा दर्ज करें','op-customer-collect',{id:x.id})}</div></div>`+dates()+metrics([['अभी कुल बाकी',M(customerBalance(x.id)),'सभी तारीखों का balance','orange'],['अवधि से पहले',M(brought),'Brought-forward balance'],['इस अवधि जमा',M(sum(entries.filter(inRange),'credit')),'Actual receipts']])+A.panel('स्टेटमेंट',table(['तारीख','रेफ़रेंस','बाकी +','जमा −','Balance'],rows),B('स्टेटमेंट CSV','op-customer-export',{id:x.id},'secondary'))+A.note('पुरानी बाकी की entry नई बिक्री नहीं बनाती। Hotel checkout की बाकी और POS credit अपनी मूल पहचान रखते हैं।');});
  A.on('op-customer-edit',({id})=>{const x=customer(id)||{name:'',note:'',openingPaise:0,openingDay:DAY};A.modal({title:id?'ग्राहक बदलें':'ग्राहक जोड़ें',body:form('op-customer-save',grid(F('ग्राहक का नाम','name',x.name,{required:true})+F('नोट','note',x.note,{type:'textarea'})+(!id?moneyField('शुरुआती बाकी (₹)','opening',0)+F('शुरुआती तारीख','day',DAY,{type:'date',required:true}):'')),'ग्राहक सेव करें',{id:id||'',token:token()})});});
  A.on('op-customer-due',({id})=>A.modal({title:'ग्राहक की बाकी जोड़ें',subtitle:customer(id)?.name,body:form('op-customer-due-save',grid(moneyField('बाकी रकम (₹)','amount',0,{min:.01})+F('Entry date','day',DAY,{type:'date',required:true})+F('मूल बिल / opening reference','reference','',{required:true})+F('कारण','note','',{required:true}))+A.note('यह रकम ग्राहक खाते में जोड़ती है; इसे नई बिक्री नहीं माना जाएगा।'),'बाकी सेव करें',{id,token:token()})}));
  A.on('op-customer-collect',({id})=>{const balance=customerBalance(id);if(balance<=0){A.modal({title:'खाता साफ़ है',body:A.note('इस ग्राहक की कोई रकम बाकी नहीं है।','success')});return;}A.modal({title:'जमा दर्ज करें',subtitle:customer(id)?.name,body:form('op-customer-payment',A.note(`कुल बाकी ${M(balance)}। यह पहले मिली रकम का रिकॉर्ड है।`)+grid(moneyField('मिली रकम (₹)','amount',balance,{min:.01,max:balance/100})+F('रकम मिलने की तारीख','day',DAY,{type:'date',required:true})+methodField()+F('रेफ़रेंस','reference','',{required:true})),'जमा सेव करें',{id,token:token()})});});
  A.on('op-customer-export',({id})=>{let bal=sum(customerEntries(id).filter(e=>e.day<period().from),e=>e.debit-e.credit);const rows=customerEntries(id).filter(inRange).map(e=>{bal+=e.debit-e.credit;return[e.day,e.ref,e.description,e.debit/100,e.credit/100,bal/100];});csv('bite-customer-statement.csv',['Date','Reference','Description','Debit INR','Credit INR','Balance INR'],[[period().from,'Brought forward','',sum(customerEntries(id).filter(e=>e.day<period().from),e=>e.debit-e.credit)/100,0,sum(customerEntries(id).filter(e=>e.day<period().from),e=>e.debit-e.credit)/100],...rows]);});

  // Physical drawer: deposits affect custody, never revenue; closing retains a snapshot.
  let cashReview=null;
  const cashDirection=x=>x.depositApplied?0:['collection','deposit-in'].includes(x.kind)?1:['expense','refund','deposit-out'].includes(x.kind)?-1:x.kind==='transfer'?(x.direction==='in'?1:-1):0;
  const cashEntries=day=>(I.cashLedger.get(day)||[]).filter(x=>x.method==='cash'&&cashDirection(x)!==0);
  const cashOpening=day=>Number(O.cashSnapshots?.[day]?.openingPaise||0);
  const cashExpected=day=>cashOpening(day)+sum(cashEntries(day),x=>x.amountPaise*cashDirection(x));
  function cashAllowed(day,method){if(method==='cash'&&O.cashClosings.some(x=>x.day===day&&x.status==='closed')){A.modal({title:'इस दिन का Cash closing सेव है',body:A.note('इस locked दिन पर नया नकद record नहीं जुड़ सकता। किसी खुले दिन पर documented correction करें।')+N('Cashbook खोलें','cashbook')});return false;}return true;}
  A.route('cashbook',{title:'Cashbook और दिन बंद',subtitle:'पूरी property का नकद: होना चाहिए कितना, गिना कितना, अंतर क्यों है।',section:'accounts',icon:'wallet',permission:'finance'},()=>{const day=O.cashDay||BUSINESS_DAY,rows=cashEntries(day),expected=cashExpected(day),closing=O.cashClosings.find(x=>x.day===day&&x.status==='closed'),legacy=O.legacyCashLocks?.find(x=>x.day===day);return tabs('accounts')+`<div class="toolbar">${F('कारोबार की तारीख','cashDay',day,{type:'date',change:'op-cash-day'})}${statusBadge(closing?'Closing saved':legacy?'Legacy day locked':'Open day',closing?'green':'orange')}</div>`+metrics([['Opening float',M(cashOpening(day)),O.cashSnapshots?.[day]?.openingSource||'Opening cash input'],['नकद अंदर',M(sum(rows.filter(x=>cashDirection(x)>0),'amountPaise')),'Collections + deposits'],['नकद बाहर',M(sum(rows.filter(x=>cashDirection(x)<0),'amountPaise')),'Payments + refunds'],['अपेक्षित नकद',M(expected),'Opening + in − out','green']])+`<div class="grid cols-2">${A.panel('गिनती और मिलान',closing?detail([['गिना हुआ नकद',M(closing.countedPaise)],['सेव की गई अपेक्षा',M(closing.expectedPaise)],['अंतर',M(closing.variancePaise)],['कारण',E(closing.note||'मिलान सही')]])+rowActions(B('Closing देखें','op-cash-view',{id:closing.id},'secondary')+B('दोबारा खोलें','op-cash-reopen',{id:closing.id},'ghost')):legacy?detail([['पुराना बंद रिकॉर्ड',E(legacy.source)],['उस समय गिना नकद',M(legacy.countedPaise)],['उस समय अपेक्षित',M(legacy.expectedPaise)]])+A.note('पुराना दिन बंद है। सभी स्रोत जाँचकर Owner इसे दोबारा खोल सकते हैं।')+(O.legacyCashReview?.canReopen?B('दिन दोबारा खोलें','op-cash-reopen',{legacyDay:day},'secondary'):A.note('Property और संबंधित restaurant cashbooks की Owner अनुमति चाहिए।')):A.note('पहले नोट और सिक्के गिनें। अंतर होने पर कारण लिखें।')+B('नकद गिनें और जाँचें','op-cash-count',{day}))}${A.panel('जमा राशि अलग',detail([['नकद deposit लिया',M(sum(rows.filter(x=>x.kind==='deposit-in'),'amountPaise'))],['नकद deposit लौटाया',M(sum(rows.filter(x=>x.kind==='deposit-out'||x.depositApplied),'amountPaise'))]])+A.note('Deposit इस ड्रॉअर में रखा नकद हो सकता है; इसे बिक्री या आय में नहीं जोड़ते।'))}</div>`+A.panel('नकद की हर चाल',table(['रेफ़रेंस','प्रकार','अंदर','बाहर','विवरण'],rows.map(x=>[cell(x.ref,x.description),E(kindLabel(x.kind)),cashDirection(x)>0?M(x.amountPaise):'—',cashDirection(x)<0?M(x.amountPaise):'—',B('खोलें','op-ledger-detail',{id:x.id},'ghost')])),B('Cashbook CSV','op-export',{kind:'cash',day},'secondary'))+A.panel('पुरानी closing',table(['तारीख','गिना','अंतर','स्थिति','विवरण'],O.cashClosings.map(x=>[E(A.date(x.day)),M(x.countedPaise),M(x.variancePaise),A.badge(x.status==='closed'?'Closed':'Reopened',x.status==='closed'?'green':'gray'),B('देखें','op-cash-view',{id:x.id},'ghost')])) )+(O.legacyCashReopens.length?A.panel('पुराने दिनों को दोबारा खोलने का इतिहास',table(['तारीख','कारण','समय','मूल snapshots'],O.legacyCashReopens.map(x=>[E(A.date(x.day)),E(x.reason),E(A.date(x.reopenedAt)),B('देखें','op-cash-view',{id:x.id,legacyReopen:true},'ghost')]))):'');});
  A.on('op-cash-day',(_,el)=>{O.cashDay=el.value;A.refresh();});
  A.on('op-cash-count',({day})=>{if(O.legacyCashLocks?.some(x=>x.day===day))return A.unavailable('पुराना दिन बंद है','मूल cashbook closing की जाँच के बिना इस दिन नया closing नहीं बनता।');A.modal({title:'नकद गिनती',subtitle:A.date(day),body:form('op-cash-review',F('Opening cash (₹)','opening',cashOpening(day)/100,{type:'number',min:0,step:.01,required:true})+`<div class="op-denominations">${[500,200,100,50,20,10,5,2,1].map(n=>F(`₹${n} के नोट / सिक्के`,'n'+n,0,{type:'number',min:0,step:1,input:'op-cash-live'})).join('')}</div><div class="op-count-total" id="op-cash-total">गिना गया: ${M(0)}</div>`+F('या कुल गिनी हुई रकम (₹)','counted','',{type:'number',min:0,step:.01,hint:'इसे भरेंगे तो कुल रकम इस्तेमाल होगी।'})+F('अंतर / closing note','note','',{type:'textarea',rows:2}),'मिलान देखें',{day,token:token()})});});
  function currentCashProof(day){
    if(!O.ready||day!==(O.cashDay||BUSINESS_DAY)||O.cashClosings.some(x=>x.day===day&&x.status==='closed')||O.legacyCashLocks?.some(x=>x.day===day))throw Error('Cash closing changed. Review the current open day again.');
    const snapshot=O.cashSnapshots?.[day];
    if(!snapshot||typeof snapshot.sourceHash!=='string'||!/^[a-f0-9]{32}$/i.test(snapshot.sourceHash))throw Error('Cash source could not be verified. Reload and review.');
    const rows=cashEntries(day),delta=sum(rows,x=>x.amountPaise*cashDirection(x));
    if(rows.some(x=>!Number.isSafeInteger(x.amountPaise)||x.amountPaise<0)||!Number.isSafeInteger(delta))throw Error('Cash source total is invalid. Review ledger.');
    const version=Number(snapshot.closingVersion??0);
    if(!Number.isSafeInteger(version)||version<0)throw Error('Cash closing version is invalid. Reload and review.');
    return {day,sourceHash:snapshot.sourceHash,legacyReopenId:snapshot.legacyReopenId||null,expectedClosingVersion:version,delta};
  }
  A.on('op-cash-live',(_,el)=>{
    const f=el.closest('form'),out=document.getElementById('op-cash-total');if(!out)return;
    try{const counts=Object.fromEntries([500,200,100,50,20,10,5,2,1].map(n=>['n'+n,f.elements['n'+n]?.value]));out.textContent='गिना गया: '+M(window.BiteCashClosing.denominations(counts));}
    catch{out.textContent='Invalid note / coin count';}
  });
  A.form('op-cash-review',d=>{
    cashReview=null;
    try{
      const api=window.BiteCashClosing;api.validateDate(d.day,DAY);
      const proof=currentCashProof(d.day),opening=api.paise(d.opening,'Opening cash'),
        counted=String(d.counted??'').trim()!==''?api.paise(d.counted,'Counted cash'):api.denominations(d),
        expected=opening+proof.delta,variance=counted-expected,note=String(d.note||'').trim();
      if(!Number.isSafeInteger(expected)||expected<0||!Number.isSafeInteger(variance))throw Error('Expected cash is invalid. Review the opening and source entries.');
      if(variance!==0&&note.length<8)throw Error('Explain cash variance in at least 8 characters.');
      const scope=A.scope(),reviewToken=token();
      const payload={day:d.day,opening:(opening/100).toFixed(2),countedPaise:counted,expectedPaise:expected,note,sourceHash:proof.sourceHash,legacyReopenId:proof.legacyReopenId,expectedClosingVersion:proof.expectedClosingVersion};
      cashReview={scopeKey:scope.key,reviewToken,proof,payload};
      A.modal({title:'Closing की अंतिम जाँच',body:detail([['अपेक्षित',M(expected)],['गिना',M(counted)],['अंतर',M(variance)],['कारण',E(note||'मिलान सही')]])+A.note('Closing lock होने पर इस दिन की नई financial entries रोकी जाती हैं। Source records बदलें तो review फिर करें।')+form('op-cash-save',F('मैंने गिनती और अंतर जाँच लिया है','reviewed',false,{type:'checkbox',required:true}),'Closing सेव करें',{day:d.day,token:reviewToken})});
    }catch(error){cashReview=null;A.toast(error.message||'Review cash count again.');return false;}
  });
  A.on('op-cash-view',({id,legacyReopen})=>{if(legacyReopen){const x=O.legacyCashReopens.find(y=>y.id===id);if(!x)throw Error('Saved reopening फिर load करें।');return A.modal({title:'पुराना दिन दोबारा खोला गया',subtitle:A.date(x.day),body:detail([['कारण',E(x.reason)],['सेव होने का समय',E(A.date(x.reopenedAt))]])+table(['पुराना स्रोत','रेफ़रेंस','अपेक्षित','गिना'],(x.sources||[]).map(y=>[E(y.source),E(y.id),M(y.expectedPaise),M(y.countedPaise)]))+A.note('पुराने snapshots सुरक्षित हैं। दोबारा closing करने पर नया रिकॉर्ड बनता है।')});}const x=O.cashClosings.find(y=>y.id===id);if(!x)throw Error('Closing फिर load करें।');A.modal({title:'सेव किया Cash closing',subtitle:A.date(x.day),body:detail([['Expected',M(x.expectedPaise)],['Counted',M(x.countedPaise)],['Variance',M(x.variancePaise)],['Status',E(x.status)]])+`<p>${E(x.note||'गिनती सही मिली')}</p>`+(x.reopenReason?A.note(`दोबारा खोलने का कारण: ${E(x.reopenReason)}`):'')+A.note(`${x.entryIds.length} source entries के साथ यह snapshot सेव हुआ।`)});});
  A.on('op-cash-reopen',({id,legacyDay})=>{if(legacyDay){const review=O.legacyCashReview,locks=O.legacyCashLocks.filter(x=>x.day===legacyDay);if(!review||review.day!==legacyDay||!locks.length)throw Error('इस दिन का closing review फिर load करें।');if(!review.canReopen)return A.unavailable('Owner की अनुमति चाहिए','Property और हर जुड़े हुए बंद restaurant cashbook में Owner की अनुमति चाहिए।');return A.modal({title:'पुराना दिन दोबारा खोलें',subtitle:A.date(legacyDay),body:table(['बंद स्रोत','रेफ़रेंस','अपेक्षित','गिना'],locks.map(x=>[E(x.source),E(x.id),M(x.expectedPaise),M(x.countedPaise)]))+A.note('इन सभी पुराने closing records के snapshots सुरक्षित रहेंगे। कारण सेव होगा और अगली closing एक नया रिकॉर्ड बनाएगी।')+form('op-cash-reopen-save',F('दोबारा खोलने का कारण','reason','',{required:true,minlength:8,type:'textarea'})+F('मैंने सभी बंद स्रोत और कारण जाँच लिए हैं','reviewed',false,{type:'checkbox',required:true}),'दिन दोबारा खोलें',{day:legacyDay,legacySourceHash:review.sourceHash,legacy:'true'})});}return A.modal({title:'Cash closing दोबारा खोलें',body:form('op-cash-reopen-save',F('कारण','reason','',{required:true,minlength:8,type:'textarea'}),'दोबारा खोलें',{id})});});

  A.route('settlements',{title:'Settlement और refunds',subtitle:'मिली रकम, payout और refund की अलग स्थिति।',section:'accounts',icon:'bank',permission:'finance'},()=>{const f=state('settlements'),rows=O.settlements.filter(inRange).filter(x=>f.status==='all'||x.status.toLowerCase()===f.status),refunds=ledger().filter(x=>x.kind==='refund');return tabs('accounts')+dates()+metrics([['Payout की अपेक्षा',M(sum(O.settlements,x=>x.grossPaise-x.feePaise-x.refundPaise)),'Gross − fees − refund'],['मिलान बाकी',String(O.settlements.filter(x=>x.status==='Pending').length),'Recorded review'],['Refund outflow',M(sum(refunds,'amountPaise')),'दर्ज की गई वापसी']])+A.panel('Payout मिलान',filter('settlements',[['all','सभी'],['pending','बाकी'],['matched','मिलान हुआ']])+table(['Batch','Gross / net','स्थिति','कार्रवाई'],rows.map(x=>[cell(x.id,A.date(x.day)),`${M(x.grossPaise)}<span class="record-meta">Net ${M(x.grossPaise-x.feePaise-x.refundPaise)}</span>`,statusBadge(x.status)+(x.mismatchNote?`<span class="record-meta">अंतर ${M((x.receivedPaise||0)-(x.grossPaise-x.feePaise-x.refundPaise))}</span>`:''),B('मिलान देखें','op-settlement-detail',{id:x.id},'ghost')])),B('CSV','op-export',{kind:'settlements'},'secondary'))+A.panel('Refund रिकॉर्ड',table(['रेफ़रेंस','तारीख','राशि','विवरण'],refunds.map(x=>[E(x.ref),E(A.date(x.day)),M(x.amountPaise),B('विवरण','op-ledger-detail',{id:x.id},'ghost')])))+A.note('यह आपका जाँच रिकॉर्ड है। Provider का payout status अलग सुरक्षित रहता है; यहाँ पैसा transfer नहीं होता।');});
  A.on('op-settlement-detail',({id})=>{const x=O.settlements.find(y=>y.id===id);A.modal({title:'Payout की जाँच',subtitle:id,body:detail([['Gross receipts',M(x.grossPaise)],['Fees',M(x.feePaise)],['Refunds',M(x.refundPaise)],['Expected net',M(x.grossPaise-x.feePaise-x.refundPaise)]])+`<p class="muted">${E(x.note)}</p><p>Source: ${x.receiptRefs.map(E).join(', ')}</p>`+(x.status==='Matched'?detail([['मिलान की तारीख',E(A.date(x.matchedDay))],['Bank reference',E(x.reference)]]):form('op-settlement-save',grid(F('मिलान की तारीख','day',DAY,{type:'date',required:true})+F('Bank reference','reference','',{required:true})+moneyField('मिली net रकम (₹)','amount',x.receivedPaise??(x.grossPaise-x.feePaise-x.refundPaise),{min:0})+F('रकम अलग हो तो जाँच का कारण','mismatchNote',x.mismatchNote||'',{type:'textarea'})),'मिलान सेव करें',{id}))});});

  // STOCK & SUPPLIERS: invoice, delivery and payment each have their own source.
  A.route('suppliers',{title:'सप्लायर खाते',subtitle:'खरीद बिल और भुगतान का मिलान, सप्लायर के अनुसार।',section:'business',icon:'truck',permission:'cap:inventory'},()=>{const rows=searchRows(O.suppliers,'suppliers',['name','category','contact']).filter(x=>state('suppliers').status!=='due'||supplierDue(x.id)>0);return tabs('stock')+metrics([['सप्लायर',String(O.suppliers.filter(x=>x.active).length),'Active directory'],['सप्लायर की बाकी',M(sum(O.suppliers,x=>supplierDue(x.id))),'Purchase + service bills','orange'],['दर्ज भुगतान',M(sum(O.supplierPayments,'amountPaise')),'Actual payment records']])+A.panel('सप्लायर सूची',`<div class="toolbar">${search('suppliers','सप्लायर खोजें')}${filter('suppliers',[['all','सभी'],['due','बाकी वाले']])}</div>`+table(['सप्लायर','Category','बाकी','खाता'],rows.map(x=>[cell(x.name,x.id),E(x.category),M(supplierDue(x.id)),B('खाता खोलें','op-supplier-detail',{id:x.id},'ghost')])),B('सप्लायर जोड़ें','op-supplier-edit',{},'primary'))+A.note('Purchase और सप्लायर से जुड़े expense bills इसी खाते में दिखते हैं। भुगतान दोनों views में जुड़ा रहता है; कोई दोहरी payment entry नहीं बनती।');});
  A.on('op-supplier-edit',({id})=>{const x=supplier(id)||{name:'',category:'Pantry',contact:'',note:'',openingPaise:0};A.modal({title:id?'सप्लायर बदलें':'नया सप्लायर',body:form('op-supplier-save',grid(F('नाम','name',x.name,{required:true})+F('Category','category',x.category,{required:true})+F('Contact note','contact',x.contact)+F('नोट','note',x.note,{type:'textarea'})+(!id?moneyField('पुराना opening due (₹)','opening',0):'')),'सप्लायर सेव करें',{id:id||'',token:token()})});});
  function supplierDetail(id){const x=supplier(id),bills=supplierBills(id),payments=O.supplierPayments.filter(p=>p.supplierId===id);A.modal({title:x.name,subtitle:x.category,wide:true,body:detail([['Opening due',M(x.openingPaise)],['Bills + service expenses',M(sum(bills,purchaseTotal)+sum(supplierExpenses(id),'amountPaise'))],['अब तक भुगतान',M(sum(payments,'amountPaise'))],['बाकी',M(supplierDue(id))]])+`<p>${E(x.note||'कोई नोट नहीं')}</p>`+A.panel('खरीद बिल',table(['बिल','कुल','बाकी','खोलें'],bills.map(p=>[E(p.reference),M(purchaseTotal(p)),M(purchaseDue(p)),B('विवरण','op-purchase-detail',{id:p.id},'ghost')])))+A.panel('सेवा के खर्च',table(['खर्च','कुल','बाकी','खोलें'],supplierExpenses(id).map(e=>[E(e.title),M(e.amountPaise),M(expenseDue(e)),B('विवरण','op-expense-detail',{id:e.id},'ghost')])))+A.panel('भुगतान',table(['तारीख','बिल','तरीका','राशि'],payments.map(p=>[E(A.date(p.day)),E(p.billId),E(methodLabel(p.method)),M(p.amountPaise)])))+rowActions(B('सप्लायर बदलें','op-supplier-edit',{id},'secondary')+(supplierDue(id)>0?B('भुगतान दर्ज करें','op-supplier-pay',{id}):'')+B('Statement CSV','op-supplier-export',{id},'secondary'))});}
  A.on('op-supplier-detail',({id})=>supplierDetail(id));
  A.on('op-supplier-pay',({id,billId})=>{const open=Math.max(0,supplier(id).openingPaise-sum(O.supplierPayments.filter(p=>p.supplierId===id&&p.billId==='opening'),'amountPaise')),bills=supplierBills(id).filter(p=>purchaseDue(p)>0),opts=[...(open>0?[{value:'opening',label:`Opening · ${M(open)}`}]:[]),...bills.map(p=>({value:p.id,label:`${p.reference} · ${M(purchaseDue(p))}`})),...supplierExpenses(id).filter(e=>expenseDue(e)>0).map(e=>({value:e.id,label:`${e.title} · ${M(expenseDue(e))}`}))];if(!opts.length)return;A.modal({title:'सप्लायर भुगतान',subtitle:supplier(id).name,body:form('op-supplier-payment',grid(F('किस बिल के लिए','billId',billId||opts[0].value,{type:'select',options:opts})+moneyField('दी गई रकम (₹)','amount',0,{min:.01})+F('भुगतान की तारीख','day',DAY,{type:'date',required:true})+methodField()+F('Payment reference','reference','',{required:true}))+A.note('भुगतान बिल की बाकी घटाएगा। इससे stock की quantity नहीं बदलती।'),'भुगतान सेव करें',{id,token:token()})});});
  A.on('op-supplier-export',({id})=>{const rows=[['Opening','Opening due',supplier(id).openingPaise/100,0],...supplierBills(id).map(p=>[p.day,p.reference,purchaseTotal(p)/100,0]),...supplierExpenses(id).map(e=>[e.day,e.id,e.amountPaise/100,0]),...O.supplierPayments.filter(p=>p.supplierId===id).map(p=>[p.day,p.billId,0,p.amountPaise/100])];csv('bite-supplier-statement.csv',['Date','Reference','Billed INR','Paid INR'],rows);});
  A.route('purchases',{title:'खरीद और माल की प्राप्ति',subtitle:'खरीद बिल बनाएँ, आया माल प्राप्त करें, भुगतान अलग रखें।',section:'business',icon:'box',permission:'cap:inventory'},()=>{let rows=O.purchases.filter(inRange);rows=searchRows(rows,'purchases',['id','reference',x=>supplier(x.supplierId)?.name]);if(state('purchases').status!=='all')rows=rows.filter(x=>purchaseStatus(x)===state('purchases').status);const active=rows.filter(x=>x.status!=='cancelled');return tabs('stock')+dates()+metrics([['खरीद राशि',M(sum(active,purchaseTotal)),'Selected bills'],['भुगतान हुआ',M(sum(active,purchasePaid)),'Allocated payments'],['बाकी',M(sum(active,purchaseDue)),'Supplier payable','orange'],['माल आना बाकी',String(active.filter(x=>purchaseStatus(x)!=='received').length),'Open deliveries']])+A.panel('खरीद रजिस्टर',`<div class="toolbar">${search('purchases','बिल / सप्लायर खोजें')}${filter('purchases',[['all','सभी'],['ordered','माल बाकी'],['partial','कुछ आया'],['received','पूरा आया'],['cancelled','रद्द']])}</div>`+table(['खरीद','सप्लायर','कुल / बाकी','माल','कार्रवाई'],rows.map(x=>[cell(x.reference,x.id+' · '+A.date(x.day)),E(supplier(x.supplierId)?.name||'—'),`${M(purchaseTotal(x))}<span class="record-meta">${M(purchaseDue(x))} बाकी</span>`,statusBadge(purchaseStatus(x)),B('विवरण','op-purchase-detail',{id:x.id},'ghost')])),rowActions(B('खरीद जोड़ें','op-purchase-edit',{},'primary')+B('CSV','op-export',{kind:'purchases'},'secondary')));});
  function purchaseEditor(id){if(!O.suppliers.length||!O.stock.length)return A.unavailable('पहले सप्लायर और स्टॉक जोड़ें','खरीद से पहले कम से कम एक सप्लायर और stock item चाहिए।');const x=O.purchases.find(p=>p.id===id);if(x&&(x.receives.length||x.payments.length)){A.toast('माल या भुगतान वाला बिल बदलने के बजाय उसका इतिहास देखें');purchaseDetail(id);return;}O.purchaseDraft=clone(x||{id:'',day:DAY,supplierId:O.suppliers[0].id,reference:'',note:'',lines:[{stockId:O.stock[0].id,quantity:1,ratePaise:O.stock[0].ratePaise,received:0}]});drawPurchaseForm();}
  function readPurchaseDraft(){const f=document.querySelector('form[data-form="op-purchase-save"]');if(!f)return;['day','supplierId','reference','note'].forEach(k=>O.purchaseDraft[k]=f.elements[k].value);O.purchaseDraft.lines=Array.from(f.querySelectorAll('[data-purchase-line]')).map(r=>({stockId:r.querySelector('[data-col="stockId"]').value,quantity:qty(r.querySelector('[data-col="quantity"]').value),ratePaise:paise(r.querySelector('[data-col="rate"]').value),received:0}));}
  function drawPurchaseForm(){const x=O.purchaseDraft;A.modal({title:x.id?'खरीद बिल बदलें':'नई खरीद',wide:true,body:form('op-purchase-save',grid(F('सप्लायर','supplierId',x.supplierId,{type:'select',options:options(O.suppliers.filter(s=>s.active))})+F('बिल / order reference','reference',x.reference,{required:true})+F('खरीद की तारीख','day',x.day,{type:'date',required:true})+F('नोट','note',x.note))+`<div class="op-line-items">${x.lines.map((l,i)=>`<div class="op-line" data-purchase-line><label class="field"><span>स्टॉक आइटम</span><select data-col="stockId" required>${O.stock.filter(s=>s.active).map(s=>`<option value="${s.id}" ${s.id===l.stockId?'selected':''}>${E(s.name)} · ${E(s.unit)}</option>`).join('')}</select></label><label class="field"><span>मात्रा</span><input data-col="quantity" type="number" min="0.001" step="0.001" value="${l.quantity}" required></label><label class="field"><span>प्रति unit (₹)</span><input data-col="rate" type="number" min="0.01" step="0.01" value="${l.ratePaise/100}" required></label>${x.lines.length>1?B('हटाएँ','op-purchase-remove-line',{i},'ghost'):''}</div>`).join('')}</div>`+B('एक और आइटम','op-purchase-add-line',{},'secondary')+A.note('यह बिल रिकॉर्ड बनेगा। प्राप्त किया माल और किया भुगतान अगले चरण में अलग दर्ज होंगे।'),'खरीद सेव करें',{id:x.id,token:token()})});}
  A.on('op-purchase-edit',({id})=>purchaseEditor(id));
  A.on('op-purchase-add-line',()=>{readPurchaseDraft();O.purchaseDraft.lines.push({stockId:O.stock[0].id,quantity:1,ratePaise:O.stock[0].ratePaise,received:0});drawPurchaseForm();});
  A.on('op-purchase-remove-line',({i})=>{readPurchaseDraft();O.purchaseDraft.lines.splice(i,1);drawPurchaseForm();});
  function purchaseDetail(id){const x=O.purchases.find(y=>y.id===id);A.modal({title:x.reference,subtitle:supplier(x.supplierId)?.name,wide:true,body:`<div class="op-workflow"><span class="done">1 · Bill saved</span><span class="${purchaseStatus(x)==='received'?'done':'active'}">2 · ${purchaseStatus(x)==='received'?'Received':'Receive goods'}</span><span class="${purchaseDue(x)===0?'done':''}">3 · ${purchaseDue(x)===0?'Paid':'Record payment'}</span></div>`+detail([['बिल का कुल',M(purchaseTotal(x))],['भुगतान',M(purchasePaid(x))],['बाकी',M(purchaseDue(x))],['स्थिति',statusBadge(purchaseStatus(x))]])+table(['आइटम','मँगाया','मिला','बाकी','दर'],x.lines.map(l=>[E(stock(l.stockId)?.name),`${l.quantity} ${E(stock(l.stockId)?.unit)}`,String(l.received),String(qty(l.quantity-l.received)),M(l.ratePaise)]))+A.panel('Delivery history',table(['Receive ID','तारीख','माल','नोट'],x.receives.map(r=>[E(r.id),E(A.date(r.day)),r.items.map(i=>`${E(stock(i.stockId)?.name)} ${i.quantity}`).join('<br>'),E(r.note)])))+rowActions(x.status!=='cancelled'?((purchaseStatus(x)!=='received'?B('माल प्राप्त करें','op-purchase-receive',{id}):'')+(purchaseDue(x)>0?B('भुगतान दर्ज करें','op-supplier-pay',{id:x.supplierId,billId:id},'secondary'):'')+(!x.receives.length&&!x.payments.length?B('बिल बदलें','op-purchase-edit',{id},'secondary')+B('खरीद रद्द करें','op-purchase-cancel',{id},'danger'):'') ):'')});}
  A.on('op-purchase-detail',({id})=>purchaseDetail(id));
  A.on('op-purchase-receive',({id})=>{const x=O.purchases.find(y=>y.id===id);A.modal({title:'आया माल दर्ज करें',subtitle:x.reference,body:form('op-purchase-received',F('प्राप्ति की तारीख','day',DAY,{type:'date',required:true})+x.lines.map((l,i)=>F(`${stock(l.stockId).name} · ${qty(l.quantity-l.received)} ${stock(l.stockId).unit} बाकी`,'qty-'+i,qty(l.quantity-l.received),{type:'number',min:0,max:qty(l.quantity-l.received),step:.001,required:true})).join('')+F('Delivery note / जाँच','note','',{required:true,placeholder:'मात्रा और quality जाँच ली'}),'माल प्राप्ति सेव करें',{id,token:token()})});});
  A.on('op-purchase-cancel',({id})=>A.modal({title:'खरीद रद्द करें',body:form('op-purchase-cancelled',F('रद्द करने का कारण','reason','',{required:true,type:'textarea'}),'रद्द करें',{id})}));

  A.route('inventory',{title:'स्टॉक का नियंत्रण',subtitle:'मौजूदा मात्रा, reorder level और हर बदलाव का स्रोत।',section:'business',icon:'box',permission:'cap:inventory'},()=>{let rows=searchRows(O.stock,'inventory',['name','category','id']);if(state('inventory').status==='low')rows=rows.filter(x=>stockQty(x)<x.min);return tabs('stock')+metrics([['सक्रिय आइटम',String(O.stock.filter(x=>x.active).length),'Tracked units'],['कम स्टॉक',String(O.stock.filter(x=>stockQty(x)<x.min).length),'Reorder level से कम','orange'],['अनुमानित मूल्य',M(Math.round(sum(O.stock,x=>stockQty(x)*x.ratePaise))),'Quantity × current unit cost']])+A.panel('Stock overview',`<div class="toolbar">${search('inventory','आइटम / category खोजें')}${filter('inventory',[['all','सभी'],['low','कम स्टॉक']])}</div>`+table(['आइटम','उपलब्ध','न्यूनतम','स्थिति','विवरण'],rows.map(x=>[cell(x.name,x.category),`${stockQty(x)} ${E(x.unit)}`,`${x.min} ${E(x.unit)}`,A.badge(stockQty(x)<x.min?'कम स्टॉक':'उपलब्ध',stockQty(x)<x.min?'orange':'green'),N('लेजर खोलें','stock-ledger',{id:x.id},'ghost')])),rowActions(B('आइटम जोड़ें','op-stock-edit',{},'primary')+B('CSV','op-export',{kind:'stock'},'secondary')));});
  A.route('stock-ledger',{title:'स्टॉक लेजर',subtitle:'Opening, receive, recipe, waste और count अलग दिखते हैं।',section:'business',icon:'box',permission:'cap:inventory'},()=>{const x=A.p.id?stock(A.p.id):O.stock[0];if(!x)return A.empty('स्टॉक आइटम नहीं है','पहले inventory में एक आइटम जोड़ें।',N('Inventory','inventory'));let balance=x.broughtForward||0;const all=[...x.movements].sort((a,b)=>a.day.localeCompare(b.day)).map(m=>({...m,balance:balance=qty(balance+m.quantity)})),rows=all.filter(inRange);return N('सभी स्टॉक','inventory',{},'ghost')+`<div class="op-heading"><div><h2>${E(x.name)}</h2><p>${E(x.category)} · ${E(x.unit)}</p></div><div class="actions">${B('आइटम बदलें','op-stock-edit',{id:x.id},'secondary')}${B('Physical count','op-stock-count',{id:x.id})}${B('Waste दर्ज करें','op-waste-add',{id:x.id},'secondary')}</div></div>`+metrics([['उपलब्ध',`${stockQty(x)} ${E(x.unit)}`,'सभी stock movements'],['Reorder level',`${x.min} ${E(x.unit)}`,'आपका चुना स्तर'],['प्रति unit cost',M(x.ratePaise),'अनुमानित खरीद दर']])+dates()+A.panel('मात्रा का इतिहास',table(['तारीख','प्रकार / स्रोत','बदलाव','Balance'],rows.map(m=>[E(A.date(m.day)),cell(m.description,m.ref),`<strong class="${m.quantity<0?'danger-text':'success-text'}">${m.quantity>0?'+':''}${m.quantity} ${E(x.unit)}</strong>`,`${m.balance} ${E(x.unit)}`])),B('Ledger CSV','op-stock-export',{id:x.id},'secondary'));});
  A.on('op-stock-edit',({id})=>{const x=stock(id)||{name:'',category:'Pantry',unit:'kg',min:0,ratePaise:0};A.modal({title:id?'स्टॉक आइटम बदलें':'नया स्टॉक आइटम',body:form('op-stock-save',grid(F('आइटम का नाम','name',x.name,{required:true})+F('Category','category',x.category,{type:'select',options:['Pantry','Dairy','Fresh produce','Housekeeping','Other']})+F('Base unit','unit',x.unit,{type:'select',disabled:!!id,options:['kg','L','pcs']})+F('Reorder level','min',x.min,{type:'number',min:0,step:.001,required:true})+moneyField('Unit cost (₹)','rate',x.ratePaise)+(!id?F('Opening quantity','opening',0,{type:'number',min:0,step:.001,required:true}):''))+A.note(id?'मात्रा बदलने के लिए Physical count इस्तेमाल करें; पुराना इतिहास सुरक्षित रहता है।':'एक unit चुनें और हमेशा उसी unit में receive / usage दर्ज करें।'),'आइटम सेव करें',{id:id||'',token:token()})});});
  A.on('op-stock-count',({id})=>{const x=stock(id);A.modal({title:'Physical stock count',subtitle:x.name,body:form('op-stock-count-review',A.note(`रिकॉर्ड में ${stockQty(x)} ${x.unit} हैं।`)+grid(F(`गिनी गई मात्रा (${x.unit})`,'count',stockQty(x),{type:'number',min:0,step:.001,required:true})+F('तारीख','day',DAY,{type:'date',required:true})+F('कारण','reason','Physical count',{type:'select',options:noteReasons})+F('जाँच का नोट','note','',{required:true})),'बदलाव की जाँच करें',{id,token:token()})});});
  A.form('op-stock-count-review',d=>{const x=stock(d.id),before=stockQty(x),after=qty(d.count);if(!Number.isFinite(after)||after<0)return false;A.modal({title:'Stock adjustment की पुष्टि',body:detail([['पहले',`${before} ${E(x.unit)}`],['गिना हुआ',`${after} ${E(x.unit)}`],['बदलाव',`${qty(after-before)} ${E(x.unit)}`],['कारण',E(d.note)]])+form('op-stock-count-save','', 'Adjustment सेव करें',{...d,before,after})});});
  A.on('op-stock-export',({id})=>{const x=stock(id);let balance=x.broughtForward||0;const rows=[...x.movements].sort((a,b)=>a.day.localeCompare(b.day)).map(m=>({...m,balance:balance=qty(balance+m.quantity)})).filter(inRange);csv('bite-stock-ledger.csv',['Date','Kind','Reference','Description','Change','Balance','Unit'],rows.map(m=>[m.day,m.kind,m.ref,m.description,m.quantity,m.balance,x.unit]));});

  const recipeCost=r=>Math.round(sum(r.ingredients,i=>i.quantity*(stock(i.stockId)?.ratePaise||0))/r.servings);
  function recipeNeeds(items){const needs={},mapped=[];items.forEach(item=>{const r=O.recipes.find(r=>r.menuId===item.menuId);if(!r)return;mapped.push(item);r.ingredients.forEach(i=>needs[i.stockId]=qty((needs[i.stockId]||0)+i.quantity*Number(item.qty)/r.servings));});return {needs,mapped};}
  A.route('recipes',{title:'Recipes और ingredient use',subtitle:'हर portion की मात्रा, दर्ज लागत और stock का असर।',section:'business',icon:'utensils',permission:'cap:inventory'},()=>tabs('stock')+A.note('हर dish की recipe में जो ingredients जुड़े हैं, केवल उन्हीं की लागत और उपयोग गिना जाता है।')+A.panel('Recipe mapping',table(['Dish','Portion','Ingredient cost','कार्रवाई'],O.recipes.map(r=>[cell(r.name,r.menuId),`${r.servings} serving`,M(recipeCost(r)),rowActions(B('Recipe खोलें','op-recipe-detail',{id:r.id},'ghost')+B('उपयोग','op-recipe-use',{id:r.id},'secondary'))])),B('Recipe जोड़ें','op-recipe-edit',{},'primary'))+A.panel('Stock use history',table(['Source','तारीख','स्थिति','विवरण'],O.recipeUses.map(u=>[E(u.sourceId),E(A.date(u.day)),A.badge(u.status==='applied'?'Applied':u.status==='skipped'?'Tracking paused':'Stock review',u.status==='applied'?'green':'orange'),B('देखें','op-recipe-use-detail',{id:u.id},'ghost')]))));
  function recipeDetail(id){const r=O.recipes.find(x=>x.id===id);A.modal({title:r.name,subtitle:`${r.servings} serving · ${r.menuId}`,body:table(['Ingredient','मात्रा','लागत'],r.ingredients.map(i=>[E(stock(i.stockId).name),`${i.quantity} ${E(stock(i.stockId).unit)}`,M(Math.round(i.quantity*stock(i.stockId).ratePaise))]))+A.note(r.note)+rowActions(B('Recipe बदलें','op-recipe-edit',{id},'secondary')+B('उपयोग दर्ज करें','op-recipe-use',{id}))});}
  A.on('op-recipe-detail',({id})=>recipeDetail(id));
  A.on('op-recipe-edit',({id})=>{const r=O.recipes.find(x=>x.id===id)||{name:'',menuId:'',servings:1,ingredients:[],note:''};A.modal({title:id?'Recipe बदलें':'नई Recipe',wide:true,body:form('op-recipe-save',grid(F('Dish name','name',r.name,{required:true})+F('Menu item','menuId',r.menuId,{type:'select',required:true,options:O.menu.map(m=>({value:m.id,label:m.name}))})+F('कितने serving के लिए','servings',r.servings,{type:'number',min:1,step:1,required:true})+F('नोट / scope','note',r.note,{type:'textarea'}))+A.note('जिन ingredients की जरूरत है उनकी मात्रा भरें; बाकी को 0 रखें।')+grid(O.stock.map(s=>F(`${s.name} (${s.unit})`,'ingredient-'+s.id,r.ingredients.find(i=>i.stockId===s.id)?.quantity||0,{type:'number',min:0,step:.001,required:true})).join('')),'Recipe सेव करें',{id:id||'',token:token()})});});
  A.on('op-recipe-use',({id})=>{const r=O.recipes.find(x=>x.id===id);A.modal({title:'Recipe use',subtitle:r.name,body:form('op-recipe-use-review',F('कितने portion बनाए','portions',1,{type:'number',min:1,step:1,required:true})+F('Batch / उपयोग reference','reference',A.uid('BATCH'),{required:true})+A.note('इस उपयोग के server पर सेव होने से stock घटेगा। बिक्री या collection नहीं बनेगा।'),'Stock effect देखें',{id,token:token()})});});
  A.form('op-recipe-use-review',d=>{const r=O.recipes.find(r=>r.id===d.id),items=[{menuId:r.menuId,name:r.name,qty:+d.portions}],{needs}=recipeNeeds(items),short=Object.entries(needs).some(([id,n])=>stockQty(stock(id))<n);A.modal({title:'Ingredient use की जाँच',body:table(['Ingredient','चाहिए','उपलब्ध'],Object.entries(needs).map(([id,n])=>[E(stock(id).name),`${n} ${E(stock(id).unit)}`,`${stockQty(stock(id))} ${E(stock(id).unit)}`]))+(short?A.note('इस batch के लिए stock कम है। पहले प्राप्ति या count review करें।','warning'):form('op-recipe-use-save','', 'उपयोग सेव करें',d))});});
  A.on('op-recipe-use-detail',({id})=>{const x=O.recipeUses.find(x=>x.id===id);A.modal({title:'Recipe use का विवरण',subtitle:x.sourceId,body:table(['Ingredient','Quantity'],Object.entries(x.needs).map(([id,n])=>[E(stock(id)?.name||id),`${n} ${E(stock(id)?.unit||'')}`]))+A.note(x.status==='applied'?'इस source के लिए stock एक बार घटा है।':x.note,'info')+rowActions(x.status==='blocked'?B('Stock फिर जाँचें','op-recipe-retry',{id},'primary'):'')});});
  A.route('wastage',{title:'Wastage और नुकसान',subtitle:'मात्रा, कारण और लागत का स्पष्ट रिकॉर्ड।',section:'business',icon:'trash',permission:'cap:inventory'},()=>{let rows=searchRows(O.wastes.filter(inRange),'wastage',['reason','note',x=>stock(x.stockId)?.name]);return tabs('stock')+dates()+metrics([['दर्ज waste',String(rows.length),'Selected records'],['अनुमानित लागत',M(sum(rows,'costPaise')),'Recorded cost × quantity','orange']])+A.panel('Wastage register',`<div class="toolbar">${search('wastage','आइटम / कारण खोजें')}</div>`+table(['आइटम','तारीख','मात्रा','कारण / लागत','विवरण'],rows.map(w=>[E(stock(w.stockId)?.name),E(A.date(w.day)),`${w.quantity} ${E(stock(w.stockId)?.unit)}`,cell(w.reason,M(w.costPaise)),B('देखें','op-waste-detail',{id:w.id},'ghost')])),rowActions(B('Waste दर्ज करें','op-waste-add',{},'primary')+B('CSV','op-export',{kind:'waste'},'secondary')));});
  A.on('op-waste-add',({id})=>A.modal({title:'Wastage दर्ज करें',body:form('op-waste-review',grid(F('स्टॉक आइटम','stockId',id||O.stock[0].id,{type:'select',options:options(O.stock)})+F('मात्रा (आइटम की base unit)','quantity','',{type:'number',min:.001,step:.001,required:true})+F('तारीख','day',DAY,{type:'date',required:true})+F('कारण','reason','Spoilage',{type:'select',options:['Spoilage','Damage','Preparation loss','Other']})+F('नोट','note','',{required:true,type:'textarea'})),'नुकसान की जाँच करें',{token:token()})}));
  A.form('op-waste-review',d=>{const x=stock(d.stockId),n=qty(d.quantity);if(!positive(n)||n>stockQty(x)){A.toast('Waste उपलब्ध stock से अधिक नहीं हो सकता');return false;}A.modal({title:'Waste की पुष्टि',body:detail([['आइटम',E(x.name)],['मात्रा',`${n} ${E(x.unit)}`],['अनुमानित लागत',M(Math.round(n*x.ratePaise))],['बचा stock',`${qty(stockQty(x)-n)} ${E(x.unit)}`]])+form('op-waste-save',A.note(d.reason+' · '+d.note),'Waste सेव करें',d)});});
  A.on('op-waste-detail',({id})=>{const w=O.wastes.find(x=>x.id===id),s=stock(w.stockId);A.modal({title:'Wastage विवरण',subtitle:id,body:detail([['आइटम',E(s.name)],['मात्रा',`${w.quantity} ${E(s.unit)}`],['लागत',M(w.costPaise)],['कारण',E(w.reason)]])+`<p>${E(w.note)}</p>`+N('Stock ledger देखें','stock-ledger',{id:s.id})});});

  // PEOPLE: historical records survive edits and deactivation.
  const leaveOn=(id,day)=>O.leaves.find(l=>l.staffId===id&&l.status==='Approved'&&day>=l.from&&day<=l.to);
  const attendance=(id,day)=>O.attendance.find(x=>x.staffId===id&&x.day===day);
  const attendanceStatus=(id,day)=>leaveOn(id,day)?'Leave':attendance(id,day)?.status||'Not marked';
  const staffPaymentCorrection=id=>O.ready&&O.rights.payroll===true&&O.staffPaymentCorrectionVersion===1&&Array.isArray(O.staffPaymentCorrectionRows)?O.staffPaymentCorrectionRows.find(x=>x.id===id&&typeof x.version==='string'):null;
  const staffPaymentActions=id=>staffPaymentCorrection(id)?rowActions(B(CT('बदलें','Edit'),'op-salary-correct',{id,kind:'edit'},'secondary')+B(CT('हटाएँ','Void'),'op-salary-correct',{id,kind:'void'},'danger')):'—';
  A.on('op-salary-correct',({id,kind})=>{const x=staffPaymentCorrection(id);if(!x||!['edit','void'].includes(kind))throw Error('Current staff payment correction unavailable');const method=({'Cash':'cash','UPI':'upi','Card':'card','Bank Transfer':'bank'})[x.method];A.modal({title:kind==='edit'?CT('गलत वेतन भुगतान सुधारें','Correct mistaken staff payment'):CT('गलत दर्ज वेतन भुगतान हटाएँ','Void mistaken staff payment'),subtitle:(staff(x.staffId)?.name||'')+' · '+x.month,body:form('op-salary-correct-save',A.note(CT('सिर्फ गलत दर्ज भुगतान बदलें। वास्तविक वापसी या बैंक ट्रांसफर इस विकल्प से नहीं होता।','Correct only an incorrectly recorded payment. This is not a genuine refund or bank transfer.'))+detail([[CT('मूल रकम','Original amount'),M(x.amountPaise)],[CT('मूल तारीख','Original date'),E(A.date(x.day))]])+(kind==='edit'?grid(moneyField(CT('सही रकम','Correct amount'),'amount',x.amountPaise,{min:.01})+F(CT('सही तारीख','Actual date'),'day',x.day,{type:'date',required:true,max:BUSINESS_DAY})+methodField(method)+F(CT('सही रेफ़रेंस','Correct reference'),'reference',x.reference||'',{required:true,maxlength:250})):A.note(CT('मूल रिकॉर्ड audit में सुरक्षित रहेगा।','The original record will remain in the audit.')))+F(CT('सुधार का कारण','Correction reason'),'reason','',{type:'textarea',required:true,minlength:8,maxlength:500})+F(CT('मूल भुगतान रिकॉर्ड गलत था','The original payment record was incorrect'),'mistakenRecord','',{type:'checkbox',required:true})+F(CT('मैं पुष्टि करता हूँ','Confirm correction'),'reviewed','',{type:'checkbox',required:true}),kind==='edit'?CT('सहेजें','Save correction'):CT('हटाएँ','Void incorrect record'),{id,correctionKind:kind,expectedVersion:x.version,token:token()})});});
  const staffAdvances=(id,month)=>O.advances.filter(x=>x.staffId===id&&(!month||x.month===month));
  A.route('staff',{title:'कर्मचारी और टीम',subtitle:'Profile, हाजिरी, छुट्टी और वेतन का एक रिकॉर्ड।',section:'business',icon:'users',permission:'staff'},()=>{const f=state('staff'),rows=searchRows(O.staff,'staff',['name','role','id']).filter(x=>f.status==='all'||(f.status==='active'?x.active:!x.active));return tabs('staff')+metrics([['Active team',String(O.staff.filter(x=>x.active).length),'काम कर रही टीम'],['आज present',String(O.staff.filter(x=>x.active&&attendanceStatus(x.id,DAY)==='Present').length),'Attendance records','green'],['आज छुट्टी',String(O.staff.filter(x=>x.active&&leaveOn(x.id,DAY)).length),'Approved requests']])+A.panel('टीम सूची',`<div class="toolbar">${search('staff','नाम / भूमिका खोजें')}${filter('staff',[['all','सभी'],['active','Active'],['inactive','Inactive']])}</div>`+table(['कर्मचारी','भूमिका','आज','स्थिति','विवरण'],rows.map(x=>[cell(x.name,x.id),E(x.role),statusBadge(attendanceStatus(x.id,DAY)),A.badge(x.active?'Active':'Inactive',x.active?'green':'gray'),N('Profile','staff-profile',{id:x.id},'ghost')])),B('कर्मचारी जोड़ें','op-staff-edit',{},'primary'))+A.note('Job role और ऐप की permissions अलग हैं। ऐप में क्या दिखेगा, owner Settings में चुनते हैं।');});
  A.route('staff-profile',{title:'कर्मचारी प्रोफ़ाइल',subtitle:'काम की जानकारी और ऐतिहासिक रिकॉर्ड साथ रखें।',section:'business',icon:'user',permission:'staff'},()=>{const x=A.p.id?staff(A.p.id):O.staff[0];if(!x)return A.empty('कर्मचारी नहीं मिला','टीम की सूची खोलकर कर्मचारी चुनें।',N('टीम','staff'));const adv=staffAdvances(x.id),att=O.attendance.filter(a=>a.staffId===x.id).sort((a,b)=>b.day.localeCompare(a.day));return N('टीम पर वापस','staff',{},'ghost')+`<div class="op-heading"><div><h2>${E(x.name)}</h2><p>${E(x.role)} · ${E(x.id)}</p></div><div class="actions">${B('प्रोफ़ाइल बदलें','op-staff-edit',{id:x.id},'secondary')}${B('Advance दर्ज करें','op-advance',{id:x.id})}${B(x.active?'Inactive करें':'फिर Active करें','op-staff-status',{id:x.id},x.active?'danger':'secondary')}</div></div>`+`<div class="grid cols-2">${A.panel('Employment',detail([['स्थिति',A.badge(x.active?'Active':'Inactive',x.active?'green':'gray')],['Joining date',E(A.date(x.joined))],['Monthly salary input',M(x.salaryPaise)],['आज की हाजिरी',E(attendanceStatus(x.id,DAY))]])+`<p>${E(x.note||'')}</p>`)}${A.panel('Advances',table(['तारीख','वेतन माह','रकम','रेफ़रेंस',CT('सुधार','Correction')],adv.map(a=>[E(A.date(a.day)),E(a.month),M(a.amountPaise),E(a.reference),staffPaymentActions(a.id)])),N('Salary review','payroll'))}</div>`+A.panel('हाजिरी इतिहास',table(['तारीख','स्थिति','In / out','बदलाव'],att.map(a=>[E(A.date(a.day)),E(a.status),`${E(a.inTime||'—')} / ${E(a.outTime||'—')}`,B('देखें / सुधारें','op-attendance',{id:x.id,day:a.day},'ghost')])));});
  A.on('op-staff-edit',({id})=>{const x=staff(id)||{name:'',role:'Front desk',joined:DAY,salaryPaise:0,note:''};A.modal({title:id?'कर्मचारी बदलें':'नया कर्मचारी',body:form('op-staff-save',grid(F('नाम','name',x.name,{required:true})+F('Job role','role',x.role,{type:'select',options:['Front desk','Chef','Service','Housekeeping','Manager','Other']})+F('Joining date','joined',x.joined,{type:'date',required:true})+moneyField('Monthly salary input (₹)','salary',x.salaryPaise)+F('नोट','note',x.note,{type:'textarea'}))+A.note('वेतन बदलने से पहले से approved month का हिसाब नहीं बदलता।'),'प्रोफ़ाइल सेव करें',{id:id||'',token:token()})});});
  A.on('op-staff-status',({id})=>{const x=staff(id);A.modal({title:x.active?'कर्मचारी Inactive करें':'कर्मचारी Active करें',body:form('op-staff-status-save',A.note('पुरानी हाजिरी, advance और वेतन का रिकॉर्ड बना रहेगा।')+F('कारण','reason','',{required:true,type:'textarea'}),'स्थिति सेव करें',{id})});});
  A.on('op-advance',({id})=>A.modal({title:'किया हुआ Advance दर्ज करें',subtitle:staff(id)?.name,body:form('op-advance-save',grid(moneyField('दिया Advance (₹)','amount',0,{min:.01})+F('किस वेतन माह से समायोजन','month',DAY.slice(0,7),{type:'month',required:true})+F('असल भुगतान की तारीख','day',DAY,{type:'date',required:true})+methodField()+F('Payment reference','reference','',{required:true}))+A.note('यह रकम देने का रिकॉर्ड है; कोई bank transfer नहीं होता। Approved month में नया advance जोड़ने के लिए पहले उस month की जाँच करें।'),'Advance सेव करें',{id,token:token()})}));
  A.route('attendance',{title:'हाजिरी और समय',subtitle:'चुनी हुई तारीख की हाजिरी और reason सहित सुधार।',section:'business',icon:'calendar',permission:'staff'},()=>{const day=O.attendanceDay,rows=searchRows(O.staff.filter(s=>s.active||attendance(s.id,day)),'attendance',['name','role']);return tabs('staff')+`<div class="toolbar">${F('हाजिरी की तारीख','day',day,{type:'date',change:'op-attendance-day'})}${search('attendance','कर्मचारी खोजें')}${B('CSV','op-export',{kind:'attendance'},'secondary')}</div>`+A.panel('दैनिक हाजिरी',table(['कर्मचारी','स्थिति','In / out','Hours','कार्रवाई'],rows.map(x=>{const a=attendance(x.id,day),minutes=a?.inTime&&a?.outTime?(Number(a.outTime.slice(0,2))*60+Number(a.outTime.slice(3)))-(Number(a.inTime.slice(0,2))*60+Number(a.inTime.slice(3))):0;return[cell(x.name,x.role),statusBadge(attendanceStatus(x.id,day)),`${E(a?.inTime||'—')} / ${E(a?.outTime||'—')}`,minutes>0?(minutes/60).toFixed(2):'—',B(a?'देखें / सुधारें':'हाजिरी दर्ज करें','op-attendance',{id:x.id,day},'ghost')];})))+A.note('Approved leave यहाँ दिखती है। Salary deduction अपने आप नहीं लगती; month review में मालिक उसे जाँचते हैं।');});
  A.on('op-attendance-day',(_,el)=>{O.attendanceDay=el.value;A.refresh();});
  A.on('op-attendance',({id,day})=>{const x=staff(id),a=attendance(id,day),leave=leaveOn(id,day);A.modal({title:a?'हाजिरी की जाँच / सुधार':'हाजिरी दर्ज करें',subtitle:x.name+' · '+A.date(day),body:(leave?A.note('इस दिन approved leave है। बदलाव से पहले Leave register में निर्णय जाँचें।','warning'):'')+form('op-attendance-save',grid(F('स्थिति','status',a?.status||'Present',{type:'select',options:['Present','Absent','Half-day','Holiday']})+F('In time','inTime',a?.inTime||'',{type:'time'})+F('Out time','outTime',a?.outTime||'',{type:'time'})+F(a?'सुधार का कारण':'नोट','note','',{required:!!a,type:'textarea'})),'हाजिरी सेव करें',{id,day,token:token()})+(a?A.panel('बदलाव का इतिहास',table(['समय','पहले','बाद में','कारण'],(a.changes||[]).map(c=>[E(c.at.slice(0,16).replace('T',' ')),E(c.before),E(c.after),E(c.reason)]))):'')});});
  A.route('leave',{title:'छुट्टी का रजिस्टर',subtitle:'तारीख, overlap और निर्णय जाँचकर request का जवाब दें।',section:'business',icon:'calendar',permission:'staff'},()=>{let rows=searchRows(O.leaves,'leave',['reason',x=>staff(x.staffId)?.name]);if(state('leave').status!=='all')rows=rows.filter(x=>x.status.toLowerCase()===state('leave').status);return tabs('staff')+metrics([['निर्णय बाकी',String(O.leaves.filter(x=>x.status==='Pending').length),'Review requests','orange'],['Approved',String(O.leaves.filter(x=>x.status==='Approved').length),'Attendance में दिखेगा']])+A.panel('Leave requests',`<div class="toolbar">${search('leave','कर्मचारी / कारण खोजें')}${filter('leave',[['all','सभी'],['pending','Pending'],['approved','Approved'],['declined','Declined'],['cancelled','Cancelled']])}</div>`+table(['कर्मचारी','तारीख','प्रकार','स्थिति','विवरण'],rows.map(l=>[E(staff(l.staffId)?.name),`${E(A.date(l.from))} — ${E(A.date(l.to))}`,E(l.type),statusBadge(l.status),B('जाँचें','op-leave-detail',{id:l.id},'ghost')])),B('छुट्टी जोड़ें','op-leave-add',{},'primary'));});
  A.on('op-leave-add',()=>A.modal({title:'Leave request',body:form('op-leave-save',grid(F('कर्मचारी','staffId',O.staff.find(s=>s.active)?.id,{type:'select',options:options(O.staff.filter(s=>s.active))})+F('प्रकार','type','Paid',{type:'select',options:['Paid','Unpaid']})+F('पहली तारीख','from',DAY,{type:'date',required:true})+F('अंतिम तारीख','to',DAY,{type:'date',required:true})+F('कारण','reason','',{required:true,type:'textarea'})),'Request सेव करें',{token:token()})}));
  const leaveConflict=l=>O.leaves.some(x=>x.id!==l.id&&x.staffId===l.staffId&&x.status==='Approved'&&l.from<=x.to&&l.to>=x.from);
  A.on('op-leave-detail',({id})=>{const l=O.leaves.find(x=>x.id===id),conflict=leaveConflict(l),working=O.attendance.some(a=>a.staffId===l.staffId&&a.day>=l.from&&a.day<=l.to&&a.status==='Present');A.modal({title:'Leave की जाँच',subtitle:staff(l.staffId)?.name,body:detail([['तारीख',`${E(A.date(l.from))} — ${E(A.date(l.to))}`],['प्रकार',E(l.type)],['स्थिति',statusBadge(l.status)],['कारण',E(l.reason)]])+(conflict?A.note('एक approved request से तारीख मिल रही है।','warning'):'')+(working?A.note('इन्हीं तारीखों में present attendance भी है। निर्णय लेने से पहले यह conflict जाँचें।','warning'):'')+(l.reviewNote?`<p>${E(l.reviewNote)}</p>`:'')+(l.status==='Pending'?form('op-leave-review',grid(F('निर्णय','decision','Approved',{type:'select',options:['Approved','Declined']})+F('Review note','note','',{required:true,type:'textarea'})),'निर्णय सेव करें',{id}):l.status==='Approved'?form('op-leave-cancel',F('वापस लेने का कारण','reason','',{required:true,type:'textarea'}),'Leave वापस लें',{id}):'')});});

  const payrun=()=>O.payrolls.find(p=>p.month===O.selectedMonth),payLineNet=l=>Math.max(0,l.earnedPaise+l.bonusPaise-l.deductionPaise-l.advancePaise),payLinePaid=(p,id)=>sum(p.payments.filter(x=>x.staffId===id),'amountPaise');
  A.route('payroll',{title:'वेतन, Advance और भुगतान',subtitle:'पहले माह का हिसाब जाँचें, फिर मंज़ूर करें, भुगतान अलग दर्ज करें।',section:'business',icon:'wallet',permission:'staff'},()=>{const p=payrun();return tabs('staff')+`<div class="toolbar">${F('वेतन का माह','month',O.selectedMonth,{type:'month',change:'op-payroll-month'})}${p?statusBadge(p.status==='approved'?'Approved closing':'Draft review'):A.badge('Not prepared','gray')}</div>`+A.note('यह owner द्वारा जाँचा जाने वाला वेतन हिसाब है। कोई statutory या tax calculation नहीं है; कोई bank transfer नहीं होता।')+(!p?A.empty('इस माह का हिसाब तैयार करें','कर्मचारियों के salary inputs और इसी माह के advances से draft बनेगा।',B('Draft तैयार करें','op-payroll-prepare',{})):metrics([['कमाई + bonus',M(sum(p.lines,l=>l.earnedPaise+l.bonusPaise)),'Owner-reviewed inputs'],['कटौती + advance',M(sum(p.lines,l=>l.deductionPaise+l.advancePaise)),'अलग review आवश्यक'],['Net payable',M(sum(p.lines,payLineNet)),'Approved calculation'],['अभी बाकी',M(sum(p.lines,l=>payLineNet(l)-payLinePaid(p,l.staffId))),'दर्ज भुगतान के बाद','orange']])+A.panel('कर्मचारीवार review',table(['कर्मचारी','Earned / bonus','Deduction / advance','Net / paid','कार्रवाई'],p.lines.map(l=>[cell(staff(l.staffId)?.name,l.note||''),`${M(l.earnedPaise)} + ${M(l.bonusPaise)}`,`${M(l.deductionPaise)} + ${M(l.advancePaise)}`,`${M(payLineNet(l))}<span class="record-meta">${M(payLinePaid(p,l.staffId))} paid</span>`,p.status==='draft'?B('जाँचें / बदलें','op-payroll-line',{staffId:l.staffId},'ghost'):payLineNet(l)>payLinePaid(p,l.staffId)?B('भुगतान दर्ज करें','op-salary-pay',{staffId:l.staffId},'secondary'):A.badge('Paid','green')])),rowActions(p.status==='draft'?B('अंतिम जाँच और मंज़ूरी','op-payroll-approve',{}):(!p.payments.length?B('Closing वापस खोलें','op-payroll-recall',{},'secondary'):'')+B('Calculation CSV','op-payroll-export',{type:'calculation'},'secondary')))+A.panel('वास्तविक भुगतान',table(['कर्मचारी','तारीख','तरीका','रकम','Reference',CT('सुधार','Correction')],p.payments.map(x=>[E(staff(x.staffId)?.name),E(A.date(x.day)),E(methodLabel(x.method)),M(x.amountPaise),E(x.reference),staffPaymentActions(x.id)])),B('Payments CSV','op-payroll-export',{type:'payments'},'secondary')));});
  A.on('op-payroll-month',(_,el)=>{O.selectedMonth=el.value;A.refresh();});
  A.on('op-payroll-line',({staffId})=>{const p=payrun(),l=p.lines.find(x=>x.staffId===staffId);if(p.status!=='draft')return;const att=O.attendance.filter(a=>a.staffId===staffId&&a.day.startsWith(p.month));A.modal({title:'कर्मचारी का salary input',subtitle:staff(staffId)?.name+' · '+p.month,body:A.note(`${att.length} attendance entries इस माह में हैं। Earned amount अपने हिसाब से जाँचें; हाजिरी से अपने आप deduction नहीं है।`)+form('op-payroll-line-save',grid(moneyField('Earned salary (₹)','earned',l.earnedPaise)+moneyField('Bonus (₹)','bonus',l.bonusPaise)+moneyField('Reviewed deduction (₹)','deduction',l.deductionPaise)+F('समायोजित Advance','advance',M(l.advancePaise),{readonly:true})+F('Calculation / deduction का कारण','note',l.note,{required:true,type:'textarea'})),'Input जाँचकर सेव करें',{staffId,month:p.month})});});
  A.on('op-payroll-approve',()=>{const p=payrun();if(!p||p.status!=='draft')return;const unreviewed=p.lines.filter(l=>!l.reviewed);A.modal({title:'वेतन closing की मंज़ूरी',body:detail([['माह',E(p.month)],['कर्मचारी',String(p.lines.length)],['Net payable',M(sum(p.lines,payLineNet))],['Input review बाकी',String(unreviewed.length)]])+(unreviewed.length?A.note('पहले हर कर्मचारी की input row खोलकर salary, attendance और deductions की जाँच सेव करें।','warning'):form('op-payroll-approved',F('मैंने कमाई, हाजिरी, deductions और advances जाँच लिए हैं','confirmed',false,{type:'checkbox',required:true}),'Closing मंज़ूर करें',{month:p.month}))});});
  A.on('op-payroll-recall',()=>{const p=payrun();A.modal({title:'Approved closing वापस खोलें',body:form('op-payroll-recalled',A.note('भुगतान से पहले ही draft में वापस ले सकते हैं।')+F('कारण','reason','',{required:true,type:'textarea'}),'Draft में वापस लें',{month:p.month})});});
  A.on('op-salary-pay',({staffId})=>{const p=payrun(),l=p.lines.find(l=>l.staffId===staffId),due=payLineNet(l)-payLinePaid(p,staffId);if(p.status!=='approved'||due<=0)return;A.modal({title:'वेतन का किया हुआ भुगतान',subtitle:staff(staffId)?.name+' · '+p.month,body:form('op-salary-payment',grid(moneyField('दी गई रकम (₹)','amount',due,{min:.01,max:due/100})+F('वास्तविक payment date','day',DAY,{type:'date',required:true})+methodField()+F('Payment reference','reference','',{required:true}))+A.note('Salary month और cash movement की तारीख अलग रहती हैं।'),'भुगतान दर्ज करें',{staffId,month:p.month,token:token()})});});
  A.on('op-payroll-export',({type})=>{const p=payrun();if(!p)return;type==='payments'?csv('bite-salary-payments.csv',['Salary month','Employee','Payment date','Method','Reference','Amount INR'],p.payments.map(x=>[p.month,staff(x.staffId)?.name,x.day,x.method,x.reference,x.amountPaise/100])):csv('bite-salary-calculation.csv',['Month','Employee','Earned INR','Bonus INR','Deduction INR','Advance INR','Net INR','Paid INR','Balance INR'],p.lines.map(l=>[p.month,staff(l.staffId)?.name,l.earnedPaise/100,l.bonusPaise/100,l.deductionPaise/100,l.advancePaise/100,payLineNet(l)/100,payLinePaid(p,l.staffId)/100,(payLineNet(l)-payLinePaid(p,l.staffId))/100]));});

  // Read-only source classification; never a second ledger or verified profit.
  const T=(hi,en)=>A.s.uiLanguage==='en'?en:hi;
  const reviewLabels={
   recorded_billed_sale:['दर्ज बिक्री','Recorded billed sales'],
   customer_receipt:['ग्राहकों से मिली रकम','Recorded customer receipts'],
   other_recorded_income:['अन्य दर्ज आय','Other recorded income'],
   guest_advance_received:['मेहमान का एडवांस','Guest advances received'],
   deposit_received:['सुरक्षा जमा प्राप्त','Security deposits received'],
   deposit_returned:['सुरक्षा जमा वापस','Security deposits returned'],
   deposit_applied_noncash:['बिल में जमा का समायोजन','Deposit applied (non-cash)'],
   opening_balance:['शुरुआती शेष','Opening balance'],
   transfer_in:['खाते में ट्रांसफर','Transfers in'],
   transfer_out:['खाते से ट्रांसफर','Transfers out'],
   expense_paid:['खर्च का भुगतान','Expense payments'],
   supplier_paid:['सप्लायर भुगतान','Supplier payments'],
   refund_paid:['रिफंड भुगतान','Refunds paid'],
   staff_advance_paid:['स्टाफ एडवांस','Staff advances paid'],
   salary_accrued:['दर्ज वेतन खर्च','Salary accrued'],
   salary_paid:['वेतन भुगतान','Salary paid'],
   bonus_paid:['बोनस भुगतान','Bonus paid'],
   staff_payment_review:['स्टाफ भुगतान की जाँच बाकी','Staff payments requiring review'],
   manual_in_review:['अन्य जमा की जाँच बाकी','Manual inflows requiring review'],
   manual_out_review:['अन्य निकासी की जाँच बाकी','Manual outflows requiring review'],
   unverified_receipt_method:['भुगतान तरीके की जाँच बाकी','Unverified receipt method'],
   unclassified:['वर्गीकरण बाकी','Unclassified records']
  };
  const needsReview=new Set(['staff_payment_review','manual_in_review','manual_out_review','unverified_receipt_method','unclassified']);
  function reviewGroups(data,from,to){
   if(!data||data.version!==1||data.basis!=='source_classification_review_only'||data.from!==from||data.to!==to||
    data.ledger_posted!==false||data.profit_verified!==false||data.bank_reconciled!==false||
    !Number.isSafeInteger(data.record_count)||data.record_count<0||data.record_count>25000||
    data.classified_count!==data.record_count||!Array.isArray(data.groups)||data.groups.length>Object.keys(reviewLabels).length)
    throw Error('Accounting review response could not be verified.');
   let count=0,unknown=0;const seen=new Set(),groups=[];
   for(const g of data.groups){
    if(!g||!Object.hasOwn(reviewLabels,g.classification)||seen.has(g.classification)||
     !Number.isSafeInteger(g.count)||g.count<1||typeof g.amount_paise!=='string'||!/^(0|[1-9]\d*)$/.test(g.amount_paise))
     throw Error('Accounting review group could not be verified.');
    const amount=Number(g.amount_paise);
    if(!Number.isSafeInteger(amount))throw Error('Accounting review amount exceeds supported precision.');
    seen.add(g.classification);count+=g.count;
    if(needsReview.has(g.classification))unknown+=g.count;
    groups.push({classification:g.classification,count:g.count,amount});
   }
   if(count!==data.record_count||unknown!==data.manual_or_unclassified_count)
    throw Error('Accounting review record counts do not reconcile.');
   return {groups,unknown,count};
  }

  const componentLabels={
   hotel_billed:['अंतिम होटल बिल','Final hotel bills (recorded)'],
   pos_billed:['अलग POS बिल','Standalone POS bills (recorded)'],
   online_food_billed:['ऑनलाइन फूड बिक्री','Online food value (recorded)'],
   expense_bills_incurred:['इस अवधि के खर्च के बिल','Expense bills incurred in period'],
   selected_bills_paid_asof:['इन बिलों पर अवधि के अंत तक भुगतान','Paid against these bills by period end'],
   selected_bills_due_asof:['इन बिलों का अवधि के अंत तक बकाया','Outstanding on these bills at period end'],
   legacy_restaurant_expense:['पुराने रेस्टोरेंट खर्च','Unlinked legacy restaurant expenses'],
   legacy_hotel_expense:['पुराने होटल खर्च','Unlinked legacy hotel expenses'],
   manual_expense:['मैन्युअल खर्च','Manual expense records'],
   manual_salary_accrued:['मैन्युअल दर्ज वेतन','Manual accrued salary records'],
   approved_salary_gross:['स्वीकृत सकल वेतन','Approved gross salary'],
   approved_salary_bonus:['स्वीकृत बोनस','Approved salary bonus'],
   approved_salary_deductions:['स्वीकृत कटौतियाँ','Approved salary deductions']
  };
  const payrollKeys=new Set(['approved_salary_gross','approved_salary_bonus','approved_salary_deductions']);
  function componentRows(data){
   if(!data||data.basis!=='period_source_evidence_only'||data.scope!=='combined_property'||
    typeof data.full_payroll_months!=='boolean'||data.invalid_expense_allocations!==0||
    data.net_profit!==null||data.profit_verified!==false||!Array.isArray(data.rows))throw Error('Period accounting components unavailable.');
   const keys=Object.keys(componentLabels).filter(k=>data.full_payroll_months||!payrollKeys.has(k));
   if(data.rows.length!==keys.length)throw Error('Incomplete period accounting components.');
   const rows=new Map();
   for(const g of data.rows){
    if(!g||!keys.includes(g.key)||rows.has(g.key)||!Number.isSafeInteger(g.count)||g.count<0||
     typeof g.amount_paise!=='string'||!/^(0|[1-9]\d*)$/.test(g.amount_paise))throw Error('Invalid period accounting component.');
    const amount=Number(g.amount_paise);
    if(!Number.isSafeInteger(amount)||(g.count===0&&amount!==0))throw Error('Invalid period amount.');
    rows.set(g.key,{key:g.key,count:g.count,amount});
   }
   const value=k=>rows.get(k).amount;
   const expenseTotal=value('expense_bills_incurred'),paid=value('selected_bills_paid_asof'),due=value('selected_bills_due_asof');
   if(!Number.isSafeInteger(paid+due)||paid+due!==expenseTotal)throw Error('Expense balances do not reconcile.');
   return {rows:keys.map(k=>rows.get(k)),wholeMonths:data.full_payroll_months};
  }
  function periodEvidence(data){
   const c=componentRows(data);
   return A.panel(T('आय और खर्च के दर्ज स्रोत','Income and cost evidence'),
    A.note(T('पूरे होटल व जुड़े रेस्टोरेंट के स्रोत। ये अलग-अलग आधार की रकम हैं, इन्हें जोड़कर या घटाकर मुनाफा न निकालें।','Combined property and linked outlets. These are different accounting bases; do not add or subtract them to infer profit.'))+
    table([T('स्रोत','Source'),T('रिकॉर्ड','Records'),T('रकम','Amount')],c.rows.map(g=>[E(T(...componentLabels[g.key])),E(g.count),M(g.amount)]))+
    (!c.wholeMonths?A.note(T('स्वीकृत मासिक वेतन के लिए पूरा कैलेंडर महीना चुनें।','Choose complete calendar months to include approved monthly payroll.'),'warning'):'')+
    A.note(T('लाभ-हानि अभी सत्यापित नहीं है। कर, वास्तविक स्टॉक लागत, प्लेटफॉर्म फीस, ऐतिहासिक डेटा और वेतन/मैन्युअल खर्च का मिलान बाकी है।','Profit and loss is not verified. Tax treatment, actual inventory cost, platform fees, historical records, and overlap between payroll and manual expenses still need reconciliation.'),'warning'));
  }


  const supplementalLabels={
   hotel_invoice_gst:['होटल चालान में दर्ज GST','Hotel invoice recorded GST'],
   standalone_pos_tax_missing:['अलग POS बिल का टैक्स मिलान बाकी','Standalone POS tax review needed'],
   online_recorded_tax:['ऑनलाइन ऑर्डर में दर्ज टैक्स','Online recorded tax'],
   online_recorded_commission:['ऑनलाइन ऑर्डर कमीशन','Online order commission'],
   online_provider_fee:['दर्ज वास्तविक पेमेंट फीस','Recorded actual provider fees'],
   online_provider_refund:['दर्ज वास्तविक रिफंड','Recorded provider refunds'],
   recipe_recorded_cost:['रेसिपी स्टॉक की दर्ज लागत','Recipe usage recorded movement cost'],
   waste_recorded_cost:['खराब स्टॉक की दर्ज लागत','Wastage recorded movement cost'],
   other_stock_out_cost:['अन्य स्टॉक निकासी की दर्ज लागत','Other outward stock recorded cost'],
   settlement_recorded_commission:['सेटलमेंट में दर्ज कमीशन','Settlement recorded commission'],
   settlement_recorded_provider_fee:['सेटलमेंट में दर्ज पेमेंट फीस','Settlement recorded provider fee'],
   settlement_expected_net:['सेटलमेंट की अपेक्षित रकम','Settlement expected net'],
   settlement_owner_matched_receipt:['मालिक द्वारा मिलान की गई रकम','Owner-matched settlement receipt']
  };
  function supplementalEvidence(data){
   const keys=Object.keys(supplementalLabels),seen=new Map();
   if(!data||data.basis!=='recorded_source_evidence_only'||data.external_ota_reconciled!==false||
    data.inventory_valuation_verified!==false||data.statutory_tax_verified!==false||
    data.settlement_historical_asof_verified!==false||data.profit_verified!==false||
    !Array.isArray(data.rows)||data.rows.length!==keys.length)throw Error('Supplemental source evidence unavailable.');
   for(const g of data.rows){
    if(!g||!keys.includes(g.key)||seen.has(g.key)||!Number.isSafeInteger(g.count)||g.count<0||
     !Number.isSafeInteger(g.known_count)||g.known_count<0||g.known_count>g.count)throw Error('Invalid source evidence coverage.');
    let amount=null;
    if(g.known_count===0){if(g.amount_paise!==null)throw Error('Unknown source amount must not be guessed.');}
    else{
     if(typeof g.amount_paise!=='string'||!/^(0|[1-9]\d*)$/.test(g.amount_paise))throw Error('Invalid recorded amount.');
     amount=Number(g.amount_paise);if(!Number.isSafeInteger(amount))throw Error('Recorded amount exceeds supported precision.');
    }
    seen.set(g.key,{...g,amount});
   }
   return A.panel(T('टैक्स, स्टॉक और प्लेटफॉर्म मिलान','Tax, stock and settlement evidence'),
    A.note(T('केवल दर्ज मूल रकम। ऑर्डर और सेटलमेंट में वही कमीशन दो बार दिख सकता है; इन रकम को जोड़ें नहीं।','Recorded source amounts only. Order and settlement commissions can overlap; never add these amounts together.'))+
    table([T('स्रोत','Source'),T('उपलब्ध रिकॉर्ड','Known / total'),T('दर्ज रकम','Known amount')],keys.map(key=>{
     const g=seen.get(key),coverage=g.count===0?T('कोई रिकॉर्ड नहीं','No records'):g.known_count+' / '+g.count;
     return [E(T(...supplementalLabels[key])),E(coverage),g.amount===null?E(T('उपलब्ध नहीं','Not available')):M(g.amount)+(g.known_count<g.count?' · '+E(T('आंशिक','Partial')):'')];
    }))+
    A.note(T('स्टॉक लागत movement में दर्ज दर पर है, अंतिम COGS नहीं। FabHotels/Zomato का स्वतंत्र स्टेटमेंट, पुराने GST बिल और बैंक मिलान अभी सत्यापित नहीं हैं।','Movement costs are not final COGS. FabHotels/Zomato statements, historical GST bills and bank reconciliation are not verified.'),'warning'));
  }


  function monthlyPreparation(data,from,to){
   if(!data||data.basis!=='monthly_preparation_only'||data.from!==from||data.to!==to||
    typeof data.single_calendar_month!=='boolean'||typeof data.period_ended!=='boolean'||
    data.bank_reconciled!==false||data.historical_postings_verified!==false||data.profit_verified!==false||
    data.month_locked!==false||data.final_close_available!==false||!Array.isArray(data.review_days))throw Error('Monthly preparation unavailable.');
   const dayCount=(Date.parse(to+'T00:00:00Z')-Date.parse(from+'T00:00:00Z'))/86400000+1;
   const counts=['cash_activity_days','locked_days','cash_days_without_current_close','changed_locked_days','variance_days','reopened_days','legacy_record_days','pending_receipts','history_room_bills','history_pos_bills','history_dated_receipts','history_undated_receipts'];
   if(!Number.isInteger(dayCount)||dayCount<1||dayCount>367||data.days!==dayCount||
    counts.some(k=>!Number.isSafeInteger(data[k])||data[k]<0)||counts.slice(0,7).some(k=>data[k]>dayCount)||
    data.cash_days_without_current_close>data.cash_activity_days||data.cash_days_without_current_close>dayCount-data.locked_days||data.changed_locked_days>data.locked_days||data.variance_days>data.locked_days)throw Error('Invalid monthly readiness counts.');
   const historicalFields=[['history_room_bills','history_room_billed_paise',T('पुराने होटल बिल · सेवा तारीख','Historical hotel bills · service date')],['history_pos_bills','history_pos_billed_paise',T('पुराने POS बिल · बिल तारीख','Historical POS bills · bill date')],['history_dated_receipts','history_dated_received_paise',T('पुरानी प्राप्ति · वास्तविक प्राप्ति तारीख','Historical receipts · actual receipt date')],['history_undated_receipts','history_undated_received_paise',T('बिना तारीख की प्राप्ति · केवल मूल बिल तारीख से खोज','Undated receipts · selected original bill date only')]];
   const historicalRows=historicalFields.map(([count,key,label])=>{
    const value=data[key];
    if(typeof value!=='string'||!/^(0|[1-9]\d*)$/.test(value)||!Number.isSafeInteger(Number(value))||(data[count]===0&&value!=='0')||(key.includes('received')&&data[count]>0&&Number(value)<=0))throw Error('Invalid historical register amount.');
    return [E(label),E(data[count]),M(Number(value))];
   });
   const missingClosings=dayCount-data.locked_days;
   const keys=['missing_close','changed_source','variance','reopened','legacy_record'];
   const totals=Object.fromEntries(keys.map(k=>[k,0]));let previous='',pending=0;
   const rows=[];
   for(const d of data.review_days){
    if(!d||typeof d.day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(d.day)||d.day<from||d.day>to||d.day<=previous||
     !Number.isFinite(Date.parse(d.day+'T00:00:00Z'))||new Date(d.day+'T00:00:00Z').toISOString().slice(0,10)!==d.day||
     keys.some(k=>typeof d[k]!=='boolean')||!Number.isSafeInteger(d.pending_receipts)||d.pending_receipts<0||
     (!keys.some(k=>d[k])&&d.pending_receipts===0))throw Error('Invalid monthly review day.');
    previous=d.day;pending+=d.pending_receipts;
    keys.forEach(k=>totals[k]+=Number(d[k]));
    const labels={missing_close:T('Cash closing बाकी','Cash closing missing'),changed_source:T('Closing का रिकॉर्ड या गणना मेल नहीं खाती','Closing evidence mismatch'),variance:T('नकद अंतर','Cash variance'),reopened:T('पहले दोबारा खोला गया','Closing was reopened'),legacy_record:T('पुरानी closing का मिलान','Legacy closing review')};
    rows.push([E(d.day),E(keys.filter(k=>d[k]).map(k=>labels[k]).concat(d.pending_receipts?[T('Pending receipt','Pending receipts')+' '+d.pending_receipts]:[]).join(' · '))]);
   }
   if(!Number.isSafeInteger(pending)||pending!==data.pending_receipts||
    totals.missing_close!==data.cash_days_without_current_close||totals.changed_source!==data.changed_locked_days||
    totals.variance!==data.variance_days||totals.reopened!==data.reopened_days||totals.legacy_record!==data.legacy_record_days||
    data.review_days.length>dayCount)throw Error('Monthly daily evidence does not reconcile.');
   return A.panel(T('महीने का हिसाब बंद करने की तैयारी','Monthly closing preparation'),
    A.note(!data.single_calendar_month?T('पूरा एक कैलेंडर महीना चुनें।','Select one complete calendar month.'):!data.period_ended?T('अंतिम कारोबारी दिन अभी समाप्त नहीं हुआ है।','The final business day has not ended.'):T('महीने की तारीखें पूरी हैं। बाकी मिलान नीचे देखें।','The month has ended. Review the remaining checks below.'),'warning')+
    table([T('जाँच','Check'),T('गिनती','Count')],[
     [E(T('नकद गतिविधि वाले दिन','Days with cash movements')),E(data.cash_activity_days)],
     [E(T('वर्तमान Daily Closing','Current locked daily closings')),E(data.locked_days)],
     [E(T('बिना वर्तमान closing के सभी दिन','All days without current closing')),E(missingClosings)],
     [E(T('Closing बाकी','Cash movement days without current closing')),E(data.cash_days_without_current_close)],
     [E(T('Closing रिकॉर्ड या गणना में अंतर','Closing evidence mismatches')),E(data.changed_locked_days)],
     [E(T('नकद अंतर वाले दिन','Days with cash variance')),E(data.variance_days)],
     [E(T('पहले खोले गए दिन','Previously reopened days')),E(data.reopened_days)],
     [E(T('पुरानी closing के रिकॉर्ड','Days with legacy closing records')),E(data.legacy_record_days)],
     [E(T('Pending receipts','Pending receipts')),E(data.pending_receipts)]
    ])+
    A.panel(T('पुराना रजिस्टर · केवल दर्ज संदर्भ','Historical register · recorded references only'),
     table([T('आधार','Basis'),T('रिकॉर्ड','Records'),T('रकम','Amount')],historicalRows)+
     A.note(T('बिल और प्राप्ति अलग तारीखों से गिने गए हैं। बिना तारीख की प्राप्ति नकद या बैंक की इस अवधि की रकम नहीं है। ये रकम वर्तमान बिक्री, Daily Book या Closing में नहीं जोड़ी गई हैं।','Bills and receipts use separate date bases. Undated receipts are not cash or bank collections for this period. These register-only amounts are not added to current sales, Daily Book or closing.')))+
    (missingClosings?A.note(T('कुछ दिनों की वर्तमान closing नहीं है। जिन दिनों नकद गतिविधि दर्ज नहीं है, उनके लिए भी यह शून्य नकद या मिलान का प्रमाण नहीं है।','Current closing evidence is missing for some days. No recorded cash movement does not prove zero cash or reconciliation.'),'warning'):'')+
    (data.history_undated_receipts?A.note(T('पुराने बिलों की बिना तारीख वाली प्राप्ति के लिए मूल रसीद या बैंक रिकॉर्ड जाँचें। भुगतान की तारीख बिल की तारीख से अपने आप न भरें।','Verify original receipts or bank records for undated historical receipts. Do not substitute the bill date for the payment date.'),'warning'):'')+
    (rows.length?table([T('तारीख','Date'),T('बाकी जाँच','Review required')],rows):A.note(T('इन सीमित दैनिक जाँचों के लिए कोई exception row नहीं मिली। यह खाते के मिलान या closing का प्रमाण नहीं है।','No exception rows returned by these limited daily checks. This does not establish closing or account reconciliation.')))+
    A.note(T('अंतिम मासिक closing अभी उपलब्ध नहीं है। बैंक/UPI, पुराना हिसाब, टैक्स, COGS और देनदारियों का सत्यापन बाकी है। कोई period lock या net profit नहीं बनाया गया।','Final monthly closing is not available. Bank/UPI, historical postings, tax, COGS and liabilities need verification. No period lock or net profit has been created.'),'warning'));
  }

  // Export only the exact, validated on-screen review. Keep each financial
  // basis separate; blank means unknown, never zero. No persistent draft.
  let accountingReviewExport=null;
  function accountingReviewRows(data){
   const m=data.monthly_preparation,rows=[
    ['BITE Accounting Review','Reference only; not bank reconciliation, posting, certified profit or final closing'],
    ['From',data.from,'To',data.to],['Scope','Combined property and linked outlets'],['Currency','INR'],[],
    ['Section','Source / basis','Records','Known records','Amount (integer paise)','Status']];
   for(const g of data.groups)rows.push(['Source classification',g.classification,g.count,g.count,g.amount_paise,needsReview.has(g.classification)?'Review required':'Recorded only']);
   for(const g of data.period_components.rows)rows.push(['Income and cost evidence',g.key,g.count,g.count,g.amount_paise,'Different bases; do not sum as profit']);
   for(const g of data.supplemental_evidence.rows)rows.push(['Tax, stock and settlement evidence',g.key,g.count,g.known_count,g.amount_paise??'',g.known_count===0?'Unknown / no evidence':g.known_count<g.count?'Partial':'Recorded only']);
   for(const [count,amount,label] of [['history_room_bills','history_room_billed_paise','Room bills by original service date'],['history_pos_bills','history_pos_billed_paise','POS bills by original bill date'],['history_dated_receipts','history_dated_received_paise','Receipts by actual receipt date'],['history_undated_receipts','history_undated_received_paise','Undated receipts by original bill date only']]){
    rows.push(['Historical register reference only',label,m[count],m[count],m[amount],'Not posted to current ledger']);
   }
   rows.push([],['Monthly preparation','Count'],['Calendar days',m.days],['Current locked closings',m.locked_days],['All days without current closing',m.days-m.locked_days]);
   for(const k of ['cash_activity_days','cash_days_without_current_close','changed_locked_days','variance_days','reopened_days','legacy_record_days','pending_receipts'])rows.push([k,m[k]]);
   rows.push([],['Daily exception date','Missing cash close','Closing evidence mismatch','Cash variance','Reopened','Legacy closing','Pending receipts']);
   for(const d of m.review_days)rows.push([d.day,Number(d.missing_close),Number(d.changed_source),Number(d.variance),Number(d.reopened),Number(d.legacy_record),d.pending_receipts]);
   rows.push([],['Final monthly closing','Unavailable'],['Bank reconciliation','Not verified'],['Historical posting','Not verified'],['Profit','Not verified']);
   return rows;
  }
  function accountingReviewAvailable(){
   return O.ready&&O.accountingReviewVersion===1&&O.rights.finance===true&&A.can('finance');
  }
  function accountingReviewButton(){
   return accountingReviewAvailable()?A.panel(T('रकम का वर्गीकरण','Accounting review'),
    A.note(T('बिक्री, दर्ज ग्राहक भुगतान, एडवांस, जमा, ट्रांसफर और शुरुआती शेष अलग-अलग देखें।','Review income and cost evidence, recorded receipts, advances, deposits, transfers and opening balances separately.'))+
    B(T('हिसाब की जाँच खोलें','Open accounting review'),'op-accounting-review',{},'secondary','book')):'';
  }
  A.on('op-accounting-review',async()=>{
   if(!accountingReviewAvailable()||!['daily-book','reports'].includes(A.view))return permissionDenied();
   accountingReviewExport=null;
   const scope=A.scope(),view=A.view,selected={...period()};
   const title=T('रकम का वर्गीकरण','Accounting review');
   A.modal({title,subtitle:selected.from+' — '+selected.to,body:A.note(T('चुनी हुई तारीखों के दर्ज हिसाब की जाँच हो रही है।','Checking recorded sources for the selected period.'))});
   const modalSequence=A._modalSequence;
   const current=()=>accountingReviewAvailable()&&A.current(scope)&&A.view===view&&A._modalSequence===modalSequence&&period().from===selected.from&&period().to===selected.to;
   try{
    const data=await A.rpc('owner_accounting_review',{p_property:scope.propertyId,p_restaurant:scope.restaurantId,p_from:selected.from,p_to:selected.to});
    if(!current())return;
    const reviewed=reviewGroups(data,selected.from,selected.to);
    const evidence=monthlyPreparation(data.monthly_preparation,selected.from,selected.to)+periodEvidence(data.period_components)+supplementalEvidence(data.supplemental_evidence);
    const body=evidence+A.note(T('यह दर्ज स्रोतों की समीक्षा है, न कि प्रमाणित मुनाफा या बैंक मिलान। पुराने रजिस्टर और दर्ज न हुए शुरुआती शेष इसमें अपने आप नहीं जुड़ते।','This reviews recorded sources, not verified profit or bank reconciliation. Historical register-only entries and unposted opening balances are not automatically included.'))+
     '<p>'+E(T('जाँचे गए रिकॉर्ड','Records reviewed')+': '+reviewed.count)+'</p>'+
     (reviewed.unknown?A.note(T('कुछ रकम की जाँच बाकी है। इसे प्रमाणित बिक्री या खर्च न मानें।','Some movements need source review. Do not treat them as verified sales or expenses.')+' ('+reviewed.unknown+')','warning'):'')+
     (reviewed.groups.length?table([T('रकम का प्रकार','Classification'),T('रिकॉर्ड','Records'),T('रकम','Amount')],reviewed.groups.map(g=>[E(T(...reviewLabels[g.classification])),E(g.count),M(g.amount)])):
      A.note(T('चुनी अवधि में दर्ज स्रोत नहीं मिले। यह पूरे पुराने हिसाब का प्रमाण नहीं है।','No recorded sources for this period. This does not establish completeness of old registers or bank balances.')));
    const snapshot={scope,view,selected,rows:accountingReviewRows(data),sequence:null};
    A.modal({title,subtitle:selected.from+' — '+selected.to,body:body+rowActions(B(T('जाँची गई रकम CSV में डाउनलोड करें','Download reviewed amounts CSV'),'op-accounting-review-export',{},'secondary','download')),wide:true,onClose:()=>{if(accountingReviewExport===snapshot)accountingReviewExport=null;}});
    snapshot.sequence=A._modalSequence;accountingReviewExport=snapshot;
   }catch{
    if(!current())return;
    A.modal({title,subtitle:selected.from+' — '+selected.to,body:A.note(T('रकम का वर्गीकरण अभी सत्यापित नहीं हो सका। कोई अनुमानित शून्य या मुनाफा नहीं दिखाया गया है।','Accounting review is unavailable or could not be verified. No estimated zero or profit is displayed.'),'warning')+B(T('फिर जाँचें','Try again'),'op-accounting-review',{},'secondary')});
   }
  });

  A.on('op-accounting-review-export',()=>{
   const p=accountingReviewExport;
   if(!accountingReviewAvailable()||!p||!A.current(p.scope)||A.view!==p.view||A._modalSequence!==p.sequence||period().from!==p.selected.from||period().to!==p.selected.to)throw Error('Open the current accounting review again.');
   A.download('bite-accounting-REVIEW-'+p.selected.from+'-to-'+p.selected.to+'.csv',A.csv(p.rows));
  });
  // REPORTS: the visible filtered row set is the exported dataset.
  if(state('reports').status==='all')state('reports').status='sales';
  const reportKind=()=>state('reports').status;
  function reportRows(){const key=reportKind();if(key==='stock')return searchRows(O.stock.flatMap(s=>s.movements.filter(inRange).map(m=>({id:m.id,day:m.day,ref:m.ref,description:`${s.name} · ${m.quantity} ${s.unit}`,source:'stock',kind:m.kind,amountPaise:Math.round(m.quantity*s.ratePaise),stockId:s.id}))), 'reports',['ref','description','kind']);if(key==='team')return searchRows(O.attendance.filter(inRange).map(x=>({...x,ref:x.id,description:`${staff(x.staffId)?.name} · ${x.status}`,source:'team',kind:x.status,amountPaise:0})), 'reports',['ref','description','kind']);const kinds=key==='sales'?['sale','sale-adjustment']:key==='collections'?['collection']:['expense','refund'];return searchRows(ledger().filter(l=>kinds.includes(l.kind)),'reports',['ref','description','source']);}
  A.route('reports',{title:'Business reports',subtitle:'रिपोर्ट बदलें, स्रोत तक जाएँ और वही rows डाउनलोड करें।',section:'business',icon:'chart',permission:'finance'},()=>{const rows=reportRows(),kind=reportKind(),total=sum(rows,'amountPaise'),groups={};rows.forEach(x=>groups[x.source]=(groups[x.source]||0)+x.amountPaise);const max=Math.max(1,...Object.values(groups).map(Math.abs));return dates()+accountingReviewButton()+(canReadHotelReceipts()?rowActions(B(CT('मासिक ऑनलाइन भुगतान','Monthly online payments'),'op-hotel-receivers',{},'secondary','wallet')):'')+(A.can('settings')&&window.BiteMonthReview?rowActions(B('Monthly review · मासिक हिसाब','op-month-review',{},'secondary','calendar')+(window.BiteHistoricalCsv?B('Bank / UPI statement check','op-bank-review',{},'secondary','wallet'):'')+B('Profit & Loss draft','op-pnl-review',{},'secondary','chart')):'')+`<div class="toolbar">${filter('reports',[['sales','बिक्री'],['collections',CT('दर्ज जमा','Recorded inflows')],['payments','Payments'],['stock','Stock'],['team','Attendance']])}${B('Filter सेव करें','op-report-preset',{},'secondary')}${B('CSV डाउनलोड','op-export',{kind:'report'},'primary')}</div>`+(O.presets.length?`<div class="chips">${O.presets.map(p=>B(p.name,'op-report-preset-load',{id:p.id},'ghost')).join('')}</div>`:'')+metrics([['रिपोर्ट',({sales:'बिक्री',collections:CT('दर्ज जमा','Recorded inflows'),payments:'Payments',stock:'Stock movements',team:'Attendance'})[kind],'चुने हुए स्रोत'],['Records',String(rows.length),`${period().from} — ${period().to}`],...(kind!=='team'?[['कुल',M(total),kind==='stock'?'मौजूदा लागत पर movement value':'Visible rows का total']]:[])])+`<div class="grid cols-2">${A.panel('स्रोत के अनुसार',Object.entries(groups).length?`<div class="op-bars">${Object.entries(groups).map(([source,value])=>`<div><div class="spread"><strong>${E(sourceLabel(source))}</strong><span>${M(value)}</span></div><div class="op-bar-track"><span style="width:${Math.abs(value)/max*100}%"></span></div></div>`).join('')}</div>`:A.empty('कोई records नहीं','दूसरी तारीख या report चुनें।'))}${A.panel('रिपोर्ट का आधार',A.note(kind==='sales'?'Final hotel bills, standalone POS और online food value अलग स्रोत हैं। Online में restaurant discount के बाद food value है; delivery और provider refunds अलग हैं। कमरे का POS final hotel bill में एक बार आता है।':kind==='collections'?CT('दर्ज जमा में शुरुआती शेष और मैन्युअल जमा शामिल हो सकते हैं; यह सत्यापित ग्राहक भुगतान नहीं है। Settlement और मूल स्रोत अलग जाँचें।','Recorded inflows may include opening balances and manual entries; these are not verified customer receipts. Review original sources and Settlement separately.'):kind==='payments'?'Paid expenses, supplier payments, staff payments और refund outflows शामिल हैं।':kind==='stock'?'Stock report में quantities की चाल है; यह profit या पूरी inventory valuation report नहीं है।':'Attendance records हैं; missing attendance को अपने आप absent नहीं मानते।')+N('दिन का हिसाब खोलें','daily-book'))}</div>`+A.panel('Contributing records',search('reports','स्रोत / reference खोजें')+table(['तारीख','स्रोत / प्रकार','विवरण','राशि','खोलें'],rows.map(x=>[E(A.date(x.day)),cell(sourceLabel(x.source),kindLabel(x.kind)),cell(x.ref,x.description),kind==='team'?'—':M(x.amountPaise),x.stockId?N('Stock ledger','stock-ledger',{id:x.stockId},'ghost'):x.staffId?N('Profile','staff-profile',{id:x.staffId},'ghost'):B('Source detail','op-ledger-detail',{id:x.id},'ghost')])));});

  function canReadHotelReceipts(){return A.can('finance')&&A.can('cap:hotel_rooms')&&A.can('cap:folios')&&A.can('perm:folios')&&!!window.BiteMonthReview;}
  function hotelReceiptReport(month,rows){
    const title=CT('मासिक ऑनलाइन भुगतान','Monthly online payments');
    const chooser=form('op-hotel-receivers-load',F(CT('महीना','Month'),'month',month,{type:'month',required:true}),CT('देखें','View'));
    let body='';
    if(rows){
      const labels=[CT('खाताधारक','Account holder'),CT('मिला','Received'),CT('मिलान बाकी','Pending'),CT('जमा राशि','Deposit received'),CT('लंबित जमा','Deposit pending')];
      body=rows.length?table(labels,rows.map(r=>[E(r.label||CT('नाम दर्ज नहीं','Name not recorded')),M(r.received),M(r.pending),M(r.deposit),M(r.pendingDeposit)])):A.note(CT('इस महीने कोई ऑनलाइन रसीद नहीं है।','No online hotel receipts this month.'));
    }
    A.modal({title,wide:true,body:chooser+body,subtitle:CT('होटल की रसीदें · वापसी से पहले की रकम','Hotel receipts · amounts before refunds')});
  }
  A.on('op-hotel-receivers',()=>{if(canReadHotelReceipts())hotelReceiptReport((A.businessDay||DAY).slice(0,7));});
  A.form('op-hotel-receivers-load',async d=>{
    const scope=A.scope(),view=A.view,sequence=A._modalSequence;
    const current=()=>A.current(scope)&&A.view===view&&sequence===A._modalSequence&&canReadHotelReceipts();
    if(!current())throw Error('Financial report access required.');
    const rows=await window.BiteMonthReview.onlineHotelReceipts({client:A.ctx.sb,propertyId:scope.propertyId,month:d.month,isCurrent:current});
    if(current())hotelReceiptReport(d.month,rows);
  });
  // Monthly review is explicit, read-only and fresh; never saves a closing or a financial event.
  A.on('op-month-review',()=>{
    if(!A.can('settings')||!A.can('finance')||!window.BiteMonthReview)throw Error('Owner financial access required.');
    const api=window.BiteMonthReview,cutoff=A.businessDay||BUSINESS_DAY;
    A.modal({title:'Monthly review · मासिक हिसाब',body:form('op-month-review-load',F('पूरा हो चुका माह','month',api.previousMonth(cutoff),{type:'month',required:true})+A.note('Read-only review. Existing records and historical register are separate. No month lock, payment or posting.'),'हिसाब देखें')});
  });
  A.form('op-month-review-load',async d=>{
    if(!A.can('settings')||!A.can('finance')||!window.BiteMonthReview)throw Error('Owner financial access required.');
    const api=window.BiteMonthReview,cutoff=A.businessDay||BUSINESS_DAY,r=api.range(d.month,cutoff),scope=A.scope(),view=A.view,sequence=A._modalSequence;
    const current=()=>A.current(scope)&&A.view===view&&A._modalSequence===sequence&&A.can('settings')&&A.can('finance');
    const data=await A.rpc('owner_operations_workspace',{p_property:scope.propertyId,p_restaurant:scope.restaurantId,p_from:r.from,p_to:r.to,p_cash_day:r.to,p_attendance_day:r.to,p_month:r.from});
    if(!current())return;
    const summary=api.summarize(data,d.month,cutoff);
    const refArgs={client:A.ctx.sb,month:d.month,today:cutoff,isCurrent:current};
    const canRoom=A.can('cap:hotel_rooms')&&A.can('perm:folios');
    const canPos=!!scope.restaurantId&&A.can('pos')&&data.rights.owner===true;
    const read=async args=>{try{return await api.reference({...refArgs,...args});}catch{return null;}};
    const canStock=!!scope.restaurantId&&data.rights.inventory===true&&data.rights.owner===true&&A.can('cap:inventory');
    const canTaxHotel=canRoom,canTaxPos=canPos,canTaxOnline=!!scope.restaurantId&&data.rights.owner===true&&A.can('orders');
    const tax=(source,scopeId)=>api.taxEvidence({client:A.ctx.sb,data,source,scopeId,month:d.month,today:cutoff,isCurrent:current}).catch(()=>null);
    const [room,pos,receipts,stockCost,hotelTax,posTax,onlineTax,opening]=await Promise.all([
      canRoom?read({kind:'room',scopeId:scope.propertyId}):null,
      canPos?read({kind:'pos',scopeId:scope.restaurantId}):null,
      canPos?read({kind:'pos',scopeId:scope.restaurantId,byReceipt:true}):null,
      canStock?api.stockEvidence({client:A.ctx.sb,restaurantId:scope.restaurantId,month:d.month,today:cutoff,isCurrent:current}).catch(()=>null):null,
      canTaxHotel?tax('hotel',scope.propertyId):null,canTaxPos?tax('pos',scope.restaurantId):null,canTaxOnline?tax('online',scope.restaurantId):null,
      api.openingEvidence({client:A.ctx.sb,propertyId:scope.propertyId,month:d.month,today:cutoff,isCurrent:current}).catch(()=>null)
    ]);
    if(!current())return;
    const reviewRows=[
      ['Recorded hotel invoices',M(summary.sales.hotel)],['Standalone POS',M(summary.sales.pos)],['Verified online food value',M(summary.sales.online)],['Other recorded sales',M(summary.sales.other)]
    ];
    const methods={cash:'Cash',upi:'UPI',bank:'Bank transfer',card:'Card',other:'Other / unclassified'};
    const moneyRows=Object.entries(summary.movement).map(([key,v])=>[E(methods[key]),M(v.in),M(v.out),M(v.in-v.out)]);
    const c=summary.closings;
    const closeReview=api.closingPreflight(data,d.month,cutoff);
    let continuity=null;try{continuity=api.cashContinuity(data,summary,opening);}catch{}
    const taxRows=[['Hotel invoices',hotelTax],['Standalone POS snapshots',posTax],['Online order snapshots',onlineTax]].map(([label,x])=>[E(label),x?E(x.recorded+' / '+x.saleCount):'Not verified',x?E(String(x.missing)):'—',x?E(String(x.emptyOrZero)):'—',x&&x.recorded?M(x.recordedTax):'Not verified']);
    const cashContinuityPanel=continuity?.status==='comparison'?detail([['Prior day counted cash',M(continuity.start)],['Expected from recorded monthly movements',M(continuity.expected)],['Month-end counted cash',M(continuity.end)],['Difference',M(continuity.difference)]]):A.note(continuity?.status==='openingOverlap'?'A prior counted snapshot and a cash opening entry both exist. Review overlap; no expected balance calculated.':'Prior-day or month-end evidence is incomplete. No expected cash balance calculated.','warning');
    let payroll=null,settlements=null;
    try{if(A.can('staff')&&data.rights.owner===true)payroll=api.payrollEvidence(data,d.month,cutoff);}catch{}
    try{settlements=api.settlementEvidence(data,d.month,cutoff);}catch{}
    const payPanel=payroll?.status==='approvedLines'?detail([['Approved employee lines',E(String(payroll.lines))],['Earned salary',M(payroll.earned)],['Approved bonus',M(payroll.bonus)],['Deductions (review classification)',M(payroll.deduction)],['Advances applied (not new expense)',M(payroll.advanceApplied)],['Allocated salary/bonus paid by month end',M(payroll.paidByEnd)],['Allocated payments after month end',M(payroll.paidAfterEnd)],['Payments without approved employee line',E(String(payroll.unmatchedPayments))]]):A.note(payroll?.status==='notPrepared'?'No payroll closing prepared for this month.':payroll?.status==='notApproved'?'Approved payroll lines are not available.':'Payroll source could not be verified or is not authorized.','warning');
    const stockRows=stockCost?Object.entries({recipe:'Recipe-linked consumption',waste:'Wastage',otherOut:'Other stock decreases'}).map(([key,label])=>{const g=stockCost[key];return [E(label),E(String(g.rows)),E(String(g.missing)),g.rows===0?'No recorded rows':g.rows===g.missing?'No known cost':M(g.knownValuePaise)+(g.missing?' (partial)':'')];}):[];
    const settlementPanel=settlements?.status==='recordedBatches'?detail([['Batches ending in month',E(String(settlements.count))],['Owner marked matched',E(String(settlements.matched))],['Pending',E(String(settlements.pending))],['Matched with amount difference',E(String(settlements.matchedDifference))]]):A.note('Provider settlement source could not be verified or is not authorized.','warning');
    const refLine=(title,x,allowed)=>[E(title),!allowed?'Not applicable / not authorized':!x?'Not verified':E(String(x.count))+' · '+M(x.billed)+' billed',x?M(x.received)+' written received'+(x.undatedCount?' · '+E(String(x.undatedCount))+' unknown-date receipt(s)':''):'—'];
    const refs=[refLine('Old hotel stays by departure date',room,canRoom),refLine('Old POS by bill date',pos,canPos),[E('Old POS receipts by actual receipt date'),!canPos?'Not applicable / not authorized':receipts?E(String(receipts.count))+' receipt(s)':'Not verified',receipts?M(receipts.received):'—']];
    A.assertCurrent(scope);
    A.modal({title:'Monthly review · '+d.month,subtitle:r.from+' — '+r.to,body:
      A.note('PREVIEW ONLY • No month closing, accounting certification or data write. Timestamp records use 11 AM IST; explicit accounting dates retain their own day.','warning')+
      A.panel('Recorded sales',detail(reviewRows))+
      A.panel('Recorded money movements',table(['Method','In','Out','Net movement'],moneyRows)+A.note('Movements may include openings, deposits and transfers. They are not verified account balances, net collections or profit. Deposit application is excluded.'))+
      A.panel('Expense bills in selected workspace',detail([['Billed',M(summary.expenses.billed)],['Paid by month end',M(summary.expenses.paidByEnd)],['Unpaid at month end',M(summary.expenses.dueByEnd)]])+A.note('Property bills and the selected restaurant expense register only. Other linked outlets, salary accruals, stock cost and taxes require separate review.'))+
      A.panel('Saved Professional cash closings',detail([['Saved day snapshots',E(c.recorded+' / '+c.days)],['Days without Professional snapshot',E(String(c.withoutProfessionalSnapshot))],['Saved days with variance',E(String(c.varianceDays))],['Month-end counted cash',c.monthEnd?M(c.monthEnd.counted):'Not verified'],['Month-end saved variance',c.monthEnd?M(c.monthEnd.variance):'Not verified']])+A.note('Legacy day locks are not fully checked here. A saved snapshot does not prove bank, physical cash or month reconciliation.'))+
      A.panel('Monthly closing readiness',detail([['Days without active Professional closing',E(String(closeReview.missing))],['Reopened without active closing',E(String(closeReview.reopened))],['Saved variance days',E(String(closeReview.varianceDays))],['Source ID changes',E(String(closeReview.changedSourceIds))],['Source IDs unavailable',E(String(closeReview.unverifiableIds))]])+table(['Business day','Current rows / saved rows','Saved cash difference','Review'],closeReview.rows.map(x=>[E(x.day),E(x.currentCount+' / '+(x.savedCount===null?'—':x.savedCount)),x.variancePaise===null?'—':M(x.variancePaise),E(x.issues.join(' · '))]))+A.note('MONTH LOCK NOT AVAILABLE. The saved and current ID comparison does not prove unchanged amounts, legacy locks, or independent bank verification. No day or month is closed by this review.','warning'))+
      A.panel('Salary and advance evidence',payPanel+A.note('Selected outlet approved lines only. Check every employee, unpaid accrual, statutory deduction classification and any separate hotel payroll before P&L. Advance application is not a new salary cost.'))+
      A.panel('Recorded stock cost evidence',(stockCost?table(['Movement','Rows','Cost missing','Known recorded value'],stockRows):A.note(canStock?'Stock movement source could not be verified.':'Stock cost source is not available for this workspace.','warning'))+A.note('Uses original movement unit costs, not current inventory rates. Partial costs are not total cost of goods sold. Opening and closing valuation, unrecorded consumption and purchases need separate review.'))+
      A.panel('Settlement evidence',settlementPanel+A.note('Batch end date is not bank receipt date. Owner-marked matching is not independent bank verification.'))+
      A.panel('Opening balance evidence',(opening?detail([['Opening entries in selected month',E(String(opening.count))],['Cash',M(opening.cash)],['UPI',M(opening.upi)],['Bank transfer',M(opening.bank)],['Card / other',M(opening.card+opening.other)]]):A.note('Opening records could not be verified.','warning'))+A.note('Existing entries only, not opening balances carried forward from all prior activity. Do not add them again to the recorded movements. UPI may settle to the same bank account.'))+
      A.panel('Cash continuity check',cashContinuityPanel+A.note('A recorded comparison, not independent physical cash verification. Daily variances, cash reopens, deposits, transfers and source corrections require review. Bank/UPI account-level balances and statement matches are not established.'))+
      A.panel('GST snapshot evidence',table(['Source','With recorded tax / sales','Missing / empty source','Zero or empty tax','Recorded tax only'],taxRows)+(hotelTax?.recorded?A.note('Hotel recorded CGST '+M(hotelTax.cgst)+' · SGST '+M(hotelTax.sgst)):'')+((posTax?.refundAffected||onlineTax?.refundAffected)?A.note('Refund-affected order snapshots exist. Tax reversal and credit notes require separate verification.','warning'):'')+A.note('Tax snapshot coverage, not a GST return or liability. Zero and empty snapshots do not establish exemption; outlet tax snapshots may be missing, and online tax responsibility or refunds need review.'))+
      A.panel('Profit readiness',A.note('Final P&L unavailable until all historical sales and costs, GST treatment, payroll, stock valuation, bank/UPI statements and duplicate sources reconcile. No unknown value is treated as zero.','warning'))+
      A.panel('Historical register · reference only',table(['Source','Records / bill amount','Written receipts'],refs)+A.note('Old entries are not added to recorded sales or money movements. Unknown receipt dates, duplicate source evidence and room stays crossing months need review. Room reference uses departure date, not revenue recognition.'))+
      A.note('Before final closing: verify opening balances, source duplicates, every cash day, bank/UPI statements, provider settlements, unpaid bills, approved payroll, tax and inventory costs. Profit & Loss remains unverified.','warning')+
      rowActions(B('वापस','op-close',{},'secondary')+(window.BiteHistoricalCsv?B('Bank / UPI statement check','op-bank-review',{month:d.month},'secondary','wallet'):'')+B('Profit & Loss draft','op-pnl-review',{month:d.month},'secondary','chart')+N('Cashbook','cashbook',{},'secondary')+N('Expenses','expenses',{},'secondary'))
    });
  });

  // Statement checking stays local; only an ordinary scoped month read is requested.
  const bankReviewAllowed=()=>A.can('settings')&&A.can('finance')&&window.BiteMonthReview&&window.BiteHistoricalCsv;
  A.on('op-bank-review',({month}={})=>{
    if(!bankReviewAllowed())throw Error('Owner financial access required.');
    const api=window.BiteMonthReview,cutoff=A.businessDay||BUSINESS_DAY,selected=month||api.previousMonth(cutoff);
    api.range(selected,cutoff);
    A.modal({title:'Bank / UPI statement check',body:A.note('Use one account and one complete calendar-month statement. If UPI credits settle to this bank account, include them once, not as a second statement.')+
      rowActions(B('Download CSV template','op-bank-template',{},'secondary','download'))+
      form('op-bank-review-check',grid(F('Completed month','month',selected,{type:'month',required:true})+F('Opening balance (₹)','opening','',{type:'text',inputmode:'decimal',required:true,placeholder:'0.00'})+F('Closing balance (₹)','closing','',{type:'text',inputmode:'decimal',required:true,placeholder:'0.00'})+F('Statement CSV','csv','',{type:'file',accept:'.csv,text/csv',required:true}))+A.note('Copy transaction date, statement reference, credit and debit into the template, with explicit 0 on the unused side. Amounts use INR without commas. Negative balances may start with a minus sign. The reference can be the original statement row number if no transaction reference exists. No account number, password or full narration is needed.')+A.note('Your file and balances stay on this device. Only existing BITE records are read. This does not save, upload, post or certify reconciliation.','warning'),'Check statement')});
  });
  A.on('op-bank-template',()=>{
    if(!bankReviewAllowed())throw Error('Owner financial access required.');
    A.download('bite-bank-statement-template.csv',window.BiteMonthReview.bankTemplate());
  });
  A.form('op-bank-review-check',async d=>{
    if(!bankReviewAllowed())throw Error('Owner financial access required.');
    const api=window.BiteMonthReview,parser=window.BiteHistoricalCsv,cutoff=A.businessDay||BUSINESS_DAY,r=api.range(d.month,cutoff),scope=A.scope(),view=A.view,sequence=A._modalSequence;
    const file=d.csv,current=()=>A.current(scope)&&A.view===view&&A._modalSequence===sequence&&bankReviewAllowed();
    if(!file||typeof file.text!=='function'||!String(file.name||'').toLowerCase().endsWith('.csv')||file.size<1||file.size>parser.MAX_BYTES)throw Error('Choose a CSV file up to 1 MB.');
    const text=await file.text();if(!current())return;
    const args={text,parse:parser.parse,openingBalance:d.opening,closingBalance:d.closing,month:d.month,today:cutoff};
    // Validate the file before any network read. No statement content in RPC arguments.
    let result=api.bankStatementPreview(args);
    let data,opening;
    try{
      [data,opening]=await Promise.all([
        A.rpc('owner_operations_workspace',{p_property:scope.propertyId,p_restaurant:scope.restaurantId,p_from:r.from,p_to:r.to,p_cash_day:r.to,p_attendance_day:r.to,p_month:r.from}),
        api.openingEvidence({client:A.ctx.sb,propertyId:scope.propertyId,month:d.month,today:cutoff,isCurrent:current})
      ]);
    }catch{}
    if(!current())return;
    if(data&&opening){try{result=api.bankStatementPreview({...args,data,opening});}catch{/* Keep the validated statement arithmetic; comparison is unavailable. */}}
    const st=result.statement,c=result.comparison,labels={sameDay:'Unique date/amount candidate',adjacentDay:'Nearby-date candidate',ambiguous:'Multiple / competing candidates',unmatched:'No candidate in selected month'};
    const candidatePanel=c.status==='candidates'?detail([['Same-day unique candidates',E(String(c.sameDay))],['Adjacent-day unique candidates',E(String(c.adjacentDay))],['Ambiguous',E(String(c.ambiguous))],['No candidate',E(String(c.unmatched))]])+table(['CSV line','Date','Direction / amount','Review result'],c.rows.map(x=>[E(String(x.line)),E(x.day),E(x.direction==='in'?'Credit':'Debit')+' · '+M(x.amountPaise),E(labels[x.status]+(x.candidateDay?' · '+x.candidateDay+' · '+x.method:''))]))+(st.count>100?A.note('Showing first 100 review rows, exceptions first. Counts include every statement row.'): ''):A.note('Existing BITE ledger or opening evidence could not be verified. Only statement arithmetic is shown.','warning');
    A.assertCurrent(scope);
    A.modal({title:'Statement review · '+d.month,subtitle:r.from+' — '+r.to,body:A.panel('Statement balance check',detail([['Transactions',E(String(st.count))],['Opening balance',M(st.opening)],['Credits',M(st.credit)],['Debits',M(st.debit)],['Calculated closing',M(st.expected)],['Statement closing',M(st.closing)],['Difference',M(st.difference)]])+A.note(st.difference===0?'The entered opening, movements and closing balance agree arithmetically. This does not prove statement completeness.':'Opening plus credits minus debits does not equal closing. Check missing/duplicate lines and balances.','warning'))+
      A.panel('Possible BITE transaction matches',candidatePanel+A.note('Candidates use property-wide digital payment movements, exact direction and amount, and dates within one day. One BITE row cannot be a unique candidate for two statement rows. Opening rows and applied deposits are excluded. The selected bank account is not mapped to a verified ledger account. Provider batches, fees, cash deposits, reversals, split settlements and month boundaries may need manual review. No candidate is an approved reconciliation.','warning'))+
      rowActions(B('Check another statement','op-bank-review',{month:d.month},'secondary')+B('Close','op-close',{},'secondary'))});
  });

  // P&L working paper: explicit reviewed totals only; no month lock, database write or stored draft.
  const pnlAllowed=()=>A.can('settings')&&A.can('finance')&&!!window.BiteMonthReview;
  let pnlResult=null;
  function openProfitDraft({month,values={}}={}){
    if(!pnlAllowed())throw Error('Owner financial access required.');
    const api=window.BiteMonthReview,cutoff=A.businessDay||BUSINESS_DAY,selected=month||api.previousMonth(cutoff);
    api.range(selected,cutoff);
    const inputs=group=>grid(api.pnlFields.filter(x=>x[2]===group).map(([key,label])=>F(label,key,typeof values[key]==='string'?values[key]:'',{type:'text',inputmode:'decimal',required:true,placeholder:'Enter reviewed amount'})).join(''));
    A.modal({title:'Profit & Loss working statement',subtitle:'Owner-entered draft · before income tax',wide:true,body:
      A.note('Use Monthly review and original accounting evidence to prepare amounts. Nothing is automatically copied into this report. Sales are net of GST and refunds, excluding capital and deposits. Enter 0 only when verified; unknown amounts must not be guessed.','warning')+
      form('op-pnl-calculate',F('Completed month','month',selected,{type:'month',required:true})+
        A.panel('1. Revenue',inputs('revenue')+A.note('Restaurant POS includes standalone sales only; room-service charged in a hotel bill is counted once. Online revenue is before commission and provider fees.'))+
        A.panel('2. Inventory and direct materials',inputs('stock')+A.note('Cost of goods sold = opening stock + net inventory purchases − closing stock. Include direct material costs once; do not also include these purchases or wastage in other operating expenses.'))+
        A.panel('3. Expenses',inputs('expense')+A.note('Use earned/accrued costs, not just payments. Other operating expenses excludes payroll, stock purchases, fees, depreciation and interest. Do not include capital purchases, staff advances, transfers, loan principal or recoverable GST as expenses.'))+
        A.panel('4. Owner review checklist',api.pnlChecks.map(([key,label])=>F(label,key,values[key]===true||values[key]==='on',{type:'checkbox'})).join('')+A.note('You may calculate with incomplete checks, but the result remains an unverified draft. Even all checks marked does not mean the system independently verified the evidence.'))+
        A.note('No data is saved or posted. Download the draft to retain a copy; closing the dialog discards it.','warning'),'Calculate draft')});
  }
  A.on('op-pnl-review',args=>openProfitDraft(args||{}));
  A.form('op-pnl-calculate',async d=>{
    if(!pnlAllowed())throw Error('Owner financial access required.');
    const api=window.BiteMonthReview,cutoff=A.businessDay||BUSINESS_DAY;
    const report=api.profitDraft({month:d.month,today:cutoff,values:d}),scope=A.scope();
    A.assertCurrent(scope);
    const snapshot={scope,view:A.view,report,values:Object.fromEntries([...api.pnlFields,...api.pnlChecks].map(([key])=>[key,d[key]])),sequence:null};
    const rows=[
      ...api.pnlFields.filter(x=>x[2]==='revenue').map(([key,label])=>[label,M(report.inputs[key])]),
      ['Total revenue',M(report.revenue)],['Cost of goods sold',M(report.cogs)],['Gross profit / loss',M(report.grossProfit)],
      ...api.pnlFields.filter(x=>x[2]==='expense'&&!['depreciation','financeExpense'].includes(x[0])).map(([key,label])=>[label,M(report.inputs[key])]),
      ['Operating result before depreciation',M(report.operatingBeforeDepreciation)],['Depreciation / amortization',M(report.inputs.depreciation)],['Operating profit / loss',M(report.operatingProfit)],['Interest and other non-operating expense',M(report.inputs.financeExpense)],['Profit / loss before income tax',M(report.profitBeforeTax)]
    ];
    A.modal({title:'Profit & Loss draft · '+report.month,subtitle:report.from+' — '+report.to,wide:true,onClose:()=>{if(pnlResult===snapshot)pnlResult=null;},body:
      A.note(report.ownerChecklistComplete?'OWNER CHECKLIST MARKED COMPLETE · Still a manually entered draft, not a certified or locked financial statement.':'INCOMPLETE REVIEW · Some evidence checks are not marked. This is an unverified draft.','warning')+
      A.panel('Draft result',detail([['Total revenue',M(report.revenue)],['Cost of goods sold',M(report.cogs)],['Gross profit / loss',M(report.grossProfit)],['Profit / loss before income tax',M(report.profitBeforeTax)]]))+
      A.panel('Profit & Loss',table(['Particulars','INR'],rows.map(([label,value])=>[E(label),value])))+
      A.panel('Inventory calculation',detail([['Opening stock',M(report.inputs.openingStock)],['Net purchases',M(report.inputs.netPurchases)],['Closing stock',M(report.inputs.closingStock)],['Cost of goods sold',M(report.cogs)]]))+
      A.panel('Evidence checklist',table(['Evidence','Status'],api.pnlChecks.map(([key,label])=>[E(label),E(report.checks[key]?'Owner marked reviewed':'Not reviewed')])) )+
      A.note('No tax return, income-tax computation, accounting certification, historical posting, opening balance verification or month lock has been performed. Actual source completeness and account reconciliation must be independently verified.','warning')+
      rowActions(B('Download draft CSV','op-pnl-export',{},'primary','download')+B('Edit amounts','op-pnl-edit',{},'secondary')+B('Close','op-close',{},'secondary'))});
    snapshot.sequence=A._modalSequence;pnlResult=snapshot;
  });
  function currentProfitDraft(){
    if(!pnlAllowed()||!pnlResult||!A.current(pnlResult.scope)||A.view!==pnlResult.view||A._modalSequence!==pnlResult.sequence)throw Error('Open the current Profit & Loss draft again.');
    return pnlResult;
  }
  A.on('op-pnl-export',()=>{
    const p=currentProfitDraft();
    A.download('bite-profit-loss-DRAFT-'+p.report.month+'.csv',A.csv(window.BiteMonthReview.profitCsvRows(p.report)));
  });
  A.on('op-pnl-edit',()=>{
    const p=currentProfitDraft();openProfitDraft({month:p.report.month,values:p.values});
  });
  A.on('op-report-preset',()=>A.modal({title:'Report filter सेव करें',body:form('op-report-preset-save',F('Filter का नाम','name','',{required:true})+A.note(`${reportKind()} · ${period().from} — ${period().to}`),'Filter सेव करें')}));
  A.on('op-report-preset-load',({id})=>{const p=O.presets.find(x=>x.id===id);A.s.period=clone(p.period);Object.assign(state('reports'),{status:p.kind,q:p.query});A.refresh();});
  A.on('op-export',({kind,day})=>{let headers=[],rows=[],filename='bite-'+kind+'.csv';if(kind==='daily'||kind==='report'||kind==='cash'){const xs=kind==='daily'?searchRows(ledger(),'daily',['ref','description','source']):kind==='report'?reportRows():cashEntries(day);headers=['Date','Reference','Kind','Source','Description','Method','Amount INR'];rows=xs.map(x=>[x.day,x.ref,x.kind,x.source,x.description,x.method||'',x.amountPaise/100]);}else if(kind==='expenses'){let xs=searchRows(O.expenses.filter(inRange).filter(x=>workspace({workspace:x.workspace})),'expenses',['title','id','category']);if(state('expenses').status!=='all')xs=xs.filter(x=>state('expenses').status==='missing'?!x.receipt:expenseStatus(x)===state('expenses').status);headers=['Date','ID','Expense','Category','Total INR','Paid INR','Due INR','Receipt'];rows=xs.map(x=>[x.day,x.id,x.title,x.category,x.amountPaise/100,expenseAmount(x)/100,expenseDue(x)/100,x.receipt?'Attached':'Missing']);}else if(kind==='purchases'){let xs=searchRows(O.purchases.filter(inRange),'purchases',['id','reference',x=>supplier(x.supplierId)?.name]);if(state('purchases').status!=='all')xs=xs.filter(x=>purchaseStatus(x)===state('purchases').status);headers=['Date','ID','Reference','Supplier','Status','Total INR','Paid INR','Due INR'];rows=xs.map(x=>[x.day,x.id,x.reference,supplier(x.supplierId)?.name,purchaseStatus(x),purchaseTotal(x)/100,purchasePaid(x)/100,purchaseDue(x)/100]);}else if(kind==='stock'){let xs=searchRows(O.stock,'inventory',['name','category','id']);if(state('inventory').status==='low')xs=xs.filter(x=>stockQty(x)<x.min);headers=['Item','Category','Quantity','Unit','Reorder level','Unit cost INR'];rows=xs.map(x=>[x.name,x.category,stockQty(x),x.unit,x.min,x.ratePaise/100]);}else if(kind==='waste'){headers=['Date','Item','Quantity','Unit','Reason','Note','Estimated cost INR'];rows=searchRows(O.wastes.filter(inRange),'wastage',['reason','note',x=>stock(x.stockId)?.name]).map(w=>[w.day,stock(w.stockId)?.name,w.quantity,stock(w.stockId)?.unit,w.reason,w.note,w.costPaise/100]);}else if(kind==='attendance'){headers=['Date','Employee','Status','In','Out'];rows=searchRows(O.staff.filter(s=>s.active||attendance(s.id,O.attendanceDay)),'attendance',['name','role']).map(s=>{const a=attendance(s.id,O.attendanceDay);return[O.attendanceDay,s.name,attendanceStatus(s.id,O.attendanceDay),a?.inTime||'',a?.outTime||''];});}else if(kind==='settlements'){headers=['Date','Batch','Gross INR','Fees INR','Refund INR','Expected net INR','Recorded received INR','Status','Reference','Difference note'];rows=O.settlements.filter(inRange).filter(x=>state('settlements').status==='all'||x.status.toLowerCase()===state('settlements').status).map(x=>[x.day,x.id,x.grossPaise/100,x.feePaise/100,x.refundPaise/100,(x.grossPaise-x.feePaise-x.refundPaise)/100,x.receivedPaise==null?'':x.receivedPaise/100,x.status,x.reference,x.mismatchNote||'']);}csv(filename,headers,rows);});
  A.route('expense-entry',{title:'खर्च दर्ज करें',subtitle:'नया खर्च, payment status और रसीद दर्ज करने की अलग जगह।',section:'accounts',icon:'receipt',permission:'expenseEntry'},()=>A.panel('नई expense entry',A.note('आप नया खर्च दर्ज कर सकते हैं। पुराने खर्च, balances और reports देखने के लिए अलग owner permission चाहिए।')+B('खर्च का फॉर्म खोलें','op-expense-edit',{},'primary')));
  const stockRoutes=['inventory','stock-ledger','recipes','wastage'];
  function inventoryOff(){A.modal({title:'Inventory tracking बंद है',body:A.note('Stock की नई entry और recipe use अभी रुके हैं। पुराने supplier bills का भुगतान जारी रख सकते हैं। Tracking चालू करने के लिए owner की module settings देखें।')+(A.can('settings')?N('Module settings','business-modules'):N('सभी काम','more'))});return false;}
  function inventoryWrite(name){return /^(op-stock-|op-recipe-|op-waste-)/.test(name)&&!/(detail|export)$/.test(name)||['op-purchase-edit','op-purchase-add-line','op-purchase-remove-line','op-purchase-save','op-purchase-receive','op-purchase-received'].includes(name);}
  stockRoutes.forEach(id=>{const original=A.routes[id].render;A.routes[id].render=()=>A.s.settings.inventory===false?A.panel('Inventory tracking बंद है',A.note('पुराने records सुरक्षित हैं। नई stock entries और recipe consumption बंद हैं; supplier bills और payments अलग उपलब्ध हैं।')+rowActions(N('Supplier accounts','suppliers',{},'secondary')+(A.can('settings')?N('Module settings','business-modules',{},'primary'):''))):original();});
  function operationPermission(name,args={}){
    if(name==='op-close'||name==='op-cash-live')return '';
    if(name==='op-expense-edit'||name==='op-expense-save')return args.id?'finance':'expenseEntry';
    if(/^op-(stock|recipe|waste|purchase|supplier)/.test(name))return 'cap:inventory';
    if(/^op-(staff|advance|attendance|leave|payroll|salary)/.test(name))return 'staff';
    if(name==='op-export'&&['purchases','stock','waste'].includes(args.kind))return 'cap:inventory';
    if(name==='op-search'&&['suppliers','purchases','inventory','wastage'].includes(args.key))return 'cap:inventory';
    if(/^op-filter-(suppliers|purchases|inventory|wastage)$/.test(name))return 'cap:inventory';
    if(['op-period','op-period-save','op-quick-period'].includes(name)&&['suppliers','purchases','inventory','stock-ledger','recipes','wastage'].includes(A.view))return 'cap:inventory';
    if(name==='op-export'&&args.kind==='attendance')return 'staff';
    if(name==='op-search'&&['staff','attendance','leave'].includes(args.key))return 'staff';
    if(/^op-filter-(staff|leave)$/.test(name))return 'staff';
    return 'finance';
  }
  function permissionDenied(){A.modal({title:'इस काम की अनुमति चाहिए',body:A.note('आपकी असली account permissions को यह जानकारी या बदलाव करने की अनुमति नहीं है। Owner Settings में अनुमति बदल सकते हैं।')+N('सभी काम','more')});return false;}
  // Production boundary: only UI filters and open drafts live in this module.
  function emptyState(){return {ready:false,rights:{},accountingReviewVersion:0,expenseDeleteVersion:0,expenseDeleteIds:[],manualCorrectionVersion:0,manualCorrectionRows:[],expensePaymentCorrectionVersion:0,expensePaymentCorrectionRows:[],staffPaymentCorrectionVersion:0,staffPaymentCorrectionRows:[],filters:{},legacyCashLocks:[],legacyCashReview:null,legacyCashReopens:[],cashClosings:[],cashSnapshots:{},expenses:[],suppliers:[],supplierPayments:[],purchases:[],stock:[],recipes:[],recipeUses:[],wastes:[],staff:[],attendance:[],leaves:[],advances:[],payrolls:[],settlements:[],presets:[],ledger:[],sales:[],customers:[],customerLedger:[],menu:[],depositHeldPaise:0,selectedMonth:new Date(new Date().getFullYear(),new Date().getMonth()-1,1,12).toISOString().slice(0,7),attendanceDay:DAY,cashDay:BUSINESS_DAY};}
  const rightFor=name=>['op-cash-day','op-cash-view','op-accounting-review','op-accounting-review-export'].includes(name)?'finance':/^(op-payroll|op-salary|op-advance)/.test(name)?'payroll':/^(op-staff|op-attendance|op-leave)/.test(name)?'staff':/^op-(stock|recipe|waste|purchase)/.test(name)?'inventory':/^op-supplier-payment/.test(name)?'owner':/^op-supplier/.test(name)?'inventory':/^op-customer/.test(name)?'customers':/^op-expense-(save|edit)/.test(name)?'expenseEntry':/^(op-expense-(payment|delete|deleted)|op-manual-(edit|delete)(-save)?|op-payment-correct(-save)?)$/.test(name)?'financeWrite':/^op-cash/.test(name)?'closeDay':/^op-settlement-save/.test(name)?'owner':/^op-report-preset-save/.test(name)?'finance':null;
  const commandNames={
    'op-expense-save':'expense_save','op-expense-payment':'expense_payment','op-expense-deleted':'expense_delete','op-payment-correct-save':'expense_payment_correct','op-manual-edit-save':'manual_cashbook_edit','op-manual-delete-save':'manual_cashbook_delete','op-customer-save':'customer_save','op-customer-due-save':'customer_due','op-customer-payment':'customer_receipt','op-supplier-save':'supplier_save','op-supplier-payment':'supplier_payment','op-purchase-save':'purchase_save','op-purchase-received':'purchase_receive','op-purchase-cancelled':'purchase_cancel','op-stock-save':'stock_save','op-stock-count-save':'stock_count','op-waste-save':'stock_waste','op-recipe-save':'recipe_save','op-recipe-use-save':'recipe_use','op-staff-save':'staff_save','op-staff-status-save':'staff_status','op-attendance-save':'attendance_save','op-leave-save':'leave_save','op-leave-review':'leave_review','op-leave-cancel':'leave_cancel','op-advance-save':'staff_advance','op-payroll-line-save':'payroll_line','op-payroll-approved':'payroll_approve','op-salary-payment':'salary_payment','op-salary-correct-save':'staff_payment_correct','op-cash-save':'cash_close','op-cash-reopen-save':'cash_reopen','op-payroll-recalled':'payroll_recall','op-settlement-save':'settlement_review','op-report-preset-save':'report_preset'
  };
  async function uploadReceipt(file){
    if(!file)return null;
    if(file.size>2097152||!['image/png','image/jpeg','image/webp','application/pdf'].includes(file.type))throw Error('2 MB तक की PNG, JPG, WebP या PDF रसीद चुनें।');
    const scope=A.scope(),hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await file.arrayBuffer()))).map(x=>x.toString(16).padStart(2,'0')).join('');
    A.assertCurrent(scope);
    const path=scope.propertyId+'/'+scope.userId+'/'+hash+'.'+({'image/png':'png','image/jpeg':'jpg','image/webp':'webp','application/pdf':'pdf'}[file.type]);
    const bucket=A.ctx.sb.storage.from('bite-owner-receipts');
    const result=await bucket.upload(path,file,{upsert:false,contentType:file.type,cacheControl:'3600'});A.assertCurrent(scope);
    if(result.error&&!/already exists|duplicate/i.test(result.error.message||''))throw result.error;
    return {path,name:file.name,type:file.type};
  }
  async function execute(action,payload,options={}){
    if(!O.ready)throw Error('पहले current workspace लोड करें।');
    const scope=A.scope(),clean={...payload};delete clean.token;delete clean.receipt;
    A.assertCurrent(scope);
    return A.mutate('operations:'+action,()=>A.idempotent('operations:'+action,clean,request=>
      A.rpc('owner_operations_command',{p_property:scope.propertyId,p_restaurant:scope.restaurantId,p_action:action,p_payload:clean,p_request:request}).then(result=>{
        if(['manual_cashbook_edit','manual_cashbook_delete'].includes(action)&&
          (result?.id!==clean.id||result.action!==action||result.source!==clean.source||result.ledger_changed!==true||result.payment_changed!==false))
          throw Error('Manual cashbook correction was not confirmed. Refresh the source record before retrying.');
        if(action==='expense_payment_correct'&&(result?.id!==clean.id||result.paymentId!==clean.paymentId||result.correctionKind!==clean.correctionKind||result.ledger_changed!==true||result.payment_changed!==false||result.original_retained!==true))throw Error('Expense payment correction was not confirmed. Reload the bill.');
        if(action==='staff_payment_correct'&&(result?.id!==clean.id||result.correctionKind!==clean.correctionKind||result.ledger_changed!==true||result.payment_changed!==false||result.original_retained!==true))throw Error('Staff payment correction was not confirmed; reload the record.');
        return result;
      })
    ),{reload:'operations',close:true,success:'रिकॉर्ड server पर सेव हो गया।',...options});
  }
  for(const [name,action] of Object.entries(commandNames))A.form(name,async(d,f)=>{
    const payload={...d};
    if(name==='op-salary-correct-save'){const x=staffPaymentCorrection(d.id);if(!x||d.expectedVersion!==x.version||!['edit','void'].includes(d.correctionKind)||d.reviewed!=='on'||d.mistakenRecord!=='on'||String(d.reason||'').trim().length<8)throw Error('Review the current incorrect staff payment and confirm correction.');}
    if(name==='op-payment-correct-save'){const x=paymentCorrection(d.id,d.paymentId);if(!x||d.expectedVersion!==x.version||!['edit','void'].includes(d.correctionKind)||d.reviewed!=='on'||d.mistakenRecord!=='on'||String(d.reason||'').trim().length<8)throw Error('Review the current incorrect payment and confirm the correction.');}
    if(name==='op-manual-edit-save'||name==='op-manual-delete-save'){const x=manualCorrection(d.ledgerId);if(!x||x.id!==d.id||x.source!==d.source||x.version!==d.expectedVersion||d.reviewed!=='on'||String(d.reason||'').trim().length<3)throw Error('Review the current manual entry and confirm a reason.');delete payload.ledgerId;}
    if(name==='op-expense-deleted'){const x=I.expenses.get(d.id);if(!canDeleteExpense(x)||d.expectedUpdated!==x.updatedAt||d.reviewed!=='on'||String(d.reason||'').trim().length<3)throw Error('Review the current unpaid bill and confirm deletion with a reason.');}
    if(name==='op-expense-save'){
      const file=f.querySelector('[name="receipt"]')?.files?.[0];
      if(file){const receipt=await uploadReceipt(file);payload.receiptPath=receipt.path;payload.receiptName=receipt.name;payload.receiptType=receipt.type;}
      const existing=O.expenses.find(x=>x.id===d.id);payload.expectedUpdated=existing?.updatedAt||null;
    }
    if(name==='op-purchase-save'){readPurchaseDraft();Object.assign(payload,clone(O.purchaseDraft));payload.expectedUpdated=O.purchases.find(x=>x.id===payload.id)?.updatedAt||null;}
    if(name==='op-purchase-received'){const p=O.purchases.find(x=>x.id===d.id);if(!p)throw Error('खरीद फिर खोलें।');payload.items=p.lines.map((l,i)=>({lineId:l.id,stockId:l.stockId,quantity:qty(d['qty-'+i]),expectedReceived:l.received}));}
    if(name==='op-recipe-save')payload.ingredients=O.stock.map(s=>({stockId:s.id,quantity:qty(d['ingredient-'+s.id])})).filter(x=>x.quantity>0);
    if(name==='op-waste-save')payload.expected=stock(d.stockId)?.quantity;
    if(name==='op-staff-status-save')payload.active=!staff(d.id)?.active;
    if(name==='op-attendance-save')payload.expectedUpdated=attendance(d.id,d.day)?.updatedAt||null;
    if(name==='op-leave-review'||name==='op-leave-cancel')payload.expectedUpdated=O.leaves.find(x=>x.id===d.id)?.updatedAt||null;
    if(name==='op-report-preset-save')Object.assign(payload,{kind:reportKind(),period:clone(period()),query:state('reports').q});
    if(name==='op-cash-save'){
      const reviewed=cashReview,proof=currentCashProof(d.day);
      if(!reviewed||reviewed.scopeKey!==A.scope().key||reviewed.reviewToken!==d.token||d.reviewed!=='on'||JSON.stringify(proof)!==JSON.stringify(reviewed.proof)){
        cashReview=null;throw Error('Cash records or closing review changed. Review the current day again.');
      }
      // Send the original reviewed payload, never refresh its proof from the
      // latest load or accept edited hidden amounts. The server rechecks it.
      const result=await execute(action,{...reviewed.payload,reviewed:'on'});
      if(result?.id&&cashReview===reviewed)cashReview=null;
      return result;
    }
    const legacy=name==='op-cash-reopen-save'&&d.legacy==='true';
    const result=await execute(legacy?'legacy_cash_reopen':action,legacy?{day:d.day,legacySourceHash:d.legacySourceHash,reason:d.reason,reviewed:d.reviewed}:payload,name==='op-expense-deleted'?{success:'Unpaid expense deleted; audit history retained.'}:{});
    if(result&&name==='op-purchase-save')delete O.purchaseDraft;
    if(result?.id&&name==='op-stock-save')await A.go('stock-ledger',{id:result.id});
    if(result?.id&&name==='op-staff-save')await A.go('staff-profile',{id:result.id});
    return result;
  });
  A.on('op-payroll-prepare',()=>execute('payroll_prepare',{month:O.selectedMonth}));
  A.on('op-recipe-retry',({id})=>execute('recipe_retry',{id}));
  A.form('op-period-save',async d=>{if(!d.from||!d.to||d.to<d.from||new Date(d.to)-new Date(d.from)>366*86400000)throw Error('अधिकतम 367 दिन की सही अवधि चुनें।');A.s.period={from:d.from,to:d.to};A.close();await A.reload('operations');});
  A.on('op-quick-period',async({value})=>{const d=new Date(BUSINESS_DAY+'T12:00:00Z'),end=new Date(d);if(value==='week')d.setUTCDate(d.getUTCDate()-6);else if(value==='month')d.setUTCDate(1);else if(value==='last-month'){d.setUTCDate(1);d.setUTCMonth(d.getUTCMonth()-1);end.setUTCDate(0);}else if(value!=='today')throw Error('Choose a valid report period.');A.s.period={from:d.toISOString().slice(0,10),to:end.toISOString().slice(0,10)};await A.reload('operations');});
  A.on('op-cash-day',async(_,el)=>{cashReview=null;O.cashDay=el.value;await A.reload('operations');});
  A.on('op-attendance-day',async(_,el)=>{O.attendanceDay=el.value;await A.reload('operations');});
  A.on('op-payroll-month',async(_,el)=>{O.selectedMonth=el.value;await A.reload('operations');});
  A.on('op-report-preset-load',async({id})=>{const p=O.presets.find(x=>x.id===id);if(!p)return;A.s.period=clone(p.period);Object.assign(state('reports'),{status:p.kind,q:p.query});await A.reload('operations');});
  // Guard direct action invocation as well as visible buttons. The RPC repeats every check.
  for(const name of Object.keys(A.actions).filter(k=>k.startsWith('op-'))){const fn=A.actions[name];A.actions[name]=(...args)=>{const permission=operationPermission(name,args[0]||{}),right=rightFor(name);if(permission&&!A.can(permission))return permissionDenied();if(['op-waste-add','op-recipe-edit'].includes(name)&&!O.stock.length)return A.unavailable('पहले stock item जोड़ें','Inventory में कम से कम एक सक्रिय item चाहिए।');if(name==='op-leave-add'&&!O.staff.some(x=>x.active))return A.unavailable('पहले कर्मचारी जोड़ें','Team में सक्रिय कर्मचारी चुनने के बाद leave जोड़ें।');if(!O.ready&&name!=='op-close')throw Error('Current workspace लोड नहीं हुआ। Refresh करें।');if(right&&O.rights[right]===false)return A.unavailable('इस काम की अनुमति चाहिए','Property permission और linked restaurant membership दोनों की server पर जाँच होती है।');if(A.s.settings.inventory===false&&inventoryWrite(name))return inventoryOff();return fn(...args);};}
  for(const name of Object.keys(A.forms).filter(k=>k.startsWith('op-'))){const fn=A.forms[name];A.forms[name]=(...args)=>{const permission=operationPermission(name,args[0]||{}),right=rightFor(name);if(permission&&!A.can(permission))return permissionDenied();if(right&&O.rights[right]===false)return A.unavailable('इस काम की अनुमति चाहिए','यह account इस बदलाव के लिए अधिकृत नहीं है।');if(A.s.settings.inventory===false&&inventoryWrite(name))return inventoryOff();return fn(...args);};}
  const routeRights={'inventory':'inventory','stock-ledger':'inventory','recipes':'inventory','wastage':'inventory','suppliers':'inventory','purchases':'inventory','khata':'customers','customer-ledger':'customers','staff':'staff','staff-profile':'staff','attendance':'staff','leave':'staff','payroll':'payroll','settlements':'settlements'};
  for(const id of Object.keys(A.routes).filter(id=>A.routes[id].module==='operations')){const render=A.routes[id].render;A.routes[id].render=()=>!O.ready?A.panel('रिकॉर्ड लोड हो रहे हैं',A.note('Current property के server records की पुष्टि हो रही है।')):id==='khata'&&A.s.mode==='hotel'?A.panel('Hotel guest credit',A.note('हर unpaid hotel bill अपने folio पर सुरक्षित है।')+N('Guest Khata खोलें','guest-bills',{filter:'credit'})):routeRights[id]&&!O.rights[routeRights[id]]?A.empty('इस हिस्से की अनुमति नहीं है','इस property और restaurant की सही membership चाहिए।',N('सभी काम','more')):render();}
  A.ops={customerBalance,customerEntries,stockQty,supplierDue,cashOpening,cashExpected,cashAllowed,purchaseTotal,purchaseDue,expenseDue,reportRows};
  const operationsReadKey=()=>[period().from,period().to,O.cashDay||BUSINESS_DAY,O.attendanceDay||DAY,O.selectedMonth+'-01'];
  async function load(scope){
    const [from,to,cashDay,attendanceDay,month]=operationsReadKey();
    const data=await A.rpc('owner_operations_workspace',{p_property:scope.propertyId,p_restaurant:scope.restaurantId,p_from:from,p_to:to,p_cash_day:cashDay,p_attendance_day:attendanceDay,p_month:month});A.assertCurrent(scope);
    if(!data||data.version!==1)throw Error('Operations backend का compatible version उपलब्ध नहीं है।');
    await Promise.all([...new Set([...Object.values(commandNames),'payroll_prepare','recipe_retry','legacy_cash_reopen'])].map(action=>A.recoverRequest('operations:'+action,async request=>
      (await A.rpc('owner_operations_request_status',{p_property:scope.propertyId,p_restaurant:scope.restaurantId,p_action:action,p_request:request}))===true
    )));A.assertCurrent(scope);
    const ui={filters:O.filters,selectedMonth:O.selectedMonth,attendanceDay:O.attendanceDay,cashDay:O.cashDay};
    Object.assign(O,emptyState(),data,ui,{ready:true});I=indexWorkspace();

  }
  function notices(){
    if(!O.ready||!O.rights.inventory||!A.can('cap:inventory')||A.s.settings.inventory===false)return [];
    return O.stock.filter(x=>x.active!==false&&stockQty(x)<Number(x.min||0)).map(x=>({id:'ops-stock-low:'+x.id,title:x.name+' का stock कम है',body:`उपलब्ध ${stockQty(x)} ${x.unit} · चुनी हुई न्यूनतम मात्रा ${x.min} ${x.unit}`,route:'stock-ledger',params:{id:x.id},kind:'stock'}));
  }
  return {load,readKey:operationsReadKey,readTtlMs:15000,notices,clear(){cashReview=null;pnlResult=null;accountingReviewExport=null;Object.keys(O).forEach(k=>delete O[k]);Object.assign(O,emptyState());I=indexWorkspace();}};
});
