// Real HTTP sessions and bytes on an isolated Supabase stack. No browser JWT
// shims, no direct auth.users inserts, no synthetic storage.objects metadata.
import assert from 'node:assert/strict';
import monthReview from '../assets/owner-month-review.js';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { recoverSyntheticArchive } from './owner_pro_recovery_archive.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadLocalConfig, connect, api, rpc, deniedRpc, expectOK, evidence, sha256 } from './owner_pro_supabase_lib.mjs';

const config = await loadLocalConfig(process.argv[2]);
assert.equal(process.env.BITE_OWNER_PRO_EGRESS_BLOCKED, '1');
const db = await connect(config);
const checks = [];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aL1cAAAAASUVORK5CYII=', 'base64');
const done = name => { checks.push(name); console.log(`PASS: ${name}`); };
const getRows = async (actor, path) => expectOK(await api(config, actor, `/rest/v1/${path}`), path);
const propertyCommand = (actor, property, action, payload, request = randomUUID()) => rpc(config, actor, 'bite_property_command', { p_property: property, p_action: action, p_payload: payload, p_request: request });
const preferences = (actor, property) => rpc(config, actor, 'bite_owner_professional_preferences', { p_property: property });
const savePreferences = (actor, property, changes, expected, request = randomUUID()) => rpc(config, actor, 'bite_save_owner_professional_preferences', { p_property: property, p_changes: changes, p_expected: expected, p_request: request });
const objectRoute = (bucket, path, mode = '') => `/storage/v1/object/${mode ? `${mode}/` : ''}${bucket}/${path.split('/').map(encodeURIComponent).join('/')}`;
const upload = (actor, bucket, path, bytes = png) => api(config, actor, objectRoute(bucket, path), { method: 'POST', headers: { 'content-type': 'image/png', 'cache-control': '0', 'x-upsert': 'false' }, body: bytes });
const download = (actor, bucket, path, mode = 'authenticated') => api(config, actor, objectRoute(bucket, path, mode));
const expectDeniedFile = (result, label) => {
  assert.ok([400, 401, 403, 404].includes(result.status), `${label} must deny file access; got ${result.status}`);
  assert.notEqual(sha256(result.bytes), sha256(png), `${label} exposed private file bytes`);
};

async function account(label) {
  const email = `owner-pro-${label}-${randomUUID()}@example.invalid`;
  const password = `${randomUUID()}aA9!`;
  const created = expectOK(await api(config, { token: config.SERVICE_ROLE_KEY }, '/auth/v1/admin/users', {
    method: 'POST', body: { email, password, email_confirm: true, user_metadata: { full_name: `Synthetic ${label}` } },
  }), 'Native Auth user creation');
  assert.ok(created.id);
  // This row must have been produced by the actual application auth.users trigger.
  const profile = (await db.query('select full_name from public.profiles where id=$1', [created.id])).rows;
  assert.deepEqual(profile, [{ full_name: `Synthetic ${label}` }]);
  const login = expectOK(await api(config, null, '/auth/v1/token?grant_type=password', { method: 'POST', body: { email, password } }), 'Native password sign-in');
  assert.equal(login.user.id, created.id);
  assert.ok(login.access_token);
  const actor = { id: created.id, token: login.access_token, email };
  const verified = expectOK(await api(config, actor, '/auth/v1/user'), 'Native Auth session verification');
  assert.equal(verified.id, created.id);
  return actor;
}

