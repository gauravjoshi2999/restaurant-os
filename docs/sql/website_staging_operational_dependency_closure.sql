-- BITE closed hosted QA staging only; NEVER apply to production/recovery.
-- Exact structural and function extracts from source fixture eaceb8968ad4854d5b942149193005cac267ff4c.
-- No fixture replay or guard bypass. All new contracts remain locked until the
-- reviewed release deltas, required triggers and authenticated acceptance are cleared.
-- No seeds, business writes, active provider dispatch or existing relation changes.
BEGIN;
SET LOCAL lock_timeout='2s';
SET LOCAL statement_timeout='120s';
SET LOCAL search_path=pg_catalog,public;
SET LOCAL check_function_bodies=true;
DO $guard$
BEGIN
 IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17
 OR to_regprocedure('bite_partner_stage_private.owner_scope(uuid)') IS NULL
 OR to_regclass('bite_partner_stage_private.website_owner_identity') IS NULL
 OR to_regprocedure('private.bite_front_desk_command(uuid,text,jsonb,uuid)') IS NULL
 OR (SELECT count(*) FROM bite_partner_stage_private.website_owner_identity)<>1
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_property_members)
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 OR EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE (ns.nspname||'.'||c.relname)=ANY(ARRAY['private.bite_hotel_credit_approvals','public.bite_cashier_outlet_grants','public.bite_coupons','public.bite_daily_book_entries','public.bite_live_checkout_intents','public.bite_payment_account_notes','public.bite_refund_jobs','public.customer_addresses','public.platform_settings','public.restaurant_cashbook_closings','public.restaurant_cashbook_manual_entries','public.restaurant_change_requests','public.restaurant_customer_ledger_entries','public.restaurant_employee_payments','public.restaurant_employees','public.restaurant_purchases','public.restaurant_supplier_payments','public.restaurant_suppliers','public.restaurant_cashbook_entries']::text[]))
 OR EXISTS(SELECT 1 FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE (ns.nspname||'.'||p.proname)=ANY(ARRAY['public.has_restaurant_role','public.is_restaurant_member','public.is_restaurant_public','private.bite_restaurant_staff_can','private.bite_apply_bill_tax','private.bite_hotel_credit_candidate','private.bite_hotel_credit_checkout','private.bite_hotel_credit_receipt','private.bite_invoice_gst','private.bite_next_invoice_number','private.bite_policy_quote','private.bite_policy_valid','private.bite_property_command_before_staff_permissions','private.bite_property_command','private.bite_property_report_before_remaining','private.bite_property_report','private.bite_record_staff_property_expense','private.bite_save_staff_access','private.bite_split_invoice','private.bite_validate_foreign_details','private.create_order_with_items_and_table','public.create_order_financial_snapshot','public.create_pos_order_with_payment','private.bite_hotel_account_command_before_staff_permissions','private.bite_hotel_account_command','public.bite_property_command','public.bite_family_booking','public.bite_booking_with_deposit','public.bite_save_staff_access','public.bite_property_report']::text[]))
 THEN RAISE EXCEPTION 'Not the exact isolated website staging predecessor'; END IF;
END $guard$;
CREATE TABLE "private"."bite_hotel_credit_approvals" (
  "property_id" uuid NOT NULL,
  "folio_id" uuid NOT NULL,
  "approved_balance" numeric(14,2) NOT NULL,
  "due_date" date NOT NULL,
  "reason" text NOT NULL,
  "approved_by" uuid NOT NULL,
  "approved_at" timestamp with time zone NOT NULL,
  "request_id" uuid NOT NULL
);
CREATE TABLE "public"."bite_cashier_outlet_grants" (
  "property_id" uuid NOT NULL,
  "user_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL
);
CREATE TABLE "public"."bite_coupons" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid,
  "code" text NOT NULL,
  "title" text NOT NULL,
  "discount_type" text NOT NULL,
  "discount_value" numeric(12,2) NOT NULL,
  "max_discount" numeric(12,2),
  "minimum_order" numeric(12,2) NOT NULL,
  "starts_at" timestamp with time zone NOT NULL,
  "ends_at" timestamp with time zone NOT NULL,
  "is_active" boolean NOT NULL,
  "total_limit" integer,
  "per_customer_limit" integer NOT NULL,
  "terms" text NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."bite_daily_book_entries" (
  "id" uuid NOT NULL,
  "property_id" uuid NOT NULL,
  "entry_date" date NOT NULL,
  "kind" text NOT NULL,
  "category" text NOT NULL,
  "description" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "method" text NOT NULL,
  "account_note" text NOT NULL,
  "staff_name" text NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."bite_live_checkout_intents" (
  "id" uuid NOT NULL,
  "customer_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "amount" numeric(12,2) NOT NULL,
  "currency" text NOT NULL,
  "status" text NOT NULL,
  "provider_order_id" text,
  "activated_order_id" uuid,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL,
  "delivery_type" text,
  "address_id" uuid,
  "customer_note" text,
  "items" jsonb,
  "food_subtotal" numeric(12,2),
  "delivery_fee" numeric(12,2),
  "priced_items" jsonb,
  "coupon_id" uuid,
  "coupon_code" text,
  "discount_amount" numeric(12,2) NOT NULL,
  "discount_sponsor" text,
  "checkout_key" uuid,
  "address_snapshot" jsonb,
  "customer_snapshot" jsonb,
  "commission_rate_snapshot" numeric(8,2),
  "provider_attempted_at" timestamp with time zone,
  "pricing_version" smallint NOT NULL,
  "variant_priced_items" jsonb,
  "pricing_schema_version" smallint NOT NULL,
  "scheduled_for" timestamp with time zone,
  "confirmation_required" boolean NOT NULL
);
CREATE TABLE "public"."bite_payment_account_notes" (
  "property_id" uuid NOT NULL,
  "source_type" text NOT NULL,
  "source_id" uuid NOT NULL,
  "account_note" text NOT NULL
);
CREATE TABLE "public"."bite_refund_jobs" (
  "id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "customer_id" uuid,
  "amount" numeric(12,2) NOT NULL,
  "reason" text NOT NULL,
  "status" text NOT NULL,
  "provider_refund_id" text NOT NULL,
  "provider_status" text,
  "approved_by" uuid,
  "approved_at" timestamp with time zone,
  "provider_checked_at" timestamp with time zone,
  "attempts" integer NOT NULL,
  "last_error" text,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL,
  "auto_authorized_at" timestamp with time zone,
  "auto_rule" text
);
CREATE TABLE "public"."customer_addresses" (
  "id" uuid NOT NULL,
  "customer_id" uuid NOT NULL,
  "label" text NOT NULL,
  "recipient_name" text NOT NULL,
  "recipient_phone" text NOT NULL,
  "address_line" text NOT NULL,
  "landmark" text,
  "city" text NOT NULL,
  "state" text NOT NULL,
  "postal_code" text,
  "latitude" double precision,
  "longitude" double precision,
  "is_default" boolean NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."platform_settings" (
  "id" smallint NOT NULL,
  "default_commission_rate" numeric(5,2) NOT NULL,
  "updated_at" timestamp with time zone NOT NULL,
  "updated_by" uuid
);
CREATE TABLE "public"."restaurant_cashbook_closings" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "close_date" date NOT NULL,
  "opening_cash" numeric(14,2) NOT NULL,
  "cash_in" numeric(14,2) NOT NULL,
  "cash_out" numeric(14,2) NOT NULL,
  "expected_cash" numeric(14,2) NOT NULL,
  "counted_cash" numeric(14,2) NOT NULL,
  "difference" numeric(14,2) NOT NULL,
  "notes" text,
  "closed_by" uuid NOT NULL,
  "closed_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_cashbook_manual_entries" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "entry_date" date NOT NULL,
  "direction" text NOT NULL,
  "category" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "payment_method" text NOT NULL,
  "description" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_change_requests" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "requested_by" uuid NOT NULL,
  "request_type" text NOT NULL,
  "proposed_values" jsonb NOT NULL,
  "status" text NOT NULL,
  "reviewed_by" uuid,
  "reviewed_at" timestamp with time zone,
  "review_note" text,
  "created_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_customer_ledger_entries" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "customer_id" uuid NOT NULL,
  "entry_date" date NOT NULL,
  "entry_type" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "payment_method" text,
  "reference" text,
  "description" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "receipt_request_id" uuid
);
CREATE TABLE "public"."restaurant_employee_payments" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "employee_id" uuid NOT NULL,
  "payment_date" date NOT NULL,
  "period_month" date,
  "payment_type" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "payment_method" text NOT NULL,
  "reference" text,
  "notes" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_employees" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "employee_code" text,
  "full_name" text NOT NULL,
  "phone" text,
  "position" text,
  "joining_date" date NOT NULL,
  "salary_amount" numeric(14,2) NOT NULL,
  "salary_period" text NOT NULL,
  "status" text NOT NULL,
  "notes" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_purchases" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "supplier_id" uuid,
  "supplier_name_snapshot" text,
  "purchase_date" date NOT NULL,
  "invoice_number" text,
  "total_amount" numeric(14,2) NOT NULL,
  "paid_amount" numeric(14,2) NOT NULL,
  "payment_method" text NOT NULL,
  "notes" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_supplier_payments" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "purchase_id" uuid NOT NULL,
  "payment_date" date NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "method" text NOT NULL,
  "reference" text NOT NULL,
  "request_id" uuid NOT NULL,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);
