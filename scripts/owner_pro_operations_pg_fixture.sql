-- Isolated PG17 fixture: sanitized deployed metadata, no customer/guest records.
-- Broad tables are included only to compile existing canonical views/triggers.
create schema if not exists auth;create schema if not exists private;create schema if not exists storage;
do $$begin if not exists(select 1 from pg_roles where rolname='authenticated')then create role authenticated nologin;end if;if not exists(select 1 from pg_roles where rolname='anon')then create role anon nologin;end if;end$$;
create table auth.users(id uuid primary key);
create function auth.uid()returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create function public.is_platform_admin()returns boolean language sql stable as $$select coalesce(current_setting('fixture.admin',true),'')='true'$$;
create table public.restaurants(
 "id" uuid not null default gen_random_uuid(),
 "name" text not null,
 "phone" text,
 "city" text not null default 'Rajsamand'::text,
 "status" text not null default 'Lead added'::text,
 "created_by" uuid not null,
 "created_at" timestamp with time zone not null default now(),
 "contact_person" text,
 "email" text,
 "address" text,
 "notes" text,
 "updated_at" timestamp with time zone not null default now(),
 "is_published" boolean not null default false,
 "public_description" text,
 "cuisine_tags" text[] not null default '{}'::text[],
 "default_delivery_fee" numeric(12,2) not null default 0,
 "minimum_order_amount" numeric(12,2) not null default 0,
 "accepts_delivery" boolean not null default true,
 "accepts_pickup" boolean not null default true,
 "estimated_prep_minutes" integer not null default 30,
 "latitude" double precision,
 "longitude" double precision,
 "onboarding_status" text not null default 'pending'::text,
 "onboarding_submitted_at" timestamp with time zone,
 "onboarding_reviewed_at" timestamp with time zone,
 "onboarding_reviewed_by" uuid,
 "onboarding_rejection_reason" text,
 "platform_commission_rate" numeric(5,2),
 "is_temporarily_closed" boolean not null default false,
 "temporary_closure_until" timestamp with time zone,
 "delivery_paused" boolean not null default false,
 "opening_time" time without time zone,
 "closing_time" time without time zone,
 "cover_image_path" text,
 "cover_image_updated_at" timestamp with time zone,
 "free_delivery_above" numeric(12,2),
 "accepts_scheduled_delivery" boolean not null default false,
 "scheduled_lead_minutes" integer not null default 90,
 "scheduled_horizon_days" integer not null default 3
);
create table public.restaurant_members(
 "restaurant_id" uuid not null,
 "user_id" uuid not null,
 "role" text not null,
 "created_at" timestamp with time zone not null default now()
);
create table public.bite_properties(
 "id" uuid not null default gen_random_uuid(),
 "business_id" uuid not null,
 "origin_restaurant_id" uuid,
 "name" text not null,
 "business_type" text not null,
 "capabilities" text[] not null,
 "address" text not null default ''::text,
 "phone" text not null default ''::text,
 "timezone" text not null default 'Asia/Kolkata'::text,
 "checkin_time" time without time zone not null default '12:00:00'::time without time zone,
 "checkout_time" time without time zone not null default '11:00:00'::time without time zone,
 "tax_profile" jsonb not null default '{"reviewed": false}'::jsonb,
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now(),
 "hotel_policy" jsonb not null default '{"reviewed": false}'::jsonb
);
create table public.bite_property_members(
 "property_id" uuid not null,
 "user_id" uuid not null,
 "role" text not null,
 "active" boolean not null default true
);
create table public.bite_property_staff_permissions(
 "property_id" uuid not null,
 "user_id" uuid not null,
 "permissions" text[] not null,
 "updated_by" uuid not null,
 "updated_at" timestamp with time zone not null default now()
);
create table public.bite_property_outlets(
 "property_id" uuid not null,
 "restaurant_id" uuid not null
);
create table public.restaurant_suppliers(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "name" text not null,
 "phone" text,
 "address" text,
 "notes" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now()
);
create table public.restaurant_purchases(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "supplier_id" uuid,
 "supplier_name_snapshot" text,
 "purchase_date" date not null default CURRENT_DATE,
 "invoice_number" text,
 "total_amount" numeric(14,2) not null default 0,
 "paid_amount" numeric(14,2) not null default 0,
 "payment_method" text not null default 'Unpaid'::text,
 "notes" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now()
);
create table public.restaurant_purchase_items(
 "id" uuid not null default gen_random_uuid(),
 "purchase_id" uuid not null,
 "restaurant_id" uuid not null,
 "item_name" text not null,
 "quantity" numeric(14,3) not null,
 "unit" text not null default 'pcs'::text,
 "unit_cost" numeric(14,2) not null,
 line_total numeric(14,2) generated always as(round(quantity*unit_cost,2)) stored,
 "created_at" timestamp with time zone not null default now(),
 "inventory_item_id" uuid
);
create table public.restaurant_inventory_items(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "name" text not null,
 "category" text,
 "unit" text not null default 'pcs'::text,
 "reorder_level" numeric(14,3) not null default 0,
 "notes" text,
 "is_active" boolean not null default true,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now()
);
create table public.restaurant_stock_movements(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "inventory_item_id" uuid not null,
 "movement_type" text not null,
 "quantity" numeric(14,3) not null,
 "unit_cost" numeric(14,2),
 "movement_date" date not null default CURRENT_DATE,
 "expiry_date" date,
 "reference" text,
 "notes" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "purchase_item_id" uuid
);
create table public.restaurant_expenses(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "expense_date" date not null default CURRENT_DATE,
 "category" text not null,
 "title" text not null,
 "amount" numeric(14,2) not null,
 "payment_method" text not null default 'Cash'::text,
 "description" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now(),
 "is_demo" boolean not null default false,
 "bill_path" text
);
create table public.bite_property_expenses(
 "id" uuid not null default gen_random_uuid(),
 "property_id" uuid not null,
 "description" text not null,
 "amount" numeric(14,2) not null,
 "expense_date" date not null,
 "method" text not null,
 "created_by" uuid not null,
 "created_at" timestamp with time zone not null default now()
);
create table public.restaurant_customers(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "full_name" text not null,
 "phone" text,
 "address" text,
 "notes" text,
 "status" text not null default 'Active'::text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now(),
 "phone_normalized" text
);
create table public.restaurant_customer_ledger_entries(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "customer_id" uuid not null,
 "entry_date" date not null default CURRENT_DATE,
 "entry_type" text not null,
 "amount" numeric(14,2) not null,
 "payment_method" text,
 "reference" text,
 "description" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "receipt_request_id" uuid
);
create table public.restaurant_supplier_payments(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "purchase_id" uuid not null,
 "payment_date" date not null,
 "amount" numeric(14,2) not null,
 "method" text not null,
 "reference" text not null default ''::text,
 "request_id" uuid not null,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now()
);
create table public.restaurant_settlements(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "period_start" date not null,
 "period_end" date not null,
 "currency" text not null default 'INR'::text,
 "gross_order_value" numeric(14,2) not null default 0,
 "commission_total" numeric(14,2) not null default 0,
 "provider_fees_actual" numeric(14,2) not null default 0,
 "refunds_actual" numeric(14,2) not null default 0,
 "other_adjustments" numeric(14,2) not null default 0,
 "net_payable" numeric(14,2) not null default 0,
 "amount_paid" numeric(14,2) not null default 0,
 "provider_reference" text,
 "status" text not null default 'draft'::text,
 "created_at" timestamp with time zone not null default now(),
 "created_by" uuid,
 "approved_at" timestamp with time zone,
 "paid_at" timestamp with time zone
);
create table public.restaurant_cashbook_closings(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "close_date" date not null,
 "opening_cash" numeric(14,2) not null default 0,
 "cash_in" numeric(14,2) not null default 0,
 "cash_out" numeric(14,2) not null default 0,
 "expected_cash" numeric(14,2) not null default 0,
 "counted_cash" numeric(14,2) not null,
 "difference" numeric(14,2) not null,
 "notes" text,
 "closed_by" uuid not null default auth.uid(),
 "closed_at" timestamp with time zone not null default now()
);
create table public.bite_property_shift_closings(
 "id" uuid not null default gen_random_uuid(),
 "property_id" uuid not null,
 "shift_date" date not null,
 "opening_cash" numeric(14,2) not null,
 "counted_cash" numeric(14,2) not null,
 "expected_cash" numeric(14,2) not null,
 "difference" numeric(14,2) not null,
 "notes" text not null default ''::text,
 "snapshot" jsonb not null,
 "created_by" uuid not null,
 "created_at" timestamp with time zone not null default now(),
 "locked" boolean not null default false,
 "locked_at" timestamp with time zone,
 "locked_by" uuid,
 "lock_review" jsonb
);
create table public.restaurant_employees(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "employee_code" text,
 "full_name" text not null,
 "phone" text,
 "position" text,
 "joining_date" date not null default CURRENT_DATE,
 "salary_amount" numeric(14,2) not null default 0,
 "salary_period" text not null default 'Monthly'::text,
 "status" text not null default 'Active'::text,
 "notes" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now()
);
create table public.restaurant_employee_attendance(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "employee_id" uuid not null,
 "attendance_date" date not null,
 "status" text not null,
 "check_in" time without time zone,
 "check_out" time without time zone,
 "notes" text,
 "recorded_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now()
);
create table public.restaurant_employee_leaves(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "employee_id" uuid not null,
 "leave_type" text not null,
 "start_date" date not null,
 "end_date" date not null,
 "reason" text,
 "status" text not null default 'Pending'::text,
 "created_by" uuid not null default auth.uid(),
 "approved_by" uuid,
 "approved_at" timestamp with time zone,
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now()
);
create table public.restaurant_employee_payments(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "employee_id" uuid not null,
 "payment_date" date not null default CURRENT_DATE,
 "period_month" date,
 "payment_type" text not null,
 "amount" numeric(14,2) not null,
 "payment_method" text not null,
 "reference" text,
 "notes" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now()
);
create table public.restaurant_employee_salary_closings(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "employee_id" uuid not null,
 "period_month" date not null,
 "approved_gross" numeric(14,2) not null,
 "approved_bonus" numeric(14,2) not null default 0,
 "approved_deduction" numeric(14,2) not null default 0,
 "advance_applied" numeric(14,2) not null default 0,
 "salary_bonus_paid_at_close" numeric(14,2) not null default 0,
 "due_at_close" numeric(14,2) not null,
 "note" text not null default ''::text,
 "request_id" uuid not null,
 "approved_by" uuid not null,
 "approved_at" timestamp with time zone not null default now()
);
create table public.menu_items(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "category_id" uuid,
 "name" text not null,
 "description" text,
 "price" numeric(12,2) not null,
 "image_url" text,
 "is_vegetarian" boolean not null default false,
 "is_available" boolean not null default true,
 "sort_order" integer not null default 0,
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now(),
 "is_kids_choice" boolean not null default false,
 "dietary_type" text
);
create table public.menu_categories(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "name" text not null,
 "sort_order" integer not null default 0,
 "is_active" boolean not null default true,
 "created_at" timestamp with time zone not null default now()
);
create table public.orders(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "order_code" text not null,
 "channel" text not null default 'Own Platform'::text,
 "amount" numeric(12,2) not null,
 "status" text not null default 'Received'::text,
 "platform_reported" numeric(12,2),
 "bank_payout" numeric(12,2),
 "order_date" timestamp with time zone not null default now(),
 "created_by" uuid not null,
 "created_at" timestamp with time zone not null default now(),
 "status_note" text,
 "customer_name" text,
 "customer_phone" text,
 "customer_id" uuid,
 "delivery_type" text not null default 'delivery'::text,
 "delivery_address_snapshot" jsonb,
 "customer_note" text,
 "restaurant_customer_id" uuid,
 "table_id" uuid,
 "waived_off_amount" numeric(14,2) not null default 0,
 "is_demo" boolean not null default false,
 "scheduled_for" timestamp with time zone
);
create table public.order_items(
 "id" uuid not null default gen_random_uuid(),
 "order_id" uuid not null,
 "item_name" text not null,
 "quantity" numeric(10,2) not null,
 "unit_price" numeric(12,2) not null,
 "line_total" numeric(14,2),
 "created_at" timestamp with time zone not null default now(),
 "menu_item_id" uuid,
 "option_choices_snapshot" jsonb not null default '[]'::jsonb,
 "base_unit_price_snapshot" numeric(12,2),
 "option_unit_total_snapshot" numeric(12,2) not null default 0,
 "cart_line_key_snapshot" text,
 "cooking_request_snapshot" text,
 "base_unit_price" numeric(12,2),
 "option_unit_total" numeric(12,2),
 "selected_options_snapshot" jsonb not null default '[]'::jsonb,
 "variant_line_key" text,
 "cooking_request" text
);
create table public.order_financials(
 "id" uuid not null default gen_random_uuid(),
 "order_id" uuid not null,
 "restaurant_id" uuid not null,
 "channel" text not null,
 "currency" text not null default 'INR'::text,
 "food_subtotal" numeric(14,2) not null,
 "restaurant_discount" numeric(14,2) not null default 0,
 "platform_discount" numeric(14,2) not null default 0,
 "commissionable_food_value" numeric(14,2) not null,
 "commission_rate" numeric(5,2) not null,
 "commission_amount" numeric(14,2) not null,
 "tax_amount" numeric(14,2) not null default 0,
 "delivery_fee" numeric(14,2) not null default 0,
 "tip_amount" numeric(14,2) not null default 0,
 "customer_payable_amount" numeric(14,2) not null,
 "payment_status" text not null default 'unpaid'::text,
 "provider_fee_actual" numeric(14,2),
 "refund_amount_actual" numeric(14,2) not null default 0,
 "settlement_status" text not null default 'not_ready'::text,
 "created_at" timestamp with time zone not null default now(),
 "created_by" uuid,
 "is_demo" boolean not null default false,
 "coupon_code" text
);
create table public.restaurant_order_payments(
 "id" uuid not null default gen_random_uuid(),
 "order_id" uuid not null,
 "restaurant_id" uuid not null,
 "amount" numeric(14,2) not null,
 "payment_method" text not null,
 "payment_date" date not null default CURRENT_DATE,
 "reference" text,
 "notes" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now()
);
create table public.restaurant_order_refunds(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "order_id" uuid not null,
 "refund_date" date not null default CURRENT_DATE,
 "cancelled_sale_amount" numeric(14,2) not null default 0,
 "refund_amount" numeric(14,2) not null default 0,
 "payment_method" text,
 "reason" text not null,
 "reference" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now()
);
create table public.restaurant_cashbook_manual_entries(
 "id" uuid not null default gen_random_uuid(),
 "restaurant_id" uuid not null,
 "entry_date" date not null default CURRENT_DATE,
 "direction" text not null,
 "category" text not null,
 "amount" numeric(14,2) not null,
 "payment_method" text not null,
 "description" text,
 "created_by" uuid not null default auth.uid(),
 "created_at" timestamp with time zone not null default now(),
 "updated_at" timestamp with time zone not null default now()
);
create table public.bite_folio_entries(
 "id" uuid not null default gen_random_uuid(),
 "property_id" uuid not null,
 "folio_id" uuid not null,
 "kind" text not null,
 "category" text not null,
 "description" text not null,
 "amount" numeric(14,2) not null,
 "tax_amount" numeric(14,2) not null default 0,
 "status" text not null default 'confirmed'::text,
 "method" text,
 "reference" text not null default ''::text,
 "source_order_id" uuid,
 "reversal_of" uuid,
 "created_by" uuid not null,
 "created_at" timestamp with time zone not null default now(),
 "service_from" date,
 "service_to" date,
 "unit_rate" numeric(14,2),
 "policy_tag" text,
 "tax_rate" numeric(6,3),
 "account_note" text not null default ''::text
);
create table public.bite_folios(
 "id" uuid not null default gen_random_uuid(),
 "property_id" uuid not null,
 "stay_id" uuid not null,
 "status" text not null default 'open'::text,
 "invoice_number" text,
 "invoice_snapshot" jsonb,
 "settled_at" timestamp with time zone,
 "payer_split" jsonb,
 "checkout_policy" jsonb,
 "bill_tax_profile" jsonb
);
create table public.bite_daily_book_entries(
 "id" uuid not null default gen_random_uuid(),
 "property_id" uuid not null,
 "entry_date" date not null,
 "kind" text not null,
 "category" text not null,
 "description" text not null,
 "amount" numeric(14,2) not null,
 "method" text not null,
 "account_note" text not null default ''::text,
 "staff_name" text not null default ''::text,
 "created_by" uuid not null,
 "created_at" timestamp with time zone not null default now()
);
create table public.bite_operation_audit(
 "id" uuid not null default gen_random_uuid(),
 "actor_id" uuid,
 "action" text not null,
 "entity_id" uuid,
 "detail" jsonb not null default '{}'::jsonb,
 "created_at" timestamp with time zone not null default now()
);
alter table public.bite_daily_book_entries add constraint bite_daily_book_entries_account_note_check CHECK ((length(account_note) <= 80));
alter table public.bite_daily_book_entries add constraint bite_daily_book_entries_amount_check CHECK ((amount > (0)::numeric));
alter table public.bite_daily_book_entries add constraint bite_daily_book_entries_category_check CHECK (((length(category) >= 1) AND (length(category) <= 80)));
alter table public.bite_daily_book_entries add constraint bite_daily_book_entries_description_check CHECK (((length(description) >= 1) AND (length(description) <= 250)));
alter table public.bite_daily_book_entries add constraint bite_daily_book_entries_kind_check CHECK ((kind = ANY (ARRAY['income'::text, 'expense'::text, 'staff_advance'::text, 'salary_expense'::text, 'salary_payment'::text, 'opening'::text, 'transfer_in'::text, 'transfer_out'::text])));
alter table public.bite_daily_book_entries add constraint bite_daily_book_entries_method_check CHECK ((method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Non-cash'::text])));
alter table public.bite_daily_book_entries add constraint bite_daily_book_entries_pkey PRIMARY KEY (id);
alter table public.bite_daily_book_entries add constraint bite_daily_book_entries_staff_name_check CHECK ((length(staff_name) <= 120));
alter table public.bite_folio_entries add constraint bite_folio_entries_account_note_check CHECK ((length(account_note) <= 80));
alter table public.bite_folio_entries add constraint bite_folio_entries_amount_check CHECK (((amount > (0)::numeric) AND (amount <= 999999999999.99)));
alter table public.bite_folio_entries add constraint bite_folio_entries_category_check CHECK ((category = ANY (ARRAY['room'::text, 'incidental'::text, 'food'::text, 'payment'::text, 'deposit'::text])));
alter table public.bite_folio_entries add constraint bite_folio_entries_description_check CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 250)));
alter table public.bite_folio_entries add constraint bite_folio_entries_kind_check CHECK ((kind = ANY (ARRAY['charge'::text, 'discount'::text, 'reversal'::text, 'payment'::text, 'advance'::text, 'refund'::text, 'deposit_hold'::text, 'deposit_return'::text, 'deposit_apply'::text])));
alter table public.bite_folio_entries add constraint bite_folio_entries_method_check CHECK ((method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])));
alter table public.bite_folio_entries add constraint bite_folio_entries_pkey PRIMARY KEY (id);
alter table public.bite_folio_entries add constraint bite_folio_entries_reference_check CHECK ((length(reference) <= 100));
alter table public.bite_folio_entries add constraint bite_folio_entries_reversal_of_key UNIQUE (reversal_of);
alter table public.bite_folio_entries add constraint bite_folio_entries_source_order_id_key UNIQUE (source_order_id);
alter table public.bite_folio_entries add constraint bite_folio_entries_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'void'::text])));
alter table public.bite_folio_entries add constraint bite_folio_entries_tax_amount_check CHECK (((tax_amount >= (0)::numeric) AND (tax_amount <= 999999999999.99)));
alter table public.bite_folio_entries add constraint bite_folio_entries_tax_rate_check CHECK (((tax_rate >= (0)::numeric) AND (tax_rate <= (100)::numeric)));
alter table public.bite_folio_entries add constraint bite_room_allocation_valid CHECK ((((service_from IS NULL) AND (service_to IS NULL) AND (unit_rate IS NULL)) OR ((service_from IS NOT NULL) AND (service_to IS NOT NULL) AND (unit_rate IS NOT NULL) AND (category = 'room'::text) AND (service_to > service_from) AND ((unit_rate >= (0)::numeric) AND (unit_rate <= 999999999999.99)))));
alter table public.bite_folios add constraint bite_folios_invoice_number_key UNIQUE (invoice_number);
alter table public.bite_folios add constraint bite_folios_pkey PRIMARY KEY (id);
alter table public.bite_folios add constraint bite_folios_property_id_id_key UNIQUE (property_id, id);
alter table public.bite_folios add constraint bite_folios_status_check CHECK ((status = ANY (ARRAY['open'::text, 'settled'::text])));
alter table public.bite_folios add constraint bite_folios_stay_id_key UNIQUE (stay_id);
alter table public.bite_operation_audit add constraint bite_operation_audit_pkey PRIMARY KEY (id);
alter table public.bite_properties add constraint bite_properties_business_type_check CHECK ((business_type = ANY (ARRAY['restaurant'::text, 'hotel'::text, 'hybrid'::text])));
alter table public.bite_properties add constraint bite_properties_name_check CHECK (((length(TRIM(BOTH FROM name)) >= 1) AND (length(TRIM(BOTH FROM name)) <= 120)));
alter table public.bite_properties add constraint bite_properties_origin_restaurant_id_key UNIQUE (origin_restaurant_id);
alter table public.bite_properties add constraint bite_properties_pkey PRIMARY KEY (id);
alter table public.bite_properties add constraint bite_properties_timezone_check CHECK ((timezone = 'Asia/Kolkata'::text));
alter table public.bite_property_expenses add constraint bite_property_expenses_amount_check CHECK (((amount > (0)::numeric) AND (amount <= 999999999999.99)));
alter table public.bite_property_expenses add constraint bite_property_expenses_description_check CHECK (((length(TRIM(BOTH FROM description)) >= 1) AND (length(TRIM(BOTH FROM description)) <= 250)));
alter table public.bite_property_expenses add constraint bite_property_expenses_method_check CHECK ((method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])));
alter table public.bite_property_expenses add constraint bite_property_expenses_pkey PRIMARY KEY (id);
alter table public.bite_property_members add constraint bite_property_members_pkey PRIMARY KEY (property_id, user_id);
alter table public.bite_property_members add constraint bite_property_members_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'manager'::text, 'receptionist'::text, 'cashier'::text, 'housekeeping'::text, 'accountant'::text])));
alter table public.bite_property_outlets add constraint bite_property_outlets_pkey PRIMARY KEY (property_id, restaurant_id);
alter table public.bite_property_outlets add constraint bite_property_outlets_restaurant_id_key UNIQUE (restaurant_id);
alter table public.bite_property_shift_closings add constraint bite_property_shift_closings_counted_cash_check CHECK ((counted_cash >= (0)::numeric));
alter table public.bite_property_shift_closings add constraint bite_property_shift_closings_opening_cash_check CHECK ((opening_cash >= (0)::numeric));
alter table public.bite_property_shift_closings add constraint bite_property_shift_closings_pkey PRIMARY KEY (id);
alter table public.bite_property_shift_closings add constraint bite_property_shift_closings_property_id_shift_date_key UNIQUE (property_id, shift_date);
alter table public.bite_property_staff_permissions add constraint bite_property_staff_permissions_pkey PRIMARY KEY (property_id, user_id);
alter table public.menu_categories add constraint menu_categories_name_check CHECK ((length(btrim(name)) > 0));
alter table public.menu_categories add constraint menu_categories_pkey PRIMARY KEY (id);
alter table public.menu_categories add constraint menu_categories_restaurant_id_name_key UNIQUE (restaurant_id, name);
alter table public.menu_items add constraint bite_menu_dietary_consistency CHECK (((dietary_type IS NULL) OR ((dietary_type = 'veg'::text) AND (is_vegetarian = true)) OR ((dietary_type = ANY (ARRAY['egg'::text, 'nonveg'::text])) AND (is_vegetarian = false))));
alter table public.menu_items add constraint bite_menu_price_finite CHECK (((price)::text <> ALL (ARRAY['NaN'::text, 'Infinity'::text, '-Infinity'::text])));
alter table public.menu_items add constraint menu_items_name_check CHECK ((length(btrim(name)) > 0));
alter table public.menu_items add constraint menu_items_pkey PRIMARY KEY (id);
alter table public.menu_items add constraint menu_items_price_check CHECK ((price >= (0)::numeric));
alter table public.menu_items add constraint menu_items_restaurant_id_id_unique UNIQUE (restaurant_id, id);
alter table public.order_financials add constraint order_financials_commission_amount_check CHECK ((commission_amount >= (0)::numeric));
alter table public.order_financials add constraint order_financials_commission_rate_check CHECK (((commission_rate >= (0)::numeric) AND (commission_rate <= (100)::numeric)));
alter table public.order_financials add constraint order_financials_commission_within_base CHECK ((commission_amount <= commissionable_food_value));
alter table public.order_financials add constraint order_financials_commissionable_food_value_check CHECK ((commissionable_food_value >= (0)::numeric));
alter table public.order_financials add constraint order_financials_currency_check CHECK ((currency = 'INR'::text));
alter table public.order_financials add constraint order_financials_customer_payable_amount_check CHECK ((customer_payable_amount >= (0)::numeric));
alter table public.order_financials add constraint order_financials_delivery_fee_check CHECK ((delivery_fee >= (0)::numeric));
alter table public.order_financials add constraint order_financials_discount_within_subtotal CHECK (((restaurant_discount + platform_discount) <= food_subtotal));
alter table public.order_financials add constraint order_financials_food_subtotal_check CHECK ((food_subtotal >= (0)::numeric));
alter table public.order_financials add constraint order_financials_order_id_key UNIQUE (order_id);
alter table public.order_financials add constraint order_financials_payment_status_check CHECK ((payment_status = ANY (ARRAY['unpaid'::text, 'pending'::text, 'paid'::text, 'partially_refunded'::text, 'refunded'::text, 'failed'::text])));
alter table public.order_financials add constraint order_financials_pkey PRIMARY KEY (id);
alter table public.order_financials add constraint order_financials_platform_discount_check CHECK ((platform_discount >= (0)::numeric));
alter table public.order_financials add constraint order_financials_provider_fee_actual_check CHECK (((provider_fee_actual IS NULL) OR (provider_fee_actual >= (0)::numeric)));
alter table public.order_financials add constraint order_financials_refund_amount_actual_check CHECK ((refund_amount_actual >= (0)::numeric));
alter table public.order_financials add constraint order_financials_restaurant_discount_check CHECK ((restaurant_discount >= (0)::numeric));
alter table public.order_financials add constraint order_financials_settlement_status_check CHECK ((settlement_status = ANY (ARRAY['not_ready'::text, 'unsettled'::text, 'included'::text, 'partially_settled'::text, 'settled'::text, 'on_hold'::text])));
alter table public.order_financials add constraint order_financials_tax_amount_check CHECK ((tax_amount >= (0)::numeric));
alter table public.order_financials add constraint order_financials_tip_amount_check CHECK ((tip_amount >= (0)::numeric));
alter table public.order_items add constraint order_items_base_price_nonnegative CHECK (((base_unit_price_snapshot IS NULL) OR (base_unit_price_snapshot >= (0)::numeric)));
alter table public.order_items add constraint order_items_base_unit_price_range CHECK (((base_unit_price IS NULL) OR ((base_unit_price >= (0)::numeric) AND (base_unit_price <= (1000000)::numeric))));
alter table public.order_items add constraint order_items_cooking_request_length CHECK (((cooking_request_snapshot IS NULL) OR (length(cooking_request_snapshot) <= 100)));
alter table public.order_items add constraint order_items_cooking_request_limit CHECK (((cooking_request IS NULL) OR (length(cooking_request) <= 100)));
alter table public.order_items add constraint order_items_item_name_check CHECK ((length(btrim(item_name)) > 0));
alter table public.order_items add constraint order_items_line_key_length CHECK (((cart_line_key_snapshot IS NULL) OR ((length(cart_line_key_snapshot) >= 1) AND (length(cart_line_key_snapshot) <= 1024))));
alter table public.order_items add constraint order_items_option_snapshot_is_array CHECK ((jsonb_typeof(option_choices_snapshot) = 'array'::text));
alter table public.order_items add constraint order_items_option_total_nonnegative CHECK ((option_unit_total_snapshot >= (0)::numeric));
alter table public.order_items add constraint order_items_option_total_range CHECK (((option_unit_total IS NULL) OR ((option_unit_total >= (0)::numeric) AND (option_unit_total <= (1000000)::numeric))));
alter table public.order_items add constraint order_items_pkey PRIMARY KEY (id);
alter table public.order_items add constraint order_items_quantity_check CHECK ((quantity > (0)::numeric));
alter table public.order_items add constraint order_items_selected_options_array CHECK ((jsonb_typeof(selected_options_snapshot) = 'array'::text));
alter table public.order_items add constraint order_items_unit_price_check CHECK ((unit_price >= (0)::numeric));
alter table public.order_items add constraint order_items_v3_priced_snapshot_consistent CHECK (((option_choices_snapshot = '[]'::jsonb) OR ((base_unit_price_snapshot IS NOT NULL) AND (cart_line_key_snapshot IS NOT NULL) AND (unit_price = round((base_unit_price_snapshot + option_unit_total_snapshot), 2)))));
alter table public.order_items add constraint order_items_variant_line_key_limit CHECK (((variant_line_key IS NULL) OR (length(variant_line_key) <= 900)));
alter table public.orders add constraint orders_amount_check CHECK ((amount >= (0)::numeric));
alter table public.orders add constraint orders_delivery_type_check CHECK ((delivery_type = ANY (ARRAY['delivery'::text, 'pickup'::text])));
alter table public.orders add constraint orders_pkey PRIMARY KEY (id);
alter table public.orders add constraint orders_restaurant_id_order_code_key UNIQUE (restaurant_id, order_code);
alter table public.orders add constraint orders_status_allowed_check CHECK ((status = ANY (ARRAY['Received'::text, 'Accepted'::text, 'Preparing'::text, 'Ready'::text, 'Handed Over'::text, 'Completed'::text, 'Rejected'::text, 'Cancelled'::text])));
alter table public.restaurant_cashbook_closings add constraint restaurant_cashbook_closings_cash_in_check CHECK ((cash_in >= (0)::numeric));
alter table public.restaurant_cashbook_closings add constraint restaurant_cashbook_closings_cash_out_check CHECK ((cash_out >= (0)::numeric));
alter table public.restaurant_cashbook_closings add constraint restaurant_cashbook_closings_counted_cash_check CHECK ((counted_cash >= (0)::numeric));
alter table public.restaurant_cashbook_closings add constraint restaurant_cashbook_closings_opening_cash_check CHECK ((opening_cash >= (0)::numeric));
alter table public.restaurant_cashbook_closings add constraint restaurant_cashbook_closings_pkey PRIMARY KEY (id);
alter table public.restaurant_cashbook_closings add constraint restaurant_cashbook_closings_restaurant_id_close_date_key UNIQUE (restaurant_id, close_date);
alter table public.restaurant_cashbook_manual_entries add constraint restaurant_cashbook_manual_entries_amount_check CHECK ((amount > (0)::numeric));
alter table public.restaurant_cashbook_manual_entries add constraint restaurant_cashbook_manual_entries_category_check CHECK (((length(btrim(category)) >= 1) AND (length(btrim(category)) <= 80)));
alter table public.restaurant_cashbook_manual_entries add constraint restaurant_cashbook_manual_entries_direction_check CHECK ((direction = ANY (ARRAY['in'::text, 'out'::text])));
alter table public.restaurant_cashbook_manual_entries add constraint restaurant_cashbook_manual_entries_payment_method_check CHECK ((payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])));
alter table public.restaurant_cashbook_manual_entries add constraint restaurant_cashbook_manual_entries_pkey PRIMARY KEY (id);
alter table public.restaurant_customer_ledger_entries add constraint restaurant_customer_ledger_entries_amount_check CHECK ((amount > (0)::numeric));
alter table public.restaurant_customer_ledger_entries add constraint restaurant_customer_ledger_entries_check CHECK ((((entry_type = 'debit'::text) AND ((payment_method IS NULL) OR (payment_method = ''::text))) OR ((entry_type = 'credit'::text) AND (payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])))));
alter table public.restaurant_customer_ledger_entries add constraint restaurant_customer_ledger_entries_entry_type_check CHECK ((entry_type = ANY (ARRAY['debit'::text, 'credit'::text])));
alter table public.restaurant_customer_ledger_entries add constraint restaurant_customer_ledger_entries_pkey PRIMARY KEY (id);
alter table public.restaurant_customers add constraint restaurant_customers_full_name_check CHECK (((length(btrim(full_name)) >= 2) AND (length(btrim(full_name)) <= 120)));
alter table public.restaurant_customers add constraint restaurant_customers_pkey PRIMARY KEY (id);
alter table public.restaurant_customers add constraint restaurant_customers_status_check CHECK ((status = ANY (ARRAY['Active'::text, 'Inactive'::text])));
alter table public.restaurant_employee_attendance add constraint restaurant_employee_attendance_check CHECK (((check_in IS NULL) OR (check_out IS NULL) OR (check_out >= check_in)));
alter table public.restaurant_employee_attendance add constraint restaurant_employee_attendance_employee_id_attendance_date_key UNIQUE (employee_id, attendance_date);
alter table public.restaurant_employee_attendance add constraint restaurant_employee_attendance_pkey PRIMARY KEY (id);
alter table public.restaurant_employee_attendance add constraint restaurant_employee_attendance_status_check CHECK ((status = ANY (ARRAY['Present'::text, 'Absent'::text, 'Half Day'::text, 'Leave'::text, 'Holiday'::text])));
alter table public.restaurant_employee_leaves add constraint restaurant_employee_leaves_check CHECK ((end_date >= start_date));
alter table public.restaurant_employee_leaves add constraint restaurant_employee_leaves_leave_type_check CHECK ((leave_type = ANY (ARRAY['Casual'::text, 'Sick'::text, 'Unpaid'::text, 'Other'::text])));
alter table public.restaurant_employee_leaves add constraint restaurant_employee_leaves_pkey PRIMARY KEY (id);
alter table public.restaurant_employee_leaves add constraint restaurant_employee_leaves_status_check CHECK ((status = ANY (ARRAY['Pending'::text, 'Approved'::text, 'Rejected'::text])));
alter table public.restaurant_employee_payments add constraint restaurant_employee_payments_amount_check CHECK ((amount > (0)::numeric));
alter table public.restaurant_employee_payments add constraint restaurant_employee_payments_payment_method_check CHECK ((payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])));
alter table public.restaurant_employee_payments add constraint restaurant_employee_payments_payment_type_check CHECK ((payment_type = ANY (ARRAY['Salary'::text, 'Advance'::text, 'Bonus'::text, 'Deduction'::text])));
alter table public.restaurant_employee_payments add constraint restaurant_employee_payments_pkey PRIMARY KEY (id);
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_cl_restaurant_id_employee_id_per_key UNIQUE (restaurant_id, employee_id, period_month);
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_clo_salary_bonus_paid_at_close_check CHECK ((salary_bonus_paid_at_close >= (0)::numeric));
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_closings_advance_applied_check CHECK ((advance_applied >= (0)::numeric));
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_closings_approved_bonus_check CHECK ((approved_bonus >= (0)::numeric));
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_closings_approved_deduction_check CHECK ((approved_deduction >= (0)::numeric));
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_closings_approved_gross_check CHECK ((approved_gross >= (0)::numeric));
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_closings_due_at_close_check CHECK ((due_at_close >= (0)::numeric));
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_closings_note_check CHECK ((length(note) <= 500));
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_closings_period_month_check CHECK ((period_month = (date_trunc('month'::text, (period_month)::timestamp with time zone))::date));
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_closings_pkey PRIMARY KEY (id);
alter table public.restaurant_employee_salary_closings add constraint restaurant_employee_salary_closings_request_id_key UNIQUE (request_id);
alter table public.restaurant_employee_salary_closings add constraint salary_close_entitlement_check CHECK ((((approved_deduction + advance_applied) + salary_bonus_paid_at_close) <= (approved_gross + approved_bonus)));
alter table public.restaurant_employees add constraint restaurant_employees_full_name_check CHECK (((length(btrim(full_name)) >= 2) AND (length(btrim(full_name)) <= 120)));
alter table public.restaurant_employees add constraint restaurant_employees_pkey PRIMARY KEY (id);
alter table public.restaurant_employees add constraint restaurant_employees_salary_amount_check CHECK ((salary_amount >= (0)::numeric));
alter table public.restaurant_employees add constraint restaurant_employees_salary_period_check CHECK ((salary_period = ANY (ARRAY['Monthly'::text, 'Daily'::text, 'Hourly'::text])));
alter table public.restaurant_employees add constraint restaurant_employees_status_check CHECK ((status = ANY (ARRAY['Active'::text, 'Inactive'::text])));
alter table public.restaurant_expenses add constraint bite_expense_bill_tenant_path CHECK (((bill_path IS NULL) OR (bill_path ~~ ((restaurant_id)::text || '/%'::text))));
alter table public.restaurant_expenses add constraint restaurant_expenses_amount_check CHECK ((amount > (0)::numeric));
alter table public.restaurant_expenses add constraint restaurant_expenses_category_nonempty CHECK ((length(btrim(category)) > 0));
alter table public.restaurant_expenses add constraint restaurant_expenses_payment_method_check CHECK ((payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])));
alter table public.restaurant_expenses add constraint restaurant_expenses_pkey PRIMARY KEY (id);
alter table public.restaurant_expenses add constraint restaurant_expenses_title_nonempty CHECK ((length(btrim(title)) > 0));
alter table public.restaurant_inventory_items add constraint restaurant_inventory_items_name_check CHECK (((length(btrim(name)) >= 1) AND (length(btrim(name)) <= 160)));
alter table public.restaurant_inventory_items add constraint restaurant_inventory_items_pkey PRIMARY KEY (id);
alter table public.restaurant_inventory_items add constraint restaurant_inventory_items_reorder_level_check CHECK ((reorder_level >= (0)::numeric));
alter table public.restaurant_inventory_items add constraint restaurant_inventory_items_unit_check CHECK (((length(btrim(unit)) >= 1) AND (length(btrim(unit)) <= 24)));
alter table public.restaurant_members add constraint restaurant_members_pkey PRIMARY KEY (restaurant_id, user_id);
alter table public.restaurant_members add constraint restaurant_members_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'manager'::text, 'staff'::text])));
alter table public.restaurant_order_payments add constraint restaurant_order_payments_amount_check CHECK ((amount > (0)::numeric));
alter table public.restaurant_order_payments add constraint restaurant_order_payments_payment_method_check CHECK ((payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])));
alter table public.restaurant_order_payments add constraint restaurant_order_payments_pkey PRIMARY KEY (id);
alter table public.restaurant_order_refunds add constraint restaurant_order_refunds_cancelled_sale_amount_check CHECK ((cancelled_sale_amount >= (0)::numeric));
alter table public.restaurant_order_refunds add constraint restaurant_order_refunds_method CHECK ((((refund_amount = (0)::numeric) AND (payment_method IS NULL)) OR ((refund_amount > (0)::numeric) AND (payment_method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])))));
alter table public.restaurant_order_refunds add constraint restaurant_order_refunds_nonzero CHECK (((cancelled_sale_amount > (0)::numeric) OR (refund_amount > (0)::numeric)));
alter table public.restaurant_order_refunds add constraint restaurant_order_refunds_pkey PRIMARY KEY (id);
alter table public.restaurant_order_refunds add constraint restaurant_order_refunds_reason CHECK (((length(btrim(reason)) >= 2) AND (length(btrim(reason)) <= 500)));
alter table public.restaurant_order_refunds add constraint restaurant_order_refunds_refund_amount_check CHECK ((refund_amount >= (0)::numeric));
alter table public.restaurant_purchase_items add constraint restaurant_purchase_items_item_name_check CHECK (((length(btrim(item_name)) >= 1) AND (length(btrim(item_name)) <= 160)));
alter table public.restaurant_purchase_items add constraint restaurant_purchase_items_pkey PRIMARY KEY (id);
alter table public.restaurant_purchase_items add constraint restaurant_purchase_items_quantity_check CHECK ((quantity > (0)::numeric));
alter table public.restaurant_purchase_items add constraint restaurant_purchase_items_unit_check CHECK (((length(btrim(unit)) >= 1) AND (length(btrim(unit)) <= 24)));
alter table public.restaurant_purchase_items add constraint restaurant_purchase_items_unit_cost_check CHECK ((unit_cost >= (0)::numeric));
alter table public.restaurant_purchases add constraint restaurant_purchases_check CHECK (((paid_amount >= (0)::numeric) AND (paid_amount <= total_amount)));
alter table public.restaurant_purchases add constraint restaurant_purchases_check1 CHECK (((supplier_id IS NOT NULL) OR (length(btrim(COALESCE(supplier_name_snapshot, ''::text))) > 0)));
alter table public.restaurant_purchases add constraint restaurant_purchases_payment_method_check CHECK ((payment_method = ANY (ARRAY['Unpaid'::text, 'Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text, 'Other'::text])));
alter table public.restaurant_purchases add constraint restaurant_purchases_pkey PRIMARY KEY (id);
alter table public.restaurant_purchases add constraint restaurant_purchases_total_amount_check CHECK ((total_amount >= (0)::numeric));
alter table public.restaurant_settlements add constraint restaurant_settlements_amount_paid_check CHECK ((amount_paid >= (0)::numeric));
alter table public.restaurant_settlements add constraint restaurant_settlements_check CHECK ((period_end >= period_start));
alter table public.restaurant_settlements add constraint restaurant_settlements_check1 CHECK ((amount_paid <= GREATEST(net_payable, (0)::numeric)));
alter table public.restaurant_settlements add constraint restaurant_settlements_commission_total_check CHECK ((commission_total >= (0)::numeric));
alter table public.restaurant_settlements add constraint restaurant_settlements_currency_check CHECK ((currency = 'INR'::text));
alter table public.restaurant_settlements add constraint restaurant_settlements_gross_order_value_check CHECK ((gross_order_value >= (0)::numeric));
alter table public.restaurant_settlements add constraint restaurant_settlements_pkey PRIMARY KEY (id);
alter table public.restaurant_settlements add constraint restaurant_settlements_provider_fees_actual_check CHECK ((provider_fees_actual >= (0)::numeric));
alter table public.restaurant_settlements add constraint restaurant_settlements_refunds_actual_check CHECK ((refunds_actual >= (0)::numeric));
alter table public.restaurant_settlements add constraint restaurant_settlements_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'pending'::text, 'processing'::text, 'paid'::text, 'failed'::text, 'on_hold'::text])));
alter table public.restaurant_stock_movements add constraint restaurant_stock_movements_movement_type_check CHECK ((movement_type = ANY (ARRAY['opening'::text, 'purchase'::text, 'adjustment_in'::text, 'adjustment_out'::text, 'wastage'::text])));
alter table public.restaurant_stock_movements add constraint restaurant_stock_movements_pkey PRIMARY KEY (id);
alter table public.restaurant_stock_movements add constraint restaurant_stock_movements_quantity_check CHECK ((quantity > (0)::numeric));
alter table public.restaurant_stock_movements add constraint restaurant_stock_movements_unit_cost_check CHECK (((unit_cost IS NULL) OR (unit_cost >= (0)::numeric)));
alter table public.restaurant_supplier_payments add constraint restaurant_supplier_payments_amount_check CHECK (((amount > (0)::numeric) AND (amount = round(amount, 2))));
alter table public.restaurant_supplier_payments add constraint restaurant_supplier_payments_method_check CHECK ((method = ANY (ARRAY['Cash'::text, 'UPI'::text, 'Card'::text, 'Bank Transfer'::text])));
alter table public.restaurant_supplier_payments add constraint restaurant_supplier_payments_pkey PRIMARY KEY (id);
alter table public.restaurant_supplier_payments add constraint restaurant_supplier_payments_reference_check CHECK ((length(reference) <= 100));
alter table public.restaurant_supplier_payments add constraint restaurant_supplier_payments_request_id_key UNIQUE (request_id);
alter table public.restaurant_suppliers add constraint restaurant_suppliers_name_check CHECK (((length(btrim(name)) >= 2) AND (length(btrim(name)) <= 120)));
alter table public.restaurant_suppliers add constraint restaurant_suppliers_pkey PRIMARY KEY (id);
alter table public.restaurants add constraint bite_scheduled_horizon_range CHECK (((scheduled_horizon_days >= 1) AND (scheduled_horizon_days <= 7)));
alter table public.restaurants add constraint bite_scheduled_lead_range CHECK (((scheduled_lead_minutes >= 30) AND (scheduled_lead_minutes <= 480)));
alter table public.restaurants add constraint restaurant_cover_path_scoped CHECK (((cover_image_path IS NULL) OR (cover_image_path ~ (('^'::text || (id)::text) || '/covers/[a-z0-9-]+\.webp$'::text))));
alter table public.restaurants add constraint restaurants_default_delivery_fee_check CHECK ((default_delivery_fee >= (0)::numeric));
alter table public.restaurants add constraint restaurants_estimated_prep_minutes_check CHECK (((estimated_prep_minutes >= 5) AND (estimated_prep_minutes <= 240)));
alter table public.restaurants add constraint restaurants_free_delivery_above_range CHECK (((free_delivery_above IS NULL) OR ((free_delivery_above >= (1)::numeric) AND (free_delivery_above <= (100000)::numeric))));
alter table public.restaurants add constraint restaurants_minimum_order_amount_check CHECK ((minimum_order_amount >= (0)::numeric));
alter table public.restaurants add constraint restaurants_onboarding_status_check CHECK ((onboarding_status = ANY (ARRAY['pending'::text, 'approved'::text, 'rejected'::text, 'suspended'::text])));
alter table public.restaurants add constraint restaurants_pkey PRIMARY KEY (id);
alter table public.restaurants add constraint restaurants_platform_commission_rate_check CHECK (((platform_commission_rate IS NULL) OR ((platform_commission_rate >= (0)::numeric) AND (platform_commission_rate <= (100)::numeric))));
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text,owner_id text);alter table storage.objects enable row level security;
grant usage on schema public,auth,private,storage to authenticated;grant execute on function auth.uid()to authenticated;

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
$function$
;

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
                                                                            $function$
