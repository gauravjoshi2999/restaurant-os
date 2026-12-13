-- BITE Partner staging ONLY. Review source, NOT a production migration.
-- Structural definitions from existing source-only snapshot eaceb8968ad4854d5b942149193005cac267ff4c.
-- No data, Auth seeds, payment/provider logic, triggers, scheduled jobs or secrets.
-- Only the separately authorized empty notification staging project may use this SQL.
BEGIN;
SET LOCAL search_path TO pg_catalog, public;
DO $stage_guard$
DECLARE actual text[];
BEGIN
  SELECT array_agg(c.relname::text ORDER BY c.relname::text) INTO actual FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
  WHERE n.nspname='public' AND c.relkind IN ('r','p','v','m') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_class'::regclass AND d.objid=c.oid AND d.deptype='e');
  IF current_database()<>'postgres' OR current_setting('server_version_num')::int/10000<>17 OR actual IS DISTINCT FROM ARRAY['bite_owner_push_devices','bite_owner_push_events','orders','restaurant_customers','restaurant_members','restaurant_tables','restaurants']::text[] THEN RAISE EXCEPTION 'Not the exact initial isolated Partner staging schema'; END IF;
  IF EXISTS(SELECT 1 FROM auth.users) OR EXISTS(SELECT 1 FROM auth.sessions) OR EXISTS(SELECT 1 FROM storage.objects) OR EXISTS(SELECT 1 FROM public.bite_owner_push_devices) OR EXISTS(SELECT 1 FROM public.bite_owner_push_events) OR EXISTS(SELECT 1 FROM public.orders) OR EXISTS(SELECT 1 FROM public.restaurant_customers) OR EXISTS(SELECT 1 FROM public.restaurant_members) OR EXISTS(SELECT 1 FROM public.restaurant_tables) OR EXISTS(SELECT 1 FROM public.restaurants) THEN RAISE EXCEPTION 'Staging must be empty'; END IF;
  IF EXISTS(SELECT 1 FROM pg_policies WHERE schemaname='public') OR EXISTS(SELECT 1 FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND NOT t.tgisinternal) OR to_regprocedure('public.is_platform_admin()') IS NOT NULL THEN RAISE EXCEPTION 'Unexpected existing app policies, triggers or RPC'; END IF;
  IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(ARRAY['bite_owner_push_devices','bite_owner_push_events','orders','restaurant_customers','restaurant_members','restaurant_tables','restaurants']::text[]) AND (NOT c.relrowsecurity OR has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',c.oid,'SELECT,INSERT,UPDATE,DELETE'))) THEN RAISE EXCEPTION 'Initial staging security boundary changed'; END IF;
END $stage_guard$;

CREATE TABLE "public"."menu_categories" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "name" text NOT NULL,
  "sort_order" integer NOT NULL,
  "is_active" boolean NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);

ALTER TABLE public.menu_categories ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.menu_categories FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."menu_items" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "category_id" uuid,
  "name" text NOT NULL,
  "description" text,
  "price" numeric(12,2) NOT NULL,
  "image_url" text,
  "is_vegetarian" boolean NOT NULL,
  "is_available" boolean NOT NULL,
  "sort_order" integer NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL,
  "is_kids_choice" boolean NOT NULL,
  "dietary_type" text
);

ALTER TABLE public.menu_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.menu_items FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."order_status_history" (
  "id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "from_status" text,
  "to_status" text NOT NULL,
  "note" text,
  "changed_by" uuid,
  "changed_at" timestamp with time zone NOT NULL
);

ALTER TABLE public.order_status_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_status_history FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."order_items" (
  "id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "item_name" text NOT NULL,
  "quantity" numeric(10,2) NOT NULL,
  "unit_price" numeric(12,2) NOT NULL,
  "line_total" numeric(14,2) GENERATED ALWAYS AS (round((quantity * unit_price), 2)) STORED,
  "created_at" timestamp with time zone NOT NULL,
  "menu_item_id" uuid,
  "option_choices_snapshot" jsonb NOT NULL,
  "base_unit_price_snapshot" numeric(12,2),
  "option_unit_total_snapshot" numeric(12,2) NOT NULL,
  "cart_line_key_snapshot" text,
  "cooking_request_snapshot" text,
  "base_unit_price" numeric(12,2),
  "option_unit_total" numeric(12,2),
  "selected_options_snapshot" jsonb NOT NULL,
  "variant_line_key" text,
  "cooking_request" text
);

