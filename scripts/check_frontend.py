#!/usr/bin/env python3
"""Bite static release checks: inline JavaScript syntax + critical product guards."""
from html.parser import HTMLParser
from pathlib import Path
import subprocess
import re
import tempfile

FILES = ("customer.html", "index.html", "delivery.html", "room-qr-card.html", "room-guest.html")

class Scripts(HTMLParser):
    def __init__(self):
        super().__init__()
        self.in_script = False
        self.parts = []
        self.current = []
    def handle_starttag(self, tag, attrs):
        if tag.lower() == "script":
            self.in_script = True
            self.current = []
    def handle_data(self, data):
        if self.in_script:
            self.current.append(data)
    def handle_endtag(self, tag):
        if tag.lower() == "script" and self.in_script:
            code = "".join(self.current).strip()
            if code:
                self.parts.append(code)
            self.in_script = False
            self.current = []

def check(condition, message):
    if not condition:
        raise SystemExit("FAIL: " + message)
    print("PASS: " + message)

for filename in FILES:
    path = Path(filename)
    source = path.read_text(encoding="utf-8")
    parser = Scripts()
    parser.feed(source)
    for index, code in enumerate(parser.parts, 1):
        with tempfile.NamedTemporaryFile("w", suffix=".js", encoding="utf-8") as temp:
            temp.write(code)
            temp.flush()
            result = subprocess.run(["node", "--check", temp.name], text=True, capture_output=True)
            if result.returncode:
                raise SystemExit(f"FAIL: {filename} inline script {index}\n{result.stderr}")
    check(bool(parser.parts), f"{filename}: inline scripts parsed by Node")

customer = Path("customer.html").read_text(encoding="utf-8")
owner = Path("index.html").read_text(encoding="utf-8")
delivery = Path("delivery.html").read_text(encoding="utf-8")

check('id="addrSave"' in customer and "data-aedit" in customer and "data-adelete" in customer and "data-adefault" in customer,
      "Customer can independently save, edit, delete and choose a default address")
check("customer_addresses" in customer and "addrError" in customer,
      "Customer address book is connected to Supabase with visible error handling")
check("resetPasswordForEmail" in customer and "PASSWORD_RECOVERY" in customer and "updateUser({password})" in customer,
      "Customer forgot-password email and recovery-session password update are wired")
check("customerSupportForm" in customer and "customer_support_tickets" in customer and "loadCustomerSupportTickets" in customer,
      "Customer can create and track support tickets from the Account page")
check("restaurantReviews" in customer and "restaurant_review_reports" in customer and "data-report-review" in customer,
      "Customer can read published restaurant reviews and report inappropriate reviews")
check("const platformPages=['overview','restaurants','orders','reconciliation','financials','audit','support','moderation','customers','storefront','platform-commission','platform-reports']" in owner and "loadReviewReportsWorkspace" in owner and "admin_review_review_report" in owner,
      "Platform Admin can moderate customer review reports")
review_report_migration = Path("supabase/20261108190000_bite_customer_review_reporting.sql").read_text(encoding="utf-8")
check("ENABLE ROW LEVEL SECURITY" in review_report_migration and "Customers report published reviews" in review_report_migration and "Hide Review" in review_report_migration,
      "Review reporting is customer-owned and Admin moderation is guarded")
check("const platformPages=['overview','restaurants','orders','reconciliation','financials','audit','support','moderation','customers','storefront','platform-commission','platform-reports']" in owner and "loadSupportWorkspace" in owner and "saveSupportTicket" in owner,
      "Platform Admin has a customer support queue with status and reply controls")
support_migration = Path("supabase/20261108140000_bite_customer_support_tickets.sql").read_text(encoding="utf-8")
check("ENABLE ROW LEVEL SECURITY" in support_migration and "Customers and admins read support tickets" in support_migration and "audit_support_ticket_change" in support_migration,
      "Support tickets are tenant-scoped and their lifecycle is audit logged")
check("if(!recovery&&(!email.includes('@')" in customer and "emailLabel" in customer,
      "Password recovery does not require the email field after the secure reset link returns")
check("bite_storefront" in customer and "bite_prepare_checkout_v2" in customer and "bite-live-verify-checkout" in customer,
      "Customer discovery and guarded checkout RPCs are wired")
