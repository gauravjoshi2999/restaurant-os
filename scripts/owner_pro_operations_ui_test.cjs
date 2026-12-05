'use strict';
// Pure registry/render verification. No browser, network, production data or mutations.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto').webcrypto;
const root=path.resolve(__dirname,'..'),fixture=JSON.parse(fs.readFileSync(path.join(root,'scripts/fixtures/owner_pro_operations_data.json'),'utf8'));
const E=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let opsModule,lastModal;const day=fixture.ledger[0]?.day||new Date().toISOString().slice(0,10);
const A={_module:'operations',routes:{},actions:{},forms:{},today:day,p:{},view:'daily-book',s:{mode:'hybrid',settings:{inventory:true},period:{from:day.slice(0,7)+'-01',to:day}},e:E,uid:()=>crypto.randomUUID(),moneyPaise:n=>n==null?'—':'₹'+n/100,date:x=>x||'—',icon:()=>'',field:(l,n,v='',o={})=>`<label>${E(l)}<input name="${E(n)}" value="${E(v)}"></label>`,btn:(l,a,d={},k)=>`<button data-act="${E(a)}">${E(l)}</button>`,nav:(l,a)=>`<a>${E(l)}</a>`,badge:E,metric:(l,v,n)=>`<div>${E(l)} ${E(v)} ${E(n)}</div>`,panel:(l,b,a='')=>`<section><h2>${E(l)}</h2>${a}${b}</section>`,empty:(l,b,a='')=>`<div>${E(l)}${E(b)}${a}</div>`,note:E,tabs:(xs)=>xs.map(x=>E(x.label)).join(' '),can:()=>true,route(id,meta,render){this.routes[id]={...meta,module:'operations',render};},on(id,fn){this.actions[id]=fn;},form(id,fn){this.forms[id]=fn;},modal:o=>{lastModal=o;return o;},close(){},refresh(){},unavailable:(t,b)=>{lastModal={title:t,body:b};return false;},scope:()=>({propertyId:'fixture',restaurantId:'fixture',userId:'fixture',key:'fixture'}),assertCurrent(){},rpc:async()=>fixture,ctx:{sb:{storage:{from:()=>({createSignedUrl:async()=>({data:{signedUrl:'https://example.invalid/private-receipt'}})})}}},dom:{querySelector:()=>null,getElementById:()=>null},csv:()=>'',download(){},toast(){},go(){},reload:async()=>{},mutate:async()=>{throw Error('Mutation is not part of this read-only UI check');}};
const context={window:{BiteOwnerProfessional:{register(name,factory){assert.equal(name,'operations');opsModule=factory(A);}}},crypto,Date,JSON,Number,Math,Set,Map,String,Object,Array,TextEncoder,sessionStorage:{getItem:()=>null,setItem(){},removeItem(){}}};
A.recoverRequest=async()=>false;
vm.runInNewContext(fs.readFileSync(path.join(root,'assets/owner-cash-closing.js'),'utf8'),context,{filename:'owner-cash-closing.js'});
vm.runInNewContext(fs.readFileSync(path.join(root,'assets/owner-month-review.js'),'utf8'),context,{filename:'owner-month-review.js'});
vm.runInNewContext(fs.readFileSync(path.join(root,'assets/owner-historical-csv.js'),'utf8'),context,{filename:'owner-historical-csv.js'});
A.businessDay=new Date(new Date(day+'T12:00:00Z').getTime()-86400000).toISOString().slice(0,10);let lastLoad;A.rpc=async(name,args)=>{lastLoad=args;return fixture;};
vm.runInNewContext(fs.readFileSync(path.join(root,'assets/owner-pro-operations.js'),'utf8'),context,{filename:'owner-pro-operations.js'});
async function main(){
 await opsModule.load(A.scope());
 assert.equal(lastLoad.p_cash_day,A.businessDay,'cash defaults to 11AM business bucket');assert.equal(lastLoad.p_attendance_day,A.today,'attendance retains calendar date');
 // Professional cash closing: invalid note counts and stale same-total source
 // must be rejected before a reviewed confirmation can issue a financial RPC.
 const cashFixture=JSON.parse(JSON.stringify(fixture));cashFixture.cashClosings=[];cashFixture.legacyCashLocks=[];
 const cashDay=day;const savedRPC=A.rpc,savedMutate=A.mutate,savedIdempotent=A.idempotent,savedToast=A.toast;
 let writes=[],messages=[];A.toast=x=>messages.push(String(x));A.rpc=async(name,args)=>{if(name==='owner_operations_command'){writes.push(args);return{id:'synthetic-closing'};}return cashFixture;};A.mutate=async(_key,fn)=>fn();A.idempotent=async(_key,_payload,fn)=>fn('synthetic-cash-request');
 await A.actions['op-cash-day']({}, {value:cashDay});await opsModule.load(A.scope());A.view='cashbook';
 const amount=(A.ops.cashExpected(cashDay)/100).toFixed(2),opening=(A.ops.cashOpening(cashDay)/100).toFixed(2),reviewInput={day:cashDay,opening,counted:amount,note:'',token:'synthetic-review'};
 lastModal=null;await A.forms['op-cash-review']({...reviewInput,counted:'',n500:'1',n100:'-1',note:'Synthetic count review'});assert.equal(lastModal,null,'negative denominations cannot open a confirmation');
 lastModal=null;await A.forms['op-cash-review']({...reviewInput,counted:'',n500:'0.5',note:'Synthetic count review'});assert.equal(lastModal,null,'fractional denominations cannot open a confirmation');
 lastModal=null;await A.forms['op-cash-review']({...reviewInput,counted:'1.001',note:'Synthetic count review'});assert.equal(lastModal,null,'sub-paise amount cannot open a confirmation');
 lastModal=null;await A.forms['op-cash-review'](reviewInput);assert(lastModal?.body.includes('op-cash-save'),'valid counted amount opens a review');
 const confirm=Object.fromEntries([...lastModal.body.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(x=>[x[1],x[2]]));confirm.reviewed='on';
 cashFixture.cashSnapshots[cashDay].sourceHash='123456789012345678901234567890ab';await opsModule.load(A.scope());
 await assert.rejects(()=>A.forms['op-cash-save'](confirm),/review|changed|Review/i);assert.equal(writes.length,0,'same total but different source cannot silently refresh review proof');
 await A.forms['op-cash-review']({...reviewInput,token:'synthetic-reviewed-again'});const fresh=Object.fromEntries([...lastModal.body.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(x=>[x[1],x[2]]));fresh.reviewed='on';
 await A.forms['op-cash-save'](fresh);assert.equal(writes.length,1);assert.equal(writes[0].p_payload.sourceHash,cashFixture.cashSnapshots[cashDay].sourceHash);
 A.rpc=savedRPC;A.mutate=savedMutate;A.idempotent=savedIdempotent;A.toast=savedToast;await A.actions['op-cash-day']({}, {value:A.businessDay});await opsModule.load(A.scope());A.view='daily-book';
 console.log('PASS Professional cash closing rejects malformed counts and stale same-total source before financial RPC.');
 const originalMin=fixture.stock[0].min;fixture.stock[0].min=fixture.stock[0].quantity+1;assert(opsModule.notices().some(x=>x.id==='ops-stock-low:'+fixture.stock[0].id&&x.route==='stock-ledger'));A.s.settings.inventory=false;assert.equal(opsModule.notices().length,0);A.s.settings.inventory=true;fixture.stock[0].min=originalMin;
 const expected=['daily-book','expenses','khata','customer-ledger','cashbook','settlements','suppliers','purchases','inventory','stock-ledger','recipes','wastage','staff','staff-profile','attendance','leave','payroll','reports','expense-entry'];
 assert.deepEqual(Object.keys(A.routes).sort(),expected.sort());assert.equal(Object.keys(A.forms).length,46);assert.equal(Object.keys(A.actions).length,79);assert.equal(typeof A.actions['op-payroll-paid-review'],'function');assert.equal(typeof A.forms['op-payroll-paid-preview'],'function');assert.equal(typeof A.forms['op-payroll-paid-save'],'function');assert.equal(typeof A.forms['op-pnl-calculate'],'function');assert.equal(typeof A.forms['op-bank-review-check'],'function');assert.equal(typeof A.forms['op-month-review-load'],'function');assert.equal(typeof A.forms['op-hotel-receivers-load'],'function');assert.equal(typeof A.actions['op-hotel-receivers'],'function');
 for(const id of expected){A.view=id;A.p={};const html=A.routes[id].render();assert.equal(typeof html,'string');assert(html.length>20,id);assert(!/\bundefined\b|NaN/.test(html),id+' contains invalid value');}
 const cases=[['op-ledger-detail',{id:fixture.ledger[0].id}],['op-expense-detail',{id:fixture.expenses[0].id}],['op-expense-edit',{}],['op-customer-edit',{id:fixture.customers[0].id}],['op-customer-collect',{id:fixture.customers[0].id}],['op-customer-due',{id:fixture.customers[0].id}],['op-cash-count',{day}],['op-cash-view',{id:fixture.cashClosings[0].id}],['op-cash-reopen',{id:fixture.cashClosings[0].id}],['op-settlement-detail',{id:fixture.settlements[0].id}],['op-supplier-detail',{id:fixture.suppliers[0].id}],['op-supplier-edit',{id:fixture.suppliers[0].id}],['op-supplier-pay',{id:fixture.suppliers[0].id}],['op-purchase-detail',{id:fixture.purchases[0].id}],['op-purchase-edit',{}],['op-stock-edit',{id:fixture.stock[0].id}],['op-stock-count',{id:fixture.stock[0].id}],['op-recipe-detail',{id:fixture.recipes[0].id}],['op-recipe-edit',{id:fixture.recipes[0].id}],['op-recipe-use',{id:fixture.recipes[0].id}],['op-recipe-use-detail',{id:fixture.recipeUses[0].id}],['op-waste-add',{id:fixture.stock[0].id}],['op-waste-detail',{id:fixture.wastes[0].id}],['op-staff-edit',{id:fixture.staff[0].id}],['op-staff-status',{id:fixture.staff[0].id}],['op-advance',{id:fixture.staff[0].id}],['op-attendance',{id:fixture.staff[0].id,day}],['op-leave-add',{}],['op-leave-detail',{id:fixture.leaves[0].id}],['op-report-preset',{}],['op-month-review',{}],['op-bank-review',{}],['op-pnl-review',{}]];
 for(const [action,args]of cases){lastModal=null;await A.actions[action](args);assert(lastModal,action+' missing dialog');assert(!/\bundefined\b|NaN/.test(lastModal.body||''),action+' invalid dialog value');}
 // New deletion is hidden on the older backend; demo an explicitly eligible bill.
 await A.actions['op-expense-detail']({id:fixture.expenses[0].id});assert(!lastModal.body.includes('op-expense-delete'));
 const demoExpense={...fixture.expenses[0],id:'synthetic-delete-expense',receipt:null,supplierId:null,payments:[],updatedAt:'2026-01-01T10:00:00Z'};
 const demoWorkspace={...fixture,rights:{...fixture.rights,financeWrite:true},expenses:[...fixture.expenses,demoExpense],expenseDeleteVersion:1,expenseDeleteIds:[demoExpense.id]};
 A.rpc=async()=>demoWorkspace;await opsModule.load(A.scope());
 await A.actions['op-expense-detail']({id:demoExpense.id});assert.match(lastModal.body,/op-expense-delete/);
 await A.actions['op-expense-delete']({id:demoExpense.id});assert.match(lastModal.body,/name="reason"/);assert.match(lastModal.body,/name="reviewed"/);
 await assert.rejects(async()=>A.forms['op-expense-deleted']({id:demoExpense.id,expectedUpdated:'stale',reviewed:'on',reason:'Test reason'}),/Review the current unpaid bill/);
 A.rpc=async()=>fixture;await opsModule.load(A.scope());
 await assert.rejects(async()=>A.actions['op-expense-delete']({id:demoExpense.id}),/cannot be deleted/);
 const manual={id:'manual-synthetic-id',ledgerId:'daybook:manual-synthetic-id',source:'hotel',day,direction:'in',category:'Synthetic',description:'Synthetic manual record',amountPaise:12505,method:'Cash',accountNote:'',version:'demo-version'};
 const manualFixture={...fixture,rights:{...fixture.rights,financeWrite:true},manualCorrectionVersion:1,manualCorrectionRows:[manual],ledger:[...fixture.ledger,{id:manual.ledgerId,ref:manual.id,day,kind:'collection',source:'manual',method:'cash',amountPaise:manual.amountPaise,direction:'in',description:manual.description}]};
 A.rpc=async()=>manualFixture;await opsModule.load(A.scope());
 // A manual inflow is not a verified customer receipt. Keep its row and export,
 // but do not describe the broad ledger collection total as actual collections.
 const sourcePeriod=A.s.period,sourceLanguage=A.s.uiLanguage,sourceCsv=A.csv,sourceDownload=A.download;
 A.s.period={from:day,to:day};A.s.uiLanguage='en';A.view='daily-book';
 const dailyInflow=A.routes['daily-book'].render();
 assert.match(dailyInflow,/Recorded inflows/);assert.match(dailyInflow,/opening balances and manual entries/i);
 assert.doesNotMatch(dailyInflow,/Actual collections/);assert.match(dailyInflow,/Synthetic manual record/);
 A.view='reports';await A.actions['op-filter-reports']({value:'collections'});
 const reportInflow=A.routes.reports.render();
 assert.match(reportInflow,/Recorded inflows/);assert.match(reportInflow,/not verified customer receipts/i);assert.match(reportInflow,/Synthetic manual record/);
 let inflowExport;A.csv=rows=>JSON.stringify(rows);A.download=(name,content)=>{inflowExport=JSON.parse(content);};
 await A.actions['op-export']({kind:'report'});
 assert(inflowExport.some(row=>row[1]===manual.id&&row[2]==='collection'&&row[6]===125.05),'original manual source is retained unchanged in export');
 A.s.uiLanguage='hi';assert.match(A.routes.reports.render(),/दर्ज जमा/);
 await A.actions['op-filter-reports']({value:'sales'});A.view='daily-book';A.s.period=sourcePeriod;A.s.uiLanguage=sourceLanguage;A.csv=sourceCsv;A.download=sourceDownload;
 await A.actions['op-ledger-detail']({id:manual.ledgerId});assert.match(lastModal.body,/op-manual-edit/);assert.match(lastModal.body,/op-manual-delete/);
 await A.actions['op-manual-edit']({ledgerId:manual.ledgerId});assert.match(lastModal.body,/name="amount"/);assert.match(lastModal.body,/name="reason"/);
 await A.actions['op-manual-delete']({ledgerId:manual.ledgerId});assert.match(lastModal.body,/name="reviewed"/);
 await assert.rejects(async()=>A.forms['op-manual-edit-save']({id:manual.id,ledgerId:manual.ledgerId,source:'hotel',expectedVersion:'stale',reviewed:'on',reason:'Test'}),/Review the current manual entry/);
 A.rpc=async()=>fixture;await opsModule.load(A.scope());await assert.rejects(async()=>A.actions['op-manual-delete']({ledgerId:manual.ledgerId}),/unavailable/);
 const paidBill={...fixture.expenses[0],id:'synthetic-paid-bill',receipt:null,amountPaise:20000,payments:[{id:'synthetic-payment',day,amountPaise:5000,method:'cash',reference:'Synthetic reference'}]};
 const payment={id:'synthetic-payment',billId:paidBill.id,day,amountPaise:5000,method:'Cash',reference:'Synthetic reference',version:'payment-version'};
 const paidFixture={...fixture,rights:{...fixture.rights,financeWrite:true},expenses:[...fixture.expenses,paidBill],expensePaymentCorrectionVersion:1,expensePaymentCorrectionRows:[payment]};
 A.rpc=async()=>paidFixture;await opsModule.load(A.scope());await A.actions['op-expense-detail']({id:paidBill.id});assert.match(lastModal.body,/op-payment-correct/);
 await A.actions['op-payment-correct']({id:paidBill.id,paymentId:payment.id,kind:'edit'});assert.match(lastModal.body,/name="amount"/);assert.match(lastModal.body,/name="mistakenRecord"/);
 await A.actions['op-payment-correct']({id:paidBill.id,paymentId:payment.id,kind:'void'});assert.match(lastModal.body,/name="reviewed"/);
 await assert.rejects(async()=>A.forms['op-payment-correct-save']({id:paidBill.id,paymentId:payment.id,expectedVersion:'stale',correctionKind:'void',reason:'Synthetic reason',reviewed:'on',mistakenRecord:'on'}),/Review the current incorrect payment/);
 A.rpc=async()=>fixture;await opsModule.load(A.scope());await assert.rejects(async()=>A.actions['op-payment-correct']({id:paidBill.id,paymentId:payment.id,kind:'void'}),/unavailable/);
 const staffPayment={id:'synthetic-staff-payment',staffId:fixture.staff[0].id,month:day.slice(0,7),day,kind:'Advance',amountPaise:8005,method:'Cash',reference:'Synthetic staff payment',version:'staff-version'};
 const staffCorrectionFixture={...fixture,rights:{...fixture.rights,payroll:true},staffPaymentCorrectionVersion:1,staffPaymentCorrectionRows:[staffPayment],advances:[...fixture.advances,{...staffPayment,method:'cash'}]};
 A.rpc=async()=>staffCorrectionFixture;await opsModule.load(A.scope());await A.actions['op-salary-correct']({id:staffPayment.id,kind:'edit'});assert.match(lastModal.body,/name="amount"/);assert.match(lastModal.body,/name="mistakenRecord"/);
 await A.actions['op-salary-correct']({id:staffPayment.id,kind:'void'});assert.match(lastModal.body,/name="reviewed"/);
 await assert.rejects(async()=>A.forms['op-salary-correct-save']({id:staffPayment.id,expectedVersion:'stale',correctionKind:'void',reason:'Synthetic reason',reviewed:'on',mistakenRecord:'on'}),/Review the current incorrect staff payment/);
 A.rpc=async()=>fixture;await opsModule.load(A.scope());await assert.rejects(async()=>A.actions['op-salary-correct']({id:staffPayment.id,kind:'void'}),/unavailable/);

 { // Synthetic paid salary review and audited decision; no production calls.
 const savedModal=A.modal,savedCurrent=A.current,savedScope=A.scope,savedRPC=A.rpc,savedMutate=A.mutate,savedIdempotent=A.idempotent;
 const p=fixture.payrolls[0],line=p.lines[0],closing='11111111-1111-4111-8111-111111111111';
 const adjustmentFixture={...fixture,paidPayrollAdjustmentVersion:1,paidPayrollAdjustmentRows:[{id:closing,staffId:line.staffId,month:p.month,grossPaise:line.earnedPaise,bonusPaise:line.bonusPaise,deductionPaise:line.deductionPaise}],paidPayrollAdjustmentHistory:[]};
 A.s.uiLanguage='en';A.view='payroll';A.current=()=>true;A._modalSequence=0;A.modal=o=>{A._modalSequence++;lastModal=o;};
 A.rpc=async()=>adjustmentFixture;await A.actions['op-payroll-month']({}, {value:p.month});await opsModule.load(A.scope());
 assert.match(A.routes.payroll.render(),/Review paid salary/);
 await A.actions['op-payroll-paid-review']({id:closing});assert.match(lastModal.body,/name="gross"/);
 let payload,blocked=false;
 const response=()=>({version:1,basis:'paid_payroll_review_only',closing_id:closing,employee_id:line.staffId,period_month:p.month+'-01',source_version:'a'.repeat(32),approval_changed:false,payment_changed:false,bank_reconciled:false,apply_available:!blocked,apply_blocker:blocked?'excess_payment_review':null,original_net_paise:'100000',original_due_paise:'40000',recorded_paid_paise:'60000',advance_applied_paise:'0',proposed_gross_paise:blocked?'40000':'120000',proposed_bonus_paise:'0',proposed_deduction_paise:'0',proposed_net_paise:blocked?'40000':'120000',proposed_due_paise:blocked?'0':'60000',proposed_excess_paise:blocked?'20000':'0',requires_overpayment_review:blocked});
 A.rpc=async(n,args)=>{if(n==='owner_paid_payroll_review_v1')return response();payload=args;return {id:closing,decision:args.p_payload.decision,original_retained:true,payment_changed:false,cash_changed:false,approval_changed:false,new_closing_id:null,status:'review_recorded_not_applied'};};
 await A.forms['op-payroll-paid-preview']({id:closing,gross:'1200',bonus:'0',deduction:'0'});assert.match(lastModal.body,/Revised due/);assert.match(lastModal.body,/name="decision"/);
 const token=lastModal.body.match(/name="reviewToken" value="([^"]+)"/)[1];
 await assert.rejects(async()=>A.forms['op-payroll-paid-save']({id:closing,reviewToken:'bad',reason:'Synthetic reviewed correction',reviewed:'on',decision:'apply_open'}),/Review current paid salary/);
 A.mutate=async(k,fn)=>fn();A.idempotent=async(k,p,fn)=>fn('synthetic-key');
 await A.forms['op-payroll-paid-save']({id:closing,reviewToken:token,reason:'Synthetic reviewed correction',reviewed:'on',decision:'record_review'});
 assert.equal(payload.p_action,'paid_payroll_adjustment');assert.equal(payload.p_payload.grossPaise,120000);assert.equal(payload.p_payload.sourceVersion,'a'.repeat(32));
 blocked=true;await A.actions['op-payroll-paid-review']({id:closing});await A.forms['op-payroll-paid-preview']({id:closing,gross:'400',bonus:'0',deduction:'0'});assert.match(lastModal.body,/Excess payment needs separate review/);
 const token2=lastModal.body.match(/name="reviewToken" value="([^"]+)"/)[1];
 await assert.rejects(async()=>A.forms['op-payroll-paid-save']({id:closing,reviewToken:token2,reason:'Synthetic reviewed correction',reviewed:'on',decision:'apply_open'}),/Review current paid salary/);
 A._modalSequence++;await assert.rejects(async()=>A.forms['op-payroll-paid-save']({id:closing,reviewToken:token2,reason:'Synthetic reviewed correction',reviewed:'on',decision:'record_review'}),/Review current paid salary/);
 A.modal=savedModal;A.current=savedCurrent;A.scope=savedScope;A.rpc=savedRPC;A.mutate=savedMutate;A.idempotent=savedIdempotent;A.s.uiLanguage=undefined;
 A.rpc=async()=>fixture;await opsModule.load(A.scope());assert.doesNotMatch(A.routes.payroll.render(),/Review paid salary|दिए गए वेतन का सुधार/);
 console.log('PASS P120/P121 paid payroll UI reviewed exact amounts, audited review command, excess/stale confirmation blocked');
 }

 A.view='reports';assert.match(A.routes.reports.render(),/Monthly review/);await A.actions['op-month-review']({});assert.match(lastModal.body,/name="month"/);assert.match(lastModal.body,/Read-only review/);assert.match(A.routes.reports.render(),/Bank \/ UPI statement check/);await A.actions['op-bank-review']({});assert.match(lastModal.body,/name="csv"/);assert.match(lastModal.body,/stay on this device/);assert.match(A.routes.reports.render(),/Profit &amp; Loss draft|Profit & Loss draft/);await A.actions['op-pnl-review']({});assert.match(lastModal.body,/name="roomRevenue"/);assert.match(lastModal.body,/name="closingStock"/);assert.match(lastModal.body,/Nothing is automatically copied/);

 // Exercise the working statement's form, result, edit, export and expired scope,
 // not only its button/field registry. Restore the fixture UI stubs afterwards.
 const oldModal=A.modal,oldCurrent=A.current,oldDownload=A.download,oldCsv=A.csv;
 let workspaceKey='fixture',downloaded=null;
 A._modalSequence=0;
 A.current=scope=>scope.key===workspaceKey;
 A.modal=o=>{lastModal?.onClose?.();A._modalSequence++;lastModal=o;return o;};
 A.csv=rows=>JSON.stringify(rows);
 A.download=(name,content)=>{downloaded={name,rows:JSON.parse(content)};};
 const pnlApi=context.window.BiteMonthReview,pnlMonth=pnlApi.previousMonth(A.businessDay);
 const reviewed=Object.fromEntries(pnlApi.pnlFields.map(([key])=>[key,'0']));
 await A.actions['op-pnl-review']({month:pnlMonth});
 await A.forms['op-pnl-calculate']({...reviewed,month:pnlMonth,roomRevenue:'100.05',payrollCost:'30.05'});
 assert.equal(lastModal.title,'Profit & Loss draft · '+pnlMonth);
 assert.match(lastModal.body,/INCOMPLETE REVIEW/);
 assert.match(lastModal.body,/₹70/);
 await A.actions['op-pnl-export']({});
 assert.equal(downloaded.name,'bite-profit-loss-DRAFT-'+pnlMonth+'.csv');
 assert.ok(downloaded.rows.some(x=>x[0]==='Profit / loss before income tax'&&x[1]==='70.00'));
 await A.actions['op-pnl-edit']({});assert.match(lastModal.body,/name="roomRevenue" value="100.05"/);
 await A.forms['op-pnl-calculate']({...reviewed,month:pnlMonth,roomRevenue:'100.05'});
 workspaceKey='different-tenant';downloaded=null;
 await assert.rejects(async()=>A.actions['op-pnl-export']({}),/Open the current Profit & Loss draft again/);
 assert.equal(downloaded,null);
 lastModal?.onClose?.();A.modal=oldModal;A.current=oldCurrent;A.download=oldDownload;A.csv=oldCsv;
 // Inventory staff need no reporting permission to use their permitted filters.
 A.can=permission=>permission==='cap:inventory';A.view='inventory';
 for(const [action,args]of [['op-filter-inventory',{value:'low'}],['op-export',{kind:'stock'}],['op-quick-period',{value:'today'}]]){lastModal=null;await A.actions[action](args);assert.equal(lastModal,null,action+' incorrectly requires finance');}
 assert.equal(A.s.period.to,A.businessDay,'financial quick-period uses business date');
 lastModal=null;await A.actions['op-search']({key:'inventory'},{value:'Synthetic',selectionStart:9});assert.equal(lastModal,null);
 await A.actions['op-period']({});assert.equal(lastModal.title,'रिपोर्ट की तारीख');
 lastModal=null;await A.forms['op-period-save']({from:day,to:day});assert.equal(lastModal,null);
 await A.actions['op-ledger-detail']({id:fixture.ledger[0].id});assert.equal(lastModal.title,'इस काम की अनुमति चाहिए');A.can=()=>true;
 const legacyDay=A.businessDay,legacyFixture={...fixture,legacyCashLocks:[{id:'legacy-a',day:legacyDay,source:'Restaurant cashbook',countedPaise:10000,expectedPaise:10000},{id:'legacy-b',day:legacyDay,source:'Property shift',countedPaise:10000,expectedPaise:10000}],legacyCashReview:{day:legacyDay,sourceHash:'verified-source-hash',canReopen:true},legacyCashReopens:[]};
 A.rpc=async()=>legacyFixture;await opsModule.load(A.scope());A.view='cashbook';assert.match(A.routes.cashbook.render(),/दिन दोबारा खोलें/);await A.actions['op-cash-reopen']({legacyDay});assert.match(lastModal.body,/legacy-a/);assert.match(lastModal.body,/legacy-b/);assert.match(lastModal.body,/reviewed/);
 let mutation,idempotency;A.mutate=async(key,fn)=>fn();A.idempotent=async(key,payload,fn)=>{idempotency={key,payload};return fn('synthetic-request-uuid');};A.rpc=async(name,args)=>{mutation={name,args};return {id:'saved-legacy-reopen'};};
 await A.forms['op-cash-reopen-save']({legacy:'true',day:legacyDay,legacySourceHash:'verified-source-hash',reason:'Checked missed receipt',reviewed:'on',token:'discarded'});
 assert.equal(idempotency.key,'operations:legacy_cash_reopen');assert.equal(mutation.name,'owner_operations_command');assert.equal(mutation.args.p_request,'synthetic-request-uuid');assert.equal(mutation.args.p_action,'legacy_cash_reopen');assert.deepEqual(JSON.parse(JSON.stringify(mutation.args.p_payload)),{day:legacyDay,legacySourceHash:'verified-source-hash',reason:'Checked missed receipt',reviewed:'on'});
 legacyFixture.legacyCashLocks=[];legacyFixture.cashSnapshots={...legacyFixture.cashSnapshots,[legacyDay]:{sourceHash:'fedcba9876543210fedcba9876543210',legacyReopenId:'saved-legacy-reopen',closingVersion:3}};A.rpc=async()=>legacyFixture;await opsModule.load(A.scope());A.rpc=async(name,args)=>{mutation={name,args};return {id:'new-close'};};
 await A.forms['op-cash-review']({day:legacyDay,counted:'100',opening:'100',note:'Reviewed reopened count'});
 const legacyConfirm=Object.fromEntries([...lastModal.body.matchAll(/type="hidden" name="([^"]+)" value="([^"]*)"/g)].map(x=>[x[1],x[2]]));legacyConfirm.reviewed='on';
 await A.forms['op-cash-save'](legacyConfirm);assert.equal(mutation.args.p_action,'cash_close');assert.equal(mutation.args.p_payload.sourceHash,'fedcba9876543210fedcba9876543210');assert.equal(mutation.args.p_payload.legacyReopenId,'saved-legacy-reopen');assert.equal(mutation.args.p_payload.expectedClosingVersion,3,'reclose carries the reviewed version, not only unchanged source totals');
 A.rpc=async()=>fixture;await opsModule.load(A.scope());
 opsModule.clear();assert.equal(opsModule.notices().length,0);for(const id of expected){A.view=id;assert(A.routes[id].render().length>0);}
 A.rpc=async()=>({version:1,rights:{finance:true,inventory:true,staff:true,payroll:true,customers:true,settlements:true}});await opsModule.load(A.scope());for(const id of expected){A.view=id;assert(A.routes[id].render().length>0,id+' empty state');}

 // Independent reference calculations for the indexed read-only Accounts snapshot.
 const sum=(rows,fn)=>rows.reduce((n,x)=>n+fn(x),0);
 const due=x=>Math.max(0,x.amountPaise-sum(x.payments,p=>p.amountPaise));
 const purchaseDue=x=>x.status==='cancelled'?0:Math.max(0,(x.totalPaise??Math.round(sum(x.lines,l=>l.quantity*l.ratePaise)))-sum(x.payments,p=>p.amountPaise));
 const supplierDue=(db,id)=>Math.max(0,(db.suppliers.find(x=>x.id===id)?.openingPaise||0)-sum(db.supplierPayments.filter(x=>x.supplierId===id&&x.billId==='opening'),x=>x.amountPaise))+sum(db.purchases.filter(x=>x.supplierId===id&&x.status!=='cancelled'),purchaseDue)+sum(db.expenses.filter(x=>x.supplierId===id),due);
 const direction=x=>x.depositApplied?0:['collection','deposit-in'].includes(x.kind)?1:['expense','refund','deposit-out'].includes(x.kind)?-1:x.kind==='transfer'?(x.direction==='in'?1:-1):0;
 const db=JSON.parse(JSON.stringify(fixture)),supplier=db.suppliers[0],customer=db.customers[0];
 const otherSupplier={...supplier,id:'synthetic-second-supplier',openingPaise:25000},otherCustomer={...customer,id:'synthetic-second-customer',balancePaise:32000};
 db.suppliers.push(otherSupplier);db.customers.push(otherCustomer);
 db.purchases.push({...db.purchases[0],id:'cancelled-test',supplierId:supplier.id,status:'cancelled'});
 db.expenses.push({...db.expenses[0],id:'other-expense',supplierId:otherSupplier.id,amountPaise:50000,payments:[]});
 db.supplierPayments.push({id:'other-opening',supplierId:otherSupplier.id,billId:'opening',amountPaise:10000});
 db.customerLedger.push({id:'second-receipt',customerId:otherCustomer.id,day,debit:0,credit:2500});
 db.ledger.push({id:'indexed-cash',day,kind:'collection',method:'cash',amountPaise:4500},{id:'not-cash',day,kind:'collection',method:'upi',amountPaise:9000},{id:'deposit-not-new-cash',day,kind:'collection',method:'cash',amountPaise:6000,depositApplied:true});
 A.rpc=async()=>db;await opsModule.load(A.scope());
 for(const c of db.customers){
  assert.equal(A.ops.customerBalance(c.id),c.balancePaise);
  assert.deepEqual(JSON.parse(JSON.stringify(A.ops.customerEntries(c.id))),db.customerLedger.filter(x=>x.customerId===c.id).sort((a,b)=>a.day.localeCompare(b.day)||a.id.localeCompare(b.id)));
 }
 for(const s of db.suppliers)assert.equal(A.ops.supplierDue(s.id),supplierDue(db,s.id));
 for(const d of new Set(db.ledger.map(x=>x.day)))assert.equal(A.ops.cashExpected(d),Number(db.cashSnapshots?.[d]?.openingPaise||0)+sum(db.ledger.filter(x=>x.day===d&&x.method==='cash'),x=>x.amountPaise*direction(x)));
 // Reload replaces all buckets and clear removes every reference to a previous workspace.
 A.rpc=async()=>fixture;await opsModule.load(A.scope());
 assert.equal(A.ops.customerBalance(otherCustomer.id),0);assert.equal(A.ops.customerEntries(otherCustomer.id).length,0);assert.equal(A.ops.supplierDue(otherSupplier.id),0);
 opsModule.clear();assert.equal(A.ops.customerBalance(customer.id),0);assert.equal(A.ops.customerEntries(customer.id).length,0);assert.equal(A.ops.supplierDue(supplier.id),0);assert.equal(A.ops.cashExpected(day),0);
 console.log('PASS indexed accounts: customer statements, supplier dues, cash methods, deposit exclusion and scope reset.');
 console.log('PASS operations: 19 routes, 79 actions, 46 forms, 33 detail/editor dialogs, empty/loading states.');
}
main().catch(e=>{console.error(e);process.exitCode=1;});