ALTER TABLE public.order_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_items FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."order_financials" (
  "id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "channel" text NOT NULL,
  "currency" text NOT NULL,
  "food_subtotal" numeric(14,2) NOT NULL,
  "restaurant_discount" numeric(14,2) NOT NULL,
  "platform_discount" numeric(14,2) NOT NULL,
  "commissionable_food_value" numeric(14,2) NOT NULL,
  "commission_rate" numeric(5,2) NOT NULL,
  "commission_amount" numeric(14,2) NOT NULL,
  "tax_amount" numeric(14,2) NOT NULL,
  "delivery_fee" numeric(14,2) NOT NULL,
  "tip_amount" numeric(14,2) NOT NULL,
  "customer_payable_amount" numeric(14,2) NOT NULL,
  "payment_status" text NOT NULL,
  "provider_fee_actual" numeric(14,2),
  "refund_amount_actual" numeric(14,2) NOT NULL,
  "settlement_status" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "created_by" uuid,
  "is_demo" boolean NOT NULL,
  "coupon_code" text
);

ALTER TABLE public.order_financials ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.order_financials FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."restaurant_settlements" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "period_start" date NOT NULL,
  "period_end" date NOT NULL,
  "currency" text NOT NULL,
  "gross_order_value" numeric(14,2) NOT NULL,
  "commission_total" numeric(14,2) NOT NULL,
  "provider_fees_actual" numeric(14,2) NOT NULL,
  "refunds_actual" numeric(14,2) NOT NULL,
  "other_adjustments" numeric(14,2) NOT NULL,
  "net_payable" numeric(14,2) NOT NULL,
  "amount_paid" numeric(14,2) NOT NULL,
  "provider_reference" text,
  "status" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "created_by" uuid,
  "approved_at" timestamp with time zone,
  "paid_at" timestamp with time zone
);

ALTER TABLE public.restaurant_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_settlements FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."restaurant_order_payments" (
  "id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "payment_method" text NOT NULL,
  "payment_date" date NOT NULL,
  "reference" text,
  "notes" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);

ALTER TABLE public.restaurant_order_payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_order_payments FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."restaurant_order_refunds" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "order_id" uuid NOT NULL,
  "refund_date" date NOT NULL,
  "cancelled_sale_amount" numeric(14,2) NOT NULL,
  "refund_amount" numeric(14,2) NOT NULL,
  "payment_method" text,
  "reason" text NOT NULL,
  "reference" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);

ALTER TABLE public.restaurant_order_refunds ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_order_refunds FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."restaurant_expenses" (
  "id" uuid NOT NULL,
  "restaurant_id" uuid NOT NULL,
  "expense_date" date NOT NULL,
  "category" text NOT NULL,
  "title" text NOT NULL,
  "amount" numeric(14,2) NOT NULL,
  "payment_method" text NOT NULL,
  "description" text,
  "created_by" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  "updated_at" timestamp with time zone NOT NULL,
  "is_demo" boolean NOT NULL,
  "bill_path" text
);

ALTER TABLE public.restaurant_expenses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.restaurant_expenses FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE "public"."platform_admins" (
  "user_id" uuid NOT NULL,
  "created_at" timestamp with time zone NOT NULL
);

ALTER TABLE public.platform_admins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.platform_admins FROM PUBLIC, anon, authenticated, service_role;