CREATE TABLE "public"."restaurant_suppliers" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "name" text NOT NULL,
  "phone" text,
  "address" text,
  "notes" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL
);
ALTER TABLE private.bite_hotel_credit_approvals ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE private.bite_hotel_credit_approvals FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.bite_cashier_outlet_grants ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_cashier_outlet_grants FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.bite_coupons ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_coupons FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.bite_daily_book_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_daily_book_entries FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.bite_live_checkout_intents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_live_checkout_intents FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.bite_payment_account_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_payment_account_notes FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.bite_refund_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.bite_refund_jobs FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.customer_addresses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_addresses FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.platform_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_settings FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.restaurant_cashbook_closings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_cashbook_closings FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.restaurant_cashbook_manual_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_cashbook_manual_entries FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.restaurant_change_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_change_requests FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.restaurant_customer_ledger_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_customer_ledger_entries FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.restaurant_employee_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_employee_payments FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.restaurant_employees ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_employees FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.restaurant_purchases ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_purchases FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.restaurant_supplier_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_supplier_payments FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE public.restaurant_suppliers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_suppliers FROM PUBLIC,anon,authenticated,service_role;
ALTER TABLE "private"."bite_hotel_credit_approvals" ALTER COLUMN "approved_at" SET DEFAULT now();
ALTER TABLE "public"."bite_coupons" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_coupons" ALTER COLUMN "minimum_order" SET DEFAULT 0;
ALTER TABLE "public"."bite_coupons" ALTER COLUMN "starts_at" SET DEFAULT now();
ALTER TABLE "public"."bite_coupons" ALTER COLUMN "is_active" SET DEFAULT true;
ALTER TABLE "public"."bite_coupons" ALTER COLUMN "per_customer_limit" SET DEFAULT 1;
ALTER TABLE "public"."bite_coupons" ALTER COLUMN "terms" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_coupons" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."bite_coupons" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_daily_book_entries" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_daily_book_entries" ALTER COLUMN "account_note" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_daily_book_entries" ALTER COLUMN "staff_name" SET DEFAULT ''::text;
ALTER TABLE "public"."bite_daily_book_entries" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_live_checkout_intents" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_live_checkout_intents" ALTER COLUMN "currency" SET DEFAULT 'INR'::text;
ALTER TABLE "public"."bite_live_checkout_intents" ALTER COLUMN "status" SET DEFAULT 'awaiting_payment'::text;
ALTER TABLE "public"."bite_live_checkout_intents" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_live_checkout_intents" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."bite_live_checkout_intents" ALTER COLUMN "discount_amount" SET DEFAULT 0;
ALTER TABLE "public"."bite_live_checkout_intents" ALTER COLUMN "pricing_version" SET DEFAULT 2;
ALTER TABLE "public"."bite_live_checkout_intents" ALTER COLUMN "pricing_schema_version" SET DEFAULT 1;
ALTER TABLE "public"."bite_live_checkout_intents" ALTER COLUMN "confirmation_required" SET DEFAULT true;
ALTER TABLE "public"."bite_refund_jobs" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."bite_refund_jobs" ALTER COLUMN "status" SET DEFAULT 'pending_approval'::text;
ALTER TABLE "public"."bite_refund_jobs" ALTER COLUMN "attempts" SET DEFAULT 0;
ALTER TABLE "public"."bite_refund_jobs" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."bite_refund_jobs" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."customer_addresses" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."customer_addresses" ALTER COLUMN "label" SET DEFAULT 'Home'::text;
ALTER TABLE "public"."customer_addresses" ALTER COLUMN "state" SET DEFAULT 'Rajasthan'::text;
ALTER TABLE "public"."customer_addresses" ALTER COLUMN "is_default" SET DEFAULT false;
ALTER TABLE "public"."customer_addresses" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."customer_addresses" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."platform_settings" ALTER COLUMN "id" SET DEFAULT 1;
ALTER TABLE "public"."platform_settings" ALTER COLUMN "default_commission_rate" SET DEFAULT 10.00;
ALTER TABLE "public"."platform_settings" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_cashbook_closings" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_cashbook_closings" ALTER COLUMN "opening_cash" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_cashbook_closings" ALTER COLUMN "cash_in" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_cashbook_closings" ALTER COLUMN "cash_out" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_cashbook_closings" ALTER COLUMN "expected_cash" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_cashbook_closings" ALTER COLUMN "closed_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_cashbook_closings" ALTER COLUMN "closed_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ALTER COLUMN "entry_date" SET DEFAULT CURRENT_DATE;
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_change_requests" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_change_requests" ALTER COLUMN "status" SET DEFAULT 'Pending'::text;
ALTER TABLE "public"."restaurant_change_requests" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_customer_ledger_entries" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_customer_ledger_entries" ALTER COLUMN "entry_date" SET DEFAULT CURRENT_DATE;
ALTER TABLE "public"."restaurant_customer_ledger_entries" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_customer_ledger_entries" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_employee_payments" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_employee_payments" ALTER COLUMN "payment_date" SET DEFAULT CURRENT_DATE;
ALTER TABLE "public"."restaurant_employee_payments" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_employee_payments" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_employees" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_employees" ALTER COLUMN "joining_date" SET DEFAULT CURRENT_DATE;
ALTER TABLE "public"."restaurant_employees" ALTER COLUMN "salary_amount" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_employees" ALTER COLUMN "salary_period" SET DEFAULT 'Monthly'::text;
ALTER TABLE "public"."restaurant_employees" ALTER COLUMN "status" SET DEFAULT 'Active'::text;
ALTER TABLE "public"."restaurant_employees" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_employees" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_employees" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_purchases" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_purchases" ALTER COLUMN "purchase_date" SET DEFAULT CURRENT_DATE;
ALTER TABLE "public"."restaurant_purchases" ALTER COLUMN "total_amount" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_purchases" ALTER COLUMN "paid_amount" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_purchases" ALTER COLUMN "payment_method" SET DEFAULT 'Unpaid'::text;
ALTER TABLE "public"."restaurant_purchases" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_purchases" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_purchases" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_supplier_payments" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_supplier_payments" ALTER COLUMN "reference" SET DEFAULT ''::text;
ALTER TABLE "public"."restaurant_supplier_payments" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_supplier_payments" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_suppliers" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_suppliers" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_suppliers" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_suppliers" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "private"."bite_hotel_credit_approvals" ADD CONSTRAINT "bite_hotel_credit_approvals_approved_balance_check" CHECK (approved_balance > 0::numeric);
ALTER TABLE "private"."bite_hotel_credit_approvals" ADD CONSTRAINT "bite_hotel_credit_approvals_pkey" PRIMARY KEY (property_id, folio_id);
ALTER TABLE "private"."bite_hotel_credit_approvals" ADD CONSTRAINT "bite_hotel_credit_approvals_property_id_request_id_key" UNIQUE (property_id, request_id);
ALTER TABLE "private"."bite_hotel_credit_approvals" ADD CONSTRAINT "bite_hotel_credit_approvals_reason_check" CHECK (length(TRIM(BOTH FROM reason)) >= 10 AND length(TRIM(BOTH FROM reason)) <= 250);
ALTER TABLE "public"."bite_cashier_outlet_grants" ADD CONSTRAINT "bite_cashier_outlet_grants_pkey" PRIMARY KEY (property_id, user_id, restaurant_id);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupon_finite" CHECK ((discount_value::text <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text])) AND (COALESCE(max_discount::text, ''::text) <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text])) AND (minimum_order::text <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text])));
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_check" CHECK (ends_at > starts_at);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_check1" CHECK (discount_type <> 'percent'::text OR discount_value <= 100::numeric);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_code_check" CHECK (code ~ '^[A-Z0-9]{3,24}$'::text);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_code_key" UNIQUE (code);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_discount_type_check" CHECK (discount_type = ANY (ARRAY['percent'::text, 'fixed'::text]));
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_discount_value_check" CHECK (discount_value > 0::numeric);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_max_discount_check" CHECK (max_discount > 0::numeric);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_minimum_order_check" CHECK (minimum_order >= 0::numeric);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_per_customer_limit_check" CHECK (per_customer_limit >= 1 AND per_customer_limit <= 100);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_terms_check" CHECK (length(terms) <= 1000);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_title_check" CHECK (length(title) >= 3 AND length(title) <= 100);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_total_limit_check" CHECK (total_limit > 0);
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_account_note_check" CHECK (length(account_note) <= 80);
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_category_check" CHECK (length(category) >= 1 AND length(category) <= 80);
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_description_check" CHECK (length(description) >= 1 AND length(description) <= 250);
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_kind_check" CHECK (kind = ANY (ARRAY['income'::text, 'expense'::text, 'staff_advance'::text, 'salary_expense'::text, 'salary_payment'::text, 'opening'::text, 'transfer_in'::text, 'transfer_out'::text]));
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_method_check" CHECK (method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Non-cash'::text]));
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_staff_name_check" CHECK (length(staff_name) <= 120);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_checkout_pricing_schema_version" CHECK (pricing_schema_version = ANY (ARRAY[1, 2]));
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_intent_prices_finite" CHECK ((amount::text <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text])) AND (COALESCE(food_subtotal::text, ''::text) <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text])) AND (COALESCE(delivery_fee::text, ''::text) <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text])) AND (discount_amount::text <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text])));
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_activated_order_id_key" UNIQUE (activated_order_id);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_currency_check" CHECK (currency = 'INR'::text);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_delivery_type_check" CHECK (delivery_type = ANY (ARRAY['pickup'::text, 'delivery'::text]));
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_discount_amount_check" CHECK (discount_amount >= 0::numeric);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_discount_sponsor_check" CHECK (discount_sponsor = ANY (ARRAY['restaurant'::text, 'platform'::text]));
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_provider_order_id_key" UNIQUE (provider_order_id);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_status_check" CHECK (status = ANY (ARRAY['awaiting_payment'::text, 'payment_verified'::text, 'activated'::text, 'expired'::text, 'failed'::text]));
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_pricing_version_guard" CHECK (pricing_version = ANY (ARRAY[2, 3]));
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_v3_requires_snapshot" CHECK (pricing_version <> 3 OR variant_priced_items IS NOT NULL);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_variant_items_shape" CHECK (variant_priced_items IS NULL OR jsonb_typeof(variant_priced_items) = 'array'::text AND jsonb_array_length(variant_priced_items) >= 1 AND jsonb_array_length(variant_priced_items) <= 50);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_intent_activation_consistency" CHECK ((status = 'activated'::text) = (activated_order_id IS NOT NULL));
ALTER TABLE "public"."bite_payment_account_notes" ADD CONSTRAINT "bite_payment_account_notes_account_note_check" CHECK (length(account_note) >= 1 AND length(account_note) <= 80);
ALTER TABLE "public"."bite_payment_account_notes" ADD CONSTRAINT "bite_payment_account_notes_pkey" PRIMARY KEY (property_id, source_type, source_id);
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_amount_check" CHECK (amount > 0::numeric AND (amount::text <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text])));
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_auto_rule_check" CHECK (auto_rule IS NULL OR (auto_rule = ANY (ARRAY['CUSTOMER_BEFORE_ACCEPTANCE'::text, 'RESTAURANT_REJECTED'::text, 'OWNER_ACCEPTED_CANCELLATION'::text])));
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_order_id_key" UNIQUE (order_id);
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_provider_refund_id_key" UNIQUE (provider_refund_id);
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_status_check" CHECK (status = ANY (ARRAY['pending_approval'::text, 'approved'::text, 'processing'::text, 'submitted'::text, 'succeeded'::text, 'failed'::text, 'rejected'::text]));
ALTER TABLE "public"."customer_addresses" ADD CONSTRAINT "customer_addresses_check" CHECK (latitude IS NULL AND longitude IS NULL OR latitude >= '-90'::integer::double precision AND latitude <= 90::double precision AND longitude >= '-180'::integer::double precision AND longitude <= 180::double precision);
ALTER TABLE "public"."customer_addresses" ADD CONSTRAINT "customer_addresses_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."platform_settings" ADD CONSTRAINT "platform_settings_default_commission_rate_check" CHECK (default_commission_rate >= 0::numeric AND default_commission_rate <= 100::numeric);
ALTER TABLE "public"."platform_settings" ADD CONSTRAINT "platform_settings_id_check" CHECK (id = 1);
ALTER TABLE "public"."platform_settings" ADD CONSTRAINT "platform_settings_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_cashbook_closings" ADD CONSTRAINT "restaurant_cashbook_closings_cash_in_check" CHECK (cash_in >= 0::numeric);
ALTER TABLE "public"."restaurant_cashbook_closings" ADD CONSTRAINT "restaurant_cashbook_closings_cash_out_check" CHECK (cash_out >= 0::numeric);
ALTER TABLE "public"."restaurant_cashbook_closings" ADD CONSTRAINT "restaurant_cashbook_closings_counted_cash_check" CHECK (counted_cash >= 0::numeric);
ALTER TABLE "public"."restaurant_cashbook_closings" ADD CONSTRAINT "restaurant_cashbook_closings_opening_cash_check" CHECK (opening_cash >= 0::numeric);
ALTER TABLE "public"."restaurant_cashbook_closings" ADD CONSTRAINT "restaurant_cashbook_closings_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_cashbook_closings" ADD CONSTRAINT "restaurant_cashbook_closings_restaurant_id_close_date_key" UNIQUE (restaurant_id, close_date);
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ADD CONSTRAINT "restaurant_cashbook_manual_entries_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ADD CONSTRAINT "restaurant_cashbook_manual_entries_category_check" CHECK (length(btrim(category)) >= 1 AND length(btrim(category)) <= 80);
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ADD CONSTRAINT "restaurant_cashbook_manual_entries_direction_check" CHECK (direction = ANY (ARRAY['in'::text, 'out'::text]));
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ADD CONSTRAINT "restaurant_cashbook_manual_entries_payment_method_check" CHECK (payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text]));
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ADD CONSTRAINT "restaurant_cashbook_manual_entries_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_change_requests" ADD CONSTRAINT "restaurant_change_requests_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_change_requests" ADD CONSTRAINT "restaurant_change_requests_proposed_values_check" CHECK (jsonb_typeof(proposed_values) = 'object'::text);
ALTER TABLE "public"."restaurant_change_requests" ADD CONSTRAINT "restaurant_change_requests_request_type_check" CHECK (request_type = ANY (ARRAY['profile'::text, 'bank_details'::text]));
ALTER TABLE "public"."restaurant_change_requests" ADD CONSTRAINT "restaurant_change_requests_review_note_check" CHECK (review_note IS NULL OR length(review_note) <= 500);
ALTER TABLE "public"."restaurant_change_requests" ADD CONSTRAINT "restaurant_change_requests_status_check" CHECK (status = ANY (ARRAY['Pending'::text, 'Approved'::text, 'Rejected'::text]));
ALTER TABLE "public"."restaurant_customer_ledger_entries" ADD CONSTRAINT "restaurant_customer_ledger_entries_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE "public"."restaurant_customer_ledger_entries" ADD CONSTRAINT "restaurant_customer_ledger_entries_check" CHECK (entry_type = 'debit'::text AND (payment_method IS NULL OR payment_method = ''::text) OR entry_type = 'credit'::text AND (payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])));
ALTER TABLE "public"."restaurant_customer_ledger_entries" ADD CONSTRAINT "restaurant_customer_ledger_entries_entry_type_check" CHECK (entry_type = ANY (ARRAY['debit'::text, 'credit'::text]));
ALTER TABLE "public"."restaurant_customer_ledger_entries" ADD CONSTRAINT "restaurant_customer_ledger_entries_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_employee_payments" ADD CONSTRAINT "restaurant_employee_payments_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE "public"."restaurant_employee_payments" ADD CONSTRAINT "restaurant_employee_payments_payment_method_check" CHECK (payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text]));
ALTER TABLE "public"."restaurant_employee_payments" ADD CONSTRAINT "restaurant_employee_payments_payment_type_check" CHECK (payment_type = ANY (ARRAY['Salary'::text, 'Advance'::text, 'Bonus'::text, 'Deduction'::text]));
ALTER TABLE "public"."restaurant_employee_payments" ADD CONSTRAINT "restaurant_employee_payments_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_employees" ADD CONSTRAINT "restaurant_employees_full_name_check" CHECK (length(btrim(full_name)) >= 2 AND length(btrim(full_name)) <= 120);
ALTER TABLE "public"."restaurant_employees" ADD CONSTRAINT "restaurant_employees_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_employees" ADD CONSTRAINT "restaurant_employees_salary_amount_check" CHECK (salary_amount >= 0::numeric);
ALTER TABLE "public"."restaurant_employees" ADD CONSTRAINT "restaurant_employees_salary_period_check" CHECK (salary_period = ANY (ARRAY['Monthly'::text, 'Daily'::text, 'Hourly'::text]));
ALTER TABLE "public"."restaurant_employees" ADD CONSTRAINT "restaurant_employees_status_check" CHECK (status = ANY (ARRAY['Active'::text, 'Inactive'::text]));
ALTER TABLE "public"."restaurant_purchases" ADD CONSTRAINT "restaurant_purchases_check" CHECK (paid_amount >= 0::numeric AND paid_amount <= total_amount);
ALTER TABLE "public"."restaurant_purchases" ADD CONSTRAINT "restaurant_purchases_check1" CHECK (supplier_id IS NOT NULL OR length(btrim(COALESCE(supplier_name_snapshot, ''::text))) > 0);
ALTER TABLE "public"."restaurant_purchases" ADD CONSTRAINT "restaurant_purchases_payment_method_check" CHECK (payment_method = ANY (ARRAY['Unpaid'::text, 'Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text]));
ALTER TABLE "public"."restaurant_purchases" ADD CONSTRAINT "restaurant_purchases_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_purchases" ADD CONSTRAINT "restaurant_purchases_total_amount_check" CHECK (total_amount >= 0::numeric);
ALTER TABLE "public"."restaurant_supplier_payments" ADD CONSTRAINT "restaurant_supplier_payments_amount_check" CHECK (amount > 0::numeric AND amount = round(amount, 2));
ALTER TABLE "public"."restaurant_supplier_payments" ADD CONSTRAINT "restaurant_supplier_payments_method_check" CHECK (method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text]));
ALTER TABLE "public"."restaurant_supplier_payments" ADD CONSTRAINT "restaurant_supplier_payments_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_supplier_payments" ADD CONSTRAINT "restaurant_supplier_payments_reference_check" CHECK (length(reference) <= 100);
ALTER TABLE "public"."restaurant_supplier_payments" ADD CONSTRAINT "restaurant_supplier_payments_request_id_key" UNIQUE (request_id);
ALTER TABLE "public"."restaurant_suppliers" ADD CONSTRAINT "restaurant_suppliers_name_check" CHECK (length(btrim(name)) >= 2 AND length(btrim(name)) <= 120);
ALTER TABLE "public"."restaurant_suppliers" ADD CONSTRAINT "restaurant_suppliers_pkey" PRIMARY KEY (id);
CREATE INDEX bite_coupons_created_by_idx ON public.bite_coupons USING btree (created_by);
CREATE INDEX bite_coupons_restaurant_idx ON public.bite_coupons USING btree (restaurant_id);
CREATE INDEX bite_daily_book_property_date ON public.bite_daily_book_entries USING btree (property_id, entry_date);
CREATE INDEX bite_checkout_customer_created_idx ON public.bite_live_checkout_intents USING btree (customer_id, created_at DESC);
CREATE UNIQUE INDEX bite_intents_checkout_key_idx ON public.bite_live_checkout_intents USING btree (customer_id, checkout_key) WHERE (checkout_key IS NOT NULL);
CREATE INDEX bite_intents_coupon_idx ON public.bite_live_checkout_intents USING btree (coupon_id, customer_id, status);
CREATE INDEX bite_live_checkout_address_idx ON public.bite_live_checkout_intents USING btree (address_id);
CREATE INDEX bite_live_checkout_customer_idx ON public.bite_live_checkout_intents USING btree (customer_id);
CREATE INDEX bite_live_checkout_restaurant_idx ON public.bite_live_checkout_intents USING btree (restaurant_id);
CREATE UNIQUE INDEX bite_live_intents_one_order ON public.bite_live_checkout_intents USING btree (activated_order_id) WHERE (activated_order_id IS NOT NULL);
CREATE INDEX bite_refund_jobs_approver_idx ON public.bite_refund_jobs USING btree (approved_by);
CREATE INDEX bite_refund_jobs_customer_idx ON public.bite_refund_jobs USING btree (customer_id);
CREATE INDEX bite_refund_jobs_restaurant_idx ON public.bite_refund_jobs USING btree (restaurant_id);
CREATE INDEX customer_addresses_owner_idx ON public.customer_addresses USING btree (customer_id, is_default DESC, created_at DESC);
CREATE INDEX platform_settings_updated_by_idx ON public.platform_settings USING btree (updated_by);
CREATE INDEX restaurant_cashbook_closings_closed_by_idx ON public.restaurant_cashbook_closings USING btree (closed_by);
CREATE INDEX restaurant_cashbook_closings_rest_date_idx ON public.restaurant_cashbook_closings USING btree (restaurant_id, close_date DESC);
CREATE INDEX restaurant_cashbook_manual_created_by_idx ON public.restaurant_cashbook_manual_entries USING btree (created_by);
CREATE INDEX restaurant_cashbook_manual_rest_date_idx ON public.restaurant_cashbook_manual_entries USING btree (restaurant_id, entry_date DESC);
CREATE INDEX restaurant_change_requests_requested_by_idx ON public.restaurant_change_requests USING btree (requested_by);
CREATE INDEX restaurant_change_requests_restaurant_idx ON public.restaurant_change_requests USING btree (restaurant_id, created_at DESC);
CREATE INDEX restaurant_change_requests_reviewed_by_idx ON public.restaurant_change_requests USING btree (reviewed_by);
CREATE INDEX restaurant_change_requests_status_created_idx ON public.restaurant_change_requests USING btree (status, created_at DESC);
CREATE INDEX restaurant_customer_ledger_created_by_idx ON public.restaurant_customer_ledger_entries USING btree (created_by);
CREATE INDEX restaurant_customer_ledger_customer_date_idx ON public.restaurant_customer_ledger_entries USING btree (customer_id, entry_date DESC);
CREATE INDEX restaurant_customer_ledger_rest_date_idx ON public.restaurant_customer_ledger_entries USING btree (restaurant_id, entry_date DESC);
CREATE UNIQUE INDEX restaurant_customer_receipt_request_unique ON public.restaurant_customer_ledger_entries USING btree (receipt_request_id) WHERE (receipt_request_id IS NOT NULL);
CREATE INDEX restaurant_employee_payments_created_by_idx ON public.restaurant_employee_payments USING btree (created_by);
CREATE INDEX restaurant_employee_payments_employee_period_idx ON public.restaurant_employee_payments USING btree (employee_id, period_month DESC);
CREATE INDEX restaurant_employee_payments_rest_date_idx ON public.restaurant_employee_payments USING btree (restaurant_id, payment_date DESC);
CREATE UNIQUE INDEX restaurant_employees_code_unique ON public.restaurant_employees USING btree (restaurant_id, lower(employee_code)) WHERE ((employee_code IS NOT NULL) AND (length(btrim(employee_code)) > 0));
CREATE INDEX restaurant_employees_created_by_idx ON public.restaurant_employees USING btree (created_by);
CREATE INDEX restaurant_employees_rest_status_idx ON public.restaurant_employees USING btree (restaurant_id, status, full_name);
CREATE INDEX restaurant_purchases_created_by_idx ON public.restaurant_purchases USING btree (created_by);
CREATE INDEX restaurant_purchases_restaurant_date_idx ON public.restaurant_purchases USING btree (restaurant_id, purchase_date DESC);
CREATE INDEX restaurant_purchases_supplier_idx ON public.restaurant_purchases USING btree (supplier_id);
CREATE UNIQUE INDEX restaurant_purchases_tenant_id_unique ON public.restaurant_purchases USING btree (restaurant_id, id);
CREATE INDEX restaurant_supplier_payments_purchase_idx ON public.restaurant_supplier_payments USING btree (restaurant_id, purchase_id, payment_date DESC);
CREATE INDEX restaurant_suppliers_created_by_idx ON public.restaurant_suppliers USING btree (created_by);
CREATE INDEX restaurant_suppliers_restaurant_name_idx ON public.restaurant_suppliers USING btree (restaurant_id, name);
ALTER TABLE "private"."bite_hotel_credit_approvals" ADD CONSTRAINT "bite_hotel_credit_approvals_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES auth.users(id);
ALTER TABLE "private"."bite_hotel_credit_approvals" ADD CONSTRAINT "bite_hotel_credit_approvals_property_id_folio_id_fkey" FOREIGN KEY (property_id, folio_id) REFERENCES bite_folios(property_id, id) ON DELETE RESTRICT;
ALTER TABLE "public"."bite_cashier_outlet_grants" ADD CONSTRAINT "bite_cashier_outlet_grants_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_cashier_outlet_grants" ADD CONSTRAINT "bite_cashier_outlet_grants_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id);
ALTER TABLE "public"."bite_cashier_outlet_grants" ADD CONSTRAINT "bite_cashier_outlet_grants_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_coupons" ADD CONSTRAINT "bite_coupons_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_daily_book_entries" ADD CONSTRAINT "bite_daily_book_entries_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_activated_order_id_fkey" FOREIGN KEY (activated_order_id) REFERENCES orders(id);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_address_id_fkey" FOREIGN KEY (address_id) REFERENCES customer_addresses(id) ON DELETE SET NULL;
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_coupon_id_fkey" FOREIGN KEY (coupon_id) REFERENCES bite_coupons(id);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_customer_id_fkey" FOREIGN KEY (customer_id) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_live_checkout_intents" ADD CONSTRAINT "bite_live_checkout_intents_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id);
ALTER TABLE "public"."bite_payment_account_notes" ADD CONSTRAINT "bite_payment_account_notes_property_id_fkey" FOREIGN KEY (property_id) REFERENCES bite_properties(id);
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_approved_by_fkey" FOREIGN KEY (approved_by) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_customer_id_fkey" FOREIGN KEY (customer_id) REFERENCES auth.users(id);
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id);
ALTER TABLE "public"."bite_refund_jobs" ADD CONSTRAINT "bite_refund_jobs_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id);
ALTER TABLE "public"."customer_addresses" ADD CONSTRAINT "customer_addresses_customer_id_fkey" FOREIGN KEY (customer_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE "public"."platform_settings" ADD CONSTRAINT "platform_settings_updated_by_fkey" FOREIGN KEY (updated_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_cashbook_closings" ADD CONSTRAINT "restaurant_cashbook_closings_closed_by_fkey" FOREIGN KEY (closed_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_cashbook_closings" ADD CONSTRAINT "restaurant_cashbook_closings_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ADD CONSTRAINT "restaurant_cashbook_manual_entries_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_cashbook_manual_entries" ADD CONSTRAINT "restaurant_cashbook_manual_entries_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_change_requests" ADD CONSTRAINT "restaurant_change_requests_requested_by_fkey" FOREIGN KEY (requested_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_change_requests" ADD CONSTRAINT "restaurant_change_requests_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_change_requests" ADD CONSTRAINT "restaurant_change_requests_reviewed_by_fkey" FOREIGN KEY (reviewed_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_customer_ledger_entries" ADD CONSTRAINT "restaurant_customer_ledger_entries_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_customer_ledger_entries" ADD CONSTRAINT "restaurant_customer_ledger_entries_customer_id_fkey" FOREIGN KEY (customer_id) REFERENCES restaurant_customers(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_customer_ledger_entries" ADD CONSTRAINT "restaurant_customer_ledger_entries_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_employee_payments" ADD CONSTRAINT "restaurant_employee_payments_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_employee_payments" ADD CONSTRAINT "restaurant_employee_payments_employee_id_fkey" FOREIGN KEY (employee_id) REFERENCES restaurant_employees(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_employee_payments" ADD CONSTRAINT "restaurant_employee_payments_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_employees" ADD CONSTRAINT "restaurant_employees_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_employees" ADD CONSTRAINT "restaurant_employees_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_purchases" ADD CONSTRAINT "restaurant_purchases_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_purchases" ADD CONSTRAINT "restaurant_purchases_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_purchases" ADD CONSTRAINT "restaurant_purchases_supplier_id_fkey" FOREIGN KEY (supplier_id) REFERENCES restaurant_suppliers(id) ON DELETE SET NULL;
ALTER TABLE "public"."restaurant_supplier_payments" ADD CONSTRAINT "restaurant_supplier_payments_purchase_scope_fkey" FOREIGN KEY (restaurant_id, purchase_id) REFERENCES restaurant_purchases(restaurant_id, id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_suppliers" ADD CONSTRAINT "restaurant_suppliers_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_suppliers" ADD CONSTRAINT "restaurant_suppliers_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
CREATE VIEW "public"."restaurant_cashbook_entries" WITH (security_invoker=true) AS
 SELECT e.id AS entry_id,
    e.restaurant_id,
    e.expense_date AS entry_date,
    'out'::text AS direction,
    e.category,
    e.amount,
    e.payment_method,
    e.title AS description,
    'expense'::text AS source_type,
    e.id AS source_id,
    e.created_at
   FROM restaurant_expenses e
UNION ALL
 SELECT p.id AS entry_id,
    p.restaurant_id,
    p.purchase_date AS entry_date,
    'out'::text AS direction,
    'Purchase payment'::text AS category,
    p.paid_amount AS amount,
    p.payment_method,
    COALESCE(s.name, p.supplier_name_snapshot, 'Purchase payment'::text) AS description,
    'purchase'::text AS source_type,
    p.id AS source_id,
    p.created_at
   FROM restaurant_purchases p
     LEFT JOIN restaurant_suppliers s ON s.id = p.supplier_id
  WHERE p.paid_amount > 0::numeric
UNION ALL
 SELECT m.id AS entry_id,
    m.restaurant_id,
    m.entry_date,
    m.direction,
    m.category,
    m.amount,
    m.payment_method,
    COALESCE(m.description, m.category) AS description,
    'manual'::text AS source_type,
    m.id AS source_id,
    m.created_at
   FROM restaurant_cashbook_manual_entries m
UNION ALL
 SELECT p.id AS entry_id,
    p.restaurant_id,
    p.payment_date AS entry_date,
    'in'::text AS direction,
    'Order payment'::text AS category,
    p.amount,
    p.payment_method,
    COALESCE(o.order_code, 'Order'::text) ||
        CASE
            WHEN NULLIF(o.customer_name, ''::text) IS NULL THEN ''::text
            ELSE ' · '::text || o.customer_name
        END AS description,
    'order_payment'::text AS source_type,
    p.id AS source_id,
    p.created_at
   FROM restaurant_order_payments p
     JOIN orders o ON o.id = p.order_id AND o.restaurant_id = p.restaurant_id
UNION ALL
 SELECT ep.id AS entry_id,
    ep.restaurant_id,
    ep.payment_date AS entry_date,
    'out'::text AS direction,
    'Employee '::text || ep.payment_type AS category,
    ep.amount,
    ep.payment_method,
    (COALESCE(e.full_name, 'Employee'::text) || ' · '::text) || ep.payment_type AS description,
    'employee_payment'::text AS source_type,
    ep.id AS source_id,
    ep.created_at
   FROM restaurant_employee_payments ep
     JOIN restaurant_employees e ON e.id = ep.employee_id AND e.restaurant_id = ep.restaurant_id
  WHERE ep.payment_type = ANY (ARRAY['Salary'::text, 'Advance'::text, 'Bonus'::text])
UNION ALL
 SELECT l.id AS entry_id,
    l.restaurant_id,
    l.entry_date,
    'in'::text AS direction,
    'Customer collection'::text AS category,
    l.amount,
    l.payment_method,
    COALESCE(c.full_name, 'Customer'::text) ||
        CASE
            WHEN NULLIF(l.description, ''::text) IS NULL THEN ''::text
            ELSE ' · '::text || l.description
        END AS description,
    'customer_ledger_payment'::text AS source_type,
    l.id AS source_id,
    l.created_at
   FROM restaurant_customer_ledger_entries l
     JOIN restaurant_customers c ON c.id = l.customer_id AND c.restaurant_id = l.restaurant_id
  WHERE l.entry_type = 'credit'::text
UNION ALL
 SELECT r.id AS entry_id,
    r.restaurant_id,
    r.refund_date AS entry_date,
    'out'::text AS direction,
    'Customer refund'::text AS category,
    r.refund_amount AS amount,
    r.payment_method,
    (('Refund · '::text || o.order_code) || ' · '::text) || r.reason AS description,
    'order_refund'::text AS source_type,
    r.id AS source_id,
    r.created_at
   FROM restaurant_order_refunds r
     JOIN orders o ON o.id = r.order_id AND o.restaurant_id = r.restaurant_id
  WHERE r.refund_amount > 0::numeric
UNION ALL
 SELECT sp.id AS entry_id,
    sp.restaurant_id,
    sp.payment_date AS entry_date,
    'out'::text AS direction,
    'Supplier payment'::text AS category,
    sp.amount,
    sp.method AS payment_method,
    COALESCE(s.name, p.supplier_name_snapshot, 'Supplier'::text) AS description,
    'supplier_payment'::text AS source_type,
    sp.purchase_id AS source_id,
    sp.created_at
   FROM restaurant_supplier_payments sp
     JOIN restaurant_purchases p ON p.id = sp.purchase_id AND p.restaurant_id = sp.restaurant_id
     LEFT JOIN restaurant_suppliers s ON s.id = p.supplier_id;
REVOKE ALL ON TABLE public.restaurant_cashbook_entries FROM PUBLIC,anon,authenticated,service_role;
CREATE OR REPLACE FUNCTION public.has_restaurant_role(target_restaurant uuid, allowed_roles text[])
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  SELECT NOT public.is_platform_admin()
     AND EXISTS (
       SELECT 1 FROM public.restaurant_members rm
       WHERE rm.restaurant_id = target_restaurant
         AND rm.user_id = (SELECT auth.uid())
         AND rm.role = ANY(allowed_roles)
     );
$function$;

CREATE OR REPLACE FUNCTION public.is_restaurant_member(target_restaurant uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
                                                            select exists (
                                                                select 1 from public.restaurant_members rm
                                                                    where rm.restaurant_id = target_restaurant
                                                                          and rm.user_id = auth.uid()
                                                                            );
                                                                            $function$;

CREATE OR REPLACE FUNCTION public.is_restaurant_public(p_restaurant_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
  select exists (
    select 1
    from public.restaurants r
    where r.id = p_restaurant_id
      and r.is_published = true
      and r.status = 'Active'
      and r.onboarding_status = 'approved'
  );
$function$;

CREATE OR REPLACE FUNCTION private.bite_restaurant_staff_can(p_restaurant uuid, p_permission text)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pid uuid;m public.bite_property_members;begin
 if auth.uid() is null or public.is_platform_admin() then return true;end if;
 if exists(select 1 from public.restaurant_members where restaurant_id=p_restaurant and user_id=auth.uid() and role='owner') then return true;end if;
 select o.property_id into pid from public.bite_property_outlets o join public.bite_property_members mm on mm.property_id=o.property_id and mm.user_id=auth.uid() where o.restaurant_id=p_restaurant limit 1;
 if pid is null then return true;end if; -- existing independent restaurant access is unchanged
 select * into m from public.bite_property_members where property_id=pid and user_id=auth.uid();
 return m.active and private.bite_staff_can(pid,p_permission);
end $function$;

CREATE OR REPLACE FUNCTION private.bite_apply_bill_tax(p_property uuid, p_folio uuid, p_mode text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare pr public.bite_properties;bf public.bite_folios;bs public.bite_stays;line record;rate numeric;profile jsonb;
begin
 if auth.uid()is null or private.bite_property_role(p_property)not in('owner','manager','receptionist')or not private.bite_can(p_property,'folios')then raise exception 'Bill access denied'using errcode='42501';end if;
 select * into strict pr from public.bite_properties where id=p_property for update;
 select * into strict bf from public.bite_folios where property_id=p_property and id=p_folio for update;
 if bf.status<>'open'then raise exception 'Issued bills cannot be changed';end if;
 select * into strict bs from public.bite_stays where property_id=p_property and id=bf.stay_id;
 if p_mode is null or p_mode not in('gst','plain')then raise exception 'Choose GST invoice or guest bill';end if;
 if p_mode='gst'then
  if not coalesce((pr.tax_profile->>'reviewed')::boolean,false)or coalesce(pr.tax_profile->>'gstin','')!~'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'then raise exception 'Set the hotel GSTIN and billing details first';end if;
  if coalesce((pr.tax_profile->>'food_rate')::numeric,0)not in(5,18)then raise exception 'Review the restaurant GST rate';end if;
  profile:=(pr.tax_profile-'primary_account')||jsonb_build_object('billing_mode','gst','room_rate',case when bs.nightly_rate>7500 then 18 else 5 end,'room_rate_auto',true);
 else
  if nullif(pr.tax_profile->>'gstin','')is not null then raise exception 'Use a GST invoice for the registered hotel. Update registration details in billing settings if its registration has changed';end if;
  profile:=jsonb_build_object('billing_mode','plain','gstin','','reviewed',true,'room_rate',0,'food_rate',0,'incidental_rate',0);
 end if;
 for line in select e.* from public.bite_folio_entries e where e.property_id=p_property and e.folio_id=p_folio and e.status='confirmed'and e.kind='charge'loop
  rate:=case when p_mode='plain'then 0 when line.category='food'then(profile->>'food_rate')::numeric when line.category='room'then case when coalesce(line.unit_rate,bs.nightly_rate)>7500 then 18 else 5 end else coalesce((profile->>'incidental_rate')::numeric,0)end;
  if line.tax_rate is distinct from rate or line.tax_amount<>round(line.amount*rate/100,2)then
   update public.bite_folio_entries set tax_rate=rate,tax_amount=round(amount*rate/100,2)where property_id=p_property and id=line.id;
  end if;
 end loop;
 update public.bite_folio_entries rev set tax_rate=orig.tax_rate,tax_amount=round(rev.amount*coalesce(orig.tax_rate,0)/100,2)
 from public.bite_folio_entries orig where rev.property_id=p_property and rev.folio_id=p_folio and rev.status='confirmed'and rev.kind='reversal'and orig.property_id=p_property and orig.folio_id=p_folio and orig.id=rev.reversal_of and(rev.tax_rate is distinct from orig.tax_rate or rev.tax_amount<>round(rev.amount*coalesce(orig.tax_rate,0)/100,2));
 update public.bite_stays set room_tax_rate=(profile->>'room_rate')::numeric where property_id=p_property and id=bs.id;
 update public.bite_folios set bill_tax_profile=profile where property_id=p_property and id=p_folio;
 return jsonb_build_object('id',p_folio,'folio_id',p_folio,'totals',private.bite_folio_totals(p_folio),'tax_profile',profile);
end$function$;

CREATE OR REPLACE FUNCTION private.bite_hotel_credit_candidate(p_property uuid, p_folio uuid, p_balance numeric, p_due_date date, p_reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 f public.bite_folios%rowtype;
 s public.bite_stays%rowtype;
 t jsonb;
 d date;
begin
 if auth.uid() is null or p_property is null or p_folio is null then
  raise exception 'Authenticated hotel credit review required' using errcode='42501';
 end if;
 if private.bite_property_role(p_property) is distinct from 'owner' and private.bite_property_role(p_property) is distinct from 'manager' then
  raise exception 'Owner or manager credit approval required' using errcode='42501';
 end if;
 perform private.bite_assert_staff_action(p_property,'checkout',jsonb_build_object('folio_id',p_folio));
 if not private.bite_can(p_property,'folios') then raise exception 'Hotel bill access required' using errcode='42501';end if;
 select (now() at time zone timezone)::date into strict d from public.bite_properties where id=p_property and business_type in('hotel','hybrid') for update;
 if p_balance is null or p_balance not between 0.01 and 9999999999.99 or p_balance<>round(p_balance,2) or p_due_date is null or p_due_date<d or p_due_date>d+365 or p_reason is null or length(trim(p_reason)) not between 10 and 250 then
  raise exception 'Enter the exact unpaid balance, due date within one year and approval reason' using errcode='22023';
 end if;
 select * into f from public.bite_folios where property_id=p_property and id=p_folio;
 if not found or f.status<>'open' then raise exception 'Open room bill required';end if;
 select * into strict s from public.bite_stays where property_id=p_property and id=f.stay_id;
 if s.status<>'in_house' then raise exception 'Checked-in room required';end if;
 t:=private.bite_folio_totals(f.id);
 if (t->>'balance')::numeric is distinct from p_balance or (t->>'pending')::numeric is distinct from 0::numeric or (t->>'deposit_held')::numeric is distinct from 0::numeric then
  raise exception 'Review current balance and resolve pending receipts or deposit first';end if;
 if exists(select 1 from public.bite_folio_refund_requests where folio_id=f.id and status in('requested','processing','failed')) or exists(select 1 from public.bite_service_tasks where stay_id=s.id and kind='room_service' and status not in('completed','cancelled')) then
  raise exception 'Resolve outstanding room service or refunds first';end if;
 if exists(select 1 from private.bite_hotel_credit_approvals where property_id=p_property and folio_id=f.id) then
  raise exception 'A credit approval already exists for this folio';end if;
 return jsonb_build_object('folio_id',f.id,'guest_id',s.guest_id,'balance',p_balance,'due_date',p_due_date,'reason',trim(p_reason),'eligible_for_review',true,'checkout_enabled',false);
end
$function$;

CREATE OR REPLACE FUNCTION private.bite_hotel_credit_checkout(p_property uuid, p_folio uuid, p_balance numeric, p_due_date date, p_reason text, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 prior public.bite_property_commands%rowtype; payload jsonb; candidate jsonb; closed jsonb; d date; billing_mode text; invoice jsonb;
begin
 if auth.uid() is null or p_request is null or p_folio is null or coalesce(private.bite_property_role(p_property),'') not in('owner','manager') then raise exception 'Owner or manager credit checkout required' using errcode='42501';end if;
 perform private.bite_assert_staff_action(p_property,'checkout',jsonb_build_object('folio_id',p_folio));
 if not private.bite_can(p_property,'folios') then raise exception 'Folio permission required' using errcode='42501';end if;
 select (now() at time zone timezone)::date,case when nullif(tax_profile->>'gstin','') is null then 'plain' else 'gst' end into strict d,billing_mode from public.bite_properties where id=p_property for update;
 payload:=jsonb_build_object('folio_id',p_folio,'balance',p_balance,'due_date',p_due_date,'reason',trim(p_reason));
 select * into prior from public.bite_property_commands where property_id=p_property and request_id=p_request;
 if found then
  if prior.action<>'hotel_credit_checkout' or prior.payload<>payload or prior.created_by<>auth.uid() then raise exception 'Request ID already used for different details';end if;
  return prior.result;
 end if;
 if exists(select 1 from public.bite_property_shift_closings where property_id=p_property and shift_date=d and locked) then raise exception 'Current property day is locked';end if;
 -- Recalculate current tax before comparing the approved outstanding amount.
 perform private.bite_apply_bill_tax(p_property,p_folio,billing_mode);
 candidate:=private.bite_hotel_credit_candidate(p_property,p_folio,p_balance,p_due_date,p_reason);
 insert into private.bite_hotel_credit_approvals(property_id,folio_id,approved_balance,due_date,reason,approved_by,request_id)
 values(p_property,p_folio,p_balance,p_due_date,trim(p_reason),auth.uid(),p_request);
 closed:=private.bite_hotel_account_command(p_property,'checkout',jsonb_build_object('folio_id',p_folio,'credit_approval_request',p_request),gen_random_uuid());
 invoice:=closed->'invoice';
 if (invoice->'totals'->>'balance')::numeric is distinct from p_balance or (invoice->'credit'->>'amount')::numeric is distinct from p_balance or invoice->'credit'->>'status' is distinct from 'unpaid' then raise exception 'Credit invoice did not retain the approved amount';end if;
 if not exists(select 1 from public.bite_folios f join public.bite_stays s on s.id=f.stay_id and s.property_id=f.property_id where f.id=p_folio and f.property_id=p_property and f.status='settled' and s.status='checked_out' and f.invoice_snapshot=invoice) then raise exception 'Credit checkout status not verified';end if;
 insert into public.bite_property_commands values(p_property,p_request,'hotel_credit_checkout',payload,closed,auth.uid(),now());
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id) values(p_property,auth.uid(),'hotel_credit_checkout',p_folio,p_request);
 return closed;
end
$function$;

CREATE OR REPLACE FUNCTION private.bite_hotel_credit_receipt(p_property uuid, p_folio uuid, p_amount numeric, p_method text, p_reference text, p_account text, p_verified boolean, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 a private.bite_hotel_credit_approvals%rowtype; f public.bite_folios%rowtype;
 s public.bite_stays%rowtype; prior public.bite_property_commands%rowtype;
 t jsonb; payload jsonb; result jsonb; entry_id uuid; d date;
 ref text:=trim(coalesce(p_reference,'')); account text:=trim(coalesce(p_account,''));
begin
 if auth.uid() is null or p_request is null or p_folio is null then raise exception 'Authenticated credit receipt required' using errcode='42501';end if;
 if coalesce(private.bite_property_role(p_property),'') not in('owner','manager') then raise exception 'Owner or manager receipt permission required' using errcode='42501';end if;
 perform private.bite_assert_staff_action(p_property,'payment',jsonb_build_object('folio_id',p_folio));
 if not private.bite_can(p_property,'folios') then raise exception 'Hotel folio permission required' using errcode='42501';end if;
 select (now() at time zone timezone)::date into strict d from public.bite_properties where id=p_property for update;
 if p_amount is null or p_amount not between 0.01 and 9999999999.99 or p_amount<>round(p_amount,2) or p_method is null or p_method not in('Cash','UPI','Card','Bank Transfer') or length(ref)>100 or length(account)>80 then raise exception 'Valid receipt amount and method required';end if;
 if p_method<>'Cash' and (p_verified is distinct from true or ref='') then raise exception 'Verify bank receipt and reference first';end if;
 if p_method<>'Cash' then perform private.bite_assert_staff_action(p_property,'payment_confirm',jsonb_build_object('folio_id',p_folio));end if;
 payload:=jsonb_build_object('folio_id',p_folio,'amount',p_amount,'method',p_method,'reference',ref,'account_note',account,'verified',coalesce(p_verified,false));
 select * into prior from public.bite_property_commands where property_id=p_property and request_id=p_request;
 if found then
  if prior.action<>'hotel_credit_receipt' or prior.payload<>payload or prior.created_by<>auth.uid() then raise exception 'Request ID already used for different details';end if;
  return prior.result;
 end if;
 select * into a from private.bite_hotel_credit_approvals where property_id=p_property and folio_id=p_folio;
 if not found then raise exception 'Approved hotel receivable required';end if;
 select * into strict f from public.bite_folios where property_id=p_property and id=p_folio;
 select * into strict s from public.bite_stays where property_id=p_property and id=f.stay_id;
 if f.status<>'settled' or s.status<>'checked_out' or f.invoice_snapshot is null or (f.invoice_snapshot->'totals'->>'balance')::numeric is distinct from a.approved_balance then raise exception 'Issued credit invoice required; review original bill';end if;
 t:=private.bite_folio_totals(f.id);
 if (t->>'balance')::numeric is null or (t->>'balance')::numeric>a.approved_balance or p_amount>(t->>'balance')::numeric or (t->>'pending')::numeric is distinct from 0::numeric or (t->>'deposit_held')::numeric is distinct from 0::numeric then raise exception 'Review outstanding balance before recording collection';end if;
 if exists(select 1 from public.bite_property_shift_closings where property_id=p_property and shift_date=d and locked) then raise exception 'Current property day is locked';end if;
 insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,status,reference,account_note,created_by)
 values(p_property,p_folio,'payment','payment','Hotel guest credit recovery',p_amount,p_method,'confirmed',ref,account,auth.uid()) returning id into entry_id;
 t:=private.bite_folio_totals(f.id);
 result:=jsonb_build_object('id',entry_id,'folio_id',p_folio,'balance',(t->>'balance')::numeric,'confirmed',true);
 insert into public.bite_property_commands values(p_property,p_request,'hotel_credit_receipt',payload,result,auth.uid(),now());
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id) values(p_property,auth.uid(),'hotel_credit_receipt',entry_id,p_request);
 return result;
end
$function$;

CREATE OR REPLACE FUNCTION private.bite_invoice_gst(p_invoice jsonb)
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 with lines as(
 select e,case when e->>'kind' in ('discount','reversal')then -1 else 1 end s from jsonb_array_elements(p_invoice->'entries')e where e->>'status'='confirmed' and e->>'kind' in ('charge','discount','reversal')
 ), grouped as(
 select coalesce(e->>'category','incidental')category,
 coalesce((e->>'tax_rate')::numeric,case when (e->>'amount')::numeric>0 then round((e->>'tax_amount')::numeric*100/(e->>'amount')::numeric,1)else 0 end) rate,
 sum(s*(e->>'amount')::numeric)taxable,sum(s*coalesce((e->>'tax_amount')::numeric,0))tax from lines group by 1,2
 )
 select coalesce(jsonb_agg(jsonb_build_object('category',category,'sac',case when category='room'then '996311'when category='food'then '996331'else ''end,'rate',rate,'taxable',taxable,'cgst',round(tax/2,2),'sgst',tax-round(tax/2,2),'total',taxable+tax)order by category,rate),'[]'::jsonb)from grouped
$function$;

CREATE OR REPLACE FUNCTION private.bite_next_invoice_number(p_property uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s public.bite_invoice_series;fy text;begin
 select private.bite_financial_year(now(),timezone)into fy from public.bite_properties where id=p_property for update;
 insert into public.bite_invoice_series(property_id,financial_year)values(p_property,fy)on conflict do nothing;
 select * into strict s from public.bite_invoice_series where property_id=p_property and financial_year=fy for update;
 if s.next_number>999999 then raise exception 'Invoice series exhausted; configure another series';end if;
 update public.bite_invoice_series set next_number=s.next_number+1,last_number=s.next_number where property_id=p_property and financial_year=fy;
 return s.prefix||'/'||fy||'/'||lpad(s.next_number::text,6,'0');
end$function$;

CREATE OR REPLACE FUNCTION private.bite_policy_quote(p_stay uuid, p_at timestamp with time zone)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare s public.bite_stays;pr public.bite_properties;f public.bite_folios;cfg jsonb;credit numeric:=0;credit_tax numeric:=0;late numeric:=0;hours numeric:=0;first_unused date;mins numeric;v jsonb;room_net numeric;tax_net numeric;
begin
 select * into strict s from public.bite_stays where id=p_stay;select * into strict pr from public.bite_properties where id=s.property_id;
 select * into strict f from public.bite_folios where stay_id=s.id;cfg:=s.policy_snapshot;
 if f.checkout_policy is not null then return f.checkout_policy;end if;
 if coalesce((cfg->>'reviewed')::boolean,false) then
  first_unused:=(p_at at time zone pr.timezone)::date;
  if (p_at at time zone pr.timezone)::time>coalesce((cfg->>'checkout_time')::time,pr.checkout_time) then first_unused:=first_unused+1;end if;
  if first_unused<s.departure then
   if exists(select 1 from public.bite_folio_entries e where e.folio_id=f.id and e.category='room' and e.kind='charge' and e.status='confirmed' and e.policy_tag is null and e.service_from is null and not exists(select 1 from public.bite_folio_entries rv where rv.reversal_of=e.id)) and coalesce((cfg->>'unused_night_credit_percent')::numeric,0)>0 then raise exception 'Room-night allocation needs manual review before an early checkout credit';end if;
   select coalesce(sum(round(greatest(0,e.service_to-greatest(e.service_from,first_unused))*e.unit_rate*coalesce((cfg->>'unused_night_credit_percent')::numeric,0)/100,2)),0) into credit
   from public.bite_folio_entries e where e.folio_id=f.id and e.category='room' and e.kind='charge' and e.status='confirmed' and e.service_to>first_unused and not exists(select 1 from public.bite_folio_entries rv where rv.reversal_of=e.id);
   select greatest(0,coalesce(sum(case when kind='charge' then amount when kind in ('discount','reversal') then -amount else 0 end),0)),greatest(0,coalesce(sum(case when kind='charge' then tax_amount when kind in ('discount','reversal') then -tax_amount else 0 end),0)) into room_net,tax_net from public.bite_folio_entries where folio_id=f.id and category='room' and status='confirmed';
   credit:=least(credit,room_net);credit_tax:=least(round(credit*s.room_tax_rate/100,2),tax_net);
  end if;
  mins:=greatest(0,extract(epoch from (p_at-coalesce(s.standard_checkout_at,(s.departure+pr.checkout_time) at time zone pr.timezone)))/60-coalesce((cfg->>'grace_minutes')::integer,30));
  hours:=ceil(mins/60);
  if hours>coalesce((cfg->>'max_late_hours')::integer,12) and coalesce((cfg->>'late_fee_per_hour')::numeric,0)>0 and not s.late_fee_waived then raise exception 'Extend the stay and review the rate before overdue checkout';end if;
  if not s.late_fee_waived then late:=hours*coalesce((cfg->>'late_fee_per_hour')::numeric,0);end if;
 end if;
 v:=jsonb_build_object('early_credit',credit,'early_credit_tax',credit_tax,'late_fee',late,'late_tax',round(late*coalesce((cfg->>'fee_tax_rate')::numeric,0)/100,2),'started_late_hours',hours,'policy_reviewed',coalesce((cfg->>'reviewed')::boolean,false));
 return v||jsonb_build_object('quote_hash',md5(v::text),'quoted_at',p_at);
end $function$;

CREATE OR REPLACE FUNCTION private.bite_policy_valid(p jsonb)
 RETURNS boolean
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select jsonb_typeof(p)='object' and coalesce((p->>'early_checkin_fee')::numeric,0) between 0 and 1000000 and coalesce((p->>'early_checkin_fee')::numeric,0)=round(coalesce((p->>'early_checkin_fee')::numeric,0),2)
 and coalesce((p->>'late_fee_per_hour')::numeric,0) between 0 and 1000000 and coalesce((p->>'late_fee_per_hour')::numeric,0)=round(coalesce((p->>'late_fee_per_hour')::numeric,0),2)
 and coalesce((p->>'grace_minutes')::integer,30) between 0 and 240 and coalesce((p->>'turnover_minutes')::integer,30) between 0 and 240
 and coalesce((p->>'max_late_hours')::integer,12) between 1 and 24 and coalesce((p->>'unused_night_credit_percent')::numeric,0) between 0 and 100 and coalesce((p->>'fee_tax_rate')::numeric,0) between 0 and 100
$function$;

CREATE OR REPLACE FUNCTION private.bite_property_command_before_staff_permissions(p_property uuid, p_action text, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
#variable_conflict use_column
declare
 task public.bite_service_tasks;job public.bite_folio_refund_requests;cfg jsonb;q jsonb;v_until timestamptz;v_assignee uuid;v_entry uuid;v_key bigint;v_closing uuid;v_lock boolean;
 prop public.bite_properties; prior public.bite_property_commands;
 room public.bite_rooms; stay public.bite_stays; folio public.bite_folios; entry public.bite_folio_entries;
 caps text[]; cap text; role_name text; entity uuid; guest uuid; room_id uuid; folio_id uuid;
 v_expected_cash numeric(14,2);v_extension_rate numeric(14,2);amount numeric(14,2); tax numeric(14,2); rate numeric(6,3); total jsonb; result jsonb;
 v_arrival date; v_departure date; n integer; a integer; c integer; old_room uuid; kind text; stat text; desc_text text;
 invoice jsonb; rid uuid; order_id uuid; ord public.orders; unit jsonb;v_group uuid;group_stays jsonb:='[]'::jsonb;
begin
 if auth.uid() is null or p_request is null or p_payload is null or jsonb_typeof(p_payload)<>'object' then raise exception 'Authenticated request ID and payload required' using errcode='42501'; end if;
 role_name:=private.bite_property_role(p_property);
 if role_name is null then raise exception 'Property access denied' using errcode='42501'; end if;
 cap:=case
  when p_action in ('config','member','policy_save','attach_outlet','outlet_application','outlet_application_edit') then 'manage_modules'
  when p_action in ('room_save','room_status','room_privacy') then 'housekeeping'
  when p_action='guest_save' then 'guest_register'
  when p_action in ('reserve','reserve_group','reservation_edit','checkin','move','extend','cancel','no_show') then 'reservations'
  when p_action in ('room_post','room_pos') then 'charge_to_room'
  when p_action='task_update' then case when exists(select 1 from public.bite_service_tasks where property_id=p_property and id=(p_payload->>'id')::uuid and kind='room_service') then 'room_service' else 'housekeeping' end
  when p_action='compliance_save' then 'guest_register'
  when p_action='pos_sale' then 'restaurant_pos'
  when p_action='close_shift' then 'reporting'
  when p_action='expense' then 'expenses'
  else 'folios' end;
 if not private.bite_can(p_property,cap) then raise exception 'Module or role does not permit this action' using errcode='42501'; end if;
 if role_name='accountant' then raise exception 'Read-only accounting access' using errcode='42501'; end if;
 if p_action in ('room_save','discount','reverse','refund','payment_confirm','payment_void','expense','split_bill','close_shift','late_checkout','apply_checkout_policy','refund_request','refund_update') and role_name not in ('owner','manager') then raise exception 'Owner or manager authorization required' using errcode='42501'; end if;
 -- One property's writes serialize: allocation, ledger writes, config disable and
 -- checkout cannot race. No locks on unrelated restaurant/payment workflows.
 select * into strict prop from public.bite_properties where id=p_property for update;
 select * into prior from public.bite_property_commands where property_id=p_property and request_id=p_request;
 if found then
  if prior.action<>p_action or prior.payload<>p_payload or prior.created_by<>auth.uid() then raise exception 'Request ID already used for different details'; end if;
  return prior.result;
 end if;
 entity:=nullif(p_payload->>'id','')::uuid;
 if p_action in ('move','extend','reservation_edit','late_checkout') and exists(select 1 from public.bite_folios f join public.bite_stays s on s.id=f.stay_id where f.property_id=p_property and s.id=entity and s.status='in_house' and f.checkout_policy is not null) then raise exception 'Checkout terms already finalized; finish settlement before changing this stay';end if;

 if p_action in ('room_pos','pos_sale') then
  if coalesce(jsonb_typeof(p_payload->'items'),'')<>'array' or jsonb_array_length(p_payload->'items') not between 1 and 200 then raise exception 'Add 1 to 200 valid POS items';end if;
  for unit in select value from jsonb_array_elements(p_payload->'items') loop
   if length(trim(coalesce(unit->>'name',''))) not between 1 and 120 or (unit->>'quantity')::numeric is null or (unit->>'quantity')::numeric not between 0.01 and 9999 or (unit->>'quantity')::numeric<>round((unit->>'quantity')::numeric,2) or (unit->>'unit_price')::numeric is null or (unit->>'unit_price')::numeric not between 0 and 9999999999.99 or (unit->>'unit_price')::numeric<>round((unit->>'unit_price')::numeric,2) then raise exception 'POS item quantity and price must be finite positive/two-decimal amounts';end if;
  end loop;
 end if;
 if p_action='policy_save' then
  cfg:=p_payload->'policy';
  if cfg is null or not coalesce(private.bite_policy_valid(cfg),false) or nullif(p_payload->>'checkin_time','') is null or nullif(p_payload->>'checkout_time','') is null or p_payload->>'checkin_time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or p_payload->>'checkout_time' !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then raise exception 'Review valid policy amounts, times and limits';end if;
  if coalesce((cfg->>'fee_tax_rate')::numeric,0)>0 and not coalesce((prop.tax_profile->>'reviewed')::boolean,false) then raise exception 'Review tax registration/rates before setting fee tax';end if;
  update public.bite_properties set hotel_policy=cfg,checkin_time=(p_payload->>'checkin_time')::time,checkout_time=(p_payload->>'checkout_time')::time,updated_at=now() where id=p_property;entity:=p_property;
 elsif p_action='late_checkout' then
  select * into strict stay from public.bite_stays where property_id=p_property and id=entity and status='in_house';
  if nullif(p_payload->>'until','') is null or p_payload->>'until' !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then raise exception 'Select the India local checkout date and time';end if;
  v_until:=(p_payload->>'until')::timestamp at time zone prop.timezone;
  if v_until<coalesce(stay.standard_checkout_at,(stay.departure+prop.checkout_time) at time zone prop.timezone) or (v_until at time zone prop.timezone)::date<>stay.departure then raise exception 'Use Extend stay for another night; late checkout stays on the departure date';end if;
  if exists(select 1 from public.bite_stays s where s.property_id=p_property and s.room_id=stay.room_id and s.id<>stay.id and s.status in ('reserved','in_house') and s.arrival>=stay.departure and coalesce(s.scheduled_arrival_at,(s.arrival+prop.checkin_time) at time zone prop.timezone)<v_until+make_interval(mins=>coalesce((stay.policy_snapshot->>'turnover_minutes')::integer,30))) then raise exception 'Late checkout conflicts with an incoming booking and cleaning time';end if;
  if length(trim(coalesce(p_payload->>'reason','')))<3 then raise exception 'Record the approved late checkout reason';end if;
  update public.bite_stays set expected_checkout_at=v_until,late_fee_waived=coalesce((p_payload->>'waive_fee')::boolean,false) where id=stay.id;
 elsif p_action='apply_checkout_policy' then
  select * into strict folio from public.bite_folios where property_id=p_property and id=(p_payload->>'folio_id')::uuid and status='open';
  select * into strict stay from public.bite_stays where id=folio.stay_id and status='in_house';folio_id:=folio.id;entity:=folio.id;
  if folio.checkout_policy is not null then result:=jsonb_build_object('id',folio.id,'folio_id',folio.id,'already_complete',true,'policy',folio.checkout_policy);
  else
   q:=private.bite_policy_quote(stay.id,now());
   if p_payload->>'quote_hash' is distinct from q->>'quote_hash' then raise exception 'Policy quote changed. Refresh and review it again';end if;
   if (q->>'early_credit')::numeric>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,created_by,policy_tag)values(p_property,folio.id,'discount','room','Reviewed unused-night credit',(q->>'early_credit')::numeric,(q->>'early_credit_tax')::numeric,auth.uid(),'early_checkout');end if;
   if (q->>'late_fee')::numeric>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,created_by,policy_tag)values(p_property,folio.id,'charge','room','Reviewed late checkout: '||(q->>'started_late_hours')||' started hours',(q->>'late_fee')::numeric,(q->>'late_tax')::numeric,auth.uid(),'late_checkout');end if;
   update public.bite_folios set checkout_policy=q where id=folio.id;
  end if;
 elsif p_action='task_update' then
  select * into strict task from public.bite_service_tasks where property_id=p_property and id=entity;
  if task.status in ('completed','cancelled') then raise exception 'Task is already finished';end if;
  if task.kind='cleaning' and role_name not in ('owner','manager','housekeeping') then raise exception 'Cleaning staff or manager required' using errcode='42501';end if;
  if task.kind='room_service' and not private.bite_can(p_property,'room_service') then raise exception 'Room service access required' using errcode='42501';end if;
  stat:=p_payload->>'status';v_assignee:=coalesce(nullif(p_payload->>'assigned_to','')::uuid,task.assigned_to);
  if nullif(p_payload->>'assigned_to','') is not null and role_name not in ('owner','manager') then raise exception 'Manager assigns staff' using errcode='42501';end if;
  if v_assignee is not null and not exists(select 1 from public.bite_property_members where property_id=p_property and user_id=v_assignee and active and (role in ('owner','manager') or role=case when task.kind='cleaning' then 'housekeeping' else 'cashier' end)) then raise exception 'Choose active staff from this department/property';end if;
  if task.assigned_to is not null and task.assigned_to<>auth.uid() and role_name not in ('owner','manager') then raise exception 'Task belongs to another staff member' using errcode='42501';end if;
  if stat='assigned' and task.status in ('requested','assigned') and v_assignee is not null then null;
  elsif stat='in_progress' and task.status in ('requested','assigned') then
   if task.kind='cleaning' and (select do_not_disturb from public.bite_rooms where id=task.room_id) then raise exception 'Do Not Disturb is active. Confirm guest permission first';end if;
   v_assignee:=coalesce(v_assignee,auth.uid());
  elsif stat='ready' and task.kind='room_service' and task.status='in_progress' then null;
  elsif stat='completed' and ((task.kind='cleaning' and task.status='in_progress') or (task.kind='room_service' and task.status='ready')) then null;
  else raise exception 'Invalid service task transition';end if;
  update public.bite_service_tasks set status=stat,assigned_to=v_assignee,note=left(coalesce(p_payload->>'note',task.note),250),updated_at=now() where id=task.id;
  if task.kind='cleaning' and stat='in_progress' then update public.bite_rooms set housekeeping='cleaning' where id=task.room_id;end if;
  if task.kind='cleaning' and stat='completed' then update public.bite_rooms set housekeeping='cleaning',cleaning_requested=false,status_note='Cleaning completed; supervisor inspection required' where id=task.room_id;end if;
 elsif p_action='refund_request' then
  folio_id:=(p_payload->>'folio_id')::uuid;
  select * into strict folio from public.bite_folios where property_id=p_property and id=folio_id and status='open';total:=private.bite_folio_totals(folio.id);
  if (p_payload->>'amount')::numeric<>round((p_payload->>'amount')::numeric,2) then raise exception 'Use a two-decimal refund amount';end if;
  amount:=(p_payload->>'amount')::numeric;
  if amount is null or amount not between 0.01 and 999999999999.99 or amount<>round(amount,2) then raise exception 'Enter a finite two-decimal refund amount';end if;
  if amount>greatest(0,-(total->>'balance')::numeric)-coalesce((select sum(r.amount) from public.bite_folio_refund_requests r where r.folio_id=folio.id and r.status in ('requested','processing','failed')),0) then raise exception 'Refund requests exceed the remaining credit';end if;
  insert into public.bite_folio_refund_requests(property_id,folio_id,amount,method,reason,created_by)values(p_property,folio.id,amount,p_payload->>'method',trim(p_payload->>'reason'),auth.uid())returning id into entity;
 elsif p_action='refund_update' then
  select * into strict job from public.bite_folio_refund_requests where property_id=p_property and id=entity;
  if job.status in ('paid','cancelled') then raise exception 'Refund request already finished';end if;
  stat:=p_payload->>'status';folio_id:=job.folio_id;
  if stat='paid' then
   select * into strict folio from public.bite_folios where id=job.folio_id and status='open';total:=private.bite_folio_totals(folio.id);
   if job.amount>greatest(0,-(total->>'balance')::numeric) then raise exception 'Credit changed; review before recording the return';end if;
   if length(trim(coalesce(p_payload->>'reference','')))<3 or not coalesce((p_payload->>'return_verified')::boolean,false) then raise exception 'Verify the actual return and record its bank/receipt reference';end if;
   insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,reference,created_by)values(p_property,folio.id,'refund','payment','Refund return recorded by property',job.amount,job.method,left(p_payload->>'reference',100),auth.uid())returning id into v_entry;
   update public.bite_folio_refund_requests set status='paid',entry_id=v_entry,reference=left(p_payload->>'reference',100),updated_at=now() where id=job.id;
  elsif stat in ('processing','failed','cancelled') then update public.bite_folio_refund_requests set status=stat,updated_at=now() where id=job.id;
  else raise exception 'Invalid refund progress';end if;
 elsif p_action='guest_link_revoke' then
  folio_id:=(p_payload->>'folio_id')::uuid;
  update public.bite_guest_folio_links l set revoked_at=now() where l.folio_id=(p_payload->>'folio_id')::uuid and l.property_id=p_property;
  entity:=folio_id;
 elsif p_action='compliance_save' then
  select * into strict stay from public.bite_stays where id=entity and property_id=p_property;
  if not exists(select 1 from public.bite_guests where id=stay.guest_id and (is_oci or lower(trim(country)) not in ('india','indian','bharat','भारत'))) then raise exception 'This checklist is for a foreign/OCI guest';end if;
  insert into public.bite_stay_compliance(stay_id,property_id,travel_document_checked,permission_checked,record_retained_externally,arrived_from,previous_stay,purpose,next_destination,arrival_reference,arrival_reported_at,departure_reference,departure_reported_at,updated_by)
  values(stay.id,p_property,coalesce((p_payload->>'travel_document_checked')::boolean,false),coalesce((p_payload->>'permission_checked')::boolean,false),coalesce((p_payload->>'record_retained_externally')::boolean,false),left(coalesce(p_payload->>'arrived_from',''),120),left(coalesce(p_payload->>'previous_stay',''),250),left(coalesce(p_payload->>'purpose',''),80),left(coalesce(p_payload->>'next_destination',''),250),left(coalesce(p_payload->>'arrival_reference',''),120),case when length(trim(coalesce(p_payload->>'arrival_reference','')))>0 then now()end,left(coalesce(p_payload->>'departure_reference',''),120),case when length(trim(coalesce(p_payload->>'departure_reference','')))>0 then now()end,auth.uid())
  on conflict(stay_id)do update set travel_document_checked=excluded.travel_document_checked,permission_checked=excluded.permission_checked,record_retained_externally=excluded.record_retained_externally,arrived_from=excluded.arrived_from,previous_stay=excluded.previous_stay,purpose=excluded.purpose,next_destination=excluded.next_destination,arrival_reference=excluded.arrival_reference,arrival_reported_at=case when bite_stay_compliance.arrival_reference=excluded.arrival_reference then bite_stay_compliance.arrival_reported_at else excluded.arrival_reported_at end,departure_reference=excluded.departure_reference,departure_reported_at=case when bite_stay_compliance.departure_reference=excluded.departure_reference then bite_stay_compliance.departure_reported_at else excluded.departure_reported_at end,updated_by=auth.uid(),updated_at=now();
 elsif p_action='attach_outlet' then
  rid:=(p_payload->>'restaurant_id')::uuid;
  if not 'restaurant_menu'=any(prop.capabilities) then raise exception 'Enable Restaurant or Hybrid modules first';end if;
  if not public.has_restaurant_role(rid,array['owner']) or (select count(*) from public.restaurant_members where restaurant_id=rid and role='owner')<>1 or not exists(select 1 from public.restaurants where id=rid and status='Active' and onboarding_status='approved') then raise exception 'One verified owner and an approved active restaurant required' using errcode='42501';end if;
  if exists(select 1 from public.bite_property_outlets where restaurant_id=rid and property_id<>p_property) then raise exception 'This outlet is already assigned to another property';end if;
  insert into public.bite_property_outlets(property_id,restaurant_id)values(p_property,rid)on conflict do nothing;entity:=rid;
 elsif p_action='outlet_application' then
  if not 'restaurant_menu'=any(prop.capabilities) then raise exception 'Choose Restaurant or Hybrid business modules first';end if;
  if exists(select 1 from public.bite_outlet_applications a join public.restaurants r on r.id=a.restaurant_id where a.property_id=p_property and r.onboarding_status in ('pending','rejected')) then raise exception 'Review the existing application before submitting another';end if;
  if (select count(*) from public.bite_properties where business_id=prop.business_id)>20 or (select count(*) from public.bite_outlet_applications where submitted_by=auth.uid())>=20 then raise exception 'Contact Bite to review additional outlets';end if;
  if length(trim(coalesce(p_payload->>'name',''))) not between 1 and 120 or length(trim(coalesce(p_payload->>'city',''))) not between 1 and 100 or length(trim(coalesce(p_payload->>'address',''))) not between 3 and 500 or p_payload->>'phone' !~ '^[+0-9 ()-]{7,20}$' then raise exception 'Enter the actual restaurant name, city, address and contact phone';end if;
  rid:=gen_random_uuid();
  insert into public.bite_outlet_applications(restaurant_id,property_id,submitted_by)values(rid,p_property,auth.uid());
  insert into public.restaurants(id,name,city,address,phone,email,contact_person,status,onboarding_status,onboarding_submitted_at,is_published,created_by)
  values(rid,trim(p_payload->>'name'),trim(p_payload->>'city'),trim(p_payload->>'address'),trim(p_payload->>'phone'),(select email from auth.users where id=auth.uid()),left(coalesce(p_payload->>'contact_person',''),120),'Lead added','pending',now(),false,auth.uid());
  insert into public.restaurant_members(restaurant_id,user_id,role)values(rid,auth.uid(),'owner')on conflict do nothing;entity:=rid;
  result:=jsonb_build_object('id',rid,'status','pending','confirmed',true);
 elsif p_action='outlet_application_edit' then
  rid:=(p_payload->>'restaurant_id')::uuid;
  if not exists(select 1 from public.bite_outlet_applications a join public.restaurants r on r.id=a.restaurant_id where a.property_id=p_property and a.restaurant_id=rid and a.submitted_by=auth.uid() and r.onboarding_status in ('pending','rejected')) then raise exception 'Only your pending/rejected application can be edited' using errcode='42501';end if;
  if length(trim(coalesce(p_payload->>'name',''))) not between 1 and 120 or length(trim(coalesce(p_payload->>'address',''))) not between 3 and 500 then raise exception 'Enter the requested name and full address';end if;
  if exists(select 1 from public.restaurant_change_requests where restaurant_id=rid and request_type='profile' and status='Pending') then raise exception 'An existing profile correction is awaiting Admin review';end if;
  insert into public.restaurant_change_requests(restaurant_id,requested_by,request_type,proposed_values)values(rid,auth.uid(),'profile',jsonb_build_object('name',trim(p_payload->>'name'),'address',trim(p_payload->>'address')))returning id into entity;
 elsif p_action='config' then
  select coalesce(array_agg(value),'{}'::text[]) into caps from jsonb_array_elements_text(p_payload->'capabilities');
  if caps is null or not caps <@ private.bite_default_capabilities('hybrid') then raise exception 'Unknown business module'; end if;
  if p_payload->>'business_type' not in ('restaurant','hotel','hybrid') then raise exception 'Choose a valid business type'; end if;
  if p_payload->>'business_type' in ('hotel','hybrid') and not 'hotel_rooms'=any(caps) then raise exception 'Hotel business type requires the hotel module bundle'; end if;
  if p_payload->>'business_type' in ('restaurant','hybrid') and not 'restaurant_menu'=any(caps) then raise exception 'Restaurant business type requires its menu module'; end if;
  if ('hotel_rooms'=any(caps)) <> ('folios'=any(caps)) or ('hotel_rooms'=any(caps)) <> ('reservations'=any(caps)) or ('hotel_rooms'=any(caps)) <> ('guest_register'=any(caps)) or ('hotel_rooms'=any(caps)) <> ('housekeeping'=any(caps)) or ('hotel_rooms'=any(caps)) <> ('hotel_incidentals'=any(caps)) then raise exception 'Hotel rooms, register, reservations, folios, housekeeping and incidentals must stay enabled together'; end if;
  if ('charge_to_room'=any(caps) or 'room_service'=any(caps)) and not (array['hotel_rooms','folios','restaurant_pos','restaurant_menu'] <@ caps) then raise exception 'Room service and room charging require hotel folios and restaurant POS/menu'; end if;
  if ('restaurant_pos'=any(caps) or 'online_food_orders'=any(caps)) and not 'restaurant_menu'=any(caps) then raise exception 'POS and online orders require Menu'; end if;
  if ('dine_in'=any(caps) or 'takeaway'=any(caps)) and not 'restaurant_pos'=any(caps) then raise exception 'Dine-in and takeaway require POS'; end if;
  if p_payload->>'business_type'='hotel' and caps && array['restaurant_pos','restaurant_menu','online_food_orders','dine_in','takeaway','room_service','charge_to_room'] then raise exception 'Hotel-only cannot enable restaurant modules'; end if;
  if p_payload->>'business_type'='restaurant' and 'hotel_rooms'=any(caps) then raise exception 'Choose Hybrid to add rooms to a restaurant'; end if;
  if 'hotel_rooms'=any(prop.capabilities) and not 'hotel_rooms'=any(caps) and
   (exists(select 1 from public.bite_stays where property_id=p_property and status in ('reserved','in_house')) or exists(select 1 from public.bite_folios f where f.property_id=p_property and (f.status='open' or (private.bite_folio_totals(f.id)->>'deposit_held')::numeric<>0))) then raise exception 'Active stays, reservations or unsettled folios prevent disabling hotel modules'; end if;
  if not array['restaurant_pos','restaurant_menu','online_food_orders'] <@ caps and exists(
   select 1 from public.bite_property_outlets o join public.orders r on r.restaurant_id=o.restaurant_id
   where o.property_id=p_property and not r.is_demo
   and (not 'restaurant_menu'=any(caps) or (not 'restaurant_pos'=any(caps) and r.channel like 'POS - %') or (not 'online_food_orders'=any(caps) and r.channel not like 'POS - %'))
   and (r.status in ('Received','Accepted','Preparing','Ready','Handed Over') or exists(select 1 from public.bite_refund_jobs j where j.order_id=r.id and j.status not in ('succeeded','cancelled')))) then raise exception 'Resolve active orders/refunds before disabling food modules'; end if;
  if 'restaurant_pos'=any(prop.capabilities) and not 'restaurant_pos'=any(caps) and exists(
   select 1 from public.bite_property_outlets o join public.restaurant_order_payment_summaries s on s.restaurant_id=o.restaurant_id
   where o.property_id=p_property and s.balance_amount>0) then raise exception 'Resolve unpaid POS balances before disabling POS'; end if;
  if 'online_food_orders'=any(prop.capabilities) and not 'online_food_orders'=any(caps) and exists(
   select 1 from public.bite_property_outlets o join public.bite_live_checkout_intents i on i.restaurant_id=o.restaurant_id
   where o.property_id=p_property and i.status not in ('expired','cancelled','failed','activated')) then raise exception 'Resolve pending online checkouts before disabling online ordering'; end if;
  if coalesce((p_payload->'tax_profile'->>'reviewed')::boolean,false) then
   if nullif(p_payload->'tax_profile'->>'gstin','') is not null and (p_payload->'tax_profile'->>'gstin') !~ '^[0-9]{2}[A-Z0-9]{13}$' then raise exception 'GSTIN format invalid'; end if;
   if coalesce((p_payload->'tax_profile'->>'room_rate')::numeric,0) not between 0 and 100 or coalesce((p_payload->'tax_profile'->>'incidental_rate')::numeric,0) not between 0 and 100 then raise exception 'Tax rate invalid'; end if;
  end if;
  update public.bite_properties set name=trim(p_payload->>'name'),business_type=p_payload->>'business_type',capabilities=caps,
   address=left(coalesce(p_payload->>'address',''),500),phone=left(coalesce(p_payload->>'phone',''),20),
   tax_profile=coalesce(p_payload->'tax_profile','{"reviewed":false}'::jsonb),updated_at=now() where id=p_property;
  entity:=p_property;
 elsif p_action='close_shift' then
  v_arrival:=(p_payload->>'shift_date')::date;v_lock:=coalesce((p_payload->>'lock_journals')::boolean,false);
  if v_arrival is null or v_arrival>(now() at time zone prop.timezone)::date then raise exception 'Choose a completed/current day';end if;
  select id into v_closing from public.bite_property_shift_closings where property_id=p_property and shift_date=v_arrival;
  if v_closing is not null and (not v_lock or (select locked from public.bite_property_shift_closings where id=v_closing)) then raise exception 'Closing already exists; review its saved snapshot';end if;
  if v_lock then
   for v_key in select distinct hashtextextended('bite.cashbook.day.v1|'||restaurant_id::text||'|'||v_arrival::text,0) from public.bite_property_outlets where property_id=p_property order by 1 loop perform pg_advisory_xact_lock(v_key);end loop;
   if exists(select 1 from public.bite_folio_entries where property_id=p_property and status='pending' and (created_at at time zone prop.timezone)::date=v_arrival) then raise exception 'Verify or void pending hotel receipts before locking the day';end if;
  end if;
  total:=private.bite_property_report(p_property,v_arrival,v_arrival);
  if p_payload->>'source_hash' is distinct from total->>'source_hash' then raise exception 'Ledger changed. Refresh and review before closing';end if;
  amount:=(p_payload->>'opening_cash')::numeric;tax:=(p_payload->>'counted_cash')::numeric;
  if amount is null or tax is null or amount not between 0 and 999999999999.99 or tax not between 0 and 999999999999.99 or amount<>round(amount,2) or tax<>round(tax,2) then raise exception 'Valid opening and counted cash required';end if;
  v_expected_cash:=amount+(total->>'cash_movement')::numeric;
  if v_expected_cash not between 0 and 999999999999.99 then raise exception 'Opening cash insufficient for cash outflows';end if;
  desc_text:=left(trim(coalesce(p_payload->>'notes','')),500);
  if tax<>v_expected_cash and length(desc_text)<8 then raise exception 'Explain the cash difference (at least 8 characters)';end if;
  if v_closing is null then
   insert into public.bite_property_shift_closings(property_id,shift_date,opening_cash,counted_cash,expected_cash,difference,notes,snapshot,created_by)
   values(p_property,v_arrival,amount,tax,v_expected_cash,tax-v_expected_cash,desc_text,total,auth.uid())returning id into v_closing;
  end if;
  if v_lock then update public.bite_property_shift_closings set locked=true,locked_at=now(),locked_by=auth.uid(),lock_review=total||jsonb_build_object('opening_cash',amount,'counted_cash',tax,'expected_cash',v_expected_cash,'difference',tax-v_expected_cash,'notes',desc_text) where id=v_closing;end if;
  entity:=v_closing;
 elsif p_action='pos_sale' then
  rid:=(p_payload->>'restaurant_id')::uuid;
  if not exists(select 1 from public.bite_property_outlets where property_id=p_property and restaurant_id=rid) or not public.has_restaurant_role(rid,array['owner','manager','staff']) then raise exception 'Authorized POS outlet required' using errcode='42501';end if;
  if p_payload->>'channel' not in ('POS - Counter','POS - Dine-in','POS - Takeaway') then raise exception 'Select a POS order type';end if;
  select sum(round((value->>'quantity')::numeric*(value->>'unit_price')::numeric,2)) into amount from jsonb_array_elements(p_payload->'items');
  if (p_payload->>'paid_amount')::numeric is distinct from amount then raise exception 'Dine-in, takeaway and cashier Pay Now bills require full recorded payment. Use room billing for an occupied guest';end if;
  entity:=public.create_pos_order_with_payment(rid,'POS-'||p_request::text,p_payload->>'channel',left(p_payload->>'customer_name',120),left(p_payload->>'customer_phone',20),p_payload->'items',amount,p_payload->>'payment_method',(now() at time zone prop.timezone)::date,p_payload->>'reference',nullif(p_payload->>'table_id','')::uuid);
  result:=jsonb_build_object('id',entity,'order_id',entity,'order_code','POS-'||p_request::text,'confirmed',true);
 elsif p_action='expense' then
  if (p_payload->>'amount')::numeric<>round((p_payload->>'amount')::numeric,2) then raise exception 'Maximum two decimal places'; end if;
  insert into public.bite_property_expenses(property_id,description,amount,expense_date,method,created_by)
  values(p_property,trim(p_payload->>'description'),(p_payload->>'amount')::numeric,(p_payload->>'expense_date')::date,p_payload->>'method',auth.uid()) returning id into entity;
 elsif p_action='member' then
  if entity is null then
   if (select count(*) from auth.users u where lower(u.email)=lower(trim(p_payload->>'email')))<>1 then raise exception 'Exactly one registered staff account must match this email'; end if;
   select u.id into entity from auth.users u where lower(u.email)=lower(trim(p_payload->>'email'));
  end if;
  if p_payload->>'role' not in ('manager','receptionist','cashier','housekeeping','accountant') then raise exception 'Choose a permitted staff role'; end if;
  if entity=(select owner_id from public.bite_businesses where id=prop.business_id) or exists(select 1 from public.platform_admins where user_id=entity) then raise exception 'Cannot reassign property owner or platform admin'; end if;
  if not exists(select 1 from auth.users where id=entity) then raise exception 'Registered user ID required'; end if;
  insert into public.bite_property_members values(p_property,entity,p_payload->>'role',coalesce((p_payload->>'active')::boolean,true))
   on conflict(property_id,user_id) do update set role=excluded.role,active=excluded.active;
 -- Link only explicitly assigned cashiers/managers to this owner's outlets.
  -- Existing independent memberships are never overwritten or removed.
  for rid in select restaurant_id from public.bite_property_outlets where property_id=p_property loop
   if not public.has_restaurant_role(rid,array['owner']) then raise exception 'Only the linked outlet owner may grant restaurant access' using errcode='42501';end if;
   if p_payload->>'role' in ('cashier','manager') and coalesce((p_payload->>'active')::boolean,true) then
    if not exists(select 1 from public.restaurant_members where restaurant_id=rid and user_id=entity) then
     insert into public.restaurant_members(restaurant_id,user_id,role) values(rid,entity,case when p_payload->>'role'='manager' then 'manager' else 'staff' end);
     insert into public.bite_cashier_outlet_grants(property_id,user_id,restaurant_id) values(p_property,entity,rid);
    end if;
   else
    delete from public.restaurant_members m where m.restaurant_id=rid and m.user_id=entity and m.role in ('staff','manager') and exists(select 1 from public.bite_cashier_outlet_grants g where g.property_id=p_property and g.restaurant_id=rid and g.user_id=entity);
    delete from public.bite_cashier_outlet_grants where property_id=p_property and restaurant_id=rid and user_id=entity;
   end if;
  end loop;
 elsif p_action='room_save' then
  if entity is null then
   insert into public.bite_rooms(property_id,number,room_type,floor,nightly_rate,adults,children)
   values(p_property,trim(p_payload->>'number'),trim(p_payload->>'room_type'),left(coalesce(p_payload->>'floor',''),30),(p_payload->>'nightly_rate')::numeric,(p_payload->>'adults')::integer,(p_payload->>'children')::integer) returning id into entity;
  else
   select * into strict room from public.bite_rooms where id=entity and property_id=p_property;
   if exists(select 1 from public.bite_stays where room_id=entity and status in ('reserved','in_house')) and not coalesce((p_payload->>'active')::boolean,true) then raise exception 'Room has active or reserved stays'; end if;
   update public.bite_rooms set number=trim(p_payload->>'number'),room_type=trim(p_payload->>'room_type'),floor=left(coalesce(p_payload->>'floor',''),30),nightly_rate=case when p_payload?'nightly_rate'then(p_payload->>'nightly_rate')::numeric else nightly_rate end,adults=case when p_payload?'adults'then(p_payload->>'adults')::integer else adults end,children=case when p_payload?'children'then(p_payload->>'children')::integer else children end,active=coalesce((p_payload->>'active')::boolean,true) where id=entity;
  end if;
 elsif p_action='room_privacy' then
  select * into strict room from public.bite_rooms where id=entity and property_id=p_property;
  if not exists(select 1 from public.bite_stays where room_id=entity and status='in_house') and coalesce((p_payload->>'do_not_disturb')::boolean,false) then raise exception 'Do Not Disturb applies to occupied rooms';end if;
  if coalesce((p_payload->>'cleaning_requested')::boolean,false) then perform private.bite_ensure_cleaning(p_property,entity,(select id from public.bite_stays where room_id=entity and status='in_house' limit 1),coalesce(p_payload->>'note','Stayover cleaning'));end if;
  update public.bite_rooms set do_not_disturb=coalesce((p_payload->>'do_not_disturb')::boolean,false),cleaning_requested=coalesce((p_payload->>'cleaning_requested')::boolean,false),status_note=left(coalesce(p_payload->>'note',''),250) where id=entity;
 elsif p_action='room_status' then
  select * into strict room from public.bite_rooms where id=entity and property_id=p_property;
  stat:=p_payload->>'status';
  if room.do_not_disturb and stat in ('cleaning','ready') then raise exception 'Do Not Disturb is active. Confirm permission before starting cleaning';end if;
  if stat not in ('ready','dirty','cleaning','blocked') then raise exception 'Invalid room status'; end if;
  if stat='ready' and role_name='housekeeping' then raise exception 'Supervisor must inspect and mark Ready' using errcode='42501'; end if;
  if stat='blocked' and role_name not in ('owner','manager') then raise exception 'Manager must block rooms' using errcode='42501'; end if;
  if stat='blocked' and exists(select 1 from public.bite_stays where room_id=entity and status='in_house') then raise exception 'Move guest before blocking occupied room'; end if;
  if stat='ready' then update public.bite_service_tasks set status='completed',updated_at=now() where property_id=p_property and room_id=entity and kind='cleaning' and status not in ('completed','cancelled');end if;
  update public.bite_rooms set housekeeping=stat,cleaning_requested=case when stat='ready' then false else cleaning_requested end,status_note=left(coalesce(p_payload->>'note',''),250) where id=entity;
 elsif p_action='guest_save' then
  if entity is null then
   insert into public.bite_guests(property_id,full_name,phone,country,email,address,id_type,id_last4,is_oci)
   values(p_property,trim(p_payload->>'full_name'),trim(p_payload->>'phone'),coalesce(nullif(trim(p_payload->>'country'),''),'India'),left(coalesce(p_payload->>'email',''),120),left(coalesce(p_payload->>'address',''),500),coalesce(p_payload->>'id_type',''),coalesce(p_payload->>'id_last4',''),coalesce((p_payload->>'is_oci')::boolean,false)) returning id into entity;
  else
   update public.bite_guests set full_name=trim(p_payload->>'full_name'),phone=trim(p_payload->>'phone'),country=coalesce(nullif(trim(p_payload->>'country'),''),'India'),email=left(coalesce(p_payload->>'email',''),120),address=left(coalesce(p_payload->>'address',''),500),id_type=coalesce(p_payload->>'id_type',''),id_last4=coalesce(p_payload->>'id_last4',''),is_oci=coalesce((p_payload->>'is_oci')::boolean,is_oci) where id=entity and property_id=p_property;
   if not found then raise exception 'Guest not found'; end if;
  end if;
 elsif p_action='reserve_group' then
  if coalesce(jsonb_typeof(p_payload->'rooms'),'')<>'array' or jsonb_array_length(p_payload->'rooms') not between 1 and 50 then raise exception 'Choose 1 to 50 rooms for a group'; end if;
  insert into public.bite_booking_groups(property_id,name,payer_guest_id)
  values(p_property,trim(p_payload->>'name'),(p_payload->>'guest_id')::uuid) returning id into v_group;
  for unit in select value from jsonb_array_elements(p_payload->'rooms') loop
   result:=private.bite_property_command(p_property,'reserve',jsonb_build_object('guest_id',p_payload->>'guest_id','room_id',unit->>'room_id','adults',coalesce(unit->'adults','1'::jsonb),'children',coalesce(unit->'children','0'::jsonb),'arrival',p_payload->>'arrival','departure',p_payload->>'departure','compliance_note',coalesce(p_payload->>'compliance_note',''))||case when unit?'nightly_rate'then jsonb_build_object('nightly_rate',unit->'nightly_rate','terms_at_checkin',true)else '{}'::jsonb end,gen_random_uuid());
   update public.bite_stays set group_id=v_group where id=(result->>'id')::uuid;
   group_stays:=group_stays||jsonb_build_array(result);
  end loop;
  entity:=v_group;result:=jsonb_build_object('id',v_group,'stays',group_stays,'confirmed',true);
 elsif p_action='reserve' then
  guest:=(p_payload->>'guest_id')::uuid; room_id:=(p_payload->>'room_id')::uuid;
  v_arrival:=(p_payload->>'arrival')::date; v_departure:=(p_payload->>'departure')::date;
  a:=(p_payload->>'adults')::integer; c:=coalesce((p_payload->>'children')::integer,0);
  select * into strict room from public.bite_rooms where id=room_id and property_id=p_property and active;
  if v_arrival is null or v_departure is null or v_departure<=v_arrival or v_departure-v_arrival>365 then raise exception 'Choose valid stay dates (maximum 365 nights)'; end if;
  perform private.bite_check_room_timing(p_property,room.id,v_arrival,v_departure);
  if nullif(p_payload->>'quote_hash','') is not null then q:=private.bite_reservation_quote(p_property,p_payload||jsonb_build_object('mode',p_payload->>'booking_mode'));if p_payload->>'quote_hash'<>q->>'quote_hash' then raise exception 'Room quote changed. Review the current rates again';end if;end if;
  if room.housekeeping='blocked' then raise exception 'Room is blocked for maintenance'; end if;
  if a is null or a not between 1 and 20 or c is null or c not between 0 and 20 then raise exception 'Enter valid adult and child counts';end if;
  if not coalesce((p_payload->>'terms_at_checkin')::boolean,false)and(a>room.adults or c>room.children)then raise exception 'Room occupancy limit exceeded';end if;
  if exists(select 1 from public.bite_stays s where s.room_id=room.id and s.status in ('reserved','in_house') and daterange(s.arrival,s.departure,'[)') && daterange(v_arrival,v_departure,'[)')) then raise exception 'Room already reserved for these dates'; end if;
  amount:=coalesce((p_payload->>'nightly_rate')::numeric,room.nightly_rate);
  if amount is null or amount not between 0 and 9999999999.99 or amount<>round(amount,2)then raise exception 'Enter the agreed room rent at check-in';end if;
  if amount<>room.nightly_rate and role_name not in ('owner','manager')and not coalesce((p_payload->>'terms_at_checkin')::boolean,false)then raise exception 'Manager approval required for rate override' using errcode='42501'; end if;
  rate:=case when coalesce((prop.tax_profile->>'reviewed')::boolean,false)and nullif(prop.tax_profile->>'gstin','')is not null then case when amount>7500 then 18 else 5 end else 0 end;
  cfg:=prop.hotel_policy||jsonb_build_object('terms_at_checkin',coalesce((p_payload->>'terms_at_checkin')::boolean,false),'checkin_time',prop.checkin_time,'checkout_time',prop.checkout_time,'fee_tax_rate',case when coalesce((prop.tax_profile->>'reviewed')::boolean,false) then coalesce((prop.hotel_policy->>'fee_tax_rate')::numeric,0) else 0 end);
  if p_payload->>'booking_source'='external_booking' and length(trim(coalesce(p_payload->>'booking_reference','')))<3 then raise exception 'Record the external booking reference';end if;
  insert into public.bite_stays(property_id,guest_id,room_id,arrival,departure,adults,children,nightly_rate,room_tax_rate,compliance_note,policy_snapshot,scheduled_arrival_at,standard_checkout_at,expected_checkout_at,booking_source,booking_reference)
  values(p_property,guest,room.id,v_arrival,v_departure,a,c,amount,rate,left(coalesce(p_payload->>'compliance_note',''),250),cfg,(v_arrival+prop.checkin_time) at time zone prop.timezone,(v_departure+prop.checkout_time) at time zone prop.timezone,(v_departure+prop.checkout_time) at time zone prop.timezone,coalesce(p_payload->>'booking_source','walk_in'),left(coalesce(p_payload->>'booking_reference',''),120))returning id into entity;
  insert into public.bite_folios(property_id,stay_id)values(p_property,entity)returning id into folio_id;
  if coalesce((p_payload->>'advance_amount')::numeric,0)<>0 then
   amount:=(p_payload->>'advance_amount')::numeric;
   if amount is null or amount not between 0.01 and 999999999999.99 or amount<>round(amount,2) or amount>(select s.nightly_rate from public.bite_stays s where s.id=entity)*(v_departure-v_arrival)*(1+rate/100) then raise exception 'Advance exceeds the current room quote or is invalid';end if;
   stat:=case when p_payload->>'advance_method' in ('UPI','Card','Bank Transfer') then 'pending' else 'confirmed' end;
   if coalesce((p_payload->>'advance_verified')::boolean,false) then
    if role_name not in ('owner','manager') or length(trim(coalesce(p_payload->>'advance_reference','')))<3 then raise exception 'Owner/manager bank verification and reference required' using errcode='42501';end if;stat:='confirmed';
   end if;
   insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,method,reference,status,created_by)values(p_property,folio_id,'advance','payment','Recorded booking advance; external reference '||left(coalesce(p_payload->>'booking_reference',''),100),amount,p_payload->>'advance_method',left(coalesce(p_payload->>'advance_reference',''),100),stat,auth.uid());
  end if;
 elsif p_action in ('reservation_edit','checkin','move','extend','cancel','no_show') then
  select * into strict stay from public.bite_stays where id=entity and property_id=p_property;
  select * into strict folio from public.bite_folios where stay_id=stay.id and property_id=p_property;
  if folio.status<>'open' then raise exception 'Folio already settled'; end if;
  if p_action='reservation_edit' then
   if stay.status<>'reserved' then raise exception 'Only an unarrived reservation can be corrected'; end if;
   v_arrival:=(p_payload->>'arrival')::date;v_departure:=(p_payload->>'departure')::date;
   room_id:=(p_payload->>'room_id')::uuid;a:=(p_payload->>'adults')::integer;c:=(p_payload->>'children')::integer;
   if v_departure<=v_arrival or v_departure-v_arrival>365 then raise exception 'Choose valid stay dates'; end if;
   select * into strict room from public.bite_rooms where id=room_id and property_id=p_property and active and housekeeping<>'blocked';
   if a is null or a not between 1 and 20 or c is null or c not between 0 and 20 then raise exception 'Enter valid adult and child counts';end if;
  if not (coalesce((p_payload->>'terms_at_checkin')::boolean,false)or coalesce((stay.policy_snapshot->>'terms_at_checkin')::boolean,false))and(a>room.adults or c>room.children)then raise exception 'Room occupancy limit exceeded';end if;
   if exists(select 1 from public.bite_stays s where s.id<>stay.id and s.room_id=room.id and s.status in ('reserved','in_house') and daterange(s.arrival,s.departure,'[)') && daterange(v_arrival,v_departure,'[)')) then raise exception 'Room already reserved for corrected dates'; end if;
   perform private.bite_check_room_timing(p_property,room.id,v_arrival,v_departure,stay.id);
   update public.bite_stays set scheduled_arrival_at=(v_arrival+coalesce((stay.policy_snapshot->>'checkin_time')::time,prop.checkin_time))at time zone prop.timezone,standard_checkout_at=(v_departure+coalesce((stay.policy_snapshot->>'checkout_time')::time,prop.checkout_time))at time zone prop.timezone,expected_checkout_at=(v_departure+coalesce((stay.policy_snapshot->>'checkout_time')::time,prop.checkout_time))at time zone prop.timezone,policy_snapshot=case when coalesce((p_payload->>'terms_at_checkin')::boolean,false)then policy_snapshot||'{"terms_at_checkin":true}'::jsonb else policy_snapshot end,room_id=room.id,arrival=v_arrival,departure=v_departure,adults=a,children=c where id=stay.id;
  elsif p_action='checkin' then
   if stay.status='in_house' then result:=jsonb_build_object('id',stay.id,'folio_id',folio.id,'already_complete',true);
   else
    if stay.status<>'reserved' then raise exception 'Reservation is not available for check-in'; end if;
    if stay.arrival>(now() at time zone prop.timezone)::date then raise exception 'Arrival date is in the future'; end if;
    if stay.departure<=(now() at time zone prop.timezone)::date then raise exception 'Update expired reservation dates before check-in'; end if;
    select * into strict room from public.bite_rooms where id=stay.room_id and property_id=p_property and active;
    if exists(select 1 from public.bite_stays pre where pre.room_id=room.id and pre.id<>stay.id and pre.status in ('reserved','in_house') and pre.departure=stay.arrival and coalesce(pre.expected_checkout_at,(pre.departure+prop.checkout_time)at time zone prop.timezone)>now()) then raise exception 'Resolve the earlier stay before early arrival';end if;
    if room.housekeeping='blocked'or(coalesce((select pref.show_housekeeping from public.bite_property_ui_preferences pref where pref.property_id=p_property),false)and room.housekeeping<>'ready')or exists(select 1 from public.bite_stays where room_id=room.id and status='in_house') then raise exception 'Room is occupied or not inspected Ready'; end if;
    update public.bite_stays set status='in_house',checked_in_at=now() where id=stay.id;
    amount:=stay.nightly_rate*(stay.departure-stay.arrival); tax:=round(amount*stay.room_tax_rate/100,2);
    if amount>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,created_by,service_from,service_to,unit_rate) values(p_property,folio.id,'charge','room',(stay.departure-stay.arrival)||' nights · room '||room.number,amount,tax,auth.uid(),stay.arrival,stay.departure,stay.nightly_rate);end if;
    cfg:=stay.policy_snapshot;
    if coalesce((cfg->>'reviewed')::boolean,false) and now()<coalesce(stay.scheduled_arrival_at,(stay.arrival+prop.checkin_time)at time zone prop.timezone) and coalesce((cfg->>'early_checkin_fee')::numeric,0)>0 then
     amount:=(cfg->>'early_checkin_fee')::numeric;
     insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,created_by,policy_tag)values(p_property,folio.id,'charge','room','Reviewed early check-in fee',amount,round(amount*coalesce((cfg->>'fee_tax_rate')::numeric,0)/100,2),auth.uid(),'early_checkin');
    end if;
   end if;
  elsif p_action='move' then
   if stay.status not in ('reserved','in_house') then raise exception 'Only an active stay/reservation can move rooms'; end if;
   room_id:=(p_payload->>'room_id')::uuid;
   select * into strict room from public.bite_rooms where id=room_id and property_id=p_property and active and housekeeping<>'blocked';
   perform private.bite_check_room_timing(p_property,room.id,stay.arrival,stay.departure,stay.id);
   if stay.status='in_house' and exists(select 1 from public.bite_stays where room_id=room.id and status='in_house') then raise exception 'Target room is occupied';end if;
   if stay.status='in_house'and(room.housekeeping='blocked'or(coalesce((select pref.show_housekeeping from public.bite_property_ui_preferences pref where pref.property_id=p_property),false)and room.housekeeping<>'ready'))then raise exception 'Target room must be inspected Ready'; end if;
   if room.id=stay.room_id then raise exception 'Select another room'; end if;
   if not coalesce((stay.policy_snapshot->>'terms_at_checkin')::boolean,false)and(room.adults<stay.adults or room.children<stay.children)then raise exception 'Room occupancy limit exceeded'; end if;
   if exists(select 1 from public.bite_stays s where s.room_id=room.id and s.status in ('reserved','in_house') and daterange(s.arrival,s.departure,'[)') && daterange(stay.arrival,stay.departure,'[)')) then raise exception 'Target room has conflicting stay'; end if;
   if stay.status='in_house' then
    update public.bite_service_tasks set room_id=room.id,updated_at=now() where property_id=p_property and stay_id=stay.id and kind='cleaning' and status not in ('completed','cancelled');
    if coalesce((select pref.show_housekeeping from public.bite_property_ui_preferences pref where pref.property_id=p_property),false)then perform private.bite_ensure_cleaning(p_property,stay.room_id,null,'Room move: clean and inspect');end if;
    update public.bite_rooms d set do_not_disturb=o.do_not_disturb,cleaning_requested=o.cleaning_requested from public.bite_rooms o where d.id=room.id and o.id=stay.room_id;
    update public.bite_rooms set housekeeping=case when housekeeping='blocked'then'blocked'when coalesce((select pref.show_housekeeping from public.bite_property_ui_preferences pref where pref.property_id=p_property),false)then'dirty'else'ready'end,do_not_disturb=false,cleaning_requested=false where id=stay.room_id;
   end if;
   update public.bite_stays set room_id=room.id where id=stay.id;
  elsif p_action='extend' then
   if stay.status not in ('reserved','in_house') then raise exception 'Stay cannot be extended'; end if;
   v_departure:=(p_payload->>'departure')::date; n:=v_departure-stay.departure;
   if n<=0 or v_departure-stay.arrival>365 then raise exception 'Choose a later departure date'; end if;
   if exists(select 1 from public.bite_stays s where s.room_id=stay.room_id and s.id<>stay.id and s.status in ('reserved','in_house') and daterange(s.arrival,s.departure,'[)') && daterange(stay.departure,v_departure,'[)')) then raise exception 'Extension conflicts with another reservation'; end if;
   amount:=coalesce((p_payload->>'nightly_rate')::numeric,stay.nightly_rate);
   if amount<>stay.nightly_rate and (role_name not in ('owner','manager') or stay.status<>'in_house') then raise exception 'Manager authorization and an in-house stay required for a new extension rate' using errcode='42501';end if;
   if amount<0 or amount<>round(amount,2) then raise exception 'Valid extension rate required';end if;
   v_extension_rate:=amount;amount:=v_extension_rate*n;
   if stay.status='in_house' and amount>0 then insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,created_by,service_from,service_to,unit_rate) values(p_property,folio.id,'charge','room',n||' extra nights',amount,round(amount*stay.room_tax_rate/100,2),auth.uid(),stay.departure,v_departure,v_extension_rate); end if;
   update public.bite_stays set departure=v_departure,nightly_rate=v_extension_rate,standard_checkout_at=(v_departure+coalesce((stay.policy_snapshot->>'checkout_time')::time,prop.checkout_time))at time zone prop.timezone,expected_checkout_at=(v_departure+coalesce((stay.policy_snapshot->>'checkout_time')::time,prop.checkout_time))at time zone prop.timezone,late_fee_waived=false where id=stay.id;
  else
   if stay.status<>'reserved' then raise exception 'Only an unarrived reservation can be cancelled/no-show'; end if;
   if p_action='no_show' and (stay.arrival>(now() at time zone prop.timezone)::date or (stay.arrival=(now() at time zone prop.timezone)::date and (now() at time zone prop.timezone)::time<prop.checkin_time)) then raise exception 'No-show cannot be marked before the arrival cutoff'; end if;
   total:=private.bite_folio_totals(folio.id);
   if (total->>'paid')::numeric<>0 or (total->>'deposit_held')::numeric<>0 or (total->>'pending')::numeric<>0 or (total->>'balance')::numeric<>0 then raise exception 'Resolve advance, deposit and balance before cancellation'; end if;
   update public.bite_stays set status=case when p_action='cancel' then 'cancelled' else 'no_show' end where id=stay.id;
   update public.bite_folios set status='settled',settled_at=now() where id=folio.id;
  end if;
  folio_id:=folio.id;
 else
  folio_id:=(p_payload->>'folio_id')::uuid;
  select * into strict folio from public.bite_folios where id=folio_id and property_id=p_property;
  select * into strict stay from public.bite_stays where id=folio.stay_id and property_id=p_property;
  if folio.status='settled' then
   if p_action='checkout' then return jsonb_build_object('id',stay.id,'folio_id',folio.id,'already_complete',true,'invoice',folio.invoice_snapshot); end if;
   raise exception 'Settled folio is immutable';
  end if;
  total:=private.bite_folio_totals(folio.id);
  amount:=round((p_payload->>'amount')::numeric,2); desc_text:=left(trim(coalesce(p_payload->>'description','')),250);
  if p_action='split_bill' then
   if length(trim(coalesce(p_payload->>'first_name',''))) not between 1 and 120 or length(trim(coalesce(p_payload->>'second_name',''))) not between 1 and 120 or coalesce((p_payload->>'first_percent')::numeric,0) not between 0.01 and 99.99 then raise exception 'Two payer names and a percentage between 0.01 and 99.99 required';end if;
   update public.bite_folios set payer_split=jsonb_build_object('first_name',trim(p_payload->>'first_name'),'second_name',trim(p_payload->>'second_name'),'first_percent',(p_payload->>'first_percent')::numeric) where id=folio.id;
   entity:=folio.id;
  elsif p_action='checkout' then
   if stay.status<>'in_house' then raise exception 'Only an in-house stay can check out'; end if;
   if exists(select 1 from public.bite_service_tasks where stay_id=stay.id and kind='room_service' and status not in ('completed','cancelled')) then raise exception 'Complete or reverse outstanding room-service orders before checkout';end if;
   if exists(select 1 from public.bite_folio_refund_requests where folio_id=folio.id and status in ('requested','processing','failed')) then raise exception 'Resolve the outstanding hotel refund request before checkout';end if;
   if folio.checkout_policy is null and coalesce((stay.policy_snapshot->>'reviewed')::boolean,false) then q:=private.bite_policy_quote(stay.id,now());if (q->>'early_credit')::numeric>0 or (q->>'late_fee')::numeric>0 then raise exception 'Review and apply the agreed checkout policy first';end if;update public.bite_folios set checkout_policy=q where id=folio.id;end if;
   if (total->>'deposit_held')::numeric<>0 or (total->>'pending')::numeric<>0 or ((total->>'balance')::numeric<>0 and not exists(
    select 1 from private.bite_hotel_credit_approvals a
    where a.property_id=p_property and a.folio_id=folio.id
    and a.approved_balance=(total->>'balance')::numeric and a.approved_balance>0
    and a.approved_by=auth.uid() and a.request_id::text=p_payload->>'credit_approval_request'
   )) then raise exception 'Settle balance, pending payments and held deposit before checkout'; end if;
   invoice:=jsonb_build_object('number','BITE-'||replace(folio.id::text,'-',''),'issued_at',now(),'property',jsonb_build_object('name',prop.name,'address',prop.address,'phone',prop.phone),'tax_profile',prop.tax_profile,
    'guest',(select jsonb_build_object('name',full_name,'address',address) from public.bite_guests where id=stay.guest_id),'stay',to_jsonb(stay)||jsonb_build_object('status','checked_out','checked_out_at',now()),'room',(select jsonb_build_object('number',number,'room_type',room_type) from public.bite_rooms where id=stay.room_id),'totals',total,
    'entries',(select coalesce(jsonb_agg((to_jsonb(e)-'created_by')||jsonb_build_object('source_items',(select coalesce(jsonb_agg(jsonb_build_object('name',i.item_name,'quantity',i.quantity,'unit_price',i.unit_price)),'[]'::jsonb) from public.order_items i where i.order_id=e.source_order_id)) order by e.created_at),'[]'::jsonb) from public.bite_folio_entries e where e.folio_id=folio.id));
   invoice:=invoice||jsonb_build_object('splits',private.bite_split_invoice(invoice,folio.payer_split));
   update public.bite_folios set status='settled',settled_at=now(),invoice_number=invoice->>'number',invoice_snapshot=invoice where id=folio.id;
   update public.bite_stays set status='checked_out',checked_out_at=now() where id=stay.id;
   update public.bite_rooms set housekeeping=case when housekeeping='blocked'then'blocked'when coalesce((select pref.show_housekeeping from public.bite_property_ui_preferences pref where pref.property_id=p_property),false)then'dirty'else'ready'end,do_not_disturb=false,cleaning_requested=false where id=stay.room_id;
   update public.bite_service_tasks set status='cancelled',updated_at=now() where stay_id=stay.id and kind='cleaning' and status not in ('completed','cancelled');
   if coalesce((select pref.show_housekeeping from public.bite_property_ui_preferences pref where pref.property_id=p_property),false)then perform private.bite_ensure_cleaning(p_property,stay.room_id,null,'Checkout: clean and inspect');end if;
   entity:=stay.id; result:=jsonb_build_object('id',stay.id,'folio_id',folio.id,'invoice',invoice);
  elsif p_action in ('payment_confirm','payment_void') then
   select * into strict entry from public.bite_folio_entries where id=entity and folio_id=folio.id and property_id=p_property;
   if entry.kind not in ('payment','advance','deposit_hold') or entry.status<>'pending' then raise exception 'Only pending payments or deposits can be verified'; end if;
   if p_action='payment_void' then
    if desc_text='' then raise exception 'Reason for not-received payment required'; end if;
    update public.bite_folio_entries set status='void',reference=left('Not received: '||desc_text,100) where id=entry.id;
   else
   if entry.kind='payment' and entry.amount>(total->>'balance')::numeric then raise exception 'Payment exceeds current balance'; end if;
   if length(trim(coalesce(p_payload->>'reference','')))=0 then raise exception 'Verified bank/provider reference required'; end if;
   update public.bite_folio_entries set status='confirmed',reference=left(p_payload->>'reference',100) where id=entry.id;
   end if;
  elsif p_action in ('room_post','room_pos') then
   if stay.status<>'in_house' then raise exception 'Select an occupied guest stay'; end if;
   if p_action='room_pos' then
    rid:=(p_payload->>'restaurant_id')::uuid;
    if not private.bite_can(p_property,'restaurant_pos') or not exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=rid) or not public.has_restaurant_role(rid,array['owner','manager','staff']) then raise exception 'Authorized property POS outlet required' using errcode='42501'; end if;
    -- Reuse the existing POS engine. The whole sale + folio posting is one
    -- transaction, no restaurant cash receipt and no duplicate Khata debtor.
    order_id:=public.create_pos_order_with_payment(rid,'POS-ROOM-'||p_request::text,coalesce(p_payload->>'channel','POS - Counter'),
     (select full_name from public.bite_guests where id=stay.guest_id),'',p_payload->'items',0,null,current_date,null,null);
   amount:=coalesce((p_payload->>'discount')::numeric,0);
    if amount not between 0 and 999999999999.99 or amount<>round(amount,2) then raise exception 'Valid discount required';end if;
    if amount>0 then
     if role_name not in ('owner','manager') or length(trim(coalesce(p_payload->>'discount_reason','')))<3 then raise exception 'Manager approval and discount reason required' using errcode='42501';end if;
     if amount>=(select o.amount from public.orders o where o.id=order_id) then raise exception 'Discount must leave a positive food charge';end if;
     -- The matching folio proof is inserted before the coordinated update below.
    end if;
   else order_id:=(p_payload->>'order_id')::uuid; end if;
   select * into strict ord from public.orders where id=order_id for update;
   if not exists(select 1 from public.bite_property_outlets o where o.property_id=p_property and o.restaurant_id=ord.restaurant_id) or not public.has_restaurant_role(ord.restaurant_id,array['owner','manager','staff']) then raise exception 'Order belongs to another property/outlet' using errcode='42501'; end if;
   if ord.channel not like 'POS - %' or ord.status in ('Cancelled','Rejected') or ord.is_demo then raise exception 'Only genuine POS sales can be charged to room'; end if;
   if ord.restaurant_customer_id is not null or (ord.waived_off_amount<>0 and p_action<>'room_pos') or exists(select 1 from public.restaurant_order_payments where order_id=ord.id) or exists(select 1 from public.restaurant_order_refunds where order_id=ord.id) then raise exception 'Paid, Khata-linked, adjusted or refunded POS sale cannot be posted'; end if;
   if exists(select 1 from public.bite_folio_entries where source_order_id=ord.id) then raise exception 'POS sale already posted to a folio'; end if;
   insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,source_order_id,created_by)
   values(p_property,folio.id,'charge','food','POS '||ord.order_code||case when p_action='room_pos' and coalesce((p_payload->>'discount')::numeric,0)>0 then ' · discount '||(p_payload->>'discount')||': '||left(p_payload->>'discount_reason',60) else '' end,ord.amount-case when p_action='room_pos' then coalesce((p_payload->>'discount')::numeric,0) else 0 end,ord.id,auth.uid()) returning id into entity;
   if p_action='room_pos' and coalesce((p_payload->>'discount')::numeric,0)>0 then update public.orders set waived_off_amount=(p_payload->>'discount')::numeric where id=ord.id;end if;
   if p_action='room_pos' and p_payload->>'fulfilment'='room_service' then
    if not private.bite_can(p_property,'room_service') then raise exception 'Room service disabled' using errcode='42501';end if;
    insert into public.bite_service_tasks(property_id,kind,room_id,stay_id,order_id,note,created_by)values(p_property,'room_service',stay.room_id,stay.id,ord.id,left(coalesce(p_payload->>'service_note',''),250),auth.uid());
   end if;
   if p_action='room_pos' then result:=jsonb_build_object('id',ord.id,'order_id',ord.id,'entry_id',entity,'folio_id',folio.id,'confirmed',true); end if;
  elsif p_action='reverse' then
   select * into strict entry from public.bite_folio_entries where id=entity and folio_id=folio.id and property_id=p_property and kind='charge' and status='confirmed';
   if desc_text='' then raise exception 'Reversal reason required'; end if;
   if entry.source_order_id is not null then
    if not private.bite_can(p_property,'charge_to_room') then raise exception 'Room charge correction permission required' using errcode='42501'; end if;
    select * into strict ord from public.orders where id=entry.source_order_id for update;
    if not public.has_restaurant_role(ord.restaurant_id,array['owner','manager']) then raise exception 'Restaurant manager permission required' using errcode='42501'; end if;
   end if;
   insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,reversal_of,created_by)
   values(p_property,folio.id,'reversal',entry.category,desc_text,entry.amount,entry.tax_amount,entry.id,auth.uid()) returning id into entity;
   if entry.source_order_id is not null then
    -- The trigger below permits only this coordinated cancellation, once the
    -- immutable matching reversal exists in the same transaction.
    update public.orders set status='Cancelled' where id=entry.source_order_id;
    update public.bite_service_tasks set status='cancelled',updated_at=now() where order_id=entry.source_order_id and kind='room_service';
   end if;
  elsif p_action in ('charge','discount','payment','refund','deposit_hold','deposit_return','deposit_apply') then
   if amount is null or amount<=0 or (p_payload->>'amount')::numeric<>amount then raise exception 'Positive amount with maximum two decimals required'; end if;
   if desc_text='' then raise exception 'Description or reason required'; end if;
   kind:=p_action; tax:=0; stat:='confirmed';
   if p_action='charge' then
    if stay.status<>'in_house' or not private.bite_can(p_property,'hotel_incidentals') then raise exception 'Active stay and incidentals permission required'; end if;
    rate:=case when coalesce((prop.tax_profile->>'reviewed')::boolean,false) then coalesce((prop.tax_profile->>'incidental_rate')::numeric,0) else 0 end;
    tax:=round(amount*rate/100,2);
   elsif p_action in ('payment','deposit_hold') then
    if p_payload->>'method' not in ('Cash','UPI','Card','Bank Transfer','Other') then raise exception 'Select collection method'; end if;
    stat:=case when p_payload->>'method' in ('UPI','Card','Bank Transfer') then 'pending' else 'confirmed' end;
    if p_action='payment' then
     if stay.status='reserved' then
      if amount>round(stay.nightly_rate*(stay.departure-stay.arrival)*(1+stay.room_tax_rate/100),2)-(total->>'paid')::numeric-(total->>'pending')::numeric then raise exception 'Advance exceeds current room quote'; end if;
      kind:='advance';
     elsif amount>(total->>'balance')::numeric then raise exception 'Payment exceeds outstanding balance'; end if;
    end if;
   elsif p_action in ('deposit_return','deposit_apply') then
    if amount>(total->>'deposit_held')::numeric then raise exception 'Amount exceeds held deposit'; end if;
    if p_action='deposit_apply' and amount>(total->>'balance')::numeric then raise exception 'Applied deposit exceeds balance'; end if;
   elsif p_action='discount' then
    if amount>(total->>'balance')::numeric then raise exception 'Discount exceeds outstanding balance'; end if;
   elsif p_action='refund' then
    if exists(select 1 from public.bite_folio_refund_requests where folio_id=folio.id and status in ('requested','processing','failed')) then raise exception 'Use the existing refund request to record this return';end if;
    if amount>greatest(0,-(total->>'balance')::numeric) then raise exception 'Only existing overpayment/credit can be recorded as refunded'; end if;
   end if;
   insert into public.bite_folio_entries(property_id,folio_id,kind,category,description,amount,tax_amount,status,method,reference,created_by)
   values(p_property,folio.id,kind,case when kind in ('deposit_hold','deposit_return','deposit_apply') then 'deposit' when kind in ('payment','advance','refund') then 'payment' else case when kind='discount' and p_payload->>'category'='room' then 'room' else 'incidental' end end,desc_text,amount,tax,stat,p_payload->>'method',left(coalesce(p_payload->>'reference',''),100),auth.uid()) returning id into entity;
  else raise exception 'Unknown property action'; end if;
 end if;
 result:=coalesce(result,jsonb_build_object('id',entity,'folio_id',folio_id,'confirmed',true));
 insert into public.bite_property_commands values(p_property,p_request,p_action,p_payload,result,auth.uid(),now());
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id) values(p_property,auth.uid(),p_action,entity,p_request);
 return result;