check("ownerSettingOpen" in owner and "ownerSettingClose" in owner and "ownerSettingTempClosed" in owner and "ownerSettingDeliveryPaused" in owner,
      "Owner can configure operating hours, temporary closure and delivery pause")
check("function deliveryZoneRestaurantId(){return access.role==='owner'?access.restaurantId:'';}" in owner,
      "Owner delivery zones are scoped to the authenticated restaurant membership")
check("Temporarily closed" in customer and "delivery_paused" in customer,
      "Customer storefront communicates restaurant closure and delivery pause")
availability_migration = Path("supabase/20261108123000_bite_owner_availability_controls.sql").read_text(encoding="utf-8")
check("guard_marketplace_order_availability" in availability_migration and "delivery_paused" in availability_migration and "is_temporarily_closed" in availability_migration,
      "Database order trigger enforces temporary closure and delivery pause")
delivery_handoff_migration = Path("supabase/20261108071031_bite_require_delivery_handoff_and_otp.sql").read_text(encoding="utf-8")
check("OLD.delivery_type = 'delivery' AND NEW.status = 'Handed Over'" in delivery_handoff_migration and "h.is_active" in delivery_handoff_migration and "h.expires_at > now()" in delivery_handoff_migration,
      "Database blocks delivery handover until a valid handoff link exists")
check("OLD.delivery_type = 'delivery' AND NEW.status = 'Completed'" in delivery_handoff_migration and "h.verified_at IS NOT NULL" in delivery_handoff_migration and "customer OTP verification" in delivery_handoff_migration,
      "Database blocks delivery completion until customer OTP verification")
handover_share = owner.split('async function shareDeliveryHandoff(', 1)[1].split('async function shareAndHandOverDelivery', 1)[0]
handover_action = owner.split('async function shareAndHandOverDelivery(', 1)[1].split('async function advanceOrder', 1)[0]
check("if(!confirm(" in handover_action and "shareDeliveryHandoff(id,true)" in handover_action and "confirm_delivery_handoff" in delivery,
      "Owner handover confirmation and customer OTP completion are connected end-to-end")
check("await refreshCheckoutPaymentReadiness()" in customer and "data?.ready!==true" in customer and "checkoutPaymentReady=false" in customer,
      "Customer checkout checks server readiness and fails closed before payment preparation")
owner_page_lists = re.findall(r"const ownerPages=\[([^\]]+)\]", owner)
check(len(owner_page_lists) == 2
      and all("'pos'" in pages and "'owner-settlements'" in pages and "'refunds'" not in pages
              for pages in owner_page_lists)
      and 'data-page="pos"' in owner and 'id="posNewSaleBtn"' in owner
      and "pos:loadPOSWorkspace" in owner and "onclick=\"openOrder()\"" in owner
      and "if(access.role!=='owner'||!access.restaurantId)" in owner
      and "bite_create_counter_pos_visit_v1" in owner
      and "v_order:=public.create_pos_order_with_balance_action" in Path("supabase/migrations/20261117143000_pos_visit_counts_step2.sql").read_text(encoding="utf-8")
      and "v_order:=public.replace_unpaid_pos_order" in Path("supabase/migrations/20261117143000_pos_visit_counts_step2.sql").read_text(encoding="utf-8")
      and "id=\"posWhatsAppConsent\"" in owner,
      "Owner navigation exposes guarded POS & Billing with WhatsApp bill while refunds remain excluded")
check("This account is linked to more than one restaurant" in owner,
      "Ambiguous multi-restaurant Owner accounts are blocked")
check("This restaurant has more than one Owner assignment" in owner,
      "Owner login blocks duplicate Owner assignments for a restaurant")
check("admin_list_owner_assignments" in owner and "admin_resolve_owner_mapping" in owner and "data-resolve-owner" in owner,
      "Platform Admin can inspect and resolve one-Owner-per-restaurant conflicts")
check("DESTRUCTIVE OWNER ACCESS CHANGE" in owner and "removeOtherOwners" in owner and "The action is audit logged" in owner,
      "Admin mapping resolution shows exact destructive impact and audit trail before confirmation")
check("ownerProfileChangeForm" in owner and "ownerBankChangeForm" in owner and "admin_review_restaurant_change_request" in owner,
      "Owner profile and bank changes use Admin approval requests")