ALTER TABLE "public"."menu_categories" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."menu_categories" ALTER COLUMN "sort_order" SET DEFAULT 0;
ALTER TABLE "public"."menu_categories" ALTER COLUMN "is_active" SET DEFAULT true;
ALTER TABLE "public"."menu_categories" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."menu_items" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."menu_items" ALTER COLUMN "is_vegetarian" SET DEFAULT false;
ALTER TABLE "public"."menu_items" ALTER COLUMN "is_available" SET DEFAULT true;
ALTER TABLE "public"."menu_items" ALTER COLUMN "sort_order" SET DEFAULT 0;
ALTER TABLE "public"."menu_items" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."menu_items" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."menu_items" ALTER COLUMN "is_kids_choice" SET DEFAULT false;
ALTER TABLE "public"."order_status_history" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."order_status_history" ALTER COLUMN "changed_at" SET DEFAULT now();
ALTER TABLE "public"."order_items" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."order_items" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."order_items" ALTER COLUMN "option_choices_snapshot" SET DEFAULT '[]'::jsonb;
ALTER TABLE "public"."order_items" ALTER COLUMN "option_unit_total_snapshot" SET DEFAULT 0;
ALTER TABLE "public"."order_items" ALTER COLUMN "selected_options_snapshot" SET DEFAULT '[]'::jsonb;
ALTER TABLE "public"."order_financials" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."order_financials" ALTER COLUMN "currency" SET DEFAULT 'INR'::text;
ALTER TABLE "public"."order_financials" ALTER COLUMN "restaurant_discount" SET DEFAULT 0;
ALTER TABLE "public"."order_financials" ALTER COLUMN "platform_discount" SET DEFAULT 0;
ALTER TABLE "public"."order_financials" ALTER COLUMN "tax_amount" SET DEFAULT 0;
ALTER TABLE "public"."order_financials" ALTER COLUMN "delivery_fee" SET DEFAULT 0;
ALTER TABLE "public"."order_financials" ALTER COLUMN "tip_amount" SET DEFAULT 0;
ALTER TABLE "public"."order_financials" ALTER COLUMN "payment_status" SET DEFAULT 'unpaid'::text;
ALTER TABLE "public"."order_financials" ALTER COLUMN "refund_amount_actual" SET DEFAULT 0;
ALTER TABLE "public"."order_financials" ALTER COLUMN "settlement_status" SET DEFAULT 'not_ready'::text;
ALTER TABLE "public"."order_financials" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."order_financials" ALTER COLUMN "is_demo" SET DEFAULT false;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "currency" SET DEFAULT 'INR'::text;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "gross_order_value" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "commission_total" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "provider_fees_actual" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "refunds_actual" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "other_adjustments" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "net_payable" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "amount_paid" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "status" SET DEFAULT 'draft'::text;
ALTER TABLE "public"."restaurant_settlements" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_order_payments" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_order_payments" ALTER COLUMN "payment_date" SET DEFAULT CURRENT_DATE;
ALTER TABLE "public"."restaurant_order_payments" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_order_payments" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_order_refunds" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_order_refunds" ALTER COLUMN "refund_date" SET DEFAULT CURRENT_DATE;
ALTER TABLE "public"."restaurant_order_refunds" ALTER COLUMN "cancelled_sale_amount" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_order_refunds" ALTER COLUMN "refund_amount" SET DEFAULT 0;
ALTER TABLE "public"."restaurant_order_refunds" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_order_refunds" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_expenses" ALTER COLUMN "id" SET DEFAULT gen_random_uuid();
ALTER TABLE "public"."restaurant_expenses" ALTER COLUMN "expense_date" SET DEFAULT CURRENT_DATE;
ALTER TABLE "public"."restaurant_expenses" ALTER COLUMN "payment_method" SET DEFAULT 'Cash'::text;
ALTER TABLE "public"."restaurant_expenses" ALTER COLUMN "created_by" SET DEFAULT auth.uid();
ALTER TABLE "public"."restaurant_expenses" ALTER COLUMN "created_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_expenses" ALTER COLUMN "updated_at" SET DEFAULT now();
ALTER TABLE "public"."restaurant_expenses" ALTER COLUMN "is_demo" SET DEFAULT false;
ALTER TABLE "public"."platform_admins" ALTER COLUMN "created_at" SET DEFAULT now();