try {
  // NOTIFY schema reload is asynchronous; only retry its documented missing-RPC
  // transient. Any actual function or permission error is not retried here.
  for (let attempt = 0; ; attempt++) {
    const ready = await api(config, null, '/rest/v1/rpc/bite_owner_professional_preferences', { method: 'POST', body: { p_property: randomUUID() } });
    if (ready.data?.code !== 'PGRST202') break;
    assert.ok(attempt < 20, 'PostgREST did not load the reviewed functions');
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  const owner = await account('owner');
  const other = await account('other-owner');
  const reception = await account('receptionist');
  const cashier = await account('cashier');
  const admin = await account('platform-admin');
  await db.query('insert into public.platform_admins(user_id) values($1)', [admin.id]);
  done('Five real Auth accounts, password sessions, user verification and actual signup profile trigger');

  const property = await rpc(config, owner, 'bite_create_property', { p_name: 'Synthetic Owner Professional Hotel', p_type: 'hybrid', p_request: randomUUID() });
  const otherProperty = await rpc(config, other, 'bite_create_property', { p_name: 'Synthetic Other Property', p_type: 'hotel', p_request: randomUUID() });
  assert.notEqual(property, otherProperty);
  const application = await propertyCommand(owner, property, 'outlet_application', { name: 'Synthetic Owner Professional Restaurant', city: 'Synthetic City', address: 'Synthetic address for disposable QA', phone: '9000000000', contact_person: 'Synthetic Owner' });
  const restaurant = application.id;
  assert.ok(restaurant);
  // The real onboarding flow needs a menu item before the approved outlet can
  // be attached to its property. Use the existing Owner Data API write path.
  expectOK(await api(config, owner, '/rest/v1/menu_items', { method: 'POST', body: { restaurant_id: restaurant, name: 'Synthetic Onboarding Item', price: 50, is_available: true, dietary_type: 'veg', is_vegetarian: true } }), 'Owner onboarding menu entry');
  let restaurantRow = (await getRows(admin, `restaurants?id=eq.${restaurant}&select=id,updated_at,onboarding_status,status,is_published`))[0];
  await deniedRpc(config, owner, 'bite_super_admin_review_v1', { p_restaurant_id: restaurant, p_action: 'approve', p_note: '', p_expected_updated_at: restaurantRow.updated_at });
  await rpc(config, admin, 'bite_super_admin_review_v1', { p_restaurant_id: restaurant, p_action: 'approve', p_note: 'Synthetic isolated review', p_expected_updated_at: restaurantRow.updated_at });
  const mapped = (await db.query('select property_id from public.bite_property_outlets where restaurant_id=$1', [restaurant])).rows;
  assert.deepEqual(mapped, [{ property_id: property }]);
  restaurantRow = (await getRows(admin, `restaurants?id=eq.${restaurant}&select=id,updated_at,onboarding_status,status,is_published`))[0];
  assert.equal(restaurantRow.onboarding_status, 'approved');
  assert.equal(restaurantRow.is_published, false);
  await propertyCommand(owner, property, 'member', { email: reception.email, role: 'receptionist', active: true });
  await propertyCommand(owner, property, 'member', { email: cashier.email, role: 'cashier', active: true });
  assert.equal((await db.query('select role from public.restaurant_members where restaurant_id=$1 and user_id=$2', [restaurant, cashier.id])).rows[0].role, 'staff');
  assert.deepEqual(await getRows(other, `bite_properties?id=eq.${property}&select=id`), []);
  done('Canonical property/application/Admin approval/outlet attachment and staff grants with cross-property RLS');

  const initialPreferences = await preferences(owner, property);
  assert.equal(initialPreferences.workspace, 'legacy');
  assert.equal(initialPreferences.revision, 0);
  const preferenceRequest = randomUUID();
  const changed = { sound: false, pureVeg: true, receiptFooter: 'Synthetic persisted footer' };
  assert.equal((await savePreferences(owner, property, changed, 0, preferenceRequest)).revision, 1);
  assert.equal((await savePreferences(owner, property, changed, 0, preferenceRequest)).replayed, true);
  const persisted = await preferences(owner, property);
  assert.equal(persisted.preferences.receiptFooter, changed.receiptFooter);
  await deniedRpc(config, owner, 'bite_save_owner_professional_preferences', { p_property: property, p_changes: { sound: true }, p_expected: 0, p_request: randomUUID() }, ['40001']);
  await deniedRpc(config, owner, 'bite_save_owner_professional_preferences', { p_property: property, p_changes: { sound: true }, p_expected: 0, p_request: preferenceRequest }, ['P0001']);
  for (const actor of [other, cashier, admin]) await deniedRpc(config, actor, 'bite_save_owner_professional_preferences', { p_property: property, p_changes: { sound: true }, p_expected: 1, p_request: randomUUID() });
  const flagWrite = await api(config, owner, `/rest/v1/bite_property_ui_preferences?property_id=eq.${property}`, { method: 'PATCH', body: { owner_workspace: 'professional' } });
  assert.equal(flagWrite.data?.code, '42501');
  assert.equal((await preferences(owner, property)).workspace, 'legacy');
  done('Preference persistence, exact replay, changed-payload rejection, stale revision and protected rollout flag');

  // P127: a real receptionist JWT cannot change GST, invoice numbering or
  // its own access by bypassing Owner navigation and calling the Data API.
  const financialState=async()=>({
    property:(await db.query('select tax_profile from public.bite_properties where id=$1',[property])).rows,
    series:(await db.query('select financial_year,prefix,next_number,last_number from public.bite_invoice_series where property_id=$1 order by financial_year',[property])).rows,
    member:(await db.query('select role,active from public.bite_property_members where property_id=$1 and user_id=$2',[property,reception.id])).rows,
    grants:(await db.query('select permissions from public.bite_property_staff_permissions where property_id=$1 and user_id=$2',[property,reception.id])).rows
  });
  const beforeBilling=await financialState();
  const billing={tax_profile:{reviewed:true,gstin:'',room_rate:0,food_rate:0,incidental_rate:0},prefix:'QA',next_number:900000,primary_account:'Synthetic denied account'};
  await deniedRpc(config,reception,'bite_property_command',{p_property:property,p_action:'billing_settings',p_payload:billing,p_request:randomUUID()});
  await deniedRpc(config,reception,'bite_save_owner_professional_preferences',{p_property:property,p_changes:{sound:true},p_expected:1,p_request:randomUUID()});
  await deniedRpc(config,reception,'bite_save_staff_access',{p_property:property,p_user:reception.id,p_email:null,p_role:'manager',p_active:true,p_permissions:['manage_modules','reporting']});
  await deniedRpc(config,other,'bite_property_command',{p_property:property,p_action:'billing_settings',p_payload:billing,p_request:randomUUID()});
  assert.deepEqual(await financialState(),beforeBilling,'denied direct requests must leave financial settings and permissions unchanged');
  done('P127 real receptionist JWT: direct GST/invoice setting and self-elevation RPCs denied, no settings/permission change; other owner denied');

  // P130: use the actual Owner Settings RPC rather than a direct fixture
  // membership update; retain the manager's original Auth session.
  const manager=await account('departing-manager');
  const staffAccess=(active,permissions)=>rpc(config,owner,'bite_save_staff_access',{p_property:property,p_user:manager.id,p_email:null,p_role:'manager',p_active:active,p_permissions:permissions});
  const assigned=await staffAccess(true,['stock_entry']);
  assert.equal(assigned.id,manager.id);
  assert.ok(assigned.permissions.includes('inventory'));
  const scopeDay=(await db.query("select (now() at time zone 'Asia/Kolkata')::date::text as day")).rows[0].day;
  const wsArgs={p_property:property,p_restaurant:restaurant,p_from:scopeDay,p_to:scopeDay,p_cash_day:scopeDay,p_attendance_day:scopeDay,p_month:scopeDay.slice(0,7)+'-01'};
  assert.equal((await rpc(config,manager,'owner_operations_workspace',wsArgs)).rights.inventory,true);
  const originalManagerToken=manager.token;
  const revoked=await staffAccess(false,[]);
  assert.equal(revoked.active,false);
  assert.equal(manager.token,originalManagerToken);
  assert.deepEqual((await db.query('select active from public.bite_property_members where property_id=$1 and user_id=$2',[property,manager.id])).rows,[{active:false}]);
  for(const table of ['restaurant_members','bite_cashier_outlet_grants']){
    assert.equal((await db.query('select count(*)::int n from public.'+table+' where restaurant_id=$1 and user_id=$2',[restaurant,manager.id])).rows[0].n,0);
  }
  await deniedRpc(config,manager,'owner_operations_workspace',wsArgs);
  const deniedName='Synthetic revoked manager stock';
  await deniedRpc(config,manager,'owner_operations_command',{p_property:property,p_restaurant:restaurant,p_action:'stock_save',p_payload:{name:deniedName,category:'Pantry',unit:'kg',min:'0',rate:'0',opening:'0',day:scopeDay},p_request:randomUUID()});
  assert.equal((await db.query('select count(*)::int n from public.restaurant_inventory_items where restaurant_id=$1 and name=$2',[restaurant,deniedName])).rows[0].n,0);
  assert.ok((await db.query("select count(*)::int n from public.bite_property_audit where property_id=$1 and actor_id=$2 and entity_id=$3 and action='staff_permissions_saved'",[property,owner.id,manager.id])).rows[0].n>=2);
  done('P130 actual Owner staff-access revoke removes outlet grants, same real manager JWT denies next read/write, audited and no stock mutation');


  const logoPath = `${property}/${randomUUID()}.png`;
  expectOK(await upload(owner, 'bite-property-logos', logoPath), 'Actual public logo upload');
  const logo = await download(null, 'bite-property-logos', logoPath, 'public');
  assert.ok(logo.ok);
  assert.deepEqual(logo.bytes, png);
  await savePreferences(owner, property, { logoPath }, 1);
  assert.equal((await preferences(owner, property)).preferences.logoPath, logoPath);
  expectDeniedFile(await upload(other, 'bite-property-logos', `${property}/${randomUUID()}.png`), 'Cross-property branding write');
  done('Real branding object bytes, public retrieval and property-scoped upload policy');

  const receiptPath = `${property}/${owner.id}/${randomUUID()}.png`;
  expectOK(await upload(owner, 'bite-owner-receipts', receiptPath), 'Actual private expense receipt upload');
  assert.deepEqual((await download(owner, 'bite-owner-receipts', receiptPath)).bytes, png);
  expectDeniedFile(await download(other, 'bite-owner-receipts', receiptPath), 'Other owner private expense receipt');
  expectDeniedFile(await download(null, 'bite-owner-receipts', receiptPath, 'public'), 'Public expense receipt');
  const today = (await db.query("select (now() at time zone 'Asia/Kolkata')::date::text as business_date")).rows[0].business_date;
  const expense = await rpc(config, owner, 'owner_operations_command', { p_property: property, p_restaurant: restaurant, p_action: 'expense_save', p_request: randomUUID(), p_payload: { title: 'Synthetic retained receipt', category: 'Other', workspace: 'hotel', day: today, amount: '25.00', initialMethod: 'unpaid', note: 'Synthetic isolated expense', receiptPath, receiptName: 'synthetic.png', receiptType: 'image/png' } });
  assert.equal((await db.query('select path from private.owner_expense_attachments where expense_id=$1', [expense.id])).rows[0].path, receiptPath);
  done('Real private expense bytes, canonical receipt attachment and cross-property/public denial');
  // Actual Auth/PostgREST integration for the new Owner correction commands.
  // This runs only on the isolated local stack and creates explicitly synthetic rows.
  const correctionDay=(await db.query("select (private.owner_ops_business_day(now())-1)::text d")).rows[0].d;
  const nextDate=(await db.query("select ($1::date+1)::text d",[correctionDay])).rows[0].d;
  const monthStart=correctionDay.slice(0,7)+'-01';
  const correctionArgs=(action,payload,request=randomUUID())=>({p_property:property,p_restaurant:restaurant,p_action:action,p_payload:payload,p_request:request});
  const operation=(actor,action,payload,request)=>rpc(config,actor,'owner_operations_command',correctionArgs(action,payload,request));
  const correctionWorkspace=(actor=owner)=>rpc(config,actor,'owner_operations_workspace',{p_property:property,p_restaurant:restaurant,p_from:monthStart,p_to:today,p_cash_day:correctionDay,p_attendance_day:today,p_month:monthStart});
  // P106/P110/P124: test the real RPCs on a separate completed historical
  // month in the synthetic property. No production records or bank claims.
  const accountingArgs=(from,to)=>({p_property:property,p_restaurant:restaurant,p_from:from,p_to:to});
  const accounting=(from,to,actor=owner)=>rpc(config,actor,'owner_accounting_review',accountingArgs(from,to));
  const groups=review=>Object.fromEntries(review.groups.map(row=>[row.classification,Number(row.amount_paise)]));
  const oldDay='2020-02-10',oldMonth='2020-02-01';
  const oldWsArgs={p_property:property,p_restaurant:restaurant,p_from:oldDay,p_to:oldDay,p_cash_day:oldDay,p_attendance_day:oldDay,p_month:oldMonth};
  const oldWs=()=>rpc(config,owner,'owner_operations_workspace',oldWsArgs);
  assert.equal((await oldWs()).accountingReviewVersion,1,'Only backend capability enables accounting review');
  for(const [kind,amount,method] of [['opening',500,'Cash'],['transfer_out',100,'Cash'],['transfer_in',100,'Bank Transfer']]){
    const request=randomUUID(),payload={kind,amount,method,entry_date:oldDay,category:'Synthetic review',description:'Synthetic accounting '+kind,account_note:'Synthetic account',verified:true};
    const posted=await propertyCommand(owner,property,'daybook_entry',payload,request);
    assert.deepEqual(await propertyCommand(owner,property,'daybook_entry',payload,request),posted);
  }
  const oldBefore=await oldWs(),classified=await accounting(oldDay,oldDay),oldAfter=await oldWs();
  const classifiedGroups=groups(classified);
  assert.equal(classifiedGroups.opening_balance,50000);
  assert.equal(classifiedGroups.transfer_out,10000);
  assert.equal(classifiedGroups.transfer_in,10000);
  assert.equal(classifiedGroups.recorded_billed_sale??0,0);
  assert.equal(classifiedGroups.customer_receipt??0,0);
  assert.equal(classified.record_count,3);
  assert.equal(classified.classified_count,3);
  assert.equal(classified.ledger_posted,false);
  assert.equal(classified.bank_reconciled,false);
  assert.equal(classified.profit_verified,false);
  assert.equal(classified.period_components.net_profit,null);
  assert.deepEqual(oldAfter.ledger,oldBefore.ledger);
  assert.equal(oldAfter.cashSnapshots[oldDay].sourceHash,oldBefore.cashSnapshots[oldDay].sourceHash);
  for(const actor of [other,reception,cashier,admin])await deniedRpc(config,actor,'owner_accounting_review',accountingArgs(oldDay,oldDay));
  await deniedRpc(config,owner,'owner_accounting_review',accountingArgs(oldDay,'2099-01-01'),['22023']);
  done('P106/P124 native accounting: opening and balanced transfer separate from receipts/sales, real role denial, no profit or bank claim, unchanged ledger/hash');

  const integrityArgs={p_property:property,p_restaurant:restaurant,p_month:oldMonth};
  const integrity=()=>rpc(config,owner,'owner_month_cash_integrity',integrityArgs);
  const beforeClose=await integrity();
  assert.equal(beforeClose.days,29);
  assert.equal(beforeClose.missing_days,29);
  assert.equal(beforeClose.month_lock_available,false);
  const oldCash=oldBefore.ledger.filter(x=>x.day===oldDay&&x.method==='cash'&&!x.depositApplied).reduce((n,x)=>n+(x.direction==='in'?1:x.direction==='out'?-1:0)*x.amountPaise,0);
  const closePayload={day:oldDay,opening:'0',countedPaise:oldCash,expectedPaise:oldCash,sourceHash:oldBefore.cashSnapshots[oldDay].sourceHash,reviewed:'on',note:'Synthetic native completed month'};
  const closeRequest=randomUUID(),closing=await operation(owner,'cash_close',closePayload,closeRequest);
  assert.deepEqual(await operation(owner,'cash_close',closePayload,closeRequest),closing);
  const closedReview=await integrity();
  assert.equal(closedReview.consistent_days,1);
  assert.equal(closedReview.changed_days,0);
  assert.equal(closedReview.rows.find(x=>x.day===oldDay).snapshot_matches,true);
  const closedSnapshot=(await db.query('select snapshot,source_hash from private.owner_cash_closings where id=$1',[closing.id])).rows[0];
  for(const actor of [other,reception,cashier,admin])await deniedRpc(config,actor,'owner_month_cash_integrity',integrityArgs);
  await operation(owner,'cash_reopen',{id:closing.id,reason:'Synthetic reviewed reopen'});
  assert.equal((await integrity()).reopened_days,1);
  assert.deepEqual((await db.query('select snapshot,source_hash from private.owner_cash_closings where id=$1',[closing.id])).rows[0],closedSnapshot);
  done('P110 native completed-month snapshot, exact replay, scope denial and audited reopen retain original snapshot/hash; no final month lock');

  // P111/P125: historical receipts are reference metadata, not live postings.
  const historyBase={entry_kind:'room',property_id:property,record_date:'2020-02-12',departure_date:'2020-02-13',customer_name:'Synthetic native history',guest_count:1,amount:100,received_amount:50,payment_method:'Cash'};
  const billDay=historyBase.record_date,receiptDay='2020-02-14';
  const historyBefore=await oldWs();
  expectOK(await api(config,owner,'/rest/v1/bite_owner_historical_entries',{method:'POST',body:{...historyBase,request_id:randomUUID(),room_number:'QA-HIST-91',received_date:receiptDay}}),'Native dated historical receipt');
  expectOK(await api(config,owner,'/rest/v1/bite_owner_historical_entries',{method:'POST',body:{...historyBase,request_id:randomUUID(),room_number:'QA-HIST-92',received_date:null}}),'Native undated historical reference');
  const serviceBasis=(await accounting(billDay,billDay)).monthly_preparation,receiptBasis=(await accounting(receiptDay,receiptDay)).monthly_preparation;
  assert.equal(serviceBasis.history_room_bills,2);
  assert.equal(serviceBasis.history_dated_receipts,0);
  assert.equal(serviceBasis.history_undated_receipts,1);
  assert.equal(receiptBasis.history_room_bills,0);
  assert.equal(receiptBasis.history_dated_receipts,1);
  assert.equal(receiptBasis.history_undated_receipts,0);
  assert.equal(serviceBasis.history_room_billed_paise,'20000');
  assert.equal(serviceBasis.history_dated_received_paise,'0');assert.equal(serviceBasis.history_undated_received_paise,'5000');
  assert.equal(receiptBasis.history_room_billed_paise,'0');
  assert.equal(receiptBasis.history_dated_received_paise,'5000');assert.equal(receiptBasis.history_undated_received_paise,'0');
  const historicalMonth=await accounting(oldMonth,'2020-02-29');
  assert.equal(historicalMonth.monthly_preparation.history_room_bills,2);
  assert.equal(historicalMonth.monthly_preparation.history_dated_receipts,1);
  assert.equal(historicalMonth.monthly_preparation.history_undated_receipts,1);
  assert.equal(historicalMonth.monthly_preparation.history_room_billed_paise,'20000');
  assert.equal(historicalMonth.monthly_preparation.history_dated_received_paise,'5000');
  assert.equal(historicalMonth.monthly_preparation.history_undated_received_paise,'5000');
  assert.equal(historicalMonth.monthly_preparation.historical_postings_verified,false);
  assert.equal(historicalMonth.monthly_preparation.final_close_available,false);
  assert.deepEqual((await oldWs()).ledger,historyBefore.ledger);
  done('P111/P125 native historical original service and receipt date scopes, unknown date retained, reference not posted or declared reconciled');

  const originalUnpaid=(await operation(owner,'expense_save',{title:'Synthetic mistaken unpaid expense',category:'Other',workspace:'restaurant',amount:'150.05',day:correctionDay,initialMethod:'unpaid'})).id;
  let correctionState=await correctionWorkspace();
  assert.equal(correctionState.expenseDeleteVersion,1);
  assert(correctionState.expenseDeleteIds.includes(originalUnpaid));
  assert(!correctionState.expenseDeleteIds.includes(expense.id),'Uploaded receipt prevents expense deletion');
  const originalUnpaidRow=correctionState.expenses.find(x=>x.id===originalUnpaid);
  const deletePayload={id:originalUnpaid,expectedUpdated:originalUnpaidRow.updatedAt,reviewed:'on',reason:'Synthetic incorrect unpaid expense'};
  for(const actor of [other,cashier,reception,admin])await deniedRpc(config,actor,'owner_operations_command',correctionArgs('expense_delete',deletePayload));
  await deniedRpc(config,owner,'owner_operations_command',correctionArgs('expense_delete',{...deletePayload,expectedUpdated:'2000-01-01T00:00:00Z'}),['22023']);
  const delRequest=randomUUID(),delResult=await operation(owner,'expense_delete',deletePayload,delRequest);
  assert.equal(delResult.deleted,true);assert.deepEqual(await operation(owner,'expense_delete',deletePayload,delRequest),delResult);
  assert(!(await correctionWorkspace()).expenses.some(x=>x.id===originalUnpaid));
  done('Native authenticated Owner unpaid-expense correction, receipt protection, other-role denial, stale and exact retry');

  // Use native REST inserts with the real Owner's JWT, not a fabricated Auth row.
  const manualRestaurant=expectOK(await api(config,owner,'/rest/v1/restaurant_cashbook_manual_entries',{method:'POST',headers:{Prefer:'return=representation'},body:{restaurant_id:restaurant,entry_date:correctionDay,direction:'out',category:'Other',amount:80.05,payment_method:'Cash',description:'Synthetic incorrect restaurant cashbook entry'}}),'Native manual cashbook creation')[0];
  // Hotel manual source fixture: only synthetic business row, actual correction via Auth API.
  const manualHotel=randomUUID();
  await db.query("insert into public.bite_daily_book_entries(id,property_id,entry_date,kind,category,description,amount,method,created_by) values($1,$2,$3,'income','Other','Synthetic incorrect hotel cashbook entry',90.05,'Cash',$4)",[manualHotel,property,correctionDay,owner.id]);
  for(const [source,sourceId,ledgerId] of [['restaurant',manualRestaurant.id,'cashbook:'+manualRestaurant.id],['hotel',manualHotel,'daybook:'+manualHotel]]){
    correctionState=await correctionWorkspace();let manual=correctionState.manualCorrectionRows.find(x=>x.ledgerId===ledgerId);assert(manual);
    const edit={id:sourceId,source,expectedVersion:manual.version,reviewed:'on',reason:'Synthetic reviewed manual correction',day:correctionDay,amount:'55.05',category:'Other',description:'Synthetic reviewed entry',method:'UPI',accountNote:''};
    for(const actor of [other,cashier])await deniedRpc(config,actor,'owner_operations_command',correctionArgs('manual_cashbook_edit',edit));
    await deniedRpc(config,owner,'owner_operations_command',correctionArgs('manual_cashbook_edit',{...edit,expectedVersion:'stale'}),['22023']);
    const editReq=randomUUID(),changed=await operation(owner,'manual_cashbook_edit',edit,editReq);assert.equal(changed.ledger_changed,true);assert.equal(changed.payment_changed,false);assert.deepEqual(await operation(owner,'manual_cashbook_edit',edit,editReq),changed);
    correctionState=await correctionWorkspace();manual=correctionState.manualCorrectionRows.find(x=>x.ledgerId===ledgerId);assert.equal(manual.amountPaise,5505);assert.equal(correctionState.ledger.find(x=>x.id===ledgerId).amountPaise,5505);
    const remove={id:sourceId,source,expectedVersion:manual.version,reviewed:'on',reason:'Synthetic duplicate manual entry'};
    const voidReq=randomUUID(),removed=await operation(owner,'manual_cashbook_delete',remove,voidReq);assert.equal(removed.payment_changed,false);assert.deepEqual(await operation(owner,'manual_cashbook_delete',remove,voidReq),removed);
    assert(!(await correctionWorkspace()).ledger.some(x=>x.id===ledgerId));
  }
  done('Native authenticated manual hotel and restaurant cashbook edit/delete with canonical ledger readback and tenant denial');

  // Manual historical reference only: original request and revision retained.
  for(const kind of ['room','pos']){
    const originalRequest=randomUUID();
    const payload=kind==='room'?{request_id:originalRequest,entry_kind:'room',property_id:property,record_date:correctionDay,departure_date:nextDate,customer_name:'Synthetic incorrect historical guest',room_number:'QA-REF-980',guest_count:1,amount:1200,received_amount:0}:{request_id:originalRequest,entry_kind:'pos',restaurant_id:restaurant,record_date:correctionDay,customer_name:'Synthetic incorrect historical POS',visit_type:'takeaway',items:[{name:'Synthetic Tea',quantity:1,unit_price:50}],amount:50,received_amount:0};
    const row=expectOK(await api(config,owner,'/rest/v1/bite_owner_historical_entries',{method:'POST',headers:{Prefer:'return=representation'},body:payload}),'Native historical reference creation')[0];
    const request={p_kind:kind,p_scope:kind==='room'?property:restaurant,p_id:row.id,p_request:randomUUID(),p_action:'edit',p_expected_revision:0,p_reason:'Synthetic reviewed reference correction',p_changes:{customer_name:'Synthetic corrected reference',customer_phone:'',notes:'Synthetic corrected note'},p_confirm:true};
    for(const actor of [other,cashier,reception])await deniedRpc(config,actor,'bite_historical_reference_correction',request);
    const direct=await api(config,owner,`/rest/v1/bite_owner_historical_entries?id=eq.${row.id}`,{method:'PATCH',body:{amount:0}});
    assert.equal(direct.ok,false,'Raw historical amount UPDATE must remain forbidden');
    const edit=await rpc(config,owner,'bite_historical_reference_correction',request);assert.equal(edit.revision,1);assert.equal(edit.reference_only,true);
    assert.equal((await rpc(config,owner,'bite_historical_reference_correction',request)).replayed,true);
    const active=(await getRows(owner,`bite_owner_historical_entries?id=eq.${row.id}&select=id,customer_name,amount,correction_revision`))[0];
    assert.equal(active.customer_name,'Synthetic corrected reference');assert.equal(Number(active.amount),payload.amount);
    const remove={...request,p_request:randomUUID(),p_action:'void',p_expected_revision:1,p_changes:{}};
    assert.equal((await rpc(config,owner,'bite_historical_reference_correction',remove)).action,'void');
    assert.deepEqual(await getRows(owner,`bite_owner_historical_entries?id=eq.${row.id}&select=id`),[]);
    assert.equal((await rpc(config,owner,'bite_historical_reference_correction',remove)).replayed,true);
    const replay=await api(config,owner,'/rest/v1/bite_owner_historical_entries',{method:'POST',body:payload});
    assert.equal(replay.ok,false,'Voided original request must not be inserted again');
    assert.equal((await db.query("select count(*)::int n from private.owner_history_reference_corrections where record_id=$1",[row.id])).rows[0].n,2);
  }
  done('Native authenticated historical room/POS edit/void, raw UPDATE denial, original tombstone and actual row visibility');

  for(const department of ['hotel','restaurant']){
    const paidBill=(await operation(owner,'expense_save',{title:'Synthetic incorrect payment '+department,category:'Other',workspace:department,day:correctionDay,amount:'200',initialMethod:'unpaid'})).id;
    const old=(await operation(owner,'expense_payment',{id:paidBill,day:correctionDay,amount:'50',method:'cash',reference:'Synthetic incorrectly recorded payment'})).paymentId;
    correctionState=await correctionWorkspace();let payment=correctionState.expensePaymentCorrectionRows.find(x=>x.id===old);assert(payment);
    const edit={id:paidBill,paymentId:old,correctionKind:'edit',expectedVersion:payment.version,reviewed:'on',mistakenRecord:'on',reason:'Synthetic correction of wrong payment record',day:correctionDay,amount:'30.05',method:'bank',reference:'Synthetic correct payment'};
    for(const actor of [other,cashier,reception,admin])await deniedRpc(config,actor,'owner_operations_command',correctionArgs('expense_payment_correct',edit));
    await deniedRpc(config,owner,'owner_operations_command',correctionArgs('expense_payment_correct',{...edit,mistakenRecord:'off'}),['22023']);
    const request=randomUUID(),corrected=await operation(owner,'expense_payment_correct',edit,request);assert.equal(corrected.original_retained,true);assert.equal(corrected.payment_changed,false);assert.deepEqual(await operation(owner,'expense_payment_correct',edit,request),corrected);
    correctionState=await correctionWorkspace();payment=correctionState.expensePaymentCorrectionRows.find(x=>x.id===corrected.replacementPaymentId);assert.equal(payment.amountPaise,3005);
    const remove={id:paidBill,paymentId:payment.id,correctionKind:'void',expectedVersion:payment.version,reviewed:'on',mistakenRecord:'on',reason:'Synthetic correction of mistaken payment'};
    const voidRequest=randomUUID(),voided=await operation(owner,'expense_payment_correct',remove,voidRequest);assert.equal(voided.replacementPaymentId,null);assert.deepEqual(await operation(owner,'expense_payment_correct',remove,voidRequest),voided);
    assert.equal((await correctionWorkspace()).expenses.find(x=>x.id===paidBill).payments.length,0);
    assert.equal((await db.query('select count(*)::int n from private.owner_expense_payment_corrections where bill_id=$1',[paidBill])).rows[0].n,2);
  }
  const privateAccess=(await db.query("select has_table_privilege('authenticated','private.owner_expense_payment_corrections','SELECT') paid,has_table_privilege('authenticated','private.owner_history_reference_corrections','SELECT') history")).rows[0];
  assert.deepEqual(privateAccess,{paid:false,history:false});
  done('Native authenticated mistaken payment edit/void for both expense source tables with original archive and private ACLs');


  const ticket = await rpc(config, owner, 'bite_create_owner_support_ticket', { p_property: property, p_restaurant: restaurant, p_category: 'Technical', p_subject: 'Synthetic support screenshot', p_message: 'Synthetic issue used only for the isolated gate', p_request: randomUUID() });
  const attachmentId = randomUUID();
  const supportPath = `${ticket.id}/${attachmentId}.png`;
  expectOK(await upload(owner, 'bite-support-screenshots', supportPath), 'Actual private support screenshot upload');
  const attachArgs = { p_ticket: ticket.id, p_object_path: supportPath, p_filename: 'synthetic.png', p_mime_type: 'image/png', p_size: png.length, p_request: attachmentId };
  assert.equal((await rpc(config, owner, 'bite_attach_owner_support_screenshot', attachArgs)).replayed, false);
  assert.equal((await rpc(config, owner, 'bite_attach_owner_support_screenshot', attachArgs)).replayed, true);
  await deniedRpc(config, other, 'bite_attach_owner_support_screenshot', attachArgs);
  assert.deepEqual((await download(owner, 'bite-support-screenshots', supportPath)).bytes, png);
  assert.deepEqual((await download(admin, 'bite-support-screenshots', supportPath)).bytes, png);
  expectDeniedFile(await download(other, 'bite-support-screenshots', supportPath), 'Other owner support screenshot');
  expectDeniedFile(await download(cashier, 'bite-support-screenshots', supportPath), 'Cashier support screenshot');
  expectDeniedFile(await download(null, 'bite-support-screenshots', supportPath, 'public'), 'Public support screenshot');
  done('Real support screenshot metadata, replay and Owner/Admin-only private byte access');

  const menuArgs = payload => ({ p_restaurant_id: restaurant, p_property_id: property, p_request_id: randomUUID(), p_payload: payload });
  const menuPayload = { name: 'Synthetic paneer', category_name: 'Synthetic mains', dietary_type: 'veg', available: true, channels: { pos: true, online: true, qr: true, room: true }, variants: [{ id: randomUUID(), name: 'Regular', price: '100.05' }, { id: randomUUID(), name: 'Family', price: '200.05' }], addon_ids: [] };
  const menuRequest = menuArgs(menuPayload);
  const menu = await rpc(config, owner, 'bite_owner_menu_save_v1', menuRequest);
  assert.deepEqual(await rpc(config, owner, 'bite_owner_menu_save_v1', menuRequest), menu);
  const item = (await getRows(owner, `menu_items?id=eq.${menu.id}&select=id,owner_variant_group_id`))[0];
  const variants = await getRows(owner, `menu_option_choices?option_group_id=eq.${item.owner_variant_group_id}&select=id,name,price_delta&order=price_delta`);
  assert.equal(variants.length, 2);
  const tea = await rpc(config, owner, 'bite_owner_menu_save_v1', menuArgs({ ...menuPayload, name: 'Synthetic room tea', channels: { pos: true, online: false, qr: false, room: true }, variants: [{ id: randomUUID(), name: 'Cup', price: '20.00' }] }));
  restaurantRow = (await getRows(admin, `restaurants?id=eq.${restaurant}&select=updated_at`))[0];
  await rpc(config, admin, 'bite_super_admin_review_v1', { p_restaurant_id: restaurant, p_action: 'publish', p_note: 'Synthetic local publication', p_expected_updated_at: restaurantRow.updated_at });
  const publicMenu = await rpc(config, null, 'bite_public_menu_v1', { p_restaurant_id: restaurant, p_channel: 'qr' });
  assert.ok(JSON.stringify(publicMenu).includes(menu.id));
  assert.ok(!JSON.stringify(publicMenu).includes(tea.id));
  await deniedRpc(config, cashier, 'bite_owner_menu_save_v1', menuArgs(menuPayload));
  await deniedRpc(config, other, 'bite_owner_menu_save_v1', menuArgs(menuPayload));
  done('Actual menu/variant creation and replay, private POS/room channel separation and denied staff writes');

  const lines = [{ menu_item_id: menu.id, quantity: 2, option_choice_ids: [variants[0].id], note: 'Synthetic note' }];
  const quoteArgs = { p_restaurant_id: restaurant, p_property_id: property, p_lines: lines, p_service: 'takeaway' };
  const quote = await rpc(config, owner, 'bite_owner_pos_quote_v1', quoteArgs);
  assert.equal(Number(quote.food_subtotal), 200.10);
  const issueId = randomUUID();
  const issue = { p_restaurant_id: restaurant, p_property_id: property, p_request_id: issueId, p_payload: { order_code: `QA-${issueId}`, service: 'takeaway', guest: 'Synthetic customer', lines, quote_token: quote.quote_token, discount_amount: '10.10', discount_reason: 'Synthetic owner-reviewed discount', tenders: [{ method: 'Cash', amount: '90.00', date: today }, { method: 'UPI', amount: '100.00', date: today, reference: 'synthetic-no-provider' }] } };
  const [first, retry] = await Promise.all([rpc(config, owner, 'bite_owner_pos_issue_v1', issue), rpc(config, owner, 'bite_owner_pos_issue_v1', issue)]);
  assert.deepEqual(first, retry);
  assert.equal(Number(first.total), 190);
  assert.equal(Number(first.paid), 190);
  assert.equal((await db.query('select count(*)::int n from public.orders where order_code=$1', [issue.p_payload.order_code])).rows[0].n, 1);
  const payments = (await db.query('select count(*)::int n,sum(amount)::numeric amount from public.restaurant_order_payments where order_id=$1', [first.order_id])).rows[0];
  assert.equal(payments.n, 2);
  assert.equal(Number(payments.amount), 190);
  assert.deepEqual((await db.query('select channel,delivery_type,status from public.orders where id=$1', [first.order_id])).rows[0], { channel: 'POS - Takeaway', delivery_type: 'pickup', status: 'Completed' });
  const dineQuote = await rpc(config, owner, 'bite_owner_pos_quote_v1', { ...quoteArgs, p_service: 'dine-in' });
  const dineId = randomUUID();
  const dine = await rpc(config, owner, 'bite_owner_pos_issue_v1', { ...issue, p_request_id: dineId, p_payload: { ...issue.p_payload, order_code: `QA-DINE-${dineId}`, service: 'dine-in', guest_count: 2, quote_token: dineQuote.quote_token } });
  assert.deepEqual((await db.query('select channel,delivery_type,status from public.orders where id=$1', [dine.order_id])).rows[0], { channel: 'POS - Dine-in', delivery_type: 'pickup', status: 'Completed' });
  assert.deepEqual((await db.query('select service_type,guest_count from public.bite_pos_bill_service where order_id=$1', [dine.order_id])).rows[0], { service_type: 'dine_in', guest_count: 2 });
  assert.equal((await db.query('select count(*)::int n from public.restaurant_delivery_handoffs where order_id=any($1::uuid[])', [[first.order_id, dine.order_id]])).rows[0].n, 0);
  done('Actual takeaway and dine-in POS preserve service details and complete without courier handoff or OTP');
  // Actual authenticated HTTP refund recording on two synthetic completed sales.
  // No gateway calls or real money: the isolated stack has no provider secrets or egress.
  const refundCall=(actor,action,payload,request=randomUUID())=>rpc(config,actor,'bite_owner_refund_v1',{p_restaurant_id:restaurant,p_property_id:property,p_request_id:request,p_action:action,p_payload:payload});
  const refundArgs=(action,payload,request=randomUUID())=>({p_restaurant_id:restaurant,p_property_id:property,p_request_id:request,p_action:action,p_payload:payload});
  for(const [orderId,returnAmount] of [[first.order_id,'25.50'],[dine.order_id,'190.00']]){
    const orderSnapshot=async()=>(await db.query('select amount,status from public.orders where id=$1',[orderId])).rows[0];
    const tenderSnapshot=async()=>(await db.query('select count(*)::int n,sum(amount)::numeric amount from public.restaurant_order_payments where order_id=$1',[orderId])).rows[0];
    const original=await orderSnapshot(),tenders=await tenderSnapshot();
    assert.equal(original.status,'Completed');
    assert.equal(tenders.n,2);assert.equal(Number(tenders.amount),190);
    const requestPayload={order_id:orderId,amount:returnAmount,reason:'Synthetic reviewed customer return'};
    const requestId=randomUUID(),requested=await refundCall(owner,'request',requestPayload,requestId);
    assert.deepEqual(await refundCall(owner,'request',requestPayload,requestId),requested);
    await deniedRpc(config,other,'bite_owner_refund_v1',refundArgs('request',requestPayload));
    const approve={id:requested.id,method:'Cash',date:today,money_returned:'yes',note:'Synthetic demo return evidence'};
    await deniedRpc(config,owner,'bite_owner_refund_v1',refundArgs('approve',{...approve,money_returned:'no'}),['P0001']);
    await deniedRpc(config,cashier,'bite_owner_refund_v1',refundArgs('approve',approve));
    const decisionId=randomUUID(),returned=await refundCall(owner,'approve',approve,decisionId);
    assert.ok(returned.refund_id);assert.deepEqual(await refundCall(owner,'approve',approve,decisionId),returned);
    assert.deepEqual(await orderSnapshot(),original);
    assert.deepEqual(await tenderSnapshot(),tenders);
    const refunds=(await db.query('select count(*)::int n,sum(refund_amount)::numeric returned,sum(cancelled_sale_amount)::numeric cancelled from public.restaurant_order_refunds where order_id=$1',[orderId])).rows[0];
    assert.equal(refunds.n,1);assert.equal(Number(refunds.returned),Number(returnAmount));assert.equal(Number(refunds.cancelled),Number(returnAmount));
    await deniedRpc(config,owner,'bite_owner_refund_v1',refundArgs('request',{...requestPayload,amount:(Number(tenders.amount)-Number(returnAmount)+0.01).toFixed(2)}),['P0001']);
  }
  done('Native completed POS partial/full actual-return recording preserves issued bill and original tenders, bounded totals, owner-only approval and exact retry');

  // Native hotel reservation/cancellation and settled guest registration correction.
  const hotelGuest=(await propertyCommand(owner,property,'guest_save',{full_name:'Synthetic Booking Guest',phone:'9000000012',address:'Synthetic permanent address',country:'India'})).id;
  const room=(await propertyCommand(owner,property,'room_save',{number:'QA-BOOKING-71',room_type:'Synthetic room',floor:'1',nightly_rate:1000,adults:2,children:1})).id;
  // P007: the same real room code in separate synthetic tenants must remain
  // distinct, including direct known-ID reads and the Professional workspace.
  const otherRoom=(await propertyCommand(other,otherProperty,'room_save',{number:'QA-BOOKING-71',room_type:'Other synthetic room',floor:'2',nightly_rate:1735,adults:2,children:1})).id;
  assert.notEqual(room,otherRoom);
  const scopedRoomRows=actor=>getRows(actor,'bite_rooms?number=eq.QA-BOOKING-71&select=id,property_id,number');
  assert.deepEqual(await scopedRoomRows(owner),[{id:room,property_id:property,number:'QA-BOOKING-71'}]);
  assert.deepEqual(await scopedRoomRows(other),[{id:otherRoom,property_id:otherProperty,number:'QA-BOOKING-71'}]);
  assert.deepEqual(await getRows(owner,`bite_rooms?id=eq.${otherRoom}&select=id`),[]);
  assert.deepEqual(await getRows(other,`bite_rooms?id=eq.${room}&select=id`),[]);
  for(const [actor,own,foreign,ownRoom,foreignRoom] of [[owner,property,otherProperty,room,otherRoom],[other,otherProperty,property,otherRoom,room]]){
    const workspace=await rpc(config,actor,'bite_owner_pro_hotel_workspace',{p_property:own});
    assert.ok(workspace.rooms.some(x=>x.id===ownRoom&&x.number==='QA-BOOKING-71'));
    assert.ok(!workspace.rooms.some(x=>x.id===foreignRoom));
    await deniedRpc(config,actor,'bite_owner_pro_hotel_workspace',{p_property:foreign});
  }
  const adjacentRoom=(await propertyCommand(owner,property,'room_save',{number:'QA-BOOKING-72',room_type:'Synthetic room',floor:'1',nightly_rate:1000,adults:2,children:1})).id;
  // P031: preserve a completed front while the back upload is interrupted.
  // The missing back bytes model an interrupted client upload, not a device test.
  const hotelDocumentIds=[];let pendingBack;
  for(const side of ['front','back']){
    const docId=randomUUID(),args={p_property:property,p_guest:hotelGuest,p_document:docId};
    const beginArgs={...args,p_action:'begin',p_details:{kind:'masked_id',mime_type:'image/png',byte_size:png.length,redacted_confirmed:true}};
    const started=await rpc(config,owner,'bite_guest_document_command',beginArgs);
    hotelDocumentIds.push(docId);
    if(side==='back'){
      pendingBack={args,beginArgs,started};
      await deniedRpc(config,owner,'bite_guest_document_command',{...args,p_action:'finish'},['22023']);
      continue;
    }
    expectOK(await upload(owner,'bite-guest-documents',started.object_path),'Synthetic booking front ID bytes');
    const finished=await rpc(config,owner,'bite_guest_document_command',{...args,p_action:'finish'});
    assert.equal(finished.status,'ready');
  }
  const reservationDates=(await db.query("select ((now() at time zone 'Asia/Kolkata')::date+1)::text arrival,((now() at time zone 'Asia/Kolkata')::date+2)::text departure")).rows[0];
  const guestSnapshot={full_name:'Synthetic Booking Guest',phone:'9000000012',country:'India',address:'Synthetic permanent address',email:'',id_type:'Masked ID',id_last4:'1234'};
  const registration={flow_version:3,male:1,female:0,children:0,arrived_from:'Synthetic origin',next_destination:'Synthetic destination',transport:'Other',id_front:hotelDocumentIds[0],id_back:hotelDocumentIds[1],guest_snapshot:guestSnapshot,additional_ids:[]};
  const bookSpec={mode:'reserve',...reservationDates,arrival_time:'12:00',departure_time:'11:00',rooms:[room,adjacentRoom].map(room_id=>({room_id,nightly_rate:1000,adults:1,children:0}))};
  const bookQuoteArgs={p_property:property,p_payload:bookSpec};
  await deniedRpc(config,other,'bite_owner_pro_hotel_quote',bookQuoteArgs);
  await deniedRpc(config,owner,'bite_owner_pro_hotel_quote',{p_property:property,p_payload:{...bookSpec,rooms:[{...bookSpec.rooms[0],room_id:otherRoom}]}},['P0001']);
  await deniedRpc(config,other,'bite_owner_pro_hotel_quote',{p_property:otherProperty,p_payload:{...bookSpec,rooms:[{...bookSpec.rooms[0],room_id:room}]}},['P0001']);
  done('P007 native same room code isolated across real Auth tenants: direct number/known-ID reads, workspace and forged room quote denial');
  const bookQuote=await rpc(config,owner,'bite_owner_pro_hotel_quote',bookQuoteArgs);
  const hotelArgs=(action,payload,request=randomUUID())=>({p_property:property,p_action:action,p_payload:payload,p_request:request});
  const hotelCmd=(actor,action,payload,request)=>rpc(config,actor,'bite_owner_pro_hotel_command',hotelArgs(action,payload,request));
  const bookPayload={quote:bookSpec,quote_hash:bookQuote.hash,guest_id:hotelGuest,advance:{amount:400,method:'Cash'}};
  const beforeAdvance=groups(await accounting(correctionDay,today));
  const bookingRequest=randomUUID(),booking=await hotelCmd(owner,'book',bookPayload,bookingRequest);assert.deepEqual(await hotelCmd(owner,'book',bookPayload,bookingRequest),booking);
  assert.ok(booking.group_id);assert.deepEqual(booking.stays.map(x=>x.room_id),[room,adjacentRoom]);
  await deniedRpc(config,owner,'bite_owner_pro_hotel_quote',bookQuoteArgs,['P0001']);
  const bookingLedger=(await db.query(
    "select count(*)::int n,sum(amount_paise)::int paise from private.owner_ops_ledger($1,$2::date-1,$2::date) where source='hotel' and kind='collection' and ref=any($3::text[])",
    [property,today,booking.stays.map(x=>x.folio_id)]
  )).rows[0];
  assert.deepEqual(bookingLedger,{n:1,paise:40000});
  done('Native two-room reservation blocks overlap and writes exactly one confirmed cashbook advance after replay');
  const afterAdvance=groups(await accounting(correctionDay,today));
  assert.equal((afterAdvance.guest_advance_received??0)-(beforeAdvance.guest_advance_received??0),40000);
  assert.equal(afterAdvance.recorded_billed_sale??0,beforeAdvance.recorded_billed_sale??0);
  assert.equal(afterAdvance.customer_receipt??0,beforeAdvance.customer_receipt??0);
  done('P105 native reservation advance after replay separately classified, no premature billed sale or ordinary customer receipt; final application separate');
  const booked=booking.stays[0],hotelWorkspace=()=>rpc(config,owner,'bite_owner_pro_hotel_workspace',{p_property:property});
  const initialHotel=await hotelWorkspace(),bookedVersion=initialHotel.stays.find(x=>x.id===booked.id).owner_pro_version;
  const cancelPayload={id:booked.id,expected_version:bookedVersion,status:'cancelled',retain:100,method:'Cash',reason:'Synthetic reviewed reservation cancellation',refund_recorded:true};
  await deniedRpc(config,other,'bite_owner_pro_hotel_command',hotelArgs('cancel',cancelPayload));
  const cancellationRequest=randomUUID(),cancelled=await hotelCmd(owner,'cancel',cancelPayload,cancellationRequest);assert.ok(cancelled.invoice?.number);assert.deepEqual(await hotelCmd(owner,'cancel',cancelPayload,cancellationRequest),cancelled);
  const settled=await hotelWorkspace(),settledFolio=settled.folios.find(x=>x.id===booked.folio_id),settledStay=settled.stays.find(x=>x.id===booked.id);
  assert.equal(settledStay.status,'cancelled');assert.equal(Number(settledFolio.totals.balance),0);assert.equal(Number(settledFolio.totals.charges),100);assert.equal(settled.refund_links.filter(x=>x.folio_id===booked.folio_id).reduce((sum,x)=>sum+Number(x.amount),0),300);
  const arrivalSpec={...bookSpec,arrival:today,departure:reservationDates.arrival,rooms:[{room_id:room,nightly_rate:1000,adults:1,children:0}]};
  const arrivalQuote=await rpc(config,owner,'bite_owner_pro_hotel_quote',{p_property:property,p_payload:arrivalSpec});
  const arrivalBooking=await hotelCmd(owner,'book',{guest_id:hotelGuest,quote:arrivalSpec,quote_hash:arrivalQuote.hash});
  const arrivalStay=arrivalBooking.stays[0];
  const arrivalVersion=(await hotelWorkspace()).stays.find(x=>x.id===arrivalStay.id).owner_pro_version;
  const checkinSpec={...arrivalSpec,mode:'checkin',stay_id:arrivalStay.id};
  const checkinQuote=await rpc(config,owner,'bite_owner_pro_hotel_quote',{p_property:property,p_payload:checkinSpec});
  const arrivalPayload={guest_id:hotelGuest,quote:checkinSpec,quote_hash:checkinQuote.hash,expected_version:arrivalVersion,registration:{...registration,transport:'Car',vehicle_number:''},
    advance:{amount:75,method:'Bank Transfer',account_note:'Synthetic Receiver',reference:'',verified:false},
    security:{amount:30,method:'Bank Transfer',account_note:'Synthetic Receiver',reference:'',verified:false}};
  const p031StaySnapshot=async()=>({
    stay:(await db.query("select id,status,registration,owner_pro_version from public.bite_stays where id=$1",[arrivalStay.id])).rows[0],
    guestStayCount:(await db.query("select count(*)::int n from public.bite_stays where property_id=$1 and guest_id=$2",[property,hotelGuest])).rows[0].n,
    folios:(await db.query("select id,status,invoice_number,invoice_snapshot from public.bite_folios where stay_id=$1 order by id",[arrivalStay.id])).rows,
    entries:(await db.query("select id,kind,status,amount,account_note from public.bite_folio_entries where folio_id=$1 order by id",[arrivalStay.folio_id])).rows
  });
  const p031FrontSnapshot=async()=> (await db.query("select id,property_id,guest_id,status,object_path,completed_at from public.bite_guest_documents where id=$1",[hotelDocumentIds[0]])).rows[0];
  const p031DocumentList=()=>rpc(config,owner,'bite_guest_document_list',{p_property:property,p_guest:hotelGuest});
  const p031Audit=async()=> (await db.query("select entity_id,count(*)::int n from public.bite_property_audit where action='guest_document_complete' and entity_id=any($1::uuid[]) group by entity_id order by entity_id",[hotelDocumentIds])).rows;
  const p031Before=await p031StaySnapshot(),p031Front=await p031FrontSnapshot();
  assert.equal(p031Before.stay.status,'reserved');assert.equal(p031Front.status,'ready');
  let p031Docs=await p031DocumentList();
  assert.equal(p031Docs.find(x=>x.id===hotelDocumentIds[1]).status,'pending');
  assert.deepEqual(await p031Audit(),[{entity_id:hotelDocumentIds[0],n:1}]);
  await deniedRpc(config,owner,'bite_owner_pro_hotel_command',hotelArgs('book',{...arrivalPayload,registration:{...registration,id_back:null}}),['P0001']);
  await deniedRpc(config,owner,'bite_owner_pro_hotel_command',hotelArgs('book',arrivalPayload),['P0001']);
  assert.deepEqual(await p031StaySnapshot(),p031Before,'No partial stay, duplicate folio or new receipt while back is pending');
  assert.deepEqual(await p031FrontSnapshot(),p031Front,'The completed front must remain untouched');
  assert.deepEqual(await rpc(config,owner,'bite_guest_document_command',pendingBack.beginArgs),pendingBack.started);
  expectOK(await upload(owner,'bite-guest-documents',pendingBack.started.object_path),'Synthetic back ID retry bytes');
  const p031Finished=await rpc(config,owner,'bite_guest_document_command',{...pendingBack.args,p_action:'finish'});
  assert.equal(p031Finished.status,'ready');
  assert.deepEqual(await rpc(config,owner,'bite_guest_document_command',{...pendingBack.args,p_action:'finish'}),p031Finished);
  p031Docs=await p031DocumentList();
  for(const id of hotelDocumentIds)assert.equal(p031Docs.find(x=>x.id===id).status,'ready');
  assert.deepEqual(await p031FrontSnapshot(),p031Front);
  assert.equal((await p031Audit()).length,2);assert.ok((await p031Audit()).every(x=>x.n===1));
  assert.deepEqual(await p031StaySnapshot(),p031Before,'Completing the back copy alone cannot post money or check in');
  done('P031 native interrupted back copy retains original private front, blocks partial check-in, retries same ID and audits completion once');
  assert.equal((await hotelWorkspace()).named_checkin_receipts,true);
  // P037: drop the first successful HTTP response and recover from the
  // current authorized workspace / original request. Check register and
  // receipt identity before and after replay, not just equal JSON responses.
  const arrivalRequest=randomUUID();
  await hotelCmd(owner,'book',arrivalPayload,arrivalRequest);
  const arrivalCommitSnapshot=async()=>({
    stay:(await db.query("select id,register_number,checked_in_at,status from public.bite_stays where id=$1",[arrivalStay.id])).rows[0],
    entries:(await db.query("select id,kind,status,amount,account_note from public.bite_folio_entries where folio_id=$1 order by id",[arrivalStay.folio_id])).rows,
    journal:(await db.query("select request_id,created_by,result from public.bite_property_commands where property_id=$1 and request_id=$2",[property,arrivalRequest])).rows,
    events:(await db.query("select request_id,actor_id,kind,after_state from public.bite_owner_pro_hotel_events where property_id=$1 and request_id=$2",[property,arrivalRequest])).rows
  });
  const arrivalBeforeReplay=await arrivalCommitSnapshot();
  assert.ok(Number(arrivalBeforeReplay.stay.register_number)>0);
  assert.equal(arrivalBeforeReplay.stay.status,'in_house');
  assert.equal(arrivalBeforeReplay.journal.length,1);assert.equal(arrivalBeforeReplay.events.length,1);
  const recoveryWorkspace=await hotelWorkspace();
  const recoveryEvents=recoveryWorkspace.owner_events.filter(x=>x.property_id===property&&x.actor_id===owner.id&&x.request_id===arrivalRequest&&x.kind==='book');
  assert.equal(recoveryEvents.length,1);
  assert.equal(recoveryEvents[0].after_state.confirmed,true);
  assert.ok(recoveryWorkspace.stays.some(x=>x.id===arrivalStay.id&&x.property_id===property));
  const checkedIn=await hotelCmd(owner,'book',arrivalPayload,arrivalRequest);
  assert.deepEqual(checkedIn,recoveryEvents[0].after_state);
  assert.deepEqual(await arrivalCommitSnapshot(),arrivalBeforeReplay);
  done('P037 native lost-response recovery uses the original event and same stay/register/receipt/journal on exact replay');
  const named=(await db.query("select id,kind,account_note,status,amount::int as amount from public.bite_folio_entries where folio_id=$1 and kind in ('payment','deposit_hold') order by kind",[arrivalStay.folio_id])).rows;
  assert.deepEqual(named.map(({id,...receipt})=>receipt),[{kind:'deposit_hold',account_note:'Synthetic Receiver',status:'pending',amount:30},{kind:'payment',account_note:'Synthetic Receiver',status:'pending',amount:75}]);
  done('Car without plate and two distinct named pending receipts survive a check-in retry');

  // Real PostgREST path used by Monthly online payments. Exercise the actual
  // report aggregation module with the same query parameters and exact count,
  // using only these already-created disposable native check-in receipts.
  const reportMonths=(await db.query(
    "select distinct to_char((created_at at time zone 'Asia/Kolkata')-interval '11 hours','YYYY-MM') as month from public.bite_folio_entries where id=any($1::uuid[])",
    [named.map(x=>x.id)]
  )).rows.map(x=>x.month);
  assert.equal(reportMonths.length,1,'Fixture receipts belong to one business month');
  const reportMonth=reportMonths[0];
  const receivingReport=actor=>monthReview.onlineHotelReceipts({
    propertyId:property,month:reportMonth,isCurrent:()=>true,
    client:{from(table){
      assert.equal(table,'bite_folio_entries');
      const params=new URLSearchParams();
      const query={
        select(columns,options){assert.equal(options?.count,'exact');params.set('select',columns);return this;},
        eq(column,value){params.append(column,'eq.'+value);return this;},
        in(column,values){params.append(column,'in.('+values.map(v=>'"'+v+'"').join(',')+')');return this;},
        gte(column,value){params.append(column,'gte.'+value);return this;},
        lt(column,value){params.append(column,'lt.'+value);return this;},
        order(column){params.set('order',column+'.asc');return this;},
        async range(start,end){
          const response=await api(config,actor,'/rest/v1/'+table+'?'+params.toString(),{
            headers:{prefer:'count=exact','range-unit':'items',range:start+'-'+end}
          });
          if(!response.ok)return {data:null,count:null,error:Object.assign(new Error('Receipt query denied'),{status:response.status})};
          const total=/\/(\d+)$/.exec(response.headers.get('content-range')||'');
          return {data:response.data,count:total?Number(total[1]):null,error:null};
        }
      };
      return query;
    }}
  });
  const namedReport=async()=> (await receivingReport(owner)).find(row=>row.label==='Synthetic Receiver');
  assert.deepEqual(await namedReport(),{label:'Synthetic Receiver',received:0,pending:7500,deposit:0,pendingDeposit:3000});
  assert.deepEqual(await receivingReport(other),[],'Other tenant cannot read receipt amounts or account names through the actual report');
  const anonymousReport=await receivingReport(null).catch(error=>{
    assert.ok([401,403].includes(error.status),'Only an authorization error may substitute for an empty anonymous report');return [];
  });
  assert.deepEqual(anonymousReport,[],'Anonymous caller cannot read receipt report');
  done('Named monthly report real authenticated PostgREST: exact pending money and deposit, foreign tenant and anonymous access denied');

  await propertyCommand(owner,property,'payment_void',{folio_id:arrivalStay.folio_id,id:named[0].id,description:'Synthetic deposit never received'});
  await propertyCommand(owner,property,'payment_confirm',{folio_id:arrivalStay.folio_id,id:named[1].id,reference:'fixture-bank-receipt',description:'Synthetic matching receipt'});
  const reconciled=(await db.query("select kind,status,account_note from public.bite_folio_entries where id=any($1::uuid[]) order by kind",[named.map(x=>x.id)])).rows;
  assert.deepEqual(reconciled,[{kind:'deposit_hold',status:'void',account_note:'Synthetic Receiver'},{kind:'payment',status:'confirmed',account_note:'Synthetic Receiver'}]);
  done('Named receipt survives subsequent verification; an unreceived test deposit is void before checkout');
  assert.deepEqual(await namedReport(),{label:'Synthetic Receiver',received:7500,pending:0,deposit:0,pendingDeposit:0});
  done('Named monthly report real PostgREST: confirmed receipt moves to received once; void deposit excluded');

  assert.equal(checkedIn.stays[0].id,arrivalStay.id);
  const checkedInStay=(await hotelWorkspace()).stays.find(x=>x.id===arrivalStay.id);
  assert.equal(checkedInStay.status,'in_house');
  assert.equal(checkedInStay.registration.id_front,hotelDocumentIds[0]);
  assert.equal(checkedInStay.registration.id_back,hotelDocumentIds[1]);
  assert.equal((await p031StaySnapshot()).guestStayCount,p031Before.guestStayCount);
  assert.deepEqual(await p031FrontSnapshot(),p031Front);
  assert.equal((await p031Audit()).length,2);assert.ok((await p031Audit()).every(x=>x.n===1));
  done('P031 resumed reserved check-in uses the original pair, same stay and single completion audit per copy');
  done('Native reserved-to-check-in transition retains the reservation and requires the private front/back identity pair');


  // P087-P090: real anonymous HTTP guest calls on the same native stay.
  // Keep the final active token for the existing real checkout below.
  const roomAccessScope={p_property:property,p_stay:arrivalStay.id};
  for(const actor of [null,other,cashier,admin])
    await deniedRpc(config,actor,'bite_room_guest_issue_v1',roomAccessScope,['42501','PGRST202']);
  const issuedRoomAccess=await rpc(config,owner,'bite_room_guest_issue_v1',roomAccessScope);
  assert.match(issuedRoomAccess.token,/^[a-f0-9]{64}$/);
  const qrEntry={p_room:checkedInStay.room_id,p_token:issuedRoomAccess.token};
  assert.equal(qrEntry.p_room,room);
  assert.equal(await rpc(config,null,'bite_room_guest_entry_v1',qrEntry),true);
  for(const invalid of [{...qrEntry,p_token:null},{...qrEntry,p_token:room},{...qrEntry,p_room:otherRoom}])
    await deniedRpc(config,null,'bite_room_guest_entry_v1',invalid);
  await deniedRpc(config,null,'bite_room_guest_view_v1',{p_token:room});
  const nativeGuestView=await rpc(config,null,'bite_room_guest_view_v1',{p_token:issuedRoomAccess.token});
  const nativeFolioTotals=(await db.query('select private.bite_folio_totals($1) as totals',[arrivalStay.folio_id])).rows[0].totals;
  assert.deepEqual(nativeGuestView.bill,Object.fromEntries(['charges','paid','balance','deposit_held'].map(k=>[k,nativeFolioTotals[k]])));
  assert.deepEqual(nativeGuestView.outlets.map(x=>x.id),[restaurant]);
  const guestProjection=JSON.stringify(nativeGuestView);
  for(const privateValue of [arrivalStay.folio_id,hotelGuest,owner.id,issuedRoomAccess.token,'fixture-bank-receipt'])
    assert.ok(!guestProjection.includes(privateValue),'Guest view exposes a private identity/reference');
  const nextRoomAccess=await rpc(config,owner,'bite_room_guest_issue_v1',roomAccessScope);
  assert.notEqual(nextRoomAccess.token,issuedRoomAccess.token);
  await deniedRpc(config,null,'bite_room_guest_view_v1',{p_token:issuedRoomAccess.token});
  await deniedRpc(config,null,'bite_room_guest_entry_v1',qrEntry);
  assert.equal(await rpc(config,owner,'bite_room_guest_revoke_v1',roomAccessScope),true);
  await deniedRpc(config,null,'bite_room_guest_view_v1',{p_token:nextRoomAccess.token});
  const checkoutRoomAccess=await rpc(config,owner,'bite_room_guest_issue_v1',roomAccessScope);
  assert.equal(await rpc(config,null,'bite_room_guest_entry_v1',{p_room:room,p_token:checkoutRoomAccess.token}),true);
  done('P087/P090 real native anonymous HTTP room entry and own canonical bill, invalid/substituted credentials, rotation and revocation denied, owner-only issuance');

  // P102: use real Auth JWTs and PostgREST, not set_config impersonation or
  // browser RPC mocks. This is synthetic isolated integration, not operator signoff.
  {
    const recorder=await account('room-food-reception');
    const secondRecorder=await account('room-food-second-reception');
    const grant=async(actor,active,permissions)=>rpc(config,owner,'bite_save_staff_access',{p_property:property,p_user:actor.id,p_email:null,p_role:'receptionist',p_active:active,p_permissions:permissions});
    for(const actor of [recorder,secondRecorder]){
      const grantResult=await grant(actor,true,['checkin']);
      assert.ok(grantResult.permissions.includes('hotel_rooms'));
      assert.ok(!grantResult.permissions.includes('folios')&&!grantResult.permissions.includes('reporting')&&!grantResult.permissions.includes('room_charge'));
    }
    for(const actor of [recorder,secondRecorder])assert.deepEqual(await receivingReport(actor),[],'Check-in-only receptionist cannot read named financial receipt rows');
    done('Named monthly report real PostgREST: check-in-only receptionist cannot read receipt account names or amounts');
    const scope={p_property:property,p_stay:arrivalStay.id};
    const menuFor=actor=>rpc(config,actor,'bite_guest_food_manual_menu_v1',scope);
    const menuResult=await menuFor(recorder);
    assert.deepEqual(Object.keys(menuResult),['outlets']);
    assert.deepEqual(await menuFor(secondRecorder),menuResult);
    const outlet=menuResult.outlets.find(x=>x.id===restaurant);
    assert.ok(outlet,'Synthetic linked published room outlet must be available');
    const teaItem=outlet.menu.find(x=>x.id===tea.id);
    assert.ok(teaItem,'Room channel item not in public QR menu must be selectable by authorized reception');
    const teaVariant=teaItem.option_groups.find(x=>x.id===teaItem.variant_group_id);
    assert.ok(teaVariant?.choices.length);
    const foodLines=[{menu_item_id:tea.id,quantity:2,option_choice_ids:[teaVariant.choices[0].id],note:''}];
    const quotePayload={...scope,p_restaurant:restaurant,p_lines:foodLines};
    for(const actor of [null,other,cashier,admin]){
      await deniedRpc(config,actor,'bite_guest_food_manual_menu_v1',scope,['42501','PGRST202']);
      await deniedRpc(config,actor,'bite_guest_food_manual_quote_v1',quotePayload,['42501','PGRST202']);
    }
    await deniedRpc(config,recorder,'bite_guest_food_manual_menu_v1',{...scope,p_stay:randomUUID()});
    await deniedRpc(config,recorder,'bite_guest_food_manual_menu_v1',{...scope,p_property:otherProperty});
    const quote=await rpc(config,recorder,'bite_guest_food_manual_quote_v1',quotePayload);
    assert.equal(quote.status,'quote_only');assert.equal(Number(quote.food_subtotal),40);
    const submit={...quotePayload,p_request:randomUUID(),p_quote_token:quote.quote_token};
    const recover={...scope,p_request:submit.p_request};
    const requestCount=async()=> (await db.query('select count(*)::int n from private.bite_guest_food_requests where property_id=$1 and stay_id=$2',[property,arrivalStay.id])).rows[0].n;
    const folioBefore=(await db.query('select count(*)::int n from public.bite_folio_entries where folio_id=$1',[arrivalStay.folio_id])).rows[0].n;
    const ordersBefore=(await db.query('select count(*)::int n from public.orders where restaurant_id=$1',[restaurant])).rows[0].n;
    // Cross-candidate P102: pending/rejected guest food must not become a sale or receipt.
    const p102Dates=(await db.query("select ((now() at time zone 'Asia/Kolkata')::date-1)::text as start_day,(now() at time zone 'Asia/Kolkata')::date::text as end_day")).rows[0];
    const p102AccountingArgs={p_property:property,p_restaurant:restaurant,p_from:p102Dates.start_day,p_to:p102Dates.end_day};
    const p102AccountingSnapshot=async()=>{
      const value=await rpc(config,owner,'owner_accounting_review',p102AccountingArgs);
      assert.equal(value.ledger_posted,false);assert.equal(value.bank_reconciled,false);assert.equal(value.profit_verified,false);
      return {record_count:value.record_count,groups:value.groups,components:value.period_components.rows};
    };
    const p102AccountingBefore=await p102AccountingSnapshot();
    await deniedRpc(config,recorder,'owner_accounting_review',p102AccountingArgs);
    assert.equal(await requestCount(),0);
    assert.equal(await rpc(config,recorder,'bite_guest_food_manual_recover_v1',recover),null);
    for(const actor of [null,other,cashier,admin])await deniedRpc(config,actor,'bite_guest_food_manual_submit_v1',submit,['42501','PGRST202']);
    const [created,duplicate]=await Promise.all([rpc(config,recorder,'bite_guest_food_manual_submit_v1',submit),rpc(config,recorder,'bite_guest_food_manual_submit_v1',submit)]);
    assert.deepEqual(created,duplicate);assert.equal(created.status,'requested');assert.equal(created.posted,false);
    assert.equal(await requestCount(),1);
    assert.equal((await db.query('select recorded_by from private.bite_guest_food_requests where task_id=$1',[created.id])).rows[0].recorded_by,recorder.id);
    assert.deepEqual(await rpc(config,recorder,'bite_guest_food_manual_recover_v1',recover),created);
    assert.equal(await rpc(config,secondRecorder,'bite_guest_food_manual_recover_v1',recover),null);
    await deniedRpc(config,secondRecorder,'bite_guest_food_manual_submit_v1',submit,['23505']);
    await deniedRpc(config,recorder,'bite_guest_food_manual_submit_v1',{...submit,p_lines:[{...foodLines[0],quantity:3}]},['23505']);
    const queue=await rpc(config,owner,'bite_guest_food_queue_v1',{p_property:property});
    assert.equal(queue.filter(x=>x.id===created.id).length,1);
    assert.equal((await db.query('select count(*)::int n from public.bite_folio_entries where folio_id=$1',[arrivalStay.folio_id])).rows[0].n,folioBefore);
    assert.equal((await db.query('select count(*)::int n from public.orders where restaurant_id=$1',[restaurant])).rows[0].n,ordersBefore);
    assert.deepEqual(await p102AccountingSnapshot(),p102AccountingBefore,'Pending room food is not recorded billed sale or collection');
    const action=(actor,p_action,p_expected,p_reason='')=>rpc(config,actor,'bite_guest_food_staff_v1',{p_property:property,p_task:created.id,p_action,p_expected,p_reason});
    await deniedRpc(config,recorder,'bite_guest_food_staff_v1',{p_property:property,p_task:created.id,p_action:'accept',p_expected:'requested',p_reason:''});
    // Reject, rather than altering unrelated fixture bills or subscription usage.
    const rejected=await action(owner,'reject','requested','Synthetic reception native QA');
    assert.equal(rejected.status,'cancelled');assert.equal(rejected.posted,false);
    assert.deepEqual(await action(owner,'reject','requested','Synthetic reception native QA'),rejected);
    assert.deepEqual(await rpc(config,recorder,'bite_guest_food_manual_recover_v1',recover),rejected);
    assert.equal((await db.query('select count(*)::int n from public.bite_folio_entries where folio_id=$1',[arrivalStay.folio_id])).rows[0].n,folioBefore);
    assert.equal((await db.query('select count(*)::int n from public.orders where restaurant_id=$1',[restaurant])).rows[0].n,ordersBefore);
    assert.deepEqual(await p102AccountingSnapshot(),p102AccountingBefore,'Rejected room food and replay do not alter classified financial records');
    done('P102 cross-candidate native accounting: pending and rejected room food leave source classification unchanged; receptionist finance denied');
    const token=recorder.token;
    await grant(recorder,false,[]);assert.equal(recorder.token,token);
    for(const [name,payload] of [['bite_guest_food_manual_menu_v1',scope],['bite_guest_food_manual_quote_v1',quotePayload],['bite_guest_food_manual_submit_v1',submit],['bite_guest_food_manual_recover_v1',recover]])await deniedRpc(config,recorder,name,payload);
    assert.equal(await requestCount(),1);
    await grant(secondRecorder,false,[]);
    done('P102 native real reception JWT: authorized menu and quote, concurrent exact submit one pending task, original recorder recovery, role/tenant/anonymous denial, rejection without sale or folio charge and same-JWT revocation');
  }

  // Registration correction must leave the settled invoice and folio unchanged.
  const originalInvoice=(await db.query('select invoice_number,invoice_snapshot,status from public.bite_folios where id=$1',[booked.folio_id])).rows[0];
  const correctedGuest={...guestSnapshot,full_name:'Synthetic Corrected Booking Guest'};
  const guestCorrection={p_property:property,p_action:'correct_guest',p_payload:{id:booked.id,expected_snapshot:settledStay.registration?.guest_snapshot??null,guest:correctedGuest,reason:'Synthetic spelling correction after settlement'},p_request:randomUUID()};
  await deniedRpc(config,other,'bite_front_desk_command',guestCorrection);
  const registerCorrection=await rpc(config,owner,'bite_front_desk_command',guestCorrection);assert.equal(registerCorrection.confirmed,true);assert.deepEqual(await rpc(config,owner,'bite_front_desk_command',guestCorrection),registerCorrection);
  assert.deepEqual((await db.query('select invoice_number,invoice_snapshot,status from public.bite_folios where id=$1',[booked.folio_id])).rows[0],originalInvoice);
  const updatedStay=(await hotelWorkspace()).stays.find(x=>x.id===booked.id);assert.equal(updatedStay.registration.guest_snapshot.full_name,correctedGuest.full_name);
  await deniedRpc(config,owner,'bite_front_desk_command',{...guestCorrection,p_request:randomUUID()},['P0001']);
  done('Native booking advance/cancellation preserves retained fee and returned amount; settled guest correction preserves original invoice, with stale and foreign-owner denial');

// P137/P138: actual local Auth/PostgREST against synthetic paid ledger only.
// The local service call represents fixture evidence, not a Cashfree payment.
// Do not change production entitlement policy or gate an occupied stay.
  const serviceActor={token:config.SERVICE_ROLE_KEY};
  // The reviewed baseline is schema-only; the approved catalog seed from
  // 20261128154000_paid_subscription_offers.sql is not part of that snapshot.
  assert.equal((await db.query('select count(*)::int n from private.bite_subscription_offers')).rows[0].n,0);
  await db.query("insert into private.bite_subscription_offers(catalog_version,offer_code,tier,amount_paise,billing_months,pos_bill_limit,room_limit,extra_pos_bills,hotel_checkout_unlimited,sale_enabled) values(1,'starter_year','starter',149900,12,1000,15,null,true,false)");
  const enabledOffer=await db.query("update private.bite_subscription_offers set sale_enabled=true where catalog_version=1 and offer_code='starter_year' returning amount_paise");
  assert.deepEqual(enabledOffer.rows,[{amount_paise:149900}]);
  const subscriptionArgs={p_property:property,p_actor:owner.id,p_request:randomUUID(),p_catalog_version:1,p_offer_code:'starter_year'};
  // Existing production pilot restriction must deny an unenrolled property.
  await deniedRpc(config,serviceActor,'bite_prepare_paid_subscription',subscriptionArgs,['22023']);
  assert.equal((await db.query('select count(*)::int n from private.bite_paid_subscription_attempts where property_id=$1',[property])).rows[0].n,0);
  // Enroll only the synthetic property in this disposable native stack.
  await db.query('insert into private.bite_paid_subscription_pilot_properties(property_id,enabled) values($1,true) on conflict(property_id) do update set enabled=true',[property]);
  assert.equal((await db.query('select private.bite_paid_subscription_pilot_allowed($1) allowed',[property])).rows[0].allowed,true);
  const preparedSubscription=await rpc(config,serviceActor,'bite_prepare_paid_subscription',subscriptionArgs);
  assert.equal(preparedSubscription.amount_paise,149900);
  const subscriptionPayment={p_property:property,p_actor:owner.id,p_attempt:preparedSubscription.attempt_id,p_payment_id:'990000000001',p_amount_paise:149900,p_currency:'INR'};
  await deniedRpc(config,owner,'bite_record_paid_subscription',subscriptionPayment);
  await rpc(config,serviceActor,'bite_record_paid_subscription',subscriptionPayment);
  const subscriptionHistory=actor=>rpc(config,actor,'bite_owner_subscription_history',{p_property:property});
  const activeSubscription=(await db.query('select count(*)::int n from private.bite_paid_active_offer($1,statement_timestamp())',[property])).rows[0].n;
  assert.equal(activeSubscription,1);
  const meterQuote=await rpc(config,owner,'bite_owner_pos_quote_v1',quoteArgs);
  const meterId=randomUUID();
  const meterPayload={...issue,p_request_id:meterId,p_payload:{...issue.p_payload,order_code:'QA-SUB-'+meterId,quote_token:meterQuote.quote_token}};
  // P135: the server really commits; simulate loss at the client boundary by
  // discarding its successful response. Recover via the same authenticated GET
  // records used by the Owner adapter, then retry the original request.
  await rpc(config,owner,'bite_owner_pos_issue_v1',meterPayload);
  const pendingReceiptPath='bite_owner_restaurant_requests?select=request_id,restaurant_id,property_id,actor_id,kind,result&restaurant_id=eq.'+restaurant+'&property_id=eq.'+property+'&actor_id=eq.'+owner.id+'&request_id=eq.'+meterId+'&kind=eq.pos.issue';
  const recoveredRequests=await getRows(owner,pendingReceiptPath);
  assert.equal(recoveredRequests.length,1);
  const recoveredRequest=recoveredRequests[0];
  assert.equal(recoveredRequest.request_id,meterId);
  assert.equal(recoveredRequest.restaurant_id,restaurant);
  assert.equal(recoveredRequest.property_id,property);
  assert.equal(recoveredRequest.actor_id,owner.id);
  assert.equal(recoveredRequest.kind,'pos.issue');
  const meterOrder=recoveredRequest.result;
  assert.ok(meterOrder.order_id);
  assert.equal(meterOrder.order_code,meterPayload.p_payload.order_code);
  assert.equal(Number(meterOrder.total),190);
  assert.equal(Number(meterOrder.paid),190);
  const pendingDetailPath='bite_owner_pos_issue_details?select=order_id,request_id,restaurant_id,property_id&restaurant_id=eq.'+restaurant+'&property_id=eq.'+property+'&request_id=eq.'+meterId+'&order_id=eq.'+meterOrder.order_id;
  const receiptOrderPath='orders?select=id,restaurant_id,order_code,channel&restaurant_id=eq.'+restaurant+'&id=eq.'+meterOrder.order_id+'&order_code=eq.'+meterOrder.order_code;
  assert.deepEqual(await getRows(owner,pendingDetailPath),[{order_id:meterOrder.order_id,request_id:meterId,restaurant_id:restaurant,property_id:property}]);
  assert.deepEqual(await getRows(owner,receiptOrderPath),[{id:meterOrder.order_id,restaurant_id:restaurant,order_code:meterOrder.order_code,channel:'POS - Takeaway'}]);
  for(const actor of [other,cashier,reception])assert.deepEqual(await getRows(actor,pendingReceiptPath),[]);
  assert.deepEqual(await getRows(other,pendingDetailPath),[]);
  assert.deepEqual(await getRows(other,receiptOrderPath),[]);
  const p135Snapshot=async()=>({
    order:(await db.query('select to_jsonb(o) record from public.orders o where order_code=$1 order by id',[meterOrder.order_code])).rows,
    payments:(await db.query('select to_jsonb(p) record from public.restaurant_order_payments p where order_id=$1 order by id',[meterOrder.order_id])).rows,
    request:(await db.query('select to_jsonb(r) record from public.bite_owner_restaurant_requests r where restaurant_id=$1 and request_id=$2',[restaurant,meterId])).rows,
    detail:(await db.query('select to_jsonb(d) record from public.bite_owner_pos_issue_details d where order_id=$1',[meterOrder.order_id])).rows,
    subscription:await subscriptionHistory(owner)
  });
  const p135Before=await p135Snapshot();
  assert.equal(p135Before.order.length,1);
  assert.equal(p135Before.payments.length,2);
  assert.equal(p135Before.payments.reduce((n,x)=>n+Number(x.record.amount),0),190);
  assert.equal(p135Before.request.length,1);
  assert.equal(p135Before.detail.length,1);
  assert.equal(p135Before.subscription.usage_count,1);
  // Repeat the read-only receipt recovery and then the exact mutation replay.
  assert.deepEqual(await getRows(owner,pendingReceiptPath),recoveredRequests);
  assert.equal((await getRows(owner,pendingDetailPath)).length,1);
  assert.equal((await getRows(owner,receiptOrderPath)).length,1);
  assert.deepEqual(await p135Snapshot(),p135Before);
  assert.deepEqual(await rpc(config,owner,'bite_owner_pos_issue_v1',meterPayload),meterOrder);
  assert.deepEqual(await p135Snapshot(),p135Before);
  done('P135 native committed POS lost-response recovery reads original request/detail/order, denies foreign/actor mismatch, and exact retry preserves one sale/two tenders/one usage');
  const paidSnapshot=await subscriptionHistory(owner);
  assert.equal(paidSnapshot.receipt_count,1);
  assert.equal(paidSnapshot.usage_count,1);
  assert.equal(paidSnapshot.receipts[0].amount_paise,149900);
  assert.equal(paidSnapshot.usage[0].order_id,meterOrder.order_id);
  assert.ok(!JSON.stringify(paidSnapshot).includes(subscriptionPayment.p_payment_id));
  for(let i=0;i<3;i++)assert.deepEqual(await subscriptionHistory(owner),paidSnapshot);
  for(const actor of [other,cashier,reception,admin])await deniedRpc(config,actor,'bite_owner_subscription_history',{p_property:property});
  await deniedRpc(config,null,'bite_owner_subscription_history',{p_property:property},['42501','PGRST301','PGRST202']);
  done('P137 native verified receipt history repeated read and POS retry preserve one receipt and one usage event; foreign/staff denied');
  // Simulate time elapsing only in the disposable database. The actual existing
  // occupied stay must still permit checkout; no new entitlement enforcement.
  await db.query("update private.bite_paid_subscription_terms set starts_at=statement_timestamp()-interval '2 years',ends_at=statement_timestamp()-interval '1 day' where receipt_id=$1",[preparedSubscription.attempt_id]);
  assert.equal((await db.query('select count(*)::int n from private.bite_paid_active_offer($1,statement_timestamp())',[property])).rows[0].n,0);
  const expiredHistory=await subscriptionHistory(owner);
  assert.equal(expiredHistory.receipt_count,1);assert.equal(expiredHistory.usage_count,1);
  const occupied=(await hotelWorkspace()).stays.find(x=>x.id===arrivalStay.id);
  assert.equal(occupied.status,'in_house');
  const arrivalFolio=(await hotelWorkspace()).folios.find(x=>x.id===arrivalStay.folio_id);
  const amountDue=Number(arrivalFolio.totals.balance);
  assert.ok(Number.isFinite(amountDue)&&amountDue>0);
  const expiryCheckout={stay_ids:[arrivalStay.id],expected_balance:amountDue,cash:amountDue,upi:0,card:0,apply_deposit:false,deposit_returned:false,allow_credit:false};
  const expiryRequest=randomUUID();
  await deniedRpc(config,other,'bite_owner_pro_hotel_command',hotelArgs('checkout',expiryCheckout));
  const expiryResult=await hotelCmd(owner,'checkout',expiryCheckout,expiryRequest);
  assert.ok(expiryResult.stays[0].invoice?.number);
  assert.deepEqual(await hotelCmd(owner,'checkout',expiryCheckout,expiryRequest),expiryResult);
  const afterExpiry=await hotelWorkspace();
  assert.equal(afterExpiry.stays.find(x=>x.id===arrivalStay.id).status,'checked_out');
  await deniedRpc(config,null,'bite_room_guest_entry_v1',{p_room:room,p_token:checkoutRoomAccess.token});
  await deniedRpc(config,null,'bite_room_guest_view_v1',{p_token:checkoutRoomAccess.token});
  done('P088 native HTTP checkout revokes previously authorized Smart Room entry and bill');
  assert.equal(Number(afterExpiry.folios.find(x=>x.id===arrivalStay.folio_id).totals.balance),0);
  const closedInvoice=(await db.query('select invoice_number,invoice_snapshot from public.bite_folios where id=$1',[arrivalStay.folio_id])).rows[0];
  assert.ok(closedInvoice.invoice_number&&closedInvoice.invoice_snapshot);
  assert.deepEqual((await db.query('select invoice_number,invoice_snapshot,status from public.bite_folios where id=$1',[booked.folio_id])).rows[0],originalInvoice);
  assert.deepEqual(await subscriptionHistory(owner),expiredHistory);
  done('P138 native expired paid term preserves existing occupied guest checkout, existing invoice and subscription receipt/usage; new-action policy and export not certified');


  await deniedRpc(config, other, 'bite_owner_pos_quote_v1', quoteArgs);
  await db.query('update public.bite_property_members set active=false where property_id=$1 and user_id=$2', [property, owner.id]);
  assert.equal((await db.query('select role from public.restaurant_members where restaurant_id=$1 and user_id=$2', [restaurant, owner.id])).rows[0].role, 'owner');
  await deniedRpc(config, owner, 'bite_owner_pos_quote_v1', quoteArgs);
  await deniedRpc(config, owner, 'bite_owner_professional_preferences', { p_property: property });
  await db.query('update public.bite_property_members set active=true where property_id=$1 and user_id=$2', [property, owner.id]);
  done('Concurrent actual REST POS retry produces one sale/two exact tenders; current property revocation overrides outlet ownership');

  const onlineRoomType='Synthetic Online Twin';
  const onlineRoom=await propertyCommand(owner,property,'room_save',{
    number:'ONLINE1',room_type:onlineRoomType,nightly_rate:1200,adults:2,children:0,
  });
  const webDates=(await db.query("select (current_date+45)::text arrival,(current_date+47)::text departure")).rows[0];
  const webSearch={p_arrival:webDates.arrival,p_departure:webDates.departure,p_adults:2,p_children:0};
  assert.deepEqual(await rpc(config,null,'bite_public_stay_availability',webSearch),[]);
  await rpc(config,owner,'bite_owner_publish_room_type',{p_property:property,p_room_type:onlineRoomType,p_nightly_rate:1200});
  const webOffer=(await rpc(config,null,'bite_public_stay_availability',webSearch))[0];
  assert.equal(webOffer.property_id,property);
  assert.equal(webOffer.room_type,onlineRoomType);
  const webRequestArgs={...webSearch,p_request:randomUUID(),p_property:property,p_room_type:onlineRoomType,
    p_guest_name:'Synthetic ID upload guest',p_phone:'9000000098',p_nightly_rate:1200};
  const webRequest=await rpc(config,other,'bite_customer_stay_request',webRequestArgs);
  assert.equal(await rpc(config,other,'bite_customer_stay_request',webRequestArgs),webRequest);
  assert.deepEqual(await rpc(config,cashier,'bite_customer_stay_requests',{}),[]);
  await deniedRpc(config,other,'bite_owner_decide_stay_request',{p_property:property,p_id:webRequest,p_confirm:true});
  const webStay=await rpc(config,owner,'bite_owner_decide_stay_request',{p_property:property,p_id:webRequest,p_confirm:true});
  assert.equal((await rpc(config,other,'bite_customer_stay_requests',{}))[0].id,webRequest);
  assert.deepEqual(await rpc(config,null,'bite_public_stay_availability',webSearch),[]);
  const webBooking=(await db.query("select guest_id,room_id from public.bite_stays where id=$1",[webStay])).rows[0];
  assert.equal(webBooking.room_id,onlineRoom.id);
  const identityArgs={p_request:webRequest};
  await deniedRpc(config,cashier,'bite_customer_prearrival_identity',{...identityArgs,p_action:'status'});
  const reviewArgs={p_property:property,p_stay:webStay};
  const previews=[];
  for(const side of ['front','back']){
    const slot=await rpc(config,other,'bite_customer_prearrival_identity',{...identityArgs,p_action:'begin',
      p_side:side,p_mime:'image/png',p_bytes:png.length,p_consent:true});
    await deniedRpc(config,other,'bite_customer_prearrival_identity',{...identityArgs,p_action:'finish',p_side:side},['22023']);
    expectDeniedFile(await upload(cashier,'bite-guest-documents',slot.object_path),'Foreign customer upload to the issued slot');
    expectOK(await upload(other,'bite-guest-documents',slot.object_path),'Actual private pre-arrival photo upload');
    await rpc(config,other,'bite_customer_prearrival_identity',{...identityArgs,p_action:'finish',p_side:side});
    expectDeniedFile(await download(other,'bite-guest-documents',slot.object_path),'Customer direct pre-arrival read');
    expectDeniedFile(await download(owner,'bite-guest-documents',slot.object_path),'Owner direct pre-arrival read');
    previews.push(slot.object_path);
  }
  await deniedRpc(config,other,'bite_owner_prearrival_identity',{...reviewArgs,p_accept:true});
  const review=await rpc(config,owner,'bite_owner_prearrival_identity',{...reviewArgs,p_accept:false});
  assert.deepEqual(new Set(review.map(x=>x.path)),new Set(previews));
  for(const file of review){
    const args={p_property:property,p_guest:webBooking.guest_id,p_document:file.id};
    const preview=await api(config,owner,'/functions/v1/guest-document-copy',{method:'POST',body:args});
    assert.equal(preview.status,200);
    assert.equal(sha256(preview.bytes),sha256(png));
    assert.match(preview.headers.get('cache-control'),/no-store/);
    assert.equal((await api(config,other,'/functions/v1/guest-document-copy',{method:'POST',body:args})).status,403);
  }
  // P033/P034: exact reviewed pair; real Auth and synthetic Storage replacement.
  const pairArgs=rows=>({...reviewArgs,p_expected_front:rows.find(x=>x.side==='front').id,p_expected_back:rows.find(x=>x.side==='back').id});
  const oldPair=pairArgs(review),reviewName='bite_owner_prearrival_review_v1';
  const reviewSnapshot=async(ids)=>({
    docs:(await db.query("select id,status,completed_at from public.bite_guest_documents where id=any($1::uuid[]) order by id",[ids])).rows,
    slots:(await db.query("select document_id,accepted_at,accepted_by from private.bite_prearrival_identity where document_id=any($1::uuid[]) order by document_id",[ids])).rows,
    audits:(await db.query("select entity_id,actor_id,request_id from public.bite_property_audit where action='prearrival_id_reviewed' and entity_id=any($1::uuid[]) order by entity_id",[ids])).rows
  });
  const originalIds=review.map(x=>x.id),beforeReview=await reviewSnapshot(originalIds);
  await deniedRpc(config,owner,'bite_owner_prearrival_identity',{...reviewArgs,p_accept:true},['22023']);
  for(const actor of [other,cashier,admin])await deniedRpc(config,actor,reviewName,oldPair);
  await deniedRpc(config,null,reviewName,oldPair,['42501','PGRST301','PGRST202']);
  await deniedRpc(config,owner,reviewName,{...oldPair,p_expected_front:null},['22023']);
  await deniedRpc(config,owner,reviewName,{...oldPair,p_expected_front:oldPair.p_expected_back},['22023']);
  await deniedRpc(config,owner,reviewName,{...oldPair,p_expected_front:oldPair.p_expected_back,p_expected_back:oldPair.p_expected_front},['40001']);
  await deniedRpc(config,owner,reviewName,{...oldPair,p_expected_front:randomUUID()},['40001']);
  assert.deepEqual(await reviewSnapshot(originalIds),beforeReview,'Invalid/legacy/foreign review must not complete documents or create review audit');
  const staleFront=review.find(x=>x.side==='front');
  expectOK(await api(config,owner,objectRoute('bite-guest-documents',staleFront.path),{method:'DELETE'}),'Authorized synthetic front-copy removal');
  await rpc(config,owner,'bite_guest_document_command',{p_property:property,p_guest:webBooking.guest_id,p_document:staleFront.id,p_action:'forget',p_details:{}});
  const replacement=await rpc(config,other,'bite_customer_prearrival_identity',{...identityArgs,p_action:'begin',p_side:'front',p_mime:'image/png',p_bytes:png.length,p_consent:true});
  assert.notEqual(replacement.object_path,staleFront.path);
  expectOK(await upload(other,'bite-guest-documents',replacement.object_path),'Actual replacement private pre-arrival photo');
  await rpc(config,other,'bite_customer_prearrival_identity',{...identityArgs,p_action:'finish',p_side:'front'});
  const latestReview=await rpc(config,owner,'bite_owner_prearrival_identity',{...reviewArgs,p_accept:false}),latestPair=pairArgs(latestReview);
  assert.notEqual(latestPair.p_expected_front,oldPair.p_expected_front);assert.equal(latestPair.p_expected_back,oldPair.p_expected_back);
  const latestIds=[...new Set([...originalIds,...latestReview.map(x=>x.id)])],beforeStale=await reviewSnapshot(latestIds);
  await deniedRpc(config,owner,reviewName,oldPair,['40001']);
  assert.deepEqual(await reviewSnapshot(latestIds),beforeStale,'Stale reviewed front cannot accept a replacement or modify either side');
  const concurrentReviews=await Promise.all([rpc(config,owner,reviewName,latestPair),rpc(config,owner,reviewName,latestPair)]);
  assert.deepEqual(concurrentReviews,[latestReview,latestReview]);
  const confirmedReview=await reviewSnapshot(latestIds);
  assert.equal(confirmedReview.audits.length,2);
  assert.deepEqual(confirmedReview.audits.map(x=>x.entity_id).sort(),latestReview.map(x=>x.id).sort());
  assert.equal(confirmedReview.docs.find(x=>x.id===staleFront.id).status,'deleted');
  assert.ok(confirmedReview.docs.filter(x=>x.id!==staleFront.id).every(x=>x.status==='ready'));
  assert.deepEqual(await rpc(config,owner,reviewName,latestPair),latestReview);
  assert.deepEqual(await reviewSnapshot(latestIds),confirmedReview,'Exact acceptance replay does not alter completion, first reviewer or audit');
  done('P033/P034 native atomic expected ID pair: legacy/foreign/invalid denied, actual replaced front rejects stale pair without writes, concurrent exact review completes two copies once');
  done('Native anonymous stay search, confirmed customer reservation and two private pre-arrival uploads with scoped no-store staff review');

  const guest = await propertyCommand(owner, property, 'guest_save', { full_name: 'Synthetic masked-copy guest', phone: '9000000001' });
  const documentId = randomUUID();
  const documentArgs = { p_property: property, p_guest: guest.id, p_document: documentId };
  const beginArgs = { ...documentArgs, p_action: 'begin', p_details: { kind: 'masked_id', mime_type: 'image/png', byte_size: png.length, redacted_confirmed: true } };
  const begun = await rpc(config, owner, 'bite_guest_document_command', beginArgs);
  assert.deepEqual(await rpc(config, owner, 'bite_guest_document_command', beginArgs), begun);
  await deniedRpc(config, owner, 'bite_guest_document_command', { ...documentArgs, p_action: 'finish' }, ['22023']);
  expectOK(await upload(owner, 'bite-guest-documents', begun.object_path), 'Actual private guest-document upload');
  await rpc(config, owner, 'bite_guest_document_command', { ...documentArgs, p_action: 'finish' });
  await rpc(config, owner, 'bite_guest_document_command', { ...documentArgs, p_action: 'finish' });
  const metadata = (await db.query('select owner_id,metadata from storage.objects where bucket_id=$1 and name=$2', ['bite-guest-documents', begun.object_path])).rows[0];
  assert.equal(metadata.owner_id, owner.id);
  assert.equal(Number(metadata.metadata.size), png.length);
  const copy = async (actor, args = documentArgs) => api(config, actor, '/functions/v1/guest-document-copy', { method: 'POST', body: args });
  const downloadAudit = async () => (await db.query("select property_id, actor_id, entity_id, request_id from public.bite_property_audit where action='guest_document_download_request' and entity_id=$1 order by actor_id, request_id", [documentId])).rows;
  const ownerCopy = await copy(owner);
  assert.equal(ownerCopy.status, 200);
  assert.deepEqual(ownerCopy.bytes, png);
  assert.match(ownerCopy.headers.get('cache-control'), /private/);
  assert.match(ownerCopy.headers.get('cache-control'), /no-store/);
  assert.equal(ownerCopy.headers.get('content-type'), 'application/octet-stream');
  const ownerDownloadAudit = await downloadAudit();
  assert.equal(ownerDownloadAudit.length,1);assert.equal(ownerDownloadAudit[0].actor_id,owner.id);assert.equal(ownerDownloadAudit[0].property_id,property);assert.equal(ownerDownloadAudit[0].entity_id,documentId);assert.ok(ownerDownloadAudit[0].request_id);
  assert.equal((await db.query("select count(*)::int n from public.bite_property_audit where entity_id=$1 and action='guest_document_complete'", [documentId])).rows[0].n, 1);
  done('Real private guest upload, native Storage metadata, idempotent completion and unchanged Edge byte download with no-store');

  expectDeniedFile(await download(owner, 'bite-guest-documents', begun.object_path), 'Direct authenticated guest file URL');
  expectDeniedFile(await download(null, 'bite-guest-documents', begun.object_path, 'public'), 'Public guest file URL');
  expectDeniedFile(await api(config, owner, `/storage/v1/object/sign/bite-guest-documents/${begun.object_path}`, { method: 'POST', body: { expiresIn: 60 } }), 'Guest signed URL');
  for (const actor of [other, cashier, admin]) assert.equal((await copy(actor)).status, 403);
  assert.equal((await copy(null)).status, 401);
  // P131: support ticket access must never confer private guest-document access.
  assert.deepEqual((await download(admin, 'bite-support-screenshots', supportPath)).bytes, png);
  await deniedRpc(config,admin,'bite_guest_document_list',{p_property:property,p_guest:guest.id});
  await deniedRpc(config,admin,'bite_guest_document_read',documentArgs);
  assert.deepEqual(await getRows(admin,`bite_guest_documents?id=eq.${documentId}&select=id`),[]);
  expectDeniedFile(await download(admin,'bite-guest-documents',begun.object_path),'Support admin known private guest path');
  expectDeniedFile(await download(admin,'bite-support-screenshots',begun.object_path),'Support bucket cannot alias guest path');
  expectDeniedFile(await api(config,admin,`/storage/v1/object/sign/bite-guest-documents/${begun.object_path}`,{method:'POST',body:{expiresIn:60}}),'Support admin cannot sign guest ID');
  assert.equal((await copy(owner,{...documentArgs,p_guest:randomUUID()})).status,404);
  assert.equal((await copy(owner,{...documentArgs,p_property:otherProperty})).status,403);
  // Same JWT, active receptionist accidentally given Admin role in isolated DB:
  // server role exclusion must take effect immediately, without token refresh.
  await db.query('insert into public.platform_admins(user_id) values($1)',[reception.id]);
  try{
    assert.equal((await copy(reception)).status,403);
    await deniedRpc(config,reception,'bite_guest_document_read',documentArgs);
    assert.deepEqual(await getRows(reception,`bite_guest_documents?id=eq.${documentId}&select=id`),[]);
  }finally{await db.query('delete from public.platform_admins where user_id=$1',[reception.id]);}
  assert.deepEqual(await downloadAudit(),ownerDownloadAudit,'Denied attempts must not record an authorized download request');
  assert.deepEqual((await copy(reception)).bytes, png);
  const authorisedAudit = await downloadAudit();
  assert.equal(authorisedAudit.length,2);assert.deepEqual(authorisedAudit.map(x=>x.actor_id).sort(),[owner.id,reception.id].sort());
  assert.ok(authorisedAudit.every(x=>x.property_id===property&&x.entity_id===documentId&&x.request_id));
  assert.equal(new Set(authorisedAudit.map(x=>x.request_id)).size,2);
  const sameReceptionToken = reception.token;
  await propertyCommand(owner, property, 'member', { email: reception.email, role: 'receptionist', active: false });
  assert.equal(reception.token, sameReceptionToken);
  assert.equal((await copy(reception)).status, 403);
  await deniedRpc(config, reception, 'bite_guest_document_list', { p_property: property, p_guest: guest.id });
  assert.deepEqual(await downloadAudit(),authorisedAudit);
  done('P131 native support Admin/dual role and wrong-scope denial; authorized owner/reception download requests audited, denied requests no positive audit');
  done('Guest direct/public/signed URL denial and same-JWT receptionist revocation enforced by real Edge/Auth/RLS');

  // P140: encrypted byte archive covering the two existing synthetic private
  // buckets. Preserve canonical document and receipt records and permissions.
  // Only the existing disposable stack and synthetic PNG are permitted.
  const recoveryDir = await mkdtemp(join(tmpdir(), 'bite-synthetic-private-recovery-'));
  try {
    const snapshot = (await db.query('select to_jsonb(d) as row from public.bite_guest_documents d where id=$1', [documentId])).rows[0].row;
    const privileged = { token: config.SERVICE_ROLE_KEY };
    const backup = await download(privileged, 'bite-guest-documents', begun.object_path);
    assert.equal(backup.status, 200);
    assert.equal(sha256(backup.bytes), sha256(png));
    const receiptBackup = await download(privileged, 'bite-owner-receipts', receiptPath);
    assert.equal(receiptBackup.status, 200);
    assert.deepEqual(receiptBackup.bytes, png);
    const receiptRecord = async () => (await db.query('select to_jsonb(a) row from private.owner_expense_attachments a where expense_id=$1', [expense.id])).rows;
    const receiptBefore = await receiptRecord();
    assert.equal(receiptBefore.length, 1);
    const original = [{bucket:'bite-guest-documents',path:begun.object_path,bytes:backup.bytes},
      {bucket:'bite-owner-receipts',path:receiptPath,bytes:receiptBackup.bytes}];
    const recoveredEntries = recoverSyntheticArchive(recoveryDir, original);
    assert.deepEqual(recoveredEntries, original);
    done('P140 synthetic native two-private-bucket encrypted archive: identity, bytes, ciphertext copy and truncated archive denial');
    const expectedDigest = sha256(backup.bytes);
    const recoveryStart = performance.now();
    expectOK(await api(config, owner, '/storage/v1/object/bite-guest-documents', { method: 'DELETE', body: { prefixes: [begun.object_path] } }), 'Disposable loss of one synthetic private file');
    assert.equal((await db.query("select count(*)::int n from storage.objects where bucket_id='bite-guest-documents' and name=$1", [begun.object_path])).rows[0].n, 0);
    assert.equal((await copy(owner)).status, 404, 'Missing original bytes must fail closed');
    const saved = recoveredEntries[0].bytes;
    assert.equal(sha256(saved), expectedDigest);
    expectOK(await upload(privileged, 'bite-guest-documents', begun.object_path, saved), 'Restore original synthetic bytes to same private key without upsert');
    const recovered = await copy(owner);
    assert.equal(recovered.status, 200);
    assert.equal(sha256(recovered.bytes), expectedDigest);
    assert.match(recovered.headers.get('cache-control'), /no-store/);
    const after = (await db.query('select to_jsonb(d) as row from public.bite_guest_documents d where id=$1', [documentId])).rows[0].row;
    assert.deepEqual(after, snapshot, 'Restoring bytes must not rewrite the canonical document record');
    const restoredMeta = (await db.query("select count(*)::int n, min((metadata->>'size')::int) bytes from storage.objects where bucket_id='bite-guest-documents' and name=$1", [begun.object_path])).rows[0];
    assert.equal(restoredMeta.n, 1);
    assert.equal(restoredMeta.bytes, png.length);
    expectDeniedFile(await download(owner, 'bite-guest-documents', begun.object_path), 'Restored direct authenticated URL');
    expectDeniedFile(await download(null, 'bite-guest-documents', begun.object_path, 'public'), 'Restored public URL');
    expectDeniedFile(await api(config, owner, '/storage/v1/object/sign/bite-guest-documents/' + begun.object_path, { method: 'POST', body: { expiresIn: 60 } }), 'Restored signed URL');
    for (const actor of [other, cashier, admin, reception]) assert.equal((await copy(actor)).status, 403);
    assert.equal((await copy(null)).status, 401);
    assert.equal((await db.query("select count(*)::int n from public.bite_property_audit where entity_id=$1 and action='guest_document_complete'", [documentId])).rows[0].n, 1);
    expectOK(await api(config, privileged, '/storage/v1/object/bite-owner-receipts', { method: 'DELETE', body: { prefixes: [receiptPath] } }), 'Disposable loss of one synthetic private expense receipt');
    assert.equal((await db.query("select count(*)::int n from storage.objects where bucket_id='bite-owner-receipts' and name=$1",[receiptPath])).rows[0].n,0);
    expectDeniedFile(await download(owner,'bite-owner-receipts',receiptPath),'Missing synthetic receipt bytes');
    expectOK(await upload(privileged,'bite-owner-receipts',receiptPath,recoveredEntries[1].bytes),'Restore private receipt bytes without upsert');
    const restoredReceipt = await download(owner,'bite-owner-receipts',receiptPath);
    assert.equal(restoredReceipt.status,200);
    assert.deepEqual(restoredReceipt.bytes,receiptBackup.bytes);
    assert.deepEqual(await receiptRecord(),receiptBefore);
    expectDeniedFile(await download(other,'bite-owner-receipts',receiptPath),'Restored foreign owner receipt denial');
    expectDeniedFile(await download(null,'bite-owner-receipts',receiptPath,'public'),'Restored public receipt denial');
    done('P140 synthetic native encrypted two-bucket byte restore: guest and receipt records unchanged, cross-property/public denial preserved');
    console.log('Synthetic two-object recovery elapsed ms: ' + Math.ceil(performance.now() - recoveryStart));
    done('P140 actual synthetic private byte backup/loss/restore: digest parity, unchanged document record, no duplicate completion, original denial and revoked same-JWT access preserved');
  } finally {
    await rm(recoveryDir, { recursive: true, force: true });
  }
  // Scope: two objects in the same disposable stack; no whole-project
  // recovery, original Storage owner_id/timestamps, actual customer data,
  // production RTO, provider secrets or hosted backup assertion.

  await deniedRpc(config, owner, 'bite_guest_document_command', { ...documentArgs, p_action: 'forget' }, ['22023']);
  expectOK(await api(config, owner, '/storage/v1/object/bite-guest-documents', { method: 'DELETE', body: { prefixes: [begun.object_path] } }), 'Actual guest byte deletion');
  assert.equal((await db.query("select count(*)::int n from storage.objects where bucket_id='bite-guest-documents' and name=$1", [begun.object_path])).rows[0].n, 0);
  await rpc(config, owner, 'bite_guest_document_command', { ...documentArgs, p_action: 'forget' });
  await rpc(config, owner, 'bite_guest_document_command', { ...documentArgs, p_action: 'forget' });
  assert.deepEqual(await rpc(config, owner, 'bite_guest_document_list', { p_property: property, p_guest: guest.id }), []);
  assert.equal((await copy(owner)).status, 404);
  assert.equal((await db.query("select count(*)::int n from public.bite_property_audit where entity_id=$1 and action='guest_document_delete'", [documentId])).rows[0].n, 1);
  done('Actual object deletion must precede idempotent guest metadata retirement and private-copy denial');

  // P120/P121: real owner JWT across all installed review candidates. Keep
  // this fixture after the prior financial, room-food and recovery checks.
  {
    const hrDates=(await db.query("select (date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '1 month')::date::text as first_day, (date_trunc('month',now() at time zone 'Asia/Kolkata')-interval '1 day')::date::text as last_day")).rows[0];
    const hrMonth=hrDates.first_day.slice(0,7);
    const hrWorkspaceArgs={p_property:property,p_restaurant:restaurant,p_from:hrDates.first_day,p_to:today,p_cash_day:today,p_attendance_day:hrDates.first_day,p_month:hrDates.first_day};
    const hrWorkspace=actor=>rpc(config,actor,'owner_operations_workspace',hrWorkspaceArgs);
    const beforeHr=await hrWorkspace(owner);
    assert.equal(beforeHr.accountingReviewVersion,1);
    assert.equal(beforeHr.paidPayrollAdjustmentVersion,1);
    assert.equal(beforeHr.staffPaymentCorrectionVersion,1);
    const hrStaff=(await operation(owner,'staff_save',{name:'Synthetic native payroll review',role:'Chef',joined:hrDates.first_day,salary:'1000',note:'Synthetic disposable HR fixture'})).id;
    const hrAttendance={id:hrStaff,day:hrDates.first_day,status:'Present',inTime:'09:00',outTime:'17:00',note:'Synthetic recorded shift',expectedUpdated:null};
    await operation(owner,'attendance_save',hrAttendance);
    await operation(owner,'payroll_prepare',{month:hrMonth});
    await operation(owner,'payroll_line',{staffId:hrStaff,month:hrMonth,earned:'1000',bonus:'0',deduction:'0',note:'Synthetic reviewed payroll'});
    const approveId=randomUUID(),approvePayload={month:hrMonth,confirmed:'on'};
    const approval=await operation(owner,'payroll_approve',approvePayload,approveId);
    assert.deepEqual(await operation(owner,'payroll_approve',approvePayload,approveId),approval);
    const paidId=randomUUID(),paidPayload={staffId:hrStaff,month:hrMonth,amount:'600',day:today,method:'cash',reference:'SYNTH-NATIVE-HR'};
    const payment=await operation(owner,'salary_payment',paidPayload,paidId);
    assert.deepEqual(await operation(owner,'salary_payment',paidPayload,paidId),payment);
    const activeClosing=(await db.query('select id from public.restaurant_employee_salary_closings where restaurant_id=$1 and employee_id=$2 and period_month=$3 and owner_recalled_at is null',[restaurant,hrStaff,hrDates.first_day])).rows;
    assert.equal(activeClosing.length,1);
    const closingId=activeClosing[0].id;
    const previewArgs={p_property:property,p_restaurant:restaurant,p_closing:closingId,p_gross_paise:40000,p_bonus_paise:0,p_deduction_paise:0};
    const hrSnapshot=async()=>({
      closings:(await db.query('select to_jsonb(c) row from public.restaurant_employee_salary_closings c where employee_id=$1 order by id',[hrStaff])).rows,
      payments:(await db.query('select to_jsonb(p) row from public.restaurant_employee_payments p where employee_id=$1 order by id',[hrStaff])).rows,
      cash:(await db.query('select to_jsonb(c) row from private.owner_cash_closings c where property_id=$1 order by id',[property])).rows,
      review:await accounting(hrDates.first_day,today)
    });
    const before=await hrSnapshot();
    assert.equal(before.payments.length,1);
    const preview=await rpc(config,owner,'owner_paid_payroll_review_v1',previewArgs);
    assert.equal(preview.recorded_paid_paise,'60000');
    assert.equal(preview.proposed_excess_paise,'20000');
    assert.equal(preview.apply_available,false);
    assert.equal(preview.apply_blocker,'excess_payment_review');
    for(const actor of [cashier,other,admin,reception])await deniedRpc(config,actor,'owner_paid_payroll_review_v1',previewArgs);
    const reviewPayload={id:closingId,grossPaise:40000,bonusPaise:0,deductionPaise:0,sourceVersion:preview.source_version,reason:'Synthetic native excess review',reviewed:'on',decision:'record_review'};
    await deniedRpc(config,owner,'owner_operations_command',correctionArgs('paid_payroll_adjustment',{...reviewPayload,decision:'apply_open'}),['23514']);
    await deniedRpc(config,owner,'owner_operations_command',correctionArgs('paid_payroll_adjustment',{...reviewPayload,sourceVersion:'stale'}),['40001']);
    const reviewId=randomUUID(),recorded=await operation(owner,'paid_payroll_adjustment',reviewPayload,reviewId);
    assert.equal(recorded.status,'review_recorded_not_applied');
    assert.equal(recorded.approval_changed,false);
    assert.equal(recorded.payment_changed,false);
    assert.equal(recorded.cash_changed,false);
    assert.deepEqual(await operation(owner,'paid_payroll_adjustment',reviewPayload,reviewId),recorded);
    assert.equal((await db.query("select count(*)::int n from private.owner_operation_requests where request_id=$1 and action='paid_payroll_adjustment'",[reviewId])).rows[0].n,1);
    const after=await hrSnapshot();
    assert.deepEqual(after.closings,before.closings);
    assert.deepEqual(after.payments,before.payments);
    assert.deepEqual(after.cash,before.cash);
    for(const key of ['groups','record_count','period_components'])assert.deepEqual(after.review[key],before.review[key]);
    const afterHr=await hrWorkspace(owner);
    assert.equal(afterHr.accountingReviewVersion,1);
    assert.equal(afterHr.paidPayrollAdjustmentVersion,1);
    assert.ok(afterHr.paidPayrollAdjustmentHistory.some(x=>x.request_id===reviewId));
    const cashierHr=await hrWorkspace(cashier);
    assert.equal(cashierHr.paidPayrollAdjustmentVersion,undefined);
    assert.equal(cashierHr.accountingReviewVersion,undefined);
    done('P120/P121 cross-candidate native JWT payroll: exact salary replay, paid preview, excess and stale denial, audited review replay; immutable payment/cash/accounting and cashier denial');
  }


  // P038/P039: two independently authenticated receptionists review one
  // existing prepaid booking. Use the second synthetic property only, after
  // all preceding accounting and subscription assertions. No real payment.
  {
    const raceGuestProfile={full_name:'Synthetic Concurrent Arrival',phone:'9000000042',address:'Synthetic permanent address',country:'India'};
    const raceGuest=(await propertyCommand(other,otherProperty,'guest_save',raceGuestProfile)).id;
    const raceDocuments=[];
    for(const side of ['front','back']){
      const docId=randomUUID(),args={p_property:otherProperty,p_guest:raceGuest,p_document:docId};
      const details={kind:'masked_id',mime_type:'image/png',byte_size:png.length,redacted_confirmed:true};
      const begun=await rpc(config,other,'bite_guest_document_command',{...args,p_action:'begin',p_details:details});
      expectOK(await upload(other,'bite-guest-documents',begun.object_path),'Synthetic concurrent arrival '+side);
      assert.equal((await rpc(config,other,'bite_guest_document_command',{...args,p_action:'finish',p_details:details})).status,'ready');
      raceDocuments.push(docId);
    }
    const raceDates=(await db.query("select (now() at time zone 'Asia/Kolkata')::date::text arrival,((now() at time zone 'Asia/Kolkata')::date+1)::text departure")).rows[0];
    const reserveSpec={mode:'reserve',...raceDates,arrival_time:'12:00',departure_time:'11:00',rooms:[{room_id:otherRoom,nightly_rate:1735,adults:1,children:0}]};
    const raceQuote=(actor,spec)=>rpc(config,actor,'bite_owner_pro_hotel_quote',{p_property:otherProperty,p_payload:spec});
    const raceArgs=(payload,request=randomUUID())=>({p_property:otherProperty,p_action:'book',p_payload:payload,p_request:request});
    const reservedQuote=await raceQuote(other,reserveSpec);
    const reserved=await rpc(config,other,'bite_owner_pro_hotel_command',raceArgs({guest_id:raceGuest,quote:reserveSpec,quote_hash:reservedQuote.hash,advance:{amount:350,method:'Cash'}}));
    assert.equal(reserved.stays.length,1);
    const reservedStay=reserved.stays[0];
    const receiptSnapshot=async()=> (await db.query("select id,kind,status,method,amount::text as amount from public.bite_folio_entries where folio_id=$1 and kind in ('advance','payment','deposit_hold') order by id",[reservedStay.folio_id])).rows;
    const originalReceipts=await receiptSnapshot();
    assert.equal(originalReceipts.length,1);assert.equal(originalReceipts[0].kind,'advance');assert.equal(originalReceipts[0].status,'confirmed');assert.equal(Number(originalReceipts[0].amount),350);
    const staff=[await account('arrival-reception-a'),await account('arrival-reception-b')];
    const staffGrant=(actor,active)=>rpc(config,other,'bite_save_staff_access',{p_property:otherProperty,p_user:actor.id,p_email:null,p_role:'receptionist',p_active:active,p_permissions:active?['checkin','reservation_entry','guest_entry']:[]});
    const staffWorkspace=actor=>rpc(config,actor,'bite_owner_pro_hotel_workspace',{p_property:otherProperty});
    const arriveSpec={...reserveSpec,mode:'checkin',stay_id:reservedStay.id};
    const raceRegistration={...registration,transport:'Other',id_front:raceDocuments[0],id_back:raceDocuments[1],guest_snapshot:{...raceGuestProfile,email:'',id_type:'Masked ID',id_last4:'1234'},additional_ids:[]};
    const attempts=[];
    for(const actor of staff){
      const grant=await staffGrant(actor,true);
      assert.ok(grant.permissions.includes('checkin'));assert.ok(!grant.permissions.includes('folios')&&!grant.permissions.includes('reporting')&&!grant.permissions.includes('payment_entry'));
      const reviewed=(await staffWorkspace(actor)).stays.find(row=>row.id===reservedStay.id);
      assert.equal(reviewed.status,'reserved');
      const quote=await raceQuote(actor,arriveSpec);
      attempts.push(raceArgs({guest_id:raceGuest,quote:arriveSpec,quote_hash:quote.hash,expected_version:reviewed.owner_pro_version,registration:raceRegistration,advance:{amount:0,method:'Cash'},security:{amount:0,method:'Cash'}}));
    }
    assert.deepEqual(attempts[0].p_payload,attempts[1].p_payload,'Both staff reviewed the exact same reservation version');
    const replies=await Promise.all(staff.map((actor,i)=>api(config,actor,'/rest/v1/rpc/bite_owner_pro_hotel_command',{method:'POST',body:attempts[i]})));
    const winners=replies.map((reply,i)=>({reply,i})).filter(x=>x.reply.ok);
    assert.equal(winners.length,1,'Only one independently authenticated arrival may commit');
    const winner=winners[0],loser=1-winner.i;
    assert.ok(['40001','P0001','23505','23P01'].includes(replies[loser].data?.code),'Stale concurrent arrival must be rejected by the server');
    const result=expectOK(winner.reply,'Winning staff arrival');
    assert.equal(result.stays[0].id,reservedStay.id);assert.equal(result.stays[0].folio_id,reservedStay.folio_id);
    const arrivals=await db.query("select id,status,register_number,checked_in_at from public.bite_stays where property_id=$1 and guest_id=$2",[otherProperty,raceGuest]);
    assert.equal(arrivals.rows.length,1);assert.equal(arrivals.rows[0].id,reservedStay.id);assert.equal(arrivals.rows[0].status,'in_house');assert.ok(Number(arrivals.rows[0].register_number)>0);
    const folios=(await db.query("select id from public.bite_folios where property_id=$1 and stay_id=$2",[otherProperty,reservedStay.id])).rows;
    assert.deepEqual(folios,[{id:reservedStay.folio_id}]);
    const committed=(await db.query("select request_id,created_by from public.bite_property_commands where property_id=$1 and request_id=any($2::uuid[]) order by request_id",[otherProperty,attempts.map(x=>x.p_request)])).rows;
    assert.deepEqual(committed,[{request_id:attempts[winner.i].p_request,created_by:staff[winner.i].id}]);
    const ownerView=await staffWorkspace(other),reloaded=await staffWorkspace(staff[loser]);
    assert.equal(reloaded.stays.find(row=>row.id===reservedStay.id).status,'in_house');
    const folio=ownerView.folios.find(row=>row.id===reservedStay.folio_id);
    assert.equal(Number(folio.totals.paid),350);
    assert.equal(Number(folio.totals.balance),Number(folio.totals.charges)-350);
    assert.deepEqual(await receiptSnapshot(),originalReceipts,'Previously received advance is the original row; no duplicate collection');
    assert.deepEqual(await rpc(config,staff[winner.i],'bite_owner_pro_hotel_command',attempts[winner.i]),result);
    assert.deepEqual((await db.query("select id,status,register_number,checked_in_at from public.bite_stays where property_id=$1 and guest_id=$2",[otherProperty,raceGuest])).rows,arrivals.rows);
    assert.deepEqual(await receiptSnapshot(),originalReceipts);
    for(const actor of staff)await staffGrant(actor,false);
    done('P038/P039 native simultaneous reception: one committed stay/folio/register, stale staff reload, prior advance applied once and winning exact retry unchanged');
  }

  assert.equal((await db.query('select count(*)::int n from vault.secrets')).rows[0].n, 0);
  await evidence('smoke', { status: 'passed', scope: 'disposable native Supabase; synthetic records and PNG only; no provider calls', checks, checksPassed: checks.length, fixtureBytesSha256: sha256(png), realAuth: true, realStorage: true, realEdgeRuntime: true });
} catch (error) {
  await evidence('smoke', { status: 'failed', completedChecks: checks, error: error.message });
  throw error;
} finally {
  await db.end();
}