end $function$;

CREATE OR REPLACE FUNCTION private.bite_property_command(p_property uuid, p_action text, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;previous_scope text:=coalesce(current_setting('bite.staff_room_charge_scope',true),'');begin
 perform private.bite_assert_staff_action(p_property,p_action,p_payload);
 if p_action='expense' and exists (
  select 1 from public.bite_properties where id=p_property and business_type in ('hotel','hybrid')
 ) and (private.bite_property_role(p_property) not in ('owner','manager') or not private.bite_can(p_property,'expenses')) then
  return private.bite_record_staff_property_expense(p_property,p_payload,p_request);
 end if;
 if p_action in('room_pos','room_post') and private.bite_staff_can(p_property,'room_charge') then perform set_config('bite.staff_room_charge_scope',p_property::text,true);end if;
 begin result:=private.bite_property_command_before_staff_permissions(p_property,p_action,p_payload,p_request);
 exception when others then perform set_config('bite.staff_room_charge_scope',previous_scope,true);raise;end;
 perform set_config('bite.staff_room_charge_scope',previous_scope,true);return result;
end $function$;

CREATE OR REPLACE FUNCTION private.bite_property_report_before_remaining(p_property uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;room_total numeric;extra_total numeric;food_total numeric;cash_total numeric;source_hash text;
begin
 if not private.bite_can(p_property,'reporting') then raise exception 'Reporting access denied' using errcode='42501';end if;
 if p_from is null or p_to is null or p_to<p_from or p_to-p_from>366 then raise exception 'Choose up to 367 report days';end if;
 select coalesce(sum(case when category='room' then (case when kind='charge' then 1 else -1 end)*(amount+tax_amount) else 0 end),0),
 coalesce(sum(case when category='incidental' then (case when kind='charge' then 1 else -1 end)*(amount+tax_amount) else 0 end),0)
 into room_total,extra_total from public.bite_folio_entries where property_id=p_property and status='confirmed' and kind in ('charge','discount','reversal') and (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to;
 select coalesce(sum(o.amount-o.waived_off_amount),0) into food_total from public.orders o join public.bite_property_outlets po on po.restaurant_id=o.restaurant_id
 where po.property_id=p_property and not o.is_demo and o.status not in ('Cancelled','Rejected') and (o.order_date at time zone 'Asia/Kolkata')::date between p_from and p_to and (o.channel !~* 'own platform|website|^web$' or exists(select 1 from public.order_financials f where f.order_id=o.id and f.payment_status='paid'));
 -- Cashbook already contains canonical POS receipts/refunds/restaurant expenses.
 -- Room food transfers have no POS receipt. Add hotel receipts/deposits once.
 with money as (
 select c.entry_id::text id,c.direction,c.amount,c.payment_method from public.restaurant_cashbook_entries c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.entry_date between p_from and p_to
 union all select e.id::text,case when e.kind in ('refund','deposit_return') then 'out' else 'in' end,e.amount,coalesce(e.method,'Other') from public.bite_folio_entries e where e.property_id=p_property and e.status='confirmed' and e.kind in ('payment','advance','refund','deposit_hold','deposit_return') and (e.created_at at time zone 'Asia/Kolkata')::date between p_from and p_to
 union all select e.id::text,'out',e.amount,e.method from public.bite_property_expenses e where e.property_id=p_property and e.expense_date between p_from and p_to
 ) select coalesce(sum(case when direction='in' then amount else -amount end) filter(where payment_method='Cash'),0),md5(coalesce(string_agg(id||direction||amount||payment_method,'|' order by id),'')),
 jsonb_build_object('methods',coalesce((select jsonb_agg(m) from (select payment_method,sum(case when direction='in' then amount else -amount end) net from money group by payment_method) m),'[]'::jsonb),'money_entries',count(*)) into cash_total,source_hash,v from money;
 return v||jsonb_build_object('room_revenue',room_total,'incidentals_revenue',extra_total,'food_revenue',food_total,'total_revenue',room_total+extra_total+food_total,'cash_movement',cash_total,'source_hash',source_hash,'from',p_from,'to',p_to,
 'closings',(select coalesce(jsonb_agg(c order by c.shift_date desc),'[]'::jsonb) from public.bite_property_shift_closings c where c.property_id=p_property and c.shift_date between p_from and p_to));
end $function$;

CREATE OR REPLACE FUNCTION private.bite_property_report(p_property uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$declare v jsonb;h text;r text;begin
 v:=private.bite_property_report_before_remaining(p_property,p_from,p_to);
 select md5(coalesce(string_agg(id::text||kind||amount::text||tax_amount::text||status,'|' order by id),'')) into h from public.bite_folio_entries where property_id=p_property and (created_at at time zone 'Asia/Kolkata')::date between p_from and p_to;
 select md5(coalesce(string_agg(o.id::text||o.amount::text||o.waived_off_amount::text||o.status,'|' order by o.id),'')) into r from public.orders o join public.bite_property_outlets po on po.restaurant_id=o.restaurant_id where po.property_id=p_property and (o.order_date at time zone 'Asia/Kolkata')::date between p_from and p_to;
 return v||jsonb_build_object('source_hash',md5((v->>'source_hash')||h||r));end $function$;

CREATE OR REPLACE FUNCTION private.bite_record_staff_property_expense(p_property uuid, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_actor uuid:=auth.uid();
 v_property public.bite_properties;
 v_prior public.bite_property_commands;
 v_amount numeric;
 v_date date;
 v_id uuid;
 v_result jsonb;
begin
 if v_actor is null or p_request is null or coalesce(jsonb_typeof(p_payload),'')<>'object' then
  raise exception 'Authenticated expense request required' using errcode='42501';
 end if;
 -- Serialize with access changes and the existing property ledger.
 select * into v_property from public.bite_properties where id=p_property for update;
 if not found or v_property.business_type not in ('hotel','hybrid') or not 'expenses'=any(v_property.capabilities)
 or not private.bite_staff_can(p_property,'expense_entry') then
  raise exception 'Property expense entry is unavailable for this account' using errcode='42501';
 end if;
 select * into v_prior from public.bite_property_commands
 where property_id=p_property and request_id=p_request;
 if found then
  if v_prior.created_by is distinct from v_actor or v_prior.action<>'expense' or v_prior.payload<>p_payload then
   raise exception 'Request ID already used for different details';
  end if;
  return jsonb_build_object('id',v_prior.result->>'id','confirmed',true);
 end if;
 v_amount:=(p_payload->>'amount')::numeric;
 v_date:=(p_payload->>'expense_date')::date;
 if v_amount is null or v_amount not between 0.01 and 999999999999.99 or v_amount<>round(v_amount,2) then
  raise exception 'Enter a positive amount with up to two decimal places';
 end if;
 if v_date is null or v_date>(now() at time zone v_property.timezone)::date then
  raise exception 'Enter a valid expense date';
 end if;
 insert into public.bite_property_expenses(property_id,description,amount,expense_date,method,created_by)
 values(p_property,trim(p_payload->>'description'),v_amount,v_date,p_payload->>'method',v_actor)
 returning id into v_id;
 v_result:=jsonb_build_object('id',v_id,'confirmed',true);
 insert into public.bite_property_commands(property_id,request_id,action,payload,result,created_by)
 values(p_property,p_request,'expense',p_payload,v_result,v_actor);
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
 values(p_property,v_actor,'expense',v_id,p_request);
 return v_result;
end $function$;

CREATE OR REPLACE FUNCTION private.bite_save_staff_access(p_property uuid, p_user uuid, p_email text, p_role text, p_active boolean, p_permissions text[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v jsonb;uid uuid;perms text[]:=coalesce(p_permissions,'{}'::text[]);rid uuid;allowed text[];
begin
 if auth.uid() is null or private.bite_property_role(p_property) is distinct from 'owner' then raise exception 'Only the hotel owner can decide staff access' using errcode='42501';end if;
 perform 1 from public.bite_properties where id=p_property for update;
 allowed:=private.bite_default_capabilities('hybrid')||array['guest_entry','reservation_entry','checkin','stay_manage','checkout','payment_entry','payment_verify','room_charge','pos_entry','orders_manage','discount','refund','room_manage','housekeeping_work','room_service_work','expense_entry','daybook_entry','close_day','menu_manage','stock_entry','staff_entry','salary_manage'];
 if not perms<@allowed or array_position(perms,null) is not null then raise exception 'Unknown staff permission';end if;
 if p_role not in('manager','receptionist','cashier','housekeeping','accountant') then raise exception 'Choose a staff role';end if;
 -- Automatically include the screens needed to perform each explicitly enabled task.
 if perms&&array['guest_entry','reservation_entry','checkin','stay_manage'] then perms:=perms||array['hotel_rooms','guest_register','reservations'];end if;
 if perms&&array['checkout','payment_entry','payment_verify','room_charge','discount','refund'] then perms:=perms||array['hotel_rooms','guest_register','reservations','folios'];end if;
 if perms&&array['pos_entry','room_charge'] then perms:=perms||array['restaurant_pos','restaurant_menu','dine_in','takeaway'];end if;
 if 'pos_entry'=any(perms) then perms:=perms||array['payment_entry'];end if; -- Pay-now POS bills record the received payment.
 if 'room_charge'=any(perms) then perms:=perms||array['charge_to_room','hotel_incidentals'];end if;
 if 'orders_manage'=any(perms) then perms:=perms||array['online_food_orders'];end if;
 if 'menu_manage'=any(perms) then perms:=perms||array['restaurant_menu'];end if;
 -- Restaurant expense forms still depend on outlet history. Hotel expense input is independent.
 if 'expense_entry'=any(perms) and exists (
  select 1 from public.bite_properties where id=p_property and business_type='restaurant'
 ) then perms:=perms||array['expenses'];end if;
 if perms&&array['daybook_entry','close_day'] then perms:=perms||array['reporting'];end if;
 if 'room_manage'=any(perms) then perms:=perms||array['hotel_rooms','housekeeping'];end if;
 if 'housekeeping_work'=any(perms) then perms:=perms||array['hotel_rooms','housekeeping'];end if;
 if 'room_service_work'=any(perms) then perms:=perms||array['room_service'];end if;
 if 'stock_entry'=any(perms) then perms:=perms||array['inventory'];end if;
 if perms&&array['staff_entry','salary_manage'] then perms:=perms||array['staff_management'];end if;
 select coalesce(array_agg(distinct x),'{}'::text[]) into perms from unnest(perms)x;
 v:=public.bite_property_command(p_property,'member',jsonb_build_object('id',p_user,'email',trim(p_email),'role',p_role,'active',p_active),gen_random_uuid());
 uid:=(v->>'id')::uuid;
 insert into public.bite_property_staff_permissions(property_id,user_id,permissions,updated_by) values(p_property,uid,perms,auth.uid())
 on conflict(property_id,user_id) do update set permissions=excluded.permissions,updated_by=excluded.updated_by,updated_at=now();
 -- Keep outlet assignments inside the same transaction. Revoking property access
 -- revokes non-owner outlet access too, including a previously assigned manager.
 for rid in select restaurant_id from public.bite_property_outlets where property_id=p_property loop
  if not p_active or not perms&&array['restaurant_pos','restaurant_menu','online_food_orders','inventory','staff_management','reporting','expenses'] then
   delete from public.restaurant_members where restaurant_id=rid and user_id=uid and role in('manager','staff');
   delete from public.bite_cashier_outlet_grants where property_id=p_property and restaurant_id=rid and user_id=uid;
  end if;
 end loop;
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id) values(p_property,auth.uid(),'staff_permissions_saved',uid,gen_random_uuid());
 return jsonb_build_object('id',uid,'permissions',perms,'active',p_active);
end $function$;

CREATE OR REPLACE FUNCTION private.bite_split_invoice(p_invoice jsonb, p_split jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare e jsonb; a jsonb:='[]';b jsonb:='[]';pct numeric;net numeric;first numeric;second numeric;ca numeric:=0;cb numeric:=0;sign numeric;
begin
 if p_split is null then return '[]'::jsonb;end if;
 pct:=(p_split->>'first_percent')::numeric;
 for e in select value from jsonb_array_elements(p_invoice->'entries') where value->>'status'='confirmed' and value->>'kind' in ('charge','discount','reversal') loop
  net:=(e->>'amount')::numeric+coalesce((e->>'tax_amount')::numeric,0);first:=round(net*pct/100,2);second:=net-first;
  sign:=case when e->>'kind'='charge' then 1 else -1 end;ca:=ca+sign*first;cb:=cb+sign*second;
  a:=a||jsonb_build_array(e||jsonb_build_object('amount',first,'tax_amount',0,'allocated_inclusive_of_tax',true));
  b:=b||jsonb_build_array(e||jsonb_build_object('amount',second,'tax_amount',0,'allocated_inclusive_of_tax',true));
 end loop;
 return jsonb_build_array(
  (p_invoice-'entries'-'totals')||jsonb_build_object('number',(p_invoice->>'number')||'-A','guest',jsonb_build_object('name',p_split->>'first_name'),'entries',a,'totals',jsonb_build_object('charges',ca,'paid',ca,'balance',0,'deposit_held',0),'allocation_note','Share of itemized charges including tax. Paid from the shared settled folio; not a separate payer receipt.'),
  (p_invoice-'entries'-'totals')||jsonb_build_object('number',(p_invoice->>'number')||'-B','guest',jsonb_build_object('name',p_split->>'second_name'),'entries',b,'totals',jsonb_build_object('charges',cb,'paid',cb,'balance',0,'deposit_held',0),'allocation_note','Share of itemized charges including tax. Paid from the shared settled folio; not a separate payer receipt.')
 );
end $function$;

CREATE OR REPLACE FUNCTION private.bite_validate_foreign_details(v jsonb, arrival date, pre text DEFAULT 'foreign_'::text)
 RETURNS void
 LANGUAGE plpgsql
 IMMUTABLE
 SET search_path TO ''
AS $function$
declare k text;value text;d date;field_name text;begin
 if jsonb_typeof(v)is distinct from 'object'then raise exception 'Enter the foreign guest details'using errcode='22023';end if;
 foreach k in array array['nationality','date_of_birth','document_type','document_last4','document_expiry','visa_status','india_arrival','entry_port','purpose']loop
  if k='document_expiry'and v->>'document_type'='travel_document'and coalesce((v->>'document_no_expiry')::boolean,false)then continue;end if;
  value:=trim(coalesce(v->>k,''));field_name:=case when k='nationality'and pre='foreign_'then'country'else pre||k end;
  if length(value)not between 1 and (case when k in('nationality')then 60 else 120 end)then raise exception 'Complete the foreign guest details'using errcode='22023',detail=jsonb_build_object('field',field_name)::text;end if;
 end loop;
 if lower(trim(v->>'nationality'))in('india','indian','bharat','भारत')then raise exception 'Choose the foreign nationality / country'using errcode='22023',detail=jsonb_build_object('field',case when pre='foreign_'then'country'else pre||'nationality'end)::text;end if;
 if v->>'document_type'not in('passport','travel_document')or v->>'document_last4'!~'^[A-Za-z0-9]{4}$'then raise exception 'Enter only the last 4 travel document characters'using errcode='22023',detail=jsonb_build_object('field',pre||'document_last4')::text;end if;
 if v->>'visa_status'not in('visa','oci','exempt')then raise exception 'Choose visa, OCI or visa exempt'using errcode='22023',detail=jsonb_build_object('field',pre||'visa_status')::text;end if;
 if v->>'visa_status'<>'exempt'and coalesce(v->>'permission_last4','')!~'^[A-Za-z0-9]{4}$'then raise exception 'Enter the last 4 visa / OCI characters'using errcode='22023',detail=jsonb_build_object('field',pre||'permission_last4')::text;end if;
 foreach k in array array['date_of_birth','document_expiry','india_arrival','visa_expiry']loop
  if k='visa_expiry'and v->>'visa_status'<>'visa'then continue;end if;
  if k='document_expiry'and v->>'document_type'='travel_document'and coalesce((v->>'document_no_expiry')::boolean,false)then continue;end if;
  value:=coalesce(v->>k,'');field_name:=pre||k;
  begin
   if value!~'^[0-9]{4}-[0-9]{2}-[0-9]{2}$'then raise invalid_datetime_format;end if;d:=value::date;
  exception when invalid_datetime_format or datetime_field_overflow then raise exception 'Enter a valid foreign guest date'using errcode='22023',detail=jsonb_build_object('field',field_name)::text;
  end;
  if(k in('date_of_birth','india_arrival')and d>arrival)or(k in('document_expiry','visa_expiry')and d<arrival)then raise exception 'Recheck the foreign guest document and travel dates'using errcode='22023',detail=jsonb_build_object('field',field_name)::text;end if;
 end loop;
end$function$;

CREATE OR REPLACE FUNCTION private.create_order_with_items_and_table(p_restaurant_id uuid, p_order_code text, p_channel text, p_customer_name text, p_customer_phone text, p_items jsonb, p_table_id uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_order_id uuid; v_item jsonb; v_name text;
 v_quantity numeric(10,2); v_unit_price numeric(12,2);
 v_total numeric(14,2):=0;
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff']) then
  raise exception 'Owner, Manager or Staff access required';
 end if;
 if p_channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  raise exception 'Invalid POS order type';
 end if;
 if p_table_id is not null and p_channel <> 'POS - Dine-in' then
  raise exception 'Table assignment is only valid for Dine-in';
 end if;
 if p_items is null or jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then
  raise exception 'Add at least one order item';
 end if;
 for v_item in select value from jsonb_array_elements(p_items) loop
  v_name:=nullif(btrim(v_item->>'name'),'');
  v_quantity:=(v_item->>'quantity')::numeric;
  v_unit_price:=(v_item->>'unit_price')::numeric;
  if v_name is null then raise exception 'Every item needs a name'; end if;
  if v_quantity is null or v_quantity<=0 then raise exception 'Item quantity must be greater than zero'; end if;
  if v_unit_price is null or v_unit_price<0 then raise exception 'Item price cannot be negative'; end if;
  v_total:=v_total+round(v_quantity*v_unit_price,2);
 end loop;
 insert into public.orders(
  restaurant_id,order_code,channel,amount,status,customer_name,customer_phone,created_by,table_id
 ) values (
  p_restaurant_id,p_order_code,p_channel,v_total,'Received',
  nullif(btrim(p_customer_name),''),nullif(btrim(p_customer_phone),''),auth.uid(),p_table_id
 ) returning id into v_order_id;
 for v_item in select value from jsonb_array_elements(p_items) loop
  insert into public.order_items(order_id,item_name,quantity,unit_price)
  values(v_order_id,btrim(v_item->>'name'),(v_item->>'quantity')::numeric,(v_item->>'unit_price')::numeric);
 end loop;
 perform public.create_order_financial_snapshot(v_order_id);
 return v_order_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_order_financial_snapshot(p_order_id uuid, p_restaurant_discount numeric DEFAULT 0, p_platform_discount numeric DEFAULT 0, p_tax_amount numeric DEFAULT 0, p_delivery_fee numeric DEFAULT 0, p_tip_amount numeric DEFAULT 0)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_order public.orders%rowtype;
 v_subtotal numeric(14,2);
 v_commission_base numeric(14,2);
 v_rate numeric(5,2);
 v_commission numeric(14,2);
 v_customer_payable numeric(14,2);
 v_id uuid;
 v_can_adjust boolean;
begin
 if auth.uid() is null then raise exception 'Login required.'; end if;
 if coalesce(p_restaurant_discount,0)<0 or coalesce(p_platform_discount,0)<0
  or coalesce(p_tax_amount,0)<0 or coalesce(p_delivery_fee,0)<0 or coalesce(p_tip_amount,0)<0 then
  raise exception 'Discounts, tax, delivery and tip cannot be negative.';
 end if;
 select * into v_order from public.orders where id=p_order_id;
 if not found then raise exception 'Order not found.'; end if;
 v_can_adjust:=public.is_platform_admin() or public.has_restaurant_role(v_order.restaurant_id,array['owner','manager']);
 if not (v_can_adjust or public.is_restaurant_member(v_order.restaurant_id)) then
  raise exception 'You do not have access to this restaurant.';
 end if;
 if not v_can_adjust and (
  coalesce(p_restaurant_discount,0)<>0 or coalesce(p_platform_discount,0)<>0
  or coalesce(p_tax_amount,0)<>0 or coalesce(p_delivery_fee,0)<>0 or coalesce(p_tip_amount,0)<>0
 ) then
  raise exception 'Staff can create only a zero-adjustment financial snapshot. Ask an owner or manager to record adjustments.';
 end if;
 if exists(select 1 from public.order_financials where order_id=p_order_id) then
  raise exception 'A financial snapshot already exists for this order. Historical snapshots cannot be overwritten.';
 end if;
 select coalesce(sum(oi.line_total),0)::numeric(14,2) into v_subtotal
 from public.order_items oi where oi.order_id=p_order_id;
 if v_subtotal<>round(v_order.amount,2) then
  raise exception 'Order total does not match its item subtotal. Resolve the order items before recording financials.';
 end if;
 if coalesce(p_restaurant_discount,0)+coalesce(p_platform_discount,0)>v_subtotal then
  raise exception 'Combined discounts cannot exceed the food subtotal.';
 end if;
 if v_order.channel='Own Platform' then
  select coalesce(r.platform_commission_rate, ps.default_commission_rate, 10.00)
    into v_rate
  from public.restaurants r
  left join public.platform_settings ps on ps.id=1
  where r.id=v_order.restaurant_id;
  if v_rate is null then v_rate:=10.00; end if;
 elsif v_order.channel in ('Zomato (demo)','Swiggy (demo)','POS - Counter','POS - Takeaway','POS - Dine-in') then
  v_rate:=0.00;
 else
  raise exception 'Unknown order channel. No financial snapshot was created.';
 end if;
 v_commission_base:=round(v_subtotal-coalesce(p_restaurant_discount,0),2);
 v_commission:=round(v_commission_base*v_rate/100,2);
 v_customer_payable:=round(
  v_subtotal-coalesce(p_restaurant_discount,0)-coalesce(p_platform_discount,0)
  +coalesce(p_tax_amount,0)+coalesce(p_delivery_fee,0)+coalesce(p_tip_amount,0),2
 );
 insert into public.order_financials(
  order_id,restaurant_id,channel,food_subtotal,restaurant_discount,platform_discount,
  commissionable_food_value,commission_rate,commission_amount,tax_amount,delivery_fee,
  tip_amount,customer_payable_amount,created_by
 ) values(
  v_order.id,v_order.restaurant_id,v_order.channel,v_subtotal,
  coalesce(p_restaurant_discount,0),coalesce(p_platform_discount,0),
  v_commission_base,v_rate,v_commission,coalesce(p_tax_amount,0),
  coalesce(p_delivery_fee,0),coalesce(p_tip_amount,0),v_customer_payable,auth.uid()
 ) returning id into v_id;
 return v_id;
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_pos_order_with_payment(p_restaurant_id uuid, p_order_code text, p_channel text, p_customer_name text, p_customer_phone text, p_items jsonb, p_paid_amount numeric DEFAULT 0, p_payment_method text DEFAULT NULL::text, p_payment_date date DEFAULT CURRENT_DATE, p_reference text DEFAULT NULL::text, p_table_id uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_order_id uuid; v_order_total numeric(14,2);
begin
 if auth.uid() is null then raise exception 'Login required'; end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff']) then
  raise exception 'Owner, Manager or Staff access required';
 end if;
 if p_channel not in ('POS - Counter','POS - Takeaway','POS - Dine-in') then
  raise exception 'Invalid POS order type';
 end if;
 if p_paid_amount is null or p_paid_amount<0 then raise exception 'Paid amount cannot be negative'; end if;
 if p_paid_amount>0 and p_payment_method not in ('Cash','UPI','Card','Bank Transfer','Other') then
  raise exception 'Select a valid payment method';
 end if;
 if p_paid_amount>0 and p_payment_date is null then raise exception 'Payment date is required'; end if;
 if p_table_id is not null and p_channel <> 'POS - Dine-in' then
  raise exception 'Table assignment is only valid for Dine-in';
 end if;
 v_order_id:=private.create_order_with_items_and_table(
  p_restaurant_id,p_order_code,p_channel,p_customer_name,p_customer_phone,p_items,p_table_id
 );
 select o.amount into v_order_total from public.orders o where o.id=v_order_id;
 if p_paid_amount>v_order_total then raise exception 'Paid amount cannot exceed order total'; end if;
 if p_paid_amount>0 then
  insert into public.restaurant_order_payments(
   order_id,restaurant_id,amount,payment_method,payment_date,reference,created_by
  ) values(
   v_order_id,p_restaurant_id,p_paid_amount,p_payment_method,p_payment_date,
   nullif(p_reference,''),auth.uid()
  );
 end if;
 return v_order_id;
end;
$function$;

CREATE OR REPLACE FUNCTION private.bite_hotel_account_command_before_staff_permissions(p_property uuid, p_action text, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare pr public.bite_properties;prior public.bite_property_commands;role_name text;v jsonb;cfg jsonb;t jsonb;s public.bite_stays;f public.bite_folios;series public.bite_invoice_series;
 entity uuid;fid uuid;amount numeric;d date;k text;custom boolean:=false;party_item jsonb;party jsonb;target public.bite_property_commands;linked public.bite_stays;book_id uuid;bill_row record;bill_ids jsonb;bill_sum numeric;split_cash numeric;split_upi numeric;room_due numeric;room_cash numeric;room_upi numeric;child_payload jsonb;begin
 if auth.uid()is null or p_request is null or jsonb_typeof(p_payload)is distinct from 'object'then raise exception 'Authenticated request and details required'using errcode='42501';end if;
 role_name:=private.bite_property_role(p_property);
 if role_name is null then raise exception 'Property access denied'using errcode='42501';end if;
 select * into strict pr from public.bite_properties where id=p_property for update;
 select * into prior from public.bite_property_commands where property_id=p_property and request_id=p_request;
 if found then
  if prior.action<>p_action or prior.payload<>p_payload or prior.created_by<>auth.uid()then raise exception 'Request ID already used for different details';end if;return prior.result;
 end if;
 if p_action in ('checkout_collect','booking_checkout_collect') and p_payload->>'method'='Split' then
  if role_name not in ('owner','manager') then raise exception 'Owner or manager must verify mixed checkout receipts' using errcode='42501';end if;
  if jsonb_typeof(p_payload->'cash_amount') is distinct from 'number' or jsonb_typeof(p_payload->'upi_amount') is distinct from 'number' or jsonb_typeof(p_payload->'amount') is distinct from 'number' then
   raise exception 'Enter valid cash and UPI amounts' using errcode='22023';end if;
  split_cash:=(p_payload->>'cash_amount')::numeric;split_upi:=(p_payload->>'upi_amount')::numeric;
  if split_cash not between 0.01 and 9999999999.99 or split_upi not between 0.01 and 9999999999.99 or split_cash<>round(split_cash,2) or split_upi<>round(split_upi,2) or split_cash+split_upi is distinct from (p_payload->>'amount')::numeric then
   raise exception 'Cash and UPI must equal the full checkout balance' using errcode='22023';end if;
  if p_payload->'verified' is distinct from 'true'::jsonb or nullif(trim(p_payload->>'reference'),'') is null or length(p_payload->>'reference')>100 then
   raise exception 'Verify UPI receipt and enter its bank reference' using errcode='22023';end if;
 end if;
 entity:=nullif(p_payload->>'id','')::uuid;
 if p_action in ('billing_settings','daybook_entry','account_note')then
  custom:=true;
  if role_name not in ('owner','manager')or not private.bite_can(p_property,'reporting')then raise exception 'Owner or manager access required'using errcode='42501';end if;
 end if;
 if p_action='abandon_checkin'then
  custom:=true;
  if not private.bite_can(p_property,'reservations')or entity is null or entity=p_request then raise exception 'Check-in attempt access denied'using errcode='42501';end if;
  select * into target from public.bite_property_commands where property_id=p_property and request_id=entity;
  if found then
   if target.created_by<>auth.uid()or target.action not in('guest_save','reserve','checkin','abandoned_checkin')then raise exception 'This is not your check-in attempt'using errcode='42501';end if;
   if target.action='abandoned_checkin'then v:=jsonb_build_object('cancelled',true);
   else v:=jsonb_build_object('found',true,'action',target.action,'id',target.result->'id','folio_id',target.result->'folio_id');end if;
  else
   insert into public.bite_property_commands values(p_property,entity,'abandoned_checkin','{}','{"cancelled":true}',auth.uid(),now());
   v:=jsonb_build_object('cancelled',true);
  end if;
 elsif p_action='billing_settings'then
  if not private.bite_can(p_property,'manage_modules')then raise exception 'Billing settings access denied'using errcode='42501';end if;
  cfg:=p_payload->'tax_profile';
  if not coalesce((cfg->>'reviewed')::boolean,false)then raise exception 'Review GST registration and rates';end if;
  if coalesce(cfg->>'gstin','')<>''and upper(cfg->>'gstin')!~'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'then raise exception 'Enter a valid GSTIN';end if;
  if coalesce((cfg->>'room_rate')::numeric,-1)not in(0,5,18)or coalesce((cfg->>'food_rate')::numeric,-1)not in(0,5,18)or coalesce((cfg->>'incidental_rate')::numeric,-1)not between 0 and 100 then raise exception 'Review applicable GST rates';end if;
  if coalesce(cfg->>'gstin','')=''and((cfg->>'room_rate')::numeric<>0 or(cfg->>'food_rate')::numeric<>0 or(cfg->>'incidental_rate')::numeric<>0)then raise exception 'GSTIN required before charging GST';end if;
  if coalesce(p_payload->>'prefix','')!~'^[A-Za-z0-9]{1,3}$'or coalesce((p_payload->>'next_number')::integer,0)not between 1 and 999999 then raise exception 'Use a 1–3 character prefix and next number 1–999999';end if;
  if length(trim(coalesce(p_payload->>'primary_account','')))>80 then raise exception 'Account label is too long';end if;
  select * into series from public.bite_invoice_series where property_id=p_property and financial_year=private.bite_financial_year(now(),pr.timezone)for update;
  if series.last_number is not null and(p_payload->>'next_number')::integer<=series.last_number then raise exception 'Next number must be above issued bills';end if;
  insert into public.bite_invoice_series(property_id,financial_year,prefix,next_number,last_number)values(p_property,private.bite_financial_year(now(),pr.timezone),upper(p_payload->>'prefix'),(p_payload->>'next_number')::integer,0)on conflict(property_id,financial_year)do update set prefix=excluded.prefix,next_number=excluded.next_number;
  update public.bite_properties set tax_profile=cfg||jsonb_build_object('gstin',upper(coalesce(cfg->>'gstin','')),'primary_account',trim(coalesce(p_payload->>'primary_account',''))),updated_at=now()where id=p_property;entity:=p_property;
 elsif p_action='daybook_entry'then
  amount:=(p_payload->>'amount')::numeric;k:=p_payload->>'kind';d:=(p_payload->>'entry_date')::date;
  if amount is null or amount not between 0.01 and 9999999999.99 or amount<>round(amount,2)then raise exception 'Enter a positive amount with at most two decimals';end if;
  if k is null or k not in('income','expense','staff_advance','salary_expense','salary_payment','opening','transfer_in','transfer_out')or d is null or d>(now()at time zone pr.timezone)::date then raise exception 'Choose a valid entry type and date';end if;
  if exists(select 1 from public.bite_property_shift_closings where property_id=p_property and shift_date=d and locked)or exists(select 1 from public.restaurant_cashbook_closings c join public.bite_property_outlets o on o.restaurant_id=c.restaurant_id where o.property_id=p_property and c.close_date=d)then raise exception 'Day is closed. Use a correction on an open day';end if;
  if length(trim(coalesce(p_payload->>'description','')))not between 1 and 250 or length(trim(coalesce(p_payload->>'category','')))not between 1 and 80 then raise exception 'Category and reason required';end if;
  if p_payload->>'method'is null or p_payload->>'method'not in('Cash','UPI','Card','Bank Transfer','Non-cash')or((k='salary_expense')<>(p_payload->>'method'='Non-cash'))then raise exception 'Select Cash/Online. Earned salary is a non-cash expense';end if;
  if k in('staff_advance','salary_expense','salary_payment')and length(trim(coalesce(p_payload->>'staff_name','')))<1 then raise exception 'Staff name required';end if;
  if k='salary_payment'and not exists(select 1 from public.bite_daily_book_entries where property_id=p_property and kind='salary_expense'and lower(staff_name)=lower(trim(p_payload->>'staff_name'))and date_trunc('month',entry_date)=date_trunc('month',d))then raise exception 'Record the earned monthly salary first; then pay its balance after advances';end if;
  if k='salary_expense'and exists(select 1 from public.bite_daily_book_entries where property_id=p_property and kind=k and lower(staff_name)=lower(trim(p_payload->>'staff_name'))and date_trunc('month',entry_date)=date_trunc('month',d))then raise exception 'Earned salary already recorded for this staff member and month';end if;
  if p_payload->>'method'not in('Cash','Non-cash')and not coalesce((p_payload->>'verified')::boolean,false)then raise exception 'Verify online money movement before saving';end if;
  insert into public.bite_daily_book_entries(property_id,entry_date,kind,category,description,amount,method,account_note,staff_name,created_by)
  values(p_property,d,k,trim(p_payload->>'category'),trim(p_payload->>'description'),amount,p_payload->>'method',left(trim(coalesce(p_payload->>'account_note',pr.tax_profile->>'primary_account','')),80),left(trim(coalesce(p_payload->>'staff_name','')),120),auth.uid())returning id into entity;
 elsif p_action='account_note'then
  if length(trim(coalesce(p_payload->>'account_note','')))not between 1 and 80 then raise exception 'Account label must be 1–80 characters';end if;
  if p_payload->>'source_type'='folio'then
   update public.bite_folio_entries set account_note=trim(p_payload->>'account_note')where property_id=p_property and id=entity and method in('UPI','Card','Bank Transfer');if not found then raise exception 'Online receipt not found';end if;
  elsif p_payload->>'source_type'='daybook'then
   update public.bite_daily_book_entries set account_note=trim(p_payload->>'account_note')where property_id=p_property and id=entity and method in('UPI','Card','Bank Transfer');if not found then raise exception 'Online entry not found';end if;
  else
   if not exists(select 1 from public.restaurant_cashbook_entries e join public.bite_property_outlets o on o.restaurant_id=e.restaurant_id where o.property_id=p_property and e.entry_id=entity and e.source_type=p_payload->>'source_type'and e.payment_method in('UPI','Card','Bank Transfer'))then raise exception 'Online outlet receipt not found';end if;
   insert into public.bite_payment_account_notes values(p_property,p_payload->>'source_type',entity,trim(p_payload->>'account_note'))on conflict(property_id,source_type,source_id)do update set account_note=excluded.account_note;
  end if;
 elsif p_action='folio_tax'then
  custom:=true;fid:=(p_payload->>'folio_id')::uuid;
  v:=private.bite_apply_bill_tax(p_property,fid,p_payload->>'mode');entity:=fid;
 elsif p_action='booking_checkout_collect'then
  custom:=true;book_id:=(p_payload->>'group_id')::uuid;
  if p_payload ? 'selected_only' and jsonb_typeof(p_payload->'selected_only') is distinct from 'boolean' then
   raise exception 'Invalid selected rooms option' using errcode='22023';
  end if;
  if coalesce((p_payload->>'selected_only')::boolean,false) and
     (jsonb_typeof(p_payload->'folio_ids') is distinct from 'array' or book_id is null) then
   raise exception 'Select valid active rooms' using errcode='22023';
  end if;
  if role_name not in('owner','manager','receptionist')or not private.bite_can(p_property,'folios')then raise exception 'Checkout access denied'using errcode='42501';end if;
  select coalesce(jsonb_agg(bf.id::text order by bf.id::text),'[]'::jsonb),coalesce(sum((private.bite_folio_totals(bf.id)->>'balance')::numeric),0)into bill_ids,bill_sum
   from public.bite_folios bf join public.bite_stays bs on bs.id=bf.stay_id where bf.property_id=p_property and bs.group_id=book_id and bf.status='open'and bs.status='in_house'
   and (not coalesce((p_payload->>'selected_only')::boolean,false) or (p_payload->'folio_ids') ? bf.id::text);
  if jsonb_array_length(bill_ids)=0 or bill_ids is distinct from p_payload->'folio_ids'or bill_sum is distinct from(p_payload->>'amount')::numeric then raise exception 'Booking changed. Review the rooms and balance again';end if;
  v:=jsonb_build_object('id',book_id,'invoices','[]'::jsonb);
  for bill_row in select bf.id,private.bite_folio_totals(bf.id)totals from public.bite_folios bf join public.bite_stays bs on bs.id=bf.stay_id where bf.property_id=p_property and bs.group_id=book_id and bf.status='open'and bs.status='in_house'
   and (not coalesce((p_payload->>'selected_only')::boolean,false) or (p_payload->'folio_ids') ? bf.id::text)order by bf.id loop
   if(bill_row.totals->>'balance')::numeric<0 or(bill_row.totals->>'pending')::numeric<>0 or(bill_row.totals->>'deposit_held')::numeric<>0 then raise exception 'Resolve each room’s pending receipts, deposits or credit before checkout';end if;
   room_due:=(bill_row.totals->>'balance')::numeric;
   child_payload:=p_payload||jsonb_build_object('folio_id',bill_row.id,'amount',room_due);
   if p_payload->>'method'='Split' then
    room_cash:=least(split_cash,room_due);room_upi:=room_due-room_cash;split_cash:=split_cash-room_cash;
    child_payload:=(child_payload-'cash_amount'-'upi_amount')||jsonb_build_object('method',case when room_upi=0 then 'Cash' when room_cash=0 then 'UPI' else 'Split' end);
    if room_cash>0 and room_upi>0 then child_payload:=child_payload||jsonb_build_object('cash_amount',room_cash,'upi_amount',room_upi);end if;
    if room_upi=0 then child_payload:=child_payload||jsonb_build_object('reference','','account_note','','verified',false);end if;
   end if;
   cfg:=private.bite_hotel_account_command(p_property,'checkout_collect',child_payload,gen_random_uuid());
   v:=jsonb_set(v,'{invoices}',v->'invoices'||jsonb_build_array(cfg->'invoice'));
  end loop;entity:=book_id;
 elsif p_action='checkout_collect'then
  custom:=true;
  if role_name not in('owner','manager','receptionist')or not private.bite_can(p_property,'folios')then raise exception 'Checkout access denied'using errcode='42501';end if;
  select * into strict f from public.bite_folios where property_id=p_property and id=(p_payload->>'folio_id')::uuid;
  if f.status='settled'then v:=jsonb_build_object('id',f.stay_id,'folio_id',f.id,'invoice',f.invoice_snapshot);
  else
   t:=private.bite_folio_totals(f.id);amount:=coalesce((p_payload->>'amount')::numeric,0);
   if amount is distinct from(t->>'balance')::numeric or amount<0 then raise exception 'Balance changed. Review checkout again';end if;
   if amount>0 and p_payload->>'method'='Split' then
    perform private.bite_hotel_account_command(p_property,'payment',(p_payload-'cash_amount'-'upi_amount')||jsonb_build_object('amount',split_cash,'method','Cash','reference','','account_note','','verified',false,'description','Final checkout cash payment'),gen_random_uuid());
    v:=private.bite_hotel_account_command(p_property,'payment',(p_payload-'cash_amount'-'upi_amount')||jsonb_build_object('amount',split_upi,'method','UPI','description','Final checkout UPI payment'),gen_random_uuid());
    perform private.bite_hotel_account_command(p_property,'payment_confirm',jsonb_build_object('id',v->>'id','folio_id',f.id,'description','Checkout UPI receipt verified','reference',p_payload->>'reference','account_note',p_payload->>'account_note'),gen_random_uuid());
   elsif amount>0 then
    v:=private.bite_hotel_account_command(p_property,'payment',p_payload||jsonb_build_object('description','Final checkout payment'),gen_random_uuid());
    if p_payload->>'method'in('UPI','Card','Bank Transfer')then
     if not coalesce((p_payload->>'verified')::boolean,false)then raise exception 'Confirm the receipt in the bank account';end if;
     perform private.bite_hotel_account_command(p_property,'payment_confirm',jsonb_build_object('id',v->>'id','folio_id',f.id,'description','Checkout payment verified','reference',p_payload->>'reference','account_note',p_payload->>'account_note'),gen_random_uuid());
    end if;
   end if;
   v:=private.bite_hotel_account_command(p_property,'checkout',jsonb_build_object('folio_id',f.id),gen_random_uuid());
  end if;entity:=f.stay_id;fid:=f.id;
 else
  -- Check physical occupation before creating a walk-in reservation or its advance.
  if p_action='reserve'and p_payload->>'booking_mode'='checkin'then
   if not private.bite_can(p_property,'reservations')then raise exception 'Reservation access denied'using errcode='42501';end if;
   if(p_payload->>'arrival')::date>(now()at time zone pr.timezone)::date then raise exception 'For a future arrival, choose Reserve for later.'using errcode='22023',detail='{"field":"arrival"}';end if;
   if not exists(select 1 from public.bite_rooms candidate_room where candidate_room.property_id=p_property and candidate_room.id=(p_payload->>'room_id')::uuid and candidate_room.active and candidate_room.housekeeping<>'blocked'and(not coalesce((select pref.show_housekeeping from public.bite_property_ui_preferences pref where pref.property_id=p_property),false)or candidate_room.housekeeping='ready'))or exists(select 1 from public.bite_stays occupied_stay where occupied_stay.property_id=p_property and occupied_stay.room_id=(p_payload->>'room_id')::uuid and occupied_stay.status='in_house')then raise exception 'Room is occupied or not released for check-in. Refresh rooms and choose an available room.'using errcode='22023',detail='{"field":"room_id"}';end if;
  end if;
  if p_action in('reserve','reservation_edit')and p_payload?'arrival_time'then
   if jsonb_typeof(p_payload->'arrival_time')is distinct from 'string'or(p_payload->>'arrival_time')!~'^([01][0-9]|2[0-3]):[0-5][0-9]$'then
    raise exception 'Enter a valid arrival time.'using errcode='22023',detail='{"field":"arrival_time"}';
   end if;
  end if;
  if p_action='reserve'and p_payload?'registration'then
   cfg:=p_payload->'registration';
   if jsonb_typeof(cfg)is distinct from 'object'or coalesce((cfg->>'male')::integer,-1)not between 0 and 20 or coalesce((cfg->>'female')::integer,-1)not between 0 and 20 or(cfg->>'male')::integer+(cfg->>'female')::integer is distinct from(p_payload->>'adults')::integer then raise exception 'Male + female counts must match adult guests';end if;
   if cfg?'foreign_details'then
    perform private.bite_validate_foreign_details(cfg->'foreign_details',(p_payload->>'arrival')::date);
    if not exists(select 1 from public.bite_guests where property_id=p_property and id=(p_payload->>'guest_id')::uuid and lower(trim(country))=lower(trim(cfg->'foreign_details'->>'nationality')))then raise exception 'Foreign nationality does not match the guest profile'using errcode='22023',detail='{"field":"country"}';end if;
   elsif cfg->>'flow_version'in('2','3')and exists(select 1 from public.bite_guests where property_id=p_property and id=(p_payload->>'guest_id')::uuid and(is_oci or lower(trim(country))not in('india','indian','bharat','भारत')))then raise exception 'Open Foreign / OCI guest and complete the details'using errcode='22023',detail='{"field":"country"}';end if;
   if length(trim(coalesce(cfg->>'arrived_from','')))not between 1 and 120 or length(trim(coalesce(cfg->>'next_destination','')))not between 1 and 120 or cfg->>'transport'is null or cfg->>'transport'not in('Car','Bike','Bus','Train','Other')or(cfg->>'transport'in('Car','Bike')and length(trim(coalesce(cfg->>'vehicle_number','')))<4)then raise exception 'Enter arrival place, destination and vehicle details';end if;
   if not exists(select 1 from public.bite_guests where property_id=p_property and id=(p_payload->>'guest_id')::uuid and length(trim(address))>0)then raise exception 'Permanent address is required';end if;
   if not exists(select 1 from public.bite_guest_documents where property_id=p_property and guest_id=(p_payload->>'guest_id')::uuid and id=nullif(cfg->>'id_front','')::uuid and kind='masked_id'and status='ready'and subject_key is null)then raise exception 'Upload the ID front before confirming check-in';end if;
   if cfg->>'flow_version'='3'and(nullif(cfg->>'id_back','')is null or cfg->>'id_back'=cfg->>'id_front')then raise exception 'Add the required ID back photo'using errcode='22023',detail='{"field":"id_back"}';end if;
   party:=coalesce(cfg->'additional_ids','[]'::jsonb);
   if jsonb_typeof(party)is distinct from 'array'then raise exception 'Check the additional guest IDs'using errcode='22023';end if;
   if jsonb_array_length(party)>(p_payload->>'adults')::integer+coalesce((p_payload->>'children')::integer,0)-1 or jsonb_array_length(party)>39 then raise exception 'Additional IDs exceed the number of guests'using errcode='22023';end if;
   if (select count(distinct x->>'subject_key')from jsonb_array_elements(party)x)<>jsonb_array_length(party)then raise exception 'Each guest ID needs its own person reference'using errcode='22023';end if;
   for party_item in select value from jsonb_array_elements(party)loop
    if cfg->>'flow_version'='3'and nullif(party_item->>'id_back','')is null then raise exception 'Add the ID back for each additional guest'using errcode='22023',detail=jsonb_build_object('field','party_'||(party_item->>'subject_key')||'_back')::text;end if;
    if party_item?'foreign_details'then perform private.bite_validate_foreign_details(party_item->'foreign_details',(p_payload->>'arrival')::date,'party_'||(party_item->>'subject_key')||'_foreign_');end if;
    if length(trim(coalesce(party_item->>'name','')))not between 1 and 120 or nullif(party_item->>'subject_key','')is null then raise exception 'Enter the name on each additional guest ID'using errcode='22023';end if;
    if not exists(select 1 from public.bite_guest_documents where property_id=p_property and guest_id=(p_payload->>'guest_id')::uuid and id=nullif(party_item->>'id_front','')::uuid and subject_key=(party_item->>'subject_key')::uuid and kind='masked_id'and status='ready')then raise exception 'Save the ID front for each additional guest'using errcode='22023';end if;
    if nullif(party_item->>'id_back','')is not null and (party_item->>'id_back'=party_item->>'id_front'or not exists(select 1 from public.bite_guest_documents where property_id=p_property and guest_id=(p_payload->>'guest_id')::uuid and id=(party_item->>'id_back')::uuid and subject_key=(party_item->>'subject_key')::uuid and kind='masked_id'and status='ready'))then raise exception 'Check the additional guest ID back'using errcode='22023';end if;
   end loop;
   if nullif(cfg->>'id_back','')is not null and not exists(select 1 from public.bite_guest_documents where property_id=p_property and guest_id=(p_payload->>'guest_id')::uuid and id=(cfg->>'id_back')::uuid and status='ready'and kind='masked_id'and subject_key is null)then raise exception 'ID back has not been saved for this guest';end if;
  end if;
  if p_action='reservation_edit'then
   select * into strict s from public.bite_stays where property_id=p_property and id=entity;
   if jsonb_array_length(coalesce(s.registration->'additional_ids','[]'::jsonb))>coalesce((p_payload->>'adults')::integer,0)+coalesce((p_payload->>'children')::integer,0)-1 then raise exception 'Guest count is smaller than the attached party IDs'using errcode='22023',detail='{"field":"male"}';end if;
  end if;
  if p_action='checkin'then
   select * into strict s from public.bite_stays where property_id=p_property and id=entity;
   if exists(select 1 from jsonb_array_elements(coalesce(s.registration->'additional_ids','[]'::jsonb))x where not exists(select 1 from public.bite_guest_documents d where d.property_id=p_property and d.guest_id=s.guest_id and d.id=(x->>'id_front')::uuid and d.subject_key=(x->>'subject_key')::uuid and d.status='ready'))then raise exception 'An additional guest ID front is unavailable';end if;
   if s.registration->>'flow_version'='3'and not exists(select 1 from public.bite_guest_documents gd where gd.property_id=p_property and gd.guest_id=s.guest_id and gd.id=(s.registration->>'id_back')::uuid and gd.status='ready')then raise exception 'The required ID back is unavailable';end if;
   if s.registration->>'flow_version'='3'and exists(select 1 from jsonb_array_elements(coalesce(s.registration->'additional_ids','[]'::jsonb))person where not exists(select 1 from public.bite_guest_documents gd where gd.property_id=p_property and gd.guest_id=s.guest_id and gd.id=(person->>'id_back')::uuid and gd.subject_key=(person->>'subject_key')::uuid and gd.status='ready'))then raise exception 'An additional guest ID back is unavailable';end if;
   if s.registration is not null and not exists(select 1 from public.bite_guest_documents where property_id=p_property and guest_id=s.guest_id and id=(s.registration->>'id_front')::uuid and status='ready')then raise exception 'The required ID front is unavailable';end if;
  end if;
  if p_action='config'and p_payload?'tax_profile'and coalesce((p_payload->'tax_profile'->>'reviewed')::boolean,false)then
   cfg:=p_payload->'tax_profile';
   if (coalesce((cfg->>'room_rate')::numeric,0)>0 or coalesce((cfg->>'food_rate')::numeric,0)>0 or coalesce((cfg->>'incidental_rate')::numeric,0)>0)and coalesce(upper(cfg->>'gstin'),'')!~'^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'then raise exception 'Review a valid GSTIN before enabling GST rates';end if;
  end if;
  v:=private.bite_property_command(p_property,p_action,p_payload,p_request);entity:=(v->>'id')::uuid;fid:=nullif(v->>'folio_id','')::uuid;
  if p_action in('reserve','reservation_edit')and p_payload?'arrival_time'then
   update public.bite_stays set arrival_time=(p_payload->>'arrival_time')::time where property_id=p_property and id=entity;
   v:=v||jsonb_build_object('arrival_time',p_payload->>'arrival_time');
  end if;
  if p_action='reserve'and nullif(p_payload->>'booking_stay_id','')is not null then
   select * into strict linked from public.bite_stays where property_id=p_property and id=(p_payload->>'booking_stay_id')::uuid and guest_id=(p_payload->>'guest_id')::uuid and status in('reserved','in_house');
   if not daterange(linked.arrival,linked.departure,'[)')&&daterange((p_payload->>'arrival')::date,(p_payload->>'departure')::date,'[)')then raise exception 'Linked rooms must be part of the same visit';end if;
   book_id:=linked.group_id;
   if book_id is null then
    insert into public.bite_booking_groups(property_id,name,payer_guest_id)values(p_property,'Guest booking',(p_payload->>'guest_id')::uuid)returning id into book_id;
    update public.bite_stays set group_id=book_id where property_id=p_property and id=linked.id;
   end if;
   update public.bite_stays set group_id=book_id where property_id=p_property and id=entity;v:=v||jsonb_build_object('group_id',book_id);
  end if;
  if p_action='reserve'and p_payload?'registration'then
   update public.bite_stays set register_number=(select coalesce(max(register_number),0)+1 from public.bite_stays where property_id=p_property),registration=(p_payload->'registration')||jsonb_build_object('registered_at',now())where id=entity;
   select v||jsonb_build_object('register_number',register_number)into v from public.bite_stays where id=entity;
  end if;
  if p_action='reserve'then
   update public.bite_folio_entries set account_note=left(trim(coalesce(p_payload->>'advance_account',pr.tax_profile->>'primary_account','')),80)where property_id=p_property and folio_id=fid and kind='advance';
  elsif p_action in('payment','payment_confirm','deposit_hold','refund','deposit_return')then
   update public.bite_folio_entries set account_note=left(trim(coalesce(p_payload->>'account_note',nullif(account_note,''),pr.tax_profile->>'primary_account','')),80)where property_id=p_property and id=entity;
  elsif p_action in('room_pos','room_post')and coalesce((pr.tax_profile->>'reviewed')::boolean,false)and nullif(pr.tax_profile->>'gstin','')is not null then
   update public.bite_folio_entries e set tax_rate=coalesce((pr.tax_profile->>'food_rate')::numeric,0),tax_amount=round(e.amount*coalesce((pr.tax_profile->>'food_rate')::numeric,0)/100,2)where e.property_id=p_property and (e.id=coalesce(nullif(v->>'entry_id','')::uuid,entity)or e.source_order_id=nullif(v->>'order_id','')::uuid)and e.kind='charge'and e.category='food';
  elsif p_action='checkout'and not coalesce((v->>'already_complete')::boolean,false)then
   select * into strict f from public.bite_folios where property_id=p_property and id=fid;
   cfg:=f.invoice_snapshot||jsonb_build_object('tax_profile',coalesce(f.bill_tax_profile,pr.tax_profile),'number',private.bite_next_invoice_number(p_property),'reverse_charge',false,'place_of_supply',left(coalesce(pr.tax_profile->>'gstin',''),2));
   cfg:=cfg#-'{stay,registration}';
   cfg:=jsonb_set(cfg,'{tax_profile}',coalesce(cfg->'tax_profile','{}'::jsonb)-'primary_account');
   cfg:=cfg||jsonb_build_object('entries',(select coalesce(jsonb_agg(e-'account_note'),'[]'::jsonb)from jsonb_array_elements(cfg->'entries')e));
   cfg:=cfg||jsonb_build_object('gst',private.bite_invoice_gst(cfg));
   cfg:=cfg||jsonb_build_object('splits',private.bite_split_invoice(cfg,f.payer_split));
   if p_payload?'credit_approval_request' then
    select cfg||jsonb_build_object('credit',jsonb_build_object('amount',a.approved_balance,'due_date',a.due_date,'status','unpaid')) into strict cfg
    from private.bite_hotel_credit_approvals a where a.property_id=p_property and a.folio_id=f.id and a.request_id::text=p_payload->>'credit_approval_request' and a.approved_by=auth.uid();
   end if;
   update public.bite_folios set invoice_number=cfg->>'number',invoice_snapshot=cfg where id=f.id;
   v:=v||jsonb_build_object('invoice',cfg);
  end if;
  if p_action='charge'then
   update public.bite_folio_entries set tax_rate=case when coalesce((pr.tax_profile->>'reviewed')::boolean,false)then coalesce((pr.tax_profile->>'incidental_rate')::numeric,0)else 0 end where id=entity and property_id=p_property;
  elsif p_action in('checkin','extend','apply_checkout_policy')then
   update public.bite_folio_entries e set tax_rate=case when e.policy_tag in('early_checkin','late_checkout')then coalesce((st_row.policy_snapshot->>'fee_tax_rate')::numeric,0)else st_row.room_tax_rate end from public.bite_folios bf join public.bite_stays st_row on st_row.id=bf.stay_id where bf.property_id=p_property and bf.id=fid and e.folio_id=bf.id and e.category='room'and e.kind='charge'and e.tax_rate is null;
  end if;
  update public.bite_property_commands set result=v where property_id=p_property and request_id=p_request;
 end if;
 if custom then
  v:=coalesce(v,jsonb_build_object('id',entity,'folio_id',fid,'confirmed',true));
  insert into public.bite_property_commands values(p_property,p_request,p_action,p_payload,v,auth.uid(),now());
  insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)values(p_property,auth.uid(),p_action,entity,p_request);
 end if;return v;
end$function$;

CREATE OR REPLACE FUNCTION private.bite_hotel_account_command(p_property uuid, p_action text, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;previous_scope text:=coalesce(current_setting('bite.staff_room_charge_scope',true),'');begin
 if p_action in ('hotel_credit_checkout','hotel_credit_receipt','hotel_credit_list') then
  if auth.uid() is null or p_request is null or jsonb_typeof(p_payload) is distinct from 'object' or coalesce(private.bite_property_role(p_property),'') not in ('owner','manager') then
   raise exception 'Owner or manager hotel credit access required' using errcode='42501';end if;
  if p_action='hotel_credit_checkout' then
   return private.bite_hotel_credit_checkout(p_property,(p_payload->>'folio_id')::uuid,(p_payload->>'balance')::numeric,(p_payload->>'due_date')::date,p_payload->>'reason',p_request);
  elsif p_action='hotel_credit_receipt' then
   return private.bite_hotel_credit_receipt(p_property,(p_payload->>'folio_id')::uuid,(p_payload->>'amount')::numeric,p_payload->>'method',p_payload->>'reference',p_payload->>'account_note',(p_payload->>'verified')::boolean,p_request);
  else
   perform private.bite_assert_staff_action(p_property,'booking_bill',p_payload);
   if not private.bite_can(p_property,'folios') then raise exception 'Folio access required' using errcode='42501';end if;
   select coalesce(jsonb_agg(jsonb_build_object('folio_id',a.folio_id,'guest_id',s.guest_id,'guest_name',g.full_name,'room',r.number,'invoice_number',f.invoice_number,'approved_balance',a.approved_balance,'due_date',a.due_date,'balance',(private.bite_folio_totals(f.id)->>'balance')::numeric) order by a.due_date,a.folio_id),'[]'::jsonb) into result
   from private.bite_hotel_credit_approvals a
   join public.bite_folios f on f.property_id=a.property_id and f.id=a.folio_id
   join public.bite_stays s on s.property_id=f.property_id and s.id=f.stay_id
   join public.bite_guests g on g.property_id=s.property_id and g.id=s.guest_id
   join public.bite_rooms r on r.property_id=s.property_id and r.id=s.room_id
   where a.property_id=p_property and f.status='settled' and s.status='checked_out' and (f.invoice_snapshot->'totals'->>'balance')::numeric=a.approved_balance;
   return jsonb_build_object('accounts',result);
  end if;
 end if;
 perform private.bite_assert_staff_action(p_property,p_action,p_payload);
 if p_action in('room_pos','room_post') and private.bite_staff_can(p_property,'room_charge') then perform set_config('bite.staff_room_charge_scope',p_property::text,true);end if;
 begin result:=private.bite_hotel_account_command_before_staff_permissions(p_property,p_action,p_payload,p_request);
 exception when others then perform set_config('bite.staff_room_charge_scope',previous_scope,true);raise;end;
 perform set_config('bite.staff_room_charge_scope',previous_scope,true);return result;
end $function$;

CREATE OR REPLACE FUNCTION public.bite_property_command(p_property uuid, p_action text, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.bite_hotel_account_command(p_property,p_action,p_payload,p_request)$function$;

CREATE OR REPLACE FUNCTION public.bite_family_booking(p_property uuid, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_actor uuid:=auth.uid();
 v_property public.bite_properties;
 v_prior public.bite_property_commands;
 v_group uuid;
 v_lead uuid;
 v_guest uuid;
 v_result jsonb;
 v_booking jsonb;
 v_unit jsonb;
 v_room uuid;
 v_seen uuid[]:='{}'::uuid[];
 v_mode text;
 v_name text;
 v_stays jsonb:='[]'::jsonb;
 v_index integer:=0;
 v_count integer;
 v_total_adults integer:=0;
 v_family_ids jsonb;
 v_person jsonb;
 v_side text;
 v_advance numeric:=coalesce((p_payload->>'advance_amount')::numeric,0);
 v_allocation numeric;
begin
 if v_actor is null or p_request is null or p_payload is null
    or jsonb_typeof(p_payload)<>'object' then
  raise exception 'Login and a stable booking request are required' using errcode='42501';
 end if;
 if not private.bite_can(p_property,'reservations')
    or not private.bite_can(p_property,'guest_register')
    or (not private.bite_can(p_property,'folios')
      and not private.bite_staff_can(p_property,'reservation_entry')) then
  raise exception 'This property role cannot create family check-ins' using errcode='42501';
 end if;
 -- Serialize all allocations and retries with the existing per-property command lock.
 select * into v_property from public.bite_properties where id=p_property for update;
 if not found then raise exception 'Property not found'; end if;
 select * into v_prior from public.bite_property_commands
 where property_id=p_property and request_id=p_request;
 if found then
  if v_prior.action<>'family_booking' or v_prior.payload<>p_payload or v_prior.created_by<>v_actor then
   raise exception 'Request ID already used with different booking details' using errcode='42501';
  end if;
  return v_prior.result;
 end if;
 v_mode:=coalesce(p_payload->>'mode','');
 if v_mode not in ('checkin','reserve') then raise exception 'Select Check in now or Reserve for later'; end if;
 v_name:=trim(coalesce(p_payload->>'name',''));
 if length(v_name) not between 1 and 120 then raise exception 'Family name must be 1 to 120 characters'; end if;
 if jsonb_typeof(p_payload->'rooms') is distinct from 'array' then
  raise exception 'Choose rooms for this family booking';
 end if;
 v_count:=jsonb_array_length(p_payload->'rooms');
 if v_count not between 2 and 15 then raise exception 'Select 2 to 15 rooms for one family booking'; end if;
 v_lead:=(p_payload->>'guest_id')::uuid;
 if not exists(select 1 from public.bite_guests where id=v_lead and property_id=p_property) then
  raise exception 'Lead guest belongs to another property or was not saved' using errcode='42501';
 end if;
 if v_mode='checkin' and (p_payload->>'arrival')::date<>(now() at time zone v_property.timezone)::date then
  raise exception 'For another arrival date choose Reserve for later';
 end if;
 if v_advance<0 or v_advance<>round(v_advance,2) then raise exception 'Enter a valid family advance'; end if;
 -- Front-end validation is only a convenience. Never permit direct API callers
 -- to bypass the family photo-ID requirement on an immediate check-in.
 if v_mode='checkin' then
  for v_unit in select value from jsonb_array_elements(p_payload->'rooms') loop
   v_total_adults:=v_total_adults+coalesce((v_unit->>'adults')::integer,0);
   if jsonb_typeof(v_unit->'registration')<>'object'
      or nullif(v_unit->'registration'->>'id_front','') is null
      or nullif(v_unit->'registration'->>'id_back','') is null then
    raise exception 'Verify guest ID front and back for every selected room';
   end if;
  end loop;
  v_family_ids:=p_payload->'rooms'->0->'registration'->'family_guest_ids';
  if jsonb_typeof(v_family_ids) is distinct from 'array'
     or jsonb_array_length(v_family_ids)<greatest(0,least(2,v_total_adults)-1)
     or jsonb_array_length(v_family_ids)>39 then
   raise exception 'Verify 2 guest IDs for the family; additional IDs are optional';
  end if;
  if (select count(distinct x->>'subject_key') from jsonb_array_elements(v_family_ids)x)
     <>jsonb_array_length(v_family_ids) then
   raise exception 'Duplicate family guest ID subject';
  end if;
  for v_person in select value from jsonb_array_elements(v_family_ids) loop
   if nullif(v_person->>'subject_key','') is null or length(trim(coalesce(v_person->>'name','')))<1 then
    raise exception 'Name and ID subject are required for each additional adult';
   end if;
   foreach v_side in array array['front','back'] loop
    if not exists(select 1 from public.bite_guest_documents d
      where d.property_id=p_property and d.guest_id=v_lead
        and d.subject_key=(v_person->>'subject_key')::uuid
        and d.id=(v_person->>('id_'||v_side))::uuid
        and d.status='ready' and d.kind='masked_id') then
     raise exception 'A family guest ID photo is missing or unverified';
    end if;
   end loop;
  end loop;
 end if;
 -- Group created in the same transaction as every room reservation/check-in.
 -- Any full-room, date, capacity, tax or access failure rolls back the WHOLE group.
 insert into public.bite_booking_groups(property_id,name,payer_guest_id)
 values(p_property,v_name,v_lead) returning id into v_group;
 for v_unit in select value from jsonb_array_elements(p_payload->'rooms') loop
  v_index:=v_index+1;
  if jsonb_typeof(v_unit)<>'object' then raise exception 'Room % details are missing',v_index;end if;
  v_room:=(v_unit->>'room_id')::uuid;
  if v_room is null or v_room=any(v_seen) then raise exception 'A room was selected twice or is missing';end if;
  v_seen:=array_append(v_seen,v_room);
  v_guest:=coalesce(nullif(v_unit->>'guest_id','')::uuid,v_lead);
  if not exists(select 1 from public.bite_guests where id=v_guest and property_id=p_property) then
   raise exception 'Room guest belongs to another property' using errcode='42501';
  end if;
  if (v_unit->>'nightly_rate')::numeric is null
   or (v_unit->>'nightly_rate')::numeric<0
   or (v_unit->>'nightly_rate')::numeric>9999999999.99
   or (v_unit->>'nightly_rate')::numeric<>round((v_unit->>'nightly_rate')::numeric,2) then
   raise exception 'Invalid agreed nightly room rate in room %',v_index;
  end if;
  v_booking:=jsonb_build_object(
   'guest_id',v_guest,
   'room_id',v_room,
   'arrival',p_payload->>'arrival',
   'departure',p_payload->>'departure',
   'adults',v_unit->'adults',
   'children',coalesce(v_unit->'children','0'::jsonb),
   'nightly_rate',v_unit->'nightly_rate',
   'booking_source',coalesce(p_payload->>'booking_source','walk_in'),
   'booking_reference',coalesce(p_payload->>'booking_reference',''),
   'booking_mode',v_mode,
   'arrival_time',coalesce(p_payload->>'arrival_time',''),
   'terms_at_checkin',true,
   'compliance_note',left(trim(coalesce(v_unit->>'note','')),250)
  );
  if v_unit ? 'quote_hash' and nullif(v_unit->>'quote_hash','') is not null then
   v_booking:=v_booking||jsonb_build_object('quote_hash',v_unit->>'quote_hash');
  end if;
  if v_unit ? 'registration' then
   v_booking:=v_booking||jsonb_build_object('registration',v_unit->'registration');
  elsif v_index=1 and p_payload ? 'registration' then
   v_booking:=v_booking||jsonb_build_object('registration',p_payload->'registration');
  end if;
  v_allocation:=least(v_advance,round((v_unit->>'nightly_rate')::numeric*((p_payload->>'departure')::date-(p_payload->>'arrival')::date)*(1+case when coalesce((v_property.tax_profile->>'reviewed')::boolean,false) then coalesce((v_property.tax_profile->>'room_rate')::numeric,0) else 0 end/100),2));
  if v_allocation>0 then
   v_booking:=v_booking||jsonb_build_object('advance_amount',v_allocation,'advance_method',coalesce(p_payload->>'advance_method','Cash'),'advance_reference',coalesce(p_payload->>'advance_reference',''),'advance_verified',coalesce((p_payload->>'advance_verified')::boolean,false),'advance_account',coalesce(p_payload->>'advance_account',''));
   v_advance:=v_advance-v_allocation;
  end if;
  v_result:=public.bite_property_command(p_property,'reserve',v_booking,gen_random_uuid());
  update public.bite_stays set group_id=v_group
  where property_id=p_property and id=(v_result->>'id')::uuid;
  if v_mode='checkin' then
   perform public.bite_property_command(
    p_property,'checkin',jsonb_build_object('id',v_result->>'id'),gen_random_uuid()
   );
  end if;
  v_stays:=v_stays||jsonb_build_array(jsonb_build_object(
   'id',v_result->>'id','folio_id',v_result->>'folio_id','room_id',v_room,
   'status',case when v_mode='checkin' then 'in_house' else 'reserved' end
  ));
 end loop;
 if v_advance>0 then raise exception 'Family advance exceeds the combined room rent';end if;
 v_result:=jsonb_build_object('id',v_group,'mode',v_mode,'stays',v_stays,'confirmed',true);
 insert into public.bite_property_commands(property_id,request_id,action,payload,result,created_by)
 values(p_property,p_request,'family_booking',p_payload,v_result,v_actor);
 insert into public.bite_property_audit(property_id,actor_id,action,entity_id,request_id)
 values(p_property,v_actor,'family_booking',v_group,p_request);
 return v_result;
end;
$function$;

CREATE OR REPLACE FUNCTION public.bite_booking_with_deposit(p_property uuid, p_booking_kind text, p_payload jsonb, p_request uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 d jsonb;
 amount numeric;
 method text;
 reference text;
 verified boolean;
 account_note text;
 booking jsonb;
 folio uuid;
 held jsonb;
 hold_request uuid;
 confirm_request uuid;
 checkin_request uuid;
begin
 if auth.uid() is null or p_request is null or p_property is null or jsonb_typeof(p_payload) is distinct from 'object' then
  raise exception 'Login and a stable booking request are required' using errcode='42501';
 end if;
 if p_booking_kind not in ('single','family') or p_booking_kind is null then raise exception 'Choose a single or family booking';end if;
 d:=p_payload->'checkin_deposit';
 if jsonb_typeof(d) is distinct from 'object' or jsonb_typeof(d->'amount') is distinct from 'number' then raise exception 'Enter a separate refundable deposit amount';end if;
 amount:=(d->>'amount')::numeric;
 if amount not between 0.01 and 9999999999.99 or amount<>round(amount,2) then raise exception 'Enter a positive deposit amount with at most two decimals';end if;
 method:=d->>'method';
 if method is null or method not in ('Cash','UPI','Card','Bank Transfer') then raise exception 'Select the deposit collection method';end if;
 if d ? 'verified' and jsonb_typeof(d->'verified') is distinct from 'boolean' then raise exception 'Invalid verification status';end if;
 verified:=coalesce((d->>'verified')::boolean,false);
 reference:=trim(coalesce(d->>'reference',''));
 account_note:=trim(coalesce(d->>'account_note',''));
 if length(reference)>100 or length(account_note)>80 then raise exception 'Deposit reference or account note is too long';end if;
 if verified and method<>'Cash' and reference='' then raise exception 'Verified online deposit needs the actual bank/provider reference';end if;
 -- Exact payload including deposit stays in the existing booking request log.
 -- Separate deterministic request IDs reuse existing idempotency and permission guards.
 hold_request:=md5(p_request::text||':bite-h10:deposit-hold')::uuid;
 confirm_request:=md5(p_request::text||':bite-h10:deposit-confirm')::uuid;
 checkin_request:=md5(p_request::text||':bite-h10:checkin')::uuid;
 if p_booking_kind='family' then
  booking:=public.bite_family_booking(p_property,p_payload,p_request);
  folio:=(booking->'stays'->0->>'folio_id')::uuid;
 else
  if coalesce(p_payload->>'booking_mode','') not in ('reserve','checkin') then raise exception 'Choose Check-in or Reserve';end if;
  booking:=public.bite_property_command(p_property,'reserve',p_payload,p_request);
  folio:=(booking->>'folio_id')::uuid;
 end if;
 if folio is null then raise exception 'Booking folio could not be verified';end if;
 held:=public.bite_property_command(p_property,'deposit_hold',jsonb_build_object(
  'folio_id',folio,'description','Refundable security deposit at booking','amount',amount,
  'method',method,'reference',reference,'account_note',account_note
 ),hold_request);
 if nullif(held->>'id','') is null then raise exception 'Deposit receipt could not be verified';end if;
 if verified and method<>'Cash' then
  perform public.bite_property_command(p_property,'payment_confirm',jsonb_build_object(
   'folio_id',folio,'id',held->>'id','reference',reference,'account_note',account_note
  ),confirm_request);
 end if;
 if p_booking_kind='single' and p_payload->>'booking_mode'='checkin' then
  perform public.bite_property_command(p_property,'checkin',jsonb_build_object('id',booking->>'id'),checkin_request);
  booking:=booking||jsonb_build_object('checkin_completed',true);
 end if;
 return booking||jsonb_build_object('deposit_entry_id',held->>'id','deposit_folio_id',folio);
end $function$;

CREATE OR REPLACE FUNCTION public.bite_save_staff_access(p_property uuid, p_user uuid, p_email text, p_role text, p_active boolean, p_permissions text[])
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$ select private.bite_save_staff_access(p_property,p_user,p_email,p_role,p_active,p_permissions) $function$;

CREATE OR REPLACE FUNCTION public.bite_property_report(p_property uuid, p_from date, p_to date)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO ''
AS $function$select private.bite_property_report(p_property,p_from,p_to)$function$;
DO $lock$
DECLARE f record;
BEGIN
 FOR f IN SELECT ns.nspname,p.proname,pg_get_function_identity_arguments(p.oid) AS args FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE (ns.nspname||'.'||p.proname)=ANY(ARRAY['public.has_restaurant_role','public.is_restaurant_member','public.is_restaurant_public','private.bite_restaurant_staff_can','private.bite_apply_bill_tax','private.bite_hotel_credit_candidate','private.bite_hotel_credit_checkout','private.bite_hotel_credit_receipt','private.bite_invoice_gst','private.bite_next_invoice_number','private.bite_policy_quote','private.bite_policy_valid','private.bite_property_command_before_staff_permissions','private.bite_property_command','private.bite_property_report_before_remaining','private.bite_property_report','private.bite_record_staff_property_expense','private.bite_save_staff_access','private.bite_split_invoice','private.bite_validate_foreign_details','private.create_order_with_items_and_table','public.create_order_financial_snapshot','public.create_pos_order_with_payment','private.bite_hotel_account_command_before_staff_permissions','private.bite_hotel_account_command','public.bite_property_command','public.bite_family_booking','public.bite_booking_with_deposit','public.bite_save_staff_access','public.bite_property_report']::text[]) LOOP
  EXECUTE format('REVOKE ALL ON FUNCTION %I.%I(%s) FROM PUBLIC,anon,authenticated,service_role',f.nspname,f.proname,f.args);
 END LOOP;
END $lock$;
CREATE POLICY "coupons_read" ON "public"."bite_coupons" AS PERMISSIVE FOR SELECT TO "anon", "authenticated" USING (((is_active AND (starts_at <= now()) AND (ends_at > now()) AND ((restaurant_id IS NULL) OR is_restaurant_public(restaurant_id))) OR is_platform_admin() OR has_restaurant_role(restaurant_id, ARRAY['owner'::text])));
CREATE POLICY "daily_book_read" ON "public"."bite_daily_book_entries" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'reporting'::text));
CREATE POLICY "customer reads own live checkout intents" ON "public"."bite_live_checkout_intents" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((customer_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY "payment_accounts_read" ON "public"."bite_payment_account_notes" AS PERMISSIVE FOR SELECT TO "authenticated" USING (private.bite_can(property_id, 'reporting'::text));
CREATE POLICY "scoped_refund_status" ON "public"."bite_refund_jobs" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_platform_admin() OR (customer_id = ( SELECT auth.uid() AS uid)) OR has_restaurant_role(restaurant_id, ARRAY['owner'::text])));
CREATE POLICY "customers manage own addresses" ON "public"."customer_addresses" AS PERMISSIVE FOR ALL TO "authenticated" USING ((customer_id = ( SELECT auth.uid() AS uid))) WITH CHECK ((customer_id = ( SELECT auth.uid() AS uid)));
CREATE POLICY "Platform admins read platform settings" ON "public"."platform_settings" AS PERMISSIVE FOR SELECT TO "authenticated" USING (is_platform_admin());
CREATE POLICY "Platform admins update platform settings" ON "public"."platform_settings" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (is_platform_admin()) WITH CHECK (is_platform_admin());
CREATE POLICY "Cashbook closings members read" ON "public"."restaurant_cashbook_closings" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Cashbook closings owners insert" ON "public"."restaurant_cashbook_closings" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) AND (closed_by = ( SELECT auth.uid() AS uid))));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_cashbook_closings" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'reporting'::text));
CREATE POLICY "Cashbook manual members read" ON "public"."restaurant_cashbook_manual_entries" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Cashbook manual owners delete" ON "public"."restaurant_cashbook_manual_entries" AS PERMISSIVE FOR DELETE TO "authenticated" USING (has_restaurant_role(restaurant_id, ARRAY['owner'::text]));
CREATE POLICY "Cashbook manual owners insert" ON "public"."restaurant_cashbook_manual_entries" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) AND (created_by = ( SELECT auth.uid() AS uid))));
CREATE POLICY "Cashbook manual owners update" ON "public"."restaurant_cashbook_manual_entries" AS PERMISSIVE FOR UPDATE TO "authenticated" USING (has_restaurant_role(restaurant_id, ARRAY['owner'::text])) WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) AND (created_by = ( SELECT auth.uid() AS uid))));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_cashbook_manual_entries" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'reporting'::text));
CREATE POLICY "Owners and admins read restaurant change requests" ON "public"."restaurant_change_requests" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((is_platform_admin() OR (has_restaurant_role(restaurant_id, ARRAY['owner'::text]) AND (requested_by = ( SELECT auth.uid() AS uid)))));
CREATE POLICY "Owners submit restaurant change requests" ON "public"."restaurant_change_requests" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK (((requested_by = ( SELECT auth.uid() AS uid)) AND has_restaurant_role(restaurant_id, ARRAY['owner'::text])));
CREATE POLICY "Customer ledger members read" ON "public"."restaurant_customer_ledger_entries" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text, 'staff'::text]) OR is_platform_admin()));
CREATE POLICY "Customer ledger team insert" ON "public"."restaurant_customer_ledger_entries" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text, 'staff'::text]) AND (created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM restaurant_customers c
  WHERE ((c.id = restaurant_customer_ledger_entries.customer_id) AND (c.restaurant_id = restaurant_customer_ledger_entries.restaurant_id))))));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_customer_ledger_entries" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'restaurant_pos'::text));