;

CREATE OR REPLACE FUNCTION private.bite_property_role(p_property uuid)
 RETURNS text
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select m.role from public.bite_property_members m
 where m.property_id=p_property and m.user_id=(select auth.uid()) and m.active
 and not public.is_platform_admin()
$function$
;

CREATE OR REPLACE FUNCTION private.bite_staff_defaults(p_role text)
 RETURNS text[]
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select case when p_role in('manager','receptionist') then array['hotel_rooms','guest_register','reservations','folios','hotel_incidentals','guest_entry','reservation_entry','checkin']
 when p_role='cashier' then array['restaurant_pos','restaurant_menu','dine_in','takeaway','pos_entry','payment_entry']
 when p_role='housekeeping' then array['hotel_rooms','housekeeping','housekeeping_work']
 when p_role='accountant' then array['reporting','folios','expenses'] else '{}'::text[] end
$function$
;

CREATE OR REPLACE FUNCTION private.bite_staff_permissions(p_property uuid)
 RETURNS text[]
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select coalesce(s.permissions,private.bite_staff_defaults(m.role)) from public.bite_property_members m
 left join public.bite_property_staff_permissions s using(property_id,user_id)
 where m.property_id=p_property and m.user_id=(select auth.uid()) and m.active and not public.is_platform_admin()),'{}'::text[])