check("ownerIdentityApprovalNote" in owner and "restaurant_change_requests" in owner,
      "Restaurant identity changes are routed through the approval request UI")
change_migration = Path("supabase/20261108150000_bite_restaurant_change_request_approval.sql").read_text(encoding="utf-8")
check("prevent_unapproved_restaurant_identity_change" in change_migration and "restaurant_payout_profiles" in change_migration and "admin_review_restaurant_change_request" in change_migration and "ENABLE ROW LEVEL SECURITY" in change_migration,
      "Identity changes are database-guarded and payout details require Admin approval")
owner_mapping_migration = Path("supabase/20261108130000_bite_admin_owner_mapping_resolution.sql").read_text(encoding="utf-8")
check("platform_audit_logs" in owner_mapping_migration and "owner_mapping_resolved" in owner_mapping_migration,
      "Owner mapping changes are recorded in the database Platform Audit Log")
check("if(ooo)ooo.textContent=String(onlineToday);" in owner and "String(onlineToday.length)" not in owner,
      "Owner online-order KPI renders its numeric count without undefined")
check("const liveOrders=dashboardOrders.filter(o=>!o.isDemo)" in owner and "verifiedPaidSales" in owner and "customer_payable_amount" in owner and "money(verifiedPaidSales)" in owner,
      "Owner and Admin sales KPIs exclude demo and unpaid orders")
check("if(c.includes('bite demo simulation'))return 'website';" in owner and "DEMO ONLY" in owner,
      "Monthly demo orders appear in the website order board with a clear DEMO ONLY marker")
check("data-owner-dashboard" in owner and "data-platform-dashboard" in owner,
      "Owner and Platform Admin workspaces are separate")
check("document.querySelectorAll('#platformRestaurantManager').forEach(e=>e.style.display=role==='super_admin'?'':'none')" in owner,
      "Platform-wide restaurant network is hidden from tenant Owner accounts")
check("loadPOSWorkspace()" in owner and "loadTablesWorkspace()" in owner and "loadCashbookWorkspace()" in owner and "loadPurchaseWorkspace()" in owner and "loadInventoryWorkspace()" in owner and "loadHRWorkspace()" in owner,
      "Owner overview provides quick actions into POS, tables, cashbook, purchases, inventory and HR")
check('#mainApp[style*="display:none"]{display:none!important}' in owner,
      "Owner and Admin workspace remains hidden before authentication at mobile widths")
check("const platformPages=['overview','restaurants','orders','reconciliation','financials','audit','support','moderation','customers','storefront','platform-commission','platform-reports']" in owner and "loadAuditLogWorkspace" in owner and "platform_audit_logs" in owner,
      "Platform Admin audit log viewer is available only in the Admin workspace")
check("setRestaurantApproval" in owner and "onboardingStatus" in owner,
      "Platform Admin has explicit restaurant approve/reject/suspend/reactivate controls")
check("window.BiteHospitality?.routeList(access)||" in owner and "(access.role==='owner'?ownerPages:access.role==='super_admin'?platformPages:[])" in owner and "if(!allowed.includes(id))id='overview'" in owner,
      "Owner route guard allows supported restaurant operations and blocks disabled or Platform Admin pages")
blocked_pos_handler = "Manual POS / offline order entry Bite ke initial marketplace version mein enabled nahi hai." in owner
guarded_pos_handler = "if(!['owner','manager'].includes(access.role))" in owner and "if(!access.restaurantId||document.getElementById('orderRestaurant').value!==access.restaurantId)" in owner
check(blocked_pos_handler or guarded_pos_handler,
      "Legacy POS submit is disabled or restricted to the assigned restaurant Owner/Manager")
check('id="pos">' in owner and 'id="posNewSaleBtn"' in owner
      and "onclick=\"openOrder()\"" in owner
      and re.search(r"async function openOrder\(\)\s*\{\s*if\s*\(access\.role\s*!==\s*'owner'\s*\|\|\s*!access\.restaurantId\)", owner) is not None
      and "bite_create_counter_pos_visit_v1" in owner
      and "v_order:=public.create_pos_order_with_balance_action" in Path("supabase/migrations/20261117143000_pos_visit_counts_step2.sql").read_text(encoding="utf-8")
      and 'id="posWhatsAppConsent"' in owner,
      "Owner POS page provides an enabled, role-guarded sales form with optional WhatsApp bill")