CREATE POLICY "Employee payments members read" ON "public"."restaurant_employee_payments" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Employee payments owners insert" ON "public"."restaurant_employee_payments" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) AND (created_by = ( SELECT auth.uid() AS uid)) AND (EXISTS ( SELECT 1
   FROM restaurant_employees e
  WHERE ((e.id = restaurant_employee_payments.employee_id) AND (e.restaurant_id = restaurant_employee_payments.restaurant_id))))));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_employee_payments" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'staff_management'::text));
CREATE POLICY "Employees managers insert" ON "public"."restaurant_employees" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) AND (created_by = ( SELECT auth.uid() AS uid))));
CREATE POLICY "Employees managers update" ON "public"."restaurant_employees" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false)) WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false));
CREATE POLICY "Employees members read" ON "public"."restaurant_employees" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Employees owners delete" ON "public"."restaurant_employees" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_employees" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'staff_management'::text));
CREATE POLICY "Purchases managers insert" ON "public"."restaurant_purchases" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) AND (created_by = ( SELECT auth.uid() AS uid))));
CREATE POLICY "Purchases members read" ON "public"."restaurant_purchases" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Purchases owners delete" ON "public"."restaurant_purchases" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false));
CREATE POLICY "Purchases owners update" ON "public"."restaurant_purchases" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false)) WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false));
CREATE POLICY "bite_staff_read_boundary" ON "public"."restaurant_purchases" AS RESTRICTIVE FOR SELECT TO "authenticated" USING (private.bite_restaurant_staff_can(restaurant_id, 'inventory'::text));
CREATE POLICY "restaurant_supplier_payment_read" ON "public"."restaurant_supplier_payments" AS PERMISSIVE FOR SELECT TO "authenticated" USING (has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]));
CREATE POLICY "Supplier managers update" ON "public"."restaurant_suppliers" AS PERMISSIVE FOR UPDATE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false)) WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR false));
CREATE POLICY "Supplier managers write" ON "public"."restaurant_suppliers" AS PERMISSIVE FOR INSERT TO "authenticated" WITH CHECK ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) AND (created_by = ( SELECT auth.uid() AS uid))));
CREATE POLICY "Supplier members read" ON "public"."restaurant_suppliers" AS PERMISSIVE FOR SELECT TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text, 'manager'::text]) OR is_platform_admin()));
CREATE POLICY "Supplier owners delete" ON "public"."restaurant_suppliers" AS PERMISSIVE FOR DELETE TO "authenticated" USING ((has_restaurant_role(restaurant_id, ARRAY['owner'::text]) OR false));
DO $post$
DECLARE obj record; role_name name; n bigint;
BEGIN
 IF (SELECT count(*) FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE (ns.nspname||'.'||c.relname)=ANY(ARRAY['private.bite_hotel_credit_approvals','public.bite_cashier_outlet_grants','public.bite_coupons','public.bite_daily_book_entries','public.bite_live_checkout_intents','public.bite_payment_account_notes','public.bite_refund_jobs','public.customer_addresses','public.platform_settings','public.restaurant_cashbook_closings','public.restaurant_cashbook_manual_entries','public.restaurant_change_requests','public.restaurant_customer_ledger_entries','public.restaurant_employee_payments','public.restaurant_employees','public.restaurant_purchases','public.restaurant_supplier_payments','public.restaurant_suppliers']::text[]) AND c.relkind='r' AND c.relrowsecurity)<>18
 OR (SELECT count(*) FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid JOIN pg_namespace ns ON ns.oid=r.relnamespace WHERE (ns.nspname||'.'||r.relname)=ANY(ARRAY['private.bite_hotel_credit_approvals','public.bite_cashier_outlet_grants','public.bite_coupons','public.bite_daily_book_entries','public.bite_live_checkout_intents','public.bite_payment_account_notes','public.bite_refund_jobs','public.customer_addresses','public.platform_settings','public.restaurant_cashbook_closings','public.restaurant_cashbook_manual_entries','public.restaurant_change_requests','public.restaurant_customer_ledger_entries','public.restaurant_employee_payments','public.restaurant_employees','public.restaurant_purchases','public.restaurant_supplier_payments','public.restaurant_suppliers']::text[]) AND c.contype='f' AND c.convalidated)<>42
 OR (SELECT count(*) FROM pg_policies p WHERE (p.schemaname||'.'||p.tablename)=ANY(ARRAY['private.bite_hotel_credit_approvals','public.bite_cashier_outlet_grants','public.bite_coupons','public.bite_daily_book_entries','public.bite_live_checkout_intents','public.bite_payment_account_notes','public.bite_refund_jobs','public.customer_addresses','public.platform_settings','public.restaurant_cashbook_closings','public.restaurant_cashbook_manual_entries','public.restaurant_change_requests','public.restaurant_customer_ledger_entries','public.restaurant_employee_payments','public.restaurant_employees','public.restaurant_purchases','public.restaurant_supplier_payments','public.restaurant_suppliers']::text[]))<>39
 OR (SELECT count(*) FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE (ns.nspname||'.'||p.proname)=ANY(ARRAY['public.has_restaurant_role','public.is_restaurant_member','public.is_restaurant_public','private.bite_restaurant_staff_can','private.bite_apply_bill_tax','private.bite_hotel_credit_candidate','private.bite_hotel_credit_checkout','private.bite_hotel_credit_receipt','private.bite_invoice_gst','private.bite_next_invoice_number','private.bite_policy_quote','private.bite_policy_valid','private.bite_property_command_before_staff_permissions','private.bite_property_command','private.bite_property_report_before_remaining','private.bite_property_report','private.bite_record_staff_property_expense','private.bite_save_staff_access','private.bite_split_invoice','private.bite_validate_foreign_details','private.create_order_with_items_and_table','public.create_order_financial_snapshot','public.create_pos_order_with_payment','private.bite_hotel_account_command_before_staff_permissions','private.bite_hotel_account_command','public.bite_property_command','public.bite_family_booking','public.bite_booking_with_deposit','public.bite_save_staff_access','public.bite_property_report']::text[]))<>30
 OR NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.oid='public.restaurant_cashbook_entries'::regclass AND c.relkind='v' AND c.reloptions @> ARRAY['security_invoker=true'])
 THEN RAISE EXCEPTION 'Combined closure metadata mismatch'; END IF;
 FOR obj IN SELECT c.oid, ns.nspname,c.relname FROM pg_class c JOIN pg_namespace ns ON ns.oid=c.relnamespace WHERE (ns.nspname||'.'||c.relname)=ANY(ARRAY['private.bite_hotel_credit_approvals','public.bite_cashier_outlet_grants','public.bite_coupons','public.bite_daily_book_entries','public.bite_live_checkout_intents','public.bite_payment_account_notes','public.bite_refund_jobs','public.customer_addresses','public.platform_settings','public.restaurant_cashbook_closings','public.restaurant_cashbook_manual_entries','public.restaurant_change_requests','public.restaurant_customer_ledger_entries','public.restaurant_employee_payments','public.restaurant_employees','public.restaurant_purchases','public.restaurant_supplier_payments','public.restaurant_suppliers','public.restaurant_cashbook_entries']::text[]) LOOP
   FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
     IF has_table_privilege(role_name,obj.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') OR has_any_column_privilege(role_name,obj.oid,'SELECT,INSERT,UPDATE,REFERENCES') THEN RAISE EXCEPTION 'Unexpected new relation ACL'; END IF;
   END LOOP;
   IF obj.relname<>'restaurant_cashbook_entries' THEN
     EXECUTE format('SELECT count(*) FROM %I.%I',obj.nspname,obj.relname) INTO n;
     IF n<>0 THEN RAISE EXCEPTION 'Unexpected new table rows'; END IF;
   END IF;
 END LOOP;
 FOR obj IN SELECT p.oid FROM pg_proc p JOIN pg_namespace ns ON ns.oid=p.pronamespace WHERE (ns.nspname||'.'||p.proname)=ANY(ARRAY['public.has_restaurant_role','public.is_restaurant_member','public.is_restaurant_public','private.bite_restaurant_staff_can','private.bite_apply_bill_tax','private.bite_hotel_credit_candidate','private.bite_hotel_credit_checkout','private.bite_hotel_credit_receipt','private.bite_invoice_gst','private.bite_next_invoice_number','private.bite_policy_quote','private.bite_policy_valid','private.bite_property_command_before_staff_permissions','private.bite_property_command','private.bite_property_report_before_remaining','private.bite_property_report','private.bite_record_staff_property_expense','private.bite_save_staff_access','private.bite_split_invoice','private.bite_validate_foreign_details','private.create_order_with_items_and_table','public.create_order_financial_snapshot','public.create_pos_order_with_payment','private.bite_hotel_account_command_before_staff_permissions','private.bite_hotel_account_command','public.bite_property_command','public.bite_family_booking','public.bite_booking_with_deposit','public.bite_save_staff_access','public.bite_property_report']::text[]) LOOP
   FOREACH role_name IN ARRAY ARRAY['anon','authenticated','service_role']::name[] LOOP
     IF has_function_privilege(role_name,obj.oid,'EXECUTE') THEN RAISE EXCEPTION 'Unexpected new function ACL'; END IF;
   END LOOP;
 END LOOP;
 IF NOT has_function_privilege('authenticated','public.bite_owner_context()','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_create_property(text,text,uuid)','EXECUTE')
 OR has_function_privilege('authenticated','public.bite_front_desk_command(uuid,text,jsonb,uuid)','EXECUTE')
 OR EXISTS(SELECT 1 FROM public.bite_properties)
 OR EXISTS(SELECT 1 FROM public.bite_property_members)
 OR EXISTS(SELECT 1 FROM public.platform_admins)
 THEN RAISE EXCEPTION 'Existing closed staging boundary changed'; END IF;
 IF auth.uid() IS NOT NULL THEN RAISE EXCEPTION 'Unexpected migration auth context'; END IF;
 BEGIN
   PERFORM public.bite_property_command('00000000-0000-0000-0000-000000000000','reserve','{}'::jsonb,'00000000-0000-0000-0000-000000000001');
   RAISE EXCEPTION 'Unauthenticated booking unexpectedly allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM public.bite_property_report('00000000-0000-0000-0000-000000000000',CURRENT_DATE,CURRENT_DATE);
   RAISE EXCEPTION 'Unauthenticated report unexpectedly allowed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $post$;
COMMIT;