ALTER TABLE "public"."menu_categories" ADD CONSTRAINT "menu_categories_name_check" CHECK (length(btrim(name)) > 0);
ALTER TABLE "public"."menu_categories" ADD CONSTRAINT "menu_categories_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."menu_categories" ADD CONSTRAINT "menu_categories_restaurant_id_name_key" UNIQUE (restaurant_id, name);
ALTER TABLE "public"."menu_items" ADD CONSTRAINT "bite_menu_dietary_consistency" CHECK (dietary_type IS NULL OR dietary_type = 'veg'::text AND is_vegetarian = true OR (dietary_type = ANY (ARRAY['egg'::text, 'nonveg'::text])) AND is_vegetarian = false);
ALTER TABLE "public"."menu_items" ADD CONSTRAINT "bite_menu_price_finite" CHECK (price::text <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text]));
ALTER TABLE "public"."menu_items" ADD CONSTRAINT "menu_items_name_check" CHECK (length(btrim(name)) > 0);
ALTER TABLE "public"."menu_items" ADD CONSTRAINT "menu_items_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."menu_items" ADD CONSTRAINT "menu_items_price_check" CHECK (price >= 0::numeric);
ALTER TABLE "public"."menu_items" ADD CONSTRAINT "menu_items_restaurant_id_id_unique" UNIQUE (restaurant_id, id);
ALTER TABLE "public"."order_status_history" ADD CONSTRAINT "order_status_history_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_base_price_nonnegative" CHECK (base_unit_price_snapshot IS NULL OR base_unit_price_snapshot >= 0::numeric);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_base_unit_price_range" CHECK (base_unit_price IS NULL OR base_unit_price >= 0::numeric AND base_unit_price <= 1000000::numeric);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_cooking_request_length" CHECK (cooking_request_snapshot IS NULL OR length(cooking_request_snapshot) <= 100);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_cooking_request_limit" CHECK (cooking_request IS NULL OR length(cooking_request) <= 100);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_item_name_check" CHECK (length(btrim(item_name)) > 0);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_line_key_length" CHECK (cart_line_key_snapshot IS NULL OR length(cart_line_key_snapshot) >= 1 AND length(cart_line_key_snapshot) <= 1024);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_option_snapshot_is_array" CHECK (jsonb_typeof(option_choices_snapshot) = 'array'::text);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_option_total_nonnegative" CHECK (option_unit_total_snapshot >= 0::numeric);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_option_total_range" CHECK (option_unit_total IS NULL OR option_unit_total >= 0::numeric AND option_unit_total <= 1000000::numeric);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_quantity_check" CHECK (quantity > 0::numeric);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_selected_options_array" CHECK (jsonb_typeof(selected_options_snapshot) = 'array'::text);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_unit_price_check" CHECK (unit_price >= 0::numeric);
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_v3_priced_snapshot_consistent" CHECK (option_choices_snapshot = '[]'::jsonb OR base_unit_price_snapshot IS NOT NULL AND cart_line_key_snapshot IS NOT NULL AND unit_price = round(base_unit_price_snapshot + option_unit_total_snapshot, 2));
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_variant_line_key_limit" CHECK (variant_line_key IS NULL OR length(variant_line_key) <= 900);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_commission_amount_check" CHECK (commission_amount >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_commission_rate_check" CHECK (commission_rate >= 0::numeric AND commission_rate <= 100::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_commission_within_base" CHECK (commission_amount <= commissionable_food_value);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_commissionable_food_value_check" CHECK (commissionable_food_value >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_currency_check" CHECK (currency = 'INR'::text);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_customer_payable_amount_check" CHECK (customer_payable_amount >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_delivery_fee_check" CHECK (delivery_fee >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_discount_within_subtotal" CHECK ((restaurant_discount + platform_discount) <= food_subtotal);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_food_subtotal_check" CHECK (food_subtotal >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_order_id_key" UNIQUE (order_id);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_payment_status_check" CHECK (payment_status = ANY (ARRAY['unpaid'::text, 'pending'::text, 'paid'::text, 'partially_refunded'::text, 'refunded'::text, 'failed'::text]));
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_platform_discount_check" CHECK (platform_discount >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_provider_fee_actual_check" CHECK (provider_fee_actual IS NULL OR provider_fee_actual >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_refund_amount_actual_check" CHECK (refund_amount_actual >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_restaurant_discount_check" CHECK (restaurant_discount >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_settlement_status_check" CHECK (settlement_status = ANY (ARRAY['not_ready'::text, 'unsettled'::text, 'included'::text, 'partially_settled'::text, 'settled'::text, 'on_hold'::text]));
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_tax_amount_check" CHECK (tax_amount >= 0::numeric);
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_tip_amount_check" CHECK (tip_amount >= 0::numeric);
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_amount_paid_check" CHECK (amount_paid >= 0::numeric);
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_check" CHECK (period_end >= period_start);
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_check1" CHECK (amount_paid <= GREATEST(net_payable, 0::numeric));
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_commission_total_check" CHECK (commission_total >= 0::numeric);
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_currency_check" CHECK (currency = 'INR'::text);
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_gross_order_value_check" CHECK (gross_order_value >= 0::numeric);
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_provider_fees_actual_check" CHECK (provider_fees_actual >= 0::numeric);
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_refunds_actual_check" CHECK (refunds_actual >= 0::numeric);
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_status_check" CHECK (status = ANY (ARRAY['draft'::text, 'pending'::text, 'processing'::text, 'paid'::text, 'failed'::text, 'on_hold'::text]));
ALTER TABLE "public"."restaurant_order_payments" ADD CONSTRAINT "restaurant_order_payments_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE "public"."restaurant_order_payments" ADD CONSTRAINT "restaurant_order_payments_payment_method_check" CHECK (payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text]));
ALTER TABLE "public"."restaurant_order_payments" ADD CONSTRAINT "restaurant_order_payments_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_order_refunds" ADD CONSTRAINT "restaurant_order_refunds_cancelled_sale_amount_check" CHECK (cancelled_sale_amount >= 0::numeric);
ALTER TABLE "public"."restaurant_order_refunds" ADD CONSTRAINT "restaurant_order_refunds_method" CHECK (refund_amount = 0::numeric AND payment_method IS NULL OR refund_amount > 0::numeric AND (payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])));
ALTER TABLE "public"."restaurant_order_refunds" ADD CONSTRAINT "restaurant_order_refunds_nonzero" CHECK (cancelled_sale_amount > 0::numeric OR refund_amount > 0::numeric);
ALTER TABLE "public"."restaurant_order_refunds" ADD CONSTRAINT "restaurant_order_refunds_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_order_refunds" ADD CONSTRAINT "restaurant_order_refunds_reason" CHECK (length(btrim(reason)) >= 2 AND length(btrim(reason)) <= 500);
ALTER TABLE "public"."restaurant_order_refunds" ADD CONSTRAINT "restaurant_order_refunds_refund_amount_check" CHECK (refund_amount >= 0::numeric);
ALTER TABLE "public"."restaurant_expenses" ADD CONSTRAINT "bite_expense_bill_tenant_path" CHECK (bill_path IS NULL OR bill_path ~~ (restaurant_id::text || '/%'::text));
ALTER TABLE "public"."restaurant_expenses" ADD CONSTRAINT "restaurant_expenses_amount_check" CHECK (amount > 0::numeric);
ALTER TABLE "public"."restaurant_expenses" ADD CONSTRAINT "restaurant_expenses_category_nonempty" CHECK (length(btrim(category)) > 0);
ALTER TABLE "public"."restaurant_expenses" ADD CONSTRAINT "restaurant_expenses_payment_method_check" CHECK (payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text]));
ALTER TABLE "public"."restaurant_expenses" ADD CONSTRAINT "restaurant_expenses_pkey" PRIMARY KEY (id);
ALTER TABLE "public"."restaurant_expenses" ADD CONSTRAINT "restaurant_expenses_title_nonempty" CHECK (length(btrim(title)) > 0);
ALTER TABLE "public"."platform_admins" ADD CONSTRAINT "platform_admins_pkey" PRIMARY KEY (user_id);

ALTER TABLE "public"."menu_categories" ADD CONSTRAINT "menu_categories_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."menu_items" ADD CONSTRAINT "menu_items_category_id_fkey" FOREIGN KEY (category_id) REFERENCES menu_categories(id) ON DELETE SET NULL;
ALTER TABLE "public"."menu_items" ADD CONSTRAINT "menu_items_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."order_status_history" ADD CONSTRAINT "order_status_history_changed_by_fkey" FOREIGN KEY (changed_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE "public"."order_status_history" ADD CONSTRAINT "order_status_history_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
ALTER TABLE "public"."order_status_history" ADD CONSTRAINT "order_status_history_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_menu_item_id_fkey" FOREIGN KEY (menu_item_id) REFERENCES menu_items(id) ON DELETE SET NULL;
ALTER TABLE "public"."order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE;
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."order_financials" ADD CONSTRAINT "order_financials_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE "public"."restaurant_settlements" ADD CONSTRAINT "restaurant_settlements_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_order_payments" ADD CONSTRAINT "restaurant_order_payments_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_order_payments" ADD CONSTRAINT "restaurant_order_payments_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_order_payments" ADD CONSTRAINT "restaurant_order_payments_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."restaurant_order_refunds" ADD CONSTRAINT "restaurant_order_refunds_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_order_refunds" ADD CONSTRAINT "restaurant_order_refunds_order_id_fkey" FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_order_refunds" ADD CONSTRAINT "restaurant_order_refunds_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE RESTRICT;
ALTER TABLE "public"."restaurant_expenses" ADD CONSTRAINT "restaurant_expenses_created_by_fkey" FOREIGN KEY (created_by) REFERENCES auth.users(id);
ALTER TABLE "public"."restaurant_expenses" ADD CONSTRAINT "restaurant_expenses_restaurant_id_fkey" FOREIGN KEY (restaurant_id) REFERENCES restaurants(id) ON DELETE CASCADE;
ALTER TABLE "public"."platform_admins" ADD CONSTRAINT "platform_admins_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX menu_categories_restaurant_idx ON public.menu_categories USING btree (restaurant_id, sort_order);
CREATE INDEX menu_items_category_id_idx ON public.menu_items USING btree (category_id);
CREATE INDEX menu_items_restaurant_idx ON public.menu_items USING btree (restaurant_id, is_available, sort_order);
CREATE INDEX order_status_history_changed_by_idx ON public.order_status_history USING btree (changed_by);
CREATE INDEX order_status_history_order_idx ON public.order_status_history USING btree (order_id, changed_at DESC);
CREATE INDEX order_status_history_restaurant_id_idx ON public.order_status_history USING btree (restaurant_id);
CREATE INDEX order_items_menu_item_idx ON public.order_items USING btree (menu_item_id);
CREATE INDEX order_items_order_idx ON public.order_items USING btree (order_id);
CREATE INDEX order_financials_created_by_idx ON public.order_financials USING btree (created_by);
CREATE INDEX order_financials_restaurant_created_idx ON public.order_financials USING btree (restaurant_id, created_at DESC);
CREATE INDEX order_financials_restaurant_demo_idx ON public.order_financials USING btree (restaurant_id, is_demo, created_at DESC);
CREATE INDEX restaurant_settlements_created_by_idx ON public.restaurant_settlements USING btree (created_by);
CREATE UNIQUE INDEX restaurant_settlements_one_period_per_restaurant ON public.restaurant_settlements USING btree (restaurant_id, period_start, period_end);
CREATE INDEX restaurant_settlements_restaurant_period_idx ON public.restaurant_settlements USING btree (restaurant_id, period_start DESC);
CREATE INDEX restaurant_order_payments_created_by_idx ON public.restaurant_order_payments USING btree (created_by);
CREATE INDEX restaurant_order_payments_order_idx ON public.restaurant_order_payments USING btree (order_id, payment_date);
CREATE INDEX restaurant_order_payments_rest_date_idx ON public.restaurant_order_payments USING btree (restaurant_id, payment_date DESC);
CREATE INDEX restaurant_order_refunds_created_by_idx ON public.restaurant_order_refunds USING btree (created_by);
CREATE INDEX restaurant_order_refunds_date_idx ON public.restaurant_order_refunds USING btree (restaurant_id, refund_date);
CREATE INDEX restaurant_order_refunds_order_fk_idx ON public.restaurant_order_refunds USING btree (order_id);
CREATE INDEX restaurant_order_refunds_order_idx ON public.restaurant_order_refunds USING btree (restaurant_id, order_id, refund_date);
CREATE INDEX restaurant_expenses_created_by_idx ON public.restaurant_expenses USING btree (created_by);
CREATE INDEX restaurant_expenses_restaurant_date_idx ON public.restaurant_expenses USING btree (restaurant_id, expense_date DESC);
CREATE INDEX restaurant_expenses_restaurant_demo_date_idx ON public.restaurant_expenses USING btree (restaurant_id, is_demo, expense_date DESC);

CREATE VIEW "public"."restaurant_order_payment_summaries" WITH (security_invoker=true) AS
 WITH payments AS (
         SELECT p_1.order_id,
            p_1.restaurant_id,
            COALESCE(sum(p_1.amount), 0::numeric)::numeric(14,2) AS paid_total
           FROM restaurant_order_payments p_1
          GROUP BY p_1.order_id, p_1.restaurant_id
        ), refunds AS (
         SELECT r_1.order_id,
            r_1.restaurant_id,
            COALESCE(sum(r_1.refund_amount), 0::numeric)::numeric(14,2) AS refunded_amount,
            COALESCE(sum(r_1.cancelled_sale_amount), 0::numeric)::numeric(14,2) AS cancelled_sale_amount
           FROM restaurant_order_refunds r_1
          GROUP BY r_1.order_id, r_1.restaurant_id
        )
 SELECT o.id AS order_id,
    o.restaurant_id,
    o.amount AS order_total,
    GREATEST(COALESCE(p.paid_total, 0::numeric) - COALESCE(r.refunded_amount, 0::numeric), 0::numeric)::numeric(14,2) AS paid_amount,
        CASE
            WHEN o.status = ANY (ARRAY['Rejected'::text, 'Cancelled'::text]) THEN 0::numeric(14,2)
            ELSE GREATEST(o.amount - COALESCE(r.cancelled_sale_amount, 0::numeric) - COALESCE(o.waived_off_amount, 0::numeric) - (COALESCE(p.paid_total, 0::numeric) - COALESCE(r.refunded_amount, 0::numeric)), 0::numeric)::numeric(14,2)
        END AS balance_amount,
        CASE
            WHEN o.status = ANY (ARRAY['Rejected'::text, 'Cancelled'::text]) THEN 'cancelled'::text
            WHEN COALESCE(r.cancelled_sale_amount, 0::numeric) >= o.amount AND COALESCE(r.refunded_amount, 0::numeric) >= COALESCE(p.paid_total, 0::numeric) AND COALESCE(p.paid_total, 0::numeric) > 0::numeric THEN 'refunded'::text
            WHEN COALESCE(r.cancelled_sale_amount, 0::numeric) >= o.amount THEN 'cancelled'::text
            WHEN COALESCE(r.refunded_amount, 0::numeric) > 0::numeric THEN 'partially_refunded'::text
            WHEN COALESCE(o.waived_off_amount, 0::numeric) > 0::numeric AND (COALESCE(p.paid_total, 0::numeric) - COALESCE(r.refunded_amount, 0::numeric)) >= GREATEST(o.amount - COALESCE(r.cancelled_sale_amount, 0::numeric) - COALESCE(o.waived_off_amount, 0::numeric), 0::numeric) THEN 'waived_off'::text
            WHEN COALESCE(p.paid_total, 0::numeric) >= GREATEST(o.amount - COALESCE(r.cancelled_sale_amount, 0::numeric) - COALESCE(o.waived_off_amount, 0::numeric), 0::numeric) AND GREATEST(o.amount - COALESCE(r.cancelled_sale_amount, 0::numeric) - COALESCE(o.waived_off_amount, 0::numeric), 0::numeric) > 0::numeric THEN 'paid'::text
            WHEN COALESCE(p.paid_total, 0::numeric) > 0::numeric THEN 'partial'::text
            ELSE 'unpaid'::text
        END AS payment_status,
    GREATEST(o.amount - COALESCE(r.cancelled_sale_amount, 0::numeric) - COALESCE(o.waived_off_amount, 0::numeric), 0::numeric)::numeric(14,2) AS net_order_total,
    COALESCE(r.refunded_amount, 0::numeric)::numeric(14,2) AS refunded_amount,
    COALESCE(r.cancelled_sale_amount, 0::numeric)::numeric(14,2) AS cancelled_sale_amount
   FROM orders o
     LEFT JOIN payments p ON p.order_id = o.id AND p.restaurant_id = o.restaurant_id
     LEFT JOIN refunds r ON r.order_id = o.id AND r.restaurant_id = o.restaurant_id;

REVOKE ALL ON TABLE public.restaurant_order_payment_summaries FROM PUBLIC, anon, authenticated, service_role;

-- Staging-specific read-only Owner boundary. The real canonical admin query checks the
-- platform_admins table against auth.uid(); a private helper plus invoker wrapper keeps
-- the privileged function out of the exposed schema. No admin grants or rows are created.
CREATE SCHEMA bite_partner_stage_private;
REVOKE ALL ON SCHEMA bite_partner_stage_private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA bite_partner_stage_private TO authenticated;
CREATE FUNCTION bite_partner_stage_private.is_platform_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $fn$
  SELECT EXISTS(SELECT 1 FROM public.platform_admins pa WHERE pa.user_id=(SELECT auth.uid()))
$fn$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.is_platform_admin() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.is_platform_admin() TO authenticated;
CREATE FUNCTION public.is_platform_admin() RETURNS boolean
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO '' AS $fn$
  SELECT bite_partner_stage_private.is_platform_admin()
$fn$;
REVOKE ALL ON FUNCTION public.is_platform_admin() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_platform_admin() TO authenticated;
CREATE FUNCTION bite_partner_stage_private.owner_scope(target_restaurant uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO '' AS $fn$
  SELECT (SELECT auth.uid()) IS NOT NULL AND NOT bite_partner_stage_private.is_platform_admin() AND EXISTS (
    SELECT 1 FROM public.restaurant_members rm
    WHERE rm.restaurant_id=target_restaurant AND rm.user_id=(SELECT auth.uid()) AND rm.role='owner'
  )
$fn$;
REVOKE ALL ON FUNCTION bite_partner_stage_private.owner_scope(uuid) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION bite_partner_stage_private.owner_scope(uuid) TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.restaurant_members FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id));
GRANT SELECT ON TABLE public.restaurant_members TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.restaurants FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(id));
GRANT SELECT ON TABLE public.restaurants TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.orders FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id));
GRANT SELECT ON TABLE public.orders TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.restaurant_tables FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id));
GRANT SELECT ON TABLE public.restaurant_tables TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.menu_categories FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id));
GRANT SELECT ON TABLE public.menu_categories TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.menu_items FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id));
GRANT SELECT ON TABLE public.menu_items TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.order_status_history FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id) AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id=order_status_history.order_id AND o.restaurant_id=order_status_history.restaurant_id));
GRANT SELECT ON TABLE public.order_status_history TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.order_items FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.orders o WHERE o.id=order_items.order_id AND bite_partner_stage_private.owner_scope(o.restaurant_id)));
GRANT SELECT ON TABLE public.order_items TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.order_financials FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id) AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id=order_financials.order_id AND o.restaurant_id=order_financials.restaurant_id));
GRANT SELECT ON TABLE public.order_financials TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.restaurant_settlements FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id));
GRANT SELECT ON TABLE public.restaurant_settlements TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.restaurant_order_payments FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id) AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id=restaurant_order_payments.order_id AND o.restaurant_id=restaurant_order_payments.restaurant_id));
GRANT SELECT ON TABLE public.restaurant_order_payments TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.restaurant_order_refunds FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id) AND EXISTS (SELECT 1 FROM public.orders o WHERE o.id=restaurant_order_refunds.order_id AND o.restaurant_id=restaurant_order_refunds.restaurant_id));
GRANT SELECT ON TABLE public.restaurant_order_refunds TO authenticated;