check("deliveryType:x.delivery_type" in owner and "shareDeliveryHandoff" in owner,
      "Owner order model carries delivery type for delivery handoff actions")
# Sharing alone must not mark an order physically handed over.
handover_guard = re.search(r"if\(commitHandover\)\{\s*const \{data:changed,error:statusError\}=await sb\.from\('orders'\)\.update\(\{status:'Handed Over'", handover_share)
check(handover_guard is not None
      and "commitHandover=false" in owner
      and handover_share.find("sb.rpc('create_delivery_handoff'") >= 0
      and handover_share.find("sb.rpc('create_delivery_handoff'") < handover_guard.start()
      and handover_share.find("openDeliveryWhatsAppShare(message,waUrl,shareCurrent,commitHandover)") > handover_guard.end()
      and ".eq('restaurant_id',shareRestaurant).eq('status','Ready')" in handover_share
      and "if(statusError||!changed)throw" in handover_share
      and handover_share.count("update({status:'Handed Over'") == 1
      and handover_share.count("if(!shareCurrent())return false;") >= 2
      and "window.open('about:blank'" not in handover_share and "BiteDeliveryShare" in owner,
      "Delivery sharing is session-scoped; physical handover requires explicit confirmation and a guarded Ready transition")
owner_order_step = Path("assets/owner-orders-workspace.js").read_text(encoding="utf-8")
old_order_guard = ("o.status==='Handed Over'&&a[0]==='Completed'" in owner and "o.status==='Ready'&&a[0]==='Handed Over'" in owner)
new_order_guard = (
    "BiteOwnerOrders.nextStep(o)" in owner
    and "case 'Ready':return order.deliveryType==='delivery'" in owner_order_step
    and "case 'Handed Over':return order.deliveryType==='delivery'" in owner_order_step
    and "?null:{key:'Completed',label:'Complete pickup'}" in owner_order_step
    and "next.key==='share_handover'" in owner
    and "shareAndHandOverDelivery(" in owner
    and "confirm_delivery_handoff" in delivery
)
check(old_order_guard or new_order_guard,
      "Delivery orders cannot bypass OTP completion or handoff-link creation")
owner_burst = Path("assets/owner-order-burst.js").read_text(encoding="utf-8")
owner_alert_scoped = (
    "orderChannelKey(order.channel)==='website'" in owner
    or (
        "BiteOwnerOrderBurst.createTracker()" in owner
        and "ownerOrderBurstTracker.reconcile(" in owner and "BiteOwnerOrderBurst.paidOrderIds(state.financials,restaurantId)" in owner
        and "channel.includes('own platform')" in owner_burst
        and "channel.includes('website')" in owner_burst
        and "!channel.includes('zomato')&&!channel.includes('swiggy')" in owner_burst
        and "order.isDemo!==true" in owner_burst
        and "rid===restaurantId" in owner_burst
    )
)
check(owner_alert_scoped and "['website','zomato','swiggy']" not in owner,
      "Owner new-order alerts are limited to BITE website orders")
check("isDemo:!!x.is_demo" in owner and "biteDemoBanner" in owner,
      "Simulated order records are explicitly marked in the Owner workspace")
check("get_delivery_handoff" in delivery and "confirm_delivery_handoff" in delivery,
      "Delivery link and OTP confirmation RPCs are wired")
for filename, source in (("customer.html", customer), ("index.html", owner), ("delivery.html", delivery)):
    check("service_role" not in source.lower() and "sb_secret_" not in source,
          f"{filename}: no service-role or Supabase secret key literal exposed")
print("Bite static QA passed.")


# Cancellation request and refund safety regression checks
cancellation_migration = Path("supabase/20261108071820_bite_owner_only_cancellation_decisions.sql").read_text(encoding="utf-8")
check("Only the restaurant Owner can approve or reject a cancellation request" in cancellation_migration,
      "Cancellation approval and rejection are restricted to the restaurant Owner")
check("restaurant_customer_order_requests_one_pending_cancel" in cancellation_migration and "A cancellation request is already pending" in cancellation_migration,
      "A customer cannot create duplicate pending cancellation requests for one order")
check("canDecideCancellation=access.role==='owner'" in owner and "(isCancel?canDecideCancellation:canRespond)" in owner,
      "Owner dashboard exposes cancellation decisions only to Owner; managers retain complaint handling")