$function$
;

CREATE OR REPLACE FUNCTION private.bite_staff_can(p_property uuid, p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select auth.uid() is not null and coalesce(private.bite_property_role(p_property)='owner' or
 (private.bite_property_role(p_property) is not null and p_permission=any(private.bite_staff_permissions(p_property))),false)
$function$
;

CREATE OR REPLACE FUNCTION private.bite_can(p_property uuid, p_capability text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce((select case when p_capability='manage_modules' then private.bite_property_role(p_property)='owner'
 when p_capability='membership' then private.bite_property_role(p_property) is not null
 else p_capability=any(p.capabilities) and private.bite_staff_can(p_property,p_capability) end
 from public.bite_properties p where p.id=p_property),false)
$function$
;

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
end $function$
;

CREATE OR REPLACE FUNCTION public.record_purchase_item_stock_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare p_date date; p_invoice text; p_supplier text; p_creator uuid;
begin
 if new.inventory_item_id is null then return new; end if;
 select p.purchase_date,p.invoice_number,p.created_by,
        coalesce(s.name,p.supplier_name_snapshot,'Supplier not specified')
 into p_date,p_invoice,p_creator,p_supplier
 from public.restaurant_purchases p
 left join public.restaurant_suppliers s on s.id=p.supplier_id
 where p.id=new.purchase_id and p.restaurant_id=new.restaurant_id;
 if p_date is null then raise exception 'Purchase header not found for stock posting'; end if;
 insert into public.restaurant_stock_movements(
  restaurant_id,inventory_item_id,purchase_item_id,movement_type,quantity,unit_cost,movement_date,reference,notes,created_by
 ) values (
  new.restaurant_id,new.inventory_item_id,new.id,'purchase',new.quantity,new.unit_cost,p_date,
  coalesce(nullif(p_invoice,''),'Purchase '||left(new.purchase_id::text,8)),
  'Supplier: '||p_supplier||'; Item: '||new.item_name,
  coalesce(auth.uid(),p_creator)
 );
 return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.guard_restaurant_stock_movement()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare current_qty numeric(14,3); delta_qty numeric(14,3);
begin
 perform 1 from public.restaurant_inventory_items i
 where i.id=new.inventory_item_id and i.restaurant_id=new.restaurant_id and i.is_active
 for update;
 if not found then raise exception 'Inventory item must be active and belong to the same restaurant'; end if;
 select coalesce(sum(case when movement_type in ('opening','purchase','adjustment_in') then quantity else -quantity end),0)
 into current_qty from public.restaurant_stock_movements where inventory_item_id=new.inventory_item_id;
 delta_qty := case when new.movement_type in ('opening','purchase','adjustment_in') then new.quantity else -new.quantity end;
 if current_qty + delta_qty < 0 then raise exception 'Stock cannot become negative'; end if;
 return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.guard_purchase_with_stock_postings()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if tg_op='UPDATE' and (
  new.id is distinct from old.id
  or new.restaurant_id is distinct from old.restaurant_id
  or new.created_by is distinct from old.created_by
 ) then raise exception 'Purchase identity and ownership fields are immutable'; end if;
 if exists(
  select 1 from public.restaurant_purchase_items pi
  join public.restaurant_stock_movements sm on sm.purchase_item_id=pi.id
  where pi.purchase_id=old.id
 ) then
  if tg_op='DELETE' then raise exception 'Purchase already posted to inventory cannot be deleted'; end if;
  if new.supplier_id is distinct from old.supplier_id
   or new.supplier_name_snapshot is distinct from old.supplier_name_snapshot
   or new.purchase_date is distinct from old.purchase_date
   or new.invoice_number is distinct from old.invoice_number
   or new.total_amount is distinct from old.total_amount then
   raise exception 'Purchase details linked to stock cannot be changed; only payment and notes may be updated';
  end if;
 end if;
 if tg_op='DELETE' then return old; else return new; end if;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.owner_close_employee_salary_month(p_restaurant_id uuid, p_employee_id uuid, p_period_month date, p_approved_gross numeric, p_approved_bonus numeric, p_approved_deduction numeric, p_advance_applied numeric, p_expected_paid numeric, p_expected_available numeric, p_request_id uuid, p_note text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 v_employee public.restaurant_employees%rowtype;
 v_prior public.restaurant_employee_salary_closings%rowtype;
 v_payments numeric(14,2) := 0;
 v_advances numeric(14,2) := 0;
 v_used numeric(14,2) := 0;
 v_month_end date;
 v_today date := (now() at time zone 'Asia/Kolkata')::date;
 v_id uuid;
 v_note text := btrim(coalesce(p_note,''));
begin
 if auth.uid() is null or p_restaurant_id is null or p_employee_id is null or
   p_period_month is null or p_request_id is null then
   raise exception 'Authenticated Owner, employee, salary month and request required' using errcode='42501';
 end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then
   raise exception 'Only this restaurant Owner can approve salary closing' using errcode='42501';
 end if;
 if p_period_month<>date_trunc('month',p_period_month)::date or
    p_period_month>=date_trunc('month',v_today)::date then
   raise exception 'Only completed salary months may be closed';
 end if;
 if p_expected_paid is null or p_expected_available is null or
    p_expected_paid<0 or p_expected_available<0 or
    p_expected_paid<>round(p_expected_paid,2) or p_expected_available<>round(p_expected_available,2) or
    p_approved_gross is null or p_approved_bonus is null or
    p_approved_deduction is null or p_advance_applied is null or
    p_approved_gross<0 or p_approved_bonus<0 or
    p_approved_deduction<0 or p_advance_applied<0 or
    p_approved_gross>99999999.99 or p_approved_bonus>99999999.99 or
    p_approved_deduction>99999999.99 or p_advance_applied>99999999.99 or
    p_approved_gross<>round(p_approved_gross,2) or p_approved_bonus<>round(p_approved_bonus,2) or
    p_approved_deduction<>round(p_approved_deduction,2) or p_advance_applied<>round(p_advance_applied,2) then
   raise exception 'Enter nonnegative currency values using at most 2 decimal places';
 end if;
 if p_approved_deduction>p_approved_gross+p_approved_bonus then
   raise exception 'Deductions exceed approved monthly earnings';
 end if;
 if length(v_note)>500 or (p_approved_deduction>0 and length(v_note)<8) then
   raise exception 'Provide a clear deduction reason (at least 8 characters) and limit notes to 500';
 end if;
 -- Serializes closing attempts for the same employee (including different months).
 select * into v_employee from public.restaurant_employees
 where id=p_employee_id and restaurant_id=p_restaurant_id for update;
 if not found then
   raise exception 'Employee does not belong to this restaurant' using errcode='42501';
 end if;
 if p_period_month<date_trunc('month',v_employee.joining_date)::date then
   raise exception 'Salary month predates employee joining date';
 end if;
 select * into v_prior from public.restaurant_employee_salary_closings
 where request_id=p_request_id;
 if found then
   if v_prior.restaurant_id<>p_restaurant_id or v_prior.employee_id<>p_employee_id or
      v_prior.period_month<>p_period_month or v_prior.approved_gross<>p_approved_gross or
      v_prior.approved_bonus<>p_approved_bonus or v_prior.approved_deduction<>p_approved_deduction or
      v_prior.advance_applied<>p_advance_applied or v_prior.note<>v_note or
      v_prior.approved_by<>auth.uid() then
     raise exception 'This request ID was already used for different closing details';
   end if;
   return v_prior.id;
 end if;
 if exists(select 1 from public.restaurant_employee_salary_closings
    where restaurant_id=p_restaurant_id and employee_id=p_employee_id and period_month=p_period_month) then
   raise exception 'This employee and salary month are already approved';
 end if;
 v_month_end=(p_period_month+interval '1 month')::date;
 -- Missing salary-month assignments cannot be silently assumed to belong to a month.
 if exists(select 1 from public.restaurant_employee_payments pay
  where pay.restaurant_id=p_restaurant_id and pay.employee_id=p_employee_id and
    pay.payment_type in ('Salary','Bonus') and pay.period_month is null and
    pay.payment_date>=p_period_month and pay.payment_date<v_month_end) then
   raise exception 'Review salary/bonus payments without salary month assignment before closing';
 end if;
 select coalesce(sum(amount),0) into v_payments
 from public.restaurant_employee_payments
 where restaurant_id=p_restaurant_id and employee_id=p_employee_id
   and payment_type in ('Salary','Bonus') and period_month=p_period_month
   and payment_date<=v_today;
 select coalesce(sum(amount),0) into v_advances
 from public.restaurant_employee_payments
 where restaurant_id=p_restaurant_id and employee_id=p_employee_id
   and payment_type='Advance' and payment_date<v_month_end and payment_date<=v_today;
 select coalesce(sum(advance_applied),0) into v_used
 from public.restaurant_employee_salary_closings
 where restaurant_id=p_restaurant_id and employee_id=p_employee_id;
 if p_expected_paid<>v_payments or p_expected_available<>greatest(v_advances-v_used,0) then
   raise exception 'Recorded payments or advances changed. Reload the salary closing preview.';
 end if;
 if p_advance_applied>greatest(v_advances-v_used,0) then
   raise exception 'Advance adjustment exceeds verified unused advances';
 end if;
 if p_approved_gross+p_approved_bonus <
   p_approved_deduction+p_advance_applied+v_payments then
   raise exception 'Adjusted earnings are below already recorded salary/bonus payments';
 end if;
 insert into public.restaurant_employee_salary_closings(
  restaurant_id,employee_id,period_month,approved_gross,approved_bonus,approved_deduction,
  advance_applied,salary_bonus_paid_at_close,due_at_close,note,request_id,approved_by)
 values(
  p_restaurant_id,p_employee_id,p_period_month,p_approved_gross,p_approved_bonus,
  p_approved_deduction,p_advance_applied,v_payments,
  p_approved_gross+p_approved_bonus-p_approved_deduction-p_advance_applied-v_payments,
  v_note,p_request_id,auth.uid())
 returning id into v_id;
 return v_id;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.guard_closed_employee_salary_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_closing public.restaurant_employee_salary_closings%rowtype;
  v_paid numeric(14,2) := 0;
  v_available numeric(14,2) := 0;
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  if tg_op <> 'INSERT' then
    return new;
  end if;
  if new.payment_type not in ('Salary','Bonus') then
    return new;
  end if;
  -- Once an employee has any approved closing, an unassigned salary/bonus
  -- would bypass due reconciliation. Require explicit salary month instead.
  if new.period_month is null then
    if exists(
      select 1 from public.restaurant_employee_salary_closings c
      where c.restaurant_id=new.restaurant_id and c.employee_id=new.employee_id
    ) then
      raise exception 'Select the salary month for this salary or bonus payment; employee has an approved closing';
    end if;
    return new;
  end if;
  if new.period_month<>date_trunc('month',new.period_month)::date then
    raise exception 'Salary month must be the first calendar day of the month';
  end if;
  -- The existing payment guard also locks the employee. This explicit lock
  -- protects cap calculations even if the order of unrelated triggers changes.
  perform 1 from public.restaurant_employees e
  where e.restaurant_id=new.restaurant_id and e.id=new.employee_id for update;
  if not found then
    raise exception 'Employee is not part of the selected restaurant';
  end if;
  select * into v_closing from public.restaurant_employee_salary_closings c
  where c.restaurant_id=new.restaurant_id and c.employee_id=new.employee_id
    and c.period_month=new.period_month;
  if not found then
    return new; -- Preserve ordinary salary records before month approval.
  end if;
  if new.payment_date>v_today then
    raise exception 'Cannot record future-dated paid salary against an approved closing';
  end if;
  if new.amount is null or new.amount<=0 or new.amount<>round(new.amount,2) then
    raise exception 'Enter an actual positive salary amount with at most two decimal places';
  end if;
  select coalesce(sum(p.amount),0) into v_paid
  from public.restaurant_employee_payments p
  where p.restaurant_id=new.restaurant_id and p.employee_id=new.employee_id
    and p.period_month=new.period_month and p.payment_type in ('Salary','Bonus');
  v_available:=v_closing.approved_gross+v_closing.approved_bonus
    -v_closing.approved_deduction-v_closing.advance_applied-v_paid;
  if new.amount>v_available then
    raise exception 'Payment exceeds approved salary balance. Remaining amount: %',greatest(v_available,0)
      using errcode='23514';
  end if;
  return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.record_restaurant_supplier_payment(p_restaurant_id uuid, p_purchase_id uuid, p_amount numeric, p_payment_date date, p_method text, p_request_id uuid, p_reference text DEFAULT ''::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare purchase_row public.restaurant_purchases%rowtype;
 prior public.restaurant_supplier_payments%rowtype;
 prior_total numeric(14,2);
 new_id uuid;
begin
 if auth.uid() is null or p_request_id is null or p_restaurant_id is null or p_purchase_id is null then
   raise exception 'Authenticated owner request required' using errcode='42501';
 end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner']) then
   raise exception 'Restaurant owner permission required' using errcode='42501';
 end if;
 if p_amount is null or p_amount<=0 or p_amount>9999999999.99 or p_amount<>round(p_amount,2) then
   raise exception 'Enter a positive amount with at most two decimals';
 end if;
 if p_method not in ('Cash','UPI','Card','Bank Transfer') or p_method is null then
   raise exception 'Choose a supported payment method';
 end if;
 if p_payment_date is null or p_payment_date>(now() at time zone 'Asia/Kolkata')::date then
   raise exception 'Payment date must not be in the future';
 end if;
 if length(coalesce(p_reference,''))>100 then raise exception 'Reference is too long'; end if;

 select * into purchase_row from public.restaurant_purchases
 where id=p_purchase_id and restaurant_id=p_restaurant_id for update;
 if not found then raise exception 'Supplier purchase not found or belongs to another business' using errcode='42501'; end if;

 -- Retry safety: same request returns the same result without another cashbook row.
 select * into prior from public.restaurant_supplier_payments where request_id=p_request_id;
 if found then
   if prior.restaurant_id<>p_restaurant_id or prior.purchase_id<>p_purchase_id
      or prior.amount<>p_amount or prior.payment_date<>p_payment_date
      or prior.method<>p_method or prior.reference<>trim(coalesce(p_reference,''))
      or prior.created_by<>auth.uid() then
      raise exception 'Request ID was already used for a different supplier payment';
   end if;
   return prior.id;
 end if;

 if p_payment_date<purchase_row.purchase_date then
   raise exception 'Payment date cannot be earlier than the purchase date';
 end if;
 if exists(select 1 from public.restaurant_cashbook_closings c
    where c.restaurant_id=p_restaurant_id and c.close_date=p_payment_date)
    or exists(select 1 from public.bite_property_shift_closings c
      join public.bite_property_outlets o on o.property_id=c.property_id
      where o.restaurant_id=p_restaurant_id and c.shift_date=p_payment_date and c.locked)
 then raise exception 'Payment day is closed. Make a documented correction on an open date'; end if;

 select coalesce(sum(amount),0) into prior_total
 from public.restaurant_supplier_payments
 where purchase_id=p_purchase_id and restaurant_id=p_restaurant_id;
 if p_amount>purchase_row.total_amount-purchase_row.paid_amount-prior_total then
   raise exception 'Supplier payment exceeds the outstanding due';
 end if;
 insert into public.restaurant_supplier_payments(
  restaurant_id,purchase_id,payment_date,amount,method,reference,request_id,created_by)
 values(p_restaurant_id,p_purchase_id,p_payment_date,p_amount,p_method,trim(coalesce(p_reference,'')),p_request_id,auth.uid())
 returning id into new_id;
 return new_id;
end $function$
;

CREATE OR REPLACE FUNCTION public.record_restaurant_khata_receipt(p_restaurant_id uuid, p_customer_id uuid, p_amount numeric, p_entry_date date, p_payment_method text, p_request_id uuid, p_reference text DEFAULT ''::text, p_description text DEFAULT ''::text, p_allow_advance boolean DEFAULT false)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
 customer_record public.restaurant_customers%rowtype;
 prior public.restaurant_customer_ledger_entries%rowtype;
 current_due numeric(14,2);
 new_id uuid;
 reference_text text:=trim(coalesce(p_reference,''));
 note_text text:=trim(coalesce(p_description,''));
begin
 if auth.uid() is null or p_request_id is null or p_restaurant_id is null or p_customer_id is null then
   raise exception 'Authenticated customer receipt request required' using errcode='42501';
 end if;
 if not public.has_restaurant_role(p_restaurant_id,array['owner','manager','staff'])
    or not private.bite_restaurant_staff_can(p_restaurant_id,'payment_entry') then
   raise exception 'Customer payment permission required' using errcode='42501';
 end if;
 if p_amount is null or p_amount<=0 or p_amount>9999999999.99
    or p_amount<>round(p_amount,2) then
   raise exception 'Receipt amount must be positive with at most two decimal places';
 end if;
 if p_entry_date is null or p_entry_date<date '2000-01-01'
    or p_entry_date>(now() at time zone 'Asia/Kolkata')::date then
   raise exception 'Receipt date must be a valid past or current date';
 end if;
 if p_payment_method is null or p_payment_method not in ('Cash','UPI','Card','Bank Transfer') then
   raise exception 'Choose a verified receipt payment method';
 end if;
 if length(reference_text)>100 or length(note_text)>250 then
   raise exception 'Receipt reference or note is too long';
 end if;

 -- Serialize simultaneous manual receipts for the same customer. A retry must
 -- be checked before current due, since the first receipt already changed it.
 select * into customer_record from public.restaurant_customers
 where id=p_customer_id and restaurant_id=p_restaurant_id for update;
 if not found or customer_record.status<>'Active' then
   raise exception 'Active customer not found in this restaurant' using errcode='42501';
 end if;
 select * into prior from public.restaurant_customer_ledger_entries
 where receipt_request_id=p_request_id;
 if found then
   if prior.restaurant_id<>p_restaurant_id or prior.customer_id<>p_customer_id
      or prior.amount<>p_amount or prior.entry_date<>p_entry_date
      or prior.entry_type<>'credit' or prior.payment_method<>p_payment_method
      or coalesce(prior.reference,'')<>reference_text
      or coalesce(prior.description,'')<>note_text
      or prior.created_by<>auth.uid() then
     raise exception 'Receipt request already used for another transaction';
   end if;
   return prior.id;
 end if;

 if exists(select 1 from public.restaurant_cashbook_closings c
    where c.restaurant_id=p_restaurant_id and c.close_date=p_entry_date)
    or exists(select 1 from public.bite_property_shift_closings c
       join public.bite_property_outlets o on o.property_id=c.property_id
       where o.restaurant_id=p_restaurant_id and c.shift_date=p_entry_date and c.locked)
 then raise exception 'Receipt day is closed. Use an open date with documented correction'; end if;

 select balance into current_due from public.restaurant_customer_balances
 where restaurant_id=p_restaurant_id and customer_id=p_customer_id;
 if current_due is null then raise exception 'Verified customer balance unavailable'; end if;
 if not coalesce(p_allow_advance,false) and (current_due<=0 or p_amount>current_due) then
   raise exception 'Receipt exceeds current customer due; refresh before collecting';
 end if;

 insert into public.restaurant_customer_ledger_entries(
  restaurant_id,customer_id,entry_date,entry_type,amount,
  payment_method,reference,description,created_by,receipt_request_id)
 values(p_restaurant_id,p_customer_id,p_entry_date,'credit',p_amount,
  p_payment_method,nullif(reference_text,''),nullif(note_text,''),auth.uid(),p_request_id)
 returning id into new_id;
 return new_id;
end $function$
;
create view public.restaurant_cashbook_entries with(security_invoker=true) as  SELECT e.id AS entry_id,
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
     LEFT JOIN restaurant_suppliers s ON s.id = p.supplier_id;;
create view public.restaurant_customer_ledger with(security_invoker=true) as  SELECT l.id AS entry_id,
    l.restaurant_id,
    l.customer_id,
    c.full_name,
    c.phone,
    l.entry_date,
    l.entry_type,
    l.amount,
    l.payment_method,
    l.reference,
    l.description,
    l.created_at,
    'manual'::text AS source_type,
    l.id AS source_id
   FROM restaurant_customer_ledger_entries l
     JOIN restaurant_customers c ON c.id = l.customer_id AND c.restaurant_id = l.restaurant_id
UNION ALL
 SELECT o.id AS entry_id,
    o.restaurant_id,
    o.restaurant_customer_id AS customer_id,
    c.full_name,
    c.phone,
    timezone('Asia/Kolkata'::text, o.order_date)::date AS entry_date,
    'debit'::text AS entry_type,
    GREATEST(o.amount - COALESCE(rt.cancelled_sale_amount, 0::numeric) - COALESCE(o.waived_off_amount, 0::numeric), 0::numeric)::numeric(14,2) AS amount,
    NULL::text AS payment_method,
    o.order_code AS reference,
    'POS sale · '::text || replace(o.channel, 'POS - '::text, ''::text) AS description,
    o.created_at,
    'pos_order'::text AS source_type,
    o.id AS source_id
   FROM orders o
     JOIN restaurant_customers c ON c.id = o.restaurant_customer_id AND c.restaurant_id = o.restaurant_id
     LEFT JOIN ( SELECT restaurant_order_refunds.order_id,
            restaurant_order_refunds.restaurant_id,
            sum(restaurant_order_refunds.cancelled_sale_amount)::numeric(14,2) AS cancelled_sale_amount
           FROM restaurant_order_refunds
          GROUP BY restaurant_order_refunds.order_id, restaurant_order_refunds.restaurant_id) rt ON rt.order_id = o.id AND rt.restaurant_id = o.restaurant_id
  WHERE (o.channel = ANY (ARRAY['POS - Counter'::text, 'POS - Takeaway'::text, 'POS - Dine-in'::text])) AND (o.status <> ALL (ARRAY['Rejected'::text, 'Cancelled'::text])) AND (o.amount - COALESCE(rt.cancelled_sale_amount, 0::numeric) - COALESCE(o.waived_off_amount, 0::numeric)) > 0::numeric
UNION ALL
 SELECT p.id AS entry_id,
    p.restaurant_id,
    o.restaurant_customer_id AS customer_id,
    c.full_name,
    c.phone,
    p.payment_date AS entry_date,
    'credit'::text AS entry_type,
    p.amount,
    p.payment_method,
    p.reference,
    'POS payment · '::text || o.order_code AS description,
    p.created_at,
    'pos_payment'::text AS source_type,
    p.id AS source_id
   FROM restaurant_order_payments p
     JOIN orders o ON o.id = p.order_id AND o.restaurant_id = p.restaurant_id
     JOIN restaurant_customers c ON c.id = o.restaurant_customer_id AND c.restaurant_id = o.restaurant_id
  WHERE o.channel = ANY (ARRAY['POS - Counter'::text, 'POS - Takeaway'::text, 'POS - Dine-in'::text])
UNION ALL
 SELECT r.id AS entry_id,
    r.restaurant_id,
    o.restaurant_customer_id AS customer_id,
    c.full_name,
    c.phone,
    r.refund_date AS entry_date,
    'debit'::text AS entry_type,
    r.refund_amount AS amount,
    r.payment_method,
    r.reference,
    (('POS refund · '::text || o.order_code) || ' · '::text) || r.reason AS description,
    r.created_at,
    'pos_refund'::text AS source_type,
    r.id AS source_id
   FROM restaurant_order_refunds r
     JOIN orders o ON o.id = r.order_id AND o.restaurant_id = r.restaurant_id
     JOIN restaurant_customers c ON c.id = o.restaurant_customer_id AND c.restaurant_id = o.restaurant_id
  WHERE r.refund_amount > 0::numeric;;
create view public.restaurant_customer_balances with(security_invoker=true) as  SELECT c.id AS customer_id,
    c.restaurant_id,
    c.full_name,
    c.phone,
    c.status,
    COALESCE(sum(
        CASE
            WHEN l.entry_type = 'debit'::text THEN l.amount
            ELSE - l.amount
        END), 0::numeric)::numeric(14,2) AS balance
   FROM restaurant_customers c
     LEFT JOIN restaurant_customer_ledger l ON l.customer_id = c.id AND l.restaurant_id = c.restaurant_id
  GROUP BY c.id, c.restaurant_id, c.full_name, c.phone, c.status;;
create view public.restaurant_inventory_balances with(security_invoker=true) as  SELECT i.id AS inventory_item_id,
    i.restaurant_id,
    COALESCE(sum(
        CASE
            WHEN m.movement_type = ANY (ARRAY['opening'::text, 'purchase'::text, 'adjustment_in'::text]) THEN m.quantity
            ELSE - m.quantity
        END), 0::numeric)::numeric(14,3) AS current_stock
   FROM restaurant_inventory_items i
     LEFT JOIN restaurant_stock_movements m ON m.inventory_item_id = i.id AND m.restaurant_id = i.restaurant_id
  WHERE i.is_active
  GROUP BY i.id, i.restaurant_id;;
create trigger legacy_purchase_stock after insert on public.restaurant_purchase_items for each row execute function public.record_purchase_item_stock_movement();
create trigger legacy_stock_nonnegative before insert on public.restaurant_stock_movements for each row execute function public.guard_restaurant_stock_movement();
create trigger legacy_salary_cap before insert on public.restaurant_employee_payments for each row execute function public.guard_closed_employee_salary_payment();
alter table public.order_financials enable row level security;grant select on public.order_financials to authenticated;create policy baseline_read on public.order_financials for select to authenticated using(public.is_platform_admin() or public.is_restaurant_member(restaurant_id));
alter table public.restaurant_settlements enable row level security;grant select on public.restaurant_settlements to authenticated;create policy baseline_read on public.restaurant_settlements for select to authenticated using(public.is_platform_admin() or public.is_restaurant_member(restaurant_id));
alter table public.restaurant_suppliers enable row level security;grant select on public.restaurant_suppliers to authenticated;create policy baseline_read on public.restaurant_suppliers for select to authenticated using(public.is_platform_admin() or public.is_restaurant_member(restaurant_id));
alter table public.restaurant_supplier_payments enable row level security;grant select on public.restaurant_supplier_payments to authenticated;create policy baseline_read on public.restaurant_supplier_payments for select to authenticated using(public.is_platform_admin() or public.is_restaurant_member(restaurant_id));
grant select,insert on storage.objects to authenticated;

CREATE OR REPLACE FUNCTION private.bite_guard_restaurant_staff()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare row_data jsonb;rid uuid;oid uuid;pid uuid;permission text;
begin
 row_data:=case when TG_OP='DELETE' then to_jsonb(old) else to_jsonb(new) end;
 rid:=case when TG_TABLE_NAME='restaurants' then (row_data->>'id')::uuid else nullif(row_data->>'restaurant_id','')::uuid end;
 if rid is null then oid:=nullif(row_data->>'order_id','')::uuid;select restaurant_id into rid from public.orders where id=oid;end if;
 if rid is null and TG_TABLE_NAME='restaurant_purchase_items' then execute 'select restaurant_id from public.restaurant_purchases where id=$1' into rid using (row_data->>'purchase_id')::uuid;end if;
 if rid is null then if TG_OP='DELETE' then return old;else return new;end if;end if;
 if TG_OP='INSERT' and oid is not null and exists(select 1 from public.orders where id=oid and customer_id=auth.uid() and coalesce(channel,'') not like 'POS - %') then return new;end if;
 -- Ordinary customers can still place and read their own food orders.
 if TG_TABLE_NAME='orders' and TG_OP='INSERT' and nullif(row_data->>'customer_id','')::uuid=auth.uid() then if TG_OP='DELETE' then return old;else return new;end if;end if;
 select o.property_id into pid from public.bite_property_outlets o join public.bite_property_members m on m.property_id=o.property_id and m.user_id=auth.uid() where o.restaurant_id=rid limit 1;
 if pid is not null and private.bite_property_role(pid) is distinct from 'owner'
 and not exists(select 1 from public.restaurant_members where restaurant_id=rid and user_id=auth.uid() and role='owner') then
  perform 1 from public.bite_properties where id=pid for update;
  if TG_OP='DELETE' then raise exception 'Only the hotel owner can delete records' using errcode='42501';end if;
  permission:=TG_ARGV[0];
  if TG_TABLE_NAME='orders' then permission:=case when coalesce(row_data->>'channel','') like 'POS - %' then 'pos_entry' else 'orders_manage' end;end if;
  if not private.bite_restaurant_staff_can(rid,permission) and not(permission='pos_entry' and coalesce(current_setting('bite.staff_room_charge_scope',true),'')=pid::text and private.bite_staff_can(pid,'room_charge')) then raise exception 'Owner has not allowed this operation' using errcode='42501';end if;
 end if;
 if TG_OP='DELETE' then return old;else return new;end if;
end $function$
;

CREATE OR REPLACE FUNCTION public.guard_employee_payment()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare emp_restaurant uuid;
begin
 if not public.has_restaurant_role(new.restaurant_id,array['owner']) then raise exception 'Only Owner can record employee payments'; end if;
 select e.restaurant_id into emp_restaurant from public.restaurant_employees e where e.id=new.employee_id for update;
 if emp_restaurant is null or emp_restaurant<>new.restaurant_id then raise exception 'Employee must belong to the same restaurant'; end if;
 if exists(select 1 from public.restaurant_cashbook_closings c where c.restaurant_id=new.restaurant_id and c.close_date=new.payment_date) then
  raise exception 'This cashbook day is already closed';
 end if;
 return new;
end;
$function$
;

CREATE OR REPLACE FUNCTION public.guard_employee_record_tenant()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare emp_restaurant uuid;
begin
 if tg_op='UPDATE' then
  if new.restaurant_id is distinct from old.restaurant_id then raise exception 'Employee record restaurant ownership is immutable'; end if;
  if tg_table_name='restaurant_employees' then
   if new.created_by is distinct from old.created_by then raise exception 'Employee creator is immutable'; end if;
  elsif tg_table_name='restaurant_employee_attendance' then
   if new.recorded_by is distinct from old.recorded_by then raise exception 'Attendance recorder is immutable'; end if;
  elsif tg_table_name='restaurant_employee_leaves' then
   if new.created_by is distinct from old.created_by then raise exception 'Leave creator is immutable'; end if;
  end if;
 end if;
 if tg_table_name='restaurant_employees' then return new; end if;
 select e.restaurant_id into emp_restaurant from public.restaurant_employees e where e.id=new.employee_id;
 if emp_restaurant is null or emp_restaurant<>new.restaurant_id then raise exception 'Employee must belong to the same restaurant'; end if;
 if tg_table_name='restaurant_employee_leaves' then
  if tg_op='INSERT' then
   new.status:='Pending';new.approved_by:=null;new.approved_at:=null;
  elsif tg_op='UPDATE' then
   if new.status is distinct from old.status then
    if new.status in ('Approved','Rejected') then new.approved_by:=auth.uid();new.approved_at:=now();
    else new.approved_by:=null;new.approved_at:=null; end if;
   else
    new.approved_by:=old.approved_by;new.approved_at:=old.approved_at;
   end if;
  end if;
 end if;
 return new;
end;
$function$
;
create trigger bite_staff_operation before insert or update or delete on public.restaurant_inventory_items for each row execute function private.bite_guard_restaurant_staff('stock_entry');
create trigger bite_staff_operation before insert or update or delete on public.restaurant_stock_movements for each row execute function private.bite_guard_restaurant_staff('stock_entry');
create trigger bite_staff_operation before insert or update or delete on public.restaurant_purchases for each row execute function private.bite_guard_restaurant_staff('stock_entry');
create trigger bite_staff_operation before insert or update or delete on public.restaurant_purchase_items for each row execute function private.bite_guard_restaurant_staff('stock_entry');
create trigger bite_staff_operation before insert or update or delete on public.restaurant_employee_attendance for each row execute function private.bite_guard_restaurant_staff('staff_entry');
create trigger bite_staff_operation before insert or update or delete on public.restaurant_employee_leaves for each row execute function private.bite_guard_restaurant_staff('staff_entry');
create trigger bite_staff_operation before insert or update or delete on public.restaurant_employee_payments for each row execute function private.bite_guard_restaurant_staff('salary_manage');
create trigger actual_purchase_immutable before update or delete on public.restaurant_purchases for each row execute function public.guard_purchase_with_stock_postings();
create trigger actual_employee_payment_guard before insert on public.restaurant_employee_payments for each row execute function public.guard_employee_payment();
alter table public.restaurant_employee_salary_closings enable row level security;
grant select on public.restaurant_employee_salary_closings to authenticated;
create policy baseline_salary_read on public.restaurant_employee_salary_closings for select to authenticated using(public.has_restaurant_role(restaurant_id,array['owner','manager']));
create table public.bite_owner_room_pos_snapshots(order_id uuid primary key,restaurant_id uuid,property_id uuid,quote jsonb);