CREATE POLICY partner_stage_owner_read ON public.restaurant_expenses FOR SELECT TO authenticated USING (bite_partner_stage_private.owner_scope(restaurant_id));
GRANT SELECT ON TABLE public.restaurant_expenses TO authenticated;

GRANT SELECT ON TABLE public.restaurant_order_payment_summaries TO authenticated;

-- The source's bite_owner_context missing-RPC fallback remains deliberate here.
-- No finance or order writes, public signup or production access are enabled.
DO $stage_post$
BEGIN
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(ARRAY['bite_owner_push_devices','bite_owner_push_events','orders','restaurant_customers','restaurant_members','restaurant_tables','restaurants','menu_categories','menu_items','order_status_history','order_items','order_financials','restaurant_settlements','restaurant_order_payments','restaurant_order_refunds','restaurant_expenses','platform_admins']::text[]) AND (NOT c.relrowsecurity OR has_table_privilege('anon',c.oid,'SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,TRIGGER,REFERENCES'))) THEN RAISE EXCEPTION 'Unexpected staging grant'; END IF;
 IF EXISTS(SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname=ANY(ARRAY['restaurant_members','restaurants','orders','restaurant_tables','menu_categories','menu_items','order_status_history','order_items','order_financials','restaurant_settlements','restaurant_order_payments','restaurant_order_refunds','restaurant_expenses']::text[]) AND NOT has_table_privilege('authenticated',c.oid,'SELECT')) THEN RAISE EXCEPTION 'Required scoped read grant absent'; END IF;
 IF has_table_privilege('anon','public.restaurant_order_payment_summaries','SELECT') OR NOT has_table_privilege('authenticated','public.restaurant_order_payment_summaries','SELECT') OR NOT EXISTS(SELECT 1 FROM pg_class WHERE oid='public.restaurant_order_payment_summaries'::regclass AND reloptions @> ARRAY['security_invoker=true']) THEN RAISE EXCEPTION 'Unexpected payment summary view permission'; END IF;
 IF has_function_privilege('anon','public.is_platform_admin()','EXECUTE') OR NOT has_function_privilege('authenticated','public.is_platform_admin()','EXECUTE') OR has_function_privilege('anon','bite_partner_stage_private.owner_scope(uuid)','EXECUTE') THEN RAISE EXCEPTION 'Unexpected RPC permission'; END IF;
END $stage_post$;
COMMIT;