refund_tracker = Path("assets/customer-refund-tracker.js").read_text(encoding="utf-8")
check("BiteRefundTracker?.details" in customer
      and "target.innerHTML=refundCard+itemCard+activity" in customer
      and "provider==='SUCCESS'&&confirmed" in refund_tracker
      and "provider_checked_at" in refund_tracker
      and "Cashfree refund ID (not bank UTR)" in refund_tracker
      and "Refund processed" in refund_tracker,
      "Customer refund is provider-verified before SUCCESS and never claims bank credit")
check("Refund is not marked paid: provider confirmation is required" in owner,
      "Owner cancellation response does not claim refund success")


# Customer review visibility and strict role separation regression checks
check('data-owner-review-workspace' in owner and "e.style.display=role==='owner'?'':'none'" in owner,
      "Customer review management is visible only in the Restaurant Owner workspace")
check("function currentOwnerReviewScope()" in owner and "access.role==='owner'&&currentUser?.id&&access.restaurantId" in owner and ".eq('restaurant_id',rid)" in owner and "currentOwnerReviewScope()===scope" in owner,
      "Owner review workspace loads only its own restaurant reviews")
check("Save hidden reply" not in owner and "access.role!=='owner'||!access.restaurantId" in owner,
      "Owner cannot hide customer reviews and reply action is owner-only")
check("p_publish:true" in owner and "Reply to customer" in owner,
      "Owner can respond without changing customer review visibility")


# Platform Admin must not inherit restaurant-operator write permissions.
platform_role_migration = Path("supabase/20261108073410_bite_platform_admin_tenant_write_boundaries.sql").read_text(encoding="utf-8")
check("SELECT NOT public.is_platform_admin()" in platform_role_migration and "CREATE OR REPLACE FUNCTION public.has_restaurant_role" in platform_role_migration,
      "Platform Admin identity cannot inherit Owner/Manager permissions from a legacy restaurant membership")
check("platform admins can manage all orders" in platform_role_migration and "platform admins read all orders" in platform_role_migration,
      "Platform Admin order access is read-only at the database policy layer")
check("replace(v_policy.qual, 'is_platform_admin()', 'false')" in platform_role_migration and "tablename NOT IN" in platform_role_migration,
      "Platform Admin is removed from restaurant operational write policies while Owner/Manager access remains")


# Marketplace orders are customer-created and must remain auditable.
order_boundary_migration = Path("supabase/20261108073727_bite_lock_marketplace_order_mutations.sql").read_text(encoding="utf-8")
check('DROP POLICY IF EXISTS "members can create orders"' in order_boundary_migration and 'DROP POLICY IF EXISTS "owners can delete orders"' in order_boundary_migration,
      "Restaurant members cannot directly create or delete marketplace orders")
check("guard_owner_order_mutable_fields" in order_boundary_migration and "to_jsonb(NEW) - ARRAY['status','status_note']" in order_boundary_migration,
      "Restaurant Owner order updates are limited to valid status and status-note changes")


# Platform Admin may approve partner records, but cannot operate restaurant settings.
const_restaurant_boundary_migration = Path("supabase/20261108073940_bite_restaurant_settings_role_boundary.sql").read_text(encoding="utf-8")
check("guard_restaurant_platform_admin_operational_fields" in const_restaurant_boundary_migration and "Only the Restaurant Owner can change operating settings." in const_restaurant_boundary_migration,
      "Platform Admin cannot change restaurant operating settings reserved for the Owner")


# Review writes are RPC-only; customer cannot forge replies or hide reviews through table writes.
review_mutation_migration = Path("supabase/20261108073950_bite_lock_customer_review_mutations.sql").read_text(encoding="utf-8")
check('DROP POLICY IF EXISTS "customers create own restaurant reviews"' in review_mutation_migration and "REVOKE INSERT, UPDATE, DELETE ON TABLE public.restaurant_reviews" in review_mutation_migration,
      "Customer review creation and owner/admin moderation are restricted to validated RPCs")
check("Review publish ho gaya. Restaurant Owner ab iska reply de sakta hai." in customer and "Completed-order verified customer reviews dekhein aur reply dein." in owner,
      "Customer and Owner review messages match automatic publication flow")
